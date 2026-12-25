import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { LifeState } from '../gen/ecosystem';

/** Segundos que tarda en verse un cambio. */
const FADE = 0.5;

/**
 * Lo que ha cambiado el ecosistema desde el año 0, para pintarlo: R bosque que queda, G cubierta
 * vegetal que queda, B suelo que queda (1 = como al principio) y A quemado reciente.
 */
export class LifeMap {
  readonly texture: RawTexture;
  private before: LifeState | null = null;
  private readonly shown: Float32Array;
  private readonly goal: Float32Array;
  private readonly data: Uint8Array;
  private left = 0;

  constructor(size: number, scene: Scene) {
    this.data = new Uint8Array(size * size * 4);
    for (let i = 0; i < this.data.length; i++) this.data[i] = i % 4 === 3 ? 0 : 255;
    this.shown = Float32Array.from(this.data);
    this.goal = this.shown.slice();
    this.texture = RawTexture.CreateRGBATexture(this.data, size, size, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
    this.texture.wrapU = this.texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  }

  /** El primer estado que llega es la referencia. */
  set(now: LifeState): void {
    this.before ??= now;
    const { before, goal } = this;
    // El margen evita que un matorral ralo parpadee por cambios mínimos.
    const left = (a: number, b: number, slack: number) => 255 * Math.min(1, (b + slack) / (a + slack));
    for (let i = 0; i < now.soil.length; i++) {
      const cover = (s: LifeState) => Math.min(1, s.forest[i] + s.grass[i]);
      goal[i * 4] = left(before.forest[i], now.forest[i], 0.06);
      goal[i * 4 + 1] = left(cover(before), cover(now), 0.12);
      goal[i * 4 + 2] = left(before.soil[i], now.soil[i], 0.05);
      goal[i * 4 + 3] = 255 * now.scorch[i];
    }
    this.left = FADE;
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    const step = Math.min(1, dt / this.left);
    this.left -= dt;
    const { shown, goal, data } = this;
    for (let i = 0; i < data.length; i++) data[i] = shown[i] += (goal[i] - shown[i]) * step;
    this.texture.update(data);
  }
}
