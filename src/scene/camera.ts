import '@babylonjs/core/Culling/ray';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Island } from '../gen/island';
import { surfaceAt, toWorldX, toWorldZ, WORLD } from './space';

/** Más cerca, la cámara se mete entre las copas de los árboles. */
const MIN_RADIUS = 6;
const MAX_RADIUS = 460;

/** Eventos propios de Safari, sin tipos en el DOM estándar. */
interface SafariGesture extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}

/** Cámara de juego de estrategia: arrastrar desplaza, botón derecho gira, rueda acerca. */
export class MapCamera {
  readonly camera: ArcRotateCamera;
  /** Giro mantenido desde los botones de pantalla: -1, 0 o 1. */
  turning = 0;
  private readonly keys = new Set<string>();
  /** Zoom en curso: distancia a la que se quiere llegar y punto del suelo que debe quedarse quieto. */
  private zoom: { radius: number; px: number; py: number; anchor: Vector3 | null } | null = null;

  constructor(
    scene: Scene,
    canvas: HTMLCanvasElement,
    private readonly island: () => Island | null,
    private readonly pick: (px: number, py: number) => Vector3 | null,
  ) {
    const camera = new ArcRotateCamera('camera', 0, 0, 1, Vector3.Zero(), scene);
    camera.minZ = 0.5;
    camera.maxZ = 5000;
    camera.fov = 0.7;
    camera.lowerRadiusLimit = MIN_RADIUS;
    camera.upperRadiusLimit = MAX_RADIUS;
    camera.lowerBetaLimit = 0.05;
    camera.upperBetaLimit = 1.42;
    camera.pinchDeltaPercentage = 0.006;
    camera.panningInertia = 0.85;
    camera.panningAxis = new Vector3(1, 0, 1);
    camera.mapPanning = true;
    camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
    camera.inputs.removeByType('ArcRotateCameraMouseWheelInput');
    camera.attachControl(true, false, 0);
    // El mapa de entradas por defecto gira con el izquierdo, y esa regla ganaría al desplazamiento.
    const rotate = camera.movement.input.getEntry('pointer', 'rotate', { modifiers: {} });
    if (rotate && 'button' in rotate) rotate.button = 2;
    this.camera = camera;
    this.reset();

    this.listenZoom(canvas);
    canvas.addEventListener('pointerdown', () => (this.zoom = null));
    canvas.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    scene.onBeforeRenderObservable.add(() => this.update(scene.getEngine().getDeltaTime() / 1000));
  }

  /** Acerca (factor < 1) o aleja la cámara manteniendo fijo el suelo bajo el punto dado. */
  zoomBy(factor: number, px: number, py: number): void {
    const from = this.zoom?.radius ?? this.camera.radius;
    const radius = Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, from * factor));
    const same = this.zoom && Math.hypot(this.zoom.px - px, this.zoom.py - py) < 4;
    // Durante un mismo gesto se conserva el ancla: volver a buscarla acumularía deriva.
    this.zoom = same ? { ...this.zoom!, radius } : { radius, px, py, anchor: this.pick(px, py) };
  }

  /**
   * El pellizco del trackpad llega como rueda con ctrlKey y, en Safari, como eventos `gesture`.
   * Si no se cancelan en todo el documento, el navegador amplía la página en vez del mapa.
   */
  private listenZoom(canvas: HTMLCanvasElement): void {
    document.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && e.target !== canvas) return;
      e.preventDefault();
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 400 : 1;
      const delta = Math.min(150, Math.max(-150, e.deltaY * unit));
      // El pellizco manda deltas muy pequeños; una muesca de ratón con ctrl, grandes.
      const pinch = e.ctrlKey && Math.abs(delta) < 50;
      this.zoomBy(Math.exp(delta * (pinch ? 0.012 : 0.0018)), e.clientX, e.clientY);
    }, { passive: false });

    let last = 1;
    const gesture = (type: string, handle: (e: SafariGesture) => void) =>
      document.addEventListener(type, (e) => {
        e.preventDefault();
        // En pantallas táctiles el pellizco ya llega por los punteros.
        if (navigator.maxTouchPoints === 0) handle(e as SafariGesture);
      }, { passive: false });
    gesture('gesturestart', () => (last = 1));
    gesture('gesturechange', (e) => {
      this.zoomBy(last / e.scale, e.clientX, e.clientY);
      last = e.scale;
    });
    gesture('gestureend', () => {});
  }

  reset(): void {
    const { camera } = this;
    this.zoom = null;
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

    if (this.zoom) {
      const { radius, anchor } = this.zoom;
      const before = camera.radius;
      camera.radius += (radius - before) * (1 - Math.exp(-dt * 14));
      if (anchor) {
        const k = camera.radius / before;
        camera.target.x = anchor.x + (camera.target.x - anchor.x) * k;
        camera.target.z = anchor.z + (camera.target.z - anchor.z) * k;
      }
    }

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
    this.holdAnchor();
  }

  /** Corrige lo que se haya movido el suelo bajo el cursor y da por acabado el zoom. */
  private holdAnchor(): void {
    const { camera, zoom } = this;
    if (!zoom) return;
    const now = zoom.anchor && this.pick(zoom.px, zoom.py);
    let error = 0;
    if (zoom.anchor && now) {
      const dx = zoom.anchor.x - now.x;
      const dz = zoom.anchor.z - now.z;
      error = Math.hypot(dx, dz);
      // Un salto grande es que una cresta ha tapado el ancla: mejor soltarla.
      if (error < camera.radius * 0.5) {
        camera.target.x += dx;
        camera.target.z += dz;
      } else {
        zoom.anchor = null;
      }
    }
    if (Math.abs(camera.radius - zoom.radius) < zoom.radius * 0.002 && error < camera.radius * 0.002) this.zoom = null;
  }
}
