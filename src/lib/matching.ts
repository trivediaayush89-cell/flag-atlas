import type { Country, GameMode } from '../types/flag';

export function normalizeAnswer(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`.]/g, '')
    .replace(/[-–—,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchCountryAnswer(
  rawInput: string,
  country: Country,
  viaEnter = false,
): boolean {
  const normalized = normalizeAnswer(rawInput);
  if (!normalized) return false;

  const withoutThe = normalized.startsWith('the ')
    ? normalized.slice(4).trim()
    : normalized;
  if (!withoutThe) return false;

  const accepted = new Set<string>();
  accepted.add(normalizeAnswer(country.name));
  for (const alias of country.aliases) {
    accepted.add(normalizeAnswer(alias));
  }
  if (viaEnter && country.enterOnlyAliases) {
    for (const alias of country.enterOnlyAliases) {
      accepted.add(normalizeAnswer(alias));
    }
  }

  return accepted.has(normalized) || accepted.has(withoutThe);
}

export interface HintResult {
  text: string;
  nextLevel: number;
  newlyHinted: boolean;
  blocked?: boolean;
  message: string;
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function countHintLetters(text: string): number {
  let count = 0;
  for (const ch of text) {
    if (LETTER_OR_DIGIT.test(ch)) {
      count += 1;
    }
  }
  return count;
}

export function sliceLengthForLetters(countryName: string, targetLetters: number): number {
  if (countryName.length <= 1) return countryName.length;
  const maxSafe = Math.max(1, countryName.length - 1);
  if (targetLetters <= 0) return 0;

  let lettersSeen = 0;
  for (let i = 0; i < maxSafe; i += 1) {
    if (LETTER_OR_DIGIT.test(countryName.charAt(i))) {
      lettersSeen += 1;
      if (lettersSeen >= targetLetters) {
        return i + 1;
      }
    }
  }
  return maxSafe;
}

export function getMaxHintLength(countryName: string): number {
  if (countryName.length <= 1) return 1;
  return Math.max(1, Math.min(countryName.length - 1, Math.ceil(countryName.length * 0.65)));
}

export function computeHintText(
  country: Country,
  currentLevel: number,
  currentInput: string,
  mode: GameMode,
  maxQuizHints = 1,
): HintResult {
  if (mode === 'quiz') {
    if (maxQuizHints <= 0) {
      return {
        text: currentInput,
        nextLevel: currentLevel,
        newlyHinted: false,
        blocked: true,
        message: 'No hints allowed on this difficulty',
      };
    }

    const maxLen = sliceLengthForLetters(country.name, maxQuizHints);
    const maxActualLetters = countHintLetters(country.name.slice(0, maxLen));

    if (currentLevel <= 0) {
      const firstLen = sliceLengthForLetters(country.name, 1);
      const firstPrefix = country.name.slice(0, firstLen);
      return {
        text: firstPrefix,
        nextLevel: firstLen,
        newlyHinted: true,
        message:
          maxQuizHints === 1
            ? `Hint: starts with "${firstPrefix}"`
            : `Hint 1/${maxActualLetters}: "${firstPrefix}"`,
      };
    }

    const clampedLevel = Math.min(currentLevel, maxLen);
    const prevPrefix = country.name.slice(0, clampedLevel);
    const revealedLetters = countHintLetters(prevPrefix);
    const normInput = normalizeAnswer(currentInput);
    const normPrevPrefix = normalizeAnswer(prevPrefix);

    if (!normInput.startsWith(normPrevPrefix)) {
      return {
        text: prevPrefix,
        nextLevel: clampedLevel,
        newlyHinted: false,
        message:
          maxQuizHints === 1
            ? `First letter restored ("${prevPrefix}")`
            : `Hint restored ("${prevPrefix}")`,
      };
    }

    if (revealedLetters >= maxActualLetters || clampedLevel >= maxLen) {
      const keepUserExtra =
        currentInput.length >= prevPrefix.length ? currentInput : prevPrefix;
      return {
        text: keepUserExtra,
        nextLevel: clampedLevel,
        newlyHinted: false,
        message:
          maxQuizHints === 1
            ? `First letter already shown ("${prevPrefix}")`
            : `All ${maxActualLetters} letter hints shown`,
      };
    }

    const nextLetterCount = Math.min(maxActualLetters, revealedLetters + 1);
    const nextLevel = sliceLengthForLetters(country.name, nextLetterCount);
    const nextPrefix = country.name.slice(0, nextLevel);
    const shouldKeepUserPrefix =
      currentInput.length > nextPrefix.length &&
      normalizeAnswer(country.name).startsWith(normInput);

    return {
      text: shouldKeepUserPrefix ? currentInput : nextPrefix,
      nextLevel,
      newlyHinted: false,
      message: `Hint ${nextLetterCount}/${maxActualLetters}: "${nextPrefix}"`,
    };
  }

  // Practice mode: progressive reveal without auto-solving
  const firstLetter = country.name.slice(0, 1);
  if (currentLevel <= 0) {
    return {
      text: firstLetter,
      nextLevel: 1,
      newlyHinted: true,
      message: `Hint: starts with "${firstLetter}"`,
    };
  }

  const maxLen = getMaxHintLength(country.name);
  const prevPrefix = country.name.slice(0, Math.min(currentLevel, maxLen));
  const normInput = normalizeAnswer(currentInput);
  const normPrevPrefix = normalizeAnswer(prevPrefix);

  if (!normInput.startsWith(normPrevPrefix)) {
    return {
      text: prevPrefix,
      nextLevel: Math.min(currentLevel, maxLen),
      newlyHinted: false,
      message: `Hint restored (${prevPrefix})`,
    };
  }

  if (currentLevel >= maxLen) {
    return {
      text: currentInput.length >= prevPrefix.length ? currentInput : prevPrefix,
      nextLevel: maxLen,
      newlyHinted: false,
      message: `Maximum hint reached (${prevPrefix}...)`,
    };
  }

  let nextLevel = currentLevel + 1;
  while (
    nextLevel < maxLen &&
    !LETTER_OR_DIGIT.test(country.name.charAt(nextLevel - 1))
  ) {
    nextLevel += 1;
  }

  const nextPrefix = country.name.slice(0, nextLevel);
  const shouldKeepUserPrefix =
    currentInput.length > nextPrefix.length &&
    normalizeAnswer(country.name).startsWith(normInput);

  return {
    text: shouldKeepUserPrefix ? currentInput : nextPrefix,
    nextLevel,
    newlyHinted: false,
    message: `Hint revealed ${nextLevel} of ${country.name.length} characters`,
  };
}
