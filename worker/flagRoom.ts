import { DurableObject } from 'cloudflare:workers';
import type { ClientMessage, ServerMessage } from '../shared/multiplayerTypes';
import {
  SingleRoomEngine,
  type ClaimRoomInput,
  type SingleRoomSnapshot,
} from '../shared/singleRoom';
import type { WorkerEnv } from './index';

interface SocketAttachment {
  playerId: string;
}

interface RateBucket {
  windowStartMs: number;
  count: number;
}

const ROOM_STORAGE_KEY = 'room';
const MAX_PAYLOAD_BYTES = 4096;
const MAX_MSGS_PER_SECOND = 30;
const TEXT_DECODER = new TextDecoder();

export class FlagRoom extends DurableObject<WorkerEnv> {
  private readonly engine = new SingleRoomEngine();
  private readonly rateBuckets = new WeakMap<WebSocket, RateBucket>();
  private readonly detachedSockets = new WeakSet<WebSocket>();

  constructor(ctx: DurableObjectState, env: WorkerEnv) {
    super(ctx, env);
    void this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<SingleRoomSnapshot>(ROOM_STORAGE_KEY);
      if (saved) {
        this.engine.loadSnapshot(saved);
      }
    });
  }

  private getAttachment(ws: WebSocket): SocketAttachment | null {
    if (this.detachedSockets.has(ws)) return null;
    try {
      const raw = ws.deserializeAttachment() as Partial<SocketAttachment> | null;
      return raw && typeof raw.playerId === 'string' ? { playerId: raw.playerId } : null;
    } catch {
      return null;
    }
  }

  private clearAttachment(ws: WebSocket): void {
    this.detachedSockets.add(ws);
    try {
      ws.serializeAttachment(null);
    } catch {
      // Socket already closing/closed
    }
  }

  private sendToSocket(ws: WebSocket, msg: ServerMessage): void {
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    } catch {
      // Ignore send errors on closing sockets
    }
  }

  private broadcastRoomState(
    room: NonNullable<ReturnType<SingleRoomEngine['getPublicState']>>,
    notice?: string,
  ): void {
    const payload: ServerMessage = {
      type: 'room_state',
      room,
      serverNowMs: Date.now(),
      notice,
    };
    const encoded = JSON.stringify(payload);
    for (const sock of this.ctx.getWebSockets()) {
      const att = this.getAttachment(sock);
      if (!att) continue;
      try {
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(encoded);
        }
      } catch {
        // Ignore stale socket errors
      }
    }
  }

  private checkRateLimit(ws: WebSocket): boolean {
    const now = Date.now();
    const bucket = this.rateBuckets.get(ws);
    if (!bucket || now - bucket.windowStartMs >= 1000) {
      this.rateBuckets.set(ws, { windowStartMs: now, count: 1 });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= MAX_MSGS_PER_SECOND;
  }

  private async persistAndSchedule(): Promise<void> {
    const snapshot = this.engine.toSnapshot();
    if (!snapshot) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }

    await this.ctx.storage.put(ROOM_STORAGE_KEY, snapshot);
    const nextAlarm = this.engine.getNextAlarmMs();
    if (nextAlarm !== null) {
      await this.ctx.storage.setAlarm(nextAlarm);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private closeSocketsForPlayer(
    playerId: string,
    exceptSocket?: WebSocket,
    reason?: string,
    closeCode = 4000,
  ): void {
    for (const sock of this.ctx.getWebSockets()) {
      if (exceptSocket && sock === exceptSocket) continue;
      const att = this.getAttachment(sock);
      if (att?.playerId !== playerId) continue;
      this.clearAttachment(sock);
      try {
        sock.close(closeCode, reason ?? 'Disconnected');
      } catch {
        // Ignore already-closed sockets
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/claim') {
      if (this.engine.isActive()) {
        return Response.json(
          { code: 'CODE_IN_USE', message: 'Lobby code is already active.' },
          { status: 409 },
        );
      }

      let body: ClaimRoomInput;
      try {
        body = (await request.json()) as ClaimRoomInput;
      } catch {
        return Response.json(
          { code: 'INVALID_JSON', message: 'Malformed request body.' },
          { status: 400 },
        );
      }

      if (!body || typeof body !== 'object' || typeof body.playerName !== 'string') {
        return Response.json(
          { code: 'INVALID_MESSAGE', message: 'Invalid player name.' },
          { status: 400 },
        );
      }
      if (body.regions !== undefined && !Array.isArray(body.regions)) {
        return Response.json(
          { code: 'INVALID_MESSAGE', message: 'Invalid region list.' },
          { status: 400 },
        );
      }

      const res = this.engine.claimRoom({
        code: body.code,
        playerName: body.playerName,
        sizePreset: body.sizePreset,
        regions: body.regions,
        durationSec: body.durationSec,
        connectImmediately: false,
      });

      if (!res.ok) {
        const status = res.code === 'CODE_IN_USE' ? 409 : 400;
        return Response.json({ code: res.code, message: res.message }, { status });
      }

      await this.persistAndSchedule();
      return Response.json(
        {
          code: res.room.code,
          playerId: res.playerId,
          reconnectToken: res.reconnectToken,
          room: res.room,
          serverNowMs: Date.now(),
        },
        { status: 201 },
      );
    }

    if (url.pathname === '/ws') {
      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  private detachSocket(
    ws: WebSocket,
    reason: 'left' | 'disconnected' = 'left',
  ): boolean {
    const att = this.getAttachment(ws);
    if (!att) return false;

    this.clearAttachment(ws);
    const hasAnother = this.ctx
      .getWebSockets()
      .some((other) => other !== ws && this.getAttachment(other)?.playerId === att.playerId);
    if (hasAnother) return false;

    const outcome = this.engine.leavePlayer(att.playerId, reason);
    if (!outcome.terminated && outcome.room) {
      this.broadcastRoomState(outcome.room, outcome.notice);
    }
    return true;
  }

  private async handleClientMessage(ws: WebSocket, msg: ClientMessage): Promise<void> {
    switch (msg.type) {
      case 'create_room': {
        this.sendToSocket(ws, {
          type: 'error',
          code: 'USE_HTTP_CREATE',
          message: 'Use /api/rooms to create a multiplayer lobby.',
        });
        break;
      }

      case 'join_room': {
        if (typeof msg.code !== 'string' || typeof msg.playerName !== 'string') {
          this.sendToSocket(ws, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'Invalid request payload.',
          });
          return;
        }
        const detachedOld = this.detachSocket(ws);
        const res = this.engine.joinPlayer(msg.playerName);
        if (!res.ok) {
          this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          if (detachedOld) {
            await this.persistAndSchedule();
          }
          return;
        }

        this.detachedSockets.delete(ws);
        ws.serializeAttachment({ playerId: res.playerId } satisfies SocketAttachment);
        this.sendToSocket(ws, {
          type: 'session_joined',
          playerId: res.playerId,
          reconnectToken: res.reconnectToken,
          guessedCodes: [],
          room: res.room,
          serverNowMs: Date.now(),
        });
        this.broadcastRoomState(res.room);
        await this.persistAndSchedule();
        break;
      }

      case 'reconnect_room': {
        if (
          typeof msg.code !== 'string' ||
          typeof msg.playerId !== 'string' ||
          typeof msg.reconnectToken !== 'string'
        ) {
          this.sendToSocket(ws, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'Invalid request payload.',
          });
          return;
        }

        const res = this.engine.reconnectPlayer(msg.playerId, msg.reconnectToken);
        if (!res.ok) {
          this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }

        const prevAtt = this.getAttachment(ws);
        if (prevAtt && prevAtt.playerId !== msg.playerId) {
          this.detachSocket(ws);
        }

        this.closeSocketsForPlayer(msg.playerId, ws, 'Reconnected in another session', 4000);
        this.detachedSockets.delete(ws);
        ws.serializeAttachment({ playerId: msg.playerId } satisfies SocketAttachment);

        this.sendToSocket(ws, {
          type: 'session_joined',
          playerId: msg.playerId,
          reconnectToken: msg.reconnectToken,
          guessedCodes: res.guessedCodes,
          room: res.room,
          serverNowMs: Date.now(),
        });
        this.broadcastRoomState(res.room);
        await this.persistAndSchedule();
        break;
      }

      case 'update_settings': {
        if (msg.regions !== undefined && !Array.isArray(msg.regions)) {
          this.sendToSocket(ws, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'Invalid request payload.',
          });
          return;
        }
        const att = this.getAttachment(ws);
        if (!att) {
          this.sendToSocket(ws, { type: 'error', code: 'NO_SESSION', message: 'Not in a lobby.' });
          return;
        }

        const res = this.engine.updateSettings(att.playerId, {
          sizePreset: msg.sizePreset,
          regions: msg.regions,
          durationSec: msg.durationSec,
        });
        if (!res.ok) {
          this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }

        this.broadcastRoomState(res.room);
        await this.persistAndSchedule();
        break;
      }

      case 'start_match': {
        const att = this.getAttachment(ws);
        if (!att) {
          this.sendToSocket(ws, { type: 'error', code: 'NO_SESSION', message: 'Not in a lobby.' });
          return;
        }

        const res = this.engine.startMatch(att.playerId);
        if (!res.ok) {
          this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }

        this.broadcastRoomState(res.room);
        await this.persistAndSchedule();
        break;
      }

      case 'submit_guess': {
        if (typeof msg.code !== 'string' || typeof msg.guess !== 'string') {
          this.sendToSocket(ws, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'Invalid request payload.',
          });
          return;
        }
        const att = this.getAttachment(ws);
        if (!att) return;

        const res = this.engine.submitGuess(
          att.playerId,
          msg.code,
          msg.guess,
          Boolean(msg.viaEnter),
        );
        if (!res.ok) {
          if (res.timedOutRoom) {
            this.broadcastRoomState(res.timedOutRoom);
            await this.persistAndSchedule();
          } else {
            this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          }
          return;
        }

        this.sendToSocket(ws, {
          type: 'guess_result',
          code: msg.code,
          accepted: res.accepted,
          score: res.score,
        });
        if (res.accepted) {
          this.broadcastRoomState(res.room, res.notice);
          await this.persistAndSchedule();
        }
        break;
      }

      case 'finish_player': {
        const att = this.getAttachment(ws);
        if (!att) return;

        const res = this.engine.finishPlayer(att.playerId);
        if (!res.ok) {
          if (res.timedOutRoom) {
            this.broadcastRoomState(res.timedOutRoom);
            await this.persistAndSchedule();
          } else {
            this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          }
          return;
        }

        if (!res.alreadyFinished) {
          this.broadcastRoomState(res.room, res.notice);
          await this.persistAndSchedule();
        }
        break;
      }

      case 'return_to_lobby': {
        const att = this.getAttachment(ws);
        if (!att) return;

        const res = this.engine.returnToLobby(att.playerId);
        if (!res.ok) {
          this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }

        this.broadcastRoomState(res.room);
        await this.persistAndSchedule();
        break;
      }

      case 'kick_player': {
        if (typeof msg.targetPlayerId !== 'string') {
          this.sendToSocket(ws, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'Invalid request payload.',
          });
          return;
        }
        const att = this.getAttachment(ws);
        if (!att) return;

        const res = this.engine.kickPlayer(att.playerId, msg.targetPlayerId);
        if (!res.ok) {
          this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }

        for (const sock of this.ctx.getWebSockets()) {
          if (this.getAttachment(sock)?.playerId !== msg.targetPlayerId) continue;
          this.clearAttachment(sock);
          this.sendToSocket(sock, {
            type: 'room_closed',
            reason: 'kicked',
            message: 'You were removed from the lobby by the host.',
          });
          try {
            sock.close(4001, 'Kicked by host');
          } catch {
            // Ignore close errors
          }
        }

        this.broadcastRoomState(res.room, `${res.kickedPlayerName} was removed from the lobby.`);
        await this.persistAndSchedule();
        break;
      }

      case 'leave_room': {
        if (this.detachSocket(ws)) {
          await this.persistAndSchedule();
        }
        try {
          ws.close(1000, 'Left lobby');
        } catch {
          // Ignore close errors
        }
        break;
      }

      case 'close_room': {
        const att = this.getAttachment(ws);
        if (!att) return;

        const res = this.engine.closeRoom(att.playerId);
        if (!res.ok) {
          this.sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }

        for (const sock of this.ctx.getWebSockets()) {
          const targetAtt = this.getAttachment(sock);
          if (!targetAtt || !res.affectedPlayerIds.includes(targetAtt.playerId)) continue;
          this.clearAttachment(sock);
          this.sendToSocket(sock, {
            type: 'room_closed',
            reason: 'host_closed',
            message:
              targetAtt.playerId === att.playerId
                ? `Lobby ${res.code} was closed.`
                : `Host closed lobby ${res.code}.`,
          });
          try {
            sock.close(1000, 'Lobby closed');
          } catch {
            // Ignore close errors
          }
        }

        await this.persistAndSchedule();
        break;
      }
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (!this.checkRateLimit(ws)) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'RATE_LIMITED',
        message: 'Too many requests; slow down briefly.',
      });
      return;
    }

    const byteLen =
      typeof message === 'string' ? new TextEncoder().encode(message).byteLength : message.byteLength;
    if (byteLen > MAX_PAYLOAD_BYTES) {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload too large.',
      });
      return;
    }

    const text = typeof message === 'string' ? message : TEXT_DECODER.decode(message);
    let parsed: ClientMessage;
    try {
      parsed = JSON.parse(text) as ClientMessage;
    } catch {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'INVALID_JSON',
        message: 'Malformed request payload.',
      });
      return;
    }

    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'INVALID_MESSAGE',
        message: 'Missing message type.',
      });
      return;
    }

    try {
      await this.handleClientMessage(ws, parsed);
    } catch {
      this.sendToSocket(ws, {
        type: 'error',
        code: 'INVALID_MESSAGE',
        message: 'Malformed request payload.',
      });
    }
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    if (this.detachSocket(ws, 'disconnected')) {
      await this.persistAndSchedule();
    }
  }

  async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    await this.handleDisconnect(ws);
    try {
      const safeCode = code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000;
      const safeReason = new TextEncoder().encode(reason).byteLength <= 120 ? reason : 'Closed';
      ws.close(safeCode, safeReason);
    } catch {
      // Socket may already be closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async alarm(): Promise<void> {
    const res = this.engine.sweep(Date.now());

    if (res.expired) {
      for (const sock of this.ctx.getWebSockets()) {
        this.clearAttachment(sock);
        this.sendToSocket(sock, {
          type: 'room_closed',
          reason: 'expired',
          message: 'Lobby expired due to inactivity.',
        });
        try {
          sock.close(1000, 'Lobby expired');
        } catch {
          // Ignore close errors
        }
      }
      await this.persistAndSchedule();
      return;
    }

    if (res.terminated) {
      for (const sock of this.ctx.getWebSockets()) {
        this.clearAttachment(sock);
        try {
          sock.close(1000, 'Lobby terminated');
        } catch {
          // Ignore close errors
        }
      }
      await this.persistAndSchedule();
      return;
    }

    if ((res.timedOut || res.updated) && res.room) {
      this.broadcastRoomState(res.room, res.notice);
    }

    await this.persistAndSchedule();
  }
}
