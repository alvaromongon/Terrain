import '@babylonjs/core/Meshes/thinInstanceMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { LifeMap } from './lifeMap';
import type { Scene } from '@babylonjs/core/scene';
import { Biome } from '../gen/biomes';
import { riverDistance } from '../gen/hydrology';
import { Tree, TREE_KINDS, TREE_STRIDE, type Island } from '../gen/island';
import { createRng, type Rng } from '../gen/random';
import { chunkVisible, DetailedGround } from './chunks';
import { createFoliageMaterial, FAR, FAR_COLOR, FAR_NORMAL, Part } from './foliageMaterial';
import type { SeasonState } from './groundMaterial';
import { elevation, toWorldX, toWorldZ, WORLD } from './space';

type Rgb = [number, number, number];
/** Altura aproximada del árbol más grande. */
const TALLEST = 2.1;
const BARK: Rgb = [0.42, 0.32, 0.23];

/** Distancia hasta la que se ven árboles completos, y hasta la que aparece el sotobosque. */
const FULL_RANGE = 28;
const UNDERGROWTH_RANGE = 14;
/** Hasta aquí, troncos y raíces con todo su detalle. */
const CLOSE_RANGE = 12;
/** Desde aquí, palmeras, helechos y pandanos se dibujan con lo justo para la silueta. */
const REMOTE_RANGE = 70;
/** Lado de un bloque de plantas en celdas: pequeño, para no pintar de cerca muchas que quedan fuera de la pantalla. */
const PLOT = 8;
/** Lo que asoman las copas fuera de su bloque. */
const OVERHANG = 1;
/**
 * Un bloque cambia de modelo cuando su punto más cercano cruza el límite. Las plantas terminan
 * de transformarse un poco antes, así que el relevo no se ve.
 */
const MORPH_MARGIN = 1;

const enum Plant {
  Grass,
  Bush,
  Rock,
  Taro,
}

/** Instancias de un modelo en un bloque: matriz (16), color (4) y sensibilidad a la sequía (1). */
interface Batch {
  matrices: Float32Array;
  colors: Float32Array;
  thirst: Float32Array;
}
const EMPTY: Batch = { matrices: new Float32Array(0), colors: new Float32Array(0), thirst: new Float32Array(0) };
/** Cuánto cambia el follaje con la estación, en el orden de `Biome`. */
const THIRST = [0, 0.3, 0.7, 1, 0.75, 0.06, 0.4, 0.05, 0.3, 0, 0, 0];
/** Escalones de la transición: recolorear en cada fotograma sería un derroche. */
const SEASON_STEPS = 12;

interface Plot {
  id: number;
  cx: number;
  cy: number;
  x: number;
  z: number;
  low: number;
  high: number;
  /** Caja que lo contiene, copas incluidas: centro y media altura. */
  center: Vector3;
  tall: number;
  visible: boolean;
  /** Por especie. */
  trees: Batch[];
  undergrowth: Batch[] | null;
  /** -1 árboles mínimos, 0 simples, 1 completos, 2 con sotobosque, 3 con troncos detallados. */
  detail: number;
}

/**
 * Márgenes para entrar y salir de la vista: evitan rehacer la lista a cada paso. Lo cercano lleva
 * los modelos caros y va justo; lo lejano cuesta poco y rehacerlo es más lento.
 */
const NEAR_MARGIN = { enter: 0.3, leave: 1.5 };
const FAR_MARGIN = { enter: 3, leave: 7 };

/** Vegetación por bloques; cada modelo es un solo draw call con todos los bloques a la vista que lo usan. */
export class Vegetation {
  private readonly plots: Plot[] = [];
  private readonly simple: Mesh[];
  /** Los mismos árboles aún más simples; los que ya lo son bastante no están. */
  private readonly remote: (Mesh | null)[];
  private readonly full: Mesh[];
  /** Los completos con el tronco detallado; las especies que aún no lo tienen no están. */
  private readonly close: (Mesh | null)[];
  private readonly undergrowth: Mesh[];
  private readonly material: StandardMaterial;
  private readonly ground: DetailedGround;
  private dirty = true;
  /** Qué bloques contiene ahora cada modelo, para no reenviar los que no cambian. */
  private readonly loaded = new Map<Mesh, string>();
  private dryness = 0;

  constructor(private readonly island: Island, season: SeasonState, life: LifeMap, scene: Scene) {
    this.ground = new DetailedGround(island);
    this.material = createFoliageMaterial(season, life, scene);
    const round = crown(scene, 0.68, 0.95, [0.04, 0.95, 0.03], [0.27, 0.45, 0.19]);
    const pointed = cone(scene, 0.95, 1.5, 0.95, [0.22, 0.39, 0.26]);
    const flat = crown(scene, 0.62, 0.42, [0, 0.75, 0], [0.47, 0.51, 0.24]);
    const low = crown(scene, 0.62, 0.55, [0, 0.86, 0], [0.17, 0.36, 0.17]);
    const wide = crown(scene, 1, 0.5, [0, 1.12, 0], [0.2, 0.36, 0.14]);
    const red = crown(scene, 0.58, 0.8, [0, 0.95, 0], [0.38, 0.38, 0.2]);
    const tall = crown(scene, 0.66, 0.62, [0, 1.85, 0], [0.3, 0.47, 0.16]);
    // En el orden de `Tree`.
    this.full = [
      palm(scene, 9), broadleaf(scene, round), conifer(scene, pointed), acacia(scene, flat), mangrove(scene, low),
      fig(scene, wide), fern(scene, 13), pandanus(scene, 9), rata(scene, red), emergent(scene, tall),
    ];
    this.close = Array.from({ length: TREE_KINDS }, () => null);
    this.close[Tree.Broadleaf] = broadleaf(scene, round, true);
    this.close[Tree.Mangrove] = mangrove(scene, low, true);
    this.close[Tree.Conifer] = conifer(scene, pointed, true);
    this.close[Tree.Acacia] = acacia(scene, flat, true);
    this.close[Tree.Fig] = fig(scene, wide, true);
    this.close[Tree.Rata] = rata(scene, red, true);
    this.close[Tree.Emergent] = emergent(scene, tall, true);
    this.close[Tree.Palm] = palm(scene, 9, true);
    this.close[Tree.Fern] = fern(scene, 13, true);
    this.close[Tree.Pandanus] = pandanus(scene, 9, true);
    this.simple = [palm(scene, FEW_FRONDS), build('broadleaf-far', [trunk(scene, 0.7, 0.16), round]), build('conifer-far', [pointed]), build('acacia-far', [trunk(scene, 0.75, 0.12), flat]),
      build('mangrove-far', [trunk(scene, 0.7, 0.1), low]), build('fig-far', [trunk(scene, 0.9, 0.34), wide]), fern(scene, FEW_FRONDS), pandanus(scene, FEW_FRONDS),
      build('rata-far', [trunk(scene, 0.7, 0.13), red]), build('emergent-far', [trunk(scene, 1.6, 0.15), tall])];
    this.remote = [palm(scene, 0), null, null, null, null, null, fern(scene, 0), pandanus(scene, 0), null, null];
    this.undergrowth = [grass(scene), bush(scene), rock(scene), taro(scene)];
    for (const mesh of this.meshes()) {
      mesh.material = this.material;
      mesh.isPickable = false;
      // Las instancias cambian a menudo: recalcular su caja cada vez sale más caro que dibujarlas.
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.doNotSyncBoundingInfo = true;
      mesh.setEnabled(false);
    }
    this.plant();
  }

  update(eye: Vector3, planes: Plane[] | null, dry: number): void {
    const dryness = Math.round(dry * SEASON_STEPS) / SEASON_STEPS;
    if (dryness !== this.dryness) {
      this.dryness = dryness;
      this.dirty = true;
    }
    const half = (PLOT / this.island.size) * WORLD * 0.5;
    const wide = half + OVERHANG;
    // Lo que asoma la caja de un bloque hacia cada plano; solo la altura cambia de uno a otro.
    const sides = planes?.map(({ normal: { x, y, z }, d }) => ({ x, y, z, d, wide: wide * (Math.abs(x) + Math.abs(z)), up: Math.abs(y) })) ?? [];
    let built = 0;
    for (const plot of this.plots) {
      const { enter, leave } = plot.detail > 0 ? NEAR_MARGIN : FAR_MARGIN;
      const margin = plot.visible ? leave : enter;
      const { x: px, y: py, z: pz } = plot.center;
      let visible = true;
      for (const s of sides) if (s.x * px + s.y * py + s.z * pz + s.d <= -(margin + s.wide + plot.tall * s.up)) visible = false;
      if (visible !== plot.visible) {
        plot.visible = visible;
        this.dirty = true;
      }
      if (!visible) continue;
      const dx = Math.max(Math.abs(eye.x - plot.x) - half, 0);
      const dz = Math.max(Math.abs(eye.z - plot.z) - half, 0);
      // Hasta la caja del bloque: ninguna de sus plantas puede estar más cerca.
      const distance = Math.hypot(dx, dz, Math.max(eye.y - plot.high, plot.low - eye.y, 0));
      const slack = (level: number) => (plot.detail >= level ? 1.15 : 1);
      let detail = distance < FULL_RANGE * slack(1) ? 1 : distance < REMOTE_RANGE * slack(0) ? 0 : -1;
      if (distance < UNDERGROWTH_RANGE * slack(2)) {
        // Pocos bloques nuevos por fotograma, para no dar tirones.
        if (!plot.undergrowth && built < 8) {
          plot.undergrowth = this.growUndergrowth(plot.cx, plot.cy);
          built++;
        }
        if (plot.undergrowth) detail = distance < CLOSE_RANGE * slack(3) ? 3 : 2;
      }
      if (detail !== plot.detail) {
        plot.detail = detail;
        this.dirty = true;
      }
    }
    if (!this.dirty) return;
    this.dirty = false;
    const plots = this.plots.filter((p) => p.visible);
    const load = (meshes: (Mesh | null)[], wanted: (p: Plot, kind: number) => boolean, batches: (p: Plot) => Batch[]) => {
      meshes.forEach((mesh, k) => {
        if (!mesh) return;
        const used = plots.filter((p) => wanted(p, k) && batches(p)[k].thirst.length > 0);
        const key = `${dryness}:${used.map((p) => p.id).join()}`;
        if (this.loaded.get(mesh) === key) return;
        this.loaded.set(mesh, key);
        fill(mesh, used.map((p) => batches(p)[k]), dryness);
      });
    };
    load(this.close, (p) => p.detail === 3, (p) => p.trees);
    load(this.full, (p, kind) => p.detail > 0 && (p.detail < 3 || !this.close[kind]), (p) => p.trees);
    load(this.simple, (p, kind) => p.detail === 0 || (p.detail < 0 && !this.remote[kind]), (p) => p.trees);
    load(this.remote, (p) => p.detail < 0, (p) => p.trees);
    load(this.undergrowth, (p) => p.detail >= 2, (p) => p.undergrowth!);
  }

  private meshes(): Mesh[] {
    return [...this.full, ...this.simple, ...[...this.close, ...this.remote].filter((mesh) => mesh !== null), ...this.undergrowth];
  }

  dispose(): void {
    for (const mesh of this.meshes()) mesh.dispose();
    this.material.dispose();
  }

  private plant(): void {
    const { trees, size: n } = this.island;
    const plots = new Map<number, BatchBuilder[]>();
    const side = Math.ceil(n / PLOT);
    for (let t = 0; t < trees.length; t += TREE_STRIDE) {
      const [gx, gy, kind, scale, tint] = trees.subarray(t, t + TREE_STRIDE);
      const key = Math.floor(gy / PLOT) * side + Math.floor(gx / PLOT);
      if (!plots.has(key)) plots.set(key, Array.from({ length: TREE_KINDS }, () => new BatchBuilder()));
      const light = 0.8 + 0.4 * ((tint * 7) % 1);
      plots.get(key)![kind].add(
        toWorldX(gx, n), this.ground.at(gx, gy) - 0.05, toWorldZ(gy, n),
        tint * 40, scale * 0.62, 0.85 + 0.3 * tint,
        // Unos tiran a amarillo y otros a azul: ni dos de la misma especie son iguales.
        [light * (0.84 + 0.36 * ((tint * 13) % 1)), light, light * (0.8 + 0.3 * ((tint * 29) % 1))],
        // Palmeras, pandanos y coníferas no pierden el verde.
        THIRST[this.island.biome[(gy | 0) * n + (gx | 0)]] * (kind === Tree.Palm || kind === Tree.Pandanus || kind === Tree.Conifer ? 0.2 : 1),
      );
    }
    // También los bloques sin árboles pueden tener hierba y rocas.
    for (let cy = 0; cy < side; cy++) {
      for (let cx = 0; cx < side; cx++) {
        if (!chunkVisible(this.island, cx, cy, PLOT)) continue;
        const [mx, my] = [(cx + 0.5) * PLOT, (cy + 0.5) * PLOT];
        // Altura mínima y máxima, para saber si asoma en pantalla.
        let [low, high] = [Infinity, 0];
        for (let y = cy * PLOT; y <= Math.min(n - 1, (cy + 1) * PLOT); y += 2) {
          for (let x = cx * PLOT; x <= Math.min(n - 1, (cx + 1) * PLOT); x += 2) {
            const h = Math.max(0, elevation(this.island.height[y * n + x]));
            low = Math.min(low, h);
            high = Math.max(high, h);
          }
        }
        this.plots.push({
          id: this.plots.length,
          center: new Vector3(toWorldX(mx, n), (low + high + TALLEST) / 2, toWorldZ(my, n)),
          tall: (high - low + TALLEST) / 2, visible: true,
          cx, cy, x: toWorldX(mx, n), z: toWorldZ(my, n), low, high,
          trees: plots.get(cy * side + cx)?.map((b) => b.finish()) ?? Array.from({ length: TREE_KINDS }, () => EMPTY),
          undergrowth: null, detail: 0,
        });
      }
    }
  }

  private growUndergrowth(cx: number, cy: number): Batch[] {
    const { island, ground } = this;
    const n = island.size;
    const rng = createRng(island.seed ^ Math.imul(cy * 64 + cx + 1, 0x9e3779b1));
    const batches = [new BatchBuilder(), new BatchBuilder(), new BatchBuilder(), new BatchBuilder()];
    for (let k = 0; k < PLOT * PLOT * 3; k++) {
      const x = (cx + rng()) * PLOT;
      const y = (cy + rng()) * PLOT;
      const [roll, size, tint, turn] = [rng(), rng(), rng(), rng()];
      if (x >= n - 2 || y >= n - 2) continue;
      const i = (y | 0) * n + (x | 0);
      if (island.height[i] <= 0.002) continue;
      const growth = GROWTH[island.biome[i]];
      const a = ground.base(x | 0, y | 0);
      const steep = Math.abs(ground.base((x | 0) + 1, y | 0) - a) + Math.abs(ground.base(x | 0, (y | 0) + 1) - a) > 0.42;
      const rocks = growth.rock + (steep ? 0.05 : 0);
      let kind: Plant;
      if (roll < rocks) kind = Plant.Rock;
      else if (steep) continue;
      else if (roll < rocks + growth.bush) kind = Plant.Bush;
      else if (roll < rocks + growth.bush + growth.grass) kind = Plant.Grass;
      else continue;
      const bank = riverDistance(island.riverField, n, x, y);
      if (kind === Plant.Rock ? bank < -0.3 : bank < 0.15) continue;

      const light = 0.8 + 0.4 * tint;
      const color: Rgb = kind === Plant.Rock ? mul(ROCK_TONE[island.biome[i]] ?? [1, 1, 1], light) : mul(growth.tone, light);
      const scale = kind === Plant.Rock ? 0.05 + 0.2 * size * size * size : kind === Plant.Bush ? 0.1 + 0.13 * size : 0.09 + 0.08 * size;
      batches[kind].add(toWorldX(x, n), ground.at(x, y) - 0.01, toWorldZ(y, n), turn * 6.28, scale, 0.75 + 0.5 * tint, color,
        kind === Plant.Rock ? 0 : THIRST[island.biome[i]]);
    }
    this.growRiverside(cx, cy, rng, batches);
    return batches.map((b) => b.finish());
  }

  /** Piedras en los rápidos y, donde el agua va mansa y no se seca, matas de taro y juncos. */
  private growRiverside(cx: number, cy: number, rng: Rng, batches: BatchBuilder[]): void {
    const { island, ground } = this;
    const n = island.size;
    const cell = WORLD / (n - 1);
    for (const { points, cells, width, permanent } of island.rivers) {
      const last = width.length - 1;
      for (let k = 2; k < last - 1; k++) {
        const [px, py, w] = [points[k * 3], points[k * 3 + 1], width[k]];
        if (Math.floor(px / PLOT) !== cx || Math.floor(py / PLOT) !== cy) continue;
        const [dx, dy] = [points[k * 3 + 3] - points[k * 3 - 3], points[k * 3 + 4] - points[k * 3 - 2]];
        const l = Math.hypot(dx, dy) || 1;
        const slope = (elevation(island.height[cells[k - 2]]) - elevation(island.height[cells[k + 2]])) / (4 * cell);
        const biome = island.biome[cells[k]];
        const put = (kind: Plant, across: number, scale: number, stretch: number, color: Rgb, thirst: number) => {
          const along = rng() - 0.5;
          const x = px + (dx * along - dy * across) / l;
          const y = py + (dy * along + dx * across) / l;
          if (x < 1 || y < 1 || x >= n - 2 || y >= n - 2 || island.height[(y | 0) * n + (x | 0)] <= 0.002) return;
          // En una curva o una confluencia la orilla puede ser ya agua de otro tramo.
          if (kind !== Plant.Rock && riverDistance(island.riverField, n, x, y) < 0.08) return;
          batches[kind].add(toWorldX(x, n), ground.at(x, y) - 0.01, toWorldZ(y, n), rng() * 6.28, scale, stretch, color, thirst);
        };

        const wet = mul(ROCK_TONE[biome] ?? [1, 1, 1], 0.72 + 0.2 * rng());
        const boulders = Math.min(3, Math.floor(Math.max(0, slope - 0.12) * 10 * Math.min(1.5, w) + rng()));
        for (let b = 0; b < (slope > 0.12 ? boulders : 0); b++) {
          put(Plant.Rock, (rng() - 0.5) * w * 0.95, (0.05 + 0.16 * rng() ** 2) * Math.min(1.4, 0.5 + w * 0.6), 0.8 + 0.4 * rng(), wet, 0);
        }
        for (const side of [-1, 1]) {
          if (rng() < 0.4) put(Plant.Rock, side * (w / 2 + 0.3 * (rng() - 0.3)), 0.025 + 0.05 * rng() ** 2, 0.6 + 0.3 * rng(), mul(wet, 1.15), 0);
          if (!permanent[k] || slope > 0.22 || biome === Biome.Beach || biome === Biome.Lava || biome === Biome.Alpine) continue;
          // A manchas, como crecen; con claros donde se ve la grava.
          if (rng() < 0.4) {
            const tone = 0.85 + 0.35 * rng();
            for (let c = 1 + Math.floor(rng() * 3); c > 0; c--) {
              put(Plant.Taro, side * (w / 2 + 0.15 + 0.55 * rng()), 0.13 + 0.12 * rng(), 0.8 + 0.4 * rng(), [0.27 * tone, 0.5 * tone, 0.2 * tone], 0.05);
            }
          } else if (rng() < 0.5) {
            const tone = 0.9 + 0.3 * rng();
            for (let c = 2 + Math.floor(rng() * 3); c > 0; c--) {
              put(Plant.Grass, side * (w / 2 + 0.1 + 0.4 * rng()), 0.13 + 0.07 * rng(), 1.5 + 0.7 * rng(), [0.42 * tone, 0.58 * tone, 0.24 * tone], 0.15);
            }
          }
        }
      }
    }
  }
}

interface Growth {
  grass: number;
  bush: number;
  rock: number;
  tone: Rgb;
}
const growth = (grass: number, bush: number, rock: number, tone: Rgb): Growth => ({ grass, bush, rock, tone });
/** Sotobosque por bioma, en el orden de `Biome`. */
const GROWTH: readonly Growth[] = [
  growth(0, 0, 0, [1, 1, 1]),
  growth(0.02, 0.01, 0.03, [0.62, 0.68, 0.36]),
  growth(0.08, 0.03, 0.06, [0.72, 0.66, 0.38]),
  growth(0.6, 0.04, 0.02, [0.7, 0.68, 0.32]),
  growth(0.5, 0.12, 0.015, [0.42, 0.54, 0.24]),
  growth(0.3, 0.35, 0.01, [0.22, 0.44, 0.18]),
  growth(0.45, 0.12, 0.03, [0.36, 0.5, 0.27]),
  growth(0.3, 0.3, 0.02, [0.22, 0.42, 0.24]),
  growth(0.06, 0.01, 0.1, [0.5, 0.52, 0.38]),
  growth(0, 0, 0.03, [1, 1, 1]),
  growth(0.25, 0.3, 0, [0.26, 0.42, 0.2]),
  growth(0, 0.004, 0.14, [0.45, 0.45, 0.35]),
];
/** Tinte de la roca: negra en la lava, clara en la playa y verdosa donde es húmedo. */
const ROCK_TONE: Partial<Record<number, Rgb>> = {
  [Biome.Beach]: [1.35, 1.32, 1.28],
  [Biome.Arid]: [1.16, 1.12, 1],
  [Biome.Savanna]: [1.1, 1.1, 1.02],
  [Biome.Woodland]: [1, 1.08, 0.98],
  [Biome.Rainforest]: [0.84, 1.02, 0.86],
  [Biome.MontaneForest]: [0.96, 1.08, 1],
  [Biome.CloudForest]: [0.84, 1.02, 0.9],
  [Biome.Mangrove]: [0.84, 1, 0.86],
  [Biome.Lava]: [0.55, 0.53, 0.55],
};
const mul = (c: Rgb, f: number): Rgb => [c[0] * f, c[1] * f, c[2] * f];

class BatchBuilder {
  private readonly matrices: number[] = [];
  private readonly colors: number[] = [];
  private readonly thirst: number[] = [];

  add(x: number, y: number, z: number, angle: number, scale: number, stretch: number, color: Rgb, thirst: number): void {
    const c = Math.cos(angle) * scale;
    const s = Math.sin(angle) * scale;
    this.matrices.push(c, 0, -s, 0, 0, scale * stretch, 0, 0, s, 0, c, 0, x, y, z, 1);
    this.colors.push(...color, 1);
    this.thirst.push(thirst);
  }

  finish(): Batch {
    return { matrices: Float32Array.from(this.matrices), colors: Float32Array.from(this.colors), thirst: Float32Array.from(this.thirst) };
  }
}

function fill(mesh: Mesh, batches: Batch[], dryness: number): void {
  const count = batches.reduce((sum, b) => sum + b.matrices.length / 16, 0);
  mesh.setEnabled(count > 0);
  if (count === 0) return;
  const matrices = new Float32Array(count * 16);
  const colors = new Float32Array(count * 4);
  let o = 0;
  for (const b of batches) {
    matrices.set(b.matrices, o * 16);
    colors.set(b.colors, o * 4);
    // De verde fresco en las lluvias a pajizo en la seca.
    for (let i = 0; i < b.thirst.length; i++) {
      const t = b.thirst[i];
      const c = (o + i) * 4;
      colors[c] *= 1 + t * (-0.22 + 0.55 * dryness);
      colors[c + 1] *= 1 + t * (0.06 - 0.02 * dryness);
      colors[c + 2] *= 1 + t * (-0.1 - 0.25 * dryness);
    }
    o += b.matrices.length / 16;
  }
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
  mesh.thinInstanceSetBuffer('color', colors, 4, true);
}

/** Color plano; `shade` lo gradúa por vértice y `part` dice cómo lo trata el material. */
interface Piece {
  mesh: Mesh;
  color: Rgb;
  part: Part;
  shade?: Float32Array;
  /** Adónde va cada vértice cuando la planta se ve de lejos; sin ella, no cambia. */
  far?: Morph;
  /** Distancia a la que ya la ha tomado, si no es la de toda la planta. */
  range?: number;
}

/** Vértice de la forma lejana, a partir del de cerca y su índice. */
type Morph = (at: Rgb, vertex: number) => { at: Rgb; normal?: Rgb; color?: Rgb };

/** Copa lejana: además de dibujarse, es el molde al que se ajusta el árbol completo. */
interface Silhouette extends Piece {
  /** Punto de su superficie más próximo en dirección. */
  onto(at: Rgb): Rgb;
  light(at: Rgb): { normal: Rgb; shade: number };
}

/** Lleva un punto a la silueta, con la luz y el color que tiene allí. */
const settle = (to: Silhouette, at: Rgb) => {
  const { normal, shade } = to.light(at);
  return { at, normal, color: mul(to.color, shade) };
};

const vertexAt = (data: ArrayLike<number>, i: number): Rgb => [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];

function setFar(mesh: Mesh, range: (vertex: number) => number, morph: Morph): void {
  const p = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const n = mesh.getVerticesData(VertexBuffer.NormalKind)!;
  const c = mesh.getVerticesData(VertexBuffer.ColorKind)!;
  const count = p.length / 3;
  const [far, normals, colors] = [new Float32Array(count * 4), new Float32Array(count * 3), new Float32Array(count * 3)];
  for (let i = 0; i < count; i++) {
    const { at, normal, color } = morph(vertexAt(p, i), i);
    far.set([...at, range(i)], i * 4);
    normals.set(normal ?? vertexAt(n, i), i * 3);
    colors.set(color ?? [c[i * 4], c[i * 4 + 1], c[i * 4 + 2]], i * 3);
  }
  mesh.setVerticesData(FAR, far, false, 4);
  mesh.setVerticesData(FAR_NORMAL, normals, false, 3);
  mesh.setVerticesData(FAR_COLOR, colors, false, 3);
}

/** El sotobosque sale del suelo al acercarse. */
const sprout = (mesh: Mesh): Mesh => {
  setFar(mesh, () => UNDERGROWTH_RANGE - MORPH_MARGIN, () => ({ at: [0, 0, 0] }));
  return mesh;
};

function build(name: string, pieces: Piece[], range = FULL_RANGE): Mesh {
  for (const { mesh, color, part, shade } of pieces) {
    // Las copas traen sus propias normales; lo demás va facetado.
    if (part === Part.Solid || part === Part.Blade) mesh.convertToFlatShadedMesh();
    const count = mesh.getTotalVertices();
    const colors = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) colors.set([...mul(color, shade?.[i] ?? 1), part], i * 4);
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
  }
  const starts: number[] = [];
  let total = 0;
  for (const { mesh } of pieces) {
    starts.push(total);
    total += mesh.getTotalVertices();
  }
  const merged = Mesh.MergeMeshes(pieces.map((p) => p.mesh), true)!;
  merged.name = name;
  const morphs = pieces.some((p) => p.far);
  const pieceOf = (i: number) => starts.filter((start) => start <= i).length - 1;
  setFar(merged, (i) => (morphs ? (pieces[pieceOf(i)].range ?? range) - MORPH_MARGIN : 0), (at, i) => {
    const k = pieceOf(i);
    return pieces[k].far?.(at, i - starts[k]) ?? { at };
  });
  return merged;
}

function trunk(scene: Scene, height: number, diameter: number): Piece {
  const mesh = CreateCylinder('trunk', { height, diameterBottom: diameter, diameterTop: diameter * 0.6, tessellation: 4, cap: Mesh.NO_CAP }, scene);
  mesh.position.y = height / 2;
  return { mesh, color: BARK, part: Part.Solid };
}

/** Eje de un tronco, rama o raíz: centro y radio en cada punto, de 0 a 1. */
type Spine = (t: number) => { at: Rgb; radius: number };

/**
 * Tubo de corteza a lo largo de un eje que se curva hacia `heading`. Cada cara lleva sus vértices,
 * para que de lejos pueda quedar plana; `bulge` abomba la sección y `far` da la forma del modelo que lo releva.
 */
function tube(
  scene: Scene, spine: Spine, sides: number, rows: number, heading: number, color: Rgb, shade: (t: number) => number,
  far: (t: number, angle: number, middle: number) => ReturnType<Morph>, bulge: (t: number, angle: number) => number = () => 1,
): Piece {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const shades: number[] = [];
  const spots: [number, number, number][] = [];
  const across = new Vector3(-Math.sin(heading), 0, Math.cos(heading));
  for (let side = 0; side < sides; side++) {
    const middle = ((side + 0.5) / sides) * Math.PI * 2;
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const { at, radius } = spine(t);
      const [a, b] = [spine(Math.max(0, t - 0.02)).at, spine(Math.min(1, t + 0.02)).at];
      const along = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      const out = Vector3.Cross(along, across);
      for (const corner of [side, side + 1]) {
        const angle = (corner / sides) * Math.PI * 2;
        const n = out.scale(Math.cos(angle)).add(across.scale(Math.sin(angle)));
        const r = radius * bulge(t, angle);
        positions.push(at[0] + n.x * r, at[1] + n.y * r, at[2] + n.z * r);
        normals.push(n.x, n.y, n.z);
        shades.push(shade(t));
        spots.push([t, angle, middle]);
      }
      const v = positions.length / 3 - 2;
      if (row < rows) indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const data = new VertexData();
  Object.assign(data, { positions, normals, indices, uvs: new Array((positions.length / 3) * 2).fill(0) });
  const mesh = new Mesh('tube', scene);
  data.applyToMesh(mesh);
  return { mesh, color, part: Part.Bark, shade: Float32Array.from(shades), far: (_, i) => ({ color, ...far(...spots[i]) }), range: CLOSE_RANGE };
}

const QUARTER = Math.PI / 2;
/** Distancia del eje al borde de un palo de cuatro caras de radio 1; las esquinas caen cada 90 grados. */
const square = (angle: number) => Math.SQRT1_2 / Math.cos(angle - (Math.floor(angle / QUARTER + 1e-6) + 0.5) * QUARTER);
/** Hacia dónde mira la cara de ese palo que toca en `angle`. */
const faceOf = (angle: number) => (Math.floor(angle / QUARTER) + 0.5) * QUARTER;

interface TrunkLook {
  rows: number;
  /** Cuánto se ensancha la base y cuánto se marcan en ella los cuatro lomos. */
  flare: number;
  lobes?: number;
  bend: number;
  /** Altura a la que empieza, y grosor de arriba respecto al de abajo. */
  from?: number;
  taper?: number;
  color?: Rgb;
  /** Cuánto se vence a cada altura; el simple hace lo mismo. */
  lean?: (y: number) => number;
}

/** Tronco visto de cerca: ocho caras, base ensanchada y algo de curva. De lejos queda como el de cuatro. */
function closeTrunk(scene: Scene, height: number, diameter: number, look: TrunkLook): Piece {
  const { rows, flare, lobes = 0.35, bend, from = 0, taper = 0.6, color = BARK, lean = () => 0 } = look;
  const width = (t: number) => (diameter / 2) * (1 - (1 - taper) * t);
  const long = height - from;
  // Las filas se juntan abajo, donde la base se abre.
  const up = (t: number) => t * (0.45 + 0.55 * t);
  return tube(
    scene, (t) => {
      const y = from + long * up(t);
      return { at: [lean(y) + bend * Math.sin(up(t) * Math.PI), y, bend * 0.6 * Math.sin(up(t) * 5)], radius: width(up(t)) * (1 + flare * (1 - t) ** 4) };
    }, 8, rows, 0, color,
    (t) => (0.72 + 0.4 * Math.min(1, t * 2.5)) * (t > 0.8 ? 0.85 : 1),
    (t, angle, middle) => {
      const face = faceOf(middle);
      const y = from + long * up(t);
      const r = width(up(t)) * square(angle);
      const tilt = (lean(y + 0.01) - lean(y - 0.01)) / 0.02;
      const slope = ((1 - taper) * (diameter / 2) * Math.SQRT1_2) / long - Math.cos(face) * tilt;
      const l = Math.hypot(1, slope);
      return { at: [lean(y) + Math.cos(angle) * r, y, Math.sin(angle) * r], normal: [Math.cos(face) / l, slope / l, Math.sin(face) / l] };
    },
    // Contrafuertes: la base sale en cuatro lomos.
    (t, angle) => 1 + lobes * flare * Math.cos(angle * 4 + 0.6) * (1 - t) ** 4,
  );
}

/** `limb` visto de cerca: más caras, el arranque ensanchado y una curva de `sag` hacia abajo. De lejos queda como él. */
function closeLimb(scene: Scene, from: Rgb, to: Rgb, thick: number, thin: number, color: Rgb, sides: number, rows: number, sag: number): Piece {
  const [a, b] = [new Vector3(...from), new Vector3(...to)];
  const turn = Quaternion.FromUnitVectorsToRef(Vector3.Up(), b.subtract(a).normalize(), new Quaternion());
  const radius = (t: number) => (thick + (thin - thick) * t) / 2;
  const around = (angle: number, r: number) => new Vector3(Math.cos(angle) * r, 0, Math.sin(angle) * r).applyRotationQuaternion(turn);
  return tube(
    scene, (t) => {
      const p = Vector3.Lerp(a, b, t);
      return { at: [p.x, p.y - sag * Math.sin(t * Math.PI), p.z], radius: radius(t) * (1 + 0.3 * (1 - t) ** 3) };
    }, sides, rows, 0, color, (t) => 0.9 + 0.15 * t,
    (t, angle, middle) => ({ at: Vector3.Lerp(a, b, t).add(around(angle, radius(t) * square(angle))).asArray() as Rgb, normal: around(faceOf(middle), 1).asArray() as Rgb }),
  );
}

/** Ramas que salen del tronco y se pierden en la copa. De lejos se recogen dentro del tronco. */
function boughs(scene: Scene, count: number, from: number, to: number, reach: number, thick: number, color = BARK): Piece[] {
  return Array.from({ length: count }, (_, k) => {
    const a = k * 2.39996 + 0.5;
    const base = from + 0.05 * (k % 3);
    const spine: Spine = (t) => {
      const r = reach * (0.8 + 0.2 * (k % 2)) * t;
      return { at: [Math.cos(a) * r, base + (to - base) * t ** 1.4, Math.sin(a) * r], radius: (thick / 2) * (1 - 0.5 * t) };
    };
    return tube(scene, spine, 5, 2, a, color, (t) => 1 - 0.3 * t, () => ({ at: [0, base, 0] }));
  });
}

function blob(scene: Scene, radius: number, flat: number, at: Rgb): Mesh {
  const mesh = CreateIcoSphere('leaves', { radius, subdivisions: 1 }, scene);
  mesh.scaling.y = flat;
  mesh.position.set(...at);
  return mesh;
}

/**
 * Convierte una malla en follaje: normales desde el centro, para que la luz la envuelva sin
 * aristas, y más oscura por debajo, donde no llega el cielo.
 */
function leafy(mesh: Mesh, color: Rgb): Omit<Silhouette, 'onto'> {
  mesh.bakeCurrentTransformIntoVertices();
  const p = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const { minimum: lo, maximum: hi, center } = mesh.getBoundingInfo().boundingBox;
  const [cx, cy, cz] = [center.x, lo.y + (hi.y - lo.y) * 0.35 - 0.1, center.z];
  const [bottom, height] = [lo.y, hi.y - lo.y];
  const light = ([x, y, z]: Rgb) => {
    const l = Math.hypot(x - cx, y - cy, z - cz) || 1;
    return {
      normal: [(x - cx) / l, (y - cy) / l, (z - cz) / l] as Rgb,
      shade: 0.62 + 0.55 * Math.min(1, Math.max(0, (y - bottom) / height)),
    };
  };
  const lit = Array.from({ length: p.length / 3 }, (_, i) => light(vertexAt(p, i)));
  mesh.setVerticesData(VertexBuffer.NormalKind, lit.flatMap((v) => v.normal));
  return { mesh, color, part: Part.Crown, shade: Float32Array.from(lit, (v) => v.shade), light };
}

/** Láminas con ramilletes repartidas por un elipsoide: el follaje que se ve de cerca. */
function sprigs(scene: Scene, count: number, at: Rgb, radius: Rgb, size: number, color: Rgb, to?: Silhouette): Piece {
  const rng = createRng(count * 31 + Math.round(at[1] * 100));
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const shade: number[] = [];
  const centers: Rgb[] = [];
  for (let k = 0; k < count; k++) {
    // Espiral de Fibonacci: reparto parejo, sin el polo de abajo, que no se ve.
    const y = 1 - (k + 0.5) * (1.7 / count);
    const r = Math.sqrt(1 - y * y);
    const a = k * 2.39996;
    const out = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    // Ni tangente a la copa (de canto desaparecería) ni al azar del todo.
    const face = out.scale(0.7).add(new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5)).normalize();
    const side = Vector3.Cross(face, Math.abs(face.y) > 0.9 ? Vector3.Right() : Vector3.Up()).normalize();
    const up = Vector3.Cross(side, face);
    const [c, s] = [Math.cos(rng() * 6.28), Math.sin(rng() * 6.28)];
    const l = Math.hypot(c, s) || 1;
    const half = size * (0.85 + 0.3 * rng()) * 0.5;
    const tone = (0.66 + 0.24 * (y + 1)) * (0.88 + 0.24 * rng());
    const base = positions.length / 3;
    centers.push([at[0] + out.x * radius[0], at[1] + out.y * radius[1], at[2] + out.z * radius[2]]);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = side.scale(((u * c - v * s) / l) * half).add(up.scale(((u * s + v * c) / l) * half));
      const [px, py, pz] = [out.x * radius[0] + p.x, out.y * radius[1] + p.y, out.z * radius[2] + p.z];
      positions.push(at[0] + px, at[1] + py, at[2] + pz);
      const n = new Vector3(px / radius[0], py / radius[1] + 0.35, pz / radius[2]).normalize();
      normals.push(n.x, n.y, n.z);
      uvs.push((u + 1) / 2, (v + 1) / 2);
      shade.push(tone);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const data = new VertexData();
  Object.assign(data, { positions, normals, uvs, indices });
  const mesh = new Mesh('sprigs', scene);
  data.applyToMesh(mesh);
  return {
    mesh, color, part: Part.Leaves, shade: Float32Array.from(shade),
    // Cada ramillete encoge hasta un punto de la copa lejana.
    far: to && ((_, i) => settle(to, to.onto(centers[i >> 2]))),
  };
}

export function crown(scene: Scene, radius: number, flat: number, at: Rgb, color: Rgb, to?: Silhouette): Silhouette {
  const piece = leafy(blob(scene, radius, flat, at), color);
  // Todas las copas redondas tienen los mismos vértices: cada uno va a su pareja.
  const pairs = to?.mesh.getVerticesData(VertexBuffer.PositionKind);
  return {
    ...piece,
    far: to && ((_, i) => settle(to, vertexAt(pairs!, i))),
    onto: ([x, y, z]) => {
      const d = [(x - at[0]) / radius, (y - at[1]) / (radius * flat), (z - at[2]) / radius];
      // Algo por dentro, para no asomar entre los vértices.
      const f = (0.9 * radius) / (Math.hypot(...d) || 1);
      return [at[0] + d[0] * f, at[1] + d[1] * f * flat, at[2] + d[2] * f];
    },
  };
}

export function broadleaf(scene: Scene, far: Silhouette, close = false): Mesh {
  return build(close ? 'broadleaf-close' : 'broadleaf', [
    ...(close ? [closeTrunk(scene, 0.7, 0.16, { rows: 5, flare: 0.75, bend: 0.025 }), ...boughs(scene, 4, 0.32, 0.85, 0.36, 0.075)] : [trunk(scene, 0.7, 0.16)]),
    crown(scene, 0.58, 0.9, [0.02, 1.1, 0], [0.2, 0.34, 0.15], far),
    sprigs(scene, 36, [0.02, 1.1, 0], [0.6, 0.54, 0.6], 0.6, [0.32, 0.53, 0.23], far),
  ]);
}

/** Palo recto de un punto a otro. De lejos se recoge en `into`, dentro de la copa. */
function limb(scene: Scene, from: Rgb, to: Rgb, thick: number, thin: number, color: Rgb, into?: Rgb): Piece {
  const [a, b] = [new Vector3(...from), new Vector3(...to)];
  const along = b.subtract(a);
  const mesh = CreateCylinder('limb', { height: along.length(), diameterBottom: thick, diameterTop: thin, tessellation: thick < 0.06 ? 3 : 4, cap: Mesh.NO_CAP }, scene);
  mesh.position = a.add(b).scale(0.5);
  mesh.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), along.normalize(), new Quaternion());
  return { mesh, color, part: Part.Solid, far: into && (() => ({ at: into })) };
}

/** Raíces en zancos: salen del tronco, se arquean y se clavan alrededor. */
function stilts(scene: Scene, count: number, reach: number, top: number, thick: number, color: Rgb, into?: Rgb): Piece[] {
  return Array.from({ length: count }, (_, k) => {
    const a = k * 2.39996;
    const r = reach * (0.75 + 0.25 * ((k * 0.618) % 1));
    const knee: Rgb = [Math.cos(a) * r * 0.62, top * (0.62 + 0.12 * (k % 3)), Math.sin(a) * r * 0.62];
    return [
      limb(scene, [0, top * (0.85 + 0.1 * (k % 3)), 0], knee, thick, thick * 0.9, color, into),
      limb(scene, knee, [Math.cos(a) * r, 0, Math.sin(a) * r], thick * 0.9, thick * 0.6, color, into),
    ];
  }).flat();
}

/** `stilts` vistas de cerca: arcos seguidos, que se afinan hasta clavarse. De lejos quedan con un solo codo. */
function closeStilts(scene: Scene, count: number, reach: number, top: number, thick: number, color: Rgb): Piece[] {
  return Array.from({ length: count }, (_, k) => {
    const a = k * 2.39996;
    const r = reach * (0.75 + 0.25 * ((k * 0.618) % 1));
    const start = top * (0.85 + 0.1 * (k % 3));
    const knee = top * (0.62 + 0.12 * (k % 3));
    // Lo que se aleja del tronco y la altura en cada punto.
    const bent = (t: number) => (t < 0.5 ? [r * 0.62 * t * 2, start + (knee - start) * t * 2] : [r * (0.62 + 0.38 * (t * 2 - 1)), knee * (2 - t * 2)]);
    const arc = (t: number) => [r * (1 - (1 - t) ** 1.7), start + (knee - start) * t - knee * t ** 3];
    const radius = (t: number) => (thick / 2) * (1 - 0.4 * t);
    const place = ([out, y]: number[]): Rgb => [Math.cos(a) * out, y, Math.sin(a) * out];
    return tube(scene, (t) => ({ at: place(arc(t)), radius: radius(t) }), 4, 4, a, color, (t) => 1.05 - 0.4 * t, (t, angle) => {
      const [x, y, z] = place(bent(t));
      const [u, v] = [Math.cos(angle) * radius(t), Math.sin(angle) * radius(t)];
      return { at: [x + Math.cos(a) * u - Math.sin(a) * v, y, z + Math.sin(a) * u + Math.cos(a) * v] };
    });
  });
}

export function mangrove(scene: Scene, far: Silhouette, close = false): Mesh {
  const root: Rgb = [0.44, 0.33, 0.26];
  return build(close ? 'mangrove-close' : 'mangrove', [
    ...(close
      ? [closeTrunk(scene, 0.7, 0.1, { rows: 3, flare: 0, bend: 0.02 }), ...closeStilts(scene, 8, 0.52, 0.52, 0.055, root)]
      : [trunk(scene, 0.7, 0.1), ...stilts(scene, 8, 0.52, 0.52, 0.055, root, [0, 0.5, 0])]),
    crown(scene, 0.52, 0.5, [0, 0.86, 0], [0.12, 0.26, 0.12], far),
    sprigs(scene, 34, [0, 0.86, 0], [0.56, 0.3, 0.56], 0.42, [0.2, 0.46, 0.21], far),
  ]);
}

/** Octaedro: a este tamaño no se distingue de una bola, y son 8 triángulos en vez de 20. */
function bead(scene: Scene, r: number): Mesh {
  const data = new VertexData();
  data.positions = [r, 0, 0, -r, 0, 0, 0, r, 0, 0, -r, 0, 0, 0, r, 0, 0, -r];
  data.indices = [2, 0, 4, 2, 4, 1, 2, 1, 5, 2, 5, 0, 3, 4, 0, 3, 1, 4, 3, 5, 1, 3, 0, 5];
  data.normals = data.positions.map((v) => v / r);
  data.uvs = new Array(12).fill(0);
  const mesh = new Mesh('bead', scene);
  data.applyToMesh(mesh);
  return mesh;
}

/** Puntos de color repartidos por la copa: fruta. */
function fruit(scene: Scene, count: number, at: Rgb, radius: Rgb, size: number, color: Rgb): Piece[] {
  return Array.from({ length: count }, (_, k) => {
    const y = 0.55 - (k + 0.5) * (1.25 / count);
    const r = Math.sqrt(1 - y * y);
    const mesh = bead(scene, size);
    mesh.position.set(at[0] + Math.cos(k * 2.39996) * r * radius[0], at[1] + y * radius[1], at[2] + Math.sin(k * 2.39996) * r * radius[2]);
    return { mesh, color, part: Part.Solid, far: () => ({ at }) };
  });
}

export function fig(scene: Scene, far: Silhouette, close = false): Mesh {
  const wood: Rgb = [0.47, 0.41, 0.34];
  // Raíces que bajan de las ramas y se hacen troncos.
  const props = Array.from({ length: 7 }, (_, k) => {
    const [c, s] = [Math.cos(k * 2.39996), Math.sin(k * 2.39996)];
    const r = 0.3 + 0.07 * k;
    const [foot, top, thick]: [Rgb, Rgb, number] = [[c * r, 0, s * r], [c * r * 0.9, 1.1, s * r * 0.9], 0.05 + 0.02 * (k % 3)];
    return close ? closeLimb(scene, foot, top, thick, 0.07, wood, 5, 2, 0) : limb(scene, foot, top, thick, 0.07, wood, [0, 1.1, 0]);
  });
  return build(close ? 'fig-close' : 'fig', [
    close ? closeTrunk(scene, 0.9, 0.34, { rows: 6, flare: 0.9, lobes: 0.6, bend: 0.03 }) : trunk(scene, 0.9, 0.34),
    ...props,
    crown(scene, 0.86, 0.44, [0, 1.12, 0], [0.13, 0.25, 0.1], far),
    sprigs(scene, 54, [0, 1.12, 0], [0.9, 0.42, 0.9], 0.6, [0.24, 0.45, 0.17], far),
    ...fruit(scene, 26, [0, 1.12, 0], [1.02, 0.52, 1.02], 0.02, [0.85, 0.36, 0.1]),
  ]);
}

/** Raíz delgada que baja enroscada al tronco hasta el suelo. De lejos se recoge dentro de él. */
function twine(scene: Scene, height: number, diameter: number, start: number, turns: number, color: Rgb): Piece {
  const spine: Spine = (t) => {
    const a = start + turns * t * Math.PI * 2;
    const r = (diameter / 2) * (1.15 - 0.4 * t + 1.1 * (1 - t) ** 5);
    return { at: [Math.cos(a) * r, height * t, Math.sin(a) * r], radius: 0.022 * (1 - 0.4 * t) };
  };
  return tube(scene, spine, 3, 5, start, color, (t) => 0.9 + 0.3 * t, (t) => ({ at: [0, height * t, 0] }));
}

export function rata(scene: Scene, far: Silhouette, close = false): Mesh {
  const [fork, tip]: Rgb[] = [[0, 0.35, 0], [0.3, 0.85, 0.1]];
  return build(close ? 'rata-close' : 'rata', [
    ...(close
      ? [
        closeTrunk(scene, 0.7, 0.13, { rows: 5, flare: 0.6, bend: 0.03 }),
        closeLimb(scene, fork, tip, 0.08, 0.05, BARK, 5, 2, 0.04),
        ...boughs(scene, 2, 0.4, 0.85, -0.3, 0.06),
        // Nace sobre otro árbol y echa raíces hasta el suelo.
        ...[0.4, 3.4].map((a) => twine(scene, 0.62, 0.13, a, 0.6, [0.5, 0.4, 0.3])),
      ]
      : [trunk(scene, 0.7, 0.13), limb(scene, fork, tip, 0.08, 0.05, BARK, [0, 0.9, 0])]),
    crown(scene, 0.48, 0.74, [0, 0.95, 0], [0.24, 0.3, 0.18], far),
    sprigs(scene, 28, [0, 0.95, 0], [0.5, 0.4, 0.5], 0.44, [0.36, 0.46, 0.27], far),
    sprigs(scene, 15, [0, 1, 0], [0.57, 0.45, 0.57], 0.21, [0.86, 0.13, 0.09], far),
  ]);
}

/** Contrafuertes: tablas que salen del pie del tronco. De lejos se recogen dentro de él. */
export function buttresses(scene: Scene, count: number, height: number, reach: number, color: Rgb): Piece {
  const positions: number[] = [];
  const indices: number[] = [];
  const shade: number[] = [];
  for (let k = 0; k < count; k++) {
    const a = k * 2.39996 + 0.7;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [tall, long] = [height * (0.75 + 0.25 * (k % 2)), reach * (0.8 + 0.2 * (k % 3) / 2)];
    // Filo cóncavo, de arriba del tronco al suelo, y dos caras que se abren hacia él.
    const edge = [[0.05, tall], [0.13, tall * 0.62], [long * 0.62, tall * 0.26], [long, 0]];
    for (const side of [-1, 1]) {
      const base = positions.length / 3;
      edge.forEach(([r, y], i) => {
        const w = side * 0.028 * (1 - i / 3);
        positions.push(c * r, y, s * r, c * r * 0.5 - s * w, 0, s * r * 0.5 + c * w);
        shade.push(1.05, 0.65);
        if (i === 0) return;
        // Las caras van en espejo: en una se invierte el orden para que su normal mire hacia fuera.
        const [a, b, d, e] = [0, 1, 2, 3].map((v) => base + i * 2 - 2 + v);
        indices.push(...(side > 0 ? [a, d, b, d, e, b] : [a, b, d, d, b, e]));
      });
    }
  }
  const data = new VertexData();
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  Object.assign(data, { positions, normals, indices, uvs: new Array((positions.length / 3) * 2).fill(0) });
  const mesh = new Mesh('buttresses', scene);
  data.applyToMesh(mesh);
  return { mesh, color, part: Part.Bark, shade: Float32Array.from(shade), far: ([, y]) => ({ at: [0, y, 0] }), range: CLOSE_RANGE };
}

export function emergent(scene: Scene, far: Silhouette, close = false): Mesh {
  const limbs: [Rgb, Rgb][] = [[[0, 1.2, 0], [0.4, 1.72, 0.1]], [[0, 1.3, 0], [-0.3, 1.75, -0.28]]];
  return build(close ? 'emergent-close' : 'emergent', [
    ...(close
      ? [closeTrunk(scene, 1.6, 0.15, { rows: 5, flare: 0.5, bend: 0.025 }), buttresses(scene, 5, 0.6, 0.38, BARK), ...limbs.map(([a, b]) => closeLimb(scene, a, b, 0.08, 0.05, BARK, 5, 2, 0.05))]
      : [trunk(scene, 1.6, 0.15), ...limbs.map(([a, b]) => limb(scene, a, b, 0.08, 0.05, BARK, [0, 1.8, 0]))]),
    crown(scene, 0.52, 0.55, [0, 1.85, 0], [0.22, 0.34, 0.12], far),
    sprigs(scene, 22, [0, 1.98, 0], [0.42, 0.28, 0.42], 0.5, [0.44, 0.62, 0.22], far),
    sprigs(scene, 12, [0.42, 1.8, 0.1], [0.3, 0.2, 0.3], 0.42, [0.4, 0.58, 0.2], far),
    sprigs(scene, 12, [-0.34, 1.76, -0.3], [0.3, 0.2, 0.3], 0.42, [0.38, 0.55, 0.2], far),
  ]);
}

export function acacia(scene: Scene, far: Silhouette, close = false): Mesh {
  return build(close ? 'acacia-close' : 'acacia', [
    // Se abre pronto en ramas largas, como un paraguas.
    ...(close ? [closeTrunk(scene, 0.75, 0.12, { rows: 5, flare: 0.6, bend: 0.05 }), ...boughs(scene, 5, 0.3, 0.82, 0.42, 0.065)] : [trunk(scene, 0.75, 0.12)]),
    crown(scene, 0.5, 0.32, [-0.08, 0.85, 0], [0.34, 0.37, 0.18], far),
    sprigs(scene, 24, [-0.08, 0.86, 0], [0.54, 0.17, 0.54], 0.46, [0.54, 0.58, 0.28], far),
    sprigs(scene, 12, [0.3, 1.04, 0.12], [0.32, 0.12, 0.32], 0.4, [0.58, 0.62, 0.3], far),
  ]);
}

function cone(scene: Scene, y: number, height: number, diameter: number, color: Rgb, to?: Silhouette): Silhouette {
  const mesh = CreateCylinder('cone', { height, diameterBottom: diameter, diameterTop: 0, tessellation: 7 }, scene);
  mesh.position.y = y;
  const [bottom, top] = [y - height / 2, y + height / 2];
  return {
    ...leafy(mesh, color),
    far: to && ((at) => settle(to, to.onto(at))),
    onto: ([px, py, pz]) => {
      const r = Math.hypot(px, pz);
      // Las faldas de abajo bajan hasta el borde del cono lejano.
      const h = py < bottom + 0.2 ? bottom : Math.min(py, top);
      const f = r < 1e-3 ? 0 : ((diameter / 2) * (top - h)) / height / r;
      return [px * f, h, pz * f];
    },
  };
}

/** Pisos de ramas caídas alrededor del tronco: [altura, largo, cuántas]. */
function branches(scene: Scene, tiers: [number, number, number][], color: Rgb, to: Silhouette): Piece {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const shade: number[] = [];
  const centers: Rgb[] = [];
  tiers.forEach(([y, length, count], tier) => {
    for (let k = 0; k < count; k++) {
      const a = ((k + tier * 0.5) / count) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const base = positions.length / 3;
      centers.push([c * length * 0.5, y, s * length * 0.5]);
      for (const [r, h, v] of [[0.03, 0.05, 0.12], [length, -0.32 * length, 1]]) {
        for (const side of [-1, 0, 1]) {
          const w = length * 0.42 * side;
          positions.push(c * r - s * w, y + h - Math.abs(w) * 0.35, s * r + c * w);
          const n = new Vector3(c * 0.6 - s * side * 0.35, 0.75, s * 0.6 + c * side * 0.35).normalize();
          normals.push(n.x, n.y, n.z);
          uvs.push((side + 1) / 2, v);
          shade.push((0.62 + 0.5 * v) * (0.85 + 0.08 * tier));
        }
      }
      indices.push(base, base + 1, base + 3, base + 1, base + 4, base + 3, base + 1, base + 2, base + 4, base + 2, base + 5, base + 4);
    }
  });
  const data = new VertexData();
  Object.assign(data, { positions, normals, uvs, indices });
  const mesh = new Mesh('branches', scene);
  data.applyToMesh(mesh);
  return {
    mesh, color, part: Part.Frond, shade: Float32Array.from(shade),
    far: (_, i) => settle(to, to.onto(centers[Math.floor(i / 6)])),
  };
}

export function conifer(scene: Scene, far: Silhouette, close = false): Mesh {
  // Ramas que sostienen el primer piso y piñas en las puntas de los demás.
  const spokes = Array.from({ length: close ? 7 : 0 }, (_, k) => {
    const a = (k / 7) * Math.PI * 2;
    return tube(scene, (t) => ({ at: [Math.cos(a) * 0.42 * t, 0.5 - 0.13 * t * t, Math.sin(a) * 0.42 * t], radius: 0.016 * (1 - 0.6 * t) }), 3, 1, a, BARK, () => 0.9, () => ({ at: [0, 0.5, 0] }));
  });
  const tips = [[0.78, 0.36, 0.2], [0.8, 0.36, 2.5], [1.04, 0.29, 4.3]].map(([y, r, a]): Rgb => [Math.cos(a) * r, y - 0.13, Math.sin(a) * r]);
  return build(close ? 'conifer-close' : 'conifer', [
    // El cono lejano llega al suelo: el tronco se encoge dentro.
    ...(close
      ? [closeTrunk(scene, 0.6, 0.14, { rows: 4, flare: 0.8, bend: 0 }), ...spokes, ...nuts(scene, tips, 0.03, [0.45, 0.3, 0.17], [0, 0.9, 0])]
      : [{ ...trunk(scene, 0.6, 0.14), far: () => ({ at: [0, 0.3, 0] as Rgb }) }]),
    // Relleno oscuro para que no se transparente entre las ramas.
    cone(scene, 1, 1.4, 0.5, [0.12, 0.22, 0.15], far),
    branches(scene, [[0.5, 0.56, 7], [0.76, 0.48, 7], [1.02, 0.39, 6], [1.27, 0.29, 5], [1.5, 0.19, 4]], [0.24, 0.43, 0.27], far),
  ]);
}

function bush(scene: Scene): Mesh {
  return sprout(build('bush', [sprigs(scene, 8, [0, 0.4, 0], [0.5, 0.4, 0.5], 1.1, [1.1, 1.1, 1.1])]));
}

function rock(scene: Scene): Mesh {
  const mesh = CreateIcoSphere('rock', { radius: 1, subdivisions: 2, flat: false }, scene);
  const p = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  // Más oscura por la base, donde toca el suelo.
  const shade = Float32Array.from({ length: p.length / 3 }, (_, i) => 0.72 + 0.4 * Math.min(1, Math.max(0, p[i * 3 + 1] + 0.3)));
  return sprout(build('rock', [{ mesh, color: [0.54, 0.52, 0.48], part: Part.Stone, shade }]));
}

function grass(scene: Scene): Mesh {
  // Mata de briznas: triángulos sueltos con la normal hacia arriba, para que tomen la luz del suelo.
  const positions: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = k * 2.4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const r = 0.15 + 0.08 * k;
    const lean = r + 0.35;
    const b = positions.length / 3;
    positions.push(c * r - s * 0.1, 0, s * r + c * 0.1, c * r + s * 0.1, 0, s * r - c * 0.1, c * lean, 1.1 - 0.09 * k, s * lean);
    indices.push(b, b + 1, b + 2);
  }
  const mesh = foliage(scene, 'grass', positions, indices);
  const colors = new Float32Array((positions.length / 3) * 4);
  // Base oscura y puntas claras.
  for (let v = 0; v < positions.length / 3; v++) colors.fill(v % 3 === 2 ? 1.25 : 0.6, v * 4, v * 4 + 3), (colors[v * 4 + 3] = Part.Blade);
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
  return sprout(mesh);
}

/** Taro: hojas grandes en forma de corazón, cada una en su tallo. */
function taro(scene: Scene): Mesh {
  // Medio contorno de la hoja: [a lo ancho, a lo largo].
  const outline = [[0, -0.02], [0.17, -0.16], [0.28, 0.02], [0.2, 0.26], [0, 0.52], [-0.2, 0.26], [-0.28, 0.02], [-0.17, -0.16]];
  const positions: number[] = [];
  const indices: number[] = [];
  const colors: number[] = [];
  const LEAVES = 7;
  for (let k = 0; k < LEAVES; k++) {
    const a = k * 2.4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const reach = 0.12 + 0.06 * k;
    const height = 1.15 - 0.1 * k;
    const point = (across: number, along: number, y: number, shade: number) => {
      positions.push(c * along - s * across, y, s * along + c * across);
      colors.push(shade, shade, shade, Part.Blade);
      return positions.length / 3 - 1;
    };
    const stem = [point(-0.03, 0, 0, 0.55), point(0.03, 0, 0, 0.55), point(0, reach, height, 0.8)];
    indices.push(...stem);
    // El nervio más claro y los bordes caídos.
    const rib = point(0, reach + 0.12, height + 0.02, 1.4);
    const rim = outline.map(([u, v]) => point(u, reach + v * 0.95, height - 0.12 * Math.abs(u) - Math.max(0, v) * 0.55, 0.85 + 0.03 * k));
    rim.forEach((v, i) => indices.push(rib, v, rim[(i + 1) % rim.length]));
  }
  const mesh = foliage(scene, 'taro', positions, indices);
  mesh.setVerticesData(VertexBuffer.ColorKind, new Float32Array(colors));
  return sprout(mesh);
}

/** Láminas sueltas, iluminadas como si miraran al cielo. */
function foliage(scene: Scene, name: string, positions: number[], indices: number[]): Mesh {
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
  data.uvs = new Float32Array((positions.length / 3) * 2);
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}

/** Hojas de una palma simple. */
export const FEW_FRONDS = 5;
const PALM_HEIGHT = 1.5;
const PALM_WOOD: Rgb = [0.5, 0.42, 0.32];
/** Cuánto se vence el tronco a cada altura. */
const lean = (y: number) => 0.24 * (y / PALM_HEIGHT) ** 2;

/**
 * Corona de hojas en arco. `ribs`: distancia, altura y media anchura de cada tramo; `droop`: cuánto cuelgan las viejas.
 * `ribbon`: hojas tan estrechas que, en la planta simple, sobra el nervio.
 */
function rosette(scene: Scene, fronds: number, at: Rgb, ribs: [number, number, number][], droop: number, color: Rgb, part = Part.Frond, ribbon = false): Piece {
  // La mínima tiene las hojas de la simple, planas y sin el segundo tramo.
  const remote = fronds === 0;
  const leaves = remote ? FEW_FRONDS : fronds;
  const rows = remote ? [0, 2, 3] : ribs.map((_, k) => k);
  const simple = fronds === FEW_FRONDS || remote;
  const sides = remote || (ribbon && simple) ? [-1, 1] : [-1, 0, 1];
  /** `flat`: con el nervio y el segundo tramo donde los deja la mínima; `even`: solo con el nervio a ras. */
  const spread = (angle: (k: number) => number, level: (k: number) => number, flat = false, even = flat) => {
    const positions: number[] = [];
    const normals: number[] = [];
    const rib = (k: number, row: number) => {
      const [r, h, w] = ribs[row];
      return [r, at[1] + h - level(k) * r * r - w * 0.45, w];
    };
    for (let k = 0; k < leaves; k++) {
      const [c, s] = [Math.cos(angle(k)), Math.sin(angle(k))];
      for (const row of rows) {
        let [r, y, w] = rib(k, row);
        if (flat && row === 1) {
          const [a, b] = [rib(k, 0), rib(k, 2)];
          const t = (r - a[0]) / (b[0] - a[0]);
          [r, y, w] = a.map((v, i) => v + (b[i] - v) * t);
        }
        for (const side of sides) {
          // Las hojas viejas cuelgan más, y los bordes más que el nervio.
          positions.push(at[0] + c * r - s * w * side, y + (side === 0 && !even ? w * 0.45 : 0), at[2] + s * r + c * w * side);
          const n = new Vector3(c * (0.25 + 0.4 * r) - s * side * 0.35, 0.9, s * (0.25 + 0.4 * r) + c * side * 0.35).normalize();
          normals.push(n.x, n.y, n.z);
        }
      }
    }
    return { positions, normals };
  };
  const indices: number[] = [];
  const uvs: number[] = [];
  const shade: number[] = [];
  for (let k = 0; k < leaves; k++) {
    rows.forEach((row, i) => {
      sides.forEach((side, j) => {
        uvs.push((side + 1) / 2, row / (ribs.length - 1));
        shade.push((0.7 + 0.13 * row) * (0.88 + 0.08 * (k % 4)));
        const v = (k * rows.length + i) * sides.length + j;
        if (i < rows.length - 1 && j < sides.length - 1) indices.push(v, v + 1, v + sides.length, v + 1, v + sides.length + 1, v + sides.length);
      });
    });
  }
  const near = spread((k) => (k / leaves) * Math.PI * 2, (k) => (simple ? droop : (k % 3) * droop));
  // De lejos, las hojas de más se pliegan sobre las de la planta simple; las de la simple, en las de la mínima.
  const folded = simple ? spread((k) => (k / leaves) * Math.PI * 2, () => droop, true) : spread((k) => (Math.floor((k * FEW_FRONDS) / fronds) / FEW_FRONDS) * Math.PI * 2, () => droop, false, ribbon);
  const data = new VertexData();
  Object.assign(data, { positions: near.positions, normals: near.normals, uvs, indices });
  const mesh = new Mesh('fronds', scene);
  data.applyToMesh(mesh);
  return {
    mesh, color, part, shade: Float32Array.from(shade),
    far: remote ? undefined : (_, i) => ({ at: vertexAt(folded.positions, i), normal: vertexAt(folded.normals, i) }),
  };
}

/** Distancia a la que una planta de hojas en corona termina de tomar la forma del modelo siguiente. */
const rangeOf = (fronds: number) => (fronds > FEW_FRONDS ? FULL_RANGE : REMOTE_RANGE);

/** Hoja nueva de helecho, aún enrollada: sube y se cierra en espiral. De lejos se recoge en el tronco. */
function crozier(scene: Scene, base: Rgb, angle: number, height: number): Piece {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const curl = height * 0.24;
  const spine: Spine = (t) => {
    // Un tramo de tallo; el resto, vuelta y cuarto cada vez más cerrada.
    const wound = Math.max(0, (t - 0.23) / 0.77);
    const r = curl * (1 - 0.65 * wound);
    const turned = wound * 2.5 * Math.PI;
    const stem = Math.min(1, t / 0.23);
    const out = height * 0.25 * stem * stem + (wound > 0 ? curl - Math.cos(turned) * r : 0);
    const y = (height - curl) * stem + (wound > 0 ? Math.sin(turned) * r : 0);
    return { at: [base[0] + c * out, base[1] + y, base[2] + s * out], radius: 0.026 * (1 - 0.45 * t) };
  };
  return { ...tube(scene, spine, 3, 9, angle, [0.46, 0.56, 0.2], (t) => 0.75 + 0.45 * t, () => ({ at: base })), part: Part.Crown };
}

export function fern(scene: Scene, fronds: number, close = false): Mesh {
  const wood: Rgb = [0.24, 0.17, 0.12];
  return build(close ? 'fern-close' : 'fern', [
    ...(close
      ? [closeTrunk(scene, 0.95, 0.13, { rows: 5, flare: 0.6, bend: 0.015, taper: 0.08 / 0.13, color: wood }), ...[0.6, 3.5].map((a, k) => crozier(scene, [0, 0.93, 0], a, 0.38 - 0.08 * k))]
      : [limb(scene, [0, 0, 0], [0, 0.95, 0], 0.13, 0.08, wood)]),
    rosette(scene, fronds, [0, 0.94, 0], [[0.02, 0, 0.07], [0.32, 0.17, 0.2], [0.68, 0.12, 0.2], [0.94, -0.12, 0.08]], 0.22, [0.36, 0.6, 0.2]),
  ], rangeOf(fronds));
}

/** Frutos que solo se ven de cerca: de lejos se recogen en `into`. */
const nuts = (scene: Scene, spots: Rgb[], size: number, color: Rgb, into: Rgb): Piece[] =>
  spots.map((at) => ({ ...leafy(blob(scene, size, 1.15, at), color), far: () => ({ at: into }), range: CLOSE_RANGE }));

export function pandanus(scene: Scene, fronds: number, close = false): Mesh {
  const wood: Rgb = [0.5, 0.43, 0.34];
  const heads: Rgb[] = [[0.3, 1, 0.06], [-0.24, 0.88, 0.22], [-0.04, 1.14, -0.28]];
  const fork: Rgb = [0, 0.6, 0];
  return build(close ? 'pandanus-close' : 'pandanus', [
    ...(close
      ? [
        closeTrunk(scene, 0.6, 0.11, { from: 0.12, rows: 2, flare: 0, bend: 0, taper: 0.09 / 0.11, color: wood }),
        ...closeStilts(scene, 5, 0.26, 0.36, 0.05, wood),
        ...heads.map((at) => closeLimb(scene, fork, at, 0.08, 0.06, wood, 6, 2, 0.04)),
        // La piña, naranja, cuelga entre las hojas.
        ...nuts(scene, [[0.37, 0.88, 0.08]], 0.075, [0.88, 0.46, 0.14], heads[0]),
      ]
      : [
        limb(scene, [0, 0.12, 0], fork, 0.11, 0.09, wood),
        // Las raíces, como las del mangle, solo se ven de cerca.
        ...(fronds > FEW_FRONDS ? stilts(scene, 5, 0.26, 0.36, 0.05, wood, [0, 0.3, 0]) : []),
        ...(fronds === 0 ? [] : heads.map((at) => limb(scene, fork, at, 0.08, 0.06, wood))),
      ]),
    // Hojas largas como cintas, sin foliolos.
    ...heads.map((at) => rosette(scene, fronds, at, [[0.02, 0, 0.045], [0.2, 0.2, 0.05], [0.42, 0.14, 0.04], [0.58, -0.14, 0.008]], 0.5, [0.38, 0.52, 0.27], Part.Crown, true)),
  ], rangeOf(fronds));
}

/** Tronco de la palmera, de cuatro caras o menos. */
function palmStem(scene: Scene, bare: boolean): Piece {
  const mesh = CreateCylinder('trunk', { height: PALM_HEIGHT, diameterBottom: 0.13, diameterTop: 0.07, tessellation: bare ? 3 : 4, subdivisions: bare ? 1 : 3, cap: Mesh.NO_CAP }, scene);
  const p = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < p.length; i += 3) {
    p[i + 1] += PALM_HEIGHT / 2;
    p[i] += lean(p[i + 1]);
  }
  mesh.setVerticesData(VertexBuffer.PositionKind, p);
  return { mesh, color: PALM_WOOD, part: Part.Solid };
}

export function palm(scene: Scene, fronds: number, close = false): Mesh {
  const top: Rgb = [lean(PALM_HEIGHT), PALM_HEIGHT, 0];
  const cluster = [0.3, 2.4, 4.5].map((a, k): Rgb => [top[0] + 0.085 * Math.cos(a), top[1] - 0.05 - 0.035 * (k % 2), 0.085 * Math.sin(a)]);
  return build(close ? 'palm-close' : 'palm', [
    ...(close
      ? [
        { ...closeTrunk(scene, PALM_HEIGHT, 0.13, { rows: 8, flare: 0.7, lobes: 0, bend: 0.01, taper: 0.07 / 0.13, color: PALM_WOOD, lean }), part: Part.Rings },
        ...nuts(scene, cluster, 0.05, [0.32, 0.36, 0.13], top),
      ]
      : [palmStem(scene, fronds === 0)]),
    rosette(scene, fronds, top, [[0.02, 0, 0.1], [0.38, 0.2, 0.16], [0.8, 0.08, 0.16], [1.14, -0.32, 0.1]], 0.2, [0.36, 0.53, 0.2]),
  ], rangeOf(fronds));
}
