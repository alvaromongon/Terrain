import { describe, expect, it } from 'vitest';
import { Biome } from '../src/gen/biomes';
import { generateIsland } from '../src/gen/island';
import { hashSeed } from '../src/gen/random';
import { SOIL_STEPS, soilLevel } from '../src/gen/soil';
import { oldLavaAt, volcanismOf } from '../src/gen/volcanoes';

const SIZE = 256;
const active = generateIsland(3, SIZE);
const dormant = generateIsland(123456, SIZE);
const none = generateIsland(2, SIZE);

describe('tipos de isla', () => {
  it('la semilla reparte las clases: 35 % activas, 40 % apagadas y el resto sin volcán', () => {
    const count = { active: 0, dormant: 0, none: 0 };
    for (let k = 0; k < 5000; k++) count[volcanismOf(hashSeed(`isla ${k}`))]++;
    expect(count.active / 5000).toBeCloseTo(0.35, 1);
    expect(count.dormant / 5000).toBeCloseTo(0.4, 1);
    expect(count.none / 5000).toBeCloseTo(0.25, 1);
  });

  it('solo la activa tiene un volcán vivo y lava reciente', () => {
    expect([active, dormant, none].map((i) => i.volcanism)).toEqual(['active', 'dormant', 'none']);
    expect(active.volcanoes.map((v) => v.active)).toEqual(active.volcanoes.map((_, k) => k === 0));
    expect(active.biome).toContain(Biome.Lava);
    expect(dormant.volcanoes.length).toBeGreaterThan(0);
    expect(dormant.volcanoes.some((v) => v.active || v.flows.some((f) => f.recent))).toBe(false);
    expect(dormant.biome).not.toContain(Biome.Lava);
    expect(none.volcanoes).toEqual([]);
    expect(none.biome).not.toContain(Biome.Lava);
  });
});

describe('suelo', () => {
  it('cada nivel empieza en su umbral, el mismo que pinta la capa', () => {
    expect([0, ...SOIL_STEPS, 1].map(soilLevel)).toEqual(['none', 'poor', 'fair', 'good', 'rich', 'rich']);
  });

  it('la lava reciente, la playa y el mar no se cultivan', () => {
    for (const { biome, fertility } of [active, dormant, none]) {
      biome.forEach((b, i) => {
        if (b === Biome.Lava || b === Biome.Beach || b === Biome.Ocean) expect(fertility[i]).toBe(0);
        expect(fertility[i]).toBeLessThanOrEqual(1);
      });
    }
  });

  it('la lava antigua mejora el suelo, y donde llueve mucho más que en lo seco', () => {
    // Un volcán activo con lava en la selva y en la sabana.
    const active = generateIsland(4, SIZE);
    // Misma isla, con y sin lava, para no confundirla con la pendiente o el frío.
    const mean = (wanted: (biome: number) => boolean, lava: boolean) => {
      const values = Array.from(active.fertility).filter((f, i) =>
        f > 0 && active.flood[i] > 2.5 && active.height[i] < 0.3 && wanted(active.biome[i])
        && (oldLavaAt(active.volcanoes, (i % SIZE) / SIZE, ((i / SIZE) | 0) / SIZE) > 0.6) === lava);
      expect(values.length).toBeGreaterThan(20);
      return values.reduce((a, b) => a + b, 0) / values.length;
    };
    const wet = (b: number) => b === Biome.Rainforest || b === Biome.CloudForest;
    const dry = (b: number) => b === Biome.Arid || b === Biome.Savanna;
    const [gainWet, gainDry] = [mean(wet, true) - mean(wet, false), mean(dry, true) - mean(dry, false)];
    expect(gainWet).toBeGreaterThan(0.1);
    expect(gainWet).toBeGreaterThan(gainDry);
    expect(gainDry).toBeGreaterThan(0);
  });
});
