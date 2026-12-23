import '@babylonjs/core/Culling/ray';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Island } from '../gen/island';
import { classify, effectiveTurn, pair, turn, type Pair, type Point } from './gestures';
import { surfaceAt, toWorldX, toWorldZ, WORLD } from './space';

/** Más cerca, la cámara se mete entre las copas de los árboles. */
const MIN_RADIUS = 6;
const MAX_RADIUS = 460;
const clampRadius = (radius: number) => Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, radius));

/** Eventos propios de Safari, sin tipos en el DOM estándar. */
interface SafariGesture extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}

/** Radianes por píxel al girar e inclinar arrastrando. */
const ROTATE_SPEED = 0.006;
/** Cuánto tarda en pararse el mapa al soltarlo en movimiento. */
const GLIDE = 5;

/** Gesto con uno o dos punteros. `grab` es el punto del mapa que debe seguir bajo el dedo. */
type Gesture =
  | { kind: 'pan'; id: number; grab: Vector3 | null }
  | { kind: 'rotate'; id: number; last: Point }
  | {
      kind: 'two';
      ids: [number, number];
      start: [Point, Point];
      mode: 'tilt' | 'pinch' | null;
      from: Pair;
      radius: number;
      alpha: number;
      beta: number;
      grab: Vector3 | null;
    };

/**
 * Cámara de juego de estrategia: arrastrar desplaza, botón derecho gira, rueda acerca.
 * Con los dedos: uno desplaza; dos acercan, giran o, a la par en vertical, inclinan.
 */
export class MapCamera {
  readonly camera: ArcRotateCamera;
  /** Giro mantenido desde los botones de pantalla: -1, 0 o 1. */
  turning = 0;
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, Point>();
  private gesture: Gesture | null = null;
  /** Velocidad del mapa, en unidades por segundo: sigue un poco al soltarlo. */
  private readonly glide = { x: 0, z: 0 };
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
    // Sin attachControl: los controles de Babylon no dejan el punto agarrado bajo el dedo.
    camera.inputs.clear();
    this.camera = camera;
    this.reset();

    this.listenZoom(canvas);
    this.listenPointers(canvas);
    canvas.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    scene.onBeforeRenderObservable.add(() => this.update(scene.getEngine().getDeltaTime() / 1000));
  }

  /** Acerca (factor < 1) o aleja la cámara manteniendo fijo el suelo bajo el punto dado. */
  zoomBy(factor: number, px: number, py: number): void {
    const from = this.zoom?.radius ?? this.camera.radius;
    const radius = clampRadius(from * factor);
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

  private listenPointers(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      this.zoom = null;
      this.glide.x = this.glide.z = 0;
      const mouse = e.pointerType === 'mouse';
      if (mouse && e.button !== 0 && e.button !== 2) return;
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (mouse && (e.button === 2 || e.ctrlKey)) {
        this.gesture = { kind: 'rotate', id: e.pointerId, last: { x: e.clientX, y: e.clientY } };
      } else {
        this.regrab();
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (p) [p.x, p.y] = [e.clientX, e.clientY];
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(type, (e) => {
        if (!this.pointers.delete(e.pointerId)) return;
        const panned = this.gesture?.kind === 'pan';
        this.regrab();
        // Solo un arrastre simple sigue deslizando; al acabar un pellizco sobraría.
        if (!panned || this.gesture) this.glide.x = this.glide.z = 0;
      });
    }
  }

  /** Empieza el gesto que toca según los punteros apoyados. */
  private regrab(): void {
    const [first, second] = [...this.pointers];
    if (!first) {
      this.gesture = null;
    } else if (!second) {
      this.gesture = { kind: 'pan', id: first[0], grab: this.grabAt(first[1]) };
    } else {
      const { radius, alpha, beta } = this.camera;
      const from = pair(first[1], second[1]);
      this.gesture = {
        kind: 'two', ids: [first[0], second[0]], start: [{ ...first[1] }, { ...second[1] }],
        mode: null, from, radius, alpha, beta, grab: this.grabAt(from.middle),
      };
    }
  }

  private grabAt({ x, y }: Point): Vector3 | null {
    return this.pick(x, y) ?? this.onPlane({ x, y }, this.camera.target.y);
  }

  /** Dónde corta el rayo de la pantalla un plano horizontal; null si apunta al cielo o casi. */
  private onPlane({ x, y }: Point, height: number): Vector3 | null {
    const { camera } = this;
    const scale = 1 / camera.getEngine().getHardwareScalingLevel();
    const { origin, direction } = camera.getScene().createPickingRay(x * scale, y * scale, Matrix.Identity(), camera);
    if (direction.y > -0.03 || origin.y <= height) return null;
    return origin.add(direction.scale((height - origin.y) / direction.y));
  }

  /** Mueve la cámara para que el punto agarrado quede bajo el puntero. */
  private hold(grab: Vector3 | null, at: Point, dt: number): void {
    const now = grab && this.onPlane(at, grab.y);
    if (!grab || !now) return;
    const { target, radius } = this.camera;
    let [dx, dz] = [grab.x - now.x, grab.z - now.z];
    // Cerca del horizonte un píxel son kilómetros: se limita el salto.
    const cap = Math.min(1, radius / Math.max(1e-6, Math.hypot(dx, dz)));
    [dx, dz] = [dx * cap, dz * cap];
    target.x += dx;
    target.z += dz;
    const blend = 1 - Math.exp(-dt * 18);
    this.glide.x += (dx / dt - this.glide.x) * blend;
    this.glide.z += (dz / dt - this.glide.z) * blend;
  }

  private applyGesture(dt: number): void {
    const { camera, gesture, pointers } = this;
    if (!gesture) {
      const { glide } = this;
      camera.target.x += glide.x * dt;
      camera.target.z += glide.z * dt;
      const decay = Math.exp(-dt * GLIDE);
      glide.x *= decay;
      glide.z *= decay;
    } else if (gesture.kind === 'pan') {
      this.hold(gesture.grab, pointers.get(gesture.id)!, dt);
    } else if (gesture.kind === 'rotate') {
      const { x, y } = pointers.get(gesture.id)!;
      camera.alpha -= (x - gesture.last.x) * ROTATE_SPEED;
      this.tilt(camera.beta - (y - gesture.last.y) * ROTATE_SPEED);
      gesture.last = { x, y };
    } else {
      const [a, b] = gesture.ids.map((id) => pointers.get(id)!);
      gesture.mode ??= classify(...gesture.start, a, b);
      const now = pair(a, b);
      if (gesture.mode === 'tilt') {
        this.tilt(gesture.beta - (now.middle.y - gesture.from.middle.y) * ROTATE_SPEED);
      } else if (gesture.mode === 'pinch') {
        camera.radius = clampRadius((gesture.radius * gesture.from.distance) / now.distance);
        camera.alpha = gesture.alpha + effectiveTurn(turn(gesture.from.angle, now.angle));
        this.hold(gesture.grab, now.middle, dt);
      }
    }
  }

  private tilt(beta: number): void {
    const { camera } = this;
    camera.beta = Math.min(camera.upperBetaLimit!, Math.max(camera.lowerBetaLimit!, beta));
  }

  reset(): void {
    const { camera } = this;
    this.zoom = null;
    this.glide.x = this.glide.z = 0;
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

    camera.alpha += (axis(['KeyQ'], ['KeyE']) + this.turning) * dt * 1.4;
    const right = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const ahead = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const step = camera.radius * dt * 0.8;
    const [c, s] = [Math.cos(camera.alpha), Math.sin(camera.alpha)];
    camera.target.x += (-c * ahead - s * right) * step;
    camera.target.z += (-s * ahead + c * right) * step;
    this.applyGesture(Math.max(dt, 0.001));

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
