import { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, RefreshCw, Users, Wifi, WifiOff } from 'lucide-react';
import { normalizeRoomCode, validatePlayerName } from '../../../shared/moderation';
import {
  DEFAULT_SIZE_PRESET,
  LOBBY_SIZE_ORDER,
  LOBBY_SIZE_PRESETS,
  type LobbySizePreset,
} from '../../../shared/multiplayerTypes';
import type { WsConnectionState } from '../../hooks/useMultiplayer';

interface MultiplayerHubProps {
  initialName: string;
  initialJoinCode: string | null;
  connectionState: WsConnectionState;
  error: string | null;
  closedBanner: string | null;
  onRetryConnection: () => void;
  onClearError: () => void;
  onClearClosedBanner: () => void;
  onCreateRoom: (opts: { playerName: string; sizePreset: LobbySizePreset }) => void;
  onJoinRoom: (code: string, playerName: string) => void;
}

type HubTab = 'host' | 'join';

export function MultiplayerHub({
  initialName,
  initialJoinCode,
  connectionState,
  error,
  closedBanner,
  onRetryConnection,
  onClearError,
  onClearClosedBanner,
  onCreateRoom,
  onJoinRoom,
}: MultiplayerHubProps) {
  const [tab, setTab] = useState<HubTab>(initialJoinCode ? 'join' : 'host');
  const [playerName, setPlayerName] = useState(initialName);
  const [sizePreset, setSizePreset] = useState<LobbySizePreset>(DEFAULT_SIZE_PRESET);
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [touchedName, setTouchedName] = useState(false);

  useEffect(() => {
    if (initialJoinCode) {
      setTab('join');
      setJoinCode(normalizeRoomCode(initialJoinCode));
    }
  }, [initialJoinCode]);

  const nameCheck = validatePlayerName(playerName);
  const showNameError = touchedName && !nameCheck.ok;
  const isConnected = connectionState === 'open';
  const normalizedCode = normalizeRoomCode(joinCode);
  const canJoin = isConnected && nameCheck.ok && normalizedCode.length === 4;
  const canHost = isConnected && nameCheck.ok;

  const submitHost = () => {
    setTouchedName(true);
    if (!nameCheck.ok || !isConnected) return;
    onCreateRoom({ playerName: nameCheck.name, sizePreset });
  };

  const submitJoin = () => {
    setTouchedName(true);
    if (!nameCheck.ok || normalizedCode.length !== 4 || !isConnected) return;
    onJoinRoom(normalizedCode, nameCheck.name);
  };

  const handleHostSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitHost();
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitJoin();
  };

  return (
    <div className="atlas-scroll flex w-full flex-1 items-start justify-center overflow-y-auto px-3 py-4 sm:items-center sm:px-6 sm:py-6">
      <div className="w-full max-w-[480px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm sm:p-6">
        <div className="mb-4">
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
            Multiplayer Flag Battle
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
            No account or sign-in required. Pick a display name, then host a lobby or join with a
            4-letter code.
          </p>
        </div>

        {/* Connection banner (shown while connecting or offline) */}
        {connectionState !== 'open' && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-[var(--text-muted)]">
              {connectionState === 'connecting' ? (
                <>
                  <Wifi className="h-4 w-4 animate-pulse text-[var(--accent)]" aria-hidden="true" />
                  <span>Connecting to multiplayer server...</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-4 w-4 text-[var(--danger)]" aria-hidden="true" />
                  <span>
                    {typeof window !== 'undefined' &&
                    (window.location.hostname === 'localhost' ||
                      window.location.hostname === '127.0.0.1')
                      ? 'Server offline. Run npm run dev:full locally.'
                      : 'Multiplayer server unavailable right now. Click Retry to reconnect.'}
                  </span>
                </>
              )}
            </div>
            {connectionState !== 'connecting' && (
              <button
                type="button"
                onClick={onRetryConnection}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {/* Room closed notice */}
        {closedBanner && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--hint-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--hint)]"
          >
            <span>{closedBanner}</span>
            <button
              type="button"
              onClick={onClearClosedBanner}
              className="shrink-0 font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Server error */}
        {error && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--danger)]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={onClearError}
              className="shrink-0 font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Display Name */}
        <div className="mb-4">
          <label
            htmlFor="mp-display-name"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
          >
            Display Name
          </label>
          <input
            id="mp-display-name"
            type="text"
            value={playerName}
            maxLength={20}
            onChange={(e) => {
              setPlayerName(e.target.value);
              if (error) onClearError();
            }}
            onBlur={() => {
              if (playerName.trim().length > 0) setTouchedName(true);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (tab === 'host') {
                submitHost();
              } else {
                submitJoin();
              }
            }}
            placeholder="Enter your name..."
            autoComplete="off"
            spellCheck={false}
            className={`h-10 w-full rounded-xl border bg-[var(--bg-canvas)] px-3.5 text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 ${
              showNameError
                ? 'border-[var(--danger)] focus:ring-[var(--danger)]/25'
                : 'border-[var(--border-subtle)] focus:border-[var(--accent)] focus:ring-[var(--accent)]/25'
            }`}
          />
          <p
            className={`mt-1 text-[11px] ${
              showNameError ? 'font-medium text-[var(--danger)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {showNameError
              ? nameCheck.error
              : '2–20 characters · Respectful names only (no slurs or profanity)'}
          </p>
        </div>

        {/* Host / Join Tabs */}
        <div
          className="mb-4 grid grid-cols-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1"
          role="tablist"
          aria-label="Lobby action"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'host'}
            onClick={() => {
              setTab('host');
              onClearError();
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
              tab === 'host'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Host Lobby
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'join'}
            onClick={() => {
              setTab('join');
              onClearError();
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
              tab === 'join'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Join Lobby
          </button>
        </div>

        {tab === 'host' ? (
          <form onSubmit={handleHostSubmit} className="space-y-4">
            <div>
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Lobby Size
              </span>
              <div className="grid grid-cols-4 gap-2">
                {LOBBY_SIZE_ORDER.map((id) => {
                  const cfg = LOBBY_SIZE_PRESETS[id];
                  const active = sizePreset === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSizePreset(id)}
                      aria-pressed={active}
                      className={`flex flex-col items-center rounded-xl border px-2 py-2.5 text-center transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <span className="font-mono-tabular text-sm font-bold">{cfg.label}</span>
                      <span className="text-[10px] font-medium opacity-80">{cfg.caption}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                You can customize regions and match timer inside the lobby. Hints are turned off for
                all multiplayer battles.
              </p>
            </div>

            <button
              type="submit"
              disabled={!canHost}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>Create Lobby &amp; Generate Code</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleJoinSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="mp-room-code"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
              >
                4-Letter Room Code
              </label>
              <input
                id="mp-room-code"
                type="text"
                value={normalizedCode}
                maxLength={4}
                onChange={(e) => {
                  setJoinCode(normalizeRoomCode(e.target.value));
                  if (error) onClearError();
                }}
                placeholder="ABCD"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="font-mono-tabular h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 text-center text-2xl font-bold uppercase tracking-[0.3em] text-[var(--text-primary)] placeholder:tracking-[0.25em] placeholder:text-[var(--text-muted)]/45 focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25"
              />
              <p className="mt-1.5 text-center text-[11px] text-[var(--text-muted)]">
                Enter the 4 alphabetical letters shared by the lobby host.
              </p>
            </div>

            <button
              type="submit"
              disabled={!canJoin}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>Join Lobby</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
