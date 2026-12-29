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
import { Shape, type Body, type Point, type Rgb } from './bodies';
import type { Levels } from './levels';
import { seaLevel, surfaceAt, toGridX, toGridY, toWorldX, toWorldZ, WORLD } from './space';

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
  /** Cuerpo con volumen. */
  solid?: boolean;
  /** Aleteo: ritmo, amplitud y cuánto planean, de 0 a 1. Los peces no tienen. */
  wing?: { rate: number; lift: number; glide: number };
  /** Hacia dónde se marchan: arriba o al fondo. */
  leave: number;
}

/** Cuerpo de caras sueltas, como los de `Shape`, en el formato de los grupos. */
const loose = ({ positions, colors }: Body): Corner[] => Array.from({ length: positions.length / 3 }, (_, i) => [
  positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], [colors[i * 4], colors[i * 4 + 1], colors[i * 4 + 2]], colors[i * 4 + 3],
]);
/** Un triángulo cada tres vértices. */
const inOrder = (body: readonly Corner[]) => body.map((_, i) => i);

/** Corte del ala a lo ancho, del hombro a la punta: distancia al cuerpo, altura, y dónde empieza y acaba. */
type Chord = readonly [x: number, y: number, front: number, rear: number];

/** Dos alas con el lomo levantado, que se mueven más cuanto más lejos del cuerpo. `paint`: tramo y si es la mitad delantera. */
function wings(shape: Shape, chords: readonly Chord[], paint: (part: number, front: boolean) => Rgb): void {
  const points = chords.map(([x, y, front, rear]): [Point, Point, Point] => [[x, y, front], [x, y + (front - rear) * 0.09, front * 0.62 + rear * 0.38], [x, y - 0.004, rear]]);
  for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1], points[k]];
    for (const half of [0, 1]) shape.pair(paint(k - 1, half === 0), a[half], b[half], b[half + 1]).pair(paint(k - 1, half === 0), a[half], b[half + 1], a[half + 1]);
  }
}
/** Aleteo: nada en el hombro y todo en la punta. */
const flapping = (shoulder: number, span: number) => ([x]: Point) => Math.min(1, Math.max(0, (Math.abs(x) - shoulder) / (span - shoulder)));

/** Paloma en vuelo, con el pecho lleno y la cola en abanico. */
const pigeon = (back: Rgb, wing: Rgb, tip: Rgb): Corner[] => {
  const shape = new Shape(flapping(0.035, 0.36));
  shape.loft([
    { y: 0.012, z: 0.165, w: 0.022, h: 0.023 }, { y: 0.004, z: 0.105, w: 0.032, h: 0.031 }, { y: 0, z: 0.03, w: 0.05, h: 0.043 }, { y: 0.002, z: -0.06, w: 0.038, h: 0.03 },
  ], 6, [0, 0.01, 0.192], [0, 0.005, -0.16], (part, up) => (part > 1 && up > 0.3 ? wing : back));
  shape.pair([0.75, 0.25, 0.18], [0, 0.016, 0.185], [0.007, 0.006, 0.185], [0, 0.004, 0.225]).pair([0.08, 0.06, 0.06], [0.02, 0.026, 0.176], [0.024, 0.016, 0.168], [0.017, 0.017, 0.184]);
  wings(shape, [[0.035, 0.018, 0.1, -0.07], [0.13, 0.024, 0.105, -0.075], [0.23, 0.02, 0.055, -0.075], [0.36, 0.01, -0.06, -0.085]], (part, front) => (part === 2 || (part === 1 && !front) ? tip : wing));
  return loose(shape.pair(wing, [0, 0.012, -0.1], [0.022, 0.008, -0.1], [0.055, 0.004, -0.235]).pair(tip, [0, 0.012, -0.1], [0.055, 0.004, -0.235], [0, 0.006, -0.25]));
};
const fish = (back: Rgb, side: Rgb, tail: Rgb): Corner[] => [
  [0, 0.03, 0.03, back, 0.1], [0, 0, 0.17, back, 0], [0.032, 0, 0.12, side, 0], [0.042, 0, 0.04, side, 0.1], [0.026, 0, -0.07, side, 0.4], [0, 0, -0.13, side, 0.7],
  [-0.026, 0, -0.07, side, 0.4], [-0.042, 0, 0.04, side, 0.1], [-0.032, 0, 0.12, side, 0], [0.038, 0, -0.21, tail, 1], [0, 0, -0.175, tail, 1], [-0.038, 0, -0.21, tail, 1],
];

/** Paloma imperial, gris con alas oscuras, y paloma de fruta, verdosa. */
const PIGEONS = [pigeon([0.93, 0.92, 0.9], [0.62, 0.66, 0.68], [0.2, 0.25, 0.28]), pigeon([0.93, 0.95, 0.84], [0.72, 0.8, 0.66], [0.3, 0.4, 0.3])];
const BIRDS: Kind = {
  name: 'birds', solid: true, fewest: 2, members: 5, groups: 9, spacing: 22, roam: [2.6, 5], speed: 1.4, spread: 1.8, size: 0.95, leave: 5, wing: { rate: 11, lift: 0.2, glide: 0.82 },
  bodies: PIGEONS, triangles: inOrder(PIGEONS[0]),
};
/** Ave marina: alas largas y estrechas. `tail`: [largo de las puntas, largo del centro]; más largas las puntas, cola en horquilla. */
const seabird = (body: Rgb, cap: Rgb, bill: Rgb, wing: Rgb, edge: Rgb, tip: Rgb, tail: readonly [number, number]): Corner[] => {
  const shape = new Shape(flapping(0.035, 0.56));
  shape.loft([
    { y: 0.012, z: 0.195, w: 0.021, h: 0.022 }, { y: 0.008, z: 0.13, w: 0.028, h: 0.028 }, { y: 0.004, z: 0.04, w: 0.042, h: 0.036 }, { y: 0.004, z: -0.08, w: 0.028, h: 0.022 },
  ], 6, [0, 0.012, 0.222], [0, 0.005, -0.17], (part, up) => (part < 2 && up > -0.3 ? cap : body));
  shape.pair(bill, [0, 0.02, 0.21], [0.009, 0.007, 0.21], [0, 0.004, 0.3]);
  // Codo adelantado y mano hacia atrás.
  wings(shape, [[0.035, 0.016, 0.09, 0], [0.14, 0.022, 0.125, 0.025], [0.25, 0.022, 0.13, 0.045], [0.41, 0.016, 0.055, 0.005], [0.56, 0.01, -0.045, -0.055]], (part, front) => (part === 3 ? tip : front ? wing : edge));
  return loose(shape.pair(body, [0, 0.012, -0.12], [0.024, 0.008, -0.11], [0, 0.005, -tail[1]]).pair(tip, [0.024, 0.008, -0.11], [0.012, 0.007, -(tail[1] + 0.12) / 2], [0.05, 0, -tail[0]]));
};
// Charrán: capirote negro y cola en horquilla. Piquero: más recio, con el borde de las alas negro y la cola en cuña.
const TERN = seabird([1, 1, 1], [0.1, 0.1, 0.13], [0.95, 0.45, 0.15], [0.86, 0.9, 0.94], [0.95, 0.97, 1], [0.55, 0.6, 0.66], [0.36, 0.2]);
const BOOBY = seabird([1, 0.98, 0.94], [1, 0.95, 0.8], [0.55, 0.7, 0.8], [0.98, 0.98, 0.97], [0.12, 0.11, 0.12], [0.08, 0.08, 0.09], [0.24, 0.33]);
const SEABIRDS: Kind = {
  ...BIRDS, name: 'seabirds', least: 0.25, fewest: 2, members: 5, groups: 5, spacing: 24, roam: [3, 6], speed: 1.9, spread: 2.4, size: 0.85,
  // Planean mucho y baten poco.
  wing: { rate: 7, lift: 0.17, glide: 0.92 }, bodies: [TERN, BOOBY], triangles: inOrder(TERN),
};

/** Zorro volador: alas de membrana con picos entre los dedos, cuello dorado, orejas y casi sin cola. */
const FLYING_FOX = (() => {
  const [fur, gold, skin, web, bone, dark]: Rgb[] = [[0.3, 0.22, 0.16], [0.86, 0.57, 0.23], [0.19, 0.14, 0.13], [0.25, 0.18, 0.16], [0.42, 0.31, 0.25], [0.06, 0.04, 0.04]];
  const shape = new Shape(flapping(0.035, 0.56));
  shape.loft([
    { y: 0.012, z: 0.205, w: 0.018, h: 0.016 }, { y: 0.022, z: 0.16, w: 0.034, h: 0.034 }, { y: 0.02, z: 0.09, w: 0.056, h: 0.046 }, { y: 0.012, z: -0.03, w: 0.05, h: 0.038 },
  ], 6, [0, 0.008, 0.25], [0, 0, -0.15], (part) => (part === 2 ? gold : fur));
  shape.pair(bone, [0.012, 0.045, 0.16], [0.034, 0.035, 0.15], [0.04, 0.1, 0.145]).pair(dark, [0.022, 0.034, 0.188], [0.029, 0.026, 0.176], [0.018, 0.024, 0.2]);
  // Hombro, muñeca y punta; después, dedos y huecos del borde trasero hasta la cadera.
  const [shoulder, wrist]: Point[] = [[0.04, 0.02, 0.1], [0.25, 0.035, 0.17]];
  const hem: Point[] = [[0.56, 0, 0], [0.42, 0, -0.02], [0.38, 0, -0.14], [0.27, 0.005, -0.06], [0.2, 0.005, -0.17], [0.12, 0.01, -0.08], [0.035, 0.005, -0.13]];
  hem.slice(1).forEach((p, k) => shape.pair(k % 2 ? skin : web, wrist, hem[k], p));
  shape.pair(web, wrist, hem[6], shoulder);
  // El brazo y los dedos, como varillas algo por encima de la membrana.
  const rod = (a: Point, b: Point, wide: number) => shape.pair(bone, [a[0], a[1] + 0.006, a[2] + wide], [a[0], a[1] + 0.006, a[2] - wide], [b[0], b[1] + 0.004, b[2]]);
  rod(wrist, shoulder, 0.014);
  rod(shoulder, wrist, 0.014);
  for (const k of [0, 2, 4]) rod(wrist, hem[k], 0.01);
  return loose(shape);
})();
const BATS: Kind = {
  ...BIRDS, name: 'bats', fewest: 2, members: 4, groups: 4, spacing: 32, roam: [4, 7], speed: 1, spread: 2.2, size: 1.1,
  // Aletean sin parar, despacio y con amplitud.
  wing: { rate: 5.5, lift: 0.3, glide: 0 }, bodies: [FLYING_FOX], triangles: inOrder(FLYING_FOX),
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
  const [back, side, belly, tip, dark]: Rgb[] = [[0.27, 0.31, 0.35], [0.4, 0.45, 0.49], [0.72, 0.75, 0.76], [0.1, 0.11, 0.13], [0.05, 0.06, 0.07]];
  // Colea de la aleta del pecho hacia atrás.
  const shape = new Shape(([, , z]) => Math.min(1, Math.max(0, (0.04 - z) / 0.58)));
  shape.loft([
    { y: 0, z: 0.4, w: 0.036, h: 0.024 }, { y: 0.004, z: 0.27, w: 0.062, h: 0.048 }, { y: 0.004, z: 0.08, w: 0.07, h: 0.058 },
    { y: 0.004, z: -0.12, w: 0.047, h: 0.042 }, { y: 0.006, z: -0.32, w: 0.018, h: 0.018 },
  ], 7, [0, 0.004, 0.465], [0, 0.012, -0.47], (_, up) => (up > 0.4 ? back : up > -0.5 ? side : belly));
  // Dorsales, y la cola: el lóbulo de arriba, más largo.
  shape.face(back, [0, 0.055, 0.06], [0, 0.045, -0.09], [0, 0.125, -0.07]).face(tip, [0, 0.09, 0], [0, 0.085, -0.082], [0, 0.155, -0.1]);
  shape.face(back, [0, 0.03, -0.24], [0, 0.025, -0.3], [0, 0.06, -0.31]);
  shape.face(back, [0, 0.03, -0.37], [0, 0, -0.42], [0.016, 0.14, -0.585]).face(tip, [0, 0.02, -0.45], [0.012, 0.1, -0.5], [0.03, 0.14, -0.59]).face(tip, [0, 0.01, -0.38], [0, 0, -0.44], [0, -0.07, -0.49]);
  // Aletas del pecho, con la punta negra, y las de detrás.
  shape.pair(side, [0.055, -0.015, 0.16], [0.16, -0.026, 0.035], [0.055, -0.012, 0.03]).pair(tip, [0.16, -0.026, 0.035], [0.215, -0.034, -0.045], [0.115, -0.02, 0.032]);
  shape.pair(side, [0.038, -0.012, -0.13], [0.095, -0.022, -0.235], [0.03, -0.01, -0.2]);
  shape.pair(dark, [0.045, 0.018, 0.375], [0.051, 0.014, 0.35], [0.044, 0.026, 0.355]);
  return loose(shape);
})();
const SHARKS: Kind = {
  name: 'sharks', solid: true, least: 0.25, fewest: 1, members: 2, groups: 9, spacing: 15, roam: [1.6, 3.2], speed: 0.55, spread: 0.9, size: 1.5, leave: -0.3,
  bodies: [SHARK], triangles: inOrder(SHARK),
};
/** Aguilucho: alas anchas con dedos en la punta, obispillo blanco y cola larga. */
const HARRIER = (() => {
  const [brown, light, dark, rump, bill]: Rgb[] = [[0.38, 0.26, 0.16], [0.64, 0.49, 0.33], [0.17, 0.12, 0.09], [0.93, 0.9, 0.84], [0.85, 0.68, 0.2]];
  const shape = new Shape(flapping(0.04, 0.56));
  shape.loft([
    { y: 0.014, z: 0.175, w: 0.03, h: 0.028 }, { y: 0.01, z: 0.08, w: 0.05, h: 0.042 }, { y: 0.01, z: -0.06, w: 0.042, h: 0.034 },
  ], 6, [0, 0.014, 0.212], [0, 0.006, -0.2], (part, up) => (part === 3 ? rump : part < 2 && up < 0.3 ? light : brown));
  shape.pair(bill, [0, 0.022, 0.2], [0.009, 0.01, 0.2], [0, -0.004, 0.236]);
  wings(shape, [[0.04, 0.02, 0.11, -0.085], [0.16, 0.04, 0.135, -0.095], [0.3, 0.055, 0.135, -0.085], [0.43, 0.062, 0.1, -0.06]], (part, front) => (front ? brown : part === 2 ? dark : light));
  // Los dedos: cuatro plumas largas separadas.
  for (const [k, [x, z]] of ([[0.55, 0.095], [0.585, 0.035], [0.57, -0.03], [0.52, -0.085]] as const).entries()) {
    shape.pair(dark, [0.43, 0.064, 0.1 - 0.04 * k], [0.43, 0.062, 0.06 - 0.04 * k], [x, 0.075, z]);
  }
  // Cola larga, con una banda.
  shape.pair(light, [0, 0.016, -0.13], [0.026, 0.01, -0.13], [0.058, 0.006, -0.36]).pair(light, [0, 0.016, -0.13], [0.058, 0.006, -0.36], [0, 0.01, -0.37]);
  shape.pair(dark, [0, 0.01, -0.37], [0.058, 0.006, -0.36], [0.03, 0.006, -0.415]);
  return loose(shape);
})();
const RAPTORS: Kind = {
  ...BIRDS, name: 'raptors', least: 0.3, fewest: 1, members: 2, groups: 4, spacing: 36, roam: [4, 8], speed: 0.9, spread: 2.2, size: 1.15, leave: 7,
  // Planean en círculos y casi no baten.
  wing: { rate: 6, lift: 0.14, glide: 0.97 }, bodies: [HARRIER], triangles: inOrder(HARRIER),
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
    // Los cuerpos con volumen se tapan a sí mismos; los peces son casi planos y no lo necesitan.
    if (kind.solid) material.forceDepthWrite = true;
    else material.disableDepthWrite = true;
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

/** Triángulos de cada animal que vuela o nada. */
export const TRIANGLES = Object.fromEntries([BIRDS, SEABIRDS, BATS, RAPTORS, SHARKS, FISH, FRY].map((kind) => [kind.name, kind.triangles.length / 3]));
