import { Biome, temperature, type RainBands } from './biomes';
import { PEAK } from './island';
import { FLOOD_RARE, FLOOD_YEARLY } from './seasons';
import { fineAshAt, oldLavaAt, type Volcano } from './volcanoes';

interface Ground {
  height: Float32Array;
  rain: Float32Array;
  bands: RainBands;
  biome: Uint8Array;
  flood: Float32Array;
  volcanoes: Volcano[];
}

const STERILE: ReadonlySet<number> = new Set([Biome.Ocean, Biome.Beach, Biome.Snow, Biome.Mangrove, Biome.Lava]);
const ramp = (from: number, to: number, v: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));

/**
 * Lo buena que es la tierra, de 0 a 1. La lluvia pone la base; la lava antigua y la ceniza la
 * enriquecen, sobre todo donde llueve, que es lo que las convierte en suelo; las crecidas dejan
 * limo en las vegas. En pendiente o con frío, nada de eso sirve.
 */
export function soilFertility({ height, rain, bands, biome, flood, volcanoes }: Ground, n: number): Float32Array {
  const out = new Float32Array(n * n);
  for (let i = 0; i < out.length; i++) {
    if (height[i] <= 0 || STERILE.has(biome[i])) continue;
    const [x, y] = [(i % n) / n, ((i / n) | 0) / n];
    const water = 0.15 * ramp(0, bands.arid, rain[i]) + 0.35 * ramp(bands.arid, bands.dry, rain[i]) + 0.5 * ramp(bands.dry, bands.wet, rain[i]);
    const ash = Math.max(oldLavaAt(volcanoes, x, y), 0.6 * fineAshAt(volcanoes, x, y));
    const silt = 1 - ramp(FLOOD_YEARLY, FLOOD_RARE, flood[i]);
    const gx = height[i + 1] - height[i - 1];
    const gy = height[i + n] - height[i - n];
    const slope = Math.sqrt(gx * gx + gy * gy) * n * PEAK * 0.5;
    const usable = (1 - ramp(0.18, 0.55, slope)) * ramp(9, 19, temperature(height[i]));
    out[i] = Math.min(1, (0.08 + 0.42 * water + ash * (0.1 + 0.45 * water) + 0.22 * silt) * usable);
  }
  return out;
}

export type SoilLevel = 'none' | 'poor' | 'fair' | 'good' | 'rich';

/** Fertilidad a partir de la que empieza cada nivel, del segundo en adelante. */
export const SOIL_STEPS = [0.08, 0.28, 0.48, 0.68] as const;
const LEVELS: readonly SoilLevel[] = ['none', 'poor', 'fair', 'good', 'rich'];

export const soilLevel = (fertility: number): SoilLevel => LEVELS[SOIL_STEPS.filter((step) => fertility >= step).length];

/** De más suave a más fuerte: a partir de `steep`, sin raíces la lluvia se lleva el suelo. */
export type Steepness = 'flat' | 'gentle' | 'steep' | 'cliff';
export const SLOPE_STEPS = [0.12, 0.3, 0.6] as const;

/** Celdas entre las que se mide la pendiente: una del ecosistema. */
const SPAN = 2;

/** Pendiente en tanto por uno, a la escala con la que el ecosistema calcula lo que arrastra la lluvia. */
export function slopeAt(height: Float32Array, n: number, cell: number): number {
  const [x, y] = [cell % n, (cell / n) | 0];
  const at = (px: number, py: number) => Math.max(0, height[Math.min(n - 1, Math.max(0, py)) * n + Math.min(n - 1, Math.max(0, px))]);
  const gx = at(x + SPAN, y) - at(x - SPAN, y);
  const gy = at(x, y + SPAN) - at(x, y - SPAN);
  return (Math.sqrt(gx * gx + gy * gy) * (n / SPAN) * PEAK) / 2;
}

export const steepness = (slope: number): Steepness =>
  slope < SLOPE_STEPS[0] ? 'flat' : slope < SLOPE_STEPS[1] ? 'gentle' : slope < SLOPE_STEPS[2] ? 'steep' : 'cliff';
