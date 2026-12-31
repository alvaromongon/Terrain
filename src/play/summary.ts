import { TribeGame, type End } from '../tribe/game';
import { idle, RULES_VERSION, TASKS, type Plan } from '../tribe/rules';
import { atYear, makeWorld, type SiteId } from '../tribe/world';

/**
 * Lo que se copia y se envía al acabar: basta para repetir la partida y no lleva nada de quien juega.
 * Cada decisión es la gente de cada tarea, en el orden de `TASKS`.
 */
export interface Summary {
  reglas: string;
  isla: number;
  inicio: number;
  sitio: SiteId;
  decisiones: number[][];
  final: { ganada: boolean; causa: End['cause'] };
  años: number;
  minutos: number;
}

export const toRow = (plan: Plan): number[] => TASKS.map((task) => plan[task]);
const toPlan = (row: number[]): Plan => Object.assign(idle(), Object.fromEntries(TASKS.map((task, k) => [task, row[k]])));

/** La partida de un resumen, jugada otra vez. */
export function replay(summary: Summary, make = makeWorld): TribeGame {
  if (summary.reglas !== RULES_VERSION) throw new Error(`El resumen es de las reglas ${summary.reglas}, y estas son las ${RULES_VERSION}`);
  const game = new TribeGame(atYear(make(summary.isla), summary.inicio), summary.sitio);
  for (const row of summary.decisiones) game.decide(toPlan(row));
  return game;
}
