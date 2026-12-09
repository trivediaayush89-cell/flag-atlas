import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Crown,
  Lock,
  Play,
  Share2,
  UserX,
} from 'lucide-react';
import {
  LOBBY_SIZE_ORDER,
  LOBBY_SIZE_PRESETS,
  MAX_TIMER_SEC,
  MIN_TIMER_SEC,
  TIMER_PRESET_MINUTES,
  type LobbySizePreset,
  type PublicRoomState,
} from '../../../shared/multiplayerTypes';
import { CONTINENTS, getRegionCounts } from '../../data/countries';
import type { Continent } from '../../types/flag';

interface LobbyRoomProps {
  room: PublicRoomState;
  playerId: string;
  error: string | null;
  notice: string | null;
  onClearError: () => void;
  onUpdateSettings: (patch: {
    sizePreset?: LobbySizePreset;
    regions?: Continent[];
    durationSec?: number;
  }) => void;
  onStartMatch: () => void;
  onKickPlayer: (targetPlayerId: string) => void;
  onLeaveRoom: () => void;
  onCloseRoom: () => void;
}

const REGION_COUNTS = getRegionCounts();

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function LobbyRoom({
  room,
  playerId,
  error,
  notice,
  onClearError,
  onUpdateSettings,
  onStartMatch,
  onKickPlayer,
  onLeaveRoom,
  onCloseRoom,
}: LobbyRoomProps) {
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [customMinDraft, setCustomMinDraft] = useState(() =>
    String(Number((room.settings.durationSec / 60).toFixed(1))),
  );

  const isHost = room.hostId === playerId;
  const hostPlayer = room.players.find((p) => p.id === room.hostId);

  useEffect(() => {
    setCustomMinDraft(String(Number((room.settings.durationSec / 60).toFixed(1))));
  }, [room.settings.durationSec]);

  useEffect(() => {
    if (!copiedType) return;
    const id = window.setTimeout(() => setCopiedType(null), 2000);
    return () => window.clearTimeout(id);
  }, [copiedType]);

  useEffect(() => {
    if (!confirmClose) return;
    const id = window.setTimeout(() => setConfirmClose(false), 3200);
    return () => window.clearTimeout(id);
  }, [confirmClose]);

  const allContinentsSelected = room.settings.regions.length === CONTINENTS.length;
  const durationMinutesLabel = useMemo(() => {
    const mins = room.settings.durationSec / 60;
    return Number.isInteger(mins) ? `${mins} min` : `${room.settings.durationSec}s`;
  }, [room.settings.durationSec]);

  const handleCopyCode = async () => {
    const ok = await copyText(room.code);
    if (ok) setCopiedType('code');
  };

  const handleShareLink = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?join=${room.code}`;
    const ok = await copyText(shareUrl);
    if (ok) setCopiedType('link');
  };

  const handleToggleRegion = (continent: Continent) => {
    if (!isHost) return;
    const current = new Set(room.settings.regions);
    if (current.has(continent)) {
      if (current.size <= 1) return;
      current.delete(continent);
    } else {
      current.add(continent);
    }
    const ordered = CONTINENTS.filter((c) => current.has(c));
    onUpdateSettings({ regions: ordered });
  };

  const handleSelectAllRegions = () => {
    if (!isHost || allContinentsSelected) return;
    onUpdateSettings({ regions: [...CONTINENTS] });
  };

  const applyCustomMinutes = () => {
    if (!isHost) return;
    const parsed = Number.parseFloat(customMinDraft);
    if (!Number.isFinite(parsed)) {
      setCustomMinDraft(String(Number((room.settings.durationSec / 60).toFixed(1))));
      return;
    }
    const clampedSec = Math.max(
      MIN_TIMER_SEC,
      Math.min(MAX_TIMER_SEC, Math.round(parsed * 60)),
    );
    setCustomMinDraft(String(Number((clampedSec / 60).toFixed(1))));
    onUpdateSettings({ durationSec: clampedSec });
  };

  const openSeats = Math.max(0, room.settings.maxPlayers - room.players.length);

  return (
    <div className="atlas-scroll flex w-full flex-1 items-start justify-center overflow-y-auto px-3 py-4 sm:items-center sm:px-6 sm:py-6">
      <div className="w-full max-w-[820px] space-y-4">
        {/* Top Room Code & Share Bar */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
            Lobby Code
          </span>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                title="Copy 4-letter lobby code"
                className="group inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 transition-colors hover:border-[var(--border-strong)]"
              >
                <span className="font-mono-tabular text-2xl font-bold tracking-[0.22em] text-[var(--text-primary)] sm:text-3xl">
                  {room.code}
                </span>
                {copiedType === 'code' ? (
                  <Check className="h-4 w-4 text-[var(--success)]" aria-hidden="true" />
                ) : (
                  <Copy
                    className="h-4 w-4 text-[var(--text-muted)] group-hover:text-[var(--text-primary)]"
                    aria-hidden="true"
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleShareLink()}
                className={`inline-flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                  copiedType === 'link'
                    ? 'border-[var(--success)] bg-[var(--success-soft)] text-[var(--success)]'
                    : 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)]'
                }`}
              >
                {copiedType === 'link' ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Invite Link Copied!</span>
                  </>
                ) : (
                  <>
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Share Code Link</span>
                  </>
                )}
              </button>
            </div>

            <div className="font-mono-tabular flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
              <span className="inline-flex h-9 items-center rounded-lg bg-[var(--bg-mat)] px-2.5 font-semibold text-[var(--text-primary)]">
                {room.players.length} / {room.settings.maxPlayers} players
              </span>
              <span className="inline-flex h-9 items-center rounded-lg bg-[var(--bg-mat)] px-2.5">
                {room.settings.totalFlags} flags &middot; {durationMinutesLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Notice / Error Strip */}
        {(notice || error) && (
          <div className="space-y-2">
            {notice && (
              <div
                role="status"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--accent-soft)] px-4 py-2 text-xs font-medium text-[var(--accent)]"
              >
                {notice}
              </div>
            )}
            {error && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-4 py-2 text-xs font-medium text-[var(--danger)]"
              >
                <span>{error}</span>
                <button type="button" onClick={onClearError} className="font-semibold underline">
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}

        {/* Two-column Roster & Settings */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          {/* Players Roster */}
          <section
            className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 md:col-span-2"
            aria-label="Lobby players"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                Players ({room.players.length}/{room.settings.maxPlayers})
              </h2>
            </div>

            <ul className="space-y-1.5">
              {room.players.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-mat)] text-xs font-bold text-[var(--text-primary)]">
                      {p.name.slice(0, 1).toUpperCase()}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-canvas)] ${
                          p.connected ? 'bg-[var(--success)]' : 'bg-[var(--border-strong)]'
                        }`}
                        title={p.connected ? 'Connected' : 'Reconnecting'}
                      />
                    </span>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                          {p.name}
                        </span>
                        {p.id === playerId && (
                          <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                            You
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {p.isHost && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--hint-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--hint)]">
                        <Crown className="h-3 w-3" aria-hidden="true" />
                        <span>Host</span>
                      </span>
                    )}
                    {isHost && p.id !== playerId && (
                      <button
                        type="button"
                        onClick={() => onKickPlayer(p.id)}
                        title={`Remove ${p.name}`}
                        aria-label={`Remove ${p.name}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {openSeats > 0 && (
              <div className="mt-2.5 rounded-xl border border-dashed border-[var(--border-subtle)] px-3 py-2 text-center text-xs text-[var(--text-muted)]">
                {openSeats} open {openSeats === 1 ? 'spot' : 'spots'} remaining
              </div>
            )}
          </section>

          {/* Match Settings */}
          <section
            className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 md:col-span-3"
            aria-label="Match settings"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                Match Settings
              </h2>
              {!isHost && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-mat)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>Host controls settings</span>
                </span>
              )}
            </div>

            {/* Lobby Size */}
            <div>
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Lobby Size
              </span>
              <div className="grid grid-cols-4 gap-2">
                {LOBBY_SIZE_ORDER.map((id) => {
                  const cfg = LOBBY_SIZE_PRESETS[id];
                  const active = room.settings.sizePreset === id;
                  const tooSmall = cfg.maxPlayers < room.players.length;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={!isHost || tooSmall}
                      onClick={() => onUpdateSettings({ sizePreset: id })}
                      aria-pressed={active}
                      title={
                        tooSmall
                          ? `Already ${room.players.length} players in lobby`
                          : `${cfg.label} players (${cfg.caption})`
                      }
                      className={`rounded-xl border px-2 py-1.5 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="font-mono-tabular text-xs font-bold">{cfg.label}</div>
                      <div className="text-[10px] opacity-80">{cfg.caption}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Regions Multi-Select */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Regions (Multi-Select)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!isHost || allContinentsSelected}
                    onClick={handleSelectAllRegions}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors disabled:cursor-default ${
                      allContinentsSelected
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                        : 'bg-[var(--bg-mat)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:opacity-60'
                    }`}
                  >
                    All Continents ({REGION_COUNTS.Globe})
                  </button>
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
                    {room.settings.totalFlags} flags
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {CONTINENTS.map((continent) => {
                  const selected = room.settings.regions.includes(continent);
                  const isLastSelected = selected && room.settings.regions.length === 1;
                  return (
                    <button
                      key={continent}
                      type="button"
                      disabled={!isHost || isLastSelected}
                      onClick={() => handleToggleRegion(continent)}
                      aria-pressed={selected}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors disabled:cursor-not-allowed ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      } ${!isHost ? 'opacity-75' : ''}`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            selected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
                              : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                          }`}
                          aria-hidden="true"
                        >
                          {selected && <Check className="h-3 w-3" />}
                        </span>
                        <span className="truncate">{continent}</span>
                      </span>
                      <span className="font-mono-tabular shrink-0 text-[11px] opacity-80">
                        {REGION_COUNTS[continent]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Timer & Hints Off */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Match Timer
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {TIMER_PRESET_MINUTES.map((mins) => {
                    const sec = mins * 60;
                    const active = room.settings.durationSec === sec;
                    return (
                      <button
                        key={mins}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateSettings({ durationSec: sec })}
                        aria-pressed={active}
                        className={`font-mono-tabular rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {mins}m
                      </button>
                    );
                  })}

                  <label className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-muted)]">
                    <span className="sr-only">Custom timer minutes</span>
                    <input
                      type="number"
                      min={0.5}
                      max={30}
                      step={0.5}
                      disabled={!isHost}
                      value={customMinDraft}
                      onChange={(e) => setCustomMinDraft(e.target.value)}
                      onBlur={applyCustomMinutes}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          applyCustomMinutes();
                        }
                      }}
                      aria-label="Custom minutes (0.5 to 30)"
                      className="font-mono-tabular w-10 bg-transparent text-center font-semibold text-[var(--text-primary)] focus:outline-none disabled:opacity-70"
                    />
                    <span>min</span>
                  </label>
                </div>
              </div>

              <div
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)]"
                title="All hints are disabled during multiplayer battles"
              >
                <Ban className="h-3.5 w-3.5 text-[var(--danger)]" aria-hidden="true" />
                <span>Hints: Off</span>
              </div>
            </div>
          </section>
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 sm:px-5">
          {isHost ? (
            <>
              <div className="text-xs text-[var(--text-muted)]">
                {room.players.length < 2
                  ? 'Share the code to invite friends, or start immediately.'
                  : `${room.players.length} players ready · ${room.settings.totalFlags} flags · ${durationMinutesLabel}`}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {room.players.length > 1 && (
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    Leave
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (confirmClose) {
                      setConfirmClose(false);
                      onCloseRoom();
                    } else {
                      setConfirmClose(true);
                    }
                  }}
                  className={`rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                    confirmClose
                      ? 'bg-[var(--danger)] text-white'
                      : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {confirmClose ? 'Confirm Close?' : 'Close Lobby'}
                </button>

                <button
                  type="button"
                  onClick={onStartMatch}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start Match</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-xs font-medium text-[var(--text-muted)]">
                Waiting for <strong className="text-[var(--text-primary)]">{hostPlayer?.name ?? 'host'}</strong> to start the match...
              </div>
              <button
                type="button"
                onClick={onLeaveRoom}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                Leave Lobby
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
