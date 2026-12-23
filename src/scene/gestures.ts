/** Punto de la pantalla, en píxeles CSS. */
export interface Point {
  x: number;
  y: number;
}

export interface Pair {
  middle: Point;
  distance: number;
  angle: number;
}

export function pair(a: Point, b: Point): Pair {
  return {
    middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

/** Diferencia entre dos ángulos por el camino corto. */
export function turn(from: number, to: number): number {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}

/** Recorrido a partir del cual se decide qué quiere hacer quien toca con dos dedos. */
const DECIDE = 12;

/**
 * Dos dedos a la par en vertical inclinan la vista; cualquier otra cosa acerca, gira y desplaza.
 * Devuelve null mientras no se hayan movido lo suficiente.
 */
export function classify(startA: Point, startB: Point, a: Point, b: Point): 'tilt' | 'pinch' | null {
  const [ax, ay, bx, by] = [a.x - startA.x, a.y - startA.y, b.x - startB.x, b.y - startB.y];
  if (Math.max(Math.hypot(ax, ay), Math.hypot(bx, by)) < DECIDE) return null;
  const sideBySide = Math.abs(startA.x - startB.x) > Math.abs(startA.y - startB.y);
  const vertical = Math.abs(ay) > 2 * Math.abs(ax) && Math.abs(by) > 2 * Math.abs(bx);
  const together = ay * by > 0 && Math.min(Math.abs(ay), Math.abs(by)) > 0.4 * Math.max(Math.abs(ay), Math.abs(by));
  return sideBySide && vertical && together ? 'tilt' : 'pinch';
}

/** Giro que se ignora al pellizcar: casi nadie mueve los dedos en línea recta. */
const LOOSE = 0.14;

/** Giro que se aplica al mapa, sin salto al superar la holgura. */
export const effectiveTurn = (angle: number) => Math.sign(angle) * Math.max(0, Math.abs(angle) - LOOSE);
