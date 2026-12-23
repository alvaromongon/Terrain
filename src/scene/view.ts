import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { SUN, type Island } from '../gen/island';
import { MapCamera } from './camera';
import { surfaceAt, toGridX, toGridY, WORLD } from './space';
import { createTerrain } from './terrain';
import { createVegetation } from './vegetation';
import { createSky, createWater } from './water';

export class IslandView {
  readonly engine: Engine;
  readonly camera: MapCamera;
  private readonly scene: Scene;
  // La malla crece hacia el sur y la escena hacia el norte: se invierte el eje.
  private readonly sun = new Vector3(SUN[0], SUN[2], -SUN[1]).normalize();
  private island: Island | null = null;
  private meshes: Mesh[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { powerPreference: 'high-performance' });
    // En pantallas de alta densidad, más de 2 píxeles por punto cuesta mucho y no se nota.
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new Scene(this.engine);
    this.scene.skipPointerMovePicking = true;

    const sky = new HemisphericLight('ambient', Vector3.Up(), this.scene);
    sky.intensity = 0.72;
    sky.diffuse = new Color3(0.86, 0.93, 1);
    sky.groundColor = new Color3(0.5, 0.48, 0.42);
    const sun = new DirectionalLight('sun', this.sun.scale(-1), this.scene);
    sun.intensity = 0.95;
    sun.diffuse = new Color3(1, 0.95, 0.84);
    createSky(this.scene, this.sun);

    this.camera = new MapCamera(this.scene, canvas, () => this.island);
    this.engine.runRenderLoop(() => this.scene.render());
    window.addEventListener('resize', () => this.engine.resize());
  }

  show(island: Island): void {
    // Los árboles comparten material: se libera junto con la primera malla que lo usa.
    for (const mesh of this.meshes) mesh.dispose(false, true);
    this.island = island;
    this.meshes = [
      createTerrain(island, this.scene),
      ...createVegetation(island, this.scene),
      createWater(island, this.scene, this.sun),
    ];
    this.camera.reset();
  }

  /** Celda de la malla bajo un punto de la pantalla, o null si es cielo o mar lejano. */
  cellAt(px: number, py: number): number | null {
    const island = this.island;
    if (!island) return null;
    const scale = 1 / this.engine.getHardwareScalingLevel();
    const ray = this.scene.createPickingRay(px * scale, py * scale, Matrix.Identity(), this.camera.camera);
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
        const n = island.size;
        return Math.round(toGridY(z, n)) * n + Math.round(toGridX(x, n));
      }
      previous = t;
    }
    return null;
  }

  private heightOn(o: Vector3, d: Vector3, t: number): number {
    return surfaceAt(this.island!, o.x + d.x * t, o.z + d.z * t);
  }
}
