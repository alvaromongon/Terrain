import { describe, expect, it } from 'vitest';
import { Ecosystem, ECO_SCALE, type LifeState, type Year } from '../src/gen/ecosystem';
import { explain } from '../src/gen/explain';
import { generateIsland } from '../src/gen/island';

const SIZE = 256;
const islands = [1, 2, 3, 42].map((seed) => generateIsland(seed, SIZE));
const settled = (k = 0) => Ecosystem.of(islands[k])();
const sum = (field: Float32Array) => field.reduce((a, b) => a + b, 0);
const run = (eco: Ecosystem, years: number): Year[] => Array.from({ length: years }, () => eco.step());

/** Ladera boscosa con la pendiente media más parecida a la pedida. */
function slopeLike(eco: Ecosystem, island: (typeof islands)[number], wanted: number): number {
  const { size: m, forest } = eco;
  const h = (i: number) => island.height[((i / m) | 0) * ECO_SCALE * SIZE + (i % m) * ECO_SCALE];
  let [best, gap] = [-1, Infinity];
  for (let i = 0; i < m * m; i++) {
    if (forest[i] < 0.85) continue;
    let steep = 0;
    for (const j of [i, i - 2, i + 2, i - 2 * m, i + 2 * m]) steep += Math.hypot(h(j + 1) - h(j - 1), h(j + m) - h(j - m)) * m * 0.033 / 5;
    if (Math.abs(steep - wanted) < gap) [best, gap] = [i, Math.abs(steep - wanted)];
  }
  return best;
}
const patch = (m: number, at: number, r: number) =>
  Array.from({ length: m * m }, (_, i) => i).filter((i) => ((i % m) - (at % m)) ** 2 + (((i / m) | 0) - ((at / m) | 0)) ** 2 <= r * r);
const at = (state: LifeState, field: keyof LifeState, cells: number[]) => cells.reduce((a, i) => a + state[field][i], 0);

describe('ecosistema', () => {
  it('la misma semilla vive la misma historia', () => {
    const [a, b] = [settled(), settled()];
    expect(run(a, 20)).toEqual(run(b, 20));
    expect(a.state()).toEqual(b.state());
  });

  it.each([0, 1, 2, 3])('isla %i: sin tocarla, dos siglos después sigue igual de sana', (k) => {
    const eco = settled(k);
    const before = eco.state();
    const years = run(eco, 200);
    // La foto de un año depende del último incendio: se mira la media de los últimos treinta.
    const late = years.slice(-30);
    const early = years.slice(0, 30);
    for (const field of ['forest', 'soil'] as const) {
      const mean = (list: Year[]) => list.reduce((a, y) => a + y[field], 0) / list.length;
      expect(mean(late) / mean(early)).toBeGreaterThan(0.9);
      expect(mean(late) / mean(early)).toBeLessThan(1.1);
    }
    expect(sum(eco.forest) / sum(before.forest)).toBeGreaterThan(0.85);
  });

  it('estable no es quieto: hay años secos e incendios, y ninguno arrasa la isla', () => {
    const years = run(settled(), 200);
    expect(years.some((y) => y.rain < 0.65)).toBe(true);
    expect(years.some((y) => y.burnt > 0)).toBe(true);
    expect(Math.max(...years.map((y) => y.burnt))).toBeLessThan(0.3);
  });

  it('todo se queda entre 0 y 1', () => {
    const eco = settled(2);
    eco.disturb('burn', SIZE / 2, SIZE / 2, SIZE / 4);
    run(eco, 60);
    for (const field of [eco.soil, eco.forest, eco.grass]) {
      for (const v of field) if (!(v >= 0 && v <= 1)) throw new Error(String(v));
    }
  });
});

describe('alterar la isla', () => {
  /** Lo que queda en la zona talada respecto a la misma isla sin tocar. */
  const fell = (wanted: number, years: number) => {
    const [cut, wild] = [settled(), settled()];
    const spot = slopeLike(cut, islands[0], wanted);
    const m = cut.size;
    cut.disturb('fell', (spot % m) * ECO_SCALE, ((spot / m) | 0) * ECO_SCALE, 5 * ECO_SCALE);
    const history = [cut, wild].map((eco) => run(eco, years));
    const cells = patch(m, spot, 5);
    const left = (field: keyof LifeState) => at(cut.state(), field, cells) / at(wild.state(), field, cells);
    return { forest: left('forest'), soil: left('soil'), silt: history[0][0].silt / history[1][0].silt, spot, cut, wild };
  };

  it('en ladera suave el bosque vuelve en un siglo, no en una década', () => {
    expect(fell(0.1, 10).forest).toBeLessThan(0.5);
    expect(fell(0.1, 100).forest).toBeGreaterThan(0.9);
  });

  it('en ladera empinada se pierde suelo, llega barro al mar y la huella dura', () => {
    const [gentle, steep] = [fell(0.1, 100), fell(0.45, 100)];
    expect(steep.soil).toBeLessThan(gentle.soil - 0.1);
    expect(steep.forest).toBeLessThan(gentle.forest);
    expect(steep.silt).toBeGreaterThan(1.05);
  });

  it('explica lo que ha pasado, y no dice nada donde no ha pasado nada', () => {
    const eco = settled();
    const before = eco.state();
    const spot = slopeLike(eco, islands[0], 0.45);
    expect(explain(before, before, spot)).toEqual([]);
    eco.disturb('burn', (spot % eco.size) * ECO_SCALE, ((spot / eco.size) | 0) * ECO_SCALE, 10);
    expect(explain(before, eco.state(), spot)[0]).toBe('Ha ardido hace poco');
    run(eco, 12);
    const text = explain(before, eco.state(), spot).join('\n');
    expect(text).toMatch(/del bosque/);
    expect(text).toMatch(/del suelo/);
  });
});
