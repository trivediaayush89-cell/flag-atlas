const INVISIBLE_OR_CONTROL = /[\u200B-\u200D\uFEFF\u00AD\u0000-\u001F\u007F]/g;
const ALLOWED_NAME_CHARS = /^[\p{L}\p{N} ._'-]+$/u;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

// Tier A: severe slurs and unambiguous profanities checked on separator-stripped forms
const TIER_A_SUBSTRINGS = [
  'faggot',
  'fagget',
  'retard',
  'tranny',
  'wetback',
  'beaner',
  'towelhead',
  'raghead',
  'sandnigger',
  'chink',
  'nazi',
  'hitler',
  'kkk',
  'motherfucker',
  'fuck',
  'bitch',
  'cunt',
  'whore',
  'asshole',
] as const;

// Explicit double-g slur regex so "Niger" / "Nigeria" never false-positive
const DOUBLE_G_SLUR_REGEX = /n+i+g{2,}(?:e+r+|a+)/;

// Tier B: words checked as standalone tokens (or exact squashed spaced-letter evasions)
// so harmless substrings like "Cassidy", "Sasha", "Anita", "Niger", "Hancock" stay valid
const TIER_B_TOKENS = new Set([
  'ass',
  'asses',
  'shit',
  'shits',
  'shitty',
  'cock',
  'cocks',
  'dick',
  'dicks',
  'pussy',
  'slut',
  'sluts',
  'bastard',
  'wanker',
  'twat',
  'fag',
  'fags',
  'dyke',
  'coon',
  'spic',
  'kike',
  'gook',
  'paki',
  'rape',
  'rapist',
  'porn',
  'porno',
  'cum',
  'jizz',
  'penis',
  'vagina',
  'boob',
  'boobs',
  'tits',
  'titties',
  'kys',
]);

const BLOCKED_ROOM_CODES = new Set([
  'ANUS',
  'ARSE',
  'BOOB',
  'BUTT',
  'CLIT',
  'COCK',
  'COON',
  'CRAP',
  'CUNT',
  'DAMN',
  'DEAD',
  'DICK',
  'DOPE',
  'DYKE',
  'FAGS',
  'FUCK',
  'GOOK',
  'HATE',
  'HELL',
  'JAPS',
  'JIZZ',
  'KIKE',
  'KILL',
  'METH',
  'NAZI',
  'PAKI',
  'PISS',
  'PORN',
  'RAPE',
  'SEXY',
  'SHIT',
  'SLUT',
  'SPIC',
  'SUCK',
  'TITS',
  'TWAT',
  'TWIT',
  'WANK',
  'WEED',
  'XXXX',
]);

function mapLeetspeak(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/!/g, 'i')
    .replace(/\|/g, 'l');
}

function containsProfanityOrSlur(raw: string): boolean {
  const mapped = mapLeetspeak(raw);
  const spaced = mapped.replace(/[^a-z0-9]+/g, ' ').trim();
  if (!spaced) return false;

  const squashed = spaced.replace(/\s+/g, '');
  const squashedDouble = squashed.replace(/(.)\1{2,}/g, '$1');
  const squashedSingle = squashed.replace(/(.)\1+/g, '$1');

  const squashedVariants = [squashed, squashedDouble, squashedSingle];

  if (DOUBLE_G_SLUR_REGEX.test(squashed)) {
    return true;
  }

  for (const term of TIER_A_SUBSTRINGS) {
    for (const variant of squashedVariants) {
      if (variant.includes(term)) {
        return true;
      }
    }
  }

  for (const variant of squashedVariants) {
    if (TIER_B_TOKENS.has(variant)) {
      return true;
    }
  }

  const rawTokens = spaced.split(' ').filter(Boolean);
  for (const rawTok of rawTokens) {
    const strippedDigits = rawTok.replace(/^[0-9]+|[0-9]+$/g, '');
    const candidates = [
      rawTok,
      rawTok.replace(/(.)\1{2,}/g, '$1'),
      rawTok.replace(/(.)\1+/g, '$1'),
      strippedDigits,
      strippedDigits.replace(/(.)\1+/g, '$1'),
    ];
    for (const cand of candidates) {
      if (cand && TIER_B_TOKENS.has(cand)) {
        return true;
      }
    }
  }

  return false;
}

export function sanitizeDisplayNameInput(raw: string): string {
  return raw
    .replace(INVISIBLE_OR_CONTROL, '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validatePlayerName(
  raw: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const cleaned = sanitizeDisplayNameInput(raw);

  if (cleaned.length < 2) {
    return { ok: false, error: 'Name must be at least 2 characters.' };
  }
  if (cleaned.length > 20) {
    return { ok: false, error: 'Name must be 20 characters or fewer.' };
  }
  if (!ALLOWED_NAME_CHARS.test(cleaned) || !HAS_LETTER_OR_DIGIT.test(cleaned)) {
    return {
      ok: false,
      error: "Use letters, numbers, spaces, or . _ ' - characters.",
    };
  }
  if (containsProfanityOrSlur(cleaned)) {
    return { ok: false, error: 'Please choose a respectful display name.' };
  }

  return { ok: true, name: cleaned };
}

export function normalizeRoomCode(raw: string): string {
  return raw.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4);
}

export function isValidRoomCode(code: string): boolean {
  return /^[A-Z]{4}$/.test(code);
}

export function isBlockedRoomCode(code: string): boolean {
  return BLOCKED_ROOM_CODES.has(code.toUpperCase());
}
