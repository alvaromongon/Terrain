import '@babylonjs/core/Culling/ray';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Island } from '../gen/island';
import { classify, effectiveTurn, pair, turn, type Pair, type Point } from './gestures';
import { levelsAt, reachOf, type Levels } from './levels';
import { eyeOf, NORTH, turnAround, zoomAt, type Orbit, type Vec } from './orbit';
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
const DEFAULT_TILT = 0.86;
/** Casi en vertical y casi a ras de suelo. */
const TOP_VIEW = 0.12;
const HORIZON = 1.3;
const MIN_TILT = 0.05;
const MAX_TILT = 1.42;

/** Gesto con uno o dos punteros. `grab` es el punto del mapa que debe seguir bajo el dedo. */
type Gesture =
  | { kind: 'pan'; id: number; grab: Vector3 | null }
  | { kind: 'rotate'; id: number; last: Point; pivot: Vector3 }
  | {
      kind: 'two';
      ids: [number, number];
      start: [Point, Point];
      mode: 'tilt' | 'pinch' | null;
      last: Pair;
      /** Giro acumulado de los dedos y el que ya se ha aplicado al mapa. */
      turned: number;
      applied: number;
      grab: Vector3 | null;
    };

/**
 * Cámara de juego de estrategia: arrastrar desplaza, botón derecho (o mayúsculas) gira, rueda acerca.
 * Todo ocurre alrededor de lo que se señala, que no se mueve de su sitio en la pantalla.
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
  /** Zoom en curso: lo que falta por acercar, en logaritmo, y el punto hacia el que se viaja. */
  private zoom: { left: number; px: number; py: number; anchor: Vector3 } | null = null;
  /** Vuelo en curso: hacia un punto, hacia una orientación o las dos cosas. */
  private flight: { target?: Vector3; radius?: number; alpha?: number; beta?: number } | null = null;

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
    // El límite de verdad es la distancia a lo que se señala: ver `zoomBy`.
    camera.lowerRadiusLimit = 0.5;
    camera.upperRadiusLimit = 2000;
    camera.lowerBetaLimit = MIN_TILT;
    camera.upperBetaLimit = MAX_TILT;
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

  /** Acerca (factor < 1) o aleja la cámara hacia el suelo que hay bajo el punto dado. */
  zoomBy(factor: number, px: number, py: number): void {
    this.flight = null;
    this.glide.x = this.glide.z = 0;
    const same = this.zoom && Math.hypot(this.zoom.px - px, this.zoom.py - py) < 4;
    const zoom = same ? this.zoom! : { left: this.zoom?.left ?? 0, px, py, anchor: this.grabAt({ x: px, y: py }) ?? this.camera.target.clone() };
    const distance = distanceTo(this.camera, zoom.anchor);
    const left = zoom.left + Math.log(factor);
    // Sin pasarse de cerca ni de lejos; si ya se está fuera del límite, solo se deja volver.
    zoom.left = Math.min(Math.max(left, Math.min(0, Math.log(MIN_RADIUS / distance))), Math.max(0, Math.log(MAX_RADIUS / distance)));
    this.zoom = zoom;
  }

  /** Vuela hasta dejar en el centro el punto señalado, bastante más cerca. */
  flyTo(px: number, py: number): void {
    const target = this.grabAt({ x: px, y: py });
    if (!target) return;
    this.zoom = null;
    const distance = Vector3.Distance(this.camera.position, target);
    this.flight = { target, radius: Math.max(MIN_RADIUS * 1.5, distance * 0.4) };
  }

  /** Pone el norte arriba, con la inclinación de partida. */
  faceNorth(): void {
    this.zoom = null;
    this.flight = { alpha: this.camera.alpha + turn(this.camera.alpha, NORTH), beta: DEFAULT_TILT };
  }

  /** Pasa a la siguiente inclinación: normal, horizonte, desde arriba. */
  nextTilt(): void {
    const now = this.flight?.beta ?? this.camera.beta;
    this.zoom = null;
    this.flight = { beta: now > 1.1 ? TOP_VIEW : now < 0.5 ? DEFAULT_TILT : HORIZON };
  }

  /** Cuánto está girado el mapa: 0 con el norte arriba. */
  get heading(): number {
    return turn(NORTH, this.camera.alpha);
  }

  /** A qué altura se está mirando el mapa. */
  get levels(): Levels {
    return levelsAt(this.reach);
  }

  /** Lo lejos que se está de lo que se mira, contando la forma de la pantalla. */
  get reach(): number {
    return reachOf(this.camera.radius, this.camera.getEngine().getAspectRatio(this.camera));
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
    canvas.addEventListener('dblclick', (e) => this.flyTo(e.clientX, e.clientY));
    canvas.addEventListener('pointerdown', (e) => {
      this.zoom = this.flight = null;
      this.glide.x = this.glide.z = 0;
      const mouse = e.pointerType === 'mouse';
      if (mouse && e.button !== 0 && e.button !== 2) return;
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (mouse && (e.button === 2 || e.ctrlKey || e.shiftKey)) {
        const last = { x: e.clientX, y: e.clientY };
        this.gesture = { kind: 'rotate', id: e.pointerId, last, pivot: this.grabAt(last) ?? this.camera.target.clone() };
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
      const last = pair(first[1], second[1]);
      this.gesture = {
        kind: 'two', ids: [first[0], second[0]], start: [{ ...first[1] }, { ...second[1] }],
        mode: null, last, turned: 0, applied: 0, grab: this.grabAt(last.middle),
      };
    }
  }

  /** Lo que hay bajo un punto de la pantalla: isla, mar cercano o, más allá del mapa, el nivel del mar. */
  private grabAt({ x, y }: Point): Vector3 | null {
    const point = this.pick(x, y) ?? this.onPlane({ x, y }, 0);
    // Hacia el horizonte el punto estaría a kilómetros: no sirve de referencia.
    return point && Vector3.Distance(point, this.camera.position) < MAX_RADIUS * 1.5 ? point : null;
  }

  /** Dónde corta el rayo de la pantalla un plano horizontal; null si apunta al cielo o casi. */
  private onPlane({ x, y }: Point, height: number): Vector3 | null {
    const { camera } = this;
    // En píxeles CSS: Babylon ya aplica la escala de la pantalla.
    const { origin, direction } = camera.getScene().createPickingRay(x, y, Matrix.Identity(), camera);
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
      turnAround(camera, gesture.pivot, camera.alpha - (x - gesture.last.x) * ROTATE_SPEED, tilted(camera.beta - (y - gesture.last.y) * ROTATE_SPEED));
      gesture.last = { x, y };
    } else {
      const [a, b] = gesture.ids.map((id) => pointers.get(id)!);
      gesture.mode ??= classify(...gesture.start, a, b);
      const now = pair(a, b);
      const pivot = gesture.grab ?? camera.target.clone();
      if (gesture.mode === 'tilt') {
        turnAround(camera, pivot, camera.alpha, tilted(camera.beta - (now.middle.y - gesture.last.middle.y) * ROTATE_SPEED));
      } else if (gesture.mode === 'pinch') {
        const distance = distanceTo(camera, pivot);
        zoomAt(camera, pivot, clampRadius((distance * gesture.last.distance) / now.distance) / distance);
        gesture.turned += turn(gesture.last.angle, now.angle);
        const total = effectiveTurn(gesture.turned);
        turnAround(camera, pivot, camera.alpha + total - gesture.applied, camera.beta);
        gesture.applied = total;
        // La cámara ya ha cambiado: hay que proyectar con la posición nueva.
        camera.getViewMatrix(true);
        this.hold(gesture.grab, now.middle, dt);
      }
      if (gesture.mode) gesture.last = now;
    }
  }

  reset(): void {
    const { camera } = this;
    this.zoom = this.flight = null;
    this.glide.x = this.glide.z = 0;
    camera.alpha = -Math.PI / 2 - 0.35;
    camera.beta = DEFAULT_TILT;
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
      const { left, anchor } = this.zoom;
      // El último trozo, de golpe: el resto sería imperceptible.
      const step = Math.abs(left) < 0.002 ? left : left * (1 - Math.exp(-dt * 14));
      zoomAt(camera, anchor, Math.exp(step));
      this.zoom.left -= step;
      if (this.zoom.left === 0) this.zoom = null;
    }
    if (this.flight) this.fly(dt);

    camera.alpha += (axis(['KeyQ'], ['KeyE']) + this.turning) * dt * 1.4;
    const right = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const ahead = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const step = Math.min(camera.radius, MAX_RADIUS) * dt * 0.8;
    if (right || ahead) this.flight = null;
    const [c, s] = [Math.cos(camera.alpha), Math.sin(camera.alpha)];
    camera.target.x += (-c * ahead - s * right) * step;
    camera.target.z += (-s * ahead + c * right) * step;
    this.applyGesture(Math.max(dt, 0.001));

    // Cerca se llega a cualquier rincón; de lejos, la isla no se pierde de vista.
    const far = Math.min(1, Math.max(0, (camera.radius - 110) / 310));
    const limit = WORLD * (0.6 - 0.48 * far * far * (3 - 2 * far));
    camera.target.x = Math.min(limit, Math.max(-limit, camera.target.x));
    camera.target.z = Math.min(limit, Math.max(-limit, camera.target.z));

    if (this.island()) this.ground();
    // De cerca hace falta ver a un palmo; de lejos, precisión para que el agua no parpadee.
    camera.minZ = Math.min(1, Math.max(0.1, camera.radius * 0.02));
  }

  private fly(dt: number): void {
    const { camera, flight } = this;
    if (!flight) return;
    const ease = 1 - Math.exp(-dt * 6);
    let left = 0;
    const approach = (from: number, to: number, scale: number) => {
      left = Math.max(left, Math.abs(to - from) / scale);
      return from + (to - from) * ease;
    };
    camera.alpha = approach(camera.alpha, flight.alpha ?? camera.alpha, 1);
    camera.beta = approach(camera.beta, flight.beta ?? camera.beta, 1);
    if (flight.target) {
      const { target } = camera;
      for (const k of ['x', 'y', 'z'] as const) target[k] = approach(target[k], flight.target[k], camera.radius);
      camera.radius = approach(camera.radius, flight.radius!, camera.radius);
    }
    if (left < 0.003) this.flight = null;
  }

  /**
   * Mantiene la cámara por encima del terreno y devuelve el centro de giro al suelo que se ve en
   * medio de la pantalla. Lo segundo no cambia la imagen: solo corre el centro por la línea de visión.
   */
  private ground(): void {
    const { camera } = this;
    const island = this.island()!;
    const eye = eyeOf(camera);
    const lift = surfaceAt(island, eye.x, eye.z) + 1.2 - eye.y;
    if (lift > 0) {
      camera.target.y += lift;
      eye.y += lift;
    }
    if (this.flight?.target) return;
    const [dx, dy, dz] = [(camera.target.x - eye.x) / camera.radius, (camera.target.y - eye.y) / camera.radius, (camera.target.z - eye.z) / camera.radius];
    const above = (t: number) => eye.y + dy * t - surfaceAt(island, eye.x + dx * t, eye.z + dz * t);
    let near = 0;
    for (let t = 0.5; t < MAX_RADIUS * 1.5; t += Math.max(0.3, t * 0.01)) {
      if (above(t) > 0) {
        near = t;
        continue;
      }
      let far = t;
      for (let k = 0; k < 10; k++) {
        const m = (near + far) / 2;
        if (above(m) > 0) near = m;
        else far = m;
      }
      camera.radius = far;
      camera.target.set(eye.x + dx * far, eye.y + dy * far, eye.z + dz * far);
      return;
    }
  }
}

const distanceTo = (orbit: Orbit, p: Vec) => {
  const eye = eyeOf(orbit);
  return Math.hypot(eye.x - p.x, eye.y - p.y, eye.z - p.z);
};

const tilted = (beta: number) => Math.min(MAX_TILT, Math.max(MIN_TILT, beta));
