// Geometría del terreno por bloques. Sin Babylon: se ejecuta en el worker.
import { riverDistance } from '../gen/hydrology';
import type { Island } from '../gen/island';
import { createNoise, type Noise2 } from '../gen/random';
import { elevation, toWorldX, toWorldZ, WORLD } from './space';

/** Lado de un bloque en celdas de la malla base. */
export const CHUNK = 32;

export interface Level {
  /** Vértices por celda base. */
  density: number;
  /** Distancia a la cámara hasta la que se usa. */
  range: number;
}

/** De lejos a cerca. Los dos últimos añaden relieve que la malla base no tiene. */
export const LEVELS: readonly Level[] = [
  { density: 0.5, range: Infinity },
  { density: 1, range: 95 },
  { density: 2, range: 24 },
  { density: 4, range: 7 },
];
const BASE_LEVELS = 2;
/** Cuánto se hunde el cauce de los ríos en el relieve cercano. */
const CHANNEL_DEPTH = 0.13;
/** Fondo que cuenta para dar forma a la orilla, en unidades de escena. */
const SHALLOW = -0.05;
/** Margen para no alternar entre dos niveles al moverse justo en el límite. */
const HYSTERESIS = 1.15;

/** Nivel para una distancia; `current` evita vaivenes. */
export function levelFor(distance: number, current: number): number {
  let level = 0;
  for (let l = 1; l < LEVELS.length; l++) {
    if (distance < LEVELS[l].range * (l <= current ? HYSTERESIS : 1)) level = l;
  }
  return level;
}

/** Por debajo de esta altura el agua es opaca (ver el alfa en water.ts): no se dibuja el fondo. */
const SEABED_LIMIT = -0.04;

export function chunkVisible({ height, size: n }: Pick<Island, 'height' | 'size'>, cx: number, cy: number, side = CHUNK): boolean {
  for (let y = cy * side; y <= Math.min(n - 1, (cy + 1) * side); y++) {
    for (let x = cx * side; x <= Math.min(n - 1, (cx + 1) * side); x++) {
      if (height[y * n + x] >= SEABED_LIMIT) return true;
    }
  }
  return false;
}

/**
 * Relieve continuo a partir de la malla base: interpolación suave más rugosidad fina.
 * Es solo visual y se aparta muy poco de la base, que es la que manda en las reglas.
 */
export class DetailedGround {
  private readonly noise: Noise2;
  private readonly n: number;

  constructor(private readonly island: Pick<Island, 'height' | 'size' | 'seed' | 'riverField'>) {
    this.noise = createNoise(island.seed + 41);
    this.n = island.size;
  }

  base(x: number, y: number): number {
    const { n } = this;
    x = x < 0 ? 0 : x > n - 1 ? n - 1 : x;
    y = y < 0 ? 0 : y > n - 1 ? n - 1 : y;
    return elevation(this.island.height[y * n + x]);
  }

  /** Lo mismo, con el fondo del mar a ras de orilla. */
  private shallow(x: number, y: number): number {
    return Math.max(SHALLOW, this.base(x, y));
  }

  at(x: number, y: number): number {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = x - i;
    const v = y - j;
    const a = this.base(i, j);
    const b = this.base(i + 1, j);
    const c = this.base(i, j + 1);
    const d = this.base(i + 1, j + 1);
    const flat = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    // Catmull-Rom: pasa por los puntos de la base sin las aristas de la bilineal. En tierra no mira lo
    // hondo que es el mar: ante una caída brusca la curva rebota y levantaría un labio en la orilla.
    const h = flat > 0 ? (p: number, r: number) => this.shallow(p, r) : (p: number, r: number) => this.base(p, r);
    const row = (r: number) => cubic(h(i - 1, r), h(i, r), h(i + 1, r), h(i + 2, r), u);
    const smooth = cubic(row(j - 1), row(j), row(j + 1), row(j + 2), v);
    if (flat <= 0) return Math.min(smooth, 0);

    const slope = Math.min(1, (Math.abs(b - a) + Math.abs(c - a)) * 1.6);
    const shore = Math.min(1, flat / 0.8);
    const river = riverDistance(this.island.riverField, this.n, x, y);
    const bank = Math.min(1, Math.max(0, river) / 1.2);
    // El cauce va hundido, con su talud: así el agua no parece pintada sobre la hierba.
    const dip = Math.min(1, Math.max(0, (0.45 - river) / 0.75));
    const channel = CHANNEL_DEPTH * dip * dip * (3 - 2 * dip) * shore;
    const rough =
      0.6 * this.noise(x * 0.9, y * 0.9) + 0.35 * this.noise(x * 2.1 + 9, y * 2.1) + 0.2 * this.noise(x * 4.7, y * 4.7 + 5);
    // El suavizado puede pasarse de largo junto a la costa: la tierra debe seguir siendo tierra.
    return Math.max(smooth + rough * (0.05 + 0.2 * slope) * shore * bank - channel, flat * 0.5);
  }
}

function cubic(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

export interface ChunkGeometry {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  uvs: Float32Array<ArrayBuffer>;
  indices: Uint16Array<ArrayBuffer>;
}

export function buildChunk(ground: DetailedGround, n: number, cx: number, cy: number, level: number): ChunkGeometry {
  const { density } = LEVELS[level];
  const step = 1 / density;
  const side = CHUNK * density;
  const row = side + 1;
  const limit = n - 1;
  const at = level < BASE_LEVELS ? (x: number, y: number) => ground.base(x, y) : (x: number, y: number) => ground.at(x, y);

  // Rejilla con un margen para que las normales coincidan entre bloques vecinos.
  // En los niveles lejanos la normal sale de la malla base completa: conserva el sombreado.
  const h = Math.min(step, 1);
  const count = row * row + 4 * row;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const wide = row + 2;
  const grid = new Float32Array(wide * wide);
  const gx = (k: number) => Math.min(limit, cx * CHUNK + k * step);
  const gy = (k: number) => Math.min(limit, cy * CHUNK + k * step);
  for (let j = 0; j < wide; j++) {
    for (let i = 0; i < wide; i++) grid[j * wide + i] = at(cx * CHUNK + (i - 1) * step, cy * CHUNK + (j - 1) * step);
  }
  const cell = (WORLD / limit) * h;
  for (let j = 0; j < row; j++) {
    for (let i = 0; i < row; i++) {
      const v = j * row + i;
      const [x, y] = [gx(i), gy(j)];
      const g = (j + 1) * wide + i + 1;
      positions[v * 3] = toWorldX(x, n);
      positions[v * 3 + 1] = grid[g];
      positions[v * 3 + 2] = toWorldZ(y, n);
      const west = step > 1 ? at(x - 1, y) : grid[g - 1];
      const east = step > 1 ? at(x + 1, y) : grid[g + 1];
      const north = step > 1 ? at(x, y - 1) : grid[g - wide];
      const south = step > 1 ? at(x, y + 1) : grid[g + wide];
      const nx = west - east;
      const nz = south - north;
      const l = Math.sqrt(nx * nx + nz * nz + 4 * cell * cell);
      normals[v * 3] = nx / l;
      normals[v * 3 + 1] = (2 * cell) / l;
      normals[v * 3 + 2] = nz / l;
      uvs[v * 2] = (x + 0.5) / n;
      uvs[v * 2 + 1] = 1 - (y + 0.5) / n;
    }
  }

  const indices = new Uint16Array((side * side + 4 * side) * 6);
  let o = 0;
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    // a-b arriba, c-d abajo.
    indices.set(flip ? [a, d, b, a, c, d] : [a, c, b, b, c, d], o);
    o += 6;
  };
  const y = (v: number) => positions[v * 3 + 1];
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const a = j * row + i;
      // La diagonal sigue la arista más llana: evita dientes de sierra en las crestas.
      quad(a, a + 1, a + row, a + row + 1, Math.abs(y(a) - y(a + row + 1)) < Math.abs(y(a + 1) - y(a + row)));
    }
  }

  // Faldón: baja el borde para tapar las rendijas entre bloques de distinto nivel.
  const drop = 0.9;
  const last = side * row;
  const edges: [(k: number) => number, boolean][] = [
    [(k) => k, true],
    [(k) => last + k, false],
    [(k) => k * row, false],
    [(k) => k * row + side, true],
  ];
  edges.forEach(([edge, outward], e) => {
    const base = row * row + e * row;
    for (let k = 0; k < row; k++) {
      const v = edge(k);
      const s = base + k;
      // Bajo el agua no se ven rendijas, pero sí destellos del faldón visto de canto.
      const depth = y(v) > -0.4 ? drop : 0;
      positions.set([positions[v * 3], y(v) - depth, positions[v * 3 + 2]], s * 3);
      normals.set(normals.subarray(v * 3, v * 3 + 3), s * 3);
      uvs.set(uvs.subarray(v * 2, v * 2 + 2), s * 2);
      if (k < side) {
        if (outward) quad(s, s + 1, edge(k), edge(k + 1), false);
        else quad(edge(k), edge(k + 1), s, s + 1, false);
      }
    }
  });
  return { positions, normals, uvs, indices };
}
