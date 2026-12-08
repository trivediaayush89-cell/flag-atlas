import { Award, RotateCcw, Target, X } from 'lucide-react';
import { CONTINENTS, COUNTRY_BY_CODE, QUIZ_DIFFICULTIES, getFlagSrc } from '../data/countries';
import { formatClock } from '../lib/format';
import type { Continent, GameMode, GameStatus, GuessedEntry, PracticeRegion, QuizDifficulty } from '../types/flag';

interface ResultsModalProps {
  open: boolean;
  mode: GameMode;
  difficulty: QuizDifficulty;
  region: PracticeRegion;
  customLabel: string | null;
  status: GameStatus;
  totalCount: number;
  guessed: readonly GuessedEntry[];
  remainingCodes: readonly string[];
  elapsedSec: number;
  isNewBest: boolean;
  onPracticeMissed: (missedCodes: string[]) => void;
  onPlayAgain: () => void;
  onClose: () => void;
}

export function ResultsModal({
  open,
  mode,
  difficulty,
  region,
  customLabel,
  status,
  totalCount,
  guessed,
  remainingCodes,
  elapsedSec,
  isNewBest,
  onPracticeMissed,
  onPlayAgain,
  onClose,
}: ResultsModalProps) {
  if (!open) return null;

  const score = guessed.length;
  const accuracy = totalCount > 0 ? Math.round((score / totalCount) * 100) : 0;
  const cleanCount = guessed.filter((g) => !g.hintUsed).length;
  const hintedCount = score - cleanCount;

  const heading =
    status === 'completed'
      ? mode === 'quiz'
        ? 'World Mastery Complete'
        : `${customLabel ?? region} Complete`
      : status === 'timeout'
        ? "Time's Up"
        : 'Session Summary';

  const subtitle =
    mode === 'quiz'
      ? QUIZ_DIFFICULTIES[difficulty].label
      : customLabel
        ? `Practice · ${customLabel}`
        : `Practice · ${region}`;

  const continentStats = CONTINENTS.map((cont: Continent) => {
    let totalInSession = 0;
    let guessedInCont = 0;
    for (const entry of guessed) {
      const c = COUNTRY_BY_CODE[entry.code];
      if (c?.continent === cont) {
        totalInSession += 1;
        guessedInCont += 1;
      }
    }
    for (const code of remainingCodes) {
      const c = COUNTRY_BY_CODE[code];
      if (c?.continent === cont) {
        totalInSession += 1;
      }
    }
    return { continent: cont, guessed: guessedInCont, total: totalInSession };
  }).filter((row) => row.total > 0);

  const missedCountries = remainingCodes
    .map((code) => COUNTRY_BY_CODE[code])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="results-modal-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="results-modal-title"
                className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
              >
                {heading}
              </h2>
              {isNewBest && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--success)]">
                  <Award className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New Personal Best</span>
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs font-medium text-[var(--text-muted)]">{subtitle}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)]"
            aria-label="Close summary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="atlas-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Score Strip */}
          <div className="flex flex-wrap items-baseline justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3.5">
            <div>
              <div className="font-mono-tabular text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                {score} <span className="text-lg font-medium text-[var(--text-muted)]">/ {totalCount}</span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                  {accuracy}%
                </span>{' '}
                accuracy
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs">
              <div>
                <div className="text-[var(--text-muted)]">Clean</div>
                <div className="font-mono-tabular mt-0.5 text-base font-semibold text-[var(--success)]">
                  {cleanCount}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Hinted</div>
                <div className="font-mono-tabular mt-0.5 text-base font-semibold text-[var(--hint)]">
                  {hintedCount}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Time</div>
                <div className="font-mono-tabular mt-0.5 text-base font-semibold text-[var(--text-primary)]">
                  {formatClock(elapsedSec)}
                </div>
              </div>
            </div>
          </div>

          {/* Continent Breakdown */}
          {continentStats.length > 1 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Continent Breakdown
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {continentStats.map((row) => {
                  const pct = row.total > 0 ? Math.round((row.guessed / row.total) * 100) : 0;
                  return (
                    <div
                      key={row.continent}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-primary)]">
                          {row.continent}
                        </span>
                        <span className="font-mono-tabular text-[var(--text-muted)]">
                          {row.guessed}/{row.total} ({pct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-mat)]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor:
                              row.guessed === row.total ? 'var(--success)' : 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Missed Flags Review */}
          {missedCountries.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Missed Flags ({missedCountries.length})
                </h3>
              </div>
              <div className="atlas-scroll grid max-h-[220px] grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 sm:grid-cols-3">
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
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-3">
          {missedCountries.length > 0 && (
            <button
              type="button"
              onClick={() => onPracticeMissed(missedCountries.map((c) => c.code))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)]"
            >
              <Target className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Practice Missed ({missedCountries.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={onPlayAgain}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Play Again</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
