import { describe, expect, it } from 'vitest';
import { RIVER_CURRENT_SCALE, riverDistance } from '../src/gen/hydrology';
import { Biome } from '../src/gen/biomes';
import { generateIsland, TREE_STRIDE } from '../src/gen/island';
import { floodLevel } from '../src/gen/seasons';

const island = generateIsland(7, 256);
const { rivers, riverField, riverCurrent, height, size: n } = island;

describe('forma de los ríos', () => {
  it('el agua está donde dicen los puntos, y ese suelo es inundable', () => {
    for (const { points, width } of rivers) {
      for (let k = 0; k < width.length - 1; k++) {
        const [x, y] = [points[k * 3], points[k * 3 + 1]];
        expect(riverDistance(riverField, n, x, y)).toBeLessThan(0.15);
        const cell = Math.round(y) * n + Math.round(x);
        if (width[k] > 1.5 && height[cell] > 0) expect(floodLevel(island, cell)).toBe('yearly');
      }
    }
  });

  it('nacen finos y no saltan de un punto al siguiente', () => {
    for (const { points, width } of rivers) {
      expect(width[0]).toBeLessThan(0.6);
      for (let k = 1; k < width.length; k++) {
        const step = Math.sqrt((points[k * 3] - points[k * 3 - 3]) ** 2 + (points[k * 3 + 1] - points[k * 3 - 2]) ** 2);
        expect(step).toBeLessThan(2.6);
      }
    }
  });

  it('los afluentes terminan dentro del río al que van', () => {
    const main = new Set(rivers.flatMap(({ cells }) => Array.from(cells.subarray(0, -1))));
    const tributaries = rivers.filter(({ cells }) => main.has(cells[cells.length - 1]));
    expect(tributaries.length).toBeGreaterThan(3);
    for (const river of tributaries) {
      const [x, y] = river.points.subarray(-3);
      const near = rivers.some((other) => other !== river && other.width.some((_, k) =>
        (other.points[k * 3] - x) ** 2 + (other.points[k * 3 + 1] - y) ** 2 < 0.01));
      expect(near).toBe(true);
    }
  });

  it('la corriente apunta río abajo', () => {
    const { points, width } = rivers[0];
    const m = n * RIVER_CURRENT_SCALE;
    let along = 0;
    for (let k = 2; k < width.length - 2; k++) {
      const at = (Math.round(points[k * 3 + 1] * RIVER_CURRENT_SCALE) * m + Math.round(points[k * 3] * RIVER_CURRENT_SCALE)) * 4;
      const dx = points[k * 3 + 3] - points[k * 3 - 3];
      const dy = points[k * 3 + 4] - points[k * 3 - 2];
      if ((riverCurrent[at + 1] - 128) * dx + (riverCurrent[at + 2] - 128) * dy > 0) along++;
    }
    expect(along / (width.length - 4)).toBeGreaterThan(0.97);
  });

  it('el agua se revuelve en pocos sitios, y siempre con un salto o una confluencia cerca', () => {
    const joins = new Set(rivers.map(({ cells }) => cells[cells.length - 1]));
    let total = 0;
    let rough = 0;
    for (const { cells, churn } of rivers) {
      churn.forEach((c, k) => {
        total++;
        if (c < 0.3) return;
        rough++;
        const before = cells.subarray(Math.max(0, k - 8), k + 1);
        const fall = height[before[0]] - height[cells[k]];
        expect(fall > 0.012 || before.some((cell) => joins.has(cell))).toBe(true);
      });
    }
    expect(rough).toBeGreaterThan(0);
    expect(rough / total).toBeLessThan(0.3);
  });

  it('en terreno seco, los árboles se juntan en las orillas de los cauces', () => {
    const n = 512;
    const { trees, biome, riverField } = generateIsland(42, n);
    const dry = (cell: number) => biome[cell] === Biome.Arid || biome[cell] === Biome.Savanna;
    const near = (x: number, y: number) => {
      const bank = riverDistance(riverField, n, x, y);
      return bank > 0.8 && bank < 1.9;
    };
    const [land, planted] = [[0, 0], [0, 0]];
    for (let i = 0; i < n * n; i++) if (dry(i)) land[near(i % n, (i / n) | 0) ? 1 : 0]++;
    for (let t = 0; t < trees.length; t += TREE_STRIDE) {
      const [x, y] = [trees[t], trees[t + 1]];
      if (dry((y | 0) * n + (x | 0))) planted[near(x, y) ? 1 : 0]++;
    }
    expect(land[1]).toBeGreaterThan(300);
    expect(planted[1] / land[1]).toBeGreaterThan((1.5 * planted[0]) / land[0]);
  });
});
