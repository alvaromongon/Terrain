import { describe, expect, it } from 'vitest';
import { createRng } from '../src/gen/random';
import { settleGroups } from '../src/scene/wildlife';

const SIZE = 128;
const kind = { fewest: 3, members: 8, groups: 20, spacing: 12, roam: [1, 2] as const };

describe('dónde viven los animales', () => {
  const field = new Float32Array((SIZE / 2) ** 2).map((_, i) => (i % 64 < 32 ? 1 : 0));

  it('solo donde hay de qué vivir, separados y siempre en los mismos sitios', () => {
    const place = () => settleGroups(kind, field, SIZE, createRng(7), () => true);
    const groups = place();
    expect(groups.length).toBeGreaterThan(10);
    for (const { home, full } of groups) {
      expect(field[home]).toBe(1);
      expect(full).toBeGreaterThanOrEqual(3);
      expect(full).toBeLessThanOrEqual(8);
    }
    groups.forEach((a, k) => groups.slice(k + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(12)));
    expect(place()).toEqual(groups);
  });

  it('sin sitio donde vivir no hay ninguno', () => {
    expect(settleGroups(kind, new Float32Array((SIZE / 2) ** 2), SIZE, createRng(7), () => true)).toEqual([]);
    expect(settleGroups(kind, field, SIZE, createRng(7), () => false)).toEqual([]);
  });
});
