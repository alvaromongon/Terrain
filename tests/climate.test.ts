import { describe, expect, it } from 'vitest';
import { climate, tradeWinds, type Signal } from '../src/gen/climate';
import { hash2 } from '../src/gen/random';

describe('la señal del año seco', () => {
  /** Cuántos años hay tras cada señal y cuántos salen secos, en muchas partidas de 20 años. */
  function record() {
    const seen: Record<Signal, { years: number; dry: number }> = { none: { years: 0, dry: 0 }, weak: { years: 0, dry: 0 }, clear: { years: 0, dry: 0 } };
    for (let k = 0; k < 2000; k++) {
      const seed = Math.floor(hash2(k, 1) * 0x100000000);
      let nino = 0;
      for (let year = 1; year <= 20; year++) {
        const now = climate(seed, year, nino);
        nino = now.nino;
        const after = seen[tradeWinds(seed, year)];
        after.years++;
        if (now.rain < 0.85) after.dry++;
      }
    }
    return seen;
  }
  const seen = record();
  const dry = (signal: Signal) => seen[signal].dry / seen[signal].years;

  it('tras una señal clara, el año sale seco entre el 60 y el 80 % de las veces', () => {
    expect(dry('clear')).toBeGreaterThan(0.6);
    expect(dry('clear')).toBeLessThan(0.8);
  });

  it('tras una débil, entre el 10 y el 30 %', () => {
    expect(dry('weak')).toBeGreaterThan(0.1);
    expect(dry('weak')).toBeLessThan(0.3);
  });

  it('sin señal, menos del 5 %', () => {
    expect(dry('none')).toBeLessThan(0.05);
  });

  it('la misma semilla y el mismo año dan siempre la misma señal', () => {
    const years = Array.from({ length: 200 }, (_, year) => year);
    expect(years.map((year) => tradeWinds(7, year))).toEqual(years.map((year) => tradeWinds(7, year)));
    expect(new Set(years.map((year) => tradeWinds(7, year)))).toEqual(new Set(['none', 'weak', 'clear']));
  });
});
