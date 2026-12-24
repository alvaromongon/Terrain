import { createRng, hash2, unitVector, type Noise2, type Rng } from './random';

/** Posiciones y tamaños en fracción del lado del mapa. */
export interface Volcano {
  x: number;
  y: number;
  /** Radio de toda la montaña. */
  radius: number;
  /** Radio del borde del cráter. */
  crater: number;
  /** Solo puede estarlo el más joven: cono entero. Los demás son calderas gastadas y abiertas. */
  active: boolean;
  /** Hacia dónde se abre la caldera (vector unitario). */
  breach: [number, number];
  flows: LavaFlow[];
}

/** Lengua de lava que baja por la ladera desde el cráter. */
export interface LavaFlow {
  /** Hacia dónde baja (vector unitario). */
  heading: [number, number];
  length: number;
  width: number;
  /** Cuánto se curva, con signo. */
  bend: number;
  /** La reciente es roca estéril; la antigua, con los siglos, es suelo muy rico. */
  recent: boolean;
}

export type Volcanism = 'active' | 'dormant' | 'none';
const ACTIVE_SHARE = 0.35;
const DORMANT_SHARE = 0.4;

/** Qué clase de isla toca. Sale de la semilla, así que no hay nada que guardar. */
export function volcanismOf(seed: number): Volcanism {
  const roll = hash2(seed, 71);
  return roll < ACTIVE_SHARE ? 'active' : roll < ACTIVE_SHARE + DORMANT_SHARE ? 'dormant' : 'none';
}

/** Elige de uno a tres volcanes tierra adentro, o ninguno. `shapes` es > 0 en tierra y crece hacia el interior. */
export function placeVolcanoes(seed: number, shapes: Float32Array, n: number): Volcano[] {
  const kind = volcanismOf(seed);
  if (kind === 'none') return [];
  const rng = createRng(seed + 17);
  const wanted = 1 + Math.floor(rng() * 3);
  let deepest = 0;
  for (const s of shapes) if (s > deepest) deepest = s;

  const volcanoes: Volcano[] = [];
  // Si la isla es pequeña quizá no quepan todos; el primero siempre encuentra sitio.
  for (let k = 0; k < 4000 && volcanoes.length < wanted; k++) {
    const x = rng();
    const y = rng();
    const inland = shapes[Math.floor(y * n) * n + Math.floor(x * n)];
    const need = volcanoes.length === 0 ? 0.7 - k * 0.0002 : 0.45;
    if (inland < deepest * need) continue;
    const main = volcanoes.length === 0;
    const active = main && kind === 'active';
    const radius = main ? 0.2 + 0.05 * rng() : 0.13 + 0.05 * rng();
    if (volcanoes.some((v) => Math.sqrt((v.x - x) * (v.x - x) + (v.y - y) * (v.y - y)) < (v.radius + radius) * 0.75)) continue;
    const [bx, by] = [rng() - 0.5, rng() - 0.5];
    const l = Math.sqrt(bx * bx + by * by) || 1;
    volcanoes.push({ x, y, radius, crater: active ? 0.013 + 0.005 * rng() : 0.022 + 0.012 * rng(), active, breach: [bx / l, by / l], flows: [] });
  }
  volcanoes.forEach((v, k) => (v.flows = pourFlows(v, createRng(seed + 171 + k))));
  return volcanoes;
}

function pourFlows(v: Volcano, rng: Rng): LavaFlow[] {
  const count = 4 + Math.floor(rng() * 3);
  const flows: LavaFlow[] = [];
  for (let k = 0; k < count; k++) {
    // La primera de un volcán activo es siempre reciente, y sale por la brecha.
    const recent = v.active && (k === 0 || rng() < 0.2);
    flows.push({
      heading: recent && k === 0 ? v.breach : unitVector(rng),
      length: v.radius * (recent ? 0.45 + 0.25 * rng() : 0.6 + 0.45 * rng()),
      width: v.radius * (recent ? 0.05 + 0.03 * rng() : 0.09 + 0.07 * rng()),
      bend: rng() - 0.5,
      recent,
    });
  }
  return flows;
}

const away = (v: Volcano, x: number, y: number) => Math.sqrt((x - v.x) * (x - v.x) + (y - v.y) * (y - v.y));

/** Levantamiento que aporta cada volcán: un escudo ancho que la erosión surca de barrancos. */
export function shieldUplift(volcanoes: Volcano[], x: number, y: number): number {
  let sum = 0;
  for (const v of volcanoes) {
    const t = Math.max(0, 1 - away(v, x, y) / v.radius);
    sum += (v.active ? 0.9 : 0.6) * t * t * (3 - 2 * t);
  }
  return sum;
}

/** Cono joven, de 0 a algo más de 1: ladera cóncava, suave abajo y empinada cerca de la cima. */
export function coneHeight(v: Volcano, x: number, y: number): number {
  const t = Math.max(0, 1 - away(v, x, y) / v.radius);
  return 1.15 * t * (0.3 + 0.7 * t);
}

/**
 * Excava el cráter, siempre con una brecha por la que desagua: un hoyo cerrado lo rellenaría
 * el cálculo de ríos. En los volcanes viejos es una caldera ancha y muy abierta.
 */
export function carveCrater(v: Volcano, height: Float32Array, n: number, noise: Noise2): void {
  const [cx, cy, r] = [v.x * n, v.y * n, v.crater * n];
  const gully = v.active ? 3.4 : 2.2;
  const reach = Math.ceil(r * (gully + 0.3));
  const at = (x: number, y: number) => Math.round(y) * n + Math.round(x);
  // Altura media del borde: el fondo se mide desde ahí, no desde la cima.
  let rim = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) rim += height[at(cx + dx * r, cy + dy * r)] / 4;
  if (rim <= 0) return;
  const floor = rim * (v.active ? 0.72 : 0.5);
  for (let y = Math.floor(cy) - reach; y <= cy + reach; y++) {
    for (let x = Math.floor(cx) - reach; x <= cx + reach; x++) {
      if (x < 1 || y < 1 || x >= n - 1 || y >= n - 1) continue;
      const [dx, dy] = [x - cx, y - cy];
      const d = Math.sqrt(dx * dx + dy * dy) / r + 0.25 * noise((x / n) * 60, (y / n) * 60);
      const clamp = (t: number) => Math.min(1, Math.max(0, t));
      let bowl = clamp((1.05 - d) / 0.5);
      // Barranco que sale del cráter: a lo largo de la brecha y estrecho de través.
      const along = (dx * v.breach[0] + dy * v.breach[1]) / r;
      const across = Math.abs(dx * v.breach[1] - dy * v.breach[0]) / r;
      if (along > 0) {
        const width = v.active ? 0.3 : 0.6;
        bowl = Math.max(bowl, clamp((width + 0.35 - across) / 0.35) * clamp((gully - along) / 0.8));
      }
      const i = y * n + x;
      const s = bowl * bowl * (3 - 2 * bowl);
      const bottom = floor * (1 - 0.06 * Math.max(0, along));
      if (height[i] > bottom) height[i] += (bottom - height[i]) * s;
    }
  }
}

/** Cuánta lava reciente hay en un punto: 1 en el cráter activo y en las coladas nuevas, 0 lejos. */
export function ashAt([v]: Volcano[], x: number, y: number): number {
  if (!v?.active) return 0;
  const [dx, dy] = [x - v.x, y - v.y];
  // Una colada baja más por un lado que por los demás.
  const along = dx * v.breach[0] + dy * v.breach[1];
  const stretched = Math.sqrt(dx * dx + dy * dy - 0.7 * Math.max(0, along) * Math.max(0, along));
  let ash = Math.max(0, 1 - stretched / (v.crater * 5));
  for (const flow of v.flows) if (flow.recent) ash = Math.max(ash, flowCover(v, flow, x, y));
  return ash;
}

/** Cuánto cubre una colada un punto: 1 en su eje, 0.5 en el borde, 0 fuera. */
function flowCover(v: Volcano, { heading: [hx, hy], length, width, bend }: LavaFlow, x: number, y: number): number {
  const [dx, dy] = [x - v.x, y - v.y];
  const t = (dx * hx + dy * hy) / length;
  if (t <= 0 || t >= 1) return 0;
  // Baja en curva, se ensancha hacia el pie y acaba en un frente redondeado.
  const across = dx * hy - dy * hx - bend * length * t * (1 - t);
  const half = width * (0.55 + 0.9 * t) * Math.sqrt(Math.min(1, (1 - t) * 7));
  return Math.max(0, 1 - (0.5 * Math.abs(across)) / half);
}

/** Lava antigua ya convertida en suelo, de 0 a 1. */
export function oldLavaAt(volcanoes: Volcano[], x: number, y: number): number {
  let best = 0;
  for (const v of volcanoes) {
    for (const flow of v.flows) if (!flow.recent) best = Math.max(best, Math.min(1, 2 * flowCover(v, flow, x, y)));
  }
  return best;
}

/** Ceniza fina caída durante siglos, de 0 a 1. El alisio la lleva hacia el este. */
export function fineAshAt(volcanoes: Volcano[], x: number, y: number): number {
  let best = 0;
  for (const v of volcanoes) {
    const dx = x - v.x;
    const d = Math.sqrt((dx > 0 ? 0.4 : 1.6) * dx * dx + (y - v.y) * (y - v.y));
    best = Math.max(best, Math.max(0, 1 - d / (v.radius * 1.2)) * (v.active ? 1 : 0.7));
  }
  return best;
}
