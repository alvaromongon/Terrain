import { hardYear, snapshot, weigh } from './benchmarks';
import { bots, PLANS, reader, type Bot } from './bots';
import { hashSeed } from '../gen/random';
import { TribeGame, type End, type View } from './game';
import { DOING_WELL, TASKS } from './rules';
import { atYear, makeWorld, SIZE, startYears, type SiteId, type World } from './world';

/** Las islas con las que se ajustan las reglas. */
export const ISLANDS = Array.from({ length: 20 }, (_, k) => `isla-${k + 1}`);

/** Las islas reservadas: solo se juegan al pedirlo, para comprobar que no se ha ajustado solo a las otras. */
export const RESERVED = Array.from({ length: 20 }, (_, k) => `reservada-${k + 1}`);

export interface Played {
  bot: string;
  site: SiteId;
  end: End;
  years: number;
  /** Personas-estación enviadas a cada tarea, en el orden de `TASKS`. */
  sent: number[];
  /** Si un golpe sin aviso llegó cuando la partida iba bien. */
  struck: boolean;
  /** Lo que se veía antes de cada decisión (`snapshot`). */
  states: number[][];
}

function begin(world: World, bot: Bot): TribeGame {
  const views = Object.fromEntries(world.sites.map((s) => [s.id, new TribeGame(world, s.id).view()])) as Record<SiteId, View>;
  return new TribeGame(world, bot.site(views));
}

/** Una partida entera de un bot. */
export function play(world: World, bot: Bot): Played {
  const game = begin(world, bot);
  const played: Omit<Played, 'end'> = { bot: bot.name, site: game.site.id, years: 1, sent: TASKS.map(() => 0), struck: false, states: [] };
  while (!game.end) {
    const view = game.view();
    played.states.push(snapshot(view, played.site));
    const plan = bot.plan(view);
    TASKS.forEach((task, k) => (played.sent[k] += plan[task]));
    const turn = game.decide(plan);
    played.years = turn.year;
    const well = view.people >= DOING_WELL.people && view.food >= DOING_WELL.rations * view.people;
    played.struck ||= well && (turn.cyclone > 0 || turn.greatFlood);
  }
  return { ...played, end: game.end };
}

/** Juega la partida del lector mirando, antes de cada año, si la decisión era difícil. */
export function playHard(world: World, lookahead?: number): { hard: number; years: number } {
  const game = begin(world, reader);
  const found = { hard: 0, years: 0 };
  while (!game.end) {
    if (game.view().season === 'rains') {
      found.years++;
      found.hard += Number(hardYear(weigh(game, lookahead)));
    }
    game.decide(reader.plan(game.view()));
  }
  return found;
}

/** Todo lo que se juega en una isla. Son datos planos: cada isla se puede jugar en su propio procesador. */
export interface IslandResult {
  /** Los cinco bots. */
  played: Played[];
  /** Victorias de cada reparto fijo y cada receta (`PLANS`). */
  plans: Record<string, number>;
  /** Años con decisión difícil en las partidas del lector miradas para B3. */
  hard: { hard: number; years: number }[];
}

export interface IslandOptions {
  starts: number;
  size?: number;
  /** En cuántos de los inicios se mira B3, que es lo que más cuesta, y con cuántos años por delante. */
  hardStarts?: number;
  lookahead?: number;
}

/** Los años de inicio de una isla, cada uno con su mundo. */
function* openings(seed: number, starts: number, size: number): Generator<[number, World]> {
  let world = makeWorld(seed, size);
  for (const year of startYears(world.ecosystem.climateSeed, starts)) {
    // Los años van a más: se sigue desde el anterior en vez de volver al principio.
    world = atYear(world, year);
    yield [year, world];
  }
}

/** Todos los bots en una isla, desde `starts` años de inicio distintos. */
export function playIsland(seed: number, starts: number, size = SIZE): Played[] {
  return [...openings(seed, starts, size)].flatMap(([year, world]) => bots(seed + year).map((bot) => play(world, bot)));
}

export function measureIsland(name: string, { starts, size = SIZE, hardStarts = 2, lookahead }: IslandOptions): IslandResult {
  const seed = hashSeed(name);
  const result: IslandResult = { played: [], plans: Object.fromEntries(PLANS.map((p) => [p.name, 0])), hard: [] };
  let k = 0;
  for (const [year, world] of openings(seed, starts, size)) {
    result.played.push(...bots(seed + year).map((bot) => play(world, bot)));
    for (const plan of PLANS) result.plans[plan.name] += Number(play(world, plan).end.won);
    if (k++ < hardStarts) result.hard.push(playHard(world, lookahead));
  }
  return result;
}

export interface Tally {
  bot: string;
  games: number;
  wins: number;
  /** Cuántas derrotas por cada causa. */
  losses: Record<string, number>;
}

export function tally(played: Played[]): Tally[] {
  const found = new Map<string, Tally>();
  for (const { bot, end } of played) {
    const entry = found.get(bot) ?? { bot, games: 0, wins: 0, losses: {} };
    found.set(bot, entry);
    entry.games++;
    if (end.won) entry.wins++;
    else entry.losses[end.cause] = (entry.losses[end.cause] ?? 0) + 1;
  }
  return [...found.values()];
}

/**
 * B1: partidas que gana el lector menos las de la mejor estrategia que no lee la isla, en puntos, y cuál es.
 * `plans` son victorias por plan, en tantas partidas como el lector. El azar no cuenta: no es una estrategia.
 */
export function b1(tallies: Tally[], plans: Record<string, number>): { points: number; rival: string } {
  const reading = tallies.find((t) => t.bot === reader.name)!;
  const rivals = [
    ...tallies.filter((t) => t !== reading && t.bot !== 'al azar').map((t) => ({ name: t.bot, rate: (100 * t.wins) / t.games })),
    ...Object.entries(plans).map(([name, wins]) => ({ name, rate: (100 * wins) / reading.games })),
  ];
  const best = rivals.reduce((a, b) => (b.rate > a.rate ? b : a));
  return { points: (100 * reading.wins) / reading.games - best.rate, rival: best.name };
}
