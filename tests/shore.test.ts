import { describe, expect, it } from 'vitest';
import { SHORE_REACH, shoreDistance } from '../src/scene/shore';

/** Playa recta que baja hacia el este y cruza `level` 0 en x = 8,25. */
const n = 32;
const ramp = Float32Array.from({ length: n * n }, (_, i) => (8.25 - (i % n)) * 0.002);

describe('distancia a la orilla', () => {
  it('es positiva en el mar, negativa en tierra y precisa entre celdas', () => {
    const d = shoreDistance(ramp, n, 0);
    const at = (x: number) => d[16 * n + x];
    expect(at(8)).toBeCloseTo(-0.25, 4);
    expect(at(9)).toBeCloseTo(0.75, 4);
    expect(at(13)).toBeCloseTo(4.75, 4);
    expect(at(4)).toBeCloseTo(-4.25, 4);
  });

  it('se aleja al bajar la marea', () => {
    // Bajar 0,008 descubre cuatro celdas más.
    const d = shoreDistance(ramp, n, -0.008);
    expect(d[16 * n + 12]).toBeCloseTo(-0.25, 4);
    expect(d[16 * n + 13]).toBeCloseTo(0.75, 4);
  });

  it('no pasa del alcance, tampoco sin costa', () => {
    const d = shoreDistance(new Float32Array(n * n).fill(-1), n, 0);
    expect(Math.max(...d)).toBe(SHORE_REACH);
    expect(Math.min(...d)).toBe(SHORE_REACH);
  });
});
