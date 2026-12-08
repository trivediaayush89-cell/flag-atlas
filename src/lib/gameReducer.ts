import { COUNTRY_BY_CODE, QUIZ_DIFFICULTIES, getCodesForRegion } from '../data/countries';
import type {
  GameMode,
  GameStatus,
  GuessedEntry,
  PracticeRegion,
  QuizDifficulty,
} from '../types/flag';
import { computeHintText, matchCountryAnswer } from './matching';

export interface GameState {
  mode: GameMode;
  difficulty: QuizDifficulty;
  region: PracticeRegion;
  customLabel: string | null;
  status: GameStatus;
  totalCount: number;
  remainingCodes: string[];
  currentIndex: number;
  seenCodes: string[];
  hasCompletedInitialPass: boolean;
  guessed: GuessedEntry[];
  hintLevels: Record<string, number>;
  revealedCode: string | null;
  inputValue: string;
  remainingSec: number;
  elapsedSec: number;
  lastCorrect: { code: string; name: string; id: number; matchedAtMs: number } | null;
  hintNotice: { text: string; id: number } | null;
  feedbackSeq: number;
}

export type GameAction =
  | {
      type: 'START_SESSION';
      mode: GameMode;
      difficulty?: QuizDifficulty;
      region?: PracticeRegion;
      customCodes?: string[];
      customLabel?: string | null;
      shuffledCodes?: string[];
    }
  | { type: 'SET_INPUT'; value: string; nowMs?: number }
  | { type: 'SUBMIT_ENTER'; nowMs?: number }
  | { type: 'NEXT_FLAG' }
  | { type: 'PREV_FLAG' }
  | { type: 'JUMP_TO_CODE'; code: string }
  | { type: 'TRIGGER_HINT' }
  | { type: 'REVEAL_PRACTICE' }
  | { type: 'TOGGLE_PAUSE' }
  | { type: 'TICK' }
  | { type: 'GIVE_UP' };

export function shuffleCodes(
  codes: readonly string[],
  rng: () => number = Math.random,
): string[] {
  const arr = [...codes];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j]!;
    arr[j] = tmp!;
  }
  return arr;
}

function markSeen(
  seenCodes: string[],
  code: string | undefined,
  totalCount: number,
  prevPassDone: boolean,
): { seenCodes: string[]; hasCompletedInitialPass: boolean } {
  if (!code || seenCodes.includes(code)) {
    return {
      seenCodes,
      hasCompletedInitialPass: prevPassDone || seenCodes.length >= totalCount,
    };
  }
  const nextSeen = [...seenCodes, code];
  return {
    seenCodes: nextSeen,
    hasCompletedInitialPass: prevPassDone || nextSeen.length >= totalCount,
  };
}

export interface CreateSessionOptions {
  mode: GameMode;
  difficulty?: QuizDifficulty;
  region?: PracticeRegion;
  customCodes?: string[];
  customLabel?: string | null;
  shuffledCodes?: string[];
}

export function createInitialGameState(options: CreateSessionOptions = { mode: 'quiz' }): GameState {
  const mode = options.mode;
  const difficulty: QuizDifficulty = options.difficulty ?? 'standard';
  const region: PracticeRegion = mode === 'quiz' ? 'Globe' : (options.region ?? 'Globe');
  const rawCodes =
    options.customCodes && options.customCodes.length > 0
      ? options.customCodes
      : getCodesForRegion(region);
  const deck = options.shuffledCodes ?? shuffleCodes(rawCodes);
  const firstCode = deck[0];
  const initialSeen = firstCode ? [firstCode] : [];
  const totalCount = deck.length;

  return {
    mode,
    difficulty,
    region,
    customLabel: options.customLabel ?? null,
    status: 'idle',
    totalCount,
    remainingCodes: deck,
    currentIndex: 0,
    seenCodes: initialSeen,
    hasCompletedInitialPass: totalCount <= 1,
    guessed: [],
    hintLevels: {},
    revealedCode: null,
    inputValue: '',
    remainingSec: QUIZ_DIFFICULTIES[difficulty].durationSec,
    elapsedSec: 0,
    lastCorrect: null,
    hintNotice: null,
    feedbackSeq: 0,
  };
}

function applyCorrectGuess(
  state: GameState,
  matchedCode: string,
  nowMs: number,
): GameState {
  const country = COUNTRY_BY_CODE[matchedCode];
  if (!country) return state;

  const nextRemaining = state.remainingCodes.filter((c) => c !== matchedCode);
  const usedHint = (state.hintLevels[matchedCode] ?? 0) > 0;
  const entry: GuessedEntry = {
    code: matchedCode,
    order: state.guessed.length + 1,
    hintUsed: usedHint,
    elapsedSec: state.elapsedSec,
  };

  const nextGuessed = [entry, ...state.guessed];
  const seq = state.feedbackSeq + 1;

  if (nextRemaining.length === 0) {
    return {
      ...state,
      status: 'completed',
      remainingCodes: [],
      currentIndex: 0,
      guessed: nextGuessed,
      revealedCode: null,
      inputValue: '',
      lastCorrect: { code: matchedCode, name: country.name, id: seq, matchedAtMs: nowMs },
      hintNotice: null,
      feedbackSeq: seq,
    };
  }

  const nextIndex = state.currentIndex >= nextRemaining.length ? 0 : state.currentIndex;
  const nextActiveCode = nextRemaining[nextIndex];
  const seenState = markSeen(
    state.seenCodes,
    nextActiveCode,
    state.totalCount,
    state.hasCompletedInitialPass,
  );

  return {
    ...state,
    status: 'playing',
    remainingCodes: nextRemaining,
    currentIndex: nextIndex,
    seenCodes: seenState.seenCodes,
    hasCompletedInitialPass: seenState.hasCompletedInitialPass,
    guessed: nextGuessed,
    revealedCode: null,
    inputValue: '',
    lastCorrect: { code: matchedCode, name: country.name, id: seq, matchedAtMs: nowMs },
    hintNotice: null,
    feedbackSeq: seq,
  };
}

function isInteractive(status: GameStatus): boolean {
  return status === 'idle' || status === 'playing';
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'START_SESSION':
      return createInitialGameState({
        mode: action.mode,
        difficulty: action.difficulty ?? state.difficulty,
        region: action.region ?? state.region,
        customCodes: action.customCodes,
        customLabel: action.customLabel ?? null,
        shuffledCodes: action.shuffledCodes,
      });

    case 'SET_INPUT': {
      if (!isInteractive(state.status)) return state;
      const currentCode = state.remainingCodes[state.currentIndex];
      if (!currentCode) return state;
      const country = COUNTRY_BY_CODE[currentCode];
      if (!country) return state;

      const cleaned = action.value.trimStart();
      const nowMs = action.nowMs ?? Date.now();

      // Ignore duplicate browser echoes (e.g. fill/IME change events) of the just-matched answer
      if (
        cleaned.length > 0 &&
        state.inputValue === '' &&
        state.lastCorrect &&
        nowMs - state.lastCorrect.matchedAtMs <= 500
      ) {
        const prevCountry = COUNTRY_BY_CODE[state.lastCorrect.code];
        if (prevCountry && matchCountryAnswer(cleaned, prevCountry, true)) {
          return state;
        }
      }

      const nextStatus: GameStatus =
        state.status === 'idle' && cleaned.length > 0 ? 'playing' : state.status;

      if (matchCountryAnswer(cleaned, country, false)) {
        return applyCorrectGuess({ ...state, status: nextStatus }, currentCode, nowMs);
      }

      return {
        ...state,
        status: nextStatus,
        inputValue: cleaned,
      };
    }

    case 'SUBMIT_ENTER': {
      if (!isInteractive(state.status)) return state;
      const currentCode = state.remainingCodes[state.currentIndex];
      if (!currentCode) return state;
      const country = COUNTRY_BY_CODE[currentCode];
      if (!country) return state;

      const nowMs = action.nowMs ?? Date.now();
      if (matchCountryAnswer(state.inputValue, country, true)) {
        return applyCorrectGuess({ ...state, status: 'playing' }, currentCode, nowMs);
      }
      return state;
    }

    case 'NEXT_FLAG': {
      if (!isInteractive(state.status) || state.remainingCodes.length <= 1) return state;
      const nextIndex = (state.currentIndex + 1) % state.remainingCodes.length;
      const nextCode = state.remainingCodes[nextIndex];
      const seenState = markSeen(
        state.seenCodes,
        nextCode,
        state.totalCount,
        state.hasCompletedInitialPass,
      );

      return {
        ...state,
        status: 'playing',
        currentIndex: nextIndex,
        seenCodes: seenState.seenCodes,
        hasCompletedInitialPass: seenState.hasCompletedInitialPass,
        revealedCode: null,
        inputValue: '',
      };
    }

    case 'PREV_FLAG': {
      if (!isInteractive(state.status) || state.remainingCodes.length <= 1) return state;
      const len = state.remainingCodes.length;
      const nextIndex = (state.currentIndex - 1 + len) % len;
      const nextCode = state.remainingCodes[nextIndex];
      const seenState = markSeen(
        state.seenCodes,
        nextCode,
        state.totalCount,
        state.hasCompletedInitialPass,
      );

      return {
        ...state,
        status: 'playing',
        currentIndex: nextIndex,
        seenCodes: seenState.seenCodes,
        hasCompletedInitialPass: seenState.hasCompletedInitialPass,
        revealedCode: null,
        inputValue: '',
      };
    }

    case 'JUMP_TO_CODE': {
      if (!isInteractive(state.status)) return state;
      const targetIndex = state.remainingCodes.indexOf(action.code);
      if (targetIndex === -1 || targetIndex === state.currentIndex) return state;
      const seenState = markSeen(
        state.seenCodes,
        action.code,
        state.totalCount,
        state.hasCompletedInitialPass,
      );

      return {
        ...state,
        status: 'playing',
        currentIndex: targetIndex,
        seenCodes: seenState.seenCodes,
        hasCompletedInitialPass: seenState.hasCompletedInitialPass,
        revealedCode: null,
        inputValue: '',
      };
    }

    case 'TRIGGER_HINT': {
      if (!isInteractive(state.status)) return state;
      const currentCode = state.remainingCodes[state.currentIndex];
      if (!currentCode) return state;
      const country = COUNTRY_BY_CODE[currentCode];
      if (!country) return state;

      const currentLevel = state.hintLevels[currentCode] ?? 0;
      const maxQuizHints = QUIZ_DIFFICULTIES[state.difficulty].maxHintsPerFlag;
      const hint = computeHintText(
        country,
        currentLevel,
        state.inputValue,
        state.mode,
        maxQuizHints,
      );
      const seq = state.feedbackSeq + 1;

      if (hint.blocked) {
        return {
          ...state,
          hintNotice: { text: hint.message, id: seq },
          feedbackSeq: seq,
        };
      }

      const nextLevels =
        hint.nextLevel !== currentLevel
          ? { ...state.hintLevels, [currentCode]: hint.nextLevel }
          : state.hintLevels;

      return {
        ...state,
        status: 'playing',
        hintLevels: nextLevels,
        inputValue: hint.text,
        hintNotice: { text: hint.message, id: seq },
        feedbackSeq: seq,
      };
    }

    case 'REVEAL_PRACTICE': {
      if (state.mode !== 'practice' || !isInteractive(state.status)) return state;
      const currentCode = state.remainingCodes[state.currentIndex];
      if (!currentCode) return state;
      return {
        ...state,
        status: 'playing',
        revealedCode: currentCode,
      };
    }

    case 'TOGGLE_PAUSE': {
      if (state.mode !== 'quiz') return state;
      if (state.status === 'playing') {
        return { ...state, status: 'paused' };
      }
      if (state.status === 'paused') {
        return { ...state, status: 'playing' };
      }
      return state;
    }

    case 'TICK': {
      if (state.status !== 'playing') return state;
      const nextElapsed = state.elapsedSec + 1;
      if (state.mode === 'practice') {
        return { ...state, elapsedSec: nextElapsed };
      }
      const nextRemainingSec = Math.max(0, state.remainingSec - 1);
      if (nextRemainingSec === 0) {
        return {
          ...state,
          elapsedSec: nextElapsed,
          remainingSec: 0,
          status: 'timeout',
        };
      }
      return {
        ...state,
        elapsedSec: nextElapsed,
        remainingSec: nextRemainingSec,
      };
    }

    case 'GIVE_UP': {
      if (!isInteractive(state.status) && state.status !== 'paused') return state;
      return {
        ...state,
        status: 'gave_up',
      };
    }

    default:
      return state;
  }
}
