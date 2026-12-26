import { describe, expect, it } from 'vitest';
import { Stands } from '../src/scene/stands';

const COUNT = 500;
/** Tamaños por año; `left` dice cuánto bosque queda cada año. */
const live = (left: number[]) => {
  const stands = new Stands(COUNT);
  return left.map((v, year) => {
    stands.pass(year === 0 ? 0 : 1, () => v);
    return stands.size.slice();
  });
};
const standing = (sizes: Float32Array) => sizes.filter((v) => v > 0).length;

describe('árboles', () => {
  it('con altibajos normales no cambia ninguno', () => {
    const years = live(Array.from({ length: 60 }, (_, y) => (y % 7 < 3 ? 0.86 : 0.98)));
    for (const sizes of years) expect(sizes.every((v) => v === 1)).toBe(true);
  });

  it('un árbol crece o muere, pero nunca encoge', () => {
    const years = live(Array.from({ length: 200 }, (_, y) => (y < 5 ? 1 : 0.1 + 0.9 * Math.abs(Math.sin(y * 0.13)) * (y % 3 ? 1 : 0.9))));
    for (let y = 1; y < years.length; y++) {
      years[y].forEach((v, i) => {
        if (v < years[y - 1][i] && v !== 0) throw new Error(`año ${y}, árbol ${i}: ${years[y - 1][i]} → ${v}`);
      });
    }
  });

  it('un fuego tumba parte de los árboles, y casi todos rebrotan', () => {
    const stands = new Stands(COUNT);
    stands.pass(1, () => 1, () => 0.7);
    const left = standing(stands.size) / COUNT;
    expect(left).toBeGreaterThan(0.6);
    expect(left).toBeLessThan(0.8);
    for (let y = 0; y < 30; y++) stands.pass(1, () => 1);
    expect(stands.size.every((v) => v === 1)).toBe(true);
  });

  it('deshacer devuelve los mismos árboles, con su edad', () => {
    const stands = new Stands(COUNT);
    for (const left of [0.3, 1, 1, 1]) stands.pass(1, () => left);
    const before = stands.size.slice();
    stands.save();
    stands.pass(0, () => 1, () => 0.2);
    expect(standing(stands.size)).toBeLessThan(standing(before));
    stands.undo();
    stands.pass(0, () => 1);
    expect(stands.size).toEqual(before);
  });

  it('al talar caen casi todos, y vuelven poco a poco hasta estar todos', () => {
    const years = live([1, 0.08, ...Array.from({ length: 120 }, (_, y) => Math.min(1, 0.08 + y / 80))]);
    expect(standing(years[1])).toBeLessThan(COUNT * 0.12);
    expect(standing(years[40])).toBeGreaterThan(COUNT * 0.2);
    expect(standing(years[40])).toBeLessThan(COUNT * 0.8);
    expect(years.at(-1)!.every((v) => v === 1)).toBe(true);
  });
});
