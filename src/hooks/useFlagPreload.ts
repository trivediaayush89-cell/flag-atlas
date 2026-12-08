import { useEffect } from 'react';
import { COUNTRY_BY_CODE, getFlagSrc } from '../data/countries';

export function useFlagPreload(remainingCodes: readonly string[], currentIndex: number): void {
  useEffect(() => {
    const len = remainingCodes.length;
    if (len === 0) return;

    const count = Math.min(10, len);
    for (let offset = 0; offset < count; offset += 1) {
      const code = remainingCodes[(currentIndex + offset) % len];
      if (!code) continue;
      const country = COUNTRY_BY_CODE[code];
      if (!country) continue;
      const img = new Image();
      img.src = getFlagSrc(country, offset === 0 ? 'stage' : 'thumb');
      if (offset <= 2 && country.squareFlag) {
        const stageImg = new Image();
        stageImg.src = getFlagSrc(country, 'stage');
      }
    }
  }, [remainingCodes, currentIndex]);
}
