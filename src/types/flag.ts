export type Continent =
  | 'Africa'
  | 'Asia'
  | 'Europe'
  | 'North America'
  | 'South America'
  | 'Oceania';

export type PracticeRegion = 'Globe' | Continent;

export type GameMode = 'quiz' | 'practice';

export type AppMode = GameMode | 'multiplayer';

export type QuizDifficulty = 'relaxed' | 'standard' | 'challenge' | 'speedrun';

export interface QuizDifficultyConfig {
  id: QuizDifficulty;
  label: string;
  shortLabel: string;
  durationSec: number;
  maxHintsPerFlag: number;
  description: string;
}

export interface Country {
  code: string;
  name: string;
  continent: Continent;
  aliases: string[];
  enterOnlyAliases?: string[];
  squareFlag?: boolean;
  nonRectangular?: boolean;
}

export interface GuessedEntry {
  code: string;
  order: number;
  hintUsed: boolean;
  elapsedSec: number;
}

export type GameStatus =
  | 'idle'
  | 'playing'
  | 'paused'
  | 'completed'
  | 'timeout'
  | 'gave_up';

export interface BestRecord {
  score: number;
  total: number;
  timeSec: number;
  cleanCount: number;
  achievedAt: string;
}

export type LightPaletteId =
  | 'oatmeal-pine'
  | 'botanical-olive'
  | 'editorial-ivory'
  | 'ice-silver'
  | 'cream-burgundy';

export type DarkPaletteId =
  | 'espresso-lavender'
  | 'charcoal-amber'
  | 'deep-olive'
  | 'charcoal-silver'
  | 'soft-black-ivory';

export interface UserPreferences {
  theme: 'light' | 'dark';
  lightPalette: LightPaletteId;
  darkPalette: DarkPaletteId;
  soundEnabled: boolean;
}
