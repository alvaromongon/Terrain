import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { riverDistance } from '../gen/hydrology';
import { sample, type Island } from '../gen/island';
import { createRng } from '../gen/random';
import { elevation, toWorldX, toWorldZ } from './space';
import type { IslandView } from './view';

// Prueba de carga (`?carga`): cuánto aguanta un equipo con casas y personas de mentira.
// No es parte del juego: solo sirve para medir, y se descarga aparte.

type Land = Pick<Island, 'height' | 'riverField' | 'size'>;

/** Centro del poblado, en la isla de la prueba (semilla `tres`), y personas por casa. */
const CENTRE = { x: 115, y: 256 };
/** La selva más espesa de esa isla: la vista de cerca que más cuesta. */
export const JUNGLE = { x: 167, y: 243 };
const PER_HOUSE = 5;
/** Celdas por segundo que anda una persona. */
const PACE = 0.6;

export const dryLand = ({ height, riverField, size: n }: Land, x: number, y: number) =>
  x > 1 && y > 1 && x < n - 2 && y < n - 2 && sample(height, n, x, y) > 0.0005 && riverDistance(riverField, n, x, y) > 0.3;

/** Gente que va de un sitio a otro sin pensar: lo mínimo que hará falta calcular por cada una. */
export class Crowd {
  readonly at: Float32Array;
  private readonly goal: Float32Array;
  private readonly rng = createRng(77);

  constructor(private readonly land: Land, readonly count: number, centre: { x: number; y: number }) {
    this.at = new Float32Array(count * 2);
    this.goal = new Float32Array(count * 2);
    // Cuantos más, más sitio ocupan.
    const reach = 26 * Math.sqrt(count / 1000);
    for (let k = 0; k < count; k++) {
      this.pick(this.at, k, centre.x, centre.y, reach);
      this.pick(this.goal, k, this.at[k * 2], this.at[k * 2 + 1], 6);
    }
  }

  step(dt: number): void {
    const { at, goal } = this;
    for (let k = 0; k < at.length; k += 2) {
      const [dx, dy] = [goal[k] - at[k], goal[k + 1] - at[k + 1]];
      const left = Math.sqrt(dx * dx + dy * dy);
      const go = PACE * dt;
      const [x, y] = [at[k] + (dx / left) * go, at[k + 1] + (dy / left) * go];
      if (left > go && dryLand(this.land, x, y)) {
        at[k] = x;
        at[k + 1] = y;
      } else this.pick(goal, k / 2, at[k], at[k + 1], 6);
    }
  }

  heading(k: number): number {
    return Math.atan2(this.goal[k * 2] - this.at[k * 2], this.at[k * 2 + 1] - this.goal[k * 2 + 1]);
  }

  private pick(into: Float32Array, k: number, x: number, y: number, reach: number): void {
    let [px, py] = [x, y];
    for (let tries = 0; tries < 30; tries++) {
      const [angle, far] = [this.rng() * Math.PI * 2, reach * Math.sqrt(this.rng())];
      [px, py] = [x + Math.cos(angle) * far, y + Math.sin(angle) * far];
      if (dryLand(this.land, px, py)) break;
      // Si no sale nada seco, se queda donde está.
      [px, py] = [x, y];
    }
    into.set([px, py], k * 2);
  }
}

function paint(mesh: Mesh, name: string, color: Color3, scene: Scene): Mesh {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = color;
  material.specularColor = Color3.Black();
  mesh.name = name;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

/** Unos 300 triángulos. */
function house(scene: Scene): Mesh {
  const roof = CreateCylinder('roof', { diameterBottom: 0.72, diameterTop: 0.05, height: 0.34, tessellation: 24, subdivisions: 3 }, scene);
  roof.position.y = 0.42;
  const wall = CreateCylinder('wall', { diameter: 0.52, height: 0.3, tessellation: 24, subdivisions: 1 }, scene);
  wall.position.y = 0.12;
  return paint(Mesh.MergeMeshes([roof, wall], true)!, 'testHouses', new Color3(0.85, 0.66, 0.36), scene);
}

/** Unos 100 triángulos. */
function person(scene: Scene): Mesh {
  const body = CreateCylinder('body', { diameterBottom: 0.045, diameterTop: 0.075, height: 0.16, tessellation: 8 }, scene);
  body.position.y = 0.08;
  const head = CreateSphere('head', { diameter: 0.06, segments: 2 }, scene);
  head.position.y = 0.19;
  return paint(Mesh.MergeMeshes([body, head], true)!, 'testPeople', new Color3(0.72, 0.2, 0.14), scene);
}

/** Casas quietas y personas andando, dibujadas sin ningún ahorro por distancia. */
class Village {
  private readonly houses: Mesh;
  private readonly people: Mesh;
  private readonly crowd: Crowd;
  private readonly matrices: Float32Array;
  /** Milisegundos gastados en mover a la gente y veces que se ha hecho. */
  spent = 0;
  steps = 0;

  constructor(private readonly island: Island, people: number, centre: { x: number; y: number }, scene: Scene) {
    this.crowd = new Crowd(island, people, centre);
    // Las casas ocupan lo mismo que la gente.
    const homes = people / PER_HOUSE;
    const spread = new Crowd(island, people, centre);
    this.houses = house(scene);
    this.people = person(scene);
    const placed = new Float32Array(homes * 16);
    for (let k = 0; k < homes; k++) this.place(placed, k, spread.at[k * 2], spread.at[k * 2 + 1], k);
    this.houses.thinInstanceSetBuffer('matrix', placed, 16, true);
    this.matrices = new Float32Array(people * 16);
    this.move(0);
    this.people.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
  }

  update(dt: number): void {
    const start = performance.now();
    this.move(dt);
    this.people.thinInstanceBufferUpdated('matrix');
    this.spent += performance.now() - start;
    this.steps++;
  }

  dispose(): void {
    this.houses.dispose(false, true);
    this.people.dispose(false, true);
  }

  private move(dt: number): void {
    const { crowd } = this;
    crowd.step(dt);
    for (let k = 0; k < crowd.count; k++) this.place(this.matrices, k, crowd.at[k * 2], crowd.at[k * 2 + 1], crowd.heading(k));
  }

  private place(into: Float32Array, k: number, x: number, y: number, turn: number): void {
    const { height, size: n } = this.island;
    const [c, s, i] = [Math.cos(turn), Math.sin(turn), k * 16];
    into[i] = c; into[i + 2] = -s; into[i + 5] = 1; into[i + 8] = s; into[i + 10] = c; into[i + 15] = 1;
    into[i + 12] = toWorldX(x, n);
    into[i + 13] = elevation(sample(height, n, x, y));
    into[i + 14] = toWorldZ(y, n);
  }
}

export interface Sample {
  view: string;
  people: number;
  houses: number;
  fps: number;
  /** FPS del peor 5 % de los fotogramas. */
  low: number;
  /** Milisegundos que cuesta un fotograma si la pantalla no obliga a esperar. */
  cost: number;
  /** De ellos, los de mover a la gente. */
  moving: number;
  triangles: number;
}

const LAYERS = ['suelo', 'plantas', 'mar', 'nubes', 'cielo', 'lo demás'] as const;
export type Layer = (typeof LAYERS)[number];

/** Lo que cuesta una vista sin gente y lo que se ahorra al apagar cada capa, en ms. */
export interface LayerCost {
  view: string;
  cost: number;
  saved: Record<Layer, number>;
}

export function layerOf(mesh: string, material = ''): Layer {
  if (mesh.startsWith('terrain')) return 'suelo';
  if (material === 'trees') return 'plantas';
  return ({ water: 'mar', clouds: 'nubes', sky: 'cielo' } as Record<string, Layer>)[mesh] ?? 'lo demás';
}

const VIEWS = [
  { name: 'Poblado', radius: 20, beta: 1.05, centre: CENTRE, layers: false },
  { name: 'Isla entera', radius: 190, beta: 0.86, centre: CENTRE, layers: true },
  { name: 'Selva de cerca', radius: 6, beta: 1.25, centre: JUNGLE, layers: true },
] as const;
const CROWDS = [0, 1000, 5000, 20000] as const;

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** FPS medios y los del peor 5 % a partir de lo que dura cada fotograma, en ms. */
export function pace(frames: number[]): { fps: number; low: number } {
  const worst = [...frames].sort((a, b) => b - a).slice(0, Math.max(1, Math.ceil(frames.length / 20)));
  return { fps: 1000 / mean(frames), low: 1000 / mean(worst) };
}

const frame = () => new Promise<number>((done) => requestAnimationFrame(done));

/** Espera a que el terreno y las plantas acaben de cargar. */
async function settle(view: IslandView): Promise<void> {
  let [last, since] = [-1, performance.now()];
  const limit = since + 9000;
  while (performance.now() < limit && performance.now() - since < 1500) {
    const now = view.stats().triangles;
    if (Math.abs(now - last) > 2000) [last, since] = [now, performance.now()];
    await frame();
  }
}

/** Apaga las capas de una en una. Se alternan en varias vueltas, para que un cambio de ritmo del equipo no cargue sobre una sola. */
async function measureLayers(view: IslandView, name: string): Promise<LayerCost> {
  const costs = new Map<Layer | null, number[]>([null, ...LAYERS].map((layer) => [layer, []]));
  for (let round = 0, until = performance.now() + 6000; round < 2 || performance.now() < until; round++) {
    for (const [layer, list] of costs) {
      await frame();
      const off = view.scene.meshes.filter((m) => m.isVisible && layer === layerOf(m.name, m.material?.name));
      for (const mesh of off) mesh.isVisible = false;
      try {
        list.push(view.frameCost(3));
      } finally {
        for (const mesh of off) mesh.isVisible = true;
      }
    }
  }
  const cost = median(costs.get(null)!);
  return { view: name, cost, saved: Object.fromEntries(LAYERS.map((layer) => [layer, cost - median(costs.get(layer)!)])) as Record<Layer, number> };
}

/** Pasa todas las cargas por todas las vistas. Rechaza si la página deja de verse: los números no valdrían. */
export async function runLoadTest(view: IslandView, island: Island, progress: (done: number, total: number) => void): Promise<{ samples: Sample[]; layers: LayerCost[]; machine: string }> {
  const { scene, camera: { camera } } = view;
  const samples: Sample[] = [];
  const layers: LayerCost[] = [];
  const total = VIEWS.length * CROWDS.length + VIEWS.filter((v) => v.layers).length;
  let hidden = document.hidden;
  const watch = () => (hidden ||= document.hidden);
  document.addEventListener('visibilitychange', watch);
  let village: Village | null = null;
  const walk = scene.onBeforeRenderObservable.add(() => village?.update(Math.min(0.1, view.engine.getDeltaTime() / 1000)));
  // Sin tocar la pantalla más de un minuto, un móvil se bloquearía a mitad de la medida.
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  view.fixResolution(true);
  // Con la resolución ya fijada: es a la que se mide.
  const machine = machineOf(view);
  try {
    for (const { name, radius, beta, centre, layers: split } of VIEWS) {
      const n = island.size;
      camera.target.set(radius > 100 ? 0 : toWorldX(centre.x, n), 0, radius > 100 ? 0 : toWorldZ(centre.y, n));
      Object.assign(camera, { radius, beta, alpha: -Math.PI / 2 });
      await settle(view);
      for (const people of CROWDS) {
        progress(samples.length + layers.length, total);
        village = people ? new Village(island, people, centre, scene) : null;
        for (const until = performance.now() + 700; performance.now() < until; ) await frame();
        const frames: number[] = [];
        let previous = await frame();
        for (const until = previous + 2500; previous < until; ) {
          const now = await frame();
          frames.push(now - previous);
          previous = now;
        }
        if (village) village.spent = village.steps = 0;
        const costs: number[] = [];
        for (const until = performance.now() + 1500; performance.now() < until || costs.length < 3; ) {
          await frame();
          costs.push(view.frameCost(4));
        }
        if (hidden) throw new Error('hidden');
        samples.push({
          view: name, people, houses: people / PER_HOUSE, ...pace(frames), cost: median(costs),
          moving: village ? village.spent / village.steps : 0, triangles: view.stats().triangles,
        });
        village?.dispose();
        village = null;
      }
      if (split) {
        progress(samples.length + layers.length, total);
        layers.push(await measureLayers(view, name));
        if (hidden) throw new Error('hidden');
      }
    }
    return { samples, layers, machine };
  } finally {
    village?.dispose();
    scene.onBeforeRenderObservable.remove(walk);
    view.fixResolution(false);
    void awake?.release();
    document.removeEventListener('visibilitychange', watch);
  }
}

const number = (value: number, digits = 0) => value.toLocaleString('es', { maximumFractionDigits: digits });

/** Texto para copiar y pegar. */
export function report(samples: Sample[], layers: LayerCost[], machine: string): string {
  return [
    machine,
    ...samples.map((s) => `${s.view} · ${number(s.people)} personas, ${number(s.houses)} casas: ${number(s.fps)} FPS (peor ${number(s.low)}) · ${number(s.cost, 1)} ms, ${number(s.moving, 1)} de mover gente · ${number(s.triangles / 1000)} mil triángulos`),
    ...layers.map(({ view, cost, saved }) => `${view} · ${number(cost, 1)} ms; se ahorra al apagar: ${LAYERS.map((layer) => `${layer} ${number(saved[layer], 1)}`).join(', ')}`),
  ].join('\n');
}

/** Qué equipo es, por lo que cuenta el navegador; solo se enseña en pantalla. */
function machineOf(view: IslandView): string {
  const { engine } = view;
  return `${engine.getGlInfo().renderer} · ${engine.getRenderWidth()}×${engine.getRenderHeight()} px · ${number(view.stats().ratio, 2)} px por punto`;
}

/** Monta el panel de la prueba y espera a que se pulse «Empezar». */
export function showLoadTest(view: IslandView, island: Island): void {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => Object.assign(document.createElement(tag), { textContent: text });
  document.getElementById('load-test')?.remove();
  const cover = make('section');
  cover.id = 'load-test';
  const [box, title, text, button] = [make('div'), make('h2', 'Prueba de carga'), make('p', 'Dura cerca de un minuto y medio. Las casas y las personas son de mentira. No cambies de pestaña mientras mide.'), make('button', 'Empezar')];
  text.setAttribute('role', 'status');
  box.append(title, text, button);
  cover.append(box);
  document.body.append(cover);
  document.body.classList.add('load-testing');

  button.onclick = async () => {
    button.hidden = true;
    box.querySelectorAll('table, .copy').forEach((e) => e.remove());
    try {
      const { samples, layers, machine } = await runLoadTest(view, island, (done, total) => (text.textContent = `Midiendo ${done + 1} de ${total}…`));
      const table = make('table');
      const row = (tag: 'th' | 'td', cells: string[]) => {
        const line = make('tr');
        line.append(...cells.map((cell) => make(tag, cell)));
        return line;
      };
      table.append(row('th', ['Vista', 'Personas', 'FPS', 'Peor', 'ms', 'Triáng.']));
      for (const s of samples) table.append(row('td', [s.view, number(s.people), number(s.fps), number(s.low), number(s.cost, 1), `${number(s.triangles / 1000)} mil`]));
      const split = make('table');
      split.append(row('th', ['ms al apagar', ...layers.map((l) => l.view)]));
      split.append(row('td', ['nada (total)', ...layers.map((l) => number(l.cost, 1))]));
      for (const layer of LAYERS) split.append(row('td', [layer, ...layers.map((l) => `${l.saved[layer] > 0.05 ? '−' : ''}${number(Math.max(0, l.saved[layer]), 1)}`)]));
      const copy = make('button', 'Copiar resultado');
      copy.className = 'copy';
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(report(samples, layers, machine));
          copy.textContent = 'Copiado';
        } catch {
          copy.textContent = 'No se ha podido copiar: haz una captura';
        }
      };
      text.textContent = `${machine}. «ms» es lo que cuesta cada fotograma: con menos de 16,7 caben 60 FPS.`;
      box.append(table, split, copy);
      button.textContent = 'Repetir';
    } catch (error) {
      console.error(error);
      text.textContent = document.hidden || (error as Error).message === 'hidden' ? 'La página dejó de verse y la medida no vale. Repítela sin cambiar de pestaña.' : 'La prueba ha fallado. Recarga la página y repítela.';
      button.textContent = 'Repetir';
    }
    button.hidden = false;
  };
}
