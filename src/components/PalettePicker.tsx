import { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { DARK_PALETTES, LIGHT_PALETTES } from '../data/palettes';
import type { DarkPaletteId, LightPaletteId } from '../types/flag';

interface PalettePickerProps {
  theme: 'light' | 'dark';
  lightPalette: LightPaletteId;
  darkPalette: DarkPaletteId;
  onSelectTheme: (nextTheme: 'light' | 'dark') => void;
  onSelectLightPalette: (next: LightPaletteId) => void;
  onSelectDarkPalette: (next: DarkPaletteId) => void;
}

export function PalettePicker({
  theme,
  lightPalette,
  darkPalette,
  onSelectTheme,
  onSelectLightPalette,
  onSelectDarkPalette,
}: PalettePickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const activeSwatches: readonly [string, string, string] =
    theme === 'dark'
      ? (DARK_PALETTES.find((p) => p.id === darkPalette)?.swatches ?? [
          '#6F4E37',
          '#E5E4E2',
          '#E6E0F0',
        ])
      : (LIGHT_PALETTES.find((p) => p.id === lightPalette)?.swatches ?? [
          '#E8DCC6',
          '#1F3B2E',
          '#CBB3E8',
        ]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const options = theme === 'dark' ? DARK_PALETTES : LIGHT_PALETTES;
  const activeId = theme === 'dark' ? darkPalette : lightPalette;

  return (
    <div ref={containerRef} className="sm:relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Choose color palette"
        title="Color palette"
        className={`inline-flex h-7 w-7 items-center justify-center gap-1.5 rounded-lg transition-colors sm:h-8 sm:w-auto sm:px-2 ${
          open
            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'text-[var(--text-muted)] hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)]'
        }`}
      >
        <Palette className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden items-center gap-0.5 sm:inline-flex" aria-hidden="true">
          {activeSwatches.map((hex, i) => (
            <span
              key={i}
              className="h-2 w-2 rounded-full ring-1 ring-black/15 dark:ring-white/20"
              style={{ backgroundColor: hex }}
            />
          ))}
        </span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Color palette options"
          className="absolute right-3 top-full z-40 mt-1.5 w-[min(308px,calc(100vw-24px))] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 shadow-xl sm:right-0 sm:mt-2"
        >
          {/* Header with Light / Dark switcher */}
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Color Palette
            </span>
            <div
              className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5"
              role="group"
              aria-label="Theme mode"
            >
              <button
                type="button"
                onClick={() => onSelectTheme('light')}
                aria-pressed={theme === 'light'}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  theme === 'light'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Sun className="h-3 w-3" aria-hidden="true" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectTheme('dark')}
                aria-pressed={theme === 'dark'}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  theme === 'dark'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Moon className="h-3 w-3" aria-hidden="true" />
                <span>Dark</span>
              </button>
            </div>
          </div>

          {/* 5 curated palettes */}
          <div className="atlas-scroll flex max-h-[min(360px,calc(100dvh-140px))] flex-col gap-1 overflow-y-auto pr-0.5">
            {options.map((option) => {
              const selected = option.id === activeId;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    if (theme === 'dark') {
                      onSelectDarkPalette(option.id as DarkPaletteId);
                    } else {
                      onSelectLightPalette(option.id as LightPaletteId);
                    }
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? 'border-[var(--border-strong)] bg-[var(--accent-soft)]'
                      : 'border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-mat)]'
                  }`}
                >
                  <span
                    className="flex shrink-0 overflow-hidden rounded-md ring-1 ring-black/15 dark:ring-white/15"
                    aria-hidden="true"
                  >
                    {option.swatches.map((hex, i) => (
                      <span
                        key={i}
                        className="h-4 w-3.5"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>

                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                      {option.name}
                    </span>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      {option.subtitle}
                    </p>
                  </div>

                  {selected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
