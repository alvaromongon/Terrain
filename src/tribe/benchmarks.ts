/** Las cuentas de los benchmarks de la dinámica, explicadas en `docs/marcador.md`. */
import { cautious, feed, fixedPlan, reader, shortSighted } from './bots';
import type { TribeGame, View } from './game';
import type { Played } from './match';
import { CANOE_WOOD, idle, SAIL, START, TASKS, type Plan } from './rules';

/** Los umbrales de la spec, revisados una sola vez con la primera medida: ya no cambian. B3 se anota sin umbral. */
export const THRESHOLDS = {
  /** Puntos que el lector saca, como poco, a la mejor estrategia que no lee la isla. */
  b1: 15,
  /** Parte de las islas en que manda, como mucho, el mismo plan. */
  b2: 40,
  /** Parte que se adivina, como mucho, por encima del final más común, y lo que tiene que ganar el lector para que valga. */
  b4: 50,
  b4Wins: [30, 80],
} as const;

/** B2: el plan fijo que gana (o empata en cabeza) en más islas, y en qué parte de ellas. `islands` son victorias por plan. */
export function b2(islands: Record<string, number>[]): { plan: string | null; share: number } {
  const led = new Map<string, number>();
  for (const wins of islands) {
    const best = Math.max(...Object.values(wins));
    for (const [plan, n] of Object.entries(wins)) if (best > 0 && n === best) led.set(plan, (led.get(plan) ?? 0) + 1);
  }
  let top: { plan: string | null; share: number } = { plan: null, share: 0 };
  for (const [plan, n] of led) if ((100 * n) / islands.length > top.share) top = { plan, share: (100 * n) / islands.length };
  return top;
}

/** Un reparto probado y lo bien que deja la partida, de 0 (perdida) a 1 (ganada). */
export interface Option {
  plan: Plan;
  value: number;
}

/** Valores a esta distancia o menos cuentan como igualados, y a esta o más, como claramente peores. */
export const TIE = 0.05;
export const WORSE = 0.15;
/** Cuántos años juega el bot lector tras cada opción antes de valorarla. */
export const LOOKAHEAD = 5;

/** Dos repartos son distintos si cambian de sitio al menos a la cuarta parte de la gente. */
function differ(a: Plan, b: Plan): boolean {
  const sum = (plan: Plan) => TASKS.reduce((n, task) => n + plan[task], 0);
  const more = TASKS.reduce((n, task) => n + Math.max(0, a[task] - b[task]), 0);
  const less = TASKS.reduce((n, task) => n + Math.max(0, b[task] - a[task]), 0);
  return 4 * Math.max(more, less) >= Math.max(sum(a), sum(b), 1);
}

/** Hay decisión difícil si la mejor opción casi empata con otra distinta y alguna es claramente peor. */
export function hardYear(options: Option[]): boolean {
  const [best, ...rest] = [...options].sort((a, b) => b.value - a.value);
  const rival = rest.find((option) => differ(best.plan, option.plan));
  return !!rival && best.value - rival.value <= TIE && rest.some((option) => best.value - option.value >= WORSE);
}

/** B3: parte de los años mirados con una decisión difícil, en puntos. */
export function b3(games: { hard: number; years: number }[]): number | null {
  const years = games.reduce((a, g) => a + g.years, 0);
  return years ? (100 * games.reduce((a, g) => a + g.hard, 0)) / years : null;
}

/** Los repartos que se comparan cada año: los de los bots que piensan, todo a la comida y mitad y mitad. */
export function options(view: View): Plan[] {
  const half = Math.floor(view.people / 2);
  const food = feed(view, Infinity).plan;
  const split = { ...idle(), fish: half - Math.floor(half / 2), gather: Math.floor(half / 2), fell: Math.floor((view.people - half) / 2) };
  split.build = view.people - half - split.fell;
  return [reader.plan(view), shortSighted.plan(view), cautious.plan(view), fixedPlan.plan(view), food, split];
}

/** Lo bien que va una partida: ganada 1, perdida 0 y, a medias, lo que tiene de canoa, gente y comida. */
function worth(game: TribeGame): number {
  if (game.end) return game.end.won ? 1 : 0;
  const { canoe, wood, people, food } = game.view();
  return (0.9 * (Math.min(1, canoe + wood / CANOE_WOOD / 2) + Math.min(1, people / START.people) + Math.min(1, food / (SAIL.rations * people)))) / 3;
}

/**
 * Prueba cada opción en una copia de la partida y deja que el lector la siga `lookahead` años. La copia
 * trae el tiempo que de verdad va a venir: mide lo que vale cada opción, no lo que se podía saber.
 */
export function weigh(game: TribeGame, lookahead = LOOKAHEAD): Option[] {
  return options(game.view()).map((plan) => {
    const copy = game.fork();
    copy.decide(plan);
    for (let turns = 1; turns < 2 * lookahead && !copy.end; turns++) copy.decide(reader.plan(copy.view()));
    return { plan, value: worth(copy) };
  });
}

/** Lo que se mira a mitad de partida para acertar el final. */
export function snapshot({ people, food, canoe, wood, forest, fish }: View, site: string): number[] {
  return [people, food / Math.max(1, people), canoe, wood / CANOE_WOOD, forest, fish, ...['valley', 'coast', 'highland'].map((id) => Number(id === site))];
}

/** Lo que se veía a mitad de una partida: antes de la decisión que la parte en dos. */
const halfway = (game: Played) => game.states[game.states.length >> 1];

/**
 * B4: por cada isla, cuántos finales acierta a mitad de partida lo aprendido en las demás, y cuántos
 * acertaría decir siempre el final más común. La mitad es la de cada partida, y en lo que se mira no va
 * el año, que diría cuánto ha durado.
 */
export function b4(islands: Played[][]): { hits: number; games: number; common: number }[] {
  return islands.map((tested, k) => {
    const learned = islands.filter((_, i) => i !== k).flat();
    const found = { hits: 0, games: 0, common: 0 };
    if (!learned.length) return found;
    const columns = halfway(learned[0]).map((_, c) => {
      const values = learned.map((g) => halfway(g)[c]);
      const mean = values.reduce((a, v) => a + v, 0) / values.length;
      return { mean, scale: Math.sqrt(values.reduce((a, v) => a + (v - mean) * (v - mean), 0) / values.length) || 1 };
    });
    const place = (state: number[]) => state.map((v, c) => (v - columns[c].mean) / columns[c].scale);
    const examples = learned.map((g) => ({ at: place(halfway(g)), won: g.end.won }));
    const usual = 2 * examples.filter((e) => e.won).length > examples.length;
    // Vecinos más parecidos: impar, para que no empaten, y como mucho 15.
    const neighbours = Math.min(15, 2 * Math.floor(examples.length / 6) + 1);
    for (const game of tested) {
      const at = place(halfway(game));
      const near = examples
        .map((e) => ({ won: e.won, gap: e.at.reduce((a, v, c) => a + (v - at[c]) * (v - at[c]), 0) }))
        .sort((a, b) => a.gap - b.gap)
        .slice(0, neighbours);
      const guess = 2 * near.filter((e) => e.won).length > near.length;
      found.games++;
      found.hits += Number(guess === game.end.won);
      found.common += Number(usual === game.end.won);
    }
    return found;
  });
}

/** De los finales que no acertaría decir siempre el más común, qué parte adivina B4, en puntos. */
export function beyond(islands: { hits: number; games: number; common: number }[]): number | null {
  const sum = (key: 'hits' | 'games' | 'common') => islands.reduce((a, g) => a + g[key], 0);
  const open = sum('games') - sum('common');
  return open > 0 ? Math.max(0, (100 * (sum('hits') - sum('common'))) / open) : null;
}

/** De las partidas que iban bien cuando llegó un golpe sin aviso, cuántas acaban ganando. */
export function comebacks(played: Played[]): { saved: number; struck: number } {
  const struck = played.filter((g) => g.struck);
  return { saved: struck.filter((g) => g.end.won).length, struck: struck.length };
}

/** De cada cien personas enviadas, cuántas van a cada tarea (en el orden de `TASKS`). */
export function usage(played: Played[]): { all: number[]; won: number[] } {
  const share = (games: Played[]) => {
    const sent = TASKS.map((_, k) => games.reduce((a, g) => a + g.sent[k], 0));
    const total = sent.reduce((a, n) => a + n, 0);
    return sent.map((n) => (total ? (100 * n) / total : 0));
  };
  return { all: share(played), won: share(played.filter((g) => g.end.won)) };
}

/** Cuántos sorteos de islas se hacen para el margen de error. */
const RESAMPLES = 1000;

/**
 * Margen de error del 90 %: repite `stat` sorteando las islas con repetición (bootstrap). Se sortean islas,
 * y no partidas, porque las de una misma isla se parecen. Con la misma semilla, siempre da lo mismo.
 */
export function interval<T>(islands: T[], stat: (picked: T[]) => number | null): [number, number] | null {
  let state = 1;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const found: number[] = [];
  for (let k = 0; k < RESAMPLES && islands.length; k++) {
    const value = stat(islands.map(() => islands[Math.floor(next() * islands.length)]));
    if (value !== null) found.push(value);
  }
  if (!found.length) return null;
  found.sort((a, b) => a - b);
  return [found[Math.floor(found.length * 0.05)], found[Math.ceil(found.length * 0.95) - 1]];
}
