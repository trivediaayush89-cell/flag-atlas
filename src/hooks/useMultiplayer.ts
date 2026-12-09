import { useCallback, useEffect, useRef, useState } from 'react';
import type { Continent } from '../types/flag';
import type {
  ClientMessage,
  LobbySizePreset,
  PublicRoomState,
  ServerMessage,
} from '../../shared/multiplayerTypes';

const MP_SESSION_KEY = 'flagatlas:v1:mp_session';
const MP_NAME_KEY = 'flagatlas:v1:mp_name';

export type WsConnectionState = 'idle' | 'connecting' | 'open' | 'error' | 'closed';

interface StoredMpSession {
  code: string;
  playerId: string;
  reconnectToken: string;
}

export function loadSavedPlayerName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(MP_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function savePlayerName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MP_NAME_KEY, name);
  } catch {
    // Ignore storage errors
  }
}

function loadStoredSession(): StoredMpSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(MP_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredMpSession>;
    if (parsed.code && parsed.playerId && parsed.reconnectToken) {
      return parsed as StoredMpSession;
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredSession(session: StoredMpSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(MP_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

function clearStoredSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(MP_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

function resolveWebSocketUrl(): string {
  const envUrl = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.VITE_WS_URL;
  if (envUrl) return envUrl;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export interface UseMultiplayerOptions {
  enabled: boolean;
  inviteCode?: string | null;
}

export function useMultiplayer({ enabled, inviteCode }: UseMultiplayerOptions) {
  const [connectionState, setConnectionState] = useState<WsConnectionState>('idle');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [serverGuessedCodes, setServerGuessedCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [closedBanner, setClosedBanner] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const clockOffsetMsRef = useRef(0);
  const inviteCodeRef = useRef(inviteCode);
  inviteCodeRef.current = inviteCode;
  const reconnectAttemptsRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      clearRetryTimer();
      reconnectAttemptsRef.current = 0;
      if (wsRef.current) {
        const prev = wsRef.current;
        wsRef.current = null;
        prev.close();
      }
      setConnectionState('idle');
      return;
    }

    setConnectionState('connecting');
    const ws = new WebSocket(resolveWebSocketUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      if (wsRef.current !== ws) return;
      clearRetryTimer();
      reconnectAttemptsRef.current = 0;
      setConnectionState('open');
      setError(null);

      const stored = loadStoredSession();
      const targetInvite = inviteCodeRef.current?.toUpperCase() ?? null;
      if (stored && (!targetInvite || stored.code === targetInvite)) {
        ws.send(
          JSON.stringify({
            type: 'reconnect_room',
            code: stored.code,
            playerId: stored.playerId,
            reconnectToken: stored.reconnectToken,
          } satisfies ClientMessage),
        );
      } else if (stored && targetInvite && stored.code !== targetInvite) {
        clearStoredSession();
      }
    };

    ws.onmessage = (event) => {
      if (wsRef.current !== ws) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'session_joined': {
          clockOffsetMsRef.current = msg.serverNowMs - Date.now();
          setPlayerId(msg.playerId);
          setRoom(msg.room);
          setServerGuessedCodes(msg.guessedCodes);
          setError(null);
          setClosedBanner(null);
          saveStoredSession({
            code: msg.room.code,
            playerId: msg.playerId,
            reconnectToken: msg.reconnectToken,
          });
          break;
        }

        case 'room_state': {
          clockOffsetMsRef.current = msg.serverNowMs - Date.now();
          setRoom(msg.room);
          if (msg.room.phase === 'lobby') {
            setServerGuessedCodes([]);
          }
          if (msg.notice) {
            setNotice(msg.notice);
          }
          break;
        }

        case 'guess_result': {
          if (msg.accepted) {
            setServerGuessedCodes((prev) =>
              prev.includes(msg.code) ? prev : [...prev, msg.code],
            );
          }
          break;
        }

        case 'room_closed': {
          clearRetryTimer();
          reconnectAttemptsRef.current = 0;
          clearStoredSession();
          setRoom(null);
          setPlayerId(null);
          setServerGuessedCodes([]);
          setClosedBanner(msg.message);
          break;
        }

        case 'error': {
          if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'INVALID_SESSION') {
            clearRetryTimer();
            reconnectAttemptsRef.current = 0;
            clearStoredSession();
          }
          setError(msg.message);
          break;
        }
      }
    };

    ws.onerror = () => {
      if (wsRef.current !== ws) return;
      setConnectionState('error');
    };

    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      wsRef.current = null;
      setConnectionState((prev) => (prev === 'error' ? 'error' : 'closed'));

      const stored = loadStoredSession();
      if (stored && reconnectAttemptsRef.current < 5 && retryTimerRef.current === null) {
        const delays = [1000, 2000, 4000, 6000, 8000] as const;
        const delayMs = delays[reconnectAttemptsRef.current] ?? 8000;
        reconnectAttemptsRef.current += 1;
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          setReconnectNonce((n) => n + 1);
        }, delayMs);
      }
    };

    return () => {
      clearRetryTimer();
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      ws.close();
    };
  }, [enabled, reconnectNonce, clearRetryTimer]);

  // Synchronized countdown during active multiplayer match
  useEffect(() => {
    if (!room || room.phase !== 'playing' || room.endsAtMs === null) {
      setRemainingSec(room?.settings.durationSec ?? 0);
      return;
    }

    const computeRemaining = () => {
      const serverNow = Date.now() + clockOffsetMsRef.current;
      return Math.max(0, Math.ceil((room.endsAtMs! - serverNow) / 1000));
    };

    setRemainingSec(computeRemaining());
    const id = window.setInterval(() => {
      setRemainingSec(computeRemaining());
    }, 250);

    return () => window.clearInterval(id);
  }, [room]);

  // Auto-clear transient notices
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [notice]);

  const sendMessage = useCallback((msg: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError('Not connected to the multiplayer server. Click Retry Connection.');
      return false;
    }
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  const retryConnection = useCallback(() => {
    clearRetryTimer();
    reconnectAttemptsRef.current = 0;
    setError(null);
    setReconnectNonce((n) => n + 1);
  }, [clearRetryTimer]);

  const createRoom = useCallback(
    (opts: {
      playerName: string;
      sizePreset?: LobbySizePreset;
      regions?: Continent[];
      durationSec?: number;
    }) => {
      setClosedBanner(null);
      setError(null);
      savePlayerName(opts.playerName.trim());
      sendMessage({
        type: 'create_room',
        playerName: opts.playerName,
        sizePreset: opts.sizePreset,
        regions: opts.regions,
        durationSec: opts.durationSec,
      });
    },
    [sendMessage],
  );

  const joinRoom = useCallback(
    (code: string, playerName: string) => {
      setClosedBanner(null);
      setError(null);
      savePlayerName(playerName.trim());
      sendMessage({
        type: 'join_room',
        code,
        playerName,
      });
    },
    [sendMessage],
  );

  const updateSettings = useCallback(
    (patch: {
      sizePreset?: LobbySizePreset;
      regions?: Continent[];
      durationSec?: number;
    }) => {
      setError(null);
      sendMessage({
        type: 'update_settings',
        sizePreset: patch.sizePreset,
        regions: patch.regions,
        durationSec: patch.durationSec,
      });
    },
    [sendMessage],
  );

  const startMatch = useCallback(() => {
    setError(null);
    sendMessage({ type: 'start_match' });
  }, [sendMessage]);

  const submitGuess = useCallback(
    (code: string, guess: string, viaEnter = false): boolean => {
      return sendMessage({
        type: 'submit_guess',
        code,
        guess,
        viaEnter,
      });
    },
    [sendMessage],
  );

  const returnToLobby = useCallback(() => {
    setError(null);
    sendMessage({ type: 'return_to_lobby' });
  }, [sendMessage]);

  const kickPlayer = useCallback(
    (targetPlayerId: string) => {
      setError(null);
      sendMessage({ type: 'kick_player', targetPlayerId });
    },
    [sendMessage],
  );

  const leaveRoom = useCallback(() => {
    clearRetryTimer();
    reconnectAttemptsRef.current = 0;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leave_room' } satisfies ClientMessage));
    }
    clearStoredSession();
    setRoom(null);
    setPlayerId(null);
    setServerGuessedCodes([]);
    setError(null);
    setNotice(null);
  }, [clearRetryTimer]);

  const closeRoom = useCallback(() => {
    clearRetryTimer();
    reconnectAttemptsRef.current = 0;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'close_room' } satisfies ClientMessage));
    }
    clearStoredSession();
    setRoom(null);
    setPlayerId(null);
    setServerGuessedCodes([]);
    setError(null);
    setNotice(null);
  }, [clearRetryTimer]);

  const clearError = useCallback(() => setError(null), []);
  const clearClosedBanner = useCallback(() => setClosedBanner(null), []);

  return {
    connectionState,
    playerId,
    room,
    serverGuessedCodes,
    remainingSec,
    error,
    notice,
    closedBanner,
    retryConnection,
    createRoom,
    joinRoom,
    updateSettings,
    startMatch,
    submitGuess,
    returnToLobby,
    kickPlayer,
    leaveRoom,
    closeRoom,
    clearError,
    clearClosedBanner,
  };
}
