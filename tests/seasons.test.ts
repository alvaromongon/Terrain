import { describe, expect, it } from 'vitest';
import { generateIsland } from '../src/gen/island';
import { FLOOD_SAFE, FLOOD_YEARLY, isTorrent, permanentWaterDistance } from '../src/gen/seasons';

const n = 512;
const islands = [1, 42, 777].map((seed) => generateIsland(seed, n));

describe.each(islands)('estaciones, semilla $seed', (island) => {
  const { rivers, flood, height, rain } = island;

  it('hay ríos permanentes y torrentes, y los primeros nacen donde más llueve', () => {
    const torrents = rivers.filter(isTorrent);
    expect(torrents.length).toBeGreaterThan(3);
    expect(rivers.length - torrents.length).toBeGreaterThan(3);
    const wetness = (list: typeof rivers) => list.reduce((s, r) => s + rain[r.cells[0]], 0) / list.length;
    expect(wetness(rivers.filter((r) => !isTorrent(r)))).toBeGreaterThan(wetness(torrents));
  });

  it('se inunda una parte moderada de la isla, siempre junto a los cauces', () => {
    let land = 0, flooded = 0;
    height.forEach((h, i) => {
      if (h <= 0) expect(flood[i]).toBe(FLOOD_SAFE);
      else {
        land++;
        if (flood[i] < FLOOD_YEARLY) flooded++;
      }
    });
    expect(flooded / land).toBeGreaterThan(0.03);
    expect(flooded / land).toBeLessThan(0.2);
    for (const { cells } of rivers) for (const c of cells.subarray(0, -1)) expect(flood[c]).toBe(0);
  });

  it('mide la distancia al agua permanente', () => {
    // Se mide hasta donde se ve el agua. Se excluye el último punto: es la confluencia o el mar.
    const inner = rivers.flatMap(({ points, permanent }) => Array.from(permanent.subarray(0, -1), (p, k) =>
      [Math.round(points[k * 3 + 1]) * n + Math.round(points[k * 3]), p]));
    for (const [cell, p] of inner) if (p === 1) expect(permanentWaterDistance(island, cell)).toBeLessThan(0.75);
    const dry = inner.filter(([, p]) => p === 0).map(([cell]) => permanentWaterDistance(island, cell));
    expect(Math.max(...dry)).toBeGreaterThan(5);
  });
});
