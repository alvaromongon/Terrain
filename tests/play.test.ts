import { describe, expect, it } from 'vitest';
import { hashSeed } from '../src/gen/random';
import { Play } from '../src/play/play';
import { movePlan } from '../src/play/plan';
import { render, report } from '../src/play/render';
import { createSession, type Request } from '../src/play/session';
import { replay } from '../src/play/summary';
import { cautious } from '../src/tribe/bots';
import type { Turn } from '../src/tribe/game';
import { idle, RULES_VERSION, TASKS } from '../src/tribe/rules';
import { makeWorld, type SiteId } from '../src/tribe/world';

// Preparar una isla tarda unos segundos: se comparte.
const made = new Map<number, ReturnType<typeof makeWorld>>();
const make = (seed: number) => made.get(seed) ?? made.set(seed, makeWorld(seed)).get(seed)!;
const SEED = hashSeed('isla-1');

/** Una partida de la web sin navegador: la sesión del worker, conectada directamente. */
function table() {
  const session = createSession(make);
  const clock = { ms: 0 };
  const sent: Request[] = [];
  const play: Play = new Play(
    (request) => {
      sent.push(request);
      play.receive(session(request));
    },
    () => clock.ms,
  );
  return { play, clock, sent };
}

/** Pone el reparto pulsando los botones, de una en una. */
function assign(play: Play, wanted: Record<string, number>): void {
  for (const task of TASKS) play.move(task, -1000);
  for (const task of TASKS) play.move(task, wanted[task]);
}

/** Juega hasta el final lo que haría el bot prudente. */
function finish(play: Play, id: SiteId = 'coast'): void {
  play.choose(id);
  while (play.screen.step === 'turn') {
    if (play.screen.pause) play.resume();
    else {
      assign(play, cautious.plan(play.screen.view));
      play.decide();
    }
  }
}

describe('el reparto', () => {
  const plan = { ...idle(), fish: 3 };

  it('suma y resta sin pasar de la gente que hay ni bajar de cero', () => {
    expect(movePlan(plan, 'farm', 1, 20).farm).toBe(1);
    expect(movePlan(plan, 'farm', 100, 20).farm).toBe(17);
    expect(movePlan(plan, 'fish', -100, 20).fish).toBe(0);
  });

  it('si queda menos gente que la repartida, sobra de las últimas tareas', () => {
    expect(movePlan({ ...idle(), gather: 5, fish: 5, build: 5 }, 'gather', 0, 8)).toEqual({ ...idle(), gather: 5, fish: 3 });
  });
});

describe('la partida en la web', () => {
  it('empieza preparando la isla y luego ofrece los tres sitios', () => {
    const { play } = table();
    expect(play.screen.step).toBe('loading');
    play.start(SEED);
    expect(play.screen.step).toBe('sites');
    const html = render(play.screen);
    for (const id of ['valley', 'coast', 'highland']) expect(html).toContain(`data-site="${id}"`);
  });

  it('antes de decidir enseña gente, comida, canoa y lo que se lee de la isla', () => {
    const { play } = table();
    play.start(SEED);
    play.choose('coast');
    const html = render(play.screen);
    for (const text of ['Gente', 'Comida', 'Canoa', 'alisios', 'Bosque', 'Pesca', 'antes de las lluvias']) expect(html).toContain(text);
  });

  it('tras decidir cuenta lo que ha pasado y deja a la vista lo siguiente', () => {
    const { play } = table();
    play.start(SEED);
    play.choose('coast');
    assign(play, { gather: 6, fish: 14, farm: 0, fell: 0, build: 0 });
    play.decide();
    const html = render(play.screen);
    expect(html).toContain('Qué ha pasado');
    expect(html).toContain('Ha llovido');
    expect(html).toContain('antes de la seca');
    expect(html).toContain('data-decide');
  });

  it('cada año tiene un final donde parar antes de seguir', () => {
    const { play } = table();
    play.start(SEED);
    play.choose('coast');
    assign(play, { gather: 6, fish: 14, farm: 0, fell: 0, build: 0 });
    play.decide();
    play.decide();
    const end = render(play.screen);
    expect(end).toContain('Fin del año 1');
    expect(end).toContain('data-resume');
    expect(end).not.toContain('data-decide');
    play.resume();
    expect(render(play.screen)).toContain('Año 2');
  });

  it('se juega hasta el final, con su causa, y el resumen permite repetirla', () => {
    const { play, clock } = table();
    play.start(SEED);
    clock.ms = 90_000;
    finish(play);
    if (play.screen.step !== 'end') throw new Error('No ha terminado');
    const { summary, end } = play.screen;
    expect(summary).toMatchObject({ reglas: RULES_VERSION, isla: SEED, sitio: 'coast', final: { ganada: end.won, causa: end.cause } });
    expect(Object.keys(summary).sort()).toEqual(['años', 'decisiones', 'final', 'inicio', 'isla', 'minutos', 'reglas', 'sitio']);
    expect(summary.minutos).toBe(1.5);
    const again = replay(JSON.parse(JSON.stringify(summary)), make);
    expect(again.end).toEqual(end);
    expect(again.view().year).toBe(play.screen.view.year);
    const html = render(play.screen);
    expect(html).toContain(end.won ? 'Ganada: ' : 'Perdida. Causa: ');
    expect(html).toContain('data-copy');
    expect(html).toContain('data-again');
  });

  it('un resumen de otras reglas no se repite', () => {
    expect(() => replay({ reglas: 'otras' } as never, make)).toThrow();
  });

  it('otra partida usa la isla que se le pida y empieza de cero', () => {
    const { play, sent } = table();
    play.start(SEED);
    finish(play);
    play.start(hashSeed('isla-2'));
    expect(play.screen.step).toBe('sites');
    expect(sent.filter((r) => r.type === 'new').map((r) => r.seed)).toEqual([SEED, hashSeed('isla-2')]);
    play.choose('valley');
    expect(render(play.screen)).toContain('Año 1');
  });
});

describe('lo que dice un golpe', () => {
  const turn: Turn = {
    year: 3, season: 'rains', rain: 1.3, cyclone: 0.8, greatFlood: false, harvested: 10, felled: 0, deaths: 1, births: 0, struck: 1,
    lost: { food: 6, canoe: 0.1, harvest: 4 }, drought: 0, short: 0, hunger: null, end: null,
  };

  it('un ciclón dice qué se ha llevado', () => {
    const text = report(turn);
    expect(text).toContain('ciclón');
    expect(text).toContain('6 raciones de la despensa');
    expect(text).toContain('4 raciones de lo que se iba a traer');
    expect(text).toContain('10 % de la canoa');
    expect(text).toContain('1 persona');
  });

  it('una crecida excepcional dice qué se ha llevado', () => {
    expect(report({ ...turn, cyclone: 0, greatFlood: true })).toContain('crecida excepcional');
  });

  it('un hambre dice por qué', () => {
    const text = report({ ...turn, cyclone: 0, struck: 0, deaths: 3, short: 7, hunger: 'drought' });
    expect(text).toContain('Faltaron 7 raciones');
    expect(text).toContain('sequía');
  });
});
