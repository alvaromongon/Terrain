/** Lo que hace `npm run bots`, sin tocar ficheros ni procesadores: eso es de `scripts/bots.mjs`. */
import { b2, b3, b4, beyond, comebacks, interval, THRESHOLDS, usage } from './benchmarks';
import { b1, ISLANDS, measureIsland, RESERVED, tally, type IslandOptions, type IslandResult, type Tally } from './match';
import { RULES_VERSION, TASKS } from './rules';

export { measureIsland };

export interface Options {
  islands?: number;
  starts?: number;
  reserved?: boolean;
  /** Qué se ha cambiado: con ello, la medida se apunta en el historial. */
  change?: string;
  size?: number;
  hardStarts?: number;
  lookahead?: number;
}

/** Una cifra y su margen de error del 90 %. */
export interface Measure {
  value: number;
  margin: [number, number];
}

export interface Report {
  reserved: boolean;
  islands: number;
  starts: number;
  bots: (Tally & { rate: Measure })[];
  b1: Measure;
  /** La mejor estrategia que no lee la isla. */
  rival: string;
  b2: Measure;
  plan: string | null;
  b3: Measure | null;
  /** Lo que B4 adivina por encima del final más común. */
  b4: Measure | null;
  /** Los finales que acierta. */
  hits: Measure | null;
  /** Lo que acertaría diciendo siempre el final más común. */
  usual: Measure | null;
  comebacks: Measure | null;
  struck: number;
  usage: { task: string; all: Measure; won: Measure | null }[];
}

const TASK_NAMES: Record<(typeof TASKS)[number], string> = { gather: 'recolectar', fish: 'pescar', farm: 'cultivar', fell: 'talar', build: 'canoa' };
const READER = 'lector';
const thinking = (islands: IslandResult[]) => islands.flatMap((i) => i.played.filter((g) => g.bot !== 'al azar'));

function measure<T>(items: T[], stat: (picked: T[]) => number | null): Measure | null {
  const value = stat(items);
  const margin = interval(items, stat);
  return value === null || !margin ? null : { value, margin };
}

const share = (part: number, whole: number) => (whole ? (100 * part) / whole : null);

export function report(results: IslandResult[], { reserved, starts }: { reserved: boolean; starts: number }): Report {
  const games = (picked: IslandResult[]) => picked.flatMap((i) => i.played);
  const bots = tally(games(results)).map((t) => ({
    ...t,
    rate: measure(results, (picked) => {
      const found = tally(games(picked)).find((other) => other.bot === t.bot)!;
      return share(found.wins, found.games);
    })!,
  }));
  const guesses = b4(results.map((i) => i.played.filter((g) => g.bot === READER)));
  const hits = (key: 'hits' | 'common') => (picked: typeof guesses) =>
    share(picked.reduce((a, g) => a + g[key], 0), picked.reduce((a, g) => a + g.games, 0));
  const wins = (picked: IslandResult[]) => {
    const all: Record<string, number> = {};
    for (const { plans } of picked) for (const [plan, n] of Object.entries(plans)) all[plan] = (all[plan] ?? 0) + n;
    return all;
  };
  const first = (picked: IslandResult[]) => b1(tally(games(picked)), wins(picked));
  const saved = (picked: IslandResult[]) => {
    const found = comebacks(thinking(picked));
    return share(found.saved, found.struck);
  };
  return {
    reserved,
    islands: results.length,
    starts,
    bots,
    b1: measure(results, (picked) => first(picked).points)!,
    rival: first(results).rival,
    b2: measure(results, (picked) => b2(picked.map((i) => i.plans)).share)!,
    plan: b2(results.map((i) => i.plans)).plan,
    b3: measure(results, (picked) => b3(picked.flatMap((i) => i.hard))),
    b4: measure(guesses, beyond),
    hits: measure(guesses, hits('hits')),
    usual: measure(guesses, hits('common')),
    comebacks: measure(results, saved),
    struck: comebacks(thinking(results)).struck,
    usage: TASKS.map((task, k) => ({
      task: TASK_NAMES[task],
      all: measure(results, (picked) => usage(thinking(picked)).all[k])!,
      won: measure(results, (picked) => (thinking(picked).some((g) => g.end.won) ? usage(thinking(picked)).won[k] : null)),
    })),
  };
}

const whole = (n: number) => String(Math.round(n));
const range = (m: Measure) => `[${whole(m.margin[0])}; ${whole(m.margin[1])}]`;
const points = (m: Measure | null) => (m ? `${whole(m.value)} ${range(m)}` : 'sin datos');
const percent = (m: Measure | null) => (m ? `${whole(m.value)} % ${range(m)}` : 'sin datos');

export type Verdict = 'pasa' | 'no pasa' | 'no vale';

/** Qué medidas llegan a su umbral. B3 no tiene. */
export function verdicts({ b1: first, b2: second, b4: fourth, bots }: Pick<Report, 'b1' | 'b2' | 'b4' | 'bots'>): Record<'B1' | 'B2' | 'B4', Verdict> {
  const say = (good: boolean): Verdict => (good ? 'pasa' : 'no pasa');
  const wins = bots.find((b) => b.bot === READER)!.rate.value;
  const [low, high] = THRESHOLDS.b4Wins;
  return {
    B1: say(first.value >= THRESHOLDS.b1 && first.margin[0] > 0),
    B2: say(second.value <= THRESHOLDS.b2),
    B4: fourth && wins >= low && wins <= high ? say(fourth.value <= THRESHOLDS.b4) : 'no vale',
  };
}

export function say(r: Report): string[] {
  const pass = verdicts(r);
  const lines = [`\nReglas ${RULES_VERSION}: ${r.islands} islas ${r.reserved ? 'reservadas' : 'de ajuste'}, ${r.starts} inicios en cada una`];
  lines.push('Entre corchetes, el margen de error (90 %).\n');
  for (const { bot, games, wins, losses, rate } of r.bots) {
    const why = Object.entries(losses).sort((a, b) => b[1] - a[1]).map(([cause, n]) => `${cause} ${n}`).join(', ');
    lines.push(`${bot.padEnd(14)} gana ${wins}/${games} · ${percent(rate)}${why ? ` · pierde por ${why}` : ''}`);
  }
  lines.push(
    `\nB1: ${pass.B1}. El lector saca ${points(r.b1)} puntos a la mejor estrategia que no lee la isla, «${r.rival}» (pide ${THRESHOLDS.b1} o más, y el margen por encima de 0)`,
    `B2: ${pass.B2}. ${percent(r.b2)} de las islas gana «${r.plan ?? 'ninguno'}» (pide ${THRESHOLDS.b2} % como mucho)`,
    `B3: sin umbral. ${percent(r.b3)} de los años, decisión difícil`,
    `B4: ${pass.B4}. Se adivina el ${percent(r.b4)} por encima del final más común (pide ${THRESHOLDS.b4} % como mucho, y que el lector gane entre el ${THRESHOLDS.b4Wins.join(' y el ')} %). Acierta ${percent(r.hits)}; el más común, ${percent(r.usual)}`,
    `Remontadas: ${percent(r.comebacks)} de ${r.struck} partidas que iban bien al llegar un golpe`,
    '\nDe cada 100 personas, en todas las partidas y en las ganadas:',
    ...r.usage.map(({ task, all, won }) => `${task.padEnd(14)} ${points(all)} · ${points(won)}`),
  );
  return lines;
}

/** Una fila de la tabla de `docs/marcador.md`. */
export function historyRow(r: Report, date: string, change: string): string {
  const reader = r.bots.find((b) => b.bot === READER)!.rate;
  const used = r.usage.map(({ task, all, won }) => `${task} ${points(all)} / ${points(won)}`).join('<br>');
  const cells = [
    RULES_VERSION, r.reserved ? 'reservadas' : 'ajuste', date, `${points(r.b1)} ${r.rival}`, `${points(r.b2)} ${r.plan ?? ''}`.trim(),
    points(r.b3), points(r.b4), points(r.comebacks), points(reader), used, change.replace(/\|/g, '/'),
  ];
  return `| ${cells.join(' | ')} |`;
}

/** Marca de `docs/marcador.md` donde acaba la tabla del historial. */
const END = '<!-- historial -->';

/** Apunta la fila; si ya la había de esa versión y esas islas, la sustituye. */
export function addRow(doc: string, row: string): string {
  if (!doc.includes(END)) throw new Error(`Falta la marca ${END}`);
  const key = row.split('|').slice(0, 3).join('|') + '|';
  const kept = doc.split('\n').filter((line) => !line.startsWith(key));
  kept.splice(kept.indexOf(END), 0, row);
  return kept.join('\n');
}

/** Juega las islas; `scripts/bots.mjs` las reparte entre procesadores. */
export type PlayAll = (names: string[], options: IslandOptions, log: (text: string) => void) => Promise<IslandResult[]>;

const oneByOne: PlayAll = async (names, options, log) =>
  names.map((name, k) => {
    const result = measureIsland(name, options);
    log(`${k + 1}/${names.length} ${name}`);
    return result;
  });

/** Juega todas las partidas y las resume. `log` enseña por dónde va. */
export async function run(
  { islands = ISLANDS.length, starts = 10, reserved = false, size, hardStarts, lookahead }: Options = {},
  log: (text: string) => void = console.log,
  playAll: PlayAll = oneByOne,
): Promise<Report> {
  if (![islands, starts].every((n) => Number.isInteger(n) && n > 0)) throw new Error('Islas e inicios son enteros mayores que cero');
  const names = (reserved ? RESERVED : ISLANDS).slice(0, islands);
  const before = performance.now();
  const results = await playAll(names, { starts, size, hardStarts, lookahead }, log);
  const found = report(results, { reserved, starts });
  for (const line of say(found)) log(line);
  log(`Ha tardado ${((performance.now() - before) / 1000).toFixed(0)} s`);
  return found;
}

/**
 * Lo escrito tras `npm run bots --`: islas e inicios, `--reservadas` y `--historial "qué se cambió"`.
 * Lo que falta queda por defecto; lo que no es un número, `run` lo rechaza.
 */
export function quantities(args: string[]): Options {
  const found: Options = {};
  const numbers: number[] = [];
  for (let k = 0; k < args.length; k++) {
    if (args[k] === '--reservadas') found.reserved = true;
    else if (args[k] === '--historial') {
      found.change = args[++k];
      if (!found.change) throw new Error('--historial pide qué se ha cambiado');
    } else if (args[k].startsWith('--')) throw new Error(`No se entiende ${args[k]}`);
    else numbers.push(Number(args[k]));
  }
  if (found.change && numbers.length) throw new Error('Al historial solo va la medida completa, sin cambiar islas ni inicios');
  const [islands, starts] = numbers;
  return { ...found, ...(islands !== undefined && { islands }), ...(starts !== undefined && { starts }) };
}
