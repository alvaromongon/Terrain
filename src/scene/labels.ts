import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { PEAK_METERS } from '../gen/biomes';
import type { Island } from '../gen/island';
import type { Climate } from '../gen/regions';
import { Landing } from '../gen/sea';
import { isTorrent } from '../gen/seasons';
import { placeNames } from '../names';
import type { MapCamera } from './camera';
import type { Levels } from './levels';
import { elevation, surfaceAt, toWorldX, toWorldZ } from './space';

interface Label {
  element: HTMLElement;
  at: Vector3;
  /** A qué altura se ve. */
  shown: (levels: Levels, radius: number) => boolean;
  visible: boolean;
}

/** Más cerca, un rótulo de monte o de río ya no ayuda. */
const NEAREST = 14;
const ISLAND: Label['shown'] = ({ island }) => island > 0.5;
const DISTRICT: Label['shown'] = ({ district }) => district > 0.5;
/** Montes y ríos siguen nombrados en el valle. */
const PLACE: Label['shown'] = ({ island }, radius) => island <= 0.5 && radius > NEAREST;
const ALWAYS: Label['shown'] = (_, radius) => radius > NEAREST;

const CLIMATE: Record<Climate, string> = { wet: 'húmeda', mild: 'lluvia moderada', dry: 'seca' };

/** Topónimos: de lejos, las comarcas; al acercarse, montes, ríos y calas. */
export class Labels {
  private labels: Label[] = [];
  private island: Island | null = null;
  private next = 0;
  private wind: { element: HTMLElement; at: Vector3 } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly scene: Scene,
    private readonly view: MapCamera,
  ) {}

  show(island: Island): void {
    this.island = island;
    const n = island.size;
    const volcano = island.volcanoes[0];
    const [vx, vy] = volcano ? [volcano.x * n, volcano.y * n] : [0, 0];
    // El volcán lleva su propio rótulo: las cimas de su cráter no cuentan como otras cumbres.
    const peaks = findPeaks(island, 9).filter((i) => !volcano || Math.hypot((i % n) - vx, ((i / n) | 0) - vy) > volcano.crater * n * 2.5);
    const rivers = [...island.rivers]
      .map((river) => ({ points: river.points, torrent: isTorrent(river), weight: river.points.length * river.points[river.points.length - 1] }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 9);
    const coves = findCoves(island, 6);
    // Los nombres nuevos van al final: así los demás lugares conservan el suyo.
    const first = peaks.length + rivers.length + 1;
    const names = placeNames(island.seed, first + island.regions.length + coves.length);
    const make = (gx: number, gy: number, lift: number, shown: Label['shown'], kind: string, name: string, extra = ''): Label => {
      const element = document.createElement('div');
      element.className = `label ${kind}`;
      element.textContent = name;
      if (extra) element.append(Object.assign(document.createElement('small'), { textContent: extra }));
      const h = Math.max(0, elevation(island.height[Math.round(gy) * n + Math.round(gx)]));
      return { element, at: new Vector3(toWorldX(gx, n), h + lift, toWorldZ(gy, n)), shown, visible: false };
    };
    // Por importancia: si dos se pisan, gana el primero.
    this.labels = [
      ...island.regions.map(({ cell, climate }, k) =>
        make(cell % n, (cell / n) | 0, 2, ISLAND, 'region', names[first + k], CLIMATE[climate])),
      ...(volcano ? [make(vx, vy, 2.2, ALWAYS, 'peak', `${volcano.active ? 'Volcán' : 'Caldera'} ${names[peaks.length + rivers.length]}`)] : []),
      ...peaks.map((i, k) =>
        make(i % n, (i / n) | 0, 0.8, PLACE, 'peak', names[k], `${Math.round(island.height[i] * PEAK_METERS)} m`)),
      ...rivers.map(({ points, torrent }, k) => {
        // Hacia el tramo bajo, donde el río ya se reconoce.
        const p = Math.floor((points.length / 3) * 0.65) * 3;
        return make(points[p], points[p + 1], 0.4, PLACE, 'river', `${torrent ? 'Torrente' : 'Río'} ${names[peaks.length + k]}`, torrent ? 'se seca' : 'agua todo el año');
      }),
      ...coves.map(({ cell, always }, k) =>
        make(cell % n, (cell / n) | 0, 0.5, DISTRICT, 'cove', `Cala ${names[first + island.regions.length + k]}`, always ? 'desembarco siempre' : 'solo con marea alta')),
    ];
    const west = westCoast(island);
    const wind = make(west.x - n * 0.07, west.y, 0, ISLAND, 'wind', 'Alisio');
    this.wind = { element: document.createElement('i'), at: wind.at };
    wind.element.prepend(this.wind.element);
    this.labels.push(wind);
    this.root.replaceChildren(...this.labels.map((l) => l.element));
  }

  update(): void {
    const { labels, island } = this;
    const { camera, levels } = this.view;
    if (!island || labels.length === 0) return;
    // Comprobar si una montaña lo tapa es lo caro: un par por fotograma bastan.
    for (let k = 0; k < 2; k++) {
      const label = labels[this.next++ % labels.length];
      label.visible = label.shown(levels, camera.radius) && !this.hidden(island, label.at);
    }
    const engine = this.scene.getEngine();
    const scale = engine.getHardwareScalingLevel();
    const viewport = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    if (this.wind) {
      // El viento va hacia el este: la flecha se tuerce con el mapa.
      const { element, at } = this.wind;
      const [a, b] = [at, at.add(new Vector3(6, 0, 0))].map((p) => Vector3.Project(p, Matrix.IdentityReadOnly, this.scene.getTransformMatrix(), viewport));
      element.style.transform = `rotate(${Math.atan2(b.y - a.y, b.x - a.x).toFixed(3)}rad)`;
    }
    const taken: [number, number][] = [];
    for (const { element, at, visible, shown } of labels) {
      const p = Vector3.Project(at, Matrix.IdentityReadOnly, this.scene.getTransformMatrix(), viewport);
      // El viento vale para toda la isla: si su sitio cae fuera de una pantalla estrecha, se arrima al borde.
      const x = element === this.wind?.element.parentElement ? Math.max(34, p.x * scale) : p.x * scale;
      const y = p.y * scale;
      const free = taken.every(([a, b]) => Math.abs(a - x) > 90 || Math.abs(b - y) > 42);
      const title = x < 300 && y < 110;
      // `visible` se refresca por turnos; la altura, siempre: si no, al hacer zoom se mezclarían.
      const on = visible && shown(levels, camera.radius) && free && !title && p.z > 0 && p.z < 1;
      if (on) taken.push([x, y]);
      element.classList.toggle('on', on);
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  private hidden(island: Island, at: Vector3): boolean {
    const eye = this.view.camera.globalPosition;
    const steps = 90;
    for (let k = 3; k < steps; k++) {
      const t = k / steps;
      const y = at.y + (eye.y - at.y) * t;
      if (surfaceAt(island, at.x + (eye.x - at.x) * t, at.z + (eye.z - at.z) * t) > y) return true;
    }
    return false;
  }
}

/** Las mejores costas para llegar: tramos largos, separados, y antes los que sirven con cualquier marea. */
function findCoves({ landing, height, size: n }: Island, count: number): { cell: number; always: boolean }[] {
  const seen = new Uint8Array(n * n);
  const found: { cell: number; always: boolean; length: number }[] = [];
  for (let start = 0; start < landing.length; start++) {
    const kind = landing[start];
    if (seen[start] || (kind !== Landing.Always && kind !== Landing.HighTide)) continue;
    const cells = [start];
    seen[start] = 1;
    for (let k = 0; k < cells.length; k++) {
      for (const j of [cells[k] - 1, cells[k] + 1, cells[k] - n, cells[k] + n]) {
        if (seen[j] || landing[j] !== kind) continue;
        seen[j] = 1;
        cells.push(j);
      }
    }
    // La franja es ancha y el recorrido avanza por igual a ambos lados: a la mitad queda el centro.
    const shore = cells.filter((i) => height[i] > 0);
    if (shore.length > 0) found.push({ cell: shore[shore.length >> 1], always: kind === Landing.Always, length: cells.length });
  }
  found.sort((a, b) => Number(b.always) - Number(a.always) || b.length - a.length);
  const chosen: typeof found = [];
  for (const cove of found) {
    if (cove.length < n * 0.05) continue;
    const apart = (o: { cell: number }) => Math.hypot((o.cell % n) - (cove.cell % n), ((o.cell / n) | 0) - ((cove.cell / n) | 0)) > n * 0.1;
    if (chosen.every(apart)) chosen.push(cove);
    if (chosen.length === count) break;
  }
  return chosen;
}

/** Punto de tierra más al oeste: por ahí entra el alisio. */
function westCoast({ height, size: n }: Island): { x: number; y: number } {
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) if (height[y * n + x] > 0) return { x, y };
  return { x: 0, y: n >> 1 };
}

/** Cumbres más altas, separadas entre sí para no nombrar dos veces la misma montaña. */
function findPeaks({ height, size: n }: Island, count: number): number[] {
  const tops: number[] = [];
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      const h = height[i];
      if (h < 0.15 || h < height[i - 1] || h < height[i + 1] || h < height[i - n] || h < height[i + n]) continue;
      tops.push(i);
    }
  }
  tops.sort((a, b) => height[b] - height[a]);
  const chosen: number[] = [];
  const apart = (n * 0.09) ** 2;
  for (const i of tops) {
    if (chosen.every((c) => ((c % n) - (i % n)) ** 2 + (((c / n) | 0) - ((i / n) | 0)) ** 2 > apart)) chosen.push(i);
    if (chosen.length === count) break;
  }
  return chosen;
}
