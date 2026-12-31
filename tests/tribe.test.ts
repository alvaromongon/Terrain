import { describe, expect, it } from 'vitest';
import { strikes } from '../src/gen/climate';
import type { Asked } from '../src/gen/ecosystem';
import { hashSeed } from '../src/gen/random';
import { cautious, reader, type Bot } from '../src/tribe/bots';
import { TribeGame, type Turn } from '../src/tribe/game';
import { CANOE_WOOD, DOING_WELL, HORIZON, idle, MIN_PEOPLE, type Plan } from '../src/tribe/rules';
import { atYear, makeWorld, startYears, type SiteId, type World } from '../src/tribe/world';

const SIZE = 512;
const worlds = ['isla-1', 'isla-2', 'isla-3'].map((name) => {
  const world = makeWorld(hashSeed(name), SIZE);
  return atYear(world, startYears(world.ecosystem.climateSeed, 1)[0]);
});
const site = (world: World, id: SiteId) => world.sites.find((s) => s.id === id)!;
const plan = (some: Partial<Plan>): Plan => ({ ...idle(), ...some });

/** Juega con `bot` hasta el final; `asked` fuerza temporales en una decisión concreta. */
function play(world: World, id: SiteId, bot: Bot, asked: { at: number; storm: Asked } | null = null) {
  const game = new TribeGame(world, id);
  const turns: Turn[] = [];
  while (!game.end) turns.push(game.decide(bot.plan(game.view()), turns.length === asked?.at ? asked.storm : {}));
  return { game, turns };
}

describe('los tres sitios', () => {
  it.each([0, 1, 2])('isla %i: una vega que se inunda, una costa con pesca y un alto seguro y pobre', (k) => {
    const world = worlds[k];
    expect(world.sites.map((s) => s.id)).toEqual(['valley', 'coast', 'highland']);
    const [valley, coast, highland] = world.sites;
    expect(valley.flooded).toBeGreaterThan(0.5);
    expect(valley.fertility).toBeGreaterThan(highland.fertility);
    expect(coast.sea.length).toBeGreaterThan(highland.sea.length);
    expect(highland.flooded).toBeLessThan(0.1);
    const best = (id: SiteId) => Object.values(new TribeGame(world, id).view().yields).reduce((a, y) => a + y.cap, 0);
    expect(best('highland')).toBeLessThan(best('valley'));
    expect(best('highland')).toBeLessThan(best('coast'));
  });
});

describe('una partida', () => {
  it('se decide dos veces al año y antes de la seca ya se sabe cuánto ha llovido', () => {
    const game = new TribeGame(worlds[0], 'valley');
    expect(game.view()).toMatchObject({ year: 1, season: 'rains', rain: null });
    const turn = game.decide(plan({ farm: 10, gather: 10 }));
    expect(game.view()).toMatchObject({ year: 1, season: 'dry', rain: turn.rain });
    game.decide(plan({ farm: 10, gather: 10 }));
    expect(game.view()).toMatchObject({ year: 2, season: 'rains', rain: null });
  });

  it('las mismas decisiones dan la misma partida, y jugar no toca la isla de partida', () => {
    const before = worlds[0].ecosystem.state();
    expect(play(worlds[0], 'coast', cautious).turns).toEqual(play(worlds[0], 'coast', cautious).turns);
    expect(worlds[0].ecosystem.state()).toEqual(before);
  });

  it('no admite más gente de la que hay ni medias personas', () => {
    const game = new TribeGame(worlds[0], 'valley');
    expect(() => game.decide(plan({ fish: 21 }))).toThrow();
    expect(() => game.decide(plan({ fish: 1.5 }))).toThrow();
    expect(() => game.decide(plan({ fish: -1 }))).toThrow();
  });

  it('si nadie busca comida, se pierde por el reparto, y ya no se puede seguir', () => {
    const game = new TribeGame(worlds[0], 'valley');
    while (!game.end) game.decide(idle());
    expect(game.end).toEqual({ won: false, cause: 'allocation' });
    expect(game.view().people).toBeLessThan(MIN_PEOPLE);
    expect(() => game.decide(idle())).toThrow();
  });

  it('una sequía que ya explicó un hambre no explica también las siguientes', () => {
    const game = new TribeGame(worlds[0], 'valley');
    // Solo diez buscan comida, así que falta casi siempre por el reparto, con algún año seco de por medio.
    while (!game.end) {
      const fish = Math.min(6, game.view().people);
      game.decide(plan({ fish, farm: Math.min(4, game.view().people - fish) }));
    }
    expect(game.end).toEqual({ won: false, cause: 'allocation' });
  });

  it('talar quita bosque y da madera, y la canoa se hace con ella', () => {
    const game = new TribeGame(worlds[0], 'valley');
    const woods = game.view().woods;
    const felled = game.decide(plan({ fell: 6, farm: 14 })).felled;
    expect(felled).toBeGreaterThan(0);
    expect(game.view().woods).toBeLessThan(woods);
    expect(game.view().wood).toBeCloseTo(felled);
    game.decide(plan({ build: 6, farm: 14 }));
    expect(game.view().canoe).toBeGreaterThan(0);
    expect(game.view().wood).toBeCloseTo(felled - game.view().canoe * CANOE_WOOD);
  });

  it('talar mucho durante años acaba quitando pesca', () => {
    const stock = (fellers: number) => {
      const game = new TribeGame(worlds[1], 'coast');
      for (let k = 0; k < 16 && !game.end; k++) {
        const fish = Math.min(14, game.view().people);
        game.decide(plan({ fish, fell: Math.min(fellers, game.view().people - fish) }));
      }
      return game.view().fish;
    };
    expect(stock(6)).toBeLessThan(stock(0));
  });

  it('se gana zarpando con la canoa, y la partida guarda su causa', () => {
    const won = worlds.flatMap((world) => (['valley', 'coast'] as const).map((id) => play(world, id, cautious))).find((p) => p.game.end!.won)!;
    expect(won.game.end).toEqual({ won: true, cause: 'sailed' });
    expect(won.game.view().canoe).toBeCloseTo(1);
  });

  it('ninguna partida pasa del horizonte', () => {
    expect(play(worlds[0], 'highland', cautious).turns.length).toBeLessThanOrEqual(2 * HORIZON);
  });
});

describe('los golpes sin aviso', () => {
  it('la partida empieza cuando el primer año está en calma y no hay dos seguidos con golpe', () => {
    for (let k = 0; k < 40; k++) {
      const seed = hashSeed(`golpe-${k}`);
      const starts = startYears(seed, 10);
      expect(new Set(starts).size).toBe(10);
      for (const start of starts) {
        expect(strikes(seed, start + 1)).toBe(false);
        for (let year = start + 2; year <= start + HORIZON; year++) expect(strikes(seed, year) && strikes(seed, year - 1)).toBe(false);
      }
    }
  });

  /** La primera decisión de antes de las lluvias en la que la partida va bien. */
  function goingWell(turnsSoFar: Turn[], world: World, id: SiteId): number {
    const game = new TribeGame(world, id);
    for (const [k, turn] of turnsSoFar.entries()) {
      const view = game.view();
      if (k >= 4 && view.season === 'rains' && view.people >= DOING_WELL.people && view.food >= DOING_WELL.rations * view.people) return k;
      expect(game.decide(cautious.plan(view))).toEqual(turn);
    }
    throw new Error('La partida nunca fue bien');
  }

  it.each([
    ['ciclón', { cyclone: true }],
    ['crecida excepcional', { greatFlood: true }],
    ['ciclón con crecida', { cyclone: true, greatFlood: true }],
  ] as const)('%s: solo no acaba una partida que iba bien, y después se puede ganar', (_, storm) => {
    let saved = 0;
    for (const world of worlds) {
      for (const id of ['valley', 'coast'] as const) {
        const calm = play(world, id, cautious);
        if (!calm.game.end!.won) continue;
        const at = goingWell(calm.turns, world, id);
        const hit = play(world, id, cautious, { at, storm });
        expect(hit.turns[at].end).toBeNull();
        // La crecida no toca lo que está fuera de su alcance.
        if ('cyclone' in storm || site(world, id).flooded > 0) expect(hit.turns[at].lost.food).toBeGreaterThan(0);
        const ways = [hit, play(world, id, reader, { at, storm })];
        if (ways.some((way) => way.game.end!.won)) saved++;
        else expect.fail(`Tras el golpe no quedó forma de ganar en ${world.seed} ${id}`);
      }
    }
    expect(saved).toBeGreaterThan(0);
  });

  it('en el alto, la crecida excepcional no se lleva la despensa', () => {
    const world = worlds[0];
    expect(site(world, 'highland').flooded).toBeLessThan(0.1);
    const game = new TribeGame(world, 'highland');
    const turn = game.decide(plan({ fish: 20 }), { greatFlood: true });
    expect(turn.lost.food).toBeLessThan(2);
  });
});

describe('lo que cuenta cada decisión', () => {
  it('sin golpes, nada se pierde por ellos ni muere nadie por el golpe', () => {
    const turn = new TribeGame(worlds[0], 'coast').decide(plan({ fish: 20 }));
    expect(turn).toMatchObject({ struck: 0, lost: { food: 0, canoe: 0, harvest: 0 }, hunger: null });
  });

  it('un golpe dice cuánta gente y cuánta comida de la que se iba a traer se ha llevado', () => {
    const turn = new TribeGame(worlds[0], 'coast').decide(plan({ fish: 14, gather: 6 }), { cyclone: true });
    expect(turn.struck).toBeGreaterThan(0);
    expect(turn.lost.harvest).toBeGreaterThan(0);
  });

  it('un hambre dice cuántas raciones faltaban y cuál es su causa', () => {
    const game = new TribeGame(worlds[0], 'valley');
    game.decide(idle());
    const turn = game.decide(idle());
    expect(turn.hunger).toBe('allocation');
    expect(turn.short).toBeGreaterThan(0);
  });
});
