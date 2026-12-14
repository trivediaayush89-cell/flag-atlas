import { useEffect, useRef } from 'react';
import { AlertCircle } from 'lucide-react';

interface TimeUpOverlayProps {
  open: boolean;
  mode: 'quiz' | 'multiplayer';
  score: number;
  total: number;
  onContinue: () => void;
}

export function TimeUpOverlay({
  open,
  mode,
  score,
  total,
  onContinue,
}: TimeUpOverlayProps) {
  const canDismissRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      canDismissRef.current = false;
      return;
    }

    canDismissRef.current = false;
    const guardTimer = window.setTimeout(() => {
      canDismissRef.current = true;
    }, 450);

    const autoTimer = window.setTimeout(() => {
      onContinue();
    }, 2800);

    const handleKey = (e: KeyboardEvent) => {
      if (!canDismissRef.current) return;
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        onContinue();
      }
    };

    window.addEventListener('keydown', handleKey);
    requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }));

    return () => {
      window.clearTimeout(guardTimer);
      window.clearTimeout(autoTimer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onContinue]);

  if (!open) return null;

  return (
    <div
      className="animate-timeup-fade fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="timeup-title"
    >
      <div className="animate-timeup-pop w-full max-w-[360px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-2xl">
        <div
          className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-[var(--danger-soft)] text-[var(--danger)] ring-8 ring-[var(--danger-soft)]/55"
          aria-hidden="true"
        >
          <AlertCircle className="h-11 w-11 stroke-[2.2]" />
        </div>

        <h2
          id="timeup-title"
          className="text-2xl font-bold tracking-tight text-[var(--text-primary)]"
        >
          Time&rsquo;s Up!
        </h2>

        <p className="mt-1.5 text-sm text-[var(--text-muted)]">
          {mode === 'multiplayer' ? (
            <>
              All scores auto-submitted &middot; Your score:{' '}
              <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                {score} / {total}
              </span>
            </>
          ) : (
            <>
              You identified{' '}
              <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                {score}
              </span>{' '}
              of{' '}
              <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                {total}
              </span>{' '}
              flags.
            </>
          )}
        </p>

        <div className="mt-5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-mat)]">
          <div className="animate-timeup-bar h-full w-full rounded-full bg-[var(--danger)]" />
        </div>

        <button
          ref={buttonRef}
          type="button"
          onClick={() => {
            if (!canDismissRef.current) return;
            onContinue();
          }}
          className="mt-4 inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)]"
        >
          {mode === 'multiplayer' ? 'View Leaderboard' : 'View Results'}
        </button>
      </div>
    </div>
  );
}
