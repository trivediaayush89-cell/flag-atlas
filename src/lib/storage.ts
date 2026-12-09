import {
  DEFAULT_DARK_PALETTE,
  DEFAULT_LIGHT_PALETTE,
  isDarkPaletteId,
  isLightPaletteId,
} from '../data/palettes';
import type { BestRecord, QuizDifficulty, UserPreferences } from '../types/flag';

const PREFS_KEY = 'flagatlas:v1:prefs';
const BESTS_KEY = 'flagatlas:v1:bests';

export type BestRecordsMap = Partial<Record<QuizDifficulty, BestRecord>>;

const DEFAULT_PREFS: UserPreferences = {
  theme: 'light',
  lightPalette: DEFAULT_LIGHT_PALETTE,
  darkPalette: DEFAULT_DARK_PALETTE,
  soundEnabled: true,
};

export function loadPrefs(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      lightPalette: isLightPaletteId(parsed.lightPalette)
        ? parsed.lightPalette
        : DEFAULT_LIGHT_PALETTE,
      darkPalette: isDarkPaletteId(parsed.darkPalette)
        ? parsed.darkPalette
        : DEFAULT_DARK_PALETTE,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: UserPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadBestRecords(): BestRecordsMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BESTS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as BestRecordsMap;
  } catch {
    return {};
  }
}

export function recordQuizResult(
  difficulty: QuizDifficulty,
  candidate: BestRecord,
): { bests: BestRecordsMap; isNewBest: boolean } {
  const prevMap = loadBestRecords();
  const prev = prevMap[difficulty];

  const isBetter =
    !prev ||
    candidate.score > prev.score ||
    (candidate.score === prev.score && candidate.timeSec < prev.timeSec) ||
    (candidate.score === prev.score &&
      candidate.timeSec === prev.timeSec &&
      candidate.cleanCount > prev.cleanCount);

  if (!isBetter || candidate.score === 0) {
    return { bests: prevMap, isNewBest: false };
  }

  const nextMap: BestRecordsMap = {
    ...prevMap,
    [difficulty]: candidate,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BESTS_KEY, JSON.stringify(nextMap));
    } catch {
      // Ignore storage failures
    }
  }

  return { bests: nextMap, isNewBest: true };
}

export function clearBestRecords(): BestRecordsMap {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(BESTS_KEY);
    } catch {
      // Ignore storage failures
    }
  }
  return {};
}
