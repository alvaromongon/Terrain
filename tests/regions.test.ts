import { describe, expect, it } from 'vitest';
import { generateIsland } from '../src/gen/island';
import { levelsAt, reachOf } from '../src/scene/levels';
import { broadParts, traceOutlines } from '../src/scene/outlines';

const SIZE = 256;
const islands = [1, 2, 3, 42, 123456].map((seed) => generateIsland(seed, SIZE));

describe('comarcas', () => {
  it.each(islands)('semilla $seed: pocas, grandes y con el rótulo dentro', ({ regions, region, height }) => {
    expect(regions.length).toBeGreaterThanOrEqual(2);
    expect(regions.length).toBeLessThanOrEqual(10);
    regions.forEach(({ cell, share }, k) => {
      expect(region[cell]).toBe(k + 1);
      expect(share).toBeGreaterThan(0.02);
    });
    region.forEach((r, i) => height[i] <= 0 && expect(r).toBe(0));
  });

  it.each(islands)('semilla $seed: el agua nunca cambia de cuenca, ni una cuenca de comarca', ({ basin, region, basinRegion, receiver, height }) => {
    for (let i = 0; i < basin.length; i++) {
      if (height[i] <= 0) continue;
      if (height[receiver[i]] > 0) expect(basin[receiver[i]]).toBe(basin[i]);
      expect(region[i]).toBe(basinRegion[basin[i]]);
    }
  });

  it('toda isla tiene un lado húmedo o uno seco que elegir', () => {
    for (const { regions } of islands) expect(new Set(regions.map((r) => r.climate)).size).toBeGreaterThan(1);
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
  it('de lejos la isla, después la comarca y de cerca nada', () => {
    expect(levelsAt(220)).toEqual({ island: 1, district: 0 });
    expect(levelsAt(70)).toEqual({ island: 0, district: 1 });
    expect(levelsAt(15)).toEqual({ island: 0, district: 0 });
  });

  it('en vertical, la vista de partida también es la de la isla entera', () => {
    // `reset` aleja la cámara en la misma proporción.
    expect(reachOf(200 * (1.25 / 0.5), 0.5)).toBeCloseTo(200);
    expect(reachOf(200, 1.6)).toBe(200);
  });
});
