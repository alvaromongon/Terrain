import { TribeGame, type Turn, type View } from '../tribe/game';
import type { Plan } from '../tribe/rules';
import { atYear, makeWorld, startYears, type SiteId, type World } from '../tribe/world';

export type Request = { type: 'new'; seed: number } | { type: 'choose'; site: SiteId } | { type: 'decide'; plan: Plan };
export type Response =
  | { type: 'sites'; seed: number; start: number; sites: Record<SiteId, View> }
  | { type: 'game'; view: View }
  | { type: 'turn'; turn: Turn; view: View };

/** La isla y la partida en curso. Fuera de aquí solo sale lo que se puede ver (`View`) y lo que ha pasado (`Turn`). */
export function createSession(make = makeWorld): (request: Request) => Response {
  let world: World;
  let game: TribeGame;
  return (request) => {
    if (request.type === 'new') {
      const made = make(request.seed);
      const [start] = startYears(made.ecosystem.climateSeed, 1);
      world = atYear(made, start);
      const sites = Object.fromEntries(world.sites.map((s) => [s.id, new TribeGame(world, s.id).view()])) as Record<SiteId, View>;
      return { type: 'sites', seed: request.seed, start, sites };
    }
    if (request.type === 'choose') {
      game = new TribeGame(world, request.site);
      return { type: 'game', view: game.view() };
    }
    const turn = game.decide(request.plan);
    return { type: 'turn', turn, view: game.view() };
  };
}
