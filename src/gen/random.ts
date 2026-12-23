// Reproducibilidad: una semilla debe dar la misma isla en cualquier navegador.
// Math.sin/cos/pow/hypot pueden variar entre motores, y la erosión amplifica esas
// diferencias, así que en src/gen solo se usan + - * / y Math.sqrt (exactos en IEEE 754).

export type Rng = () => number;

/** mulberry32: PRNG de 32 bits, rápido y suficiente para generación procedural. */
export function createRng(seed: number): Rng {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Convierte cualquier texto en una semilla (FNV-1a). */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Hash de una celda en [0, 1), sin estado. */
export function hash2(i: number, salt: number): number {
  let h = Math.imul(i ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function unitVector(rng: Rng): [number, number] {
  for (;;) {
    const x = rng() * 2 - 1;
    const y = rng() * 2 - 1;
    const d = x * x + y * y;
    if (d > 0.01 && d <= 1) {
      const l = Math.sqrt(d);
      return [x / l, y / l];
    }
  }
}

export type Noise2 = (x: number, y: number) => number;

/** Ruido de gradiente 2D, aproximadamente en [-1, 1]. */
export function createNoise(seed: number): Noise2 {
  const rng = createRng(seed);
  const perm = new Uint8Array(512);
  const gx = new Float64Array(256);
  const gy = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    perm[i] = i;
    [gx[i], gy[i]] = unitVector(rng);
  }
  for (let i = 255; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const t = perm[i];
    perm[i] = perm[j];
    perm[j] = t;
  }
  perm.copyWithin(256, 0, 256);

  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = x - xi;
    const v = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const a = perm[X] + Y;
    const b = perm[(X + 1) & 255] + Y;
    const g00 = perm[a & 511];
    const g10 = perm[b & 511];
    const g01 = perm[(a + 1) & 511];
    const g11 = perm[(b + 1) & 511];
    const n00 = gx[g00] * u + gy[g00] * v;
    const n10 = gx[g10] * (u - 1) + gy[g10] * v;
    const n01 = gx[g01] * u + gy[g01] * (v - 1);
    const n11 = gx[g11] * (u - 1) + gy[g11] * (v - 1);
    const s = fade(u);
    const top = n00 + (n10 - n00) * s;
    const bottom = n01 + (n11 - n01) * s;
    return 1.5 * (top + (bottom - top) * fade(v));
  };
}

export function fbm(noise: Noise2, x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x, y);
    x = x * 2.03 + 17;
    y = y * 2.03 + 9;
    amp *= 0.5;
  }
  return sum;
}
