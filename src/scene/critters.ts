import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { ECO_SCALE, type LifeState } from '../gen/ecosystem';
import { riverDistance } from '../gen/hydrology';
import { Biome } from '../gen/biomes';
import { Tree, TREE_STRIDE, type Island } from '../gen/island';
import { createRng, hash2 } from '../gen/random';
import { DetailedGround } from './chunks';
import type { LifeMap } from './lifeMap';
import { toWorldX, toWorldZ, WORLD } from './space';

type Rgb = readonly [number, number, number];

/** Sitio donde vive un animal pequeño. */
export interface Site {
  /** En celdas de la malla base. */
  x: number;
  y: number;
  /** Altura en la escena; la de los cangrejos la da el suelo. */
  height: number;
  /** Celda del ecosistema de la que vive. */
  home: number;
  /** De 0 a 1: el sitio se ocupa si queda vida para más que eso. */
  rank: number;
  /** Celda del árbol en el que se posa. */
  tree?: number;
  seed: number;
}

/** Un animal en un momento: dónde está, hacia dónde mira y si anda. */
interface Pose {
  x: number;
  y: number;
  z: number;
  turn: number;
  moving: boolean;
}

/** Triángulos sueltos con su color y cuánto se mueve cada vértice al andar. */
interface Body {
  positions: number[];
  colors: number[];
}

Effect.ShadersStore.critterVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec4 color;
attribute float who;
uniform mat4 viewProjection;
uniform vec4 spots[POOL];
uniform vec3 eye;
uniform vec4 habit;
uniform float time;
varying vec3 paint;
varying float shown;
void main() {
  vec4 spot = spots[int(who + 0.5)];
  // En w: rumbo, si anda (+10) y su tono (+20 por cada uno).
  float tone = floor(spot.w / 20.0);
  float rest = spot.w - tone * 20.0;
  float moving = step(9.0, rest);
  float turn = rest - moving * 10.0;
  vec3 p = position;
  p.y += moving * max(0.0, sin(time * 22.0 + color.a * 9.0)) * 0.25 * step(0.01, color.a);
  float c = cos(turn), s = sin(turn);
  p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s) * habit.x;
  paint = color.rgb * mix(vec3(1.0), habit.z > 0.5 ? vec3(0.62, 0.60, 0.95) : vec3(0.95, 1.02, 0.86), tone);
  shown = 1.0 - smoothstep(habit.y * 0.75, habit.y, distance(eye, spot.xyz));
  gl_Position = shown > 0.0 ? viewProjection * vec4(spot.xyz + p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
Effect.ShadersStore.critterFragmentShader = `
precision highp float;
varying vec3 paint;
varying float shown;
void main() {
  // Aparecen a puntos: así no hay que ordenarlos ni cambian de tamaño.
  if (shown < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
  gl_FragColor = vec4(paint, 1.0);
}`;

/** Segundos entre dos búsquedas de los más cercanos. */
const SEARCH = 0.25;

/** Animales que solo se ven de cerca: se dibujan los más próximos a la cámara. */
class Swarm {
  readonly mesh: Mesh;
  private readonly spots: Float32Array;
  private readonly at: Float32Array;
  private near: Site[] = [];
  private wait = 0;
  private readonly eye = { x: 0, y: 0, z: 0 };

  constructor(
    name: string,
    readonly sites: Site[],
    private readonly look: { body: Body; pool: number; range: number; size: number; tinted: boolean },
    private readonly alive: (site: Site) => boolean,
    private readonly pose: (site: Site, time: number) => Pose,
    size: number,
    scene: Scene,
  ) {
    const { body, pool, range } = look;
    this.spots = new Float32Array(pool * 4);
    this.at = Float32Array.from(sites.flatMap((s) => [toWorldX(s.x, size), s.height, toWorldZ(s.y, size)]));
    const count = body.positions.length / 3;
    const data = new VertexData();
    data.positions = Array.from({ length: pool }, () => body.positions).flat();
    data.colors = Array.from({ length: pool }, () => body.colors).flat();
    data.indices = Array.from({ length: pool * count }, (_, i) => i);
    const mesh = (this.mesh = new Mesh(name, scene));
    data.applyToMesh(mesh);
    mesh.setVerticesData('who', Float32Array.from({ length: pool * count }, (_, i) => (i / count) | 0), false, 1);
    const material = new ShaderMaterial(name, scene, 'critter', {
      attributes: ['position', 'color', 'who'],
      uniforms: ['viewProjection', 'spots', 'eye', 'habit', 'time'],
      defines: [`#define POOL ${pool}`],
    });
    material.backFaceCulling = false;
    material.onBindObservable.add(() => {
      material.getEffect()
        .setFloatArray4('spots', this.spots)
        .setFloat3('eye', this.eye.x, this.eye.y, this.eye.z)
        .setFloat4('habit', look.size, range, look.tinted ? 1 : 0, 0)
        .setFloat('time', (performance.now() / 1000) % 3600);
    });
    mesh.material = material;
    mesh.isPickable = false;
    // El color lleva el movimiento en el alfa, no transparencia.
    mesh.hasVertexAlpha = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setEnabled(false);
  }

  /** Cuando cambia el ecosistema hay que volver a mirar quién queda. */
  refresh(): void {
    this.wait = 0;
  }

  update(dt: number, time: number, eye: Vector3): void {
    Object.assign(this.eye, { x: eye.x, y: eye.y, z: eye.z });
    const { sites, at, spots, look } = this;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = SEARCH;
      const reach = look.range * look.range;
      const found: [number, Site][] = [];
      for (let k = 0; k < sites.length; k++) {
        const d = (at[k * 3] - eye.x) ** 2 + (at[k * 3 + 1] - eye.y) ** 2 + (at[k * 3 + 2] - eye.z) ** 2;
        if (d < reach && this.alive(sites[k])) found.push([d, sites[k]]);
      }
      this.near = found.sort((a, b) => a[0] - b[0]).slice(0, look.pool).map(([, site]) => site);
      this.mesh.setEnabled(this.near.length > 0);
    }
    if (this.near.length === 0) return;
    for (let k = 0; k < look.pool; k++) {
      const site = this.near[k];
      if (!site) {
        spots.set([0, -1e4, 0, 0], k * 4);
        continue;
      }
      const { x, y, z, turn, moving } = this.pose(site, time);
      const angle = ((turn % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      spots.set([x, y, z, angle + (moving ? 10 : 0) + (site.seed % 3 === 0 ? 20 : 0)], k * 4);
    }
  }
}

/** Celdas que recorre un cangrejo alrededor de su madriguera. */
const STROLL = 0.8;

/** Madrigueras: bajo los árboles y en la arena, cerca del mar y fuera del agua. */
export function crabSites(island: Pick<Island, 'height' | 'biome' | 'riverField' | 'size' | 'seed'>, crabs: Float32Array): Site[] {
  const { height, biome, riverField, size: n, seed } = island;
  const m = n / ECO_SCALE;
  const rng = createRng(seed + 1931);
  const sites: Site[] = [];
  const dry = (x: number, y: number) => height[Math.round(y) * n + Math.round(x)] > 0.0005 && riverDistance(riverField, n, x, y) > 0.1;
  for (let i = 0; i < n * n; i++) {
    const [gx, gy] = [i % n, (i / n) | 0];
    if (height[i] <= 0.0005 || height[i] > 0.03 || gx < 3 || gy < 3 || gx > n - 4 || gy > n - 4) continue;
    // En la arena cuenta el bosque de al lado, del que salen.
    const [ex, ey] = [(gx / ECO_SCALE) | 0, (gy / ECO_SCALE) | 0];
    let home = ey * m + ex;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (crabs[(ey + dy) * m + ex + dx] > crabs[home]) home = (ey + dy) * m + ex + dx;
    if (crabs[home] < 0.15) continue;
    // Se ven sobre todo en la playa y entre las raíces del manglar.
    const crowd = biome[i] === Biome.Mangrove ? 0.4 : biome[i] === Biome.Beach ? 0.25 : 0.03;
    for (let k = crowd * crabs[home]; k > 0; k--) {
      const [chance, x, y, rank] = [rng(), gx + rng() - 0.5, gy + rng() - 0.5, rng()];
      if (chance > k) continue;
      const free = [0, 1, 2, 3, 4, 5].every((a) => dry(x + STROLL * Math.cos(a * 1.05), y + STROLL * Math.sin(a * 1.05)));
      if (free && dry(x, y)) sites.push({ x, y, height: 0, home, rank, seed: sites.length });
    }
  }
  return sites;
}

/** Alto de la copa de cada especie en la que se posan las palomas; las demás no les sirven de percha. */
const PERCH: Partial<Record<Tree, { top: number; share: number }>> = {
  [Tree.Broadleaf]: { top: 1.7, share: 0.008 },
  [Tree.Emergent]: { top: 2.32, share: 0.012 },
  // Van a por los higos.
  [Tree.Fig]: { top: 1.62, share: 0.12 },
  [Tree.Rata]: { top: 1.44, share: 0.012 },
};

/** Copas en las que hay una paloma posada. */
export function perchSites(island: Pick<Island, 'trees' | 'size'>, ground: (x: number, y: number) => number): Site[] {
  const { trees, size: n } = island;
  const sites: Site[] = [];
  for (let t = 0; t < trees.length; t += TREE_STRIDE) {
    const [x, y, kind, scale, tint] = trees.subarray(t, t + TREE_STRIDE);
    const perch = PERCH[kind as Tree];
    if (!perch || hash2(t, 211) > perch.share) continue;
    // Las mismas medidas con las que `Vegetation` planta el árbol.
    const height = ground(x, y) - 0.05 + perch.top * scale * 0.62 * (0.85 + 0.3 * tint);
    sites.push({
      x, y, height, rank: hash2(t, 223), seed: sites.length, tree: (y | 0) * n + (x | 0),
      home: (((y | 0) / ECO_SCALE) | 0) * (n / ECO_SCALE) + (((x | 0) / ECO_SCALE) | 0),
    });
  }
  return sites;
}

/** De dónde cuelgan los murciélagos en cada especie: puntos del árbol, bajo la copa, y parte de los árboles que ocupan. */
const ROOST: Partial<Record<Tree, { share: number; spots: readonly (readonly [x: number, y: number, z: number])[] }>> = {
  [Tree.Fig]: { share: 0.06, spots: Array.from({ length: 9 }, (_, k) => [1.06 * Math.cos(k * 0.7), 0.92 - 0.05 * (k % 3), 1.06 * Math.sin(k * 0.7)] as const) },
  // En las dos ramas altas.
  [Tree.Emergent]: { share: 0.025, spots: [[0.48, 1.46, 0.12], [0.66, 1.5, 0.22], [0.6, 1.48, -0.1], [0.36, 1.42, 0.3], [-0.36, 1.42, -0.3], [-0.54, 1.46, -0.36], [-0.3, 1.44, -0.52]] },
};

/** Dormideros: muchos murciélagos colgados de unos pocos árboles. */
export function roostSites(island: Pick<Island, 'trees' | 'size'>, ground: (x: number, y: number) => number): Site[] {
  const { trees, size: n } = island;
  const cell = WORLD / (n - 1);
  const sites: Site[] = [];
  for (let t = 0; t < trees.length; t += TREE_STRIDE) {
    const [x, y, kind, scale, tint] = trees.subarray(t, t + TREE_STRIDE);
    const roost = ROOST[kind as Tree];
    if (!roost || hash2(t, 227) > roost.share) continue;
    // El mismo giro y las mismas medidas con las que `Vegetation` planta el árbol.
    const [c, s, wide] = [Math.cos(tint * 40), Math.sin(tint * 40), scale * 0.62];
    const base = ground(x, y) - 0.05;
    for (const [px, py, pz] of roost.spots) {
      sites.push({
        x: x + ((c * px + s * pz) * wide) / cell, y: y - ((c * pz - s * px) * wide) / cell, height: base + py * wide * (0.85 + 0.3 * tint),
        rank: hash2(t, 229 + sites.length), seed: sites.length, tree: (y | 0) * n + (x | 0),
        home: (((y | 0) / ECO_SCALE) | 0) * (n / ECO_SCALE) + (((x | 0) / ECO_SCALE) | 0),
      });
    }
  }
  return sites;
}

/** Por dónde va un cangrejo, en celdas desde su madriguera: carreras cortas, de lado, y ratos quieto. */
export function crabWalk(seed: number, time: number): { x: number; y: number; turn: number; moving: boolean } {
  const pace = 2.5 + 3 * hash2(seed, 5);
  const beat = time / pace + 20 * hash2(seed, 7);
  const step = Math.floor(beat);
  const stop = (k: number) => {
    // La mitad de las veces no se mueve.
    const j = hash2(seed + k, 11) < 0.5 ? k - 1 : k;
    const [angle, far] = [hash2(seed, j * 3 + 13) * Math.PI * 2, STROLL * 0.9 * hash2(seed, j * 3 + 14)];
    return [Math.cos(angle) * far, Math.sin(angle) * far];
  };
  const [a, b] = [stop(step), stop(step + 1)];
  const gone = Math.min(1, (beat - step) * 3.5);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Anda de costado: mira en perpendicular a su camino.
  return {
    x: a[0] + (b[0] - a[0]) * gone, y: a[1] + (b[1] - a[1]) * gone,
    turn: long > 0.01 ? Math.atan2(-(b[1] - a[1]), b[0] - a[0]) : hash2(seed, 17) * 6.28, moving: gone < 1 && long > 0.01,
  };
}

/** Cangrejos de tierra, palomas posadas y murciélagos colgados: la vida que se ve al bajar a ras de suelo. */
export class Critters {
  private swarms: Swarm[] = [];
  private life: LifeState | null = null;
  private first: LifeState | null = null;
  private readonly ground: DetailedGround;

  constructor(private readonly island: Island, private readonly map: LifeMap, private readonly scene: Scene) {
    this.ground = new DetailedGround(island);
  }

  setLife(state: LifeState): void {
    this.life = state;
    if (!this.first) {
      this.first = state;
      this.settle(state);
    }
    for (const swarm of this.swarms) swarm.refresh();
  }

  update(dt: number, eye: Vector3): void {
    const time = performance.now() / 1000;
    for (const swarm of this.swarms) swarm.update(dt, time, eye);
  }

  dispose(): void {
    for (const swarm of this.swarms) swarm.mesh.dispose(false, true);
  }

  private settle(state: LifeState): void {
    const { island, ground, scene, map } = this;
    const n = island.size;
    const burrows = crabSites(island, state.crabs);
    for (const site of burrows) site.height = ground.at(site.x, site.y);
    const perches = perchSites(island, (x, y) => ground.at(x, y)).filter((s) => state.birds[s.home] > 0.3);
    const roosts = roostSites(island, (x, y) => ground.at(x, y)).filter((s) => state.bats[s.home] > 0.3);
    const left = (field: 'crabs' | 'birds' | 'bats', { home, rank }: Site) => this.life![field][home] > rank * this.first![field][home];
    this.swarms = [
      new Swarm('crabs', burrows, { body: CRAB, pool: 16, range: 13, size: 0.075, tinted: true }, (s) => left('crabs', s), (site, time) => {
        const { x, y, turn, moving } = crabWalk(site.seed, time);
        const [gx, gy] = [site.x + x, site.y + y];
        return { x: toWorldX(gx, n), y: ground.at(gx, gy) + 0.004, z: toWorldZ(gy, n), turn, moving };
      }, n, scene),
      new Swarm('perched', perches, { body: PIGEON, pool: 10, range: 20, size: 0.55, tinted: false }, (s) => left('birds', s) && map.standing(s.tree!), (site, time) => {
        // De vez en cuando se gira.
        const beat = Math.floor(time / 4 + site.seed * 0.37);
        return { x: toWorldX(site.x, n), y: site.height, z: toWorldZ(site.y, n), turn: 6.28 * hash2(site.seed, beat - (hash2(site.seed + beat, 3) < 0.6 ? beat % 5 : 0)), moving: false };
      }, n, scene),
      new Swarm('roosting', roosts, { body: ROOSTING_BAT, pool: 36, range: 20, size: 0.7, tinted: false }, (s) => left('bats', s) && map.standing(s.tree!), (site, time) =>
        // Se mecen con la brisa.
        ({ x: toWorldX(site.x, n), y: site.height, z: toWorldZ(site.y, n), turn: 6.28 * hash2(site.seed, 19) + 0.3 * Math.sin(time * 0.9 + site.seed), moving: false }),
      n, scene),
    ];
  }
}

type Point = readonly [number, number, number];
class Shape implements Body {
  readonly positions: number[] = [];
  readonly colors: number[] = [];

  /** Cada cara recibe más luz cuanto más mira al cielo. */
  face(color: Rgb, a: Point, b: Point, c: Point, move = 0): this {
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const light = 0.62 + 0.42 * (Math.abs(normal[1]) / (Math.hypot(...normal) || 1));
    for (const p of [a, b, c]) {
      this.positions.push(...p);
      this.colors.push(color[0] * light, color[1] * light, color[2] * light, move);
    }
    return this;
  }
}

/** Mide unos 2,5 de ancho; mira hacia +z y lleva las pinzas delante. */
export const CRAB: Body = (() => {
  const shape = new Shape();
  const [shell, hump, belly, leg, foot, claw, tip, dark]: Rgb[] = [
    [0.86, 0.36, 0.2], [0.68, 0.24, 0.15], [0.8, 0.5, 0.34], [0.66, 0.28, 0.18], [0.45, 0.18, 0.13], [0.97, 0.62, 0.36], [1, 0.86, 0.68], [0.07, 0.05, 0.05],
  ];
  // Caparazón abombado: borde, lomo y centro.
  const rim = ([[0.2, 0.5], [0.52, 0.42], [0.7, 0.1], [0.56, -0.24], [0.28, -0.44], [-0.28, -0.44], [-0.56, -0.24], [-0.7, 0.1], [-0.52, 0.42], [-0.2, 0.5]] as const).map(([x, z]): Point => [x, 0.4, z]);
  const back = rim.map(([x, , z]): Point => [x * 0.68, 0.62, z * 0.66]);
  rim.forEach((p, k) => {
    const next = (k + 1) % rim.length;
    const [q, r, s] = [rim[next], back[k], back[next]];
    shape.face(shell, p, q, r).face(shell, q, s, r).face(hump, r, s, [0, 0.7, -0.02]).face(belly, p, q, [0, 0.2, 0]);
  });
  for (const side of [-1, 1]) {
    // Cuatro patas por lado: muslo con dos caras, para que tenga cuerpo, y una punta que se clava.
    for (let k = 0; k < 4; k++) {
      const [z, sweep, move] = [0.22 - 0.18 * k, 0.16 - 0.17 * k, 0.15 + 0.22 * k];
      const [hip, knee, ankle]: Point[] = [[side * 0.5, 0.38, z], [side * (0.98 - 0.05 * k), 0.66 - 0.04 * k, z + sweep], [side * (1.2 - 0.06 * k), 0.3, z + sweep * 1.5]];
      const shift = ([x, y, w]: Point, up: number, ahead: number): Point => [x, y + up, w + ahead];
      for (const ahead of [0.07, -0.07]) {
        shape.face(leg, shift(hip, 0.06, 0), shift(hip, -0.04, ahead), shift(knee, 0.03, 0), move);
        shape.face(leg, shift(hip, -0.04, ahead), shift(knee, -0.06, ahead * 0.7), shift(knee, 0.03, 0), move);
      }
      shape.face(leg, shift(knee, 0.02, 0.05), shift(knee, 0.02, -0.05), ankle, move);
      shape.face(foot, shift(ankle, 0.05, 0.035), shift(ankle, 0.05, -0.035), [side * (1.27 - 0.06 * k), 0, z + sweep * 1.8], move);
    }
    // Una pinza mayor que la otra. Brazo, palma con lomo y dos dedos abiertos.
    const big = side > 0 ? 1.2 : 0.9;
    const wrist: Point = [side * 0.76, 0.42, 0.6];
    const at = (x: number, y: number, z: number): Point => [wrist[0] + side * x * big, wrist[1] + y * big, wrist[2] + z * big];
    shape.face(leg, [side * 0.42, 0.4, 0.4], [side * 0.6, 0.4, 0.26], wrist).face(leg, [side * 0.5, 0.5, 0.33], [side * 0.6, 0.4, 0.26], wrist);
    const [inner, outer, ridge]: Point[] = [at(-0.24, 0, 0.26), at(0.14, 0, 0.22), at(-0.04, 0.17, 0.2)];
    shape.face(claw, wrist, inner, ridge).face(claw, wrist, outer, ridge).face(claw, inner, outer, ridge).face(leg, wrist, inner, outer);
    shape.face(claw, at(0.14, 0, 0.22), at(-0.04, 0, 0.27), at(-0.08, 0.02, 0.64)).face(claw, at(0.14, 0, 0.22), ridge, at(-0.08, 0.02, 0.64));
    shape.face(tip, inner, at(-0.1, 0, 0.27), at(-0.24, 0.02, 0.56)).face(tip, inner, ridge, at(-0.24, 0.02, 0.56));
    // Ojos en su pedúnculo.
    const eye: Point = [side * 0.18, 0.72, 0.52];
    shape.face(leg, [side * 0.12, 0.44, 0.46], [side * 0.24, 0.44, 0.46], eye);
    const [low, high]: Point[] = [[eye[0], 0.66, eye[2]], [eye[0], 0.84, eye[2]]];
    const ring = ([[0.07, 0], [-0.035, 0.06], [-0.035, -0.06]] as const).map(([x, z]): Point => [eye[0] + x, 0.75, eye[2] + z]);
    ring.forEach((p, k) => shape.face(dark, p, ring[(k + 1) % 3], high).face(dark, p, ring[(k + 1) % 3], low));
  }
  return shape;
})();

/** Paloma posada, con las alas plegadas y los pies en el origen. */
const PIGEON: Body = (() => {
  const shape = new Shape();
  const [breast, wing, head, beak]: Rgb[] = [[0.9, 0.87, 0.84], [0.34, 0.42, 0.46], [0.84, 0.86, 0.86], [0.75, 0.25, 0.18]];
  const [chest, tail, back, belly, crown]: Point[] = [[0, 0.2, 0.15], [0, 0.09, -0.3], [0, 0.23, -0.02], [0, 0.02, 0.03], [0, 0.37, 0.12]];
  for (const side of [-1, 1]) {
    const flank: Point = [side * 0.095, 0.13, 0];
    shape.face(breast, chest, flank, belly).face(breast, chest, flank, back);
    shape.face(breast, belly, flank, tail);
    // El ala cubre el costado y llega hasta la cola.
    shape.face(wing, [0, 0.235, 0], [side * 0.11, 0.15, 0.05], [side * 0.03, 0.12, -0.27]);
    shape.face(wing, [side * 0.11, 0.15, 0.05], [side * 0.1, 0.08, -0.06], [side * 0.03, 0.12, -0.27]);
    const cheek: Point = [side * 0.05, 0.32, 0.12];
    shape.face(head, chest, cheek, back).face(head, cheek, crown, [0, 0.31, 0.06]).face(head, cheek, crown, [0, 0.32, 0.18]).face(head, cheek, chest, [0, 0.32, 0.18]);
    shape.face(beak, [side * 0.015, 0.32, 0.17], [0, 0.335, 0.17], [0, 0.31, 0.24]);
  }
  return shape.face(wing, [-0.05, 0.12, -0.2], [0.05, 0.12, -0.2], [0, 0.07, -0.42]);
})();

/** Murciélago colgado de las patas, que están en el origen: envuelto en las alas y con la cabeza abajo. */
const ROOSTING_BAT: Body = (() => {
  const shape = new Shape();
  const [wing, fold, gold, fur]: Rgb[] = [[0.3, 0.22, 0.2], [0.52, 0.39, 0.32], [1, 0.68, 0.28], [0.42, 0.31, 0.22]];
  const [front, rear, neck, nose]: Point[] = [[0, -0.2, 0.1], [0, -0.18, -0.08], [0, -0.33, 0.04], [0, -0.44, 0.13]];
  for (const side of [-1, 1]) {
    const flank: Point = [side * 0.1, -0.19, 0];
    const throat: Point = [side * 0.055, -0.34, 0.02];
    // Patas.
    shape.face(fur, [side * 0.012, 0, 0], [side * 0.03, 0, 0], [side * 0.025, -0.08, 0]);
    // Alas plegadas por delante, con el borde a la vista.
    shape.face(wing, [0, -0.05, 0], flank, front).face(wing, [0, -0.05, 0], flank, rear);
    shape.face(fold, flank, front, throat).face(wing, flank, rear, throat).face(wing, front, throat, neck);
    // Cuello dorado, cabeza y orejas.
    shape.face(gold, throat, neck, [0, -0.39, 0.09]).face(gold, throat, [0, -0.33, -0.05], [0, -0.41, 0.02]).face(gold, throat, [0, -0.41, 0.02], [0, -0.39, 0.09]);
    shape.face(fur, [side * 0.04, -0.38, 0.05], [0, -0.38, 0.1], nose).face(fur, [side * 0.04, -0.38, 0.05], [0, -0.43, 0.04], nose);
    shape.face(fold, [side * 0.02, -0.42, 0.04], [side * 0.045, -0.39, 0.04], [side * 0.05, -0.47, 0.03]);
  }
  return shape;
})();
