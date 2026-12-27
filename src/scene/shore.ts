import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { RIVER_FIELD_REACH, RIVER_FIELD_SCALE } from '../gen/hydrology';
import type { Island } from '../gen/island';
import { createRng } from '../gen/random';
import { TIDE_RANGE } from '../gen/sea';
import { WORLD } from './space';

/** Hasta dónde se conoce la distancia a la orilla, en celdas. */
export const SHORE_REACH = 10;

/** Distancia con signo a la línea donde el terreno corta `level`, en celdas: positiva en el mar. */
export function shoreDistance(height: Float32Array, n: number, level: number): Float32Array {
  const d = new Float32Array(n * n).fill(SHORE_REACH);
  // Junto a la línea, el corte exacto entre las dos celdas: sin él, la orilla haría escalones.
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const a = height[i] - level;
      for (const j of [x + 1 < n ? i + 1 : i, y + 1 < n ? i + n : i]) {
        const b = height[j] - level;
        if (a > 0 === b > 0) continue;
        const cut = Math.abs(a) / (Math.abs(a) + Math.abs(b));
        d[i] = Math.min(d[i], cut);
        d[j] = Math.min(d[j], 1 - cut);
      }
    }
  }
  spread(d, n);
  return d.map((v, i) => (height[i] > level ? -v : v));
}

/** Propaga distancias en dos pasadas, con vecinos rectos y diagonales. */
function spread(d: Float32Array, n: number): void {
  const relax = (x: number, y: number, side: number) => {
    const i = y * n + x;
    const row = y + side;
    if (x + side >= 0 && x + side < n) d[i] = Math.min(d[i], d[i + side] + 1);
    if (row < 0 || row >= n) return;
    for (let dx = -1; dx <= 1; dx++) {
      if (x + dx >= 0 && x + dx < n) d[i] = Math.min(d[i], d[row * n + x + dx] + (dx === 0 ? 1 : Math.SQRT2));
    }
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) relax(x, y, -1);
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) relax(x, y, 1);
}

/** R y G: distancia a la orilla en pleamar y en bajamar. B: distancia al borde del arrecife. A: oleaje. */
function shoreTexture({ height, reef, swell, size: n }: Island, scene: Scene): RawTexture {
  const high = shoreDistance(height, n, 0);
  const low = shoreDistance(height, n, -TIDE_RANGE);
  // Solo el arrecife que mira al mar: en los pasos y dentro de la laguna no rompe.
  const crest = Float32Array.from(reef, (r, i) => (r > 0.5 && swell[i] > 0.35 && height[i] > -0.02 ? 0 : SHORE_REACH));
  spread(crest, n);
  const data = new Uint8Array(n * n * 4);
  const pack = (d: number) => 128 + 127 * Math.min(1, Math.max(-1, d / SHORE_REACH));
  for (let i = 0, o = 0; i < n * n; i++) {
    data[o++] = pack(high[i]);
    data[o++] = pack(low[i]);
    data[o++] = pack(crest[i]);
    data[o++] = swell[i] * 255;
  }
  const texture = RawTexture.CreateRGBATexture(data, n, n, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}

function riverTexture({ riverField, size: n }: Island, scene: Scene): RawTexture {
  const side = n * RIVER_FIELD_SCALE;
  const texture = new RawTexture(
    riverField, side, side, Constants.TEXTUREFORMAT_R, scene, false, false,
    Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}

const FOAM_SIZE = 256;
/** No depende de la isla: se dibuja una sola vez. */
let foamPixels: Uint8Array | null = null;

/** Encaje de espuma que se repite sin costuras: los bordes entre burbujas de varios tamaños. */
function drawFoam(): Uint8Array {
  const n = FOAM_SIZE;
  const rng = createRng(11);
  const value = new Float32Array(n * n);
  for (const [cells, weight] of [[9, 0.65], [22, 0.35]]) {
    const seeds = Array.from({ length: cells * cells }, () => [rng(), rng()]);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const u = (x * cells) / n;
        const v = (y * cells) / n;
        let first = 9;
        let second = 9;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const cx = Math.floor(u) + i;
            const cy = Math.floor(v) + j;
            const seed = seeds[((cy + cells) % cells) * cells + ((cx + cells) % cells)];
            const dx = cx + seed[0] - u;
            const dy = cy + seed[1] - v;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d < first) {
              second = first;
              first = d;
            } else if (d < second) second = d;
          }
        }
        value[y * n + x] += weight * (1 - Math.min(1, (second - first) * 2.2));
      }
    }
  }
  const data = new Uint8Array(n * n * 4);
  value.forEach((v, i) => data.fill(v * 255, i * 4, i * 4 + 4));
  return data;
}

function foamTexture(scene: Scene): RawTexture {
  foamPixels ??= drawFoam();
  const texture = RawTexture.CreateRGBATexture(foamPixels, FOAM_SIZE, FOAM_SIZE, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

/** Lo que comparten el agua y la arena de una isla. */
export interface ShoreMaps {
  shoreMap: RawTexture;
  foamMap: RawTexture;
  /** Distancia al río más cercano: el mar también la necesita, en las desembocaduras. */
  riverField: RawTexture;
}
export const createShoreMaps = (island: Island, scene: Scene): ShoreMaps => ({
  shoreMap: shoreTexture(island, scene),
  foamMap: foamTexture(scene),
  riverField: riverTexture(island, scene),
});

/** Segundos entre dos olas. El agua y la arena la comparten para ir acompasadas. */
const PERIOD = 5;

/**
 * GLSL común al agua y a la arena. `shoreAt` da distancias en unidades de escena:
 * x a la orilla (positiva en el mar), y al arrecife, z el oleaje.
 */
export const shoreGlsl = (n: number) => `
vec3 shoreAt(vec4 s, float ebbed) {
  vec3 d = (s.rgb * 255.0 - 128.0) / 127.0 * ${(SHORE_REACH * WORLD / n).toFixed(4)};
  return vec3(mix(d.x, d.y, ebbed), d.z, s.a);
}
vec2 shoreUv(vec2 p) {
  return (vec2(p.x / ${WORLD.toFixed(1)} + 0.5, 0.5 - p.y / ${WORLD.toFixed(1)}) * ${(n - 1).toFixed(1)} + 0.5) / ${n.toFixed(1)};
}
// Distancia a la orilla de un río, en celdas: negativa dentro del cauce.
vec2 riverUv(vec2 cell) {
  return (cell * ${RIVER_FIELD_SCALE.toFixed(1)} + 0.5) / ${(n * RIVER_FIELD_SCALE).toFixed(1)};
}
float riverBank(float packed) {
  return (packed * 255.0 - 128.0) / 127.0 * ${RIVER_FIELD_REACH.toFixed(1)};
}
// Fase de la ola que llega a un punto de la orilla: ondula para que no lleguen todas a la vez.
float surfPhase(vec2 p, float t) {
  return t / ${PERIOD.toFixed(1)} + 0.55 * sin(p.x * 0.31 + 1.7 * sin(p.y * 0.17)) + 0.4 * sin(p.y * 0.43 + p.x * 0.11);
}`;

/** Se reinicia tras un número entero de olas, para que no salten. */
export const surfTime = () => (performance.now() / 1000) % (PERIOD * 720);
