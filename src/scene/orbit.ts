/** Punto o vector del mundo. */
export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** Cámara que mira a `target` desde una distancia; los ángulos son los de ArcRotateCamera. */
export interface Orbit {
  alpha: number;
  beta: number;
  radius: number;
  target: Vec;
}

/** Ángulo con el norte arriba. */
export const NORTH = -Math.PI / 2;

/** De la cámara hacia lo que mira, y los ejes derecho y vertical de la pantalla. */
function axes(alpha: number, beta: number): { forward: Vec; right: Vec; up: Vec } {
  const [ca, sa, cb, sb] = [Math.cos(alpha), Math.sin(alpha), Math.cos(beta), Math.sin(beta)];
  return {
    forward: { x: -ca * sb, y: -cb, z: -sa * sb },
    right: { x: -sa, y: 0, z: ca },
    up: { x: -ca * cb, y: sb, z: -sa * cb },
  };
}

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z;

export function eyeOf({ alpha, beta, radius, target }: Orbit): Vec {
  const { forward } = axes(alpha, beta);
  return { x: target.x - forward.x * radius, y: target.y - forward.y * radius, z: target.z - forward.z * radius };
}

/** Acerca o aleja en línea recta hacia `anchor`, que no se mueve de su sitio en la pantalla. */
export function zoomAt(o: Orbit, anchor: Vec, factor: number): void {
  o.radius *= factor;
  for (const k of ['x', 'y', 'z'] as const) o.target[k] = anchor[k] + (o.target[k] - anchor[k]) * factor;
}

/** Gira e inclina alrededor de `pivot`, que tampoco se mueve en la pantalla. */
export function turnAround(o: Orbit, pivot: Vec, alpha: number, beta: number): void {
  const eye = eyeOf(o);
  const from = axes(o.alpha, o.beta);
  const to = axes(alpha, beta);
  const v = { x: pivot.x - eye.x, y: pivot.y - eye.y, z: pivot.z - eye.z };
  // El punto conserva sus coordenadas vistas desde la cámara; solo cambian los ejes.
  const [r, u, f] = [dot(v, from.right), dot(v, from.up), dot(v, from.forward) - o.radius];
  for (const k of ['x', 'y', 'z'] as const) o.target[k] = pivot[k] - to.right[k] * r - to.up[k] * u - to.forward[k] * f;
  o.alpha = alpha;
  o.beta = beta;
}
