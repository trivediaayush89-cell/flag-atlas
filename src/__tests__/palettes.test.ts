import { afterEach, describe, expect, it } from 'vitest';
import {
  DARK_PALETTES,
  DEFAULT_DARK_PALETTE,
  DEFAULT_LIGHT_PALETTE,
  LIGHT_PALETTES,
  isDarkPaletteId,
  isLightPaletteId,
} from '../data/palettes';
import { loadPrefs } from '../lib/storage';

const HEX_COLOR_RE = /^#[0-9A-F]{6}$/i;
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');

function installMockStorage(rawPrefs: string | null) {
  const store = new Map<string, string>();
  if (rawPrefs !== null) {
    store.set('flagatlas:v1:prefs', rawPrefs);
  }
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    },
  });
}

afterEach(() => {
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'window');
  }
});

describe('palettes registry & preference storage', () => {
  it('defines 5 light palettes (Oatmeal & Pine default) and 5 dark palettes (Espresso & Lavender default)', () => {
    expect(LIGHT_PALETTES).toHaveLength(5);
    expect(DARK_PALETTES).toHaveLength(5);
    expect(DEFAULT_LIGHT_PALETTE).toBe('oatmeal-pine');
    expect(DEFAULT_DARK_PALETTE).toBe('espresso-lavender');
    expect(LIGHT_PALETTES[0]?.id).toBe('oatmeal-pine');
    expect(DARK_PALETTES[0]?.id).toBe('espresso-lavender');

    const lightIds = new Set(LIGHT_PALETTES.map((p) => p.id));
    const darkIds = new Set(DARK_PALETTES.map((p) => p.id));
    expect(lightIds.size).toBe(5);
    expect(darkIds.size).toBe(5);

    for (const option of [...LIGHT_PALETTES, ...DARK_PALETTES]) {
      expect(option.name.trim().length).toBeGreaterThan(0);
      expect(option.subtitle.trim().length).toBeGreaterThan(0);
      expect(option.swatches).toHaveLength(3);
      for (const hex of option.swatches) {
        expect(HEX_COLOR_RE.test(hex), `Invalid swatch ${hex} in ${option.id}`).toBe(true);
      }
    }
  });

  it('validates light and dark palette type guards and rejects removed prototypes', () => {
    for (const p of LIGHT_PALETTES) {
      expect(isLightPaletteId(p.id)).toBe(true);
    }
    expect(isLightPaletteId('classic')).toBe(false);
    expect(isLightPaletteId('charcoal-amber')).toBe(false);
    expect(isLightPaletteId(null)).toBe(false);
    expect(isLightPaletteId(123)).toBe(false);

    for (const p of DARK_PALETTES) {
      expect(isDarkPaletteId(p.id)).toBe(true);
    }
    expect(isDarkPaletteId('classic')).toBe(false);
    expect(isDarkPaletteId('deep-plum')).toBe(false);
    expect(isDarkPaletteId('oatmeal-pine')).toBe(false);
    expect(isDarkPaletteId(undefined)).toBe(false);
    expect(isDarkPaletteId('')).toBe(false);
  });

  it('migrates legacy prefs cleanly and falls back on removed palette IDs', () => {
    installMockStorage(JSON.stringify({ theme: 'dark', soundEnabled: false }));
    expect(loadPrefs()).toEqual({
      theme: 'dark',
      lightPalette: DEFAULT_LIGHT_PALETTE,
      darkPalette: DEFAULT_DARK_PALETTE,
      soundEnabled: false,
    });

    installMockStorage(
      JSON.stringify({
        theme: 'light',
        lightPalette: 'classic',
        darkPalette: 'deep-plum',
        soundEnabled: 'yes',
      }),
    );
    expect(loadPrefs()).toEqual({
      theme: 'light',
      lightPalette: DEFAULT_LIGHT_PALETTE,
      darkPalette: DEFAULT_DARK_PALETTE,
      soundEnabled: true,
    });

    installMockStorage(
      JSON.stringify({
        theme: 'dark',
        lightPalette: 'editorial-ivory',
        darkPalette: 'soft-black-ivory',
        soundEnabled: false,
      }),
    );
    expect(loadPrefs()).toEqual({
      theme: 'dark',
      lightPalette: 'editorial-ivory',
      darkPalette: 'soft-black-ivory',
      soundEnabled: false,
    });
  });
});
