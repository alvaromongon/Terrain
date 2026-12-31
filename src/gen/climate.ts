import { hash2 } from './random';

/** Una crecida excepcional cada tantos años, de media. */
const GREAT_FLOOD_EVERY = 50;
/** Cada cuántos años, de media, golpea la isla un ciclón de los que dañan el bosque. */
export const CYCLONE_EVERY = 25;
/**
 * El Niño llega una vez en cada tramo de estos años, unos flojos y otros fuertes. `drought`: lluvia que quita
 * el más fuerte. `bleaching`: fuerza a partir de la que el agua caliente blanquea coral: sin el
 * calentamiento de hoy, una vez por siglo o menos.
 */
export const NINO = { every: 5, drought: 0.42, bleaching: 0.97 };
/**
 * La señal del año seco: la fuerza de El Niño que viene, más un ruido de `noise` arriba o abajo que hace
 * que no acierte siempre. A partir de `weak` los alisios van flojos, y de `clear`, muy flojos.
 */
const SIGNAL = { noise: 0.45, weak: 0.3, clear: 0.6 };

/** Temporales que se piden a mano. */
export interface Asked {
  greatFlood?: boolean;
  cyclone?: boolean;
  nino?: boolean;
}

export type Signal = 'none' | 'weak' | 'clear';

/** La fuerza de El Niño que toca ese año, o 0 si no toca. Solo depende de la semilla y del año. */
function dueNino(seed: number, year: number): number {
  const span = Math.floor(year / NINO.every);
  return year - span * NINO.every === Math.floor(hash2(span, seed + 14) * NINO.every) ? 0.3 + 0.7 * hash2(span, seed + 15) : 0;
}

/** Si ese año trae un ciclón o una crecida excepcional, contando con que nadie los pida. */
export function strikes(seed: number, year: number): boolean {
  const { cyclone, greatFlood } = climate(seed, year, dueNino(seed, year - 1));
  return cyclone > 0 || greatFlood;
}

/**
 * El tiempo de un año. `before` es El Niño del año anterior; `settled`, si ya puede haber temporales;
 * `asked` trae los que se piden a mano.
 */
export function climate(seed: number, year: number, before: number, settled = true, asked: Asked = {}) {
  // Tras uno fuerte, el Pacífico se pasa al otro lado.
  const nino = asked.nino ? 1 : dueNino(seed, year) || (before > 0.55 ? -0.6 * before : 0);
  // Casi todos los ciclones son de los menos fuertes.
  const force = hash2(year, seed + 7);
  const cyclone = asked.cyclone ? 0.7 + 0.3 * force
    : settled && hash2(year, seed + 6) * CYCLONE_EVERY < 1 + 0.3 * nino ? 0.4 + 0.6 * force * force : 0;
  const greatFlood = asked.greatFlood || (settled && hash2(year, seed + 5) * GREAT_FLOOD_EVERY < 1);
  // Lluvia respecto a la normal: algo de azar y lo que diga el Pacífico. Hace falta un año de mucha para que el río se salga tanto.
  const usual = 0.86 + 0.3 * hash2(year, seed + 1) - (nino > 0 ? NINO.drought * nino * nino : 0.3 * nino);
  const rain = greatFlood ? 1.3 : usual + (cyclone > 0 ? 0.2 : 0);
  return { nino, cyclone, greatFlood, rain };
}

/**
 * Lo que aflojan los alisios en la seca anterior a `year`. Los temporales pedidos a mano no se anuncian.
 * Que se note con tanta antelación es una suposición.
 */
export function tradeWinds(seed: number, year: number): Signal {
  const strength = dueNino(seed, year) + SIGNAL.noise * (hash2(year, seed + 16) + hash2(year, seed + 17) - 1);
  return strength > SIGNAL.clear ? 'clear' : strength > SIGNAL.weak ? 'weak' : 'none';
}
