import { bots, type Bot } from './bots';
import { TribeGame, type End, type View } from './game';
import { atYear, makeWorld, SIZE, startYears, type SiteId, type World } from './world';

/** Las islas con las que se ajustan las reglas. */
export const ISLANDS = Array.from({ length: 20 }, (_, k) => `isla-${k + 1}`);

export interface Played {
  bot: string;
  site: SiteId;
  end: End;
  years: number;
}

/** Una partida entera de un bot. */
export function play(world: World, bot: Bot): Played {
  const views = Object.fromEntries(world.sites.map((s) => [s.id, new TribeGame(world, s.id).view()])) as Record<SiteId, View>;
  const site = bot.site(views);
  const game = new TribeGame(world, site);
  let years = 1;
  while (!game.end) years = game.decide(bot.plan(game.view())).year;
  return { bot: bot.name, site, end: game.end, years };
}

/** Todos los bots en una isla, desde `starts` años de inicio distintos. */
export function playIsland(seed: number, starts: number, size = SIZE): Played[] {
  let world = makeWorld(seed, size);
  return startYears(world.ecosystem.climateSeed, starts).flatMap((year) => {
    // Los años van a más: se sigue desde el anterior en vez de volver al principio.
    world = atYear(world, year);
    return bots(seed + year).map((bot) => play(world, bot));
  });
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

/** B1: partidas que gana el lector menos las que gana el de corto plazo, en puntos. */
export function b1(tallies: Tally[]): number {
  const rate = (name: string) => {
    const t = tallies.find((entry) => entry.bot === name)!;
    return (100 * t.wins) / t.games;
  };
  return rate('lector') - rate('a corto plazo');
}
