import type { RainBands } from './biomes';
import type { Drainage } from './hydrology';

export type Climate = 'wet' | 'mild' | 'dry';

/** Comarca: varias cuencas vecinas con nombre propio. */
export interface Region {
  /** Celda donde rotularla. */
  cell: number;
  /** Parte de la isla que ocupa, 0..1. */
  share: number;
  climate: Climate;
}

export interface Regions {
  /** Cuenca de cada celda, desde 1; 0 en el mar y en los islotes. */
  basin: Uint8Array;
  /** Comarca de cada celda, desde 1; la número k está en `regions[k - 1]`. */
  region: Uint8Array;
  regions: Region[];
  /** Comarca a la que pertenece cada cuenca, por número de cuenca. */
  basinRegion: number[];
}

/** Tamaño mínimo, en parte de la isla: lo menor se une a la vecina con la que comparte más linde. */
const MIN_BASIN = 0.02;
const MIN_REGION = 0.1;

/**
 * Divide la isla por sus divisorias de aguas. Las comarcas son uniones de cuencas, así que sus
 * lindes van siempre por las crestas y nunca parten un valle.
 */
export function findRegions(rain: Float32Array, bands: RainBands, net: Drainage, n: number): Regions {
  // Cada celda pertenece a la desembocadura en la que acaba su agua.
  const outlet = new Int32Array(n * n).fill(-1);
  for (let k = net.seaCount; k < net.order.length; k++) {
    const i = net.order[k];
    const down = net.receiver[i];
    outlet[i] = outlet[down] < 0 ? i : outlet[down];
  }
  const land = net.order.length - net.seaCount;
  const basins = merge(outlet, n, land * MIN_BASIN);
  const areas = merge(basins, n, land * MIN_REGION);
  const basin = number(basins, land * MIN_BASIN);
  const region = number(areas, land * MIN_BASIN);
  const basinRegion: number[] = [0];
  basin.forEach((b, i) => (basinRegion[b] = region[i]));
  basinRegion[0] = 0;
  return { basin, region, basinRegion, regions: describe(region, rain, bands, land, n) };
}

/** Une cada zona menor que `min` a su vecina de linde más larga, empezando por las más pequeñas. */
function merge(zone: Int32Array, n: number, min: number): Int32Array {
  // Los identificadores son celdas: numerarlos seguidos permite usar listas, mucho más rápidas.
  const index = new Int32Array(zone.length).fill(-1);
  const names: number[] = [];
  const area: number[] = [];
  for (const z of zone) {
    if (z < 0) continue;
    if (index[z] < 0) {
      index[z] = names.length;
      names.push(z);
      area.push(0);
    }
    area[index[z]]++;
  }
  const borders = names.map(() => new Map<number, number>());
  const touch = (a: number, b: number, length: number) => borders[a].set(b, (borders[a].get(b) ?? 0) + length);
  const meet = (i: number, j: number) => {
    if (zone[i] < 0 || zone[j] < 0 || zone[i] === zone[j]) return;
    touch(index[zone[i]], index[zone[j]], 1);
    touch(index[zone[j]], index[zone[i]], 1);
  };
  for (let i = 0; i < zone.length - n; i++) {
    meet(i, i + 1);
    meet(i, i + n);
  }

  const parent = names.map((_, k) => k);
  let pending = names.map((_, k) => k);
  for (;;) {
    pending = pending.filter((k) => parent[k] === k && area[k] < min && borders[k].size > 0);
    if (pending.length === 0) break;
    const small = pending.reduce((a, b) => (area[b] < area[a] ? b : a));
    let into = -1;
    let longest = 0;
    for (const [k, length] of borders[small]) if (length > longest) [into, longest] = [k, length];
    parent[small] = into;
    area[into] += area[small];
    for (const [k, length] of borders[small]) {
      borders[k].delete(small);
      if (k === into) continue;
      touch(into, k, length);
      touch(k, into, length);
    }
  }
  const root = parent.map((k) => {
    while (parent[k] !== k) k = parent[k];
    return names[k];
  });
  return zone.map((z) => (z < 0 ? z : root[index[z]]));
}

/** Numera las zonas desde 1; las que no llegan a `min` son islotes sueltos y se quedan en 0. */
function number(zone: Int32Array, min: number): Uint8Array {
  const area = new Int32Array(zone.length);
  for (const z of zone) if (z >= 0) area[z]++;
  const id = new Uint8Array(zone.length);
  let count = 0;
  area.forEach((size, z) => {
    if (size >= min) id[z] = ++count;
  });
  return Uint8Array.from(zone, (z) => (z < 0 ? 0 : id[z]));
}

function describe(region: Uint8Array, rain: Float32Array, bands: RainBands, land: number, n: number): Region[] {
  const sums = Array.from({ length: region.reduce((a, b) => Math.max(a, b), 0) }, () => ({ cells: 0, x: 0, y: 0, wet: 0, dry: 0 }));
  region.forEach((r, i) => {
    if (r === 0) return;
    const s = sums[r - 1];
    s.cells++;
    s.x += i % n;
    s.y += (i / n) | 0;
    if (rain[i] >= bands.wet) s.wet++;
    if (rain[i] < bands.dry) s.dry++;
  });
  // Rótulo en el centro o, si la comarca es curva y el centro cae fuera, en lo más cercano.
  const cell = sums.map(() => -1);
  const nearest = sums.map(() => Infinity);
  region.forEach((r, i) => {
    if (r === 0) return;
    const s = sums[r - 1];
    const [dx, dy] = [(i % n) - s.x / s.cells, ((i / n) | 0) - s.y / s.cells];
    if (dx * dx + dy * dy < nearest[r - 1]) [nearest[r - 1], cell[r - 1]] = [dx * dx + dy * dy, i];
  });
  return sums.map(({ cells, wet, dry }, k) => ({
    cell: cell[k],
    share: cells / land,
    climate: wet > cells * 0.4 ? 'wet' : dry > cells * 0.6 ? 'dry' : 'mild',
  }));
}
