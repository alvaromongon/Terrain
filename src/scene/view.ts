import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { SUN, type Island } from '../gen/island';
import { MapCamera } from './camera';
import { seaLevel, surfaceAt, toGridX, toGridY, toWorldX, toWorldZ, WORLD } from './space';
import type { SeasonState } from './groundMaterial';
import type { ChunkMessage, LifeChange } from '../gen/worker';
import { AdaptiveResolution } from './quality';
import { Labels } from './labels';
import { Terrain, type ChunkRequester } from './terrain';
import { Vegetation } from './vegetation';
import { DRY_BED, streamLeft } from '../gen/explain';
import type { Disturbance, LifeState } from '../gen/ecosystem';
import { LifeMap } from './lifeMap';
import { Wildlife } from './wildlife';
import { createClouds } from './clouds';
import { Critters } from './critters';
import { createShoreMaps } from './shore';
import { createMapLines } from './mapLines';
import { createSmoke } from './smoke';
import { createSky, createWater } from './water';

/** Segundos que tarda cada cambio. */
/** Lo que cambia poco a poco; la zona señalada, en cambio, salta. */
type Gradual = Omit<SeasonState, 'aim'>;
const TRANSITION: Gradual = { dry: 1.6, flood: 1.6, risk: 0.25, tide: 3, landing: 0.25, soil: 0.4, slope: 0.4 };

export class IslandView {
  readonly engine: Engine;
  readonly camera: MapCamera;
  readonly scene: Scene;
  // La malla crece hacia el sur y la escena hacia el norte: se invierte el eje.
  private readonly sun = new Vector3(SUN[0], SUN[2], -SUN[1]).normalize();
  private island: Island | null = null;
  private terrain: Terrain | null = null;
  private vegetation: Vegetation | null = null;
  private water: Mesh | null = null;
  private life: LifeMap | null = null;
  private wildlife: Wildlife | null = null;
  private critters: Critters | null = null;
  private smoke: Mesh | null = null;
  private lines: Mesh | null = null;
  private clouds: Mesh | null = null;
  /** Lo que se ve ahora y a dónde se dirige: las estaciones cambian poco a poco. */
  private readonly season: SeasonState = { dry: 0, flood: 0, risk: 0, tide: 1, landing: 0, soil: 0, slope: 0, aim: { x: 0, z: 0, radius: 0, kind: 0 } };
  private readonly goal: Gradual = { dry: 0, flood: 0, risk: 0, tide: 1, landing: 0, soil: 0, slope: 0 };
  private readonly lights: { sun: DirectionalLight; sky: HemisphericLight };
  private readonly labels: Labels;
  private readonly quality: AdaptiveResolution;
  /** Durante una medida no se toca la resolución. */
  private fixed = false;

  /** Se llama antes de cada fotograma con los segundos que han pasado. */
  onFrame: (dt: number) => void = () => {};
  /** Recibe en cada fotograma cuánto está girado el mapa. */
  onHeading: (angle: number) => void = () => {};

  constructor(canvas: HTMLCanvasElement, labels: HTMLElement) {
    this.engine = new Engine(canvas, true, { powerPreference: 'high-performance' });
    // En pantallas de alta densidad, más de 2 píxeles por punto cuesta mucho y no se nota.
    this.quality = new AdaptiveResolution(Math.min(window.devicePixelRatio || 1, 2));
    this.engine.setHardwareScalingLevel(1 / this.quality.ratio);
    this.scene = new Scene(this.engine);
    this.scene.skipPointerMovePicking = true;

    const sky = new HemisphericLight('ambient', Vector3.Up(), this.scene);
    sky.intensity = 0.72;
    sky.diffuse = new Color3(0.86, 0.93, 1);
    sky.groundColor = new Color3(0.5, 0.48, 0.42);
    const sun = new DirectionalLight('sun', this.sun.scale(-1), this.scene);
    sun.intensity = 0.95;
    sun.diffuse = new Color3(1, 0.95, 0.84);
    this.lights = { sun, sky };
    createSky(this.scene, this.sun);

    this.camera = new MapCamera(this.scene, canvas, () => this.island, (px, py) => this.pick(px, py));
    this.labels = new Labels(labels, this.scene, this.camera);
    this.scene.onBeforeRenderObservable.add(() => {
      this.onFrame(Math.min(0.5, this.engine.getDeltaTime() / 1000));
      this.advanceSeason(this.engine.getDeltaTime() / 1000);
      this.life?.update(this.engine.getDeltaTime() / 1000);
      this.wildlife?.update(this.engine.getDeltaTime() / 1000, this.season.tide);
      const eye = this.camera.camera.globalPosition;
      this.terrain?.update(eye);
      this.critters?.update(this.engine.getDeltaTime() / 1000, eye);
      // Con la cámara de este fotograma, no la del anterior: así las plantas no aparecen tarde al girar.
      this.scene.updateTransformMatrix(true);
      this.vegetation?.update(eye, this.scene.frustumPlanes ?? null, this.season.dry);
      this.labels.update();
      this.onHeading(this.camera.heading);
    });
    this.engine.runRenderLoop(() => {
      // Antes de dibujar: cambiar la resolución borra el lienzo.
      if (this.island && !this.fixed && this.quality.sample(this.engine.getDeltaTime())) {
        this.engine.setHardwareScalingLevel(1 / this.quality.ratio);
      }
      this.scene.render();
    });
    window.addEventListener('resize', () => this.engine.resize());
  }

  show(island: Island, chunks: ChunkMessage[], request: ChunkRequester): void {
    this.terrain?.dispose();
    this.vegetation?.dispose();
    this.water?.dispose(false, true);
    this.wildlife?.dispose();
    this.critters?.dispose();
    this.smoke?.dispose(false, true);
    this.lines?.dispose(false, true);
    this.clouds?.dispose(false, true);
    this.island = island;
    this.camera.reset();
    const shore = createShoreMaps(island, this.scene);
    // La textura la libera el material del suelo, como las demás.
    this.life = new LifeMap(island, this.scene);
    this.terrain = new Terrain(island, chunks, this.season, shore, this.life, this.scene, request);
    this.vegetation = new Vegetation(island, this.season, this.life, this.scene);
    this.water = createWater(island, this.season, shore, this.life.water, this.scene, this.sun);
    this.wildlife = new Wildlife(island, () => this.camera.levels, this.scene);
    this.critters = new Critters(island, this.life, this.scene);
    this.smoke = createSmoke(island, this.scene);
    this.lines = createMapLines(island, () => this.camera.levels, this.scene);
    this.clouds = createClouds(island, this.season, this.scene);
    this.labels.show(island);
  }

  /** Enseña cómo está el ecosistema; el primero que llega es la referencia. */
  setLife(state: LifeState, year: number, change: LifeChange): void {
    if (!this.life) return;
    const before = this.life.set(state, year, change);
    this.wildlife?.setLife(state);
    this.critters?.setLife(state);
    this.labels.setRivers((cell) => streamLeft(before, state, cell) >= DRY_BED);
  }

  /** Señala lo que se va a talar o quemar en un punto de la pantalla; sin tipo, deja de señalar. */
  aim(kind: Disturbance | null, px = 0, py = 0, radius = 0): void {
    const cell = kind && this.cellAt(px, py);
    const { aim } = this.season;
    aim.kind = 0;
    if (cell == null || !this.island || this.island.height[cell] <= 0) return;
    const n = this.island.size;
    Object.assign(aim, { x: toWorldX(cell % n, n), z: toWorldZ((cell / n) | 0, n), radius: (radius * WORLD) / (n - 1), kind: kind === 'fell' ? 1 : 2 });
  }

  /** Hacia dónde van el tiempo y la marea, de 0 a 1; se llega poco a poco. */
  setWeather(dry: number, flood: number, tide: number): void {
    Object.assign(this.goal, { dry, flood, tide });
  }

  setLayer(layer: 'risk' | 'landing' | 'soil' | 'slope', on: boolean): void {
    this.goal[layer] = on ? 1 : 0;
  }

  private advanceSeason(dt: number): void {
    for (const key of Object.keys(TRANSITION) as (keyof Gradual)[]) {
      const step = dt / TRANSITION[key];
      const gap = this.goal[key] - this.season[key];
      this.season[key] += Math.min(step, Math.max(-step, gap));
    }
    // El temporal tapa el sol.
    this.lights.sun.intensity = 0.95 - 0.4 * Math.min(1, this.season.flood);
    this.lights.sky.intensity = 0.72 - 0.06 * Math.min(1, this.season.flood);
  }

  receive(chunk: ChunkMessage): void {
    this.terrain?.receive(chunk);
  }

  stats(): { fps: number; triangles: number; drawCalls: number; ratio: number } {
    let triangles = 0;
    const active = this.scene.getActiveMeshes();
    for (let i = 0; i < active.length; i++) {
      const mesh = active.data[i] as Mesh;
      triangles += (mesh.getTotalIndices() / 3) * Math.max(1, mesh.thinInstanceCount ?? 1);
    }
    return { fps: this.engine.getFps(), triangles, drawCalls: active.length, ratio: this.fixed ? this.quality.max : this.quality.ratio };
  }

  /** Deja la resolución al máximo mientras se mide. */
  fixResolution(on: boolean): void {
    this.fixed = on;
    if (on) this.engine.setHardwareScalingLevel(1 / this.quality.max);
    else this.engine.setHardwareScalingLevel(1 / this.quality.ratio);
  }

  /** Milisegundos que cuesta un fotograma: dibuja `times` seguidos y espera a que la gráfica termine. */
  frameCost(times: number): number {
    const gl = this.engine._gl;
    const pixel = new Uint8Array(4);
    const start = performance.now();
    for (let k = 0; k < times; k++) {
      this.engine.beginFrame();
      this.scene.render();
      this.engine.endFrame();
      // Leer un píxel obliga a acabar el dibujo.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
    return (performance.now() - start) / times;
  }

  /** Celda de la malla bajo un punto de la pantalla, o null si es cielo o mar lejano. */
  cellAt(px: number, py: number): number | null {
    const point = this.pick(px, py);
    if (!point || !this.island) return null;
    const n = this.island.size;
    return Math.round(toGridY(point.z, n)) * n + Math.round(toGridX(point.x, n));
  }

  /** Punto de la isla o del mar cercano bajo la pantalla. */
  private pick(px: number, py: number): Vector3 | null {
    if (!this.island) return null;
    // En píxeles CSS: Babylon ya aplica la escala de la pantalla.
    const ray = this.scene.createPickingRay(px, py, Matrix.Identity(), this.camera.camera);
    // Avanzar sobre el mapa de alturas es mucho más barato que probar 500.000 triángulos.
    let previous = 0;
    for (let t = 0; t < 900; t += 0.4) {
      if (ray.origin.y + ray.direction.y * t <= this.heightOn(ray.origin, ray.direction, t)) {
        let [lo, hi] = [previous, t];
        for (let k = 0; k < 8; k++) {
          const m = (lo + hi) / 2;
          if (ray.origin.y + ray.direction.y * m <= this.heightOn(ray.origin, ray.direction, m)) hi = m;
          else lo = m;
        }
        const x = ray.origin.x + ray.direction.x * hi;
        const z = ray.origin.z + ray.direction.z * hi;
        if (Math.max(Math.abs(x), Math.abs(z)) > WORLD / 2) return null;
        return new Vector3(x, ray.origin.y + ray.direction.y * hi, z);
      }
      previous = t;
    }
    return null;
  }

  private heightOn(o: Vector3, d: Vector3, t: number): number {
    return surfaceAt(this.island!, o.x + d.x * t, o.z + d.z * t, seaLevel(this.season.tide));
  }
}
