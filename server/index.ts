import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientMessage, PublicRoomState, ServerMessage } from '../shared/multiplayerTypes';
import { RoomManager } from './roomManager';

interface SocketSession {
  roomCode: string;
  playerId: string;
}

interface RateBucket {
  windowStartMs: number;
  count: number;
}

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const MAX_MSGS_PER_SECOND = 30;

const roomManager = new RoomManager();
const socketSessions = new Map<WebSocket, SocketSession>();
const playerSockets = new Map<string, WebSocket>();
const rateBuckets = new WeakMap<WebSocket, RateBucket>();
const matchTimers = new Map<string, NodeJS.Timeout>();
const aliveSockets = new WeakMap<WebSocket, boolean>();

function sendToSocket(ws: WebSocket | undefined, msg: ServerMessage): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(msg));
}

function broadcastRoomState(room: PublicRoomState, notice?: string): void {
  const nowMs = Date.now();
  const payload: ServerMessage = {
    type: 'room_state',
    room,
    serverNowMs: nowMs,
    notice,
  };
  for (const player of room.players) {
    sendToSocket(playerSockets.get(player.id), payload);
  }
}

function clearMatchTimer(code: string): void {
  const existing = matchTimers.get(code);
  if (existing) {
    clearTimeout(existing);
    matchTimers.delete(code);
  }
}

function scheduleMatchTimeout(room: PublicRoomState): void {
  clearMatchTimer(room.code);
  if (room.phase !== 'playing' || room.endsAtMs === null) return;
  const delayMs = Math.max(0, room.endsAtMs - Date.now()) + 40;
  const handle = setTimeout(() => {
    matchTimers.delete(room.code);
    const finished = roomManager.finishMatch(room.code, 'timeout');
    if (finished) {
      broadcastRoomState(finished);
    }
  }, delayMs);
  matchTimers.set(room.code, handle);
}

function detachSocketFromExistingSession(
  ws: WebSocket,
  reason: 'left' | 'disconnected' = 'left',
): void {
  const prev = socketSessions.get(ws);
  if (!prev) return;
  socketSessions.delete(ws);
  if (playerSockets.get(prev.playerId) !== ws) {
    return;
  }
  playerSockets.delete(prev.playerId);
  const outcome = roomManager.leaveRoom(prev.roomCode, prev.playerId, reason);
  if (outcome.terminated) {
    clearMatchTimer(prev.roomCode);
  } else if (outcome.room) {
    if (outcome.room.phase !== 'playing') {
      clearMatchTimer(prev.roomCode);
    }
    broadcastRoomState(outcome.room, outcome.notice);
  }
}

function checkRateLimit(ws: WebSocket): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ws);
  if (!bucket || now - bucket.windowStartMs >= 1000) {
    rateBuckets.set(ws, { windowStartMs: now, count: 1 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= MAX_MSGS_PER_SECOND;
}

function sendInvalidPayload(ws: WebSocket, message = 'Invalid request payload.'): void {
  sendToSocket(ws, { type: 'error', code: 'INVALID_MESSAGE', message });
}

function handleMessage(ws: WebSocket, msg: ClientMessage): void {
  switch (msg.type) {
    case 'create_room': {
      if (
        typeof msg.playerName !== 'string' ||
        (msg.regions !== undefined && !Array.isArray(msg.regions))
      ) {
        sendInvalidPayload(ws);
        return;
      }
      detachSocketFromExistingSession(ws);
      const res = roomManager.createRoom({
        playerName: msg.playerName,
        sizePreset: msg.sizePreset,
        regions: msg.regions,
        durationSec: msg.durationSec,
      });
      if (!res.ok) {
        sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        return;
      }
      socketSessions.set(ws, { roomCode: res.room.code, playerId: res.playerId });
      playerSockets.set(res.playerId, ws);
      sendToSocket(ws, {
        type: 'session_joined',
        playerId: res.playerId,
        reconnectToken: res.reconnectToken,
        guessedCodes: [],
        room: res.room,
        serverNowMs: Date.now(),
      });
      break;
    }

    case 'join_room': {
      if (typeof msg.code !== 'string' || typeof msg.playerName !== 'string') {
        sendInvalidPayload(ws);
        return;
      }
      detachSocketFromExistingSession(ws);
      const res = roomManager.joinRoom(msg.code, msg.playerName);
      if (!res.ok) {
        sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        return;
      }
      socketSessions.set(ws, { roomCode: res.room.code, playerId: res.playerId });
      playerSockets.set(res.playerId, ws);
      sendToSocket(ws, {
        type: 'session_joined',
        playerId: res.playerId,
        reconnectToken: res.reconnectToken,
        guessedCodes: [],
        room: res.room,
        serverNowMs: Date.now(),
      });
      broadcastRoomState(res.room);
      break;
    }

    case 'reconnect_room': {
      if (
        typeof msg.code !== 'string' ||
        typeof msg.playerId !== 'string' ||
        typeof msg.reconnectToken !== 'string'
      ) {
        sendInvalidPayload(ws);
        return;
      }
      const res = roomManager.reconnectPlayer(msg.code, msg.playerId, msg.reconnectToken);
      if (!res.ok) {
        sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        return;
      }
      const prevSession = socketSessions.get(ws);
      if (
        prevSession &&
        (prevSession.playerId !== msg.playerId || prevSession.roomCode !== res.room.code)
      ) {
        detachSocketFromExistingSession(ws);
      }
      const prevWs = playerSockets.get(msg.playerId);
      if (prevWs && prevWs !== ws) {
        socketSessions.delete(prevWs);
        playerSockets.delete(msg.playerId);
        if (prevWs.readyState === WebSocket.OPEN) {
          prevWs.close(4000, 'Reconnected in another session');
        }
      }
      socketSessions.set(ws, { roomCode: res.room.code, playerId: msg.playerId });
      playerSockets.set(msg.playerId, ws);
      sendToSocket(ws, {
        type: 'session_joined',
        playerId: msg.playerId,
        reconnectToken: msg.reconnectToken,
        guessedCodes: res.guessedCodes,
        room: res.room,
        serverNowMs: Date.now(),
      });
      broadcastRoomState(res.room);
      break;
    }

    case 'update_settings': {
      if (msg.regions !== undefined && !Array.isArray(msg.regions)) {
        sendInvalidPayload(ws);
        return;
      }
      const session = socketSessions.get(ws);
      if (!session) {
        sendToSocket(ws, { type: 'error', code: 'NO_SESSION', message: 'Not in a lobby.' });
        return;
      }
      const res = roomManager.updateSettings(session.roomCode, session.playerId, {
        sizePreset: msg.sizePreset,
        regions: msg.regions,
        durationSec: msg.durationSec,
      });
      if (!res.ok) {
        sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        return;
      }
      broadcastRoomState(res.room);
      break;
    }

    case 'start_match': {
      const session = socketSessions.get(ws);
      if (!session) {
        sendToSocket(ws, { type: 'error', code: 'NO_SESSION', message: 'Not in a lobby.' });
        return;
      }
      const res = roomManager.startMatch(session.roomCode, session.playerId);
      if (!res.ok) {
        sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        return;
      }
      scheduleMatchTimeout(res.room);
      broadcastRoomState(res.room);
      break;
    }

    case 'submit_guess': {
      if (typeof msg.code !== 'string' || typeof msg.guess !== 'string') {
        sendInvalidPayload(ws);
        return;
      }
      const session = socketSessions.get(ws);
      if (!session) return;
      const res = roomManager.submitGuess(
        session.roomCode,
        session.playerId,
        msg.code,
        msg.guess,
        Boolean(msg.viaEnter),
      );
      if (!res.ok) {
        if (res.timedOutRoom) {
          clearMatchTimer(session.roomCode);
          broadcastRoomState(res.timedOutRoom);
        } else {
          sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        }
        return;
      }
      sendToSocket(ws, {
        type: 'guess_result',
        code: msg.code,
        accepted: res.accepted,
        score: res.score,
      });
      if (res.accepted) {
        if (res.matchEnded) {
          clearMatchTimer(session.roomCode);
        }
        broadcastRoomState(res.room, res.notice);
      }
      break;
    }

    case 'finish_player': {
      const session = socketSessions.get(ws);
      if (!session) return;
      const res = roomManager.finishPlayer(session.roomCode, session.playerId);
      if (!res.ok) {
        if (res.timedOutRoom) {
          clearMatchTimer(session.roomCode);
          broadcastRoomState(res.timedOutRoom);
        } else {
          sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        }
        return;
      }
      if (!res.alreadyFinished) {
        if (res.matchEnded) {
          clearMatchTimer(session.roomCode);
        }
        broadcastRoomState(res.room, res.notice);
      }
      break;
    }

    case 'return_to_lobby': {
      const session = socketSessions.get(ws);
      if (!session) return;
      const res = roomManager.returnToLobby(session.roomCode, session.playerId);
      if (!res.ok) {
        sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        return;
      }
      clearMatchTimer(session.roomCode);
      broadcastRoomState(res.room);
      break;
    }

    case 'kick_player': {
      if (typeof msg.targetPlayerId !== 'string') {
        sendInvalidPayload(ws);
        return;
      }
      const session = socketSessions.get(ws);
      if (!session) return;
      const res = roomManager.kickPlayer(
        session.roomCode,
        session.playerId,
        msg.targetPlayerId,
      );
      if (!res.ok) {
        sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        return;
      }
      const kickedWs = playerSockets.get(msg.targetPlayerId);
      if (kickedWs) {
        socketSessions.delete(kickedWs);
        playerSockets.delete(msg.targetPlayerId);
        sendToSocket(kickedWs, {
          type: 'room_closed',
          reason: 'kicked',
          message: 'You were removed from the lobby by the host.',
        });
      }
      broadcastRoomState(res.room, `${res.kickedPlayerName} was removed from the lobby.`);
      break;
    }

    case 'leave_room': {
      detachSocketFromExistingSession(ws);
      break;
    }

    case 'close_room': {
      const session = socketSessions.get(ws);
      if (!session) return;
      const res = roomManager.closeRoom(session.roomCode, session.playerId);
      if (!res.ok) {
        sendToSocket(ws, { type: 'error', code: res.code, message: res.message });
        return;
      }
      clearMatchTimer(res.code);
      for (const pid of res.affectedPlayerIds) {
        const targetWs = playerSockets.get(pid);
        if (targetWs) {
          socketSessions.delete(targetWs);
          playerSockets.delete(pid);
          sendToSocket(targetWs, {
            type: 'room_closed',
            reason: 'host_closed',
            message:
              pid === session.playerId
                ? `Lobby ${res.code} was closed.`
                : `Host closed lobby ${res.code}.`,
          });
        }
      }
      break;
    }
  }
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function readJsonBody(req: http.IncomingMessage, maxBytes = 4096): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject(new Error('READ_ERROR'));
    });
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json',
  });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;

  if (req.method === 'GET' && pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      runtime: 'node',
      activeRooms: roomManager.getActiveRoomCount(),
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/rooms') {
    void (async () => {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const code = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE'
          ? 'PAYLOAD_TOO_LARGE'
          : 'INVALID_JSON';
        sendJson(res, code === 'PAYLOAD_TOO_LARGE' ? 413 : 400, {
          code,
          message: code === 'PAYLOAD_TOO_LARGE' ? 'Request body too large.' : 'Malformed JSON body.',
        });
        return;
      }

      if (!body || typeof body !== 'object') {
        sendJson(res, 400, { code: 'INVALID_MESSAGE', message: 'Invalid request body.' });
        return;
      }

      const payload = body as Record<string, unknown>;
      if (
        typeof payload.playerName !== 'string' ||
        (payload.regions !== undefined && !Array.isArray(payload.regions))
      ) {
        sendJson(res, 400, { code: 'INVALID_MESSAGE', message: 'Invalid request payload.' });
        return;
      }

      const created = roomManager.createRoom({
        playerName: payload.playerName,
        sizePreset: payload.sizePreset as Parameters<RoomManager['createRoom']>[0]['sizePreset'],
        regions: payload.regions as Parameters<RoomManager['createRoom']>[0]['regions'],
        durationSec: typeof payload.durationSec === 'number' ? payload.durationSec : undefined,
      });

      if (!created.ok) {
        sendJson(res, 400, { code: created.code, message: created.message });
        return;
      }

      const marked = roomManager.markDisconnected(created.room.code, created.playerId);
      sendJson(res, 201, {
        code: created.room.code,
        playerId: created.playerId,
        reconnectToken: created.reconnectToken,
        room: marked ?? created.room,
        serverNowMs: Date.now(),
      });
    })();
    return;
  }

  res.writeHead(404, CORS_HEADERS);
  res.end('Not found');
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 4096,
});

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (pathname === '/ws' || /^\/ws\/room\/[A-Za-z]{4}$/.test(pathname)) {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
    return;
  }
  socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
  socket.destroy();
});

wss.on('connection', (ws) => {
  aliveSockets.set(ws, true);
  ws.on('pong', () => {
    aliveSockets.set(ws, true);
  });

  ws.on('message', (raw) => {
    if (!checkRateLimit(ws)) {
      sendToSocket(ws, {
        type: 'error',
        code: 'RATE_LIMITED',
        message: 'Too many requests; slow down briefly.',
      });
      return;
    }

    let parsed: ClientMessage;
    try {
      parsed = JSON.parse(raw.toString()) as ClientMessage;
    } catch {
      sendToSocket(ws, {
        type: 'error',
        code: 'INVALID_JSON',
        message: 'Malformed request payload.',
      });
      return;
    }

    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
      sendToSocket(ws, {
        type: 'error',
        code: 'INVALID_MESSAGE',
        message: 'Missing message type.',
      });
      return;
    }

    try {
      handleMessage(ws, parsed);
    } catch {
      sendInvalidPayload(ws, 'Malformed request payload.');
    }
  });

  ws.on('close', () => {
    detachSocketFromExistingSession(ws, 'disconnected');
  });
});

const sweepTimer = setInterval(() => {
  const result = roomManager.sweep(Date.now());
  for (const room of result.timedOutRooms) {
    clearMatchTimer(room.code);
    broadcastRoomState(room);
  }
  for (const entry of result.updatedRooms) {
    if (entry.room.phase !== 'playing') {
      clearMatchTimer(entry.room.code);
    }
    broadcastRoomState(entry.room, entry.notice);
  }
  for (const expired of result.expiredRooms) {
    clearMatchTimer(expired.code);
    for (const pid of expired.playerIds) {
      const targetWs = playerSockets.get(pid);
      if (targetWs) {
        socketSessions.delete(targetWs);
        playerSockets.delete(pid);
        sendToSocket(targetWs, {
          type: 'room_closed',
          reason: 'expired',
          message: 'Lobby expired due to inactivity.',
        });
      }
    }
  }
  for (const code of result.terminatedCodes) {
    clearMatchTimer(code);
  }
}, 2000);

const heartbeatTimer = setInterval(() => {
  for (const client of wss.clients) {
    if (aliveSockets.get(client) === false) {
      client.terminate();
      continue;
    }
    aliveSockets.set(client, false);
    client.ping();
  }
}, 25_000);

function shutdown() {
  clearInterval(sweepTimer);
  clearInterval(heartbeatTimer);
  for (const timer of matchTimers.values()) {
    clearTimeout(timer);
  }
  matchTimers.clear();
  wss.close(() => {
    server.close(() => {
      process.exit(0);
    });
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`FlagAtlas multiplayer WS server listening on ws://${HOST}:${PORT}/ws`);
});
