import { describe, expect, it } from 'vitest';
import { DEFAULT_PACE, PACES } from '../src/clock';
import { Game, REACH } from '../src/game';
import type { LifeState, Year } from '../src/gen/ecosystem';
import type { LifeMessage, WorkerRequest } from '../src/worker';

const field = (v: number) => new Float32Array([v]);
/** Un ecosistema de una sola celda. */
const state = (v = 1) => Object.fromEntries(['forest', 'soil', 'humus', 'birds', 'fish', 'raptors', 'sharks'].map((k) => [k, field(v)])) as unknown as LifeState;
const calm: Year = { rain: 1, nino: 0, cyclone: 0, greatFlood: false, burnt: 0, coral: 1 } as Year;
const message = (change: LifeMessage['change'], extra: Partial<LifeMessage> = {}): LifeMessage => ({
  type: 'life', year: 1, state: state(), change, undos: 0, tradeWinds: 'none', ...extra,
});

/** Una partida con lo que pide al worker y lo que enseña apuntado. */
function setup({ started = true } = {}) {
  const sent: WorkerRequest[] = [];
  const shown: { change: string; stats: string }[] = [];
  const notices: string[] = [];
  const game = new Game({
    ask: (request) => sent.push(request),
    notify: (text) => notices.push(text),
    show: ({ change }, stats) => shown.push({ change, stats }),
    changed: () => {},
  });
  if (started) game.receive(message('start', { year: 0 }));
  return { game, sent, shown, notices };
}
type Game_ = ReturnType<typeof setup>['game'];
const free = { season: '', tide: '' };
/** Deja correr `seconds` segundos a fotogramas. */
function run(game: Game_, seconds: number) {
  for (let k = 0; k < seconds * 20; k++) game.tick(0.05, free);
}
const years = (sent: WorkerRequest[]) => sent.filter((r) => r.type === 'year').length;
/** A un año por segundo. */
const YEARLY = PACES.findIndex((p) => p.years === 1);

describe('los alisios', () => {
  /** A un mes por segundo, deja correr hasta la parte del año pedida. */
  const until = (game: Game_, seconds: number) => {
    game.togglePlay();
    run(game, seconds);
  };

  it.each([
    ['weak', 'alisios flojos'],
    ['clear', 'alisios muy flojos'],
  ] as const)('con señal %s, la línea de la fecha lo dice solo durante la seca', (tradeWinds, text) => {
    const { game } = setup({ started: false });
    game.receive(message('start', { year: 0, tradeWinds }));
    expect(game.tick(0, free).news).not.toContain('alisios');
    until(game, 3);
    expect(game.tick(0, free).news).not.toContain('alisios');
    run(game, 5);
    expect(game.tick(0, free).news).toContain(`seca · ${text}`);
  });

  it('sin señal no dice nada', () => {
    const { game } = setup({ started: false });
    game.receive(message('start', { year: 0, tradeWinds: 'none' }));
    until(game, 8);
    expect(game.tick(0, free).news).toBe('Año 0, mes 9 · seca');
  });

  it('cada año trae la suya, y la del anterior no se queda', () => {
    const { game } = setup({ started: false });
    game.receive(message('start', { year: 0, tradeWinds: 'clear' }));
    until(game, 12.5);
    game.receive(message('year', { report: calm, tradeWinds: 'none' }));
    run(game, 7);
    expect(game.tick(0, free).news).not.toContain('alisios');
    game.reset();
    game.receive(message('start', { year: 0 }));
    until(game, 8);
    expect(game.tick(0, free).news).not.toContain('alisios');
  });
});

describe('el paso de los años', () => {
  it('no deja pasar el tiempo hasta que se le da', () => {
    const { game, sent } = setup();
    run(game, 100);
    expect(years(sent)).toBe(0);
    expect(game.tick(0, free).news).toBe('Año 0, mes 1');
  });

  it('solo hay un año en camino a la vez', () => {
    const { game, sent } = setup();
    game.choose(YEARLY);
    game.togglePlay();
    run(game, 10);
    expect(years(sent)).toBe(1);
    game.receive(message('year', { report: calm }));
    run(game, 10);
    expect(years(sent)).toBe(2);
  });

  it('a cámara lenta, lo que ha cambiado se enseña en plena seca', () => {
    const { game, shown } = setup();
    game.togglePlay();
    // Un mes por segundo: el año 1 empieza a los 12 segundos.
    run(game, 12.5);
    game.receive(message('year', { report: calm }));
    run(game, 7);
    expect(shown.map((s) => s.change)).toEqual(['start']);
    run(game, 3);
    expect(shown.map((s) => s.change)).toEqual(['start', 'year']);
  });

  it('un año con temporal se enseña al salirse el río, y se avisa', () => {
    const { game, shown, notices } = setup();
    game.choose(2);
    game.togglePlay();
    run(game, 53);
    game.receive(message('year', { report: { ...calm, cyclone: 0.9, greatFlood: true } }));
    run(game, 9);
    expect(shown).toHaveLength(1);
    run(game, 5);
    expect(shown).toHaveLength(2);
    expect(notices).toEqual(['Año 1: ciclón muy fuerte y crecida excepcional']);
    expect(game.tick(0, free).news).toContain('ciclón muy fuerte y crecida excepcional');
  });

  it('cuenta cómo viene el año y lo que se ha quemado', () => {
    const { game, shown, notices } = setup();
    game.choose(YEARLY);
    game.togglePlay();
    run(game, 1.1);
    game.receive(message('year', { report: { ...calm, rain: 0.5, nino: 0.9, burnt: 0.1, coral: 0.5 } }));
    const { news } = game.tick(0.05, free);
    expect(news).toBe('Año 1 · muy seco por El Niño, incendios');
    expect(notices).toEqual(['Año 1: El Niño fuerte, muy seco']);
    expect(shown[1].stats).toBe('Bosque 100 % · aves 100 %\nSuelo 100 % · mantillo 100 %\nCoral 50 % · peces 100 %\nRapaces 100 % · tiburones 100 %');
  });

  it('los temporales pedidos van con el año siguiente, y se olvidan', () => {
    const { game, sent } = setup();
    game.toggleStorm('cyclone');
    game.toggleStorm('greatFlood');
    game.toggleStorm('greatFlood');
    expect(game.asked).toEqual({ cyclone: true, greatFlood: false });
    game.choose(YEARLY);
    game.togglePlay();
    run(game, 1.1);
    expect(sent).toEqual([{ type: 'year', asked: { cyclone: true, greatFlood: false } }]);
    expect(game.asked).toEqual({});
  });

  it('parar y seguir', () => {
    const { game, sent } = setup();
    game.choose(YEARLY);
    game.togglePlay();
    expect(game.playing).toBe(true);
    game.togglePlay();
    run(game, 10);
    expect(years(sent)).toBe(0);
  });

  it('la estación y la marea se pueden forzar desde Pruebas', () => {
    const { game } = setup();
    expect(game.tick(0, { season: 'dry', tide: '0' })).toMatchObject({ dry: 1, flood: 0, tide: 0 });
    expect(game.tick(0, { season: 'flood', tide: '' })).toMatchObject({ dry: 0, flood: 1 });
  });
});

describe('las herramientas', () => {
  it('coger una para el tiempo y soltarla lo reanuda', () => {
    const { game } = setup();
    game.togglePlay();
    game.toggleTool('fell');
    expect([game.tool, game.playing]).toEqual(['fell', false]);
    // Cambiar de herramienta no olvida que los años pasaban.
    game.toggleTool('burn');
    game.toggleTool('burn');
    expect([game.tool, game.playing]).toEqual([null, true]);
  });

  it('si el tiempo estaba parado, soltarla no lo echa a andar', () => {
    const { game } = setup();
    game.toggleTool('fell');
    game.take(null);
    expect(game.playing).toBe(false);
  });

  it('darle al tiempo con una en la mano es soltarla', () => {
    const { game } = setup();
    game.toggleTool('fell');
    game.togglePlay();
    expect([game.tool, game.playing]).toEqual([null, true]);
  });

  it('tala o quema donde se le dice, después de enseñar lo que quedaba del año', () => {
    const { game, sent, shown } = setup();
    game.togglePlay();
    run(game, 12.5);
    game.receive(message('year', { report: calm }));
    game.toggleTool('burn');
    game.disturb(3, 4);
    expect(shown.map((s) => s.change)).toEqual(['start', 'year']);
    expect(sent[sent.length - 1]).toEqual({ type: 'disturb', kind: 'burn', x: 3, y: 4, radius: REACH });
  });

  it('deshacer, solo si hay algo que deshacer', () => {
    const { game, sent, shown } = setup();
    expect(game.canUndo).toBe(false);
    game.receive(message('disturb', { undos: 1 }));
    expect(game.canUndo).toBe(true);
    expect(shown[1].change).toBe('disturb');
    game.undo();
    expect(sent).toEqual([{ type: 'undo' }]);
  });
});

describe('cambiar de isla', () => {
  it('lo reinicia todo', () => {
    const { game, sent, shown } = setup();
    game.choose(YEARLY);
    game.togglePlay();
    run(game, 1.1);
    game.receive(message('year', { report: { ...calm, cyclone: 0.5 }, undos: 1 }));
    game.receive(message('disturb', { undos: 1 }));
    game.toggleStorm('cyclone');
    game.toggleTool('fell');
    game.reset();
    expect(game).toMatchObject({ playing: false, tool: null, asked: {}, ready: false, canUndo: false, origin: null, life: null });
    expect(game.tick(0, free).news).toBeNull();
    // Ni el año que estaba en camino ni el que estaba por enseñar quedan pendientes.
    const before = shown.length;
    game.receive(message('start', { year: 0 }));
    expect(game.tick(0, free).news).toBe('Año 0');
    expect(shown).toHaveLength(before + 1);
    game.togglePlay();
    run(game, 1.1);
    expect(years(sent)).toBe(2);
  });
});

describe('la velocidad', () => {
  it('es la elegida, sin freno', () => {
    const { game } = setup();
    expect(game.brake(null)).toEqual({ pace: DEFAULT_PACE, held: false, text: PACES[DEFAULT_PACE].shows });
  });

  it('con el freno, de cerca va más despacio y al alejarse vuelve a la elegida', () => {
    const { game } = setup();
    game.choose(YEARLY);
    expect(game.brake(1)).toEqual({ pace: 0, held: true, text: 'Frenado: aléjate o quita el freno en Pruebas' });
    // Con el freno puesto, el mando no pasa del límite.
    expect(game.choose(PACES.length - 1)).toBe(0);
    expect(game.brake(1)).toEqual({ pace: 0, held: false, text: 'Tan cerca, no va más deprisa' });
    expect(game.brake(1000)).toEqual({ pace: 0, held: false, text: PACES[0].shows });
  });
});
