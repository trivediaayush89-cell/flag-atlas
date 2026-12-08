import { useEffect, useMemo, useRef, useState } from 'react';
import { COUNTRY_BY_CODE, getFlagSrc } from '../data/countries';

interface UpcomingTrayProps {
  remainingCodes: readonly string[];
  currentIndex: number;
  hasCompletedInitialPass: boolean;
  isPaused: boolean;
  onJumpToCode: (code: string) => void;
}

export function UpcomingTray({
  remainingCodes,
  currentIndex,
  hasCompletedInitialPass,
  isPaused,
  onJumpToCode,
}: UpcomingTrayProps) {
  const [manualExpand, setManualExpand] = useState(false);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const showAllUnanswered = hasCompletedInitialPass || manualExpand;
  const activeCode = remainingCodes[currentIndex];

  useEffect(() => {
    if (!hasCompletedInitialPass) {
      setManualExpand(false);
    }
  }, [hasCompletedInitialPass, remainingCodes.length === 0]);

  useEffect(() => {
    if (!showAllUnanswered || !gridRef.current) return;
    const activeEl = gridRef.current.querySelector<HTMLElement>('[data-active="true"]');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeCode, showAllUnanswered]);

  const upcomingCodes = useMemo(() => {
    const len = remainingCodes.length;
    if (len <= 1) return [];
    const count = Math.min(7, len - 1);
    const items: string[] = [];
    for (let step = 1; step <= count; step += 1) {
      const code = remainingCodes[(currentIndex + step) % len];
      if (code) items.push(code);
    }
    return items;
  }, [remainingCodes, currentIndex]);

  if (remainingCodes.length === 0) {
    return null;
  }

  if (remainingCodes.length === 1) {
    return (
      <div className="mt-3 flex h-[44px] items-center justify-center">
        <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1 text-xs font-medium text-[var(--text-muted)]">
          Final flag remaining
        </span>
      </div>
    );
  }

  if (isPaused) {
    return (
      <div className="mt-3 flex w-full max-w-[460px] flex-col items-center">
        <div className="flex w-full items-center justify-between px-1 pb-1.5">
          <span className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
            {hasCompletedInitialPass
              ? `Remaining Unanswered · ${remainingCodes.length}`
              : 'Upcoming'}
          </span>
        </div>
        <div className="flex h-[84px] w-full items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 text-xs text-[var(--text-muted)]">
          Thumbnails hidden while paused
        </div>
      </div>
    );
  }

  const rowOne = upcomingCodes.slice(0, 4);
  const rowTwo = upcomingCodes.slice(4, 7);

  const renderThumb = (code: string, labelIndex: number, isActive: boolean, compact: boolean) => {
    const country = COUNTRY_BY_CODE[code];
    if (!country) return null;

    return (
      <button
        key={code}
        type="button"
        data-active={isActive ? 'true' : undefined}
        onClick={() => onJumpToCode(code)}
        aria-label={`Jump to flag ${labelIndex + 1}`}
        className={`group relative overflow-hidden rounded-md border transition-all focus-visible:outline-2 ${
          compact
            ? 'h-[46px] w-[62px] sm:h-[54px] sm:w-[74px]'
            : 'aspect-[4/3] w-full'
        } ${
          isActive
            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-mat)] hover:-translate-y-0.5 hover:border-[var(--border-strong)]'
        }`}
      >
        <img
          src={getFlagSrc(country, 'thumb')}
          alt=""
          loading="lazy"
          draggable={false}
          className={`h-full w-full select-none ${
            country.nonRectangular ? 'object-contain p-0.5' : 'object-cover'
          }`}
        />
      </button>
    );
  };

  return (
    <section
      className="mt-3 w-full max-w-[520px] sm:mt-3.5"
      aria-label={showAllUnanswered ? 'Remaining unanswered flags' : 'Upcoming flags'}
    >
      <div className="mb-1.5 flex items-center justify-between px-1">
        <span className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
          {hasCompletedInitialPass
            ? `Remaining Unanswered · ${remainingCodes.length}`
            : manualExpand
              ? `All Unanswered · ${remainingCodes.length}`
              : 'Upcoming'}
        </span>

        {!hasCompletedInitialPass && remainingCodes.length > 8 && (
          <button
            type="button"
            onClick={() => setManualExpand((prev) => !prev)}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
          >
            {manualExpand ? 'Compact view' : `Show all (${remainingCodes.length})`}
          </button>
        )}
      </div>

      {showAllUnanswered ? (
        <div
          ref={gridRef}
          className="atlas-scroll grid max-h-[132px] grid-cols-4 gap-2 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-2 sm:max-h-[146px] sm:grid-cols-6"
        >
          {remainingCodes.map((code, idx) =>
            renderThumb(code, idx, code === activeCode, false),
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
            {rowOne.map((code, idx) => renderThumb(code, idx, false, true))}
          </div>
          {rowTwo.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
              {rowTwo.map((code, idx) => renderThumb(code, idx + 4, false, true))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
