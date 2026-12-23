import { createRng, type Noise2 } from './random';

/** Posiciones y tamaños en fracción del lado del mapa. */
export interface Volcano {
  x: number;
  y: number;
  /** Radio de toda la montaña. */
  radius: number;
  /** Radio del borde del cráter. */
  crater: number;
  /** El más joven aún está activo: cono entero. Los demás son calderas gastadas y abiertas. */
  active: boolean;
  /** Hacia dónde se abre la caldera (vector unitario). */
  breach: [number, number];
}

/** Elige de uno a tres volcanes tierra adentro. `shapes` es > 0 en tierra y crece hacia el interior. */
export function placeVolcanoes(seed: number, shapes: Float32Array, n: number): Volcano[] {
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
    const active = volcanoes.length === 0;
    const radius = active ? 0.2 + 0.05 * rng() : 0.13 + 0.05 * rng();
    if (volcanoes.some((v) => Math.sqrt((v.x - x) * (v.x - x) + (v.y - y) * (v.y - y)) < (v.radius + radius) * 0.75)) continue;
    const [bx, by] = [rng() - 0.5, rng() - 0.5];
    const l = Math.sqrt(bx * bx + by * by) || 1;
    volcanoes.push({ x, y, radius, crater: active ? 0.013 + 0.005 * rng() : 0.022 + 0.012 * rng(), active, breach: [bx / l, by / l] });
  }
  return volcanoes;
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

/** Cuánta lava y ceniza reciente hay en un punto: 1 en el cráter activo, 0 lejos. */
export function ashAt([v]: Volcano[], x: number, y: number): number {
  const [dx, dy] = [x - v.x, y - v.y];
  // Una colada baja más por un lado que por los demás.
  const along = dx * v.breach[0] + dy * v.breach[1];
  const stretched = Math.sqrt(dx * dx + dy * dy - 0.7 * Math.max(0, along) * Math.max(0, along));
  return Math.max(0, 1 - stretched / (v.crater * 5));
}
