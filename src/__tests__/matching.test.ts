import { describe, expect, it } from 'vitest';
import { COUNTRIES, COUNTRY_BY_CODE } from '../data/countries';
import { computeHintText, matchCountryAnswer, normalizeAnswer } from '../lib/matching';

describe('normalizeAnswer', () => {
  it('normalizes diacritics, punctuation, ampersands, and whitespace', () => {
    expect(normalizeAnswer("Côte d'Ivoire")).toBe('cote divoire');
    expect(normalizeAnswer('São Tomé & Príncipe')).toBe('sao tome and principe');
    expect(normalizeAnswer('Türkiye')).toBe('turkiye');
    expect(normalizeAnswer('Timor-Leste')).toBe('timor leste');
    expect(normalizeAnswer('  St. Lucia  ')).toBe('st lucia');
    expect(normalizeAnswer('U.S.A.')).toBe('usa');
  });
});

describe('matchCountryAnswer', () => {
  it('accepts canonical names, accents omitted, aliases, and optional leading "the"', () => {
    expect(matchCountryAnswer('cote divoire', COUNTRY_BY_CODE.ci!)).toBe(true);
    expect(matchCountryAnswer('Ivory Coast', COUNTRY_BY_CODE.ci!)).toBe(true);
    expect(matchCountryAnswer('sao tome', COUNTRY_BY_CODE.st!)).toBe(true);
    expect(matchCountryAnswer('turkiye', COUNTRY_BY_CODE.tr!)).toBe(true);
    expect(matchCountryAnswer('turkey', COUNTRY_BY_CODE.tr!)).toBe(true);
    expect(matchCountryAnswer('the bahamas', COUNTRY_BY_CODE.bs!)).toBe(true);
    expect(matchCountryAnswer('the netherlands', COUNTRY_BY_CODE.nl!)).toBe(true);
    expect(matchCountryAnswer('holland', COUNTRY_BY_CODE.nl!)).toBe(true);
    expect(matchCountryAnswer('Bosnia & Herzegovina', COUNTRY_BY_CODE.ba!)).toBe(true);
  });

  it('prevents partial prefix collisions across similarly named countries', () => {
    expect(matchCountryAnswer('niger', COUNTRY_BY_CODE.ng!)).toBe(false);
    expect(matchCountryAnswer('guinea', COUNTRY_BY_CODE.gw!)).toBe(false);
    expect(matchCountryAnswer('dominica', COUNTRY_BY_CODE.do!)).toBe(false);
    expect(matchCountryAnswer('congo', COUNTRY_BY_CODE.cd!)).toBe(false);
    expect(matchCountryAnswer('congo', COUNTRY_BY_CODE.cg!)).toBe(true);
    expect(matchCountryAnswer('', COUNTRY_BY_CODE.fr!)).toBe(false);
    expect(matchCountryAnswer('the ', COUNTRY_BY_CODE.bs!)).toBe(false);
  });

  it('requires Enter for two-letter shorthand codes like "us" and "nz"', () => {
    expect(matchCountryAnswer('us', COUNTRY_BY_CODE.us!, false)).toBe(false);
    expect(matchCountryAnswer('us', COUNTRY_BY_CODE.us!, true)).toBe(true);
    expect(matchCountryAnswer('usa', COUNTRY_BY_CODE.us!, false)).toBe(true);
    expect(matchCountryAnswer('united states', COUNTRY_BY_CODE.us!, false)).toBe(true);

    expect(matchCountryAnswer('nz', COUNTRY_BY_CODE.nz!, false)).toBe(false);
    expect(matchCountryAnswer('nz', COUNTRY_BY_CODE.nz!, true)).toBe(true);
  });
});

describe('computeHintText', () => {
  it('reveals only the first letter in quiz mode without double-counting', () => {
    const brazil = COUNTRY_BY_CODE.br!;
    const first = computeHintText(brazil, 0, '', 'quiz');
    expect(first.text).toBe('B');
    expect(first.nextLevel).toBe(1);
    expect(first.newlyHinted).toBe(true);

    const repeat = computeHintText(brazil, 1, 'B', 'quiz');
    expect(repeat.text).toBe('B');
    expect(repeat.nextLevel).toBe(1);
    expect(repeat.newlyHinted).toBe(false);

    const keepExtra = computeHintText(brazil, 1, 'Bra', 'quiz');
    expect(keepExtra.text).toBe('Bra');
  });

  it('progressively reveals in practice mode and never auto-completes the full name', () => {
    const oman = COUNTRY_BY_CODE.om!;
    const h1 = computeHintText(oman, 0, '', 'practice');
    expect(h1.text).toBe('O');
    expect(h1.nextLevel).toBe(1);

    const h2 = computeHintText(oman, h1.nextLevel, h1.text, 'practice');
    expect(h2.text).toBe('Om');
    expect(h2.nextLevel).toBe(2);

    const h3 = computeHintText(oman, h2.nextLevel, h2.text, 'practice');
    expect(h3.text).toBe('Oma');
    expect(h3.nextLevel).toBe(3);

    const h4 = computeHintText(oman, h3.nextLevel, h3.text, 'practice');
    expect(h4.text).toBe('Oma');
    expect(h4.nextLevel).toBe(3);
  });

  it('allows up to 3 non-space letter hints on Easy quiz mode and restores without double-counting', () => {
    const elSalvador = COUNTRY_BY_CODE.sv!;
    const h1 = computeHintText(elSalvador, 0, '', 'quiz', 3);
    expect(h1.text).toBe('E');
    expect(h1.nextLevel).toBe(1);
    expect(h1.newlyHinted).toBe(true);

    const h2 = computeHintText(elSalvador, h1.nextLevel, h1.text, 'quiz', 3);
    expect(h2.text).toBe('El');
    expect(h2.nextLevel).toBe(2);

    // Skips space so 3rd hint reveals 'S' -> 'El S'
    const h3 = computeHintText(elSalvador, h2.nextLevel, h2.text, 'quiz', 3);
    expect(h3.text).toBe('El S');
    expect(h3.nextLevel).toBe(4);

    // 4th trigger caps at 3 letters
    const h4 = computeHintText(elSalvador, h3.nextLevel, h3.text, 'quiz', 3);
    expect(h4.text).toBe('El S');
    expect(h4.nextLevel).toBe(4);

    // If user clears input, restores existing prefix without incrementing
    const restored = computeHintText(elSalvador, h2.nextLevel, '', 'quiz', 3);
    expect(restored.text).toBe('El');
    expect(restored.nextLevel).toBe(2);
  });

  it('blocks hints completely on Hard and Speedrun quiz modes (maxQuizHints = 0)', () => {
    const japan = COUNTRY_BY_CODE.jp!;
    const blocked = computeHintText(japan, 0, 'Ja', 'quiz', 0);
    expect(blocked.blocked).toBe(true);
    expect(blocked.text).toBe('Ja');
    expect(blocked.nextLevel).toBe(0);
    expect(blocked.newlyHinted).toBe(false);
    expect(blocked.message).toMatch(/no hints allowed/i);
  });

  it('never auto-solves any of the 197 countries after 3 Easy quiz hints', () => {
    for (const country of COUNTRIES) {
      let level = 0;
      let text = '';
      for (let i = 0; i < 3; i += 1) {
        const res = computeHintText(country, level, text, 'quiz', 3);
        level = res.nextLevel;
        text = res.text;
        expect(matchCountryAnswer(text, country, false), `${country.name} solved by "${text}"`).toBe(
          false,
        );
      }
    }
  });
});
