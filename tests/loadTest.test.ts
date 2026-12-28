import { describe, expect, it } from 'vitest';
import { generateIsland, TREE_STRIDE } from '../src/gen/island';
import { hashSeed } from '../src/gen/random';
import { Crowd, dryLand, JUNGLE, layerOf, pace, report } from '../src/scene/loadTest';

describe('prueba de carga', () => {
  it('la gente de mentira anda y no se mete en el agua', () => {
    const island = generateIsland(hashSeed('tres'), 256);
    const crowd = new Crowd(island, 500, { x: 57, y: 128 });
    const start = crowd.at.slice();
    for (let k = 0; k < 200; k++) crowd.step(0.1);
    let moved = 0;
    for (let k = 0; k < 500; k++) {
      const [x, y] = crowd.at.subarray(k * 2, k * 2 + 2);
      expect(dryLand(island, x, y)).toBe(true);
      if (Math.hypot(x - start[k * 2], y - start[k * 2 + 1]) > 0.5) moved++;
    }
    expect(moved).toBeGreaterThan(400);
  });

  it('la vista de selva cae en tierra y rodeada de árboles', () => {
    const { trees, ...island } = generateIsland(hashSeed('tres'), 512);
    expect(dryLand(island, JUNGLE.x, JUNGLE.y)).toBe(true);
    let near = 0;
    for (let t = 0; t < trees.length; t += TREE_STRIDE) if (Math.hypot(trees[t] - JUNGLE.x, trees[t + 1] - JUNGLE.y) < 15) near++;
    expect(near).toBeGreaterThan(100);
  });

  it('reparte las mallas por capas y las cuenta en el texto', () => {
    expect([layerOf('terrain-5-2-0', 'ground'), layerOf('fig-far', 'trees'), layerOf('water', 'water'), layerOf('crabs', 'crabs')]).toEqual(['suelo', 'plantas', 'mar', 'lo demás']);
    const saved = { suelo: 3.24, plantas: 2, mar: 1, nubes: 0.5, cielo: 0, 'lo demás': 0 };
    expect(report([], [{ view: 'Isla entera', cost: 7.4, saved }], 'Equipo')).toBe('Equipo\nIsla entera · 7,4 ms; se ahorra al apagar: suelo 3,2, plantas 2, mar 1, nubes 0,5, cielo 0, lo demás 0');
  });

  it('los FPS bajos salen del peor 5 % de los fotogramas', () => {
    const { fps, low } = pace([...new Array(95).fill(10), ...new Array(5).fill(50)]);
    expect(fps).toBeCloseTo(1000 / 12);
    expect(low).toBeCloseTo(20);
  });
});
