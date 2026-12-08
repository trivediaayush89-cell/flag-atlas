import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COUNTRIES, COUNTRY_BY_CODE, getRegionCounts } from '../data/countries';

describe('countries dataset', () => {
  it('contains exactly 197 unique sovereign states with exact continent counts', () => {
    expect(COUNTRIES).toHaveLength(197);

    const codes = new Set(COUNTRIES.map((c) => c.code));
    const names = new Set(COUNTRIES.map((c) => c.name));
    expect(codes.size).toBe(197);
    expect(names.size).toBe(197);

    const counts = getRegionCounts();
    expect(counts).toEqual({
      Globe: 197,
      Africa: 54,
      Asia: 49,
      Europe: 45,
      'North America': 23,
      'South America': 12,
      Oceania: 14,
    });
  });

  it('has valid non-empty aliases and matching SVG files on disk', () => {
    const publicFlagsDir = path.resolve(process.cwd(), 'public', 'flags');

    for (const country of COUNTRIES) {
      expect(country.name.trim().length).toBeGreaterThan(0);
      expect(COUNTRY_BY_CODE[country.code]).toBe(country);
      for (const alias of country.aliases) {
        expect(alias.trim().length).toBeGreaterThan(0);
      }

      const svg4x3 = path.join(publicFlagsDir, '4x3', `${country.code}.svg`);
      expect(fs.existsSync(svg4x3), `Missing ${svg4x3}`).toBe(true);

      if (country.squareFlag) {
        const svg1x1 = path.join(publicFlagsDir, '1x1', `${country.code}.svg`);
        expect(fs.existsSync(svg1x1), `Missing ${svg1x1}`).toBe(true);
      }
    }
  });
});
