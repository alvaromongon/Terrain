import '@babylonjs/core/Meshes/thinInstanceMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { riverDistance } from '../gen/hydrology';
import { Tree, TREE_STRIDE, type Island } from '../gen/island';
import { createRng } from '../gen/random';
import { CHUNK, chunkVisible, DetailedGround } from './chunks';
import { createFoliageMaterial, Part } from './foliageMaterial';
import { elevation, toWorldX, toWorldZ, WORLD } from './space';

type Rgb = [number, number, number];
/** Altura aproximada del árbol más grande. */
const TALLEST = 1.5;
const BARK: Rgb = [0.42, 0.32, 0.23];

/** Distancia hasta la que se ven árboles completos, y hasta la que aparece el sotobosque. */
const FULL_RANGE = 22;
const UNDERGROWTH_RANGE = 14;

const enum Plant {
  Grass,
  Bush,
  Rock,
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
  cx: number;
  cy: number;
  x: number;
  y: number;
  z: number;
  /** Esfera que lo contiene, copas incluidas. */
  center: Vector3;
  reach: number;
  visible: boolean;
  /** Por especie. */
  trees: Batch[];
  undergrowth: Batch[] | null;
  /** 0 árboles simples, 1 completos, 2 con sotobosque. */
  detail: number;
}

/** Márgenes para entrar y salir de la vista: anticipan el giro y evitan rehacer la lista a cada paso. */
const ENTER_MARGIN = 3;
const LEAVE_MARGIN = 10;

/** Vegetación por bloques; cada modelo es un solo draw call con todos los bloques a la vista que lo usan. */
export class Vegetation {
  private readonly plots: Plot[] = [];
  private readonly simple: Mesh[];
  private readonly full: Mesh[];
  private readonly undergrowth: Mesh[];
  private readonly material: StandardMaterial;
  private readonly ground: DetailedGround;
  private dirty = true;
  /** Qué bloques contiene ahora cada modelo, para no reenviar los que no cambian. */
  private readonly loaded = new Map<Mesh, string>();
  private dryness = 0;

  constructor(private readonly island: Island, scene: Scene) {
    this.ground = new DetailedGround(island);
    this.material = createFoliageMaterial(scene);
    this.full = [palm(scene, 7), broadleaf(scene), conifer(scene), acacia(scene)];
    this.simple = [
      palm(scene, 4),
      build('broadleaf-far', [crown(scene, 1, 0.68, 0.95, [0.04, 0.95, 0.03], [0.3, 0.5, 0.22])]),
      build('conifer-far', [cone(scene, 0.95, 1.5, 0.95, [0.24, 0.42, 0.28])]),
      build('acacia-far', [crown(scene, 1, 0.62, 0.42, [0, 0.75, 0], [0.52, 0.56, 0.27])]),
    ];
    this.undergrowth = [grass(scene), bush(scene), rock(scene)];
    for (const mesh of [...this.full, ...this.simple, ...this.undergrowth]) {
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
    let built = false;
    for (const plot of this.plots) {
      const margin = plot.reach + (plot.visible ? LEAVE_MARGIN : ENTER_MARGIN);
      const visible = !planes || planes.every((p) => p.dotCoordinate(plot.center) > -margin);
      if (visible !== plot.visible) {
        plot.visible = visible;
        this.dirty = true;
      }
      if (!visible) continue;
      const half = (CHUNK / this.island.size) * WORLD * 0.5;
      const dx = Math.max(Math.abs(eye.x - plot.x) - half, 0);
      const dz = Math.max(Math.abs(eye.z - plot.z) - half, 0);
      const distance = Math.hypot(dx, dz, Math.max(eye.y - plot.y, 0));
      const slack = (level: number) => (plot.detail >= level ? 1.15 : 1);
      let detail = distance < FULL_RANGE * slack(1) ? 1 : 0;
      if (distance < UNDERGROWTH_RANGE * slack(2)) {
        // Como mucho un bloque nuevo por fotograma, para no dar tirones.
        if (!plot.undergrowth && !built) {
          plot.undergrowth = this.growUndergrowth(plot.cx, plot.cy);
          built = true;
        }
        if (plot.undergrowth) detail = 2;
      }
      if (detail !== plot.detail) {
        plot.detail = detail;
        this.dirty = true;
      }
    }
    if (!this.dirty) return;
    this.dirty = false;
    const load = (meshes: Mesh[], wanted: (p: Plot) => boolean, batches: (p: Plot) => Batch[]) => {
      const plots = this.plots.filter((p) => p.visible && wanted(p));
      meshes.forEach((mesh, k) => {
        const used = plots.filter((p) => batches(p)[k].thirst.length > 0);
        const key = `${dryness}:${used.map((p) => `${p.cx},${p.cy}`).join(' ')}`;
        if (this.loaded.get(mesh) === key) return;
        this.loaded.set(mesh, key);
        fill(mesh, used.map((p) => batches(p)[k]), dryness);
      });
    };
    load(this.full, (p) => p.detail > 0, (p) => p.trees);
    load(this.simple, (p) => p.detail === 0, (p) => p.trees);
    load(this.undergrowth, (p) => p.detail === 2, (p) => p.undergrowth!);
  }

  dispose(): void {
    for (const mesh of [...this.full, ...this.simple, ...this.undergrowth]) mesh.dispose();
    this.material.dispose();
  }

  private plant(): void {
    const { trees, size: n } = this.island;
    const plots = new Map<number, BatchBuilder[]>();
    const side = Math.ceil(n / CHUNK);
    for (let t = 0; t < trees.length; t += TREE_STRIDE) {
      const [gx, gy, kind, scale, tint] = trees.subarray(t, t + TREE_STRIDE);
      const key = Math.floor(gy / CHUNK) * side + Math.floor(gx / CHUNK);
      if (!plots.has(key)) plots.set(key, [0, 1, 2, 3].map(() => new BatchBuilder()));
      const light = 0.8 + 0.4 * ((tint * 7) % 1);
      plots.get(key)![kind].add(
        toWorldX(gx, n), this.ground.at(gx, gy) - 0.05, toWorldZ(gy, n),
        tint * 40, scale * 0.62, 0.85 + 0.3 * tint,
        [light * (0.92 + 0.2 * tint), light, light * 0.95],
        // Palmeras y coníferas no pierden el verde.
        THIRST[this.island.biome[(gy | 0) * n + (gx | 0)]] * (kind === Tree.Palm || kind === Tree.Conifer ? 0.2 : 1),
      );
    }
    // También los bloques sin árboles pueden tener hierba y rocas.
    for (let cy = 0; cy < side; cy++) {
      for (let cx = 0; cx < side; cx++) {
        if (!chunkVisible(this.island, cx, cy)) continue;
        const [mx, my] = [(cx + 0.5) * CHUNK, (cy + 0.5) * CHUNK];
        // Altura mínima y máxima, para saber si asoma en pantalla.
        let [low, high] = [Infinity, 0];
        for (let y = cy * CHUNK; y <= Math.min(n - 1, (cy + 1) * CHUNK); y += 2) {
          for (let x = cx * CHUNK; x <= Math.min(n - 1, (cx + 1) * CHUNK); x += 2) {
            const h = Math.max(0, elevation(this.island.height[y * n + x]));
            low = Math.min(low, h);
            high = Math.max(high, h);
          }
        }
        const half = (CHUNK / n) * WORLD * 0.5;
        this.plots.push({
          center: new Vector3(toWorldX(mx, n), (low + high) / 2, toWorldZ(my, n)),
          reach: Math.hypot(half, half, (high - low) / 2) + TALLEST, visible: true,
          cx, cy, x: toWorldX(mx, n), y: Math.max(0, this.ground.base(Math.round(mx), Math.round(my))), z: toWorldZ(my, n),
          trees: plots.get(cy * side + cx)?.map((b) => b.finish()) ?? [EMPTY, EMPTY, EMPTY, EMPTY],
          undergrowth: null, detail: 0,
        });
      }
    }
  }

  private growUndergrowth(cx: number, cy: number): Batch[] {
    const { island, ground } = this;
    const n = island.size;
    const rng = createRng(island.seed ^ Math.imul(cy * 64 + cx + 1, 0x9e3779b1));
    const batches = [new BatchBuilder(), new BatchBuilder(), new BatchBuilder()];
    for (let k = 0; k < CHUNK * CHUNK * 3; k++) {
      const x = (cx + rng()) * CHUNK;
      const y = (cy + rng()) * CHUNK;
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
      const color: Rgb = kind === Plant.Rock ? [light, light, light] : mul(growth.tone, light);
      const scale = kind === Plant.Rock ? 0.05 + 0.2 * size * size * size : kind === Plant.Bush ? 0.1 + 0.13 * size : 0.09 + 0.08 * size;
      batches[kind].add(toWorldX(x, n), ground.at(x, y) - 0.01, toWorldZ(y, n), turn * 6.28, scale, 0.75 + 0.5 * tint, color,
        kind === Plant.Rock ? 0 : THIRST[island.biome[i]]);
    }
    return batches.map((b) => b.finish());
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
}

function build(name: string, pieces: Piece[]): Mesh {
  for (const { mesh, color, part, shade } of pieces) {
    // Las copas traen sus propias normales; lo demás va facetado.
    if (part === Part.Solid || part === Part.Blade) mesh.convertToFlatShadedMesh();
    const count = mesh.getTotalVertices();
    const colors = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) colors.set([...mul(color, shade?.[i] ?? 1), part], i * 4);
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
  }
  const mesh = Mesh.MergeMeshes(pieces.map((p) => p.mesh), true)!;
  mesh.name = name;
  return mesh;
}

function trunk(scene: Scene, height: number, diameter: number): Piece {
  const mesh = CreateCylinder('trunk', { height, diameterBottom: diameter, diameterTop: diameter * 0.6, tessellation: 4, cap: Mesh.NO_CAP }, scene);
  mesh.position.y = height / 2;
  return { mesh, color: BARK, part: Part.Solid };
}

function blob(scene: Scene, radius: number, flat: number, at: Rgb, subdivisions = 1): Mesh {
  const mesh = CreateIcoSphere('leaves', { radius, subdivisions }, scene);
  mesh.scaling.y = flat;
  mesh.position.set(...at);
  return mesh;
}

/**
 * Convierte una malla en follaje: normales desde el centro, para que la luz la envuelva sin
 * aristas, y más oscura por debajo, donde no llega el cielo.
 */
function leafy(mesh: Mesh, color: Rgb, lumps = 0): Piece {
  mesh.bakeCurrentTransformIntoVertices();
  const p = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const { minimum: lo, maximum: hi, center } = mesh.getBoundingInfo().boundingBox;
  const c = [center.x, lo.y + (hi.y - lo.y) * 0.35, center.z];
  const normals = new Float32Array(p.length);
  const shade = new Float32Array(p.length / 3);
  for (let i = 0; i < p.length; i += 3) {
    // Bultos según la posición, para que los vértices repetidos sigan juntos.
    const f = 1 + lumps * (Math.sin(p[i] * 9 + p[i + 1] * 4) + Math.sin(p[i + 2] * 8 - p[i + 1] * 6));
    for (let k = 0; k < 3; k++) p[i + k] = c[k] + (p[i + k] - c[k]) * f;
    const d = [p[i] - c[0], p[i + 1] - c[1] + 0.1, p[i + 2] - c[2]];
    const l = Math.hypot(...d) || 1;
    for (let k = 0; k < 3; k++) normals[i + k] = d[k] / l;
    shade[i / 3] = 0.62 + 0.55 * Math.min(1, Math.max(0, (p[i + 1] - lo.y) / (hi.y - lo.y)));
  }
  mesh.setVerticesData(VertexBuffer.PositionKind, p);
  mesh.setVerticesData(VertexBuffer.NormalKind, normals);
  return { mesh, color, part: Part.Crown, shade };
}

/** Láminas con ramilletes repartidas por un elipsoide: el follaje que se ve de cerca. */
function sprigs(scene: Scene, count: number, at: Rgb, radius: Rgb, size: number, color: Rgb, droop = 0): Piece {
  const rng = createRng(count * 31 + Math.round(at[1] * 100));
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const shade: number[] = [];
  for (let k = 0; k < count; k++) {
    // Espiral de Fibonacci: reparto parejo, sin el polo de abajo, que no se ve.
    const y = 1 - (k + 0.5) * (1.7 / count);
    const r = Math.sqrt(1 - y * y);
    const a = k * 2.39996;
    const out = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    // Ni tangente a la copa (de canto desaparecería) ni al azar del todo.
    const face = out.scale(0.7).add(new Vector3(rng() - 0.5, rng() - 0.5 + droop, rng() - 0.5)).normalize();
    const side = Vector3.Cross(face, Math.abs(face.y) > 0.9 ? Vector3.Right() : Vector3.Up()).normalize();
    const up = Vector3.Cross(side, face);
    const [c, s] = [Math.cos(rng() * 6.28), Math.sin(rng() * 6.28)];
    const l = Math.hypot(c, s) || 1;
    const half = size * (0.85 + 0.3 * rng()) * 0.5;
    const tone = (0.66 + 0.24 * (y + 1)) * (0.88 + 0.24 * rng());
    const base = positions.length / 3;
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
  return { mesh, color, part: Part.Leaves, shade: Float32Array.from(shade) };
}

const crown = (scene: Scene, subdivisions: number, radius: number, flat: number, at: Rgb, color: Rgb): Piece =>
  leafy(blob(scene, radius, flat, at, subdivisions), color, subdivisions > 1 ? 0.11 : 0);

function broadleaf(scene: Scene): Mesh {
  return build('broadleaf', [
    trunk(scene, 0.7, 0.16),
    crown(scene, 1, 0.58, 0.9, [0.02, 1.1, 0], [0.2, 0.34, 0.15]),
    sprigs(scene, 36, [0.02, 1.1, 0], [0.6, 0.54, 0.6], 0.6, [0.32, 0.53, 0.23]),
  ]);
}

function acacia(scene: Scene): Mesh {
  return build('acacia', [
    trunk(scene, 0.75, 0.12),
    crown(scene, 1, 0.5, 0.32, [-0.08, 0.85, 0], [0.34, 0.37, 0.18]),
    sprigs(scene, 24, [-0.08, 0.86, 0], [0.54, 0.17, 0.54], 0.46, [0.54, 0.58, 0.28]),
    sprigs(scene, 12, [0.3, 1.04, 0.12], [0.32, 0.12, 0.32], 0.4, [0.58, 0.62, 0.3]),
  ]);
}

function cone(scene: Scene, y: number, height: number, diameter: number, color: Rgb): Piece {
  const mesh = CreateCylinder('cone', { height, diameterBottom: diameter, diameterTop: 0, tessellation: 7 }, scene);
  mesh.position.y = y;
  return leafy(mesh, color);
}

function conifer(scene: Scene): Mesh {
  return build('conifer', [
    trunk(scene, 0.5, 0.14),
    cone(scene, 0.68, 0.7, 1.0, [0.21, 0.37, 0.25]),
    cone(scene, 1.08, 0.65, 0.76, [0.24, 0.42, 0.28]),
    cone(scene, 1.45, 0.6, 0.5, [0.28, 0.48, 0.32]),
    sprigs(scene, 14, [0, 0.46, 0], [0.44, 0.1, 0.44], 0.34, [0.22, 0.4, 0.27], 0.5),
    sprigs(scene, 11, [0, 0.88, 0], [0.33, 0.1, 0.33], 0.3, [0.25, 0.44, 0.29], 0.5),
    sprigs(scene, 8, [0, 1.28, 0], [0.2, 0.1, 0.2], 0.25, [0.29, 0.5, 0.33], 0.5),
  ]);
}

function bush(scene: Scene): Mesh {
  return build('bush', [sprigs(scene, 8, [0, 0.4, 0], [0.5, 0.4, 0.5], 1.1, [1.1, 1.1, 1.1])]);
}

function rock(scene: Scene): Mesh {
  const mesh = blob(scene, 1, 0.65, [0, 0.2, 0]);
  const p = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < p.length; i += 3) {
    // Deforma según la posición, para que los vértices repetidos sigan juntos.
    const f = 1 + 0.22 * Math.sin(p[i] * 7 + p[i + 1] * 5) + 0.15 * Math.sin(p[i + 2] * 9);
    for (let k = 0; k < 3; k++) p[i + k] *= f;
  }
  mesh.setVerticesData(VertexBuffer.PositionKind, p);
  return build('rock', [{ mesh, color: [0.52, 0.48, 0.43], part: Part.Solid }]);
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
    indices.push(b, b + 1, b + 2, b, b + 2, b + 1);
  }
  const mesh = foliage(scene, 'grass', positions, indices);
  const colors = new Float32Array((positions.length / 3) * 4);
  // Base oscura y puntas claras.
  for (let v = 0; v < positions.length / 3; v++) colors.fill(v % 3 === 2 ? 1.25 : 0.6, v * 4, v * 4 + 3), (colors[v * 4 + 3] = Part.Blade);
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
  return mesh;
}

/** Láminas vistas por ambos lados, iluminadas como si miraran al cielo. */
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

function palm(scene: Scene, fronds: number): Mesh {
  // Cada hoja son dos cuadriláteros que caen desde la copa, con cara por ambos lados.
  const positions: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k < fronds; k++) {
    const a = (k / fronds) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const base = positions.length / 3;
    for (const [r, y, w] of [[0, 1.5, 0.05], [0.42, 1.62, 0.16], [0.85, 1.28, 0.03]]) {
      positions.push(c * r - s * w, y, s * r + c * w, c * r + s * w, y, s * r - c * w);
    }
    for (const q of [base, base + 2]) {
      indices.push(q, q + 1, q + 2, q + 1, q + 3, q + 2, q, q + 2, q + 1, q + 1, q + 2, q + 3);
    }
  }
  const leaves = foliage(scene, 'leaves', positions, indices);
  return build('palm', [trunk(scene, 1.5, 0.12), { mesh: leaves, color: [0.38, 0.56, 0.24], part: Part.Blade }]);
}
