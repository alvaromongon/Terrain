import type { LifeState } from './ecosystem';

const percent = (v: number) => `${Math.round(v * 100)} %`;

/**
 * Qué ha cambiado en una celda del ecosistema respecto al año 0, y por qué. Solo lo que se nota:
 * una isla sana no tiene nada que contar.
 */
export function explain(before: LifeState, now: LifeState, cell: number): string[] {
  const lines: string[] = [];
  const soilLeft = before.soil[cell] > 0.05 ? now.soil[cell] / before.soil[cell] : 1;
  const wooded = before.forest[cell] > 0.15;
  const forestLeft = wooded ? now.forest[cell] / before.forest[cell] : 1;

  if (now.scorch[cell] > 0.15) lines.push('Ha ardido hace poco');
  if (forestLeft < 0.85) {
    lines.push(`Queda el ${percent(forestLeft)} del bosque: ${
      soilLeft < 0.6 ? 'sin suelo donde enraizar, apenas vuelve'
      : now.grass[cell] > 0.4 ? 'ahora manda el pasto; los árboles vuelven desde los bordes'
      : 'se está recuperando'}`);
  }
  if (soilLeft < 0.93) lines.push(`Ha perdido el ${percent(1 - soilLeft)} del suelo: sin plantas que lo sujeten, la lluvia lo arrastra`);
  // Un hilo de agua no es un arroyo: solo se habla de él si allí se junta la de muchas celdas.
  const streamLeft = before.stream[cell] > 8 ? now.stream[cell] / before.stream[cell] : 1;
  if (streamLeft < 0.85) lines.push(`En la seca baja un ${percent(1 - streamLeft)} menos de agua: arriba la lluvia escurre en vez de calar`);
  return lines;
}
