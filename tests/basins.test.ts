import { describe, expect, it } from 'vitest';
import { generateIsland } from '../src/gen/island';
import { levelsAt, reachOf } from '../src/scene/levels';
import { broadParts, traceOutlines } from '../src/scene/outlines';

const SIZE = 256;
const islands = [1, 2, 3, 42, 123456].map((seed) => generateIsland(seed, SIZE));

describe('cuencas', () => {
  it.each(islands)('semilla $seed: con el rótulo dentro y sin contar el mar', ({ basins, basin, height }) => {
    expect(basins.length).toBeGreaterThan(5);
    basins.forEach(({ cell, share }, k) => {
      expect(basin[cell]).toBe(k + 1);
      expect(share).toBeGreaterThan(0.015);
    });
    basin.forEach((b, i) => height[i] <= 0 && expect(b).toBe(0));
  });

  it.each(islands)('semilla $seed: el agua nunca cambia de cuenca', ({ basin, receiver, height }) => {
    for (let i = 0; i < basin.length; i++) {
      if (height[i] > 0 && height[receiver[i]] > 0) expect(basin[receiver[i]]).toBe(basin[i]);
    }
  });

  it.each(islands)('semilla $seed: dice el bioma que más hay', ({ basins, basin, biome }) => {
    basins.forEach(({ cover }, k) => {
      const count = new Map<number, number>();
      basin.forEach((b, i) => b === k + 1 && count.set(biome[i], (count.get(biome[i]) ?? 0) + 1));
      expect(count.get(cover[0])).toBe(Math.max(...count.values()));
    });
  });
});

describe('líneas del mapa', () => {
  // Tres zonas que se juntan en el centro, con mar alrededor.
  const n = 12;
  const zone = Array.from({ length: n * n }, (_, i) => {
    const [x, y] = [i % n, (i / n) | 0];
    if (x < 2 || y < 2 || x > 9 || y > 9) return 0;
    return y < 6 ? 1 : x < 6 ? 2 : 3;
  });

  it('una por cada par de vecinas, sin repasar la costa', () => {
    const pairs = traceOutlines(zone, n).map(({ a, b }) => `${a}-${b}`).sort();
    expect(pairs).toEqual(['2-1', '3-1', '3-2']);
  });

  it('se tocan donde se juntan tres zonas', () => {
    const ends = traceOutlines(zone, n).map(({ points: p }) => [p.slice(0, 2).join(), p.slice(-2).join()]);
    for (const pair of ends) expect(pair).toContain('5.5,5.5');
  });

  it('una zona suelta queda rodeada por un anillo cerrado', () => {
    const island = zone.map((z) => (z > 0 ? 1 : 0));
    const [ring, ...rest] = traceOutlines(island, n, true);
    expect(rest).toEqual([]);
    expect(ring.points.slice(0, 2)).toEqual(ring.points.slice(-2));
  });

  it('los hilos de una celda no cuentan como vega', () => {
    const mask = Uint8Array.from({ length: 400 }, (_, i) => Number(i % 20 === 3 || (i % 20 > 8 && i % 20 < 16 && i > 100 && i < 300)));
    const broad = broadParts(mask, 20, 2);
    expect(broad[10 * 20 + 3]).toBe(0);
    expect(broad[10 * 20 + 12]).toBe(1);
  });
});

describe('altura del mapa', () => {
  it('de lejos la isla, después una cuenca y de cerca nada', () => {
    expect(levelsAt(220)).toEqual({ island: 1, basin: 0 });
    expect(levelsAt(70)).toEqual({ island: 0, basin: 1 });
    expect(levelsAt(15)).toEqual({ island: 0, basin: 0 });
  });

  it('en vertical, la vista de partida también es la de la isla entera', () => {
    // `reset` aleja la cámara en la misma proporción.
    expect(reachOf(200 * (1.25 / 0.5), 0.5)).toBeCloseTo(200);
    expect(reachOf(200, 1.6)).toBe(200);
  });
});
