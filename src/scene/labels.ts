import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { PEAK_METERS } from '../gen/biomes';
import type { Island } from '../gen/island';
import { isTorrent } from '../gen/seasons';
import { placeNames } from '../names';
import { elevation, surfaceAt, toWorldX, toWorldZ } from './space';

interface Label {
  element: HTMLElement;
  at: Vector3;
  /** Los principales se ven desde lejos; el resto, al acercarse. */
  major: boolean;
  visible: boolean;
}

const MINOR_RADIUS = 115;
const NEAREST = 14;

/** Topónimos: como en un mapa, aparecen más cuanto más te acercas. */
export class Labels {
  private labels: Label[] = [];
  private island: Island | null = null;
  private next = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly scene: Scene,
    private readonly camera: ArcRotateCamera,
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
    const names = placeNames(island.seed, peaks.length + rivers.length + 1);
    const make = (gx: number, gy: number, lift: number, major: boolean, kind: string, name: string, extra = ''): Label => {
      const element = document.createElement('div');
      element.className = `label ${kind}`;
      element.textContent = name;
      if (extra) element.append(Object.assign(document.createElement('small'), { textContent: extra }));
      const h = Math.max(0, elevation(island.height[Math.round(gy) * n + Math.round(gx)]));
      return { element, at: new Vector3(toWorldX(gx, n), h + lift, toWorldZ(gy, n)), major, visible: false };
    };
    this.labels = [
      ...(volcano ? [make(vx, vy, 2.2, true, 'peak', `${volcano.active ? 'Volcán' : 'Caldera'} ${names[peaks.length + rivers.length]}`)] : []),
      ...peaks.map((i, k) =>
        make(i % n, (i / n) | 0, 0.8, k < 3, 'peak', names[k], `${Math.round(island.height[i] * PEAK_METERS)} m`)),
      ...rivers.map(({ points, torrent }, k) => {
        // Hacia el tramo bajo, donde el río ya se reconoce.
        const p = Math.floor((points.length / 3) * 0.65) * 3;
        return make(points[p], points[p + 1], 0.4, k < 3, 'river', `${torrent ? 'Torrente' : 'Río'} ${names[peaks.length + k]}`);
      }),
    ];
    this.root.replaceChildren(...this.labels.map((l) => l.element));
  }

  update(): void {
    const { labels, camera, island } = this;
    if (!island || labels.length === 0) return;
    // Comprobar si una montaña lo tapa es lo caro: un par por fotograma bastan.
    for (let k = 0; k < 2; k++) {
      const label = labels[this.next++ % labels.length];
      const wanted = (label.major || camera.radius < MINOR_RADIUS) && camera.radius > NEAREST;
      label.visible = wanted && !this.hidden(island, label.at);
    }
    const engine = this.scene.getEngine();
    const scale = engine.getHardwareScalingLevel();
    const viewport = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    const taken: [number, number][] = [];
    for (const { element, at, visible } of labels) {
      const p = Vector3.Project(at, Matrix.IdentityReadOnly, this.scene.getTransformMatrix(), viewport);
      const [x, y] = [p.x * scale, p.y * scale];
      // Van por importancia: si dos se pisan, gana el primero.
      const free = taken.every(([a, b]) => Math.abs(a - x) > 90 || Math.abs(b - y) > 30);
      const title = x < 300 && y < 110;
      const on = visible && free && !title && p.z > 0 && p.z < 1;
      if (on) taken.push([x, y]);
      element.classList.toggle('on', on);
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  private hidden(island: Island, at: Vector3): boolean {
    const eye = this.camera.globalPosition;
    const steps = 90;
    for (let k = 3; k < steps; k++) {
      const t = k / steps;
      const y = at.y + (eye.y - at.y) * t;
      if (surfaceAt(island, at.x + (eye.x - at.x) * t, at.z + (eye.z - at.z) * t) > y) return true;
    }
    return false;
  }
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
