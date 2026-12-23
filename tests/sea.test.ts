import { describe, expect, it } from 'vitest';
import { generateIsland } from '../src/gen/island';
import { isCoast, Landing, navigable, TIDE_RANGE } from '../src/gen/sea';

const n = 512;
const islands = [1, 42, 777].map((seed) => generateIsland(seed, n));

describe.each(islands)('mar, semilla $seed', (island) => {
  const { height, reef, swell, landing } = island;
  const count = (test: (i: number) => boolean) => height.reduce((s, _, i) => s + (test(i) ? 1 : 0), 0);

  it('hay arrecife que asoma en bajamar, laguna detrás y mar profundo en los bordes', () => {
    expect(count((i) => reef[i] > 0.5 && height[i] > -TIDE_RANGE)).toBeGreaterThan(200);
    expect(count((i) => height[i] <= 0 && swell[i] < 0.2 && height[i] < -TIDE_RANGE)).toBeGreaterThan(3000);
    for (let k = 0; k < n; k++) for (const i of [k, k * n, (n - 1) * n + k]) expect(height[i]).toBeLessThan(-0.1);
  });

  it('el coral y las mareas nunca invaden la tierra', () => {
    height.forEach((h, i) => h > 0 && expect(reef[i]).toBe(0));
  });

  it('en pleamar se navega por todo lo navegable en bajamar y por algo más', () => {
    const low = navigable(island, true);
    const high = navigable(island, false);
    expect(low.every((v, i) => !v || high[i])).toBe(true);
    expect(count((i) => high[i] === 1)).toBeGreaterThan(count((i) => low[i] === 1) * 1.01);
  });

  it('hay desembarcos de varios tipos y solo en la costa', () => {
    const share = [0, 0, 0, 0];
    landing.forEach((v, i) => {
      if (isCoast(island, i)) share[v]++;
      else expect(v).toBe(Landing.None);
    });
    const total = share.reduce((a, b) => a + b);
    expect(share[Landing.Always] / total).toBeGreaterThan(0.05);
    expect(share[Landing.HighTide] / total).toBeGreaterThan(0.02);
    expect(share[Landing.Rough] / total).toBeGreaterThan(0.02);
  });
});
