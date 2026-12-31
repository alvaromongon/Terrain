import type { Ecosystem } from '../gen/ecosystem';
import { FOOD_TASKS, type FoodTask, type Plan, type Season } from './rules';
import type { Site } from './world';

/** Lo que rinde una tarea: raciones de la primera persona, y tope que da el sitio por mucha gente que vaya. */
export interface Yield {
  first: number;
  cap: number;
}
export type Yields = Record<FoodTask, Yield>;

const ramp = (from: number, to: number, v: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));

/** Cuanta más gente, menos saca cada uno: nunca se pasa del tope. */
export const crowd = (people: number, { first, cap }: Yield) => (people * first * cap > 0 ? (people * first * cap) / (cap + people * first) : 0);

/** Lo que rinde hoy el sitio en una estación de un año normal: sale de cómo está la isla. */
export function yields(site: Site, eco: Ecosystem, season: Season): Yields {
  const sum = (cells: number[], field: Float32Array) => cells.reduce((a, i) => a + field[i], 0);
  const forest = sum(site.land, eco.forest);
  const stock = sum(site.sea, eco.fish);
  const soil = site.plots.reduce((a, i) => a + Math.min(1, eco.soil[i] * (0.5 + 0.5 * eco.humus[i]) + 0.4 * Math.max(eco.loam[i], eco.ash[i])), 0) / Math.max(1, site.plots.length);
  const dry = season === 'dry';
  // En la seca apenas queda humedad para sembrar; algo más en las vegas.
  const field = 4.4 * site.fertility * soil * (dry ? 0.15 + 0.35 * site.flooded : 1);
  return {
    gather: { first: (2.4 * forest * (dry ? 0.6 : 1)) / Math.max(1, site.land.length), cap: forest * 0.06 * (dry ? 0.6 : 1) },
    fish: { first: 3.2 * Math.min(1, stock / 60), cap: stock * 0.3 },
    farm: { first: field, cap: field * site.plots.length * 0.7 },
  };
}

/** Lo que la lluvia del año deja de cada tarea: 1, lo normal. */
export function harvest(rain: number): Record<FoodTask, number> {
  return { gather: 0.4 + 0.6 * ramp(0.55, 0.95, rain), fish: 1, farm: ramp(0.5, 1, rain) };
}

/** Raciones que da un reparto. `left` es lo que queda de cada tarea tras la lluvia y los golpes. */
export function food(plan: Plan, of: Yields, left: Record<FoodTask, number> = { gather: 1, fish: 1, farm: 1 }): number {
  return FOOD_TASKS.reduce((a, task) => a + crowd(plan[task], of[task]) * left[task], 0);
}
