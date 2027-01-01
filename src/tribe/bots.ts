import type { View } from './game';
import { BUILT, CANOE_WOOD, FELLED, FOOD_TASKS, idle, TASKS, type Plan } from './rules';
import type { SiteId } from './world';
import { crowd, food, harvest } from './yields';

/** Quien juega: elige sitio viendo los tres, y reparte viendo lo mismo que una persona. */
export interface Bot {
  name: string;
  site(views: Record<SiteId, View>): SiteId;
  plan(view: View): Plan;
}

const SITES: readonly SiteId[] = ['valley', 'coast', 'highland'];
const SITE_NAMES: Record<SiteId, string> = { valley: 'la vega', coast: 'la costa', highland: 'el alto' };

/** Añade gente a la comida de una en una, donde más dé, hasta llegar a `wanted` raciones o quedarse sin gente. */
export function feed(view: View, wanted: number, left = { gather: 1, fish: 1, farm: 1 }): { plan: Plan; spare: number } {
  const plan = idle();
  let spare = view.people;
  while (spare > 0 && food(plan, view.yields, left) < wanted) {
    let best = null;
    let most = 0.05;
    for (const task of FOOD_TASKS) {
      const more = (crowd(plan[task] + 1, view.yields[task]) - crowd(plan[task], view.yields[task])) * left[task];
      if (more > most) [best, most] = [task, more];
    }
    if (!best) break;
    plan[best]++;
    spare--;
  }
  return { plan, spare };
}

/** Los que sobran trabajan en la canoa: talan la madera que falte y labran la que haya. */
function canoe(view: View, plan: Plan, spare: number, felling = true): Plan {
  const needed = (1 - view.canoe) * CANOE_WOOD - view.wood;
  const fell = felling && needed > 0 && view.woods > 0 ? Math.min(spare, Math.ceil(spare / 2), Math.ceil(needed / FELLED)) : 0;
  const build = Math.min(spare - fell, Math.ceil((view.wood + fell * FELLED * 0.5) / BUILT), Math.ceil((1 - view.canoe) * (CANOE_WOOD / BUILT)));
  return { ...plan, fell, build };
}

/** El sitio donde la gente de partida saca más comida en un año normal. */
function richest(views: Record<SiteId, View>): SiteId {
  const meal = (view: View) => food(feed(view, Infinity).plan, view.yields);
  return SITES.reduce((a, b) => (meal(views[b]) > meal(views[a]) ? b : a));
}

/** Azar con semilla: cada partida, sus propias ocurrencias. */
export function randomBot(seed: number): Bot {
  let state = seed >>> 0 || 1;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return {
    name: 'al azar',
    site: () => SITES[Math.floor(next() * SITES.length)],
    plan(view) {
      const plan = idle();
      for (let k = 0; k < view.people; k++) plan[TASKS[Math.floor(next() * TASKS.length)]]++;
      return plan;
    },
  };
}

/** Solo mira la estación en la que está: come hoy y, si sobra gente, a la canoa. */
export const shortSighted: Bot = {
  name: 'a corto plazo',
  site: richest,
  plan(view) {
    const { plan, spare } = feed(view, Math.max(0, view.people - view.food));
    return canoe(view, plan, spare);
  },
};

/** Quiere llenar la despensa antes de pensar en la canoa. */
export const cautious: Bot = {
  name: 'prudente',
  site: richest,
  plan(view) {
    const { plan, spare } = feed(view, Math.max(0, 3 * view.people - view.food));
    return canoe(view, plan, spare);
  },
};

type Shares = Record<'gather' | 'fish' | 'farm' | 'fell', number>;

/** El mismo reparto pase lo que pase, según la estación: partes de la gente; el resto, a la canoa. */
function fixed(name: string, site: SiteId, rains: Shares, dry: Shares): Bot {
  return {
    name,
    site: () => site,
    plan(view) {
      const shares = view.season === 'rains' ? rains : dry;
      const plan = idle();
      for (const task of ['gather', 'fish', 'farm', 'fell'] as const) plan[task] = Math.floor(shares[task] * view.people);
      plan.build = view.people - plan.gather - plan.fish - plan.farm - plan.fell;
      return plan;
    },
  };
}

/** Los repartos fijos que se prueban en cada sitio: antes de las lluvias y antes de la seca. */
const SHARES: Record<string, [Shares, Shares]> = {
  mar: [{ gather: 0.2, fish: 0.35, farm: 0.2, fell: 0.1 }, { gather: 0.25, fish: 0.45, farm: 0.05, fell: 0.1 }],
  campo: [{ gather: 0.15, fish: 0.2, farm: 0.4, fell: 0.1 }, { gather: 0.3, fish: 0.35, farm: 0.1, fell: 0.1 }],
  prisa: [{ gather: 0.2, fish: 0.3, farm: 0.15, fell: 0.2 }, { gather: 0.2, fish: 0.45, farm: 0, fell: 0.2 }],
};

export const fixedPlan: Bot = fixed('de plan fijo', 'coast', ...SHARES.mar);

/** Cada reparto fijo en cada sitio. */
const FIXED_PLANS: readonly Bot[] = SITES.flatMap((site) => Object.entries(SHARES).map(([name, shares]) => fixed(`${name} en ${SITE_NAMES[site]}`, site, ...shares)));

/**
 * Una receta: siempre la misma gente en la canoa hasta acabarla y el resto donde más comida dé un año normal.
 * No mira la lluvia, los alisios ni cómo está la isla.
 */
export function recipe(site: SiteId, hands: number): Bot {
  return {
    name: `${hands} a la canoa en ${SITE_NAMES[site]}`,
    site: () => site,
    plan(view) {
      const busy = view.canoe >= 1 - 1e-9 ? 0 : Math.min(hands, view.people);
      const needed = (1 - view.canoe) * CANOE_WOOD - view.wood;
      const fell = busy && needed > 0 && view.wood < busy * BUILT ? Math.min(Math.ceil(busy * 0.3), Math.ceil(needed / FELLED)) : 0;
      return { ...feed({ ...view, people: view.people - busy }, Infinity).plan, fell, build: busy - fell };
    },
  };
}

/** Las estrategias sin leer la isla de B1 y B2: los repartos fijos y las recetas. Si alguien encuentra otra que gane, va aquí. */
export const PLANS: readonly Bot[] = [...FIXED_PLANS, ...SITES.flatMap((site) => [4, 7, 10].map((hands) => recipe(site, hands)))];

/** Lee la isla: guarda de más si los alisios aflojan, no siembra lo que la seca va a perder y deja el bosque si la pesca baja. */
export const reader: Bot = {
  name: 'lector',
  site: richest,
  plan(view) {
    const warned = view.tradeWinds !== 'none';
    const clear = view.tradeWinds === 'clear';
    // Antes de las lluvias el aviso es para este año; en la seca, para el que viene.
    const expected = view.rain ?? (clear ? 0.7 : warned ? 0.9 : 1);
    const reserve = view.season === 'dry' && warned ? (clear ? 2.2 : 1.6) : 1.2;
    const { plan, spare } = feed(view, Math.max(0, (1 + reserve) * view.people - view.food), harvest(expected));
    // Para zarpar hacen falta víveres: con la canoa casi hecha, se llena la despensa.
    if (view.canoe > 0.9) {
      const last = feed(view, Math.max(0, 3.2 * view.people - view.food), harvest(expected));
      return canoe(view, last.plan, last.spare);
    }
    return canoe(view, plan, spare, view.fish > 0.85);
  },
};

export const bots = (seed: number): Bot[] => [randomBot(seed), shortSighted, cautious, fixedPlan, reader];
