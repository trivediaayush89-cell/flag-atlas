import { useState } from 'react';
import { Trash2, Trophy, X } from 'lucide-react';
import { DIFFICULTY_ORDER, QUIZ_DIFFICULTIES } from '../data/countries';
import { formatClock } from '../lib/format';
import type { BestRecordsMap } from '../lib/storage';

interface StatsModalProps {
  open: boolean;
  bests: BestRecordsMap;
  onClear: () => void;
  onClose: () => void;
}

export function StatsModal({ open, bests, onClear, onClose }: StatsModalProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  if (!open) return null;

  const hasAny = DIFFICULTY_ORDER.some((id) => Boolean(bests[id]));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stats-modal-title"
    >
      <div className="w-full max-w-[480px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <h2
              id="stats-modal-title"
              className="text-base font-bold tracking-tight text-[var(--text-primary)]"
            >
              Quiz Personal Bests
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              setConfirmClear(false);
              onClose();
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)]"
            aria-label="Close personal bests"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5 p-5">
          {DIFFICULTY_ORDER.map((id) => {
            const cfg = QUIZ_DIFFICULTIES[id];
            const record = bests[id];
            const pct = record && record.total > 0 ? Math.round((record.score / record.total) * 100) : 0;

            return (
              <div
                key={id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3"
              >
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">{cfg.label}</div>
                  <div className="text-xs text-[var(--text-muted)]">{cfg.description}</div>
                </div>

                {record ? (
                  <div className="text-right">
                    <div className="font-mono-tabular text-sm font-bold text-[var(--text-primary)]">
                      {record.score}/{record.total}{' '}
                      <span className="text-xs font-medium text-[var(--success)]">({pct}%)</span>
                    </div>
                    <div className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                      {formatClock(record.timeSec)} &middot; {record.cleanCount} clean
                    </div>
                  </div>
                ) : (
                  <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                    No attempts
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-3">
          {hasAny ? (
            <button
              type="button"
              onClick={() => {
                if (confirmClear) {
                  setConfirmClear(false);
                  onClear();
                } else {
                  setConfirmClear(true);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                confirmClear
                  ? 'bg-[var(--danger)] text-white'
                  : 'text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{confirmClear ? 'Confirm Clear All?' : 'Clear Scores'}</span>
            </button>
          ) : (
            <span className="text-xs text-[var(--text-muted)]">
              Finish a quiz to save your record.
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setConfirmClear(false);
              onClose();
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
