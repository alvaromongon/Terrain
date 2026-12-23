import '@babylonjs/core/Culling/ray';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Island } from '../gen/island';
import { surfaceAt, toWorldX, toWorldZ, WORLD } from './space';

/** Cámara de juego de estrategia: arrastrar desplaza, botón derecho gira, rueda acerca. */
export class MapCamera {
  readonly camera: ArcRotateCamera;
  /** Giro mantenido desde los botones de pantalla: -1, 0 o 1. */
  turning = 0;
  private readonly keys = new Set<string>();

  constructor(scene: Scene, canvas: HTMLCanvasElement, private readonly island: () => Island | null) {
    const camera = new ArcRotateCamera('camera', 0, 0, 1, Vector3.Zero(), scene);
    camera.minZ = 0.5;
    camera.maxZ = 5000;
    camera.fov = 0.7;
    camera.lowerRadiusLimit = 5;
    camera.upperRadiusLimit = 460;
    camera.lowerBetaLimit = 0.05;
    camera.upperBetaLimit = 1.42;
    camera.wheelDeltaPercentage = 0.012;
    camera.pinchDeltaPercentage = 0.006;
    camera.panningInertia = 0.85;
    camera.panningAxis = new Vector3(1, 0, 1);
    camera.mapPanning = true;
    camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
    camera.attachControl(true, false, 0);
    // El mapa de entradas por defecto gira con el izquierdo, y esa regla ganaría al desplazamiento.
    const rotate = camera.movement.input.getEntry('pointer', 'rotate', { modifiers: {} });
    if (rotate && 'button' in rotate) rotate.button = 2;
    this.camera = camera;
    this.reset();

    canvas.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    scene.onBeforeRenderObservable.add(() => this.update(scene.getEngine().getDeltaTime() / 1000));
  }

  reset(): void {
    const { camera } = this;
    camera.alpha = -Math.PI / 2 - 0.35;
    camera.beta = 0.86;
    // En pantallas verticales hay que alejarse para que quepa la isla.
    const aspect = camera.getEngine().getAspectRatio(camera);
    const { x, z, extent } = this.landBounds();
    camera.radius = Math.min(440, extent * 1.45 * Math.max(1, 1.25 / aspect));
    // Un poco al sur del centro: deja sitio a los controles, que van abajo.
    camera.target.set(x, 0, z - extent * 0.08);
  }

  private landBounds(): { x: number; z: number; extent: number } {
    const island = this.island();
    if (!island) return { x: 0, z: 0, extent: WORLD * 0.6 };
    const n = island.size;
    let [west, east, north, south] = [n, 0, n, 0];
    for (let i = 0; i < n * n; i++) {
      if (island.height[i] <= 0) continue;
      const x = i % n;
      const y = (i / n) | 0;
      west = Math.min(west, x);
      east = Math.max(east, x);
      north = Math.min(north, y);
      south = Math.max(south, y);
    }
    return {
      x: toWorldX((west + east) / 2, n),
      z: toWorldZ((north + south) / 2, n),
      extent: (Math.max(east - west, south - north) / n) * WORLD,
    };
  }

  private update(dt: number): void {
    const { camera, keys } = this;
    const axis = (minus: string[], plus: string[]) =>
      Number(plus.some((k) => keys.has(k))) - Number(minus.some((k) => keys.has(k)));

    // Escala el desplazamiento con el zoom: el mapa sigue al cursor a cualquier distancia.
    const pixels = camera.getEngine().getRenderHeight() * camera.getEngine().getHardwareScalingLevel();
    camera.panningSensibility = pixels / (2 * Math.tan(camera.fov / 2) * camera.radius * (1 - camera.panningInertia));

    camera.alpha += (axis(['KeyQ'], ['KeyE']) + this.turning) * dt * 1.4;
    const right = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const ahead = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const step = camera.radius * dt * 0.8;
    const [c, s] = [Math.cos(camera.alpha), Math.sin(camera.alpha)];
    camera.target.x += (-c * ahead - s * right) * step;
    camera.target.z += (-s * ahead + c * right) * step;

    const limit = WORLD * 0.42;
    camera.target.x = Math.min(limit, Math.max(-limit, camera.target.x));
    camera.target.z = Math.min(limit, Math.max(-limit, camera.target.z));

    // De cerca hace falta ver a un palmo; de lejos, precisión para que el agua no parpadee.
    camera.minZ = Math.min(1, Math.max(0.1, camera.radius * 0.02));

    const island = this.island();
    if (!island) return;
    const ease = 1 - Math.exp(-dt * 6);
    camera.target.y += (surfaceAt(island, camera.target.x, camera.target.z) - camera.target.y) * ease;
    // No atravesar las montañas: si hace falta, la cámara se levanta.
    const { x, z } = camera.position;
    const clearance = surfaceAt(island, x, z) + 1.2 - camera.target.y;
    if (clearance > camera.radius * Math.cos(camera.beta)) {
      camera.beta = Math.acos(Math.min(0.99, clearance / camera.radius));
    }
  }
}
