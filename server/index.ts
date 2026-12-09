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

function detachSocketFromExistingSession(ws: WebSocket): void {
  const prev = socketSessions.get(ws);
  if (!prev) return;
  socketSessions.delete(ws);
  if (playerSockets.get(prev.playerId) === ws) {
    playerSockets.delete(prev.playerId);
  }
  const outcome = roomManager.leaveRoom(prev.roomCode, prev.playerId);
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
        broadcastRoomState(res.room);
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

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        activeRooms: roomManager.getActiveRoomCount(),
      }),
    );
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 4096,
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
    const session = socketSessions.get(ws);
    if (!session) return;
    socketSessions.delete(ws);
    if (playerSockets.get(session.playerId) === ws) {
      playerSockets.delete(session.playerId);
    }
    const updated = roomManager.markDisconnected(session.roomCode, session.playerId);
    if (updated) {
      broadcastRoomState(updated);
    }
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
