import { forwardRef, useCallback, useLayoutEffect, useRef } from 'react';
import { Check, Eye, Sparkles } from 'lucide-react';
import { countHintLetters } from '../lib/matching';
import type { Country, GameMode, GameStatus } from '../types/flag';

interface AnswerInputProps {
  value: string;
  mode: GameMode;
  maxQuizHints: number | null;
  status: GameStatus;
  activeCountry: Country | undefined;
  hintLevel: number;
  revealedCode: string | null;
  hintNotice: { text: string; id: number } | null;
  lastCorrect: { code: string; name: string; id: number; matchedAtMs?: number } | null;
  onChange: (value: string) => void;
  onSubmitEnter: () => void;
  onTriggerHint: () => void;
  onRevealPractice: () => void;
}

export const AnswerInput = forwardRef<HTMLInputElement, AnswerInputProps>(
  function AnswerInput(
    {
      value,
      mode,
      maxQuizHints,
      status,
      activeCountry,
      hintLevel,
      revealedCode,
      hintNotice,
      lastCorrect,
      onChange,
      onSubmitEnter,
      onTriggerHint,
      onRevealPractice,
    },
    ref,
  ) {
    const localRef = useRef<HTMLInputElement | null>(null);

    const setRefs = useCallback(
      (node: HTMLInputElement | null) => {
        localRef.current = node;
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      },
      [ref],
    );

    // Sync DOM value even when a pasted/swipe-typed single event matches from "" -> ""
    useLayoutEffect(() => {
      const el = localRef.current;
      if (el && el.value !== value) {
        el.value = value;
      }
    }, [value, lastCorrect?.id, activeCountry?.code]);

    const isInteractive = status === 'idle' || status === 'playing';
    const isRevealed =
      mode === 'practice' && activeCountry && revealedCode === activeCountry.code;
    const savedPrefix =
      activeCountry && hintLevel > 0 ? activeCountry.name.slice(0, hintLevel) : null;
    const hintsDisabled = mode === 'quiz' && maxQuizHints === 0;
    const usedLetters = activeCountry
      ? countHintLetters(activeCountry.name.slice(0, hintLevel))
      : 0;

    const hintButtonTitle = hintsDisabled
      ? 'Hints are disabled on this difficulty'
      : mode === 'quiz' && maxQuizHints === 3
        ? 'Reveal up to 3 letters (Alt)'
        : mode === 'quiz'
          ? 'Reveal first letter (Alt)'
          : 'Reveal next letter hint (Alt)';

    const hintButtonAriaLabel = hintsDisabled
      ? 'Hints disabled on this difficulty'
      : mode === 'quiz' && maxQuizHints === 3
        ? 'Reveal up to 3 letters (Alt)'
        : 'Take first-letter hint (Alt)';

    return (
      <div className="mt-3 flex w-full max-w-[500px] flex-col items-center sm:mt-4">
        <div
          className={`flex h-12 w-full items-center gap-2 rounded-full border bg-[var(--bg-surface)] pl-4 pr-1.5 transition-colors sm:h-[52px] ${
            isInteractive
              ? 'border-[var(--border-strong)] focus-within:border-[var(--focus-ring)] focus-within:ring-2 focus-within:ring-[var(--focus-ring)]/35'
              : 'border-[var(--border-subtle)] opacity-60'
          }`}
        >
          <span className="shrink-0 text-[var(--text-muted)]" aria-hidden="true">
            {lastCorrect && !value ? (
              <Check className="h-4 w-4 text-[var(--success)]" />
            ) : (
              <Sparkles className="h-4 w-4 opacity-50" />
            )}
          </span>

          <input
            ref={setRefs}
            type="text"
            value={value}
            disabled={!isInteractive}
            onChange={(e) => onChange(e.target.value.trimStart())}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSubmitEnter();
              }
            }}
            placeholder={
              status === 'paused' ? 'Paused — resume to type...' : 'Type country name...'
            }
            aria-label="Country name"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 focus:outline-none focus-visible:outline-none sm:text-base"
          />

          <button
            type="button"
            onClick={onTriggerHint}
            disabled={!isInteractive || !activeCountry || hintsDisabled}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--hint)] hover:bg-[var(--hint-soft)] hover:text-[var(--hint)] disabled:cursor-not-allowed disabled:opacity-40"
            title={hintButtonTitle}
            aria-label={hintButtonAriaLabel}
          >
            {hintsDisabled ? (
              <span>No hints</span>
            ) : (
              <>
                <span>
                  {mode === 'quiz' && maxQuizHints === 3
                    ? `Hint (${usedLetters}/3)`
                    : 'Hint'}
                </span>
                <kbd className="font-mono-tabular hidden rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)] sm:inline">
                  Alt
                </kbd>
              </>
            )}
          </button>
        </div>

        {/* Hint / Reveal / Shortcut row */}
        <div className="mt-2 flex min-h-[24px] w-full flex-wrap items-center justify-center gap-2 px-2 text-xs text-[var(--text-muted)]">
          {isRevealed && activeCountry ? (
            <span className="animate-toast-pop rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-medium text-[var(--accent)]">
              Answer: <strong>{activeCountry.name}</strong> — type it or skip
            </span>
          ) : hintNotice ? (
            <span
              key={hintNotice.id}
              className="animate-toast-pop rounded-full bg-[var(--hint-soft)] px-2.5 py-0.5 font-medium text-[var(--hint)]"
            >
              {hintNotice.text}
            </span>
          ) : savedPrefix && value === '' ? (
            <span className="animate-toast-pop rounded-full bg-[var(--hint-soft)] px-2.5 py-0.5 font-medium text-[var(--hint)]">
              {savedPrefix.length > 1
                ? `Hint active: "${savedPrefix}"`
                : `Hint active: starts with "${savedPrefix}"`}
            </span>
          ) : (
            <span className="text-center text-[11px] sm:text-xs">
              Auto-detects
              <span className="mx-1.5 opacity-50" aria-hidden="true">
                &middot;
              </span>
              <kbd className="font-mono-tabular rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 text-[10px]">
                &larr;
              </kbd>{' '}
              <kbd className="font-mono-tabular rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 text-[10px]">
                &rarr;
              </kbd>{' '}
              switch flag
              <span className="mx-1.5 opacity-50" aria-hidden="true">
                &middot;
              </span>
              {hintsDisabled ? (
                <span>No hints</span>
              ) : (
                <>
                  <kbd className="font-mono-tabular rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 text-[10px]">
                    Alt
                  </kbd>{' '}
                  hint
                </>
              )}
            </span>
          )}

          {mode === 'practice' && isInteractive && activeCountry && !isRevealed && (
            <button
              type="button"
              onClick={onRevealPractice}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <Eye className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
              <span>Reveal</span>
            </button>
          )}
        </div>
      </div>
    );
  },
);
