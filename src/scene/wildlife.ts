import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { ECO_SCALE, type LifeState } from '../gen/ecosystem';
import { sample, type Island } from '../gen/island';
import { createRng } from '../gen/random';
import { TIDE_RANGE } from '../gen/sea';
import type { Levels } from './levels';
import { seaLevel, surfaceAt, toGridX, toGridY, toWorldX, toWorldZ, WORLD } from './space';

type Rgb = readonly [number, number, number];
/** Vértice de un animal que mira hacia +z: posición, color y cuánto se mueve al aletear o colear. */
type Corner = readonly [x: number, y: number, z: number, color: Rgb, move: number];

interface Kind {
  name: string;
  /** Lo mínimo que tiene que haber en un sitio para que viva allí un grupo; si falta, 0,4. */
  least?: number;
  /** Animales del grupo más pequeño y del más grande, máximo de grupos y separación mínima entre ellos, en unidades de escena. */
  fewest: number;
  members: number;
  groups: number;
  spacing: number;
  /** Radio de sus vueltas, velocidad y lo que se abre el grupo. */
  roam: readonly [number, number];
  speed: number;
  spread: number;
  /** Tamaño, exagerado como el de los árboles para que se vean. */
  size: number;
  /** Un cuerpo por color: cada grupo es de uno. */
  bodies: readonly (readonly Corner[])[];
  triangles: readonly number[];
  /** Aleteo: ritmo, amplitud y cuánto planean, de 0 a 1. Los peces no tienen. */
  wing?: { rate: number; lift: number; glide: number };
  /** Hacia dónde se marchan: arriba o al fondo. */
  leave: number;
}

const bird = (back: Rgb, wing: Rgb, tip: Rgb): Corner[] => [
  [0, 0, 0.2, back, 0], [0.045, 0, 0, back, 0], [-0.045, 0, 0, back, 0], [0.05, 0, -0.22, wing, 0], [-0.05, 0, -0.22, wing, 0], [0, 0.035, 0.02, back, 0],
  [0.03, 0.01, 0.09, back, 0], [0.03, 0.01, -0.06, wing, 0], [0.19, 0.01, 0.07, wing, 0.5], [0.17, 0.01, -0.06, wing, 0.5], [0.36, 0.01, -0.06, tip, 1],
  [-0.03, 0.01, 0.09, back, 0], [-0.03, 0.01, -0.06, wing, 0], [-0.19, 0.01, 0.07, wing, 0.5], [-0.17, 0.01, -0.06, wing, 0.5], [-0.36, 0.01, -0.06, tip, 1],
];
const fish = (back: Rgb, side: Rgb, tail: Rgb): Corner[] => [
  [0, 0.03, 0.03, back, 0.1], [0, 0, 0.17, back, 0], [0.032, 0, 0.12, side, 0], [0.042, 0, 0.04, side, 0.1], [0.026, 0, -0.07, side, 0.4], [0, 0, -0.13, side, 0.7],
  [-0.026, 0, -0.07, side, 0.4], [-0.042, 0, 0.04, side, 0.1], [-0.032, 0, 0.12, side, 0], [0.038, 0, -0.21, tail, 1], [0, 0, -0.175, tail, 1], [-0.038, 0, -0.21, tail, 1],
];

const BIRDS: Kind = {
  name: 'birds', fewest: 3, members: 8, groups: 18, spacing: 15, roam: [2.6, 5], speed: 1.4, spread: 1.8, size: 0.95, leave: 5, wing: { rate: 11, lift: 0.2, glide: 0.82 },
  // Paloma imperial, gris con alas oscuras, y paloma de fruta, verdosa.
  bodies: [bird([0.93, 0.92, 0.9], [0.62, 0.66, 0.68], [0.2, 0.25, 0.28]), bird([0.93, 0.95, 0.84], [0.72, 0.8, 0.66], [0.3, 0.4, 0.3])],
  triangles: [0, 1, 5, 0, 5, 2, 5, 1, 3, 5, 3, 4, 5, 4, 2, 6, 8, 7, 8, 9, 7, 8, 10, 9, 11, 12, 13, 13, 12, 14, 13, 14, 15],
};
/** Animal simétrico: el eje del cuerpo y el lado derecho, que se refleja. Los triángulos del lado se numeran tras el eje. */
function winged(spine: readonly Corner[], half: readonly Corner[], triangles: readonly number[]): { body: Corner[]; triangles: number[] } {
  const mirrored = half.map(([x, y, z, color, move]): Corner => [-x, y, z, color, move]);
  return {
    body: [...spine, ...half, ...mirrored],
    triangles: [...triangles, ...triangles.map((i) => (i < spine.length ? i : i + half.length))],
  };
}

/** Ave marina: alas largas y estrechas. `tail`: [largo de las puntas, largo del centro]; más largas las puntas, cola en horquilla. */
const seabird = (body: Rgb, cap: Rgb, bill: Rgb, wing: Rgb, edge: Rgb, tip: Rgb, tail: readonly [number, number]) => winged(
  [[0, 0, 0.3, bill, 0], [0, 0.03, 0.17, cap, 0], [0, 0.04, 0.02, body, 0], [0, 0.005, -tail[1], body, 0]],
  [
    [0.022, 0.005, 0.19, cap, 0], [0.042, 0, 0.05, body, 0], [0.024, 0, -0.14, body, 0], [0.05, 0, -tail[0], tip, 0],
    [0.035, 0.015, 0.09, wing, 0], [0.035, 0.015, 0, edge, 0], [0.24, 0.02, 0.13, wing, 0.4], [0.23, 0.015, 0.045, edge, 0.4], [0.56, 0.01, -0.05, tip, 1],
  ],
  [0, 1, 4, 1, 2, 5, 1, 5, 4, 2, 3, 6, 2, 6, 5, 6, 3, 7, 8, 10, 9, 10, 11, 9, 10, 12, 11],
);
// Charrán: capirote negro y cola en horquilla. Piquero: más recio, con el borde de las alas negro y la cola en cuña.
const TERN = seabird([1, 1, 1], [0.1, 0.1, 0.13], [0.95, 0.45, 0.15], [0.86, 0.9, 0.94], [0.95, 0.97, 1], [0.55, 0.6, 0.66], [0.36, 0.2]);
const BOOBY = seabird([1, 0.98, 0.94], [1, 0.95, 0.8], [0.55, 0.7, 0.8], [0.98, 0.98, 0.97], [0.12, 0.11, 0.12], [0.08, 0.08, 0.09], [0.24, 0.33]);
const SEABIRDS: Kind = {
  ...BIRDS, name: 'seabirds', least: 0.25, fewest: 4, members: 9, groups: 9, spacing: 16, roam: [3, 6], speed: 1.9, spread: 2.4, size: 0.85,
  // Planean mucho y baten poco.
  wing: { rate: 7, lift: 0.17, glide: 0.92 }, bodies: [TERN.body, BOOBY.body], triangles: TERN.triangles,
};

/** Zorro volador: alas de membrana con picos entre los dedos, cuello dorado, orejas y casi sin cola. */
const FLYING_FOX = (() => {
  const [fur, gold, skin, bone]: Rgb[] = [[0.27, 0.2, 0.15], [0.78, 0.53, 0.22], [0.17, 0.13, 0.12], [0.36, 0.27, 0.22]];
  return winged(
    [[0, 0.005, 0.25, fur, 0], [0, 0.045, 0.16, fur, 0], [0, 0.055, 0.08, gold, 0], [0, 0.045, -0.04, fur, 0], [0, 0, -0.14, fur, 0]],
    [
      [0.032, 0.01, 0.15, fur, 0], [0.055, 0, 0.07, gold, 0], [0.045, 0, -0.06, fur, 0], [0.04, 0.095, 0.15, bone, 0],
      // Hombro, muñeca y punta; después, dedos y huecos del borde trasero hasta la cadera.
      [0.04, 0.015, 0.09, bone, 0], [0.25, 0.03, 0.17, bone, 0.4], [0.56, 0, 0, bone, 1], [0.42, 0, -0.02, skin, 0.75], [0.38, 0, -0.14, bone, 0.7],
      [0.27, 0.005, -0.06, skin, 0.48], [0.2, 0.005, -0.17, bone, 0.36], [0.12, 0.01, -0.08, skin, 0.2], [0.035, 0.005, -0.13, skin, 0],
    ],
    [
      0, 1, 5, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 4, 7, 1, 5, 8,
      10, 11, 12, 10, 12, 13, 10, 13, 14, 10, 14, 15, 10, 15, 16, 10, 16, 17, 10, 17, 9,
    ],
  );
})();
const BATS: Kind = {
  ...BIRDS, name: 'bats', fewest: 2, members: 5, groups: 6, spacing: 25, roam: [4, 7], speed: 1, spread: 2.2, size: 1.1,
  // Aletean sin parar, despacio y con amplitud.
  wing: { rate: 5.5, lift: 0.3, glide: 0 }, bodies: [FLYING_FOX.body], triangles: FLYING_FOX.triangles,
};
const FISH: Kind = {
  name: 'fish', fewest: 8, members: 16, groups: 44, spacing: 5, roam: [0.7, 1.7], speed: 0.4, spread: 0.95, size: 1.5, leave: -0.3,
  bodies: [fish([1, 0.85, 0.15], [1, 0.93, 0.45], [1, 0.75, 0.1]), fish([0.1, 0.55, 0.75], [0.35, 0.95, 0.9], [1, 0.5, 0.45]), fish([0.12, 0.15, 0.3], [0.95, 0.97, 1], [0.95, 0.95, 0.7])],
  triangles: [...Array.from({ length: 8 }, (_, k) => [0, 1 + k, 1 + ((k + 1) % 8)]).flat(), 5, 9, 10, 5, 10, 11],
};
/** Alevines y peces pequeños que se crían en agua somera, junto a las desembocaduras. */
const FRY: Kind = { ...FISH, name: 'fry', least: 0.05, fewest: 7, members: 12, groups: 24, spacing: 2.5, roam: [0.2, 0.45], speed: 0.16, spread: 0.3, size: 0.5, leave: -0.12,
  bodies: [fish([0.75, 0.86, 0.88], [0.92, 0.98, 1], [0.6, 0.75, 0.8]), fish([0.35, 0.42, 0.3], [0.7, 0.75, 0.55], [0.4, 0.45, 0.3])],
};
/** Tiburón gris, visto sobre todo desde arriba: cuerpo en huso, aletas del pecho y dorsal, y la cola que lo empuja. */
const SHARK = (() => {
  const [back, side, tip]: Rgb[] = [[0.27, 0.31, 0.35], [0.42, 0.47, 0.5], [0.1, 0.11, 0.13]];
  return winged(
    // Hocico, lomo, base de la cola, vientre de la cola, punta de la dorsal y las dos de la cola.
    [[0, 0.01, 0.46, side, 0], [0, 0.05, 0.2, back, 0], [0, 0.05, -0.06, back, 0.1], [0, 0.02, -0.38, back, 0.65], [0, 0.15, -0.08, tip, 0.12], [0, 0.13, -0.56, tip, 1], [0, -0.05, -0.47, tip, 0.9]],
    [
      [0.036, 0, 0.41, side, 0], [0.062, 0, 0.24, side, 0], [0.066, 0, 0.06, side, 0], [0.036, 0, -0.18, side, 0.3], [0.014, 0, -0.38, side, 0.65],
      // Aleta del pecho, la de detrás y el grosor de la cola.
      [0.21, -0.02, -0.02, tip, 0], [0.085, 0, -0.24, side, 0.4], [0.035, 0.03, -0.54, tip, 1],
    ],
    [0, 1, 7, 1, 8, 7, 1, 2, 9, 1, 9, 8, 2, 10, 9, 2, 3, 10, 3, 11, 10, 8, 12, 9, 9, 13, 10, 1, 4, 2, 3, 5, 14, 3, 14, 11, 3, 14, 6],
  );
})();
const SHARKS: Kind = {
  name: 'sharks', least: 0.25, fewest: 1, members: 2, groups: 9, spacing: 15, roam: [1.6, 3.2], speed: 0.55, spread: 0.9, size: 1.5, leave: -0.3,
  bodies: [SHARK.body], triangles: SHARK.triangles,
};
/** Aguilucho: alas anchas con dedos en la punta, obispillo blanco y cola larga. */
const HARRIER = (() => {
  const [brown, light, dark, rump]: Rgb[] = [[0.36, 0.24, 0.15], [0.62, 0.47, 0.32], [0.16, 0.11, 0.08], [0.93, 0.9, 0.84]];
  return winged(
    [[0, 0, 0.24, dark, 0], [0, 0.04, 0.13, light, 0], [0, 0.045, -0.02, brown, 0], [0, 0.02, -0.15, rump, 0], [0, 0.005, -0.4, light, 0]],
    [
      [0.04, 0, 0.14, light, 0], [0.05, 0, 0, brown, 0], [0.03, 0, -0.15, rump, 0], [0.07, 0, -0.38, dark, 0],
      [0.04, 0.015, 0.1, brown, 0], [0.04, 0.01, -0.09, light, 0], [0.26, 0.05, 0.14, brown, 0.35], [0.26, 0.035, -0.09, light, 0.35],
      [0.55, 0.07, 0.07, dark, 0.9], [0.57, 0.065, -0.01, dark, 1], [0.52, 0.06, -0.08, dark, 0.9], [0.45, 0.05, 0.01, brown, 0.7],
    ],
    [0, 1, 5, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 4, 8, 3, 8, 7, 9, 11, 12, 9, 12, 10, 11, 13, 16, 11, 16, 12, 16, 14, 12, 12, 14, 15],
  );
})();
const RAPTORS: Kind = {
  ...BIRDS, name: 'raptors', least: 0.3, fewest: 1, members: 2, groups: 6, spacing: 30, roam: [4, 8], speed: 0.9, spread: 2.2, size: 1.15, leave: 7,
  // Planean en círculos y casi no baten.
  wing: { rate: 6, lift: 0.14, glide: 0.97 }, bodies: [HARRIER.body], triangles: HARRIER.triangles,
};
/** Vuelan más altas que las demás. */
const SOARING = 1.4;
/** Segundos que tarda un animal en llegar o marcharse. */
const TRAVEL = 2.5;
/** Altura de vuelo sobre el suelo: por encima de las copas. */
const CLEARANCE = 2.2;

Effect.ShadersStore.wildlifeVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec4 color;
attribute vec3 who;
attribute float present;
uniform mat4 viewProjection;
uniform vec4 groups[GROUPS];
uniform vec4 habit;
uniform vec3 wing;
uniform float time;
uniform float shown;
varying vec4 paint;
void main() {
  vec4 group = groups[int(who.x + 0.5)];
  float a = who.y * 6.2832;
  // Cada uno guarda su sitio en el grupo, sin quedarse clavado en él.
  vec3 place = vec3(cos(a), 0.0, sin(a)) * sqrt(who.z) * habit.x;
  place += vec3(sin(time * 0.7 + a * 3.0), 0.5 * sin(time * 0.9 + a * 5.0), cos(time * 0.6 + a * 7.0)) * habit.x * 0.16;
  vec3 p = position;
  if (habit.z > 0.5) {
    float flap = mix(1.0 - wing.z, 1.0, smoothstep(-0.2, 0.5, sin(time * 0.8 + a * 2.0)));
    p.y += color.a * color.a * (0.05 + wing.y * flap * sin(time * wing.x + a * 4.0));
  } else {
    p.x += sin(time * 7.0 + a * 4.0 + position.z * 9.0) * 0.045 * color.a;
  }
  float gone = 1.0 - present;
  place += vec3(cos(a) * abs(habit.y) * 1.4, habit.y, sin(a) * abs(habit.y) * 1.4) * gone * gone;
  float turn = group.w + 0.25 * sin(time * 0.5 + a * 3.0);
  float c = cos(turn), s = sin(turn);
  p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s) * habit.w;
  paint = vec4(color.rgb * (0.86 + 0.14 * fract(who.y * 7.0)), smoothstep(0.0, 0.6, present) * shown);
  // Bajo el agua se tiñen, más los que van más hondo.
  if (habit.z < 0.5) paint = vec4(mix(paint.rgb, vec3(0.08, 0.48, 0.6), 0.15 + 0.35 * who.z), paint.a * (0.95 - 0.25 * who.z));
  // Los que no están no se pintan.
  gl_Position = paint.a > 0.004 ? viewProjection * vec4(group.xyz + place + p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
Effect.ShadersStore.wildlifeFragmentShader = `
precision highp float;
varying vec4 paint;
void main() { gl_FragColor = paint; }`;

interface Group {
  /** Centro de sus vueltas y celda del ecosistema de la que vive. */
  x: number;
  z: number;
  home: number;
  /** Animales cuando no le falta de nada. */
  full: number;
  roam: number;
  phase: number;
  way: 1 | -1;
  y: number;
}

/** Los grupos de una especie. Cambia cuántos animales hay, nunca su tamaño. */
class Herd {
  readonly mesh: Mesh;
  private first?: Float32Array;
  private readonly spots: Float32Array;
  private readonly here: Float32Array;
  private readonly goal: Float32Array;
  private readonly vertices: Float32Array;

  constructor(
    private readonly kind: Kind,
    readonly groups: Group[],
    rng: () => number,
    levels: () => Levels,
    scene: Scene,
  ) {
    const { members, bodies, triangles } = kind;
    const corners = bodies[0].length;
    this.spots = new Float32Array(kind.groups * 4);
    this.here = new Float32Array(groups.length * members);
    this.goal = this.here.slice();
    this.vertices = new Float32Array(this.here.length * corners);
    const data = new VertexData();
    data.positions = [];
    data.colors = [];
    data.indices = [];
    const who: number[] = [];
    for (let k = 0; k < this.here.length; k++) {
      const group = (k / members) | 0;
      const base = k * corners;
      const [angle, away] = [rng(), rng()];
      for (const [x, y, z, color, move] of bodies[group % bodies.length]) {
        data.positions.push(x, y, z);
        data.colors.push(...color, move);
        who.push(group, angle, away);
      }
      for (const i of triangles) data.indices.push(base + i);
    }
    const mesh = (this.mesh = new Mesh(kind.name, scene));
    data.applyToMesh(mesh);
    mesh.setVerticesData('who', who, false, 3);
    mesh.setVerticesBuffer(new VertexBuffer(scene.getEngine(), this.vertices, 'present', true, false, 1));

    const material = new ShaderMaterial(kind.name, scene, 'wildlife', {
      attributes: ['position', 'color', 'who', 'present'],
      uniforms: ['viewProjection', 'groups', 'habit', 'wing', 'time', 'shown'],
      defines: [`#define GROUPS ${kind.groups}`],
      needAlphaBlending: true,
    });
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.onBindObservable.add(() => {
      material.getEffect()
        .setFloatArray4('groups', this.spots)
        .setFloat4('habit', kind.spread, kind.leave, kind.leave > 0 ? 1 : 0, kind.size)
        .setFloat3('wing', kind.wing?.rate ?? 0, kind.wing?.lift ?? 0, kind.wing?.glide ?? 0)
        .setFloat('time', (performance.now() / 1000) % 3600)
        .setFloat('shown', 1 - levels().island);
    });
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    // Después del agua, que es casi opaca: el tinte lo pone su propio color.
    mesh.alphaIndex = 2;
  }

  /** Cuántos hay en cada grupo según lo que da su sitio, de 0 a 1. */
  settle(field: Float32Array): void {
    const { members, least } = this.kind;
    this.first ??= field;
    this.groups.forEach(({ home, full }, g) => {
      // Una colonia pequeña también es una colonia: cuenta lo que queda de ella.
      const count = Math.round((field[home] / (least ? this.first![home] : 1)) * full);
      for (let k = 0; k < members; k++) this.goal[g * members + k] = k < count ? 1 : 0;
    });
  }

  update(dt: number, time: number, height: (x: number, z: number, group: Group) => number): void {
    const { kind, groups, spots, here, goal } = this;
    groups.forEach((group, g) => {
      const a = group.phase + (group.way * time * kind.speed) / group.roam;
      // Vueltas que no se repiten iguales.
      const r = group.roam * (1 + 0.25 * Math.sin(time * 0.11 + group.phase));
      const [x, z] = [group.x + Math.cos(a) * r, group.z + Math.sin(a) * r];
      const wanted = height(x, z, group);
      group.y = Number.isNaN(group.y) ? wanted : group.y + (wanted - group.y) * Math.min(1, dt * 1.5);
      spots.set([x, group.y, z, Math.atan2(-Math.sin(a) * group.way, Math.cos(a) * group.way)], g * 4);
    });
    let moved = false;
    const corners = this.vertices.length / here.length;
    for (let k = 0; k < here.length; k++) {
      const gap = goal[k] - here[k];
      if (gap === 0) continue;
      moved = true;
      here[k] += Math.sign(gap) * Math.min(Math.abs(gap), dt / TRAVEL);
      this.vertices.fill(here[k], k * corners, (k + 1) * corners);
    }
    if (moved) this.mesh.updateVerticesData('present', this.vertices);
  }
}

/** Bandadas sobre el bosque y bancos de peces en el arrecife, allí donde el ecosistema dice que los hay. */
export class Wildlife {
  private herds: { birds: Herd; bats: Herd; seabirds: Herd; fish: Herd; fry: Herd; sharks: Herd; raptors: Herd } | null = null;

  constructor(
    private readonly island: Island,
    private readonly levels: () => Levels,
    private readonly scene: Scene,
  ) {}

  setLife(state: LifeState): void {
    // El primer estado dice dónde viven.
    if (!this.herds) {
      const rng = createRng(this.island.seed + 977);
      const make = (kind: Kind, field: Float32Array, fits: (x: number, z: number, roam: number) => boolean) =>
        new Herd(kind, settleGroups(kind, field, this.island.size, rng, fits), rng, this.levels, this.scene);
      this.herds = { birds: make(BIRDS, state.birds, () => true), bats: make(BATS, state.bats, () => true), seabirds: make(SEABIRDS, state.seabirds, () => true), fish: make(FISH, state.fish, (x, z, roam) => this.deep(x, z, roam)), raptors: make(RAPTORS, state.raptors, () => true), sharks: make(SHARKS, state.sharks, (x, z, roam) => this.deep(x, z, roam)), fry: new Herd(FRY, settleFry(this.island, state.fish, rng), rng, this.levels, this.scene) };
    }
    this.herds.fry.settle(state.fish);
    for (const name of ['birds', 'bats', 'seabirds', 'fish', 'raptors', 'sharks'] as const) this.herds[name].settle(state[name]);
  }

  update(dt: number, tide: number): void {
    if (!this.herds) return;
    const visible = this.levels().island < 1;
    for (const herd of Object.values(this.herds)) herd.mesh.setEnabled(visible);
    if (!visible) return;
    const time = performance.now() / 1000;
    const { island } = this;
    const { birds, bats, seabirds, fish, fry, sharks, raptors } = this.herds;
    const overhead = (x: number, z: number, { x: cx, z: cz }: Group) => {
      // Mira alrededor para no meterse en la ladera al girar.
      let top = Math.max(surfaceAt(island, x, z), surfaceAt(island, (x + cx) / 2, (z + cz) / 2));
      for (const [dx, dz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) top = Math.max(top, surfaceAt(island, x + dx, z + dz));
      return top + CLEARANCE;
    };
    for (const herd of [birds, bats, seabirds]) herd.update(dt, time, overhead);
    raptors.update(dt, time, (x, z, group) => overhead(x, z, group) + SOARING);
    fish.update(dt, time, () => seaLevel(tide) - 0.1);
    sharks.update(dt, time, () => seaLevel(tide) - 0.16);
    fry.update(dt, time, () => seaLevel(tide) - 0.04);
  }

  dispose(): void {
    for (const herd of Object.values(this.herds ?? {})) herd.mesh.dispose(false, true);
  }

  /** Hay agua de sobra en todo el recorrido, también con marea baja. */
  private deep(x: number, z: number, roam: number): boolean {
    const { height, size: n } = this.island;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      for (const r of [0, roam * 0.6, roam * 1.25 + FISH.spread]) {
        if (sample(height, n, toGridX(x + Math.cos(a) * r, n), toGridY(z + Math.sin(a) * r, n)) > -TIDE_RANGE - 0.004) return false;
      }
    }
    return true;
  }
}

/** Celdas del ecosistema a las que puede estar el arrecife del que depende una cría. */
const REEF_NEARBY = 20;

/** Bancos de alevines: en las desembocaduras, las mayores primero, si hay un arrecife con peces cerca. */
export function settleFry({ rivers, height, flow, size: n }: Pick<Island, 'rivers' | 'height' | 'flow' | 'size'>, fish: Float32Array, rng: () => number): Group[] {
  const m = n / ECO_SCALE;
  const mouths = rivers.map(({ cells }) => ({ end: cells[cells.length - 1], flow: flow[cells[cells.length - 2] ?? cells[0]] }))
    .filter(({ end }) => height[end] <= 0).sort((a, b) => b.flow - a.flow);
  const groups: Group[] = [];
  for (const { end } of mouths) {
    if (groups.length === FRY.groups) break;
    const [gx, gy] = [end % n, (end / n) | 0];
    const [ex, ey] = [(gx / ECO_SCALE) | 0, (gy / ECO_SCALE) | 0];
    let home = -1;
    for (let y = Math.max(0, ey - REEF_NEARBY); y <= Math.min(m - 1, ey + REEF_NEARBY); y++) {
      for (let x = Math.max(0, ex - REEF_NEARBY); x <= Math.min(m - 1, ex + REEF_NEARBY); x++) {
        if (fish[y * m + x] > (home < 0 ? 0.1 : fish[home])) home = y * m + x;
      }
    }
    if (home < 0) continue;
    // Lo más cerca posible de la boca que siga cubierto con marea baja.
    let best: { x: number; y: number; d: number } | null = null;
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const [x, y, d] = [gx + dx, gy + dy, Math.hypot(dx, dy)];
        if (x < 3 || y < 3 || x > n - 4 || y > n - 4 || (best && d >= best.d)) continue;
        if ([[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]].every(([u, v]) => sample(height, n, x + u, y + v) < -TIDE_RANGE - 0.0015)) best = { x, y, d };
      }
    }
    if (!best) continue;
    const [x, z] = [toWorldX(best.x, n), toWorldZ(best.y, n)];
    if (groups.some((g) => Math.hypot(g.x - x, g.z - z) < FRY.spacing)) continue;
    groups.push({ x, z, home, full: FRY.fewest + Math.floor(rng() * (FRY.members - FRY.fewest + 1)), roam: FRY.roam[0] + rng() * (FRY.roam[1] - FRY.roam[0]), phase: rng() * 6.28, way: rng() < 0.5 ? 1 : -1, y: NaN });
  }
  return groups;
}

/** Reparte los grupos por los mejores sitios, separados entre sí. */
export function settleGroups(
  kind: Pick<Kind, 'least' | 'fewest' | 'members' | 'groups' | 'spacing' | 'roam'>, field: Float32Array, size: number, rng: () => number,
  fits: (x: number, z: number, roam: number) => boolean,
): Group[] {
  const m = size / ECO_SCALE;
  const homes: number[] = [];
  field.forEach((v, i) => v > (kind.least ?? 0.4) && homes.push(i));
  const groups: Group[] = [];
  for (let tries = 0; tries < 4000 && groups.length < kind.groups && homes.length > 0; tries++) {
    const home = homes[Math.floor(rng() * homes.length)];
    const [x, z] = [toWorldX((home % m) * ECO_SCALE, size), toWorldZ(((home / m) | 0) * ECO_SCALE, size)];
    const roam = kind.roam[0] + rng() * (kind.roam[1] - kind.roam[0]);
    if (Math.max(Math.abs(x), Math.abs(z)) > WORLD / 2 - 5) continue;
    if (groups.some((g) => Math.hypot(g.x - x, g.z - z) < kind.spacing) || !fits(x, z, roam)) continue;
    groups.push({ x, z, home, full: kind.fewest + Math.floor(rng() * (kind.members - kind.fewest + 1)), roam, phase: rng() * Math.PI * 2, way: rng() < 0.5 ? 1 : -1, y: NaN });
  }
  return groups;
}
