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

interface ClaimRoomResponse {
  code: string;
  playerId: string;
  reconnectToken: string;
  room: PublicRoomState;
  serverNowMs: number;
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

function resolveMultiplayerEndpoints(): { httpBase: string; wsBase: string } {
  const rawEnv = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.VITE_WS_URL?.trim();

  if (rawEnv) {
    let base = rawEnv.replace(/\/+$/, '').replace(/\/ws$/i, '');
    if (base.startsWith('wss://')) {
      return {
        wsBase: base,
        httpBase: `https://${base.slice('wss://'.length)}`,
      };
    }
    if (base.startsWith('ws://')) {
      return {
        wsBase: base,
        httpBase: `http://${base.slice('ws://'.length)}`,
      };
    }
    if (base.startsWith('https://')) {
      return {
        httpBase: base,
        wsBase: `wss://${base.slice('https://'.length)}`,
      };
    }
    if (base.startsWith('http://')) {
      return {
        httpBase: base,
        wsBase: `ws://${base.slice('http://'.length)}`,
      };
    }
    base = `https://${base}`;
    return {
      httpBase: base,
      wsBase: `wss://${base.slice('https://'.length)}`,
    };
  }

  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return {
    httpBase: window.location.origin,
    wsBase: `${wsProto}//${window.location.host}`,
  };
}

export interface UseMultiplayerOptions {
  enabled: boolean;
  inviteCode?: string | null;
}

export interface MultiplayerNotice {
  id: number;
  text: string;
}

export function useMultiplayer({ enabled, inviteCode }: UseMultiplayerOptions) {
  const [connectionState, setConnectionState] = useState<WsConnectionState>('idle');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [serverGuessedCodes, setServerGuessedCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notices, setNotices] = useState<MultiplayerNotice[]>([]);
  const [closedBanner, setClosedBanner] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [healthNonce, setHealthNonce] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const clockOffsetMsRef = useRef(0);
  const inviteCodeRef = useRef(inviteCode);
  inviteCodeRef.current = inviteCode;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const reconnectAttemptsRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const sessionPhaseRef = useRef<'none' | 'joining' | 'joined'>('none');
  const noticeIdRef = useRef(0);
  const noticeTimersRef = useRef<Map<number, number>>(new Map());

  const clearAllNotices = useCallback(() => {
    for (const timerId of noticeTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    noticeTimersRef.current.clear();
    setNotices([]);
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const closeActiveSocket = useCallback(() => {
    const prev = wsRef.current;
    wsRef.current = null;
    if (prev) {
      prev.close();
    }
  }, []);

  const openRoomSocket = useCallback(
    (code: string, initialMsg: ClientMessage, mode: 'joining' | 'joined') => {
      if (!enabledRef.current) return;

      clearRetryTimer();
      closeActiveSocket();
      sessionPhaseRef.current = mode;
      setConnectionState('connecting');

      const { wsBase } = resolveMultiplayerEndpoints();
      const ws = new WebSocket(`${wsBase}/ws/room/${code.toUpperCase()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        clearRetryTimer();
        reconnectAttemptsRef.current = 0;
        setConnectionState('open');
        setError(null);
        ws.send(JSON.stringify(initialMsg));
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
            sessionPhaseRef.current = 'joined';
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
              const nextNotice: MultiplayerNotice = {
                id: ++noticeIdRef.current,
                text: msg.notice,
              };
              setNotices((prev) => [...prev, nextNotice].slice(-3));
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
            sessionPhaseRef.current = 'none';
            wsRef.current = null;
            ws.close();
            clearStoredSession();
            setRoom(null);
            setPlayerId(null);
            setServerGuessedCodes([]);
            clearAllNotices();
            setClosedBanner(msg.message);
            setConnectionState(enabledRef.current ? 'open' : 'idle');
            break;
          }

          case 'error': {
            const wasJoining = sessionPhaseRef.current === 'joining';
            if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'INVALID_SESSION') {
              clearRetryTimer();
              reconnectAttemptsRef.current = 0;
              clearStoredSession();
              if (sessionPhaseRef.current === 'joined') {
                sessionPhaseRef.current = 'none';
                wsRef.current = null;
                ws.close();
                setRoom(null);
                setPlayerId(null);
                setServerGuessedCodes([]);
                clearAllNotices();
                setConnectionState(enabledRef.current ? 'open' : 'idle');
              }
            }
            setError(msg.message);
            if (wasJoining) {
              sessionPhaseRef.current = 'none';
              wsRef.current = null;
              ws.close();
              setConnectionState(enabledRef.current ? 'open' : 'idle');
            }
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

        if (sessionPhaseRef.current === 'joining') {
          sessionPhaseRef.current = 'none';
          setConnectionState('error');
          setError('Unable to reach multiplayer server right now. Click Retry.');
          return;
        }

        setConnectionState((prev) => (prev === 'error' ? 'error' : 'closed'));

        const stored = loadStoredSession();
        if (
          enabledRef.current &&
          stored &&
          reconnectAttemptsRef.current < 5 &&
          retryTimerRef.current === null
        ) {
          const delays = [1000, 2000, 4000, 6000, 8000] as const;
          const delayMs = delays[reconnectAttemptsRef.current] ?? 8000;
          reconnectAttemptsRef.current += 1;
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            const latest = loadStoredSession();
            if (!enabledRef.current || !latest) return;
            openRoomSocket(
              latest.code,
              {
                type: 'reconnect_room',
                code: latest.code,
                playerId: latest.playerId,
                reconnectToken: latest.reconnectToken,
              },
              'joined',
            );
          }, delayMs);
        }
      };
    },
    [clearRetryTimer, closeActiveSocket],
  );

  // Restore stored room session OR perform stateless /health check when Multiplayer is active
  useEffect(() => {
    if (!enabled) {
      clearRetryTimer();
      reconnectAttemptsRef.current = 0;
      sessionPhaseRef.current = 'none';
      closeActiveSocket();
      clearAllNotices();
      setConnectionState('idle');
      return;
    }

    const stored = loadStoredSession();
    const targetInvite = inviteCodeRef.current?.toUpperCase() ?? null;
    if (stored && (!targetInvite || stored.code === targetInvite)) {
      openRoomSocket(
        stored.code,
        {
          type: 'reconnect_room',
          code: stored.code,
          playerId: stored.playerId,
          reconnectToken: stored.reconnectToken,
        },
        'joined',
      );
      return () => {
        clearRetryTimer();
        closeActiveSocket();
      };
    }

    if (stored && targetInvite && stored.code !== targetInvite) {
      clearStoredSession();
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 6000);
    setConnectionState('connecting');

    const { httpBase } = resolveMultiplayerEndpoints();
    void fetch(`${httpBase}/health`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted || !enabledRef.current) return;
        if (res.ok) {
          setConnectionState('open');
          setError(null);
        } else {
          setConnectionState('error');
        }
      })
      .catch(() => {
        if (controller.signal.aborted || !enabledRef.current) return;
        setConnectionState('error');
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
      clearRetryTimer();
      closeActiveSocket();
    };
  }, [enabled, healthNonce, openRoomSocket, clearRetryTimer, closeActiveSocket]);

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

  // Synchronously close socket when closing/leaving tab mid-session
  useEffect(() => {
    if (!enabled) return;
    const handlePageHide = () => {
      if (sessionPhaseRef.current !== 'joined') return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        clearStoredSession();
        sessionPhaseRef.current = 'none';
        wsRef.current = null;
        try {
          ws.close(1000, 'Tab closed');
        } catch {
          // Ignore close errors during page teardown
        }
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [enabled]);

  // Visibility-aware auto-dismiss for transient room notices (preserves while tab is hidden)
  useEffect(() => {
    const timers = noticeTimersRef.current;
    const activeIds = new Set(notices.map((n) => n.id));
    for (const [id, timerId] of timers.entries()) {
      if (!activeIds.has(id)) {
        window.clearTimeout(timerId);
        timers.delete(id);
      }
    }

    const syncTimers = () => {
      if (document.visibilityState !== 'visible') {
        for (const [id, timerId] of timers.entries()) {
          window.clearTimeout(timerId);
          timers.delete(id);
        }
        return;
      }
      for (const item of notices) {
        if (timers.has(item.id)) continue;
        const timerId = window.setTimeout(() => {
          timers.delete(item.id);
          setNotices((prev) => prev.filter((n) => n.id !== item.id));
        }, 5500);
        timers.set(item.id, timerId);
      }
    };

    syncTimers();
    document.addEventListener('visibilitychange', syncTimers);
    return () => {
      document.removeEventListener('visibilitychange', syncTimers);
    };
  }, [notices]);

  useEffect(() => {
    return () => {
      for (const timerId of noticeTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      noticeTimersRef.current.clear();
    };
  }, []);

  const sendMessage = useCallback((msg: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError('Not connected to the multiplayer server. Click Retry.');
      return false;
    }
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  const retryConnection = useCallback(() => {
    clearRetryTimer();
    reconnectAttemptsRef.current = 0;
    setError(null);

    const stored = loadStoredSession();
    if (stored) {
      openRoomSocket(
        stored.code,
        {
          type: 'reconnect_room',
          code: stored.code,
          playerId: stored.playerId,
          reconnectToken: stored.reconnectToken,
        },
        'joined',
      );
    } else {
      setHealthNonce((n) => n + 1);
    }
  }, [clearRetryTimer, openRoomSocket]);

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

      const { httpBase } = resolveMultiplayerEndpoints();
      void fetch(`${httpBase}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: opts.playerName,
          sizePreset: opts.sizePreset,
          regions: opts.regions,
          durationSec: opts.durationSec,
        }),
      })
        .then(async (res) => {
          const data = (await res.json()) as Partial<ClaimRoomResponse> & { message?: string };
          if (!enabledRef.current) return;
          if (!res.ok || !data.code || !data.playerId || !data.reconnectToken || !data.room) {
            setError(data.message ?? 'Unable to create lobby. Please try again.');
            return;
          }

          clockOffsetMsRef.current = (data.serverNowMs ?? Date.now()) - Date.now();
          setPlayerId(data.playerId);
          setRoom(data.room);
          setServerGuessedCodes([]);
          saveStoredSession({
            code: data.code,
            playerId: data.playerId,
            reconnectToken: data.reconnectToken,
          });

          openRoomSocket(
            data.code,
            {
              type: 'reconnect_room',
              code: data.code,
              playerId: data.playerId,
              reconnectToken: data.reconnectToken,
            },
            'joined',
          );
        })
        .catch(() => {
          if (!enabledRef.current) return;
          setConnectionState('error');
          setError('Unable to reach multiplayer server. Click Retry to reconnect.');
        });
    },
    [openRoomSocket],
  );

  const joinRoom = useCallback(
    (code: string, playerName: string) => {
      setClosedBanner(null);
      setError(null);
      savePlayerName(playerName.trim());
      const normalized = code.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4);
      if (normalized.length !== 4) {
        setError('Enter a 4-letter lobby code.');
        return;
      }

      openRoomSocket(
        normalized,
        {
          type: 'join_room',
          code: normalized,
          playerName,
        },
        'joining',
      );
    },
    [openRoomSocket],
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

  const finishMatchEarly = useCallback(() => {
    setError(null);
    sendMessage({ type: 'finish_player' });
  }, [sendMessage]);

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
    sessionPhaseRef.current = 'none';
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leave_room' } satisfies ClientMessage));
    }
    ws?.close();
    clearStoredSession();
    setRoom(null);
    setPlayerId(null);
    setServerGuessedCodes([]);
    setError(null);
    clearAllNotices();
    setConnectionState(enabledRef.current ? 'open' : 'idle');
  }, [clearRetryTimer, clearAllNotices]);

  const closeRoom = useCallback(() => {
    clearRetryTimer();
    reconnectAttemptsRef.current = 0;
    sessionPhaseRef.current = 'none';
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'close_room' } satisfies ClientMessage));
    }
    ws?.close();
    clearStoredSession();
    setRoom(null);
    setPlayerId(null);
    setServerGuessedCodes([]);
    setError(null);
    clearAllNotices();
    setConnectionState(enabledRef.current ? 'open' : 'idle');
  }, [clearRetryTimer, clearAllNotices]);

  const clearError = useCallback(() => setError(null), []);
  const clearClosedBanner = useCallback(() => setClosedBanner(null), []);

  return {
    connectionState,
    playerId,
    room,
    serverGuessedCodes,
    remainingSec,
    error,
    notices,
    notice: notices[notices.length - 1]?.text ?? null,
    closedBanner,
    retryConnection,
    createRoom,
    joinRoom,
    updateSettings,
    startMatch,
    submitGuess,
    finishMatchEarly,
    returnToLobby,
    kickPlayer,
    leaveRoom,
    closeRoom,
    clearError,
    clearClosedBanner,
  };
}
