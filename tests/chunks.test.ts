import { describe, expect, it } from 'vitest';
import { generateIsland } from '../src/gen/island';
import { hashSeed } from '../src/gen/random';
import { buildChunk, CHUNK, chunkVisible, DetailedGround, LEVELS, levelFor } from '../src/scene/chunks';
import { elevation } from '../src/scene/space';

const n = 256;
const island = generateIsland(42, n);
const ground = new DetailedGround(island);
const middle = n / CHUNK / 2;

describe('bloques de terreno', () => {
  it('elige más detalle al acercarse y no oscila en el límite', () => {
    expect([1000, 90, 30, 5].map((d) => levelFor(d, 0))).toEqual([0, 1, 2, 3]);
    const edge = LEVELS[2].range;
    expect(levelFor(edge * 1.05, 2)).toBe(2);
    expect(levelFor(edge * 1.05, 1)).toBe(1);
  });

  it.each([0, 1, 2, 3])('nivel %i: geometría válida y sin saltos con el vecino', (level) => {
    const a = buildChunk(ground, n, middle, middle, level);
    const b = buildChunk(ground, n, middle + 1, middle, level);
    const side = CHUNK * LEVELS[level].density;
    const row = side + 1;
    expect(Math.max(...a.indices)).toBeLessThan(a.positions.length / 3);
    expect([...a.positions, ...a.normals].every(Number.isFinite)).toBe(true);
    for (let k = 0; k < row; k++) {
      const right = (k * row + side) * 3;
      const left = k * row * 3;
      expect(a.positions.slice(right, right + 3)).toEqual(b.positions.slice(left, left + 3));
      expect(a.normals.slice(right, right + 3)).toEqual(b.normals.slice(left, left + 3));
    }
  });

  it('el detalle no cambia el mapa: misma costa y casi la misma altura', () => {
    let worst = 0;
    for (let y = 1; y < n - 2; y++) {
      for (let x = 1; x < n - 2; x++) {
        const base = elevation(island.height[y * n + x]);
        const fine = ground.at(x, y);
        expect(fine > 0).toBe(base > 0);
        worst = Math.max(worst, Math.abs(fine - base));
      }
    }
    expect(worst).toBeLessThan(0.3);
  });

  it('la orilla no se levanta en labio ante el fondo del mar', () => {
    // Una isla con pasos hondos frente a las desembocaduras.
    const island = generateIsland(hashSeed('Sevilla'), 512);
    const [n, ground] = [island.size, new DetailedGround(island)];
    let worst = -Infinity;
    for (let y = 2; y < n - 3; y++) {
      for (let x = 2; x < n - 3; x++) {
        const corners = [0, 1, n, n + 1].map((d) => elevation(island.height[y * n + x + d]));
        let sea = false;
        for (const dy of [-1, 0, 1, 2]) for (const dx of [-1, 0, 1, 2]) sea ||= island.height[(y + dy) * n + x + dx] <= 0;
        if (Math.max(...corners) <= 0 || !sea) continue;
        for (const [u, v] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
          worst = Math.max(worst, ground.at(x + u, y + v) - Math.max(...corners));
        }
      }
    }
    expect(worst).toBeLessThan(0.05);
  });

  it('ningún bloque con tierra se descarta', () => {
    island.height.forEach((h, i) => {
      if (h > 0) expect(chunkVisible(island, Math.floor((i % n) / CHUNK), Math.floor(i / n / CHUNK))).toBe(true);
    });
  });
});
