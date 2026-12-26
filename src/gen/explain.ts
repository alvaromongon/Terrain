import { ECO_SCALE, type LifeState } from './ecosystem';

const percent = (v: number) => `${Math.round(v * 100)} %`;
const total = (field: Float32Array) => field.reduce((a, b) => a + b, 0);

/** Parte del agua habitual con la que un río deja de correr en la estación seca. */
export const DRY_BED = 0.6;
/** Ceniza a partir de la cual se nota en la tierra. */
const ASH_FELT = 0.12;
/** Cuánto mejora la tierra con toda la ceniza posible. */
export const ASH_BOOST = 0.35;
/** Agua por debajo de la cual no hay río, sino un hilo. */
const TRICKLE = 8;

/** Parte del agua habitual que baja en la seca por una celda de la malla base. */
export const streamLeft = (before: LifeState, now: LifeState, cell: number) =>
  before.stream[cell] > 0 ? now.stream[cell] / before.stream[cell] : 1;

/** Barro que lleva el agua por encima del habitual, de 0 a 1. */
export function muddiness(before: LifeState, now: LifeState, cell: number): number {
  const load = (s: LifeState) => s.silt[cell] / Math.max(0.01, s.stream[cell]);
  return Math.min(1, Math.max(0, load(now) - 1.6 * load(before)) / 0.015);
}

/** Lo mismo en el mar, por celda del ecosistema. */
export const murkiness = (before: LifeState, now: LifeState, at: number) =>
  Math.min(1, Math.max(0, now.mud[at] - 1.6 * before.mud[at]) / 0.04);

/**
 * Qué ha cambiado en una celda de la malla base respecto al año 0, y por qué. Solo lo que se nota:
 * una isla sana no tiene nada que contar.
 */
export function explain(before: LifeState, now: LifeState, cell: number): string[] {
  const lines: string[] = [];
  const n = Math.sqrt(now.stream.length);
  const at = ((((cell / n) | 0) / ECO_SCALE) | 0) * (n / ECO_SCALE) + (((cell % n) / ECO_SCALE) | 0);
  const soilLeft = before.soil[at] > 0.05 ? now.soil[at] / before.soil[at] : 1;
  const wooded = before.forest[at] > 0.15;
  const forestLeft = wooded ? now.forest[at] / before.forest[at] : 1;

  if (now.scorch[at] > 0.15) lines.push('Ha ardido hace poco');
  if (now.ash[at] > ASH_FELT) lines.push('La ceniza abona la tierra, pero solo unos años');
  if (forestLeft < 0.85) {
    lines.push(`Queda el ${percent(forestLeft)} del bosque: ${
      soilLeft < 0.6 ? 'sin suelo donde enraizar, apenas vuelve'
      : now.grass[at] > 0.4 ? 'ahora manda el pasto; los árboles vuelven desde los bordes'
      : 'se está recuperando'}`);
  }
  if (soilLeft < 0.93) lines.push(`Ha perdido el ${percent(1 - soilLeft)} del suelo: sin plantas que lo sujeten, la lluvia lo arrastra`);

  // El clic rara vez cae justo en el cauce: cuenta el río más grande de al lado.
  let river = cell;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const j = cell + dy * n + dx;
      if (before.stream[j] > before.stream[river]) river = j;
    }
  }
  if (before.soil[at] > 0 && before.stream[river] > TRICKLE) {
    const left = streamLeft(before, now, river);
    if (left < 0.85) {
      // Si a toda la isla le falta agua es el clima; si solo a este río, algo ha pasado arriba.
      const climate = total(now.stream) / total(before.stream);
      lines.push(`${left < DRY_BED ? 'El río se corta en la seca' : `En la seca el río baja con un ${percent(1 - left)} menos de agua`}: ${
        left < 0.9 * climate ? 'arriba faltan plantas y la lluvia escurre en vez de calar' : 'lleva tiempo lloviendo poco'}`);
    }
    if (muddiness(before, now, river) > 0.15) lines.push('El río baja turbio: arrastra el suelo perdido ladera arriba');
  }

  if (murkiness(before, now, at) > 0.15) lines.push('Agua turbia: los ríos traen el suelo que ha perdido la isla');
  if (now.coral[at] < 0.9) lines.push(`Queda el ${percent(now.coral[at])} del coral: el barro le tapa la luz, y tarda décadas en volver`);
  return lines;
}
