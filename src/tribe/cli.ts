import { hashSeed } from '../gen/random';
import { b1, ISLANDS, playIsland, tally, type Played } from './match';
import { RULES_VERSION } from './rules';

/** Juega todas las partidas y las resume. `log` enseña por dónde va. */
export function run({ islands = ISLANDS.length, starts = 10 } = {}, log: (text: string) => void = console.log): void {
  if (![islands, starts].every((n) => Number.isInteger(n) && n > 0)) throw new Error('Islas e inicios son enteros mayores que cero');
  islands = Math.min(islands, ISLANDS.length);
  const before = performance.now();
  const played: Played[] = [];
  for (const [k, name] of ISLANDS.slice(0, islands).entries()) {
    played.push(...playIsland(hashSeed(name), starts));
    log(`${k + 1}/${islands} ${name}`);
  }
  const tallies = tally(played);
  log(`\nReglas ${RULES_VERSION}: ${islands} islas, ${starts} inicios en cada una`);
  for (const { bot, games, wins, losses } of tallies) {
    const why = Object.entries(losses).sort((a, b) => b[1] - a[1]).map(([cause, n]) => `${cause} ${n}`).join(', ');
    log(`${bot.padEnd(14)} gana ${wins}/${games}${why ? ` · pierde por ${why}` : ''}`);
  }
  log(`B1: ${b1(tallies).toFixed(1)} puntos`);
  log(`Ha tardado ${((performance.now() - before) / 1000).toFixed(0)} s`);
}

/** Las cantidades escritas tras `npm run bots`. Lo que falta queda por defecto; lo que no es un número, `run` lo rechaza. */
export function quantities([islands, starts]: string[]): { islands?: number; starts?: number } {
  return {
    ...(islands !== undefined && { islands: Number(islands) }),
    ...(starts !== undefined && { starts: Number(starts) }),
  };
}
