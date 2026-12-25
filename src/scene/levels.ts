/** Qué se rotula a cada altura: de lejos la isla entera, después una cuenca y de cerca el paisaje. */
export interface Levels {
  /** Nombre de las cuencas y lo que hay en ellas, y el viento. */
  island: number;
  /** Ríos, cumbres, vegas y calas. */
  basin: number;
}

const ISLAND = 125;
const VALLEY = 32;
/** Ancho del relevo entre alturas, en proporción a la distancia. */
const BLEND = 0.18;

const ramp = (from: number, to: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export function levelsAt(reach: number): Levels {
  const island = ramp(ISLAND * (1 - BLEND), ISLAND * (1 + BLEND), reach);
  return { island, basin: (1 - island) * ramp(VALLEY * (1 - BLEND), VALLEY * (1 + BLEND), reach) };
}

/** Distancia que cuenta para el nivel: en una pantalla vertical hay que alejarse más para ver lo mismo. */
export const reachOf = (radius: number, aspect: number) => radius * Math.min(1, aspect / 1.25);
