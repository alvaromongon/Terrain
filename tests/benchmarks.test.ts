import { describe, expect, it } from 'vitest';
import { b2, b3, b4, beyond, comebacks, hardYear, interval, usage, type Option } from '../src/tribe/benchmarks';
import type { Played } from '../src/tribe/match';

const game = (some: Partial<Played> = {}): Played => ({
  bot: 'lector', site: 'coast', end: { won: false, cause: 'time' }, years: 30, sent: [0, 0, 0, 0, 0], struck: false, states: [], ...some,
});
const won = { won: true, cause: 'sailed' } as const;

describe('B2: en cuántas islas gana el mismo plan fijo', () => {
  it('en cada isla gana el plan con más victorias; cuenta el que manda en más islas', () => {
    const islands = [{ mar: 3, campo: 1 }, { mar: 2, campo: 0 }, { mar: 0, campo: 1 }, { mar: 0, campo: 0 }];
    expect(b2(islands)).toEqual({ plan: 'mar', share: 50 });
  });

  it('un empate en cabeza cuenta para los dos, y donde nadie gana no manda ninguno', () => {
    expect(b2([{ mar: 2, campo: 2 }, { mar: 0, campo: 1 }])).toEqual({ plan: 'campo', share: 100 });
    expect(b2([{ mar: 0, campo: 0 }])).toEqual({ plan: null, share: 0 });
  });
});

describe('B3: años con una decisión difícil', () => {
  const option = (value: number, fish: number, farm = 20 - fish): Option => ({ plan: { gather: 0, fish, farm, fell: 0, build: 0 }, value });

  it('dos opciones distintas casi igualadas y otra claramente peor', () => {
    expect(hardYear([option(0.6, 20), option(0.57, 0), option(0.3, 10)])).toBe(true);
  });

  it('no lo es si las dos mejores no están igualadas o si ninguna es claramente peor', () => {
    expect(hardYear([option(0.6, 20), option(0.5, 0), option(0.3, 10)])).toBe(false);
    expect(hardYear([option(0.6, 20), option(0.57, 0), option(0.5, 10)])).toBe(false);
  });

  it('dos repartos casi iguales son la misma opción', () => {
    // Solo mueven a 2 de 20 personas: la siguiente distinta queda lejos.
    expect(hardYear([option(0.6, 20), option(0.6, 18), option(0.3, 0)])).toBe(false);
  });

  it('se cuenta sobre todos los años mirados', () => {
    expect(b3([{ hard: 1, years: 4 }, { hard: 3, years: 4 }])).toBe(50);
    expect(b3([])).toBeNull();
  });
});

describe('B4: se acierta el final mirando a la mitad', () => {
  const state = (canoe: number) => [20, 2, canoe, 0, 1, 1, 0, 1, 0];
  const winner = (canoe: number) => game({ end: won, states: [state(0), state(canoe), state(canoe), state(1)] });
  const loser = (canoe: number) => game({ states: [state(0), state(canoe), state(canoe), state(0)] });

  it('aprende con las demás islas y comprueba con la que deja fuera', () => {
    const island = [winner(0.8), winner(0.9), loser(0.1), loser(0.2)];
    expect(b4([island, island, island])).toEqual([0, 1, 2].map(() => ({ hits: 4, games: 4, common: 2 })));
  });

  it('la mitad es la de cada partida: las cortas también cuentan', () => {
    const short = game({ states: [state(0), state(0.1)] });
    const islands = [[winner(0.8), loser(0.1)], [winner(0.9), loser(0.2), short]];
    expect(b4(islands)[1]).toMatchObject({ games: 3 });
    // La corta, mirada en su mitad, se parece a las que se pierden.
    expect(b4([[winner(0.8), loser(0.1), loser(0.1)], [short]])[1]).toMatchObject({ games: 1, hits: 1 });
  });

  it('con una sola isla no hay con qué aprender', () => {
    expect(b4([[winner(0.8)]])).toEqual([{ hits: 0, games: 0, common: 0 }]);
  });
});

describe('B4: lo que se adivina por encima del final más común', () => {
  it('es la parte de lo que ese no acertaría', () => {
    // De 10, el más común acierta 6: de los otros 4 se adivinan 3.
    expect(beyond([{ hits: 9, games: 10, common: 6 }])).toBe(75);
    expect(beyond([{ hits: 4, games: 5, common: 3 }, { hits: 5, games: 5, common: 3 }])).toBe(75);
    // Con la mitad de victorias, el 50 % es el antiguo 75 % de aciertos.
    expect(beyond([{ hits: 75, games: 100, common: 50 }])).toBe(50);
  });

  it('acertar menos que el más común cuenta como no adivinar nada, y si siempre acaba igual no hay qué adivinar', () => {
    expect(beyond([{ hits: 5, games: 10, common: 6 }])).toBe(0);
    expect(beyond([{ hits: 10, games: 10, common: 10 }])).toBeNull();
    expect(beyond([])).toBeNull();
  });
});

describe('remontadas y uso de las tareas', () => {
  it('de las que iban bien cuando llegó el golpe, cuántas acaban ganando', () => {
    expect(comebacks([game({ struck: true, end: won }), game({ struck: true }), game({ end: won })])).toEqual({ saved: 1, struck: 2 });
  });

  it('parte de las personas enviadas que va a cada tarea, en todas las partidas y en las ganadas', () => {
    const played = [game({ sent: [1, 1, 0, 0, 0] }), game({ end: won, sent: [0, 1, 0, 0, 5] })];
    expect(usage(played)).toEqual({ all: [12.5, 25, 0, 0, 62.5], won: [0, 100 / 6, 0, 0, 500 / 6] });
  });
});

describe('el margen de error', () => {
  it('repite la cuenta sorteando islas y se queda con el 90 % central, siempre igual', () => {
    const rate = (picked: number[]) => picked.reduce((a, i) => a + i, 0) / picked.length;
    const [low, high] = interval([0, 0, 0, 0, 0, 1, 1, 1, 1, 1], rate)!;
    expect(low).toBeGreaterThan(0.1);
    expect(low).toBeLessThan(0.5);
    expect(high).toBeGreaterThan(0.5);
    expect(high).toBeLessThan(0.9);
    expect(interval([0, 0, 0, 0, 0, 1, 1, 1, 1, 1], rate)).toEqual([low, high]);
    expect(interval([], rate)).toBeNull();
  });
});
