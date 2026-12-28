import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { ECO_SCALE, fireSurvival, type LifeState } from '../gen/ecosystem';
import { hash2 } from '../gen/random';
import { groundLeft, muddiness, murkiness, streamLeft } from '../gen/explain';
import { TREE_STRIDE, type Island } from '../gen/island';
import type { LifeChange } from '../gen/worker';
import { Stands } from './stands';

/** Segundos que tarda en verse un cambio. */
const FADE = 0.5;
/** Bosque tan ralo que sus cambios no cuentan. */
const SPARSE = 0.06;
/** Celdas a cada lado de un río que reciben sus valores: el cauce dibujado es más ancho que la línea. */
const SPREAD = 4;

/** Textura cuyos valores cambian poco a poco. */
class Fading {
  readonly texture: RawTexture;
  readonly goal: Float32Array;
  private readonly shown: Float32Array;
  private readonly data: Uint8Array;

  /** Un valor inicial por canal: cuatro que se suavizan entre celdas, o menos, uno por celda. */
  constructor(size: number, start: readonly number[], scene: Scene) {
    const channels = start.length;
    this.data = Uint8Array.from({ length: size * size * channels }, (_, i) => start[i % channels]);
    this.shown = Float32Array.from(this.data);
    this.goal = this.shown.slice();
    const format = channels === 4 ? Constants.TEXTUREFORMAT_RGBA : channels === 2 ? Constants.TEXTUREFORMAT_RG : Constants.TEXTUREFORMAT_R;
    const sampling = channels === 4 ? Texture.BILINEAR_SAMPLINGMODE : Texture.NEAREST_SAMPLINGMODE;
    this.texture = new RawTexture(this.data, size, size, format, scene, false, false, sampling);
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
  /** R agua que queda en la seca, G barro en el río o en el mar, B coral muerto en el mar y limo reciente en tierra, y A ceniza en tierra y algas en el mar. */
  readonly water: RawTexture;
  /** R tamaño del árbol y G si es pionero, por celda de la malla base. */
  readonly trees: RawTexture;
  private readonly fades: { land: Fading; water: Fading; trees: Fading };
  /** Celdas con árboles; los que comparten celda viven y mueren juntos. */
  private readonly wooded: Int32Array;
  private readonly stands: Stands;
  private year = 0;
  private before: LifeState | null = null;
  private broken?: LifeState['broken'];
  /** De dónde toma cada celda sus valores de agua: una de río de la malla base, o `-1 - celda` de mar; 0 si no hay. */
  private readonly source: Int32Array;
  /** Dónde se ve coral. */
  private readonly reef: Float32Array;
  private left = 0;

  constructor(island: Island, scene: Scene) {
    const size = island.size / ECO_SCALE;
    this.fades = { land: new Fading(size, [255, 255, 255, 0], scene), water: new Fading(size, [255, 0, 0, 0], scene), trees: new Fading(island.size, [255, 0], scene) };
    this.trees = this.fades.trees.texture;
    const cells = new Set<number>();
    for (let t = 0; t < island.trees.length; t += TREE_STRIDE) {
      cells.add((island.trees[t + 1] | 0) * island.size + (island.trees[t] | 0));
    }
    this.wooded = Int32Array.from(cells);
    this.stands = new Stands(this.wooded.length);
    this.land = this.fades.land.texture;
    this.water = this.fades.water.texture;
    this.source = waterSources(island, size);
    this.reef = Float32Array.from({ length: size * size }, (_, i) =>
      island.reef[((i / size) | 0) * ECO_SCALE * island.size + (i % size) * ECO_SCALE]);
  }

  /** El primer estado que llega es la referencia, y es lo que devuelve. */
  set(now: LifeState, year: number, change: LifeChange): LifeState {
    this.before ??= now;
    this.broken ??= now.broken;
    const { before, source, reef } = this;
    const [land, water] = [this.fades.land.goal, this.fades.water.goal];
    // El margen evita que un matorral ralo parpadee por cambios mínimos.
    const left = (a: number, b: number, slack: number) => 255 * Math.min(1, (b + slack) / (a + slack));
    for (let i = 0; i < now.soil.length; i++) {
      const cover = (s: LifeState) => Math.min(1, s.forest[i] + s.grass[i]);
      land[i * 4] = left(before.forest[i], now.forest[i], SPARSE);
      // Una ladera deslizada enseña la tierra viva hasta que la cubre la hierba.
      const slid = 1 - Math.min(1, 1.6 * now.scar[i]);
      land[i * 4 + 1] = left(cover(before), cover(now), 0.12) * slid;
      land[i * 4 + 2] = 255 * groundLeft(before, now, i) * slid;
      land[i * 4 + 3] = 255 * now.scorch[i];
      const from = source[i];
      if (from > 0) water[i * 4] = 255 * Math.min(1, streamLeft(before, now, from));
      if (from !== 0) water[i * 4 + 1] = 255 * (from > 0 ? muddiness(before, now, from) : murkiness(before, now, -1 - from));
      // En tierra, ceniza; en el mar, algas.
      water[i * 4 + 3] = 255 * (now.soil[i] > 0 ? now.ash[i] : now.algae[i]);
      water[i * 4 + 2] = 255 * Math.max(reef[i] * (1 - now.coral[i]), now.loam[i]);
    }
    const m = Math.sqrt(now.soil.length);
    const n = m * ECO_SCALE;
    const around = (k: number) => {
      const tree = this.wooded[k];
      return ((((tree / n) | 0) / ECO_SCALE) | 0) * m + (((tree % n) / ECO_SCALE) | 0);
    };
    if (change === 'disturb') this.stands.save();
    if (change === 'undo') this.stands.undo();
    this.stands.pass(
      year - this.year,
      (k) => (now.forest[around(k)] + SPARSE) / (before.forest[around(k)] + SPARSE),
      (k) => (now.scorch[around(k)] === 1 ? fireSurvival(before.forest[around(k)]) : 1),
      // Solo rompe el año en que sopla: después, los árboles partidos rebrotan.
      (k) => (now.broken[around(k)] > this.broken![around(k)] ? now.broken[around(k)] : 0),
    );
    this.broken = now.broken;
    this.year = year;
    const trees = this.fades.trees.goal;
    this.stands.size.forEach((v, k) => {
      const at = around(k);
      trees[this.wooded[k] * 2] = 255 * v;
      // Cada árbol tiene su turno para dejar de ser pionero.
      const old = now.elders[at] / Math.max(0.05, before.elders[at]);
      trees[this.wooded[k] * 2 + 1] = old < 0.05 + 0.8 * hash2(k, 73) ? 255 : 0;
    });
    this.left = FADE;
    return before;
  }

  /** Si los árboles de una celda siguen en pie y con su tamaño. */
  standing(cell: number): boolean {
    return this.fades.trees.goal[cell * 2] > 245;
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    const step = Math.min(1, dt / this.left);
    this.left -= dt;
    this.fades.land.approach(step);
    this.fades.water.approach(step);
    this.fades.trees.approach(step);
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
