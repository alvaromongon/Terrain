import { Biome } from './biomes';
import type { Drainage } from './hydrology';

/** Cuenca: todo el terreno cuya agua acaba en el mismo sitio. */
export interface Basin {
  /** Celda donde rotularla. */
  cell: number;
  /** Parte de la isla que ocupa, 0..1. */
  share: number;
  /** Lo que más hay en ella: uno o dos biomas, de más a menos. */
  cover: Biome[];
}

export interface Basins {
  /** Cuenca de cada celda, desde 1; 0 en el mar y en los islotes. La número k está en `basins[k - 1]`. */
  basin: Uint8Array;
  basins: Basin[];
}

/** Tamaño mínimo, en parte de la isla: las franjas de costa menores se unen a la cuenca vecina. */
const MIN_BASIN = 0.02;
/** Parte de la cuenca que debe ocupar un segundo bioma para nombrarlo. */
const NOTABLE = 0.25;

/** Divide la isla por sus divisorias de aguas. */
export function findBasins(biome: Uint8Array, net: Drainage, n: number): Basins {
  // Cada celda pertenece a la desembocadura en la que acaba su agua.
  const outlet = new Int32Array(n * n).fill(-1);
  for (let k = net.seaCount; k < net.order.length; k++) {
    const i = net.order[k];
    const down = net.receiver[i];
    outlet[i] = outlet[down] < 0 ? i : outlet[down];
  }
  const land = net.order.length - net.seaCount;
  const basin = number(merge(outlet, n, land * MIN_BASIN), land * MIN_BASIN);
  return { basin, basins: describe(basin, biome, land, n) };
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

function describe(basin: Uint8Array, biome: Uint8Array, land: number, n: number): Basin[] {
  const sums = Array.from({ length: basin.reduce((a, b) => Math.max(a, b), 0) }, () => ({ cells: 0, x: 0, y: 0, biomes: new Array<number>(Biome.Lava + 1).fill(0) }));
  basin.forEach((b, i) => {
    if (b === 0) return;
    const s = sums[b - 1];
    s.cells++;
    s.x += i % n;
    s.y += (i / n) | 0;
    s.biomes[biome[i]]++;
  });
  // Rótulo en el centro o, si la cuenca es curva y el centro cae fuera, en lo más cercano.
  const cell = sums.map(() => -1);
  const nearest = sums.map(() => Infinity);
  basin.forEach((b, i) => {
    if (b === 0) return;
    const s = sums[b - 1];
    const [dx, dy] = [(i % n) - s.x / s.cells, ((i / n) | 0) - s.y / s.cells];
    if (dx * dx + dy * dy < nearest[b - 1]) [nearest[b - 1], cell[b - 1]] = [dx * dx + dy * dy, i];
  });
  return sums.map(({ cells, biomes }, k) => {
    const [first, second] = biomes.map((_, b) => b).sort((a, b) => biomes[b] - biomes[a] || a - b);
    return { cell: cell[k], share: cells / land, cover: biomes[second] > cells * NOTABLE ? [first, second] : [first] };
  });
}
