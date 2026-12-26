import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { ECO_SCALE, type LifeState } from '../gen/ecosystem';
import { muddiness, murkiness, streamLeft } from '../gen/explain';
import type { Island } from '../gen/island';

/** Segundos que tarda en verse un cambio. */
const FADE = 0.5;
/** Celdas a cada lado de un río que reciben sus valores: el cauce dibujado es más ancho que la línea. */
const SPREAD = 4;

/** Textura cuyos valores cambian poco a poco. */
class Fading {
  readonly texture: RawTexture;
  readonly goal: Float32Array;
  private readonly shown: Float32Array;
  private readonly data: Uint8Array;

  constructor(size: number, start: readonly number[], scene: Scene) {
    this.data = Uint8Array.from({ length: size * size * 4 }, (_, i) => start[i % 4]);
    this.shown = Float32Array.from(this.data);
    this.goal = this.shown.slice();
    this.texture = RawTexture.CreateRGBATexture(this.data, size, size, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
    this.texture.wrapU = this.texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  }

  approach(step: number): void {
    const { shown, goal, data } = this;
    for (let i = 0; i < data.length; i++) data[i] = shown[i] += (goal[i] - shown[i]) * step;
    this.texture.update(data);
  }
}

/** Lo que ha cambiado el ecosistema desde el año 0, para pintarlo. */
export class LifeMap {
  /** R bosque que queda, G cubierta vegetal que queda, B suelo que queda (1 = como al principio) y A quemado reciente. */
  readonly land: RawTexture;
  /** R agua que queda en la seca, G barro en el río o en el mar y B coral muerto. */
  readonly water: RawTexture;
  private readonly fades: { land: Fading; water: Fading };
  private before: LifeState | null = null;
  /** De dónde toma cada celda sus valores de agua: una de río de la malla base, o `-1 - celda` de mar; 0 si no hay. */
  private readonly source: Int32Array;
  /** Dónde se ve coral. */
  private readonly reef: Float32Array;
  private left = 0;

  constructor(island: Island, scene: Scene) {
    const size = island.size / ECO_SCALE;
    this.fades = { land: new Fading(size, [255, 255, 255, 0], scene), water: new Fading(size, [255, 0, 0, 255], scene) };
    this.land = this.fades.land.texture;
    this.water = this.fades.water.texture;
    this.source = waterSources(island, size);
    this.reef = Float32Array.from({ length: size * size }, (_, i) =>
      island.reef[((i / size) | 0) * ECO_SCALE * island.size + (i % size) * ECO_SCALE]);
  }

  /** El primer estado que llega es la referencia, y es lo que devuelve. */
  set(now: LifeState): LifeState {
    this.before ??= now;
    const { before, source, reef } = this;
    const [land, water] = [this.fades.land.goal, this.fades.water.goal];
    // El margen evita que un matorral ralo parpadee por cambios mínimos.
    const left = (a: number, b: number, slack: number) => 255 * Math.min(1, (b + slack) / (a + slack));
    for (let i = 0; i < now.soil.length; i++) {
      const cover = (s: LifeState) => Math.min(1, s.forest[i] + s.grass[i]);
      land[i * 4] = left(before.forest[i], now.forest[i], 0.06);
      land[i * 4 + 1] = left(cover(before), cover(now), 0.12);
      land[i * 4 + 2] = left(before.soil[i], now.soil[i], 0.05);
      land[i * 4 + 3] = 255 * now.scorch[i];
      const from = source[i];
      if (from > 0) water[i * 4] = 255 * Math.min(1, streamLeft(before, now, from));
      if (from !== 0) water[i * 4 + 1] = 255 * (from > 0 ? muddiness(before, now, from) : murkiness(before, now, -1 - from));
      water[i * 4 + 2] = 255 * reef[i] * (1 - now.coral[i]);
    }
    this.left = FADE;
    return before;
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    const step = Math.min(1, dt / this.left);
    this.left -= dt;
    this.fades.land.approach(step);
    this.fades.water.approach(step);
  }
}

function waterSources({ rivers, height, size: n }: Island, m: number): Int32Array {
  const source = new Int32Array(m * m);
  let ring: number[] = [];
  const take = (at: number, from: number) => {
    if (source[at] !== 0) return;
    source[at] = from;
    ring.push(at);
  };
  for (let at = 0; at < m * m; at++) {
    if (height[((at / m) | 0) * ECO_SCALE * n + (at % m) * ECO_SCALE] <= 0) take(at, -1 - at);
  }
  // Donde se juntan dos ríos manda el más largo.
  for (const { cells } of [...rivers].sort((a, b) => b.cells.length - a.cells.length)) {
    for (const cell of cells) {
      if (height[cell] > 0) take((((cell / n) | 0) / ECO_SCALE | 0) * m + (((cell % n) / ECO_SCALE) | 0), cell);
    }
  }
  for (let step = 0; step < SPREAD; step++) {
    const last = ring;
    ring = [];
    for (const at of last) {
      for (const next of [at - 1, at + 1, at - m, at + m]) {
        if (next >= 0 && next < m * m && Math.abs((next % m) - (at % m)) < 2) take(next, source[at]);
      }
    }
  }
  return source;
}
