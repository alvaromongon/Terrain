import type { Drainage, River } from './hydrology';
import type { Island } from './island';

/** Fracción de los cauces, en longitud, que se seca en la estación seca. */
const TORRENT_SHARE = 0.55;

/**
 * Distingue ríos permanentes de torrentes por su caudal de estiaje: lo que la cuenca aporta sin
 * lluvias (más cuanto más húmeda) menos lo que se pierde por el camino. Un río que nace en la selva
 * puede secarse al cruzar la zona árida.
 */
export function markPermanent(rivers: River[], rain: Float32Array, net: Drainage): void {
  let mean = 0;
  for (let q = net.seaCount; q < net.order.length; q++) mean += rain[net.order[q]];
  mean /= net.order.length - net.seaCount;

  const base = new Float32Array(rain.length);
  for (let q = net.order.length - 1; q >= net.seaCount; q--) {
    const i = net.order[q];
    base[i] = Math.max(0, base[i] + rain[i] - 0.8 * mean);
    base[net.receiver[i]] += base[i];
  }

  // La última celda de cada río pertenece a otro cauce o al mar.
  const values = rivers.flatMap(({ cells }) => Array.from(cells.subarray(0, -1), (i) => base[i])).sort((a, b) => a - b);
  const threshold = Math.max(values[Math.floor(values.length * TORRENT_SHARE)], 1e-6);
  for (const { cells, permanent } of rivers) {
    for (let k = 0; k < cells.length; k++) permanent[k] = base[cells[Math.min(k, cells.length - 2)]] > threshold ? 1 : 0;
  }
}

/** Riesgo a partir del cual una celda ya no se inunda nunca. */
export const FLOOD_SAFE = 4;
/** Por debajo se inunda en la crecida de cada año. */
export const FLOOD_YEARLY = 1;
/** Por debajo solo se inunda en crecidas excepcionales. */
export const FLOOD_RARE = 2.2;

/**
 * Riesgo de inundación: altura de cada celda sobre el cauce al que desagua, dividida por lo que
 * sube ese río en la crecida anual. 0 en el cauce, 1 en el límite de la crecida.
 */
export function floodRisk(
  height: Float32Array,
  flow: Float32Array,
  rivers: River[],
  { receiver, order, seaCount }: Drainage,
  n: number,
): Float32Array {
  let max = 0;
  const channel = new Int32Array(n * n).fill(-1);
  for (const { cells } of rivers) {
    for (const i of cells.subarray(0, -1)) {
      channel[i] = i;
      max = Math.max(max, flow[i]);
    }
  }
  const risk = new Float32Array(n * n).fill(FLOOD_SAFE);
  // De abajo arriba, así el receptor ya sabe a qué cauce desagua.
  for (let q = seaCount; q < order.length; q++) {
    const i = order[q];
    if (channel[i] < 0) channel[i] = channel[receiver[i]];
    const c = channel[i];
    if (c < 0) continue;
    const rise = 0.004 + 0.022 * Math.sqrt(flow[c] / max);
    risk[i] = Math.min(FLOOD_SAFE, (height[i] - height[c]) / rise);
  }
  // Los meandros se apartan del fondo del valle: donde se ve el río también es cauce.
  for (const { points, width } of rivers) {
    for (let k = 0; k < width.length - 1; k++) {
      const [x, y, r] = [points[k * 3], points[k * 3 + 1], Math.max(0.5, width[k] / 2)];
      for (let j = Math.ceil(y - r); j <= y + r; j++) {
        for (let i = Math.ceil(x - r); i <= x + r; i++) {
          const cell = j * n + i;
          if (height[cell] <= 0 || (i - x) * (i - x) + (j - y) * (j - y) > r * r) continue;
          risk[cell] = 0;
          channel[cell] = cell;
        }
      }
    }
  }
  // Suaviza los escalones entre celdas vecinas que desaguan a tramos distintos.
  const smooth = risk.slice();
  for (let q = seaCount; q < order.length; q++) {
    const i = order[q];
    if (channel[i] === i) continue;
    let sum = 0;
    for (let dy = -n; dy <= n; dy += n) for (let dx = -1; dx <= 1; dx++) sum += risk[i + dy + dx];
    smooth[i] = sum / 9;
  }
  return smooth;
}

export type FloodLevel = 'yearly' | 'rare' | 'safe';

export function floodLevel(island: Pick<Island, 'flood'>, cell: number): FloodLevel {
  const risk = island.flood[cell];
  return risk < FLOOD_YEARLY ? 'yearly' : risk < FLOOD_RARE ? 'rare' : 'safe';
}

/** Distancia en celdas al agua dulce más cercana que no se seca. */
export function permanentWaterDistance(
  { rivers, size: n }: Pick<Island, 'rivers' | 'size'>,
  cell: number,
  runs: (river: number) => boolean = () => true,
): number {
  const x = cell % n;
  const y = (cell / n) | 0;
  let best = Infinity;
  for (const { points, permanent, cells } of rivers) {
    for (let k = 0; k < permanent.length - 1; k++) {
      if (!permanent[k] || !runs(cells[k])) continue;
      const dx = points[k * 3] - x;
      const dy = points[k * 3 + 1] - y;
      best = Math.min(best, dx * dx + dy * dy);
    }
  }
  return Math.sqrt(best);
}

/** Un río es torrente si la mayor parte de su curso se seca. */
export const isTorrent = ({ permanent }: River) => permanent.reduce((a, b) => a + b, 0) < permanent.length / 2;

export type Season = 'dry' | 'rains' | 'flood';
