import { useEffect, useState } from 'react';
import { Crown, RotateCcw, Trophy } from 'lucide-react';
import type { PublicRoomState } from '../../../shared/multiplayerTypes';
import { COUNTRY_BY_CODE, getFlagSrc } from '../../data/countries';
import { formatClock } from '../../lib/format';

interface MultiplayerResultsProps {
  room: PublicRoomState;
  playerId: string;
  serverGuessedCodes: readonly string[];
  notice?: string | null;
  onReturnToLobby: () => void;
  onLeaveRoom: () => void;
  onCloseRoom: () => void;
}

export function MultiplayerResults({
  room,
  playerId,
  serverGuessedCodes,
  notice,
  onReturnToLobby,
  onLeaveRoom,
  onCloseRoom,
}: MultiplayerResultsProps) {
  const [confirmClose, setConfirmClose] = useState(false);

  const isHost = room.hostId === playerId;
  const hostPlayer = room.players.find((p) => p.id === room.hostId);
  const totalFlags = room.deck.length || room.settings.totalFlags;
  const guessedSet = new Set(serverGuessedCodes);
  const missedCountries = room.deck
    .filter((code) => !guessedSet.has(code))
    .map((code) => COUNTRY_BY_CODE[code])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  useEffect(() => {
    if (!confirmClose) return;
    const id = window.setTimeout(() => setConfirmClose(false), 3200);
    return () => window.clearTimeout(id);
  }, [confirmClose]);

  return (
    <div className="atlas-scroll flex w-full flex-1 items-start justify-center overflow-y-auto px-3 py-4 sm:items-center sm:px-6 sm:py-6">
      <div className="w-full max-w-[740px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Match Complete
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {room.endReason === 'all_finished'
                ? 'All players finished'
                : 'Timer expired — all scores auto-submitted'}{' '}
              &middot; Room <span className="font-mono-tabular font-semibold">{room.code}</span>{' '}
              &middot; {room.settings.regions.join(', ')}
            </p>
          </div>

          <span className="font-mono-tabular rounded-lg bg-[var(--bg-mat)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)]">
            {totalFlags} flags
          </span>
        </div>

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="mx-5 mt-4 truncate rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)]"
          >
            {notice}
          </div>
        )}

        {/* Leaderboard + Missed Flags */}
        <div className="space-y-5 p-5">
          <div>
            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Final Leaderboard
            </h2>
            <ul className="space-y-2">
              {room.leaderboard.map((entry) => {
                const isWinner = entry.rank === 1 && entry.score > 0;
                const isMe = entry.id === playerId;
                return (
                  <li
                    key={entry.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                      isWinner
                        ? 'border-[var(--success)]/45 bg-[var(--success-soft)]/45'
                        : isMe
                          ? 'border-[var(--accent)]/45 bg-[var(--accent-soft)]/50'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`font-mono-tabular inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          isWinner
                            ? 'bg-[var(--success)] text-white'
                            : 'bg-[var(--bg-mat)] text-[var(--text-primary)]'
                        }`}
                      >
                        {isWinner ? <Trophy className="h-3.5 w-3.5" aria-hidden="true" /> : `#${entry.rank}`}
                      </span>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-[var(--text-primary)]">
                            {entry.name}
                          </span>
                          {isMe && (
                            <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                              You
                            </span>
                          )}
                          {entry.isHost && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[var(--hint-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--hint)]">
                              <Crown className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Host</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="font-mono-tabular flex items-center gap-4 text-xs">
                      <div className="text-right">
                        <div className="text-sm font-bold text-[var(--text-primary)]">
                          {entry.score}{' '}
                          <span className="text-xs font-medium text-[var(--text-muted)]">
                            / {totalFlags}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {entry.accuracyPct}% &middot; {formatClock(entry.elapsedSec)}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {missedCountries.length > 0 && (
            <div>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Your Missed Flags ({missedCountries.length})
              </h2>
              <div className="atlas-scroll grid max-h-[210px] grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 sm:grid-cols-3">
                {missedCountries.map((country) => (
                  <div
                    key={country.code}
                    className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5"
                  >
                    <span className="inline-flex h-[22px] w-[30px] shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-mat)]">
                      <img
                        src={getFlagSrc(country, 'thumb')}
                        alt=""
                        loading="lazy"
                        className={`h-full w-full ${
                          country.nonRectangular ? 'object-contain p-[1px]' : 'object-cover'
                        }`}
                      />
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text-primary)]"
                      title={country.name}
                    >
                      {country.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-3">
          {isHost ? (
            <>
              <span className="text-xs text-[var(--text-muted)]">
                Keep the same room code for a rematch or close the lobby.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {room.players.length > 1 && (
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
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
                      : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {confirmClose ? 'Confirm Close?' : 'Close Lobby'}
                </button>

                <button
                  type="button"
                  onClick={onReturnToLobby}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Back to Lobby (Rematch)</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="text-xs font-medium text-[var(--text-muted)]">
                Waiting for <strong className="text-[var(--text-primary)]">{hostPlayer?.name ?? 'host'}</strong> to return to the lobby...
              </span>
              <button
                type="button"
                onClick={onLeaveRoom}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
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
