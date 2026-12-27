import type { River } from './hydrology';
import type { Island } from './island';
import { createNoise, fbm, type Noise2 } from './random';

/** Cuánto baja el mar entre pleamar y bajamar. La altura 0 de la malla es la pleamar. */
export const TIDE_RANGE = 0.008;
/** Agua que necesita una canoa para no tocar fondo. */
export const DRAFT = 0.005;
/** Desde esta profundidad se considera mar abierto. */
const OPEN_SEA = 0.06;
const MAX_PASSES = 6;

export const enum Landing {
  None,
  /** Se puede llegar, pero el oleaje rompe directamente en la costa. */
  Rough,
  HighTide,
  Always,
}

export interface SeaFloor {
  /** Coral, 0..1 por celda. */
  reef: Float32Array;
  /** Oleaje, 0 en laguna tranquila y 1 en mar abierto. */
  swell: Float32Array;
}

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Distancia en celdas a la tierra más cercana (aproximación de dos pasadas). */
function coastDistance(height: Float32Array, n: number): Float32Array {
  const d = Float32Array.from(height, (h) => (h > 0 ? 0 : 1e6));
  const diagonal = Math.sqrt(2);
  const relax = (i: number, j: number, cost: number) => {
    if (d[j] + cost < d[i]) d[i] = d[j] + cost;
  };
  for (let y = 1; y < n; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      relax(i, i - 1, 1);
      relax(i, i - n, 1);
      relax(i, i - n - 1, diagonal);
      relax(i, i - n + 1, diagonal);
    }
  }
  for (let y = n - 2; y >= 0; y--) {
    for (let x = n - 2; x > 0; x--) {
      const i = y * n + x;
      relax(i, i + 1, 1);
      relax(i, i + n, 1);
      relax(i, i + n + 1, diagonal);
      relax(i, i + n - 1, diagonal);
    }
  }
  return d;
}

/** Recorre el mar desde el borde del mapa. Devuelve de qué celda se llega a cada una, o -1. */
function flood(n: number, starts: Iterable<number>, allowed: (i: number) => boolean): Int32Array {
  const from = new Int32Array(n * n).fill(-1);
  const queue = new Int32Array(n * n);
  let tail = 0;
  for (const i of starts) {
    if (from[i] >= 0 || !allowed(i)) continue;
    from[i] = i;
    queue[tail++] = i;
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    const x = i % n;
    const y = (i / n) | 0;
    // Primero los lados y luego las diagonales: rutas rectas a igual número de pasos.
    for (const [dx, dy] of NEIGHBOURS) {
      if (x + dx < 0 || x + dx >= n || y + dy < 0 || y + dy >= n) continue;
      const j = i + dy * n + dx;
      if (from[j] >= 0 || !allowed(j)) continue;
      from[j] = i;
      queue[tail++] = j;
    }
  }
  return from;
}
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;

function* border(n: number): Iterable<number> {
  for (let k = 0; k < n; k++) yield* [k, (n - 1) * n + k, k * n, k * n + n - 1];
}

/**
 * Modela el fondo marino sobre `height` sin tocar la tierra: playa sumergida, laguna, barrera de
 * coral a cierta distancia de la costa y caída a mar abierto. El agua dulce mata el coral, así que
 * frente a los ríos grandes queda un paso por el que se entra a la laguna.
 */
export function buildSeaFloor(
  seed: number,
  height: Float32Array,
  flow: Float32Array,
  rivers: River[],
  n: number,
): SeaFloor {
  const scale = n / 512;
  const shape = createNoise(seed + 61);
  const patches = createNoise(seed + 67);
  const coast = coastDistance(height, n);
  const reef = new Float32Array(n * n);
  const swell = new Float32Array(n * n).fill(1);
  const floor = height.slice();

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      if (height[i] > 0) continue;
      const u = x / n;
      const v = y / n;
      const d = coast[i] / scale;
      const beach = 3 + 7 * smoothstep(-0.4, 0.5, shape(u * 14 + 3, v * 14));
      const line = 17 + 9 * fbm(shape, u * 7, v * 7 + 9, 2);
      // Hacia el borde del mapa no hay plataforma: todo es mar profundo.
      const rim = Math.sqrt((u - 0.5) * (u - 0.5) + (v - 0.5) * (v - 0.5));
      const alive = smoothstep(-0.3, -0.1, shape(u * 5 + 40, v * 5)) * (1 - smoothstep(0.42, 0.46, rim));

      const open = Math.min(0.16, 0.003 + 0.0065 * d);
      const lagoon = (0.021 + 0.018 * shape(u * 10, v * 10 + 70)) * smoothstep(0, beach, d) + 0.001;
      const crest = 0.0055 + 0.005 * shape(u * 26, v * 26 + 20);
      const outside = crest + 0.011 * Math.max(0, d - line);
      const inside = mix(lagoon, crest, smoothstep(line - 4, line - 0.5, d));
      const depth = mix(open, d > line ? outside : inside, alive);
      floor[i] = -Math.max(depth, smoothstep(0.42, 0.48, rim) * 0.16);

      const heads = smoothstep(0.35, 0.6, patches(u * 90, v * 90)) * smoothstep(5, 8, d);
      const ring = smoothstep(line - 5, line - 2, d) * (1 - smoothstep(line + 2, line + 6, d));
      reef[i] = alive * Math.max(ring, d < line ? heads * 0.8 : 0);
      swell[i] = 1 - alive * (1 - smoothstep(line - 2.5, line + 0.5, d));
    }
  }

  for (const i of border(n)) height[i] = floor[i];
  // Suaviza los escalones de la distancia entre celdas.
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      if (height[i] > 0) continue;
      let sum = 0;
      for (let dy = -n; dy <= n; dy += n) for (let dx = -1; dx <= 1; dx++) sum += Math.min(0, floor[i + dy + dx]);
      height[i] = Math.min(-0.0005, sum / 9);
    }
  }
  carvePasses(height, flow, rivers, reef, coast, shape, n);
  return { reef, swell };
}

function carvePasses(height: Float32Array, flow: Float32Array, rivers: River[], reef: Float32Array, coast: Float32Array, bend: Noise2, n: number): void {
  const scale = n / 512;
  const open = flood(n, border(n), (i) => height[i] < -OPEN_SEA);
  const starts: number[] = [];
  open.forEach((from, i) => from >= 0 && starts.push(i));
  const route = flood(n, starts, (i) => height[i] <= 0);

  const mouths = rivers
    .map(({ cells }) => ({ cell: cells[cells.length - 1], flow: flow[cells[cells.length - 2]] }))
    .filter(({ cell }) => height[cell] <= 0 && route[cell] >= 0)
    .sort((a, b) => b.flow - a.flow);
  const chosen: number[] = [];
  for (const { cell } of mouths) {
    if (chosen.length === MAX_PASSES) break;
    const apart = chosen.every((c) => {
      const dx = (c % n) - (cell % n);
      const dy = ((c / n) | 0) - ((cell / n) | 0);
      return dx * dx + dy * dy > 45 * scale * (45 * scale);
    });
    if (apart) chosen.push(cell);
  }

  const dig = (x: number, y: number, width: number, depth: number) => {
    const reach = Math.ceil(width * scale);
    for (let py = Math.max(0, y - reach); py <= Math.min(n - 1, y + reach); py++) {
      for (let px = Math.max(0, x - reach); px <= Math.min(n - 1, x + reach); px++) {
        const j = py * n + px;
        if (height[j] > 0) continue;
        const clear = 1 - smoothstep(width * 0.4, width, Math.sqrt((px - x) * (px - x) + (py - y) * (py - y)) / scale);
        // El fondo baja poco a poco desde la orilla: un río deja su arena en la boca, no un foso.
        height[j] = Math.min(height[j], -Math.min(depth * clear, 0.0015 + 0.0045 * Math.max(0, coast[j] / scale - 0.5)));
        reef[j] = Math.min(reef[j], 1 - clear);
      }
    }
  };
  for (const mouth of chosen) {
    let steps = 0;
    for (let i = mouth; ; i = route[i], steps++) {
      const x = i % n;
      const y = (i / n) | 0;
      // La ruta más corta es una recta: lo justo para pasar, y el canal ancho serpentea alrededor.
      dig(x, y, 3, 0.018);
      const sway = 9 * scale * Math.min(1, steps / (10 * scale));
      const [u, v] = [(x / n) * 11, (y / n) * 11];
      dig(Math.round(x + sway * bend(u + 80, v)), Math.round(y + sway * bend(u, v + 80)), 4.5, 0.032);
      if (route[i] === i) break;
    }
  }
}

const draughtOk = (height: number, low: boolean) => -height - (low ? TIDE_RANGE : 0) >= DRAFT;

/** Celdas de mar a las que llega una canoa desde mar abierto. */
export function navigable({ height, size: n }: Pick<Island, 'height' | 'size'>, low: boolean): Uint8Array {
  return Uint8Array.from(flood(n, border(n), (i) => draughtOk(height[i], low)), (from) => (from >= 0 ? 1 : 0));
}

// Dieciséis rumbos sin trigonometría, para que el resultado sea idéntico en cualquier navegador.
const BEARINGS = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1]].flatMap(([x, y]) => {
  const l = Math.sqrt(x * x + y * y);
  return [[x / l, y / l], [-x / l, -y / l]];
});
/** Rumbos abiertos al oleaje a partir de los cuales no se desembarca con calma. */
const EXPOSED = 4;
const CLIFF = 0.045;

/** Dónde puede desembarcar una canoa: franja de costa de dos celdas a cada lado de la orilla. */
export function findLandings(island: Pick<Island, 'height' | 'size'>): Uint8Array {
  const { height, size: n } = island;
  const low = navigable(island, true);
  const high = navigable(island, false);
  const result = new Uint8Array(n * n);
  const nearest = new Uint8Array(n * n).fill(255);
  const scale = n / 512;

  const near = (map: Uint8Array, x: number, y: number, radius: number) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) if (map[(y + dy) * n + x + dx]) return true;
    }
    return false;
  };
  const openBearings = (x: number, y: number) => {
    let open = 0;
    for (const [dx, dy] of BEARINGS) {
      let blocked = false;
      for (let r = 2; r <= 45 * scale && !blocked; r++) {
        const px = Math.round(x + dx * r);
        const py = Math.round(y + dy * r);
        if (px < 0 || py < 0 || px >= n || py >= n) break;
        // El coral, aunque quede cubierto, rompe la ola; la propia playa sumergida, no.
        blocked = height[py * n + px] > (r < 6 * scale ? 0 : -0.012);
      }
      if (!blocked) open++;
    }
    return open;
  };

  for (let y = 3; y < n - 3; y++) {
    for (let x = 3; x < n - 3; x++) {
      const i = y * n + x;
      if (height[i] <= 0) continue;
      if (height[i - 1] > 0 && height[i + 1] > 0 && height[i - n] > 0 && height[i + n] > 0) continue;
      let top = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) top = Math.max(top, height[i + dy * n + dx]);
      let landing = Landing.None;
      if (top < CLIFF && near(high, x, y, 2)) {
        if (openBearings(x, y) >= EXPOSED) landing = Landing.Rough;
        else landing = near(low, x, y, 3) ? Landing.Always : Landing.HighTide;
      }
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const j = i + dy * n + dx;
          const d = dx * dx + dy * dy;
          if (d > nearest[j] || (d === nearest[j] && landing <= result[j])) continue;
          nearest[j] = d;
          result[j] = landing;
        }
      }
    }
  }
  return result;
}

/** ¿Está la celda en la franja de costa de `findLandings`? */
export function isCoast({ height, size: n }: Pick<Island, 'height' | 'size'>, cell: number): boolean {
  const x = cell % n;
  const y = (cell / n) | 0;
  let land = false;
  let sea = false;
  for (let py = Math.max(0, y - 3); py <= Math.min(n - 1, y + 3); py++) {
    for (let px = Math.max(0, x - 3); px <= Math.min(n - 1, x + 3); px++) {
      if (height[py * n + px] <= 0) sea = true;
      else if (Math.max(Math.abs(px - x), Math.abs(py - y)) <= 2) land = true;
    }
  }
  return land && sea;
}

export type SeaZone = 'open' | 'reef' | 'lagoon' | 'flat' | 'shelf';

export function seaZone({ height, reef, swell }: Pick<Island, 'height' | 'reef' | 'swell'>, cell: number): SeaZone {
  if (reef[cell] > 0.5) return 'reef';
  if (height[cell] > -TIDE_RANGE) return 'flat';
  if (swell[cell] < 0.5) return 'lagoon';
  return height[cell] > -OPEN_SEA ? 'shelf' : 'open';
}
