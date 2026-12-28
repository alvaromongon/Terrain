import { describe, expect, it } from 'vitest';
import { slopeAt, steepness } from '../src/gen/soil';
import { Biome } from '../src/gen/biomes';
import { generateIsland, PEAK, TREE_STRIDE } from '../src/gen/island';

const SIZE = 256;
const seeds = [1, 2, 3, 42, 123456];
const islands = seeds.map((seed) => generateIsland(seed, SIZE));

describe('generateIsland', () => {
  it('es determinista', () => {
    const again = generateIsland(seeds[0], SIZE);
    expect(again).toEqual(islands[0]);
    expect(islands[1].height).not.toEqual(islands[0].height);
  });

  it.each(islands)('semilla $seed: isla rodeada de mar', ({ height, volcanism }) => {
    for (let k = 0; k < SIZE; k++) {
      for (const i of [k, k * SIZE, k * SIZE + SIZE - 1, (SIZE - 1) * SIZE + k]) {
        expect(height[i]).toBeLessThanOrEqual(0);
      }
    }
    const land = height.filter((h) => h > 0).length / height.length;
    expect(land).toBeGreaterThan(0.1);
    expect(land).toBeLessThan(0.5);
    expect(Math.max(...height)).toBeCloseTo({ active: 1, dormant: 0.8, none: 0.58 }[volcanism], 5);
  });

  it.each(islands)('semilla $seed: toda el agua baja hasta el mar', ({ height, receiver }) => {
    let uphill = 0;
    let stuck = 0;
    for (let i = 0; i < height.length; i++) {
      if (height[i] <= 0) continue;
      if (receiver[i] === i) stuck++;
      else if (height[receiver[i]] >= height[i]) uphill++;
    }
    expect({ uphill, stuck }).toEqual({ uphill: 0, stuck: 0 });
  });

  it.each(islands)('semilla $seed: ríos y biomas variados', ({ rivers, biome, trees, height, volcanism }) => {
    expect(rivers.length).toBeGreaterThan(5);
    const present = new Set(biome);
    for (const b of [Biome.Beach, Biome.Woodland, Biome.Rainforest]) {
      expect(present).toContain(b);
    }
    // Solo las cumbres jóvenes llegan a la nieve.
    expect(present.has(Biome.Snow)).toBe(volcanism === 'active');
    for (let t = 0; t < trees.length; t += TREE_STRIDE) {
      expect(height[(trees[t + 1] | 0) * SIZE + (trees[t] | 0)]).toBeGreaterThan(0);
    }
  });

  it('unas islas tienen sabana y otras casi nada, según la lluvia que trae el mar', () => {
    const share = [1, 2, 3, 5, 10, 12].map((seed) => {
      const { biome } = generateIsland(seed, SIZE);
      const land = biome.filter((b) => b !== Biome.Ocean).length;
      return biome.filter((b) => b === Biome.Savanna || b === Biome.Arid).length / land;
    });
    expect(Math.min(...share)).toBeLessThan(0.03);
    expect(Math.max(...share)).toBeGreaterThan(0.12);
    expect(Math.max(...share)).toBeLessThan(0.35);
  });

  it.each(islands)('semilla $seed: hay sitio llano para vivir y las paredes son la excepción', ({ height }) => {
    let [land, gentle, wall] = [0, 0, 0];
    for (let i = SIZE; i < height.length - SIZE; i++) {
      if (height[i] <= 0) continue;
      const slope = (Math.hypot(height[i + 1] - height[i - 1], height[i + SIZE] - height[i - SIZE]) / 2) * PEAK * SIZE;
      land++;
      if (slope < 0.15) gentle++;
      if (slope > 0.6) wall++;
    }
    expect(gentle / land).toBeGreaterThan(0.25);
    expect(wall / land).toBeLessThan(0.2);
  });

  it.each(islands.filter((i) => i.volcanism === 'active'))('semilla $seed: volcán activo tierra adentro, con cráter y lava', ({ volcanoes, height, biome }) => {
    expect(volcanoes.length).toBeGreaterThanOrEqual(1);
    expect(volcanoes.map((v) => v.active)).toEqual(volcanoes.map((_, k) => k === 0));
    const [v] = volcanoes;
    const at = (r: number, a: number) =>
      height[Math.round((v.y + r * v.crater * Math.sin(a)) * SIZE) * SIZE + Math.round((v.x + r * v.crater * Math.cos(a)) * SIZE)];
    const rim = Math.max(...Array.from({ length: 16 }, (_, k) => at(1.6, (k * Math.PI) / 8)));
    expect(at(0, 0)).toBeGreaterThan(0.2);
    expect(rim).toBeGreaterThan(at(0, 0) * 1.1);
    expect(biome).toContain(Biome.Lava);
  });

  it.each(islands)('semilla $seed: llueve más a barlovento que a sotavento', ({ rain, height }) => {
    let west = 0, east = 0, nw = 0, ne = 0;
    for (let y = 0; y < SIZE; y++) {
      const row = [...Array(SIZE).keys()].filter((x) => height[y * SIZE + x] > 0);
      row.forEach((x, k) => {
        if (k < row.length / 2) { west += rain[y * SIZE + x]; nw++; }
        else { east += rain[y * SIZE + x]; ne++; }
      });
    }
    expect(west / nw).toBeGreaterThan((east / ne) * 1.3);
  });
});

describe('pendiente', () => {
  it('mide lo mismo en cualquier dirección, y en llano da cero', () => {
    const n = 64;
    const ramp = (dx: number, dy: number) => Float32Array.from({ length: n * n }, (_, i) => 0.5 + ((i % n) * dx + ((i / n) | 0) * dy) / n);
    const middle = 32 * n + 32;
    expect(slopeAt(ramp(0, 0), n, middle)).toBe(0);
    expect(slopeAt(ramp(1, 0), n, middle)).toBeCloseTo(slopeAt(ramp(0, 1), n, middle));
    expect(slopeAt(ramp(2, 0), n, middle)).toBeCloseTo(2 * slopeAt(ramp(1, 0), n, middle));
    expect([0, 0.2, 0.4, 0.8].map(steepness)).toEqual(['flat', 'gentle', 'steep', 'cliff']);
  });
});
