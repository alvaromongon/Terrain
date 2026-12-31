import { describe, expect, it } from 'vitest';
import { hashSeed } from '../src/gen/random';
import { quantities, run } from '../src/tribe/cli';
import { b1, ISLANDS, playIsland, tally } from '../src/tribe/match';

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

  it('B1 es lo que gana el lector por encima del de corto plazo, en puntos', () => {
    const tallies = [
      { bot: 'lector', games: 200, wins: 100, losses: {} },
      { bot: 'a corto plazo', games: 200, wins: 40, losses: {} },
    ];
    expect(b1(tallies)).toBe(30);
  });

  it('la orden dice victorias, causas de derrota, B1 y cuánto ha tardado', () => {
    const lines: string[] = [];
    run({ islands: 1, starts: 1 }, (line) => lines.push(line));
    const said = lines.join('\n');
    expect(said).toMatch(/lector +gana \d\/1/);
    expect(said).toMatch(/al azar +gana 0\/1 · pierde por \w+ 1/);
    expect(said).toMatch(/B1: -?[\d.]+ puntos\nHa tardado \d+ s/);
  });

  it('la orden no acepta cantidades imposibles', () => {
    expect(() => run({ islands: 1, starts: -1 }, () => {})).toThrow();
    expect(() => run({ islands: 0.5 }, () => {})).toThrow();
  });

  it('la orden rechaza lo que no es un número, en vez de jugar con lo de siempre', () => {
    expect(quantities([])).toEqual({});
    expect(quantities(['3', '4'])).toEqual({ islands: 3, starts: 4 });
    expect(() => run(quantities(['1', 'diez']), () => {})).toThrow('Islas e inicios son enteros mayores que cero');
  });

  it('las islas de ajuste son 20 distintas', () => {
    expect(new Set(ISLANDS.map(hashSeed)).size).toBe(20);
  });
});
