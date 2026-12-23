import { PEAK, sample, type Island } from '../gen/island';

/** Lado del mapa en unidades de escena. */
export const WORLD = 200;
const LAND_SCALE = PEAK * WORLD;
/** El fondo marino solo se aprecia cerca de la costa. */
const SEA_SCALE = 45;

export const elevation = (h: number) => h * (h > 0 ? LAND_SCALE : SEA_SCALE);

export const toWorldX = (gx: number, n: number) => (gx / (n - 1) - 0.5) * WORLD;
export const toWorldZ = (gy: number, n: number) => (0.5 - gy / (n - 1)) * WORLD;
export const toGridX = (x: number, n: number) => (x / WORLD + 0.5) * (n - 1);
export const toGridY = (z: number, n: number) => (0.5 - z / WORLD) * (n - 1);

/** Altura de la superficie visible (el mar cuenta como 0). */
export function surfaceAt(island: Island, x: number, z: number): number {
  const half = WORLD / 2;
  if (Math.abs(x) > half || Math.abs(z) > half) return 0;
  const n = island.size;
  return Math.max(0, elevation(sample(island.height, n, toGridX(x, n), toGridY(z, n))));
}
