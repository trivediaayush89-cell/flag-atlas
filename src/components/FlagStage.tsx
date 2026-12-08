import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { getFlagSrc } from '../data/countries';
import type { Country, GameStatus } from '../types/flag';

interface FlagStageProps {
  country: Country | undefined;
  status: GameStatus;
  remainingCount: number;
  onPrev: () => void;
  onNext: () => void;
  onResume: () => void;
}

export function FlagStage({
  country,
  status,
  remainingCount,
  onPrev,
  onNext,
  onResume,
}: FlagStageProps) {
  const canNavigate = remainingCount > 1 && (status === 'idle' || status === 'playing');
  const isPaused = status === 'paused';
  const isSquare = Boolean(country?.squareFlag);

  const frameSizeClass = isSquare
    ? 'w-[min(220px,58vw)] aspect-square sm:w-auto sm:h-[clamp(174px,33vh,294px)]'
    : 'w-[min(258px,66vw)] aspect-[4/3] sm:w-auto sm:h-[clamp(174px,33vh,294px)]';

  return (
    <div className="flex w-full max-w-[740px] items-center justify-center gap-1.5 sm:gap-5">
      <button
        type="button"
        onClick={onPrev}
        disabled={!canNavigate}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-all hover:border-[var(--border-strong)] hover:bg-[var(--bg-mat)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 sm:h-12 sm:w-12"
        aria-label="Previous flag"
        title="Previous flag (Left Arrow)"
      >
        <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      </button>

      <div
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-mat)] p-2 sm:p-3.5"
        style={{ boxShadow: 'var(--stage-shadow)' }}
      >
        {isPaused ? (
          <div
            className={`${frameSizeClass} flex flex-col items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-center`}
          >
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-mat)] text-[var(--text-muted)]">
              <Pause className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">Quiz Paused</p>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Flag hidden while timer is stopped
            </p>
            <button
              type="button"
              onClick={onResume}
              className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Resume</span>
            </button>
          </div>
        ) : country ? (
          <div
            key={country.code}
            className={`${frameSizeClass} animate-flag-enter relative flex items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-mat)]`}
          >
            <img
              src={getFlagSrc(country, 'stage')}
              alt="Country flag to identify"
              draggable={false}
              className={`block h-full w-full select-none ${
                country.nonRectangular ? 'object-contain p-1' : 'object-cover'
              }`}
            />
            {!country.nonRectangular && (
              <span
                className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-inset ring-black/10 dark:ring-white/10"
                aria-hidden="true"
              />
            )}
          </div>
        ) : (
          <div
            className={`${frameSizeClass} flex items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-muted)]`}
          >
            Session complete
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onNext}
        disabled={!canNavigate}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-all hover:border-[var(--border-strong)] hover:bg-[var(--bg-mat)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 sm:h-12 sm:w-12"
        aria-label="Next flag"
        title="Next flag (Right Arrow)"
      >
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
}
