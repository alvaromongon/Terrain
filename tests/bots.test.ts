import { describe, expect, it } from 'vitest';
import { hashSeed } from '../src/gen/random';
import { TribeGame } from '../src/tribe/game';
import type { Plan } from '../src/tribe/rules';
import { makeWorld } from '../src/tribe/world';
import { PLANS, recipe } from '../src/tribe/bots';
import { addRow, historyRow, quantities, report, run, say, verdicts } from '../src/tribe/cli';
import { b1, ISLANDS, playIsland, RESERVED, tally, type IslandResult, type Played } from '../src/tribe/match';

const played = ['isla-3', 'isla-4'].flatMap((name) => playIsland(hashSeed(name), 5));

describe('los cinco bots', () => {
  it('juegan las mismas partidas hasta el final, y entre todos hay victorias y derrotas', () => {
    const tallies = tally(played);
    expect(tallies.map((t) => t.bot)).toEqual(['al azar', 'a corto plazo', 'prudente', 'de plan fijo', 'lector']);
    for (const { games, wins, losses } of tallies) {
      expect(games).toBe(10);
      expect(wins + Object.values(losses).reduce((a, b) => a + b, 0)).toBe(10);
    }
    const wins = tallies.reduce((a, t) => a + t.wins, 0);
    expect(wins).toBeGreaterThan(0);
    expect(wins).toBeLessThan(50);
  });

  it('las mismas islas dan las mismas partidas', () => {
    expect(playIsland(hashSeed('isla-1'), 1)).toEqual(playIsland(hashSeed('isla-1'), 1));
  });

  it('B1 es lo que gana el lector por encima de la mejor estrategia que no lee la isla, sea un bot o un plan', () => {
    const tallies = [
      { bot: 'al azar', games: 200, wins: 200, losses: {} },
      { bot: 'a corto plazo', games: 200, wins: 40, losses: {} },
      { bot: 'lector', games: 200, wins: 100, losses: {} },
    ];
    // El azar no es una estrategia: no cuenta aunque gane.
    expect(b1(tallies, { receta: 20 })).toEqual({ points: 30, rival: 'a corto plazo' });
    expect(b1(tallies, { receta: 180 })).toEqual({ points: -40, rival: 'receta' });
  });

  it('una receta pone siempre la misma gente en la canoa, sin mirar las señales, y al acabarla busca comida', () => {
    const view = new TribeGame(makeWorld(hashSeed('isla-3'), 256), 'coast').view();
    const bot = recipe('coast', 7);
    const sent = (plan: Plan) => plan.fell + plan.build;
    expect(sent(bot.plan(view))).toBe(7);
    expect(bot.plan({ ...view, tradeWinds: 'clear', rain: 0.5 })).toEqual(bot.plan(view));
    expect(sent(bot.plan({ ...view, canoe: 1 }))).toBe(0);
  });

  it('la orden juega y lo dice todo, con su margen y cuánto ha tardado', async () => {
    const lines: string[] = [];
    // Una isla pequeña y B3 mirando un año por delante: la orden de verdad tarda mucho más.
    await run({ islands: 2, starts: 1, size: 256, hardStarts: 1, lookahead: 1 }, (line) => lines.push(line));
    const said = lines.join('\n');
    expect(said).toMatch(/Reglas 1: 2 islas de ajuste, 1 inicios en cada una/);
    expect(said).toMatch(/lector +gana \d\/2 · \d+ % \[\d+; \d+\]/);
    for (const benchmark of ['B1', 'B2', 'B3', 'B4', 'Remontadas', 'recolectar', 'canoa']) expect(said).toContain(benchmark);
    expect(said).toMatch(/Ha tardado \d+ s/);
    expect(said).not.toContain('reservada');
  });

  it('la orden no acepta cantidades imposibles', async () => {
    await expect(run({ islands: 1, starts: -1 }, () => {})).rejects.toThrow();
    await expect(run({ islands: 0.5 }, () => {})).rejects.toThrow();
  });

  it('la orden rechaza lo que no es un número, en vez de jugar con lo de siempre', async () => {
    expect(quantities([])).toEqual({});
    expect(quantities(['3', '4'])).toEqual({ islands: 3, starts: 4 });
    await expect(run(quantities(['1', 'diez']), () => {})).rejects.toThrow('Islas e inicios son enteros mayores que cero');
  });

  it('las reservadas y el historial se piden a propósito, y al historial solo va una medida completa', () => {
    expect(quantities(['--reservadas'])).toEqual({ reserved: true });
    expect(quantities(['--historial', 'Primera medida'])).toEqual({ change: 'Primera medida' });
    expect(() => quantities(['--historial'])).toThrow();
    expect(() => quantities(['--reservas'])).toThrow();
    expect(() => quantities(['3', '--historial', 'algo'])).toThrow();
  });

  it('las islas de ajuste y las reservadas son 20 y 20, todas distintas', () => {
    expect(ISLANDS).toHaveLength(20);
    expect(RESERVED).toHaveLength(20);
    expect(new Set([...ISLANDS, ...RESERVED].map(hashSeed)).size).toBe(40);
  });

  it('hay nueve repartos fijos y nueve recetas, todos distintos, para B1 y B2', () => {
    expect(new Set(PLANS.map((p) => p.name)).size).toBe(18);
  });
});

describe('qué pasa y qué no', () => {
  const m = (value: number, low = value, high = value) => ({ value, margin: [low, high] as [number, number] });
  const rate = (value: number) => [{ bot: 'lector', games: 200, wins: 2 * value, losses: {}, rate: m(value) }];
  const good = { b1: m(20, 5, 35), b2: m(30), b4: m(40), bots: rate(50) };

  it('pasa si llega a los tres umbrales', () => {
    expect(verdicts(good)).toEqual({ B1: 'pasa', B2: 'pasa', B4: 'pasa' });
  });

  it('B1 pide 15 puntos y que el margen no baje de 0', () => {
    expect(verdicts({ ...good, b1: m(14, 5, 20) }).B1).toBe('no pasa');
    expect(verdicts({ ...good, b1: m(20, -1, 40) }).B1).toBe('no pasa');
  });

  it('B2 y B4 tienen tope', () => {
    expect(verdicts({ ...good, b2: m(41) }).B2).toBe('no pasa');
    expect(verdicts({ ...good, b4: m(51) }).B4).toBe('no pasa');
  });

  it('B4 no vale si el lector gana casi siempre o casi nunca, o si no hay datos', () => {
    expect(verdicts({ ...good, bots: rate(85) }).B4).toBe('no vale');
    expect(verdicts({ ...good, bots: rate(20) }).B4).toBe('no vale');
    expect(verdicts({ ...good, b4: null }).B4).toBe('no vale');
  });
});

describe('el informe y el historial', () => {
  const game = (bot: string, won: boolean): Played => ({
    bot, site: 'coast', end: { won, cause: won ? 'sailed' : 'time' }, years: 30, sent: [1, 1, 0, 0, 2], struck: bot === 'lector', states: [[0], [Number(won)], [0]],
  });
  const island: IslandResult = {
    played: [game('al azar', false), game('a corto plazo', false), game('lector', true)],
    plans: { 'mar en la costa': 1, 'campo en la vega': 0 },
    hard: [{ hard: 1, years: 4 }],
  };
  const measured = report([island, island], { reserved: false, starts: 10 });

  it('junta los benchmarks de todas las islas, cada uno con su margen', () => {
    // El lector gana las dos y el plan de la costa, 2 de las 2 que juega: no le saca nada.
    expect(measured.b1).toEqual({ value: 0, margin: [0, 0] });
    expect(measured.rival).toBe('mar en la costa');
    expect(measured.b2).toEqual({ value: 100, margin: [100, 100] });
    expect(measured.plan).toBe('mar en la costa');
    expect(measured.b3).toEqual({ value: 25, margin: [25, 25] });
    expect(measured.comebacks).toEqual({ value: 100, margin: [100, 100] });
    expect(measured.usage[0]).toEqual({ task: 'recolectar', all: { value: 25, margin: [25, 25] }, won: { value: 25, margin: [25, 25] } });
    expect(say(measured).join('\n')).toContain('B2: no pasa. 100 % [100; 100] de las islas gana «mar en la costa»');
  });

  it('guarda una fila por versión de las reglas y juego de islas, y repetir la medida la sustituye', () => {
    const doc = '# Marcador\n\n| Versión | Islas |\n|---|---|\n<!-- historial -->\n\nResto\n';
    const first = addRow(doc, historyRow(measured, '2026-12-31', 'Primera medida'));
    expect(first).toMatch(/\|---\|---\|\n\| 1 \| ajuste \| 2026-12-31 \| 0 \[0; 0\] mar en la costa \|.*\| Primera medida \|\n<!-- historial -->/);
    expect(addRow(first, historyRow(measured, '2027-01-01', 'Otra vez'))).not.toContain('Primera medida');
    const other = addRow(first, historyRow({ ...measured, reserved: true }, '2026-12-31', 'Primera medida'));
    expect(other.match(/^\| 1 \|/gm)).toHaveLength(2);
    expect(() => addRow('sin tabla', 'fila')).toThrow();
  });
});
