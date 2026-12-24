import { describe, expect, it } from 'vitest';
import { generateIsland } from '../src/gen/island';
import { placeClouds } from '../src/scene/clouds';
import { surfaceAt } from '../src/scene/space';

const island = generateIsland(7, 256);
const clouds = placeClouds(island);

describe('nubes', () => {
  it('se forman donde más llueve', () => {
    const n = island.size;
    const land = [...island.rain].filter((_, i) => island.height[i] > 0);
    const average = land.reduce((a, b) => a + b, 0) / land.length;
    const under = (c: { x: number; z: number }) =>
      island.rain[Math.round((0.5 - c.z / 200) * (n - 1)) * n + Math.round((c.x / 200 + 0.5) * (n - 1))];
    expect(clouds.length).toBeGreaterThan(4);
    expect(under(clouds[0])).toBeGreaterThan(average);
    expect(clouds.map((c) => c.rank)).toEqual([...clouds.map((c) => c.rank)].sort((a, b) => a - b));
  });

  it('pasan por encima del terreno y separadas entre sí', () => {
    for (const c of clouds) {
      for (let d = -13; d <= 13; d += 1) expect(c.y).toBeGreaterThan(surfaceAt(island, c.x + d, c.z) + 1);
      for (const o of clouds) if (o !== c) expect(Math.hypot(o.x - c.x, o.z - c.z)).toBeGreaterThanOrEqual(20);
    }
  });
});
