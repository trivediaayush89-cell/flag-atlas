import { useMemo, useState } from 'react';
import { ArrowUpDown, Compass, X } from 'lucide-react';
import { COUNTRY_BY_CODE, getFlagSrc } from '../data/countries';
import type { GuessedEntry } from '../types/flag';

interface GuessedSidebarProps {
  guessed: readonly GuessedEntry[];
  totalCount: number;
  open: boolean;
  onClose: () => void;
}

type SortMode = 'recent' | 'alpha';

export function GuessedSidebar({
  guessed,
  totalCount,
  open,
  onClose,
}: GuessedSidebarProps) {
  const [sortMode, setSortMode] = useState<SortMode>('recent');

  const sortedEntries = useMemo(() => {
    if (sortMode === 'recent') {
      return guessed;
    }
    return [...guessed].sort((a, b) => {
      const nameA = COUNTRY_BY_CODE[a.code]?.name ?? a.code;
      const nameB = COUNTRY_BY_CODE[b.code]?.name ?? b.code;
      return nameA.localeCompare(nameB);
    });
  }, [guessed, sortMode]);

  const progressPct = totalCount > 0 ? Math.min(100, (guessed.length / totalCount) * 100) : 0;
  const newestOrder = guessed[0]?.order ?? -1;

  const content = (
    <div className="flex h-full flex-col bg-[var(--bg-surface)]">
      <div className="border-b border-[var(--border-subtle)] px-3 py-2.5 sm:px-3.5 sm:py-3">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--text-primary)] sm:text-[13px]">
              Guessed
            </h2>
            <span className="font-mono-tabular shrink-0 whitespace-nowrap rounded-full bg-[var(--bg-mat)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] sm:text-xs">
              {guessed.length} / {totalCount}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => setSortMode((prev) => (prev === 'recent' ? 'alpha' : 'recent'))}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)] sm:px-2 sm:text-xs"
              title={sortMode === 'recent' ? 'Sorted by most recent' : 'Sorted A–Z'}
              aria-label={`Sort guessed flags (currently ${sortMode === 'recent' ? 'most recent' : 'alphabetical'})`}
            >
              <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{sortMode === 'recent' ? 'Recent' : 'A–Z'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)]"
              aria-label="Close guessed list"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-mat)]"
          role="progressbar"
          aria-valuenow={guessed.length}
          aria-valuemin={0}
          aria-valuemax={totalCount}
          aria-label="Guessed flags progress"
        >
          <div
            className="h-full rounded-full transition-[width] duration-300 ease-out"
            style={{
              width: `${progressPct}%`,
              backgroundColor:
                guessed.length === totalCount && totalCount > 0
                  ? 'var(--success)'
                  : 'var(--accent)',
            }}
          />
        </div>
      </div>

      {sortedEntries.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-5 text-center">
          <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-mat)] text-[var(--text-muted)]">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-[13px] font-medium text-[var(--text-primary)]">No flags guessed yet</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
            Type any country name to auto-log its flag here.
          </p>
        </div>
      ) : (
        <ul
          className="atlas-scroll flex-1 space-y-0.5 overflow-y-auto px-2 py-2"
          aria-label="Correctly guessed countries"
        >
          {sortedEntries.map((entry) => {
            const country = COUNTRY_BY_CODE[entry.code];
            if (!country) return null;
            const isNewest = sortMode === 'recent' && entry.order === newestOrder;

            return (
              <li
                key={entry.code}
                className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-canvas)] ${
                  isNewest ? 'animate-row-in bg-[var(--accent-soft)]/50' : ''
                }`}
              >
                <span className="inline-flex h-[20px] w-[28px] shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-mat)]">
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
                  className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--text-primary)]"
                  title={country.name}
                >
                  {country.name}
                </span>
                {entry.hintUsed && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--hint)]"
                    title="Guessed with hint"
                    aria-label="Guessed with hint"
                  />
                )}
                {sortMode === 'recent' && (
                  <span className="font-mono-tabular shrink-0 text-[11px] text-[var(--text-muted)]">
                    #{entry.order}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <div
      className={`fixed inset-0 z-40 ${open ? 'pointer-events-auto' : 'pointer-events-none'}`}
      role="dialog"
      aria-modal={open}
      aria-hidden={!open}
      inert={!open}
      aria-label="Guessed countries drawer"
    >
      <div
        className={`guessed-backdrop fixed inset-0 bg-black/15 dark:bg-black/28 sm:bg-black/24 sm:dark:bg-black/42 ${
          open ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        data-state={open ? 'open' : 'closed'}
        className={`guessed-panel fixed left-2.5 top-[116px] z-10 h-[min(440px,60dvh)] w-[252px] min-w-[230px] max-w-[66vw] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg sm:bottom-4 sm:left-4 sm:top-[70px] sm:h-auto sm:w-[308px] sm:max-w-[calc(100vw-32px)] ${
          open ? 'translate-x-0' : '-translate-x-[calc(100%+48px)]'
        }`}
      >
        {content}
      </aside>
    </div>
  );
}
