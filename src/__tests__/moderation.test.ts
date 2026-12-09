import { describe, expect, it } from 'vitest';
import {
  isBlockedRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  validatePlayerName,
} from '../../shared/moderation';

describe('validatePlayerName', () => {
  it('accepts valid display names including names with benign substrings', () => {
    const validNames = [
      'Aayush',
      'Maya',
      'Cassidy',
      'Sasha',
      'Anita',
      'Nadia',
      'Shreya',
      'Niger',
      'NigerianFan',
      'Pakistan',
      "O'Brien",
      'Jean-Luc',
      'Player_1',
    ];
    for (const name of validNames) {
      const res = validatePlayerName(name);
      expect(res.ok, `Expected "${name}" to be valid`).toBe(true);
    }
  });

  it('rejects empty, too short, too long, or symbol-only names', () => {
    expect(validatePlayerName('').ok).toBe(false);
    expect(validatePlayerName('A').ok).toBe(false);
    expect(validatePlayerName('   ').ok).toBe(false);
    expect(validatePlayerName('...').ok).toBe(false);
    expect(validatePlayerName('A'.repeat(21)).ok).toBe(false);
  });

  it('rejects slurs, profanity, leetspeak, spaced letters, and invisible-char evasions', () => {
    const blocked = [
      'fuck',
      'F.u.c.k',
      'f u c k',
      'ffuucckk',
      'b1tch',
      's h i t',
      'nigger',
      'n1gg3r',
      'n.i.g.g.a',
      'faggot',
      'f4gg0t',
      'asshole',
      'wh0re',
      'fu\u200Bck',
      'retard',
    ];
    for (const bad of blocked) {
      const res = validatePlayerName(bad);
      expect(res.ok, `Expected "${bad}" to be rejected`).toBe(false);
    }
  });
});

describe('room code helpers', () => {
  it('normalizes and validates 4-letter alphabetical room codes', () => {
    expect(normalizeRoomCode('ab12cd')).toBe('ABCD');
    expect(normalizeRoomCode('xy-z!w')).toBe('XYZW');
    expect(isValidRoomCode('ABCD')).toBe(true);
    expect(isValidRoomCode('ABC')).toBe(false);
    expect(isValidRoomCode('AB1D')).toBe(false);
  });

  it('blocks profane 4-letter codes from random generation', () => {
    expect(isBlockedRoomCode('FUCK')).toBe(true);
    expect(isBlockedRoomCode('SHIT')).toBe(true);
    expect(isBlockedRoomCode('ATLAS'.slice(0, 4))).toBe(false);
    expect(isBlockedRoomCode('FLAG')).toBe(false);
  });
});
