import { strikes } from '../gen/climate';
import { ECO_SCALE, Ecosystem } from '../gen/ecosystem';
import { generateIsland, type Island } from '../gen/island';
import { FLOOD_RARE, FLOOD_YEARLY } from '../gen/seasons';
import { HORIZON } from './rules';

/** Lado de la isla en la que se juega: el mismo que el de la web. */
export const SIZE = 512;
/** Hasta dónde llega la gente por tierra y por mar, en celdas del ecosistema (unos 160 m). */
const LAND_REACH = 16;
const SEA_REACH = 30;
/** Hasta dónde se va a por madera. */
const WOOD_REACH = 40;
/** Lo que hay entre un sitio y otro, como poco. */
const APART = 30;
/** Celdas que se pueden sembrar en cada sitio. */
const PLOTS = 30;

export type SiteId = 'valley' | 'coast' | 'highland';

export interface Site {
  id: SiteId;
  /** Celda del ecosistema donde está el poblado. */
  x: number;
  y: number;
  /** Celdas que se recorren buscando comida. */
  land: number[];
  /** Arrecife al que se sale a pescar. */
  sea: number[];
  /** Celdas que se siembran, de la mejor a la peor, y lo fértil que es su tierra. */
  plots: number[];
  fertility: number;
  /** Celdas de donde puede salir la madera, si tienen bosque, de la más cercana a la más lejana. */
  woods: number[];
  /** Parte de lo sembrado a la que llega una crecida excepcional. */
  flooded: number;
}

export interface World {
  seed: number;
  ecosystem: Ecosystem;
  sites: Site[];
}

/** Los tres sitios donde se puede empezar, sacados del terreno de la isla. */
export function findSites(island: Island, eco: Ecosystem): Site[] {
  const { size: m } = eco;
  const n = island.size;
  const base = (i: number) => ((i / m) | 0) * ECO_SCALE * n + (i % m) * ECO_SCALE;
  const land: number[] = [];
  for (let i = 0; i < m * m; i++) if (island.height[base(i)] > 0) land.push(i);
  const gap = (i: number, x: number, y: number) => ((i % m) - x) * ((i % m) - x) + (((i / m) | 0) - y) * (((i / m) | 0) - y);
  const reefs = land.length ? [...eco.fish.keys()].filter((i) => eco.fish[i] > 0) : [];

  const around = (x: number, y: number) => {
    const reach = (cells: number[], r: number) => cells.filter((i) => gap(i, x, y) <= r * r);
    const near = reach(land, LAND_REACH);
    const fertile = near
      .filter((i) => eco.soil[i] > 0.3)
      .sort((a, b) => island.fertility[base(b)] - island.fertility[base(a)] || a - b)
      .slice(0, PLOTS);
    const mean = (cells: number[], of: (i: number) => number) => cells.reduce((a, i) => a + of(i), 0) / Math.max(1, cells.length);
    return {
      x,
      y,
      land: near,
      sea: reach(reefs, SEA_REACH),
      plots: fertile,
      fertility: mean(fertile, (i) => island.fertility[base(i)]),
      flooded: mean(fertile, (i) => Number(island.flood[base(i)] < FLOOD_RARE)),
    };
  };
  const camps = land
    .filter((i) => (i % m) % 6 === 0 && ((i / m) | 0) % 6 === 0)
    .map((i) => ({ i, ...around(i % m, (i / m) | 0) }))
    .filter((c) => c.plots.length > 0);
  const chosen: typeof camps = [];
  /** El mejor sitio libre según `score`; lejos de los ya elegidos si se puede. */
  const pick = (score: (camp: (typeof camps)[number]) => number, fits: (camp: (typeof camps)[number]) => boolean) => {
    const free = camps.filter((c) => !chosen.includes(c));
    const apart = free.filter((c) => chosen.every((o) => gap(c.i, o.x, o.y) >= APART * APART));
    const pool = [apart.filter(fits), free.filter(fits), apart, free].find((list) => list.length > 0)!;
    let best = pool[0];
    for (const c of pool) if (score(c) > score(best)) best = c;
    chosen.push(best);
    return best;
  };
  // Vega: tierra muy fértil donde el río se sale. Costa: a la orilla, con mucho arrecife. Alto: a salvo del agua.
  const valley = pick((c) => c.fertility * (0.5 + c.flooded), (c) => island.flood[base(c.i)] < FLOOD_YEARLY * 1.5);
  const coast = pick((c) => c.sea.length, (c) => c.land.length < 0.8 * 3.14 * LAND_REACH * LAND_REACH);
  const highland = pick((c) => island.height[base(c.i)] - c.flooded - c.fertility, (c) => c.flooded < 0.1);

  return ([['valley', valley], ['coast', coast], ['highland', highland]] as const).map(([id, { i: _, ...camp }]) => ({
    id,
    ...camp,
    woods: land
      .filter((i) => gap(i, camp.x, camp.y) <= WOOD_REACH * WOOD_REACH)
      .sort((a, b) => gap(a, camp.x, camp.y) - gap(b, camp.x, camp.y) || a - b),
  }));
}

/** La isla de una semilla, asentada y sin nadie, con sus tres sitios. Tarda unos segundos. */
export function makeWorld(seed: number, size = SIZE): World {
  const island = generateIsland(seed, size);
  const ecosystem = Ecosystem.of(island)();
  return { seed, ecosystem, sites: findSites(island, ecosystem) };
}

/**
 * Los primeros `count` años en los que puede empezar una partida: el año siguiente no trae ni ciclón ni crecida
 * excepcional y, mientras dura, nunca los hay dos años seguidos. Así no se rebaja el daño: se elige cuándo cae.
 */
export function startYears(climateSeed: number, count: number): number[] {
  const found: number[] = [];
  for (let start = 1; found.length < count; start++) {
    let fair = !strikes(climateSeed, start + 1);
    for (let year = start + 2; fair && year <= start + HORIZON; year++) fair = !(strikes(climateSeed, year) && strikes(climateSeed, year - 1));
    if (fair) found.push(start);
  }
  return found;
}

/** El mundo tal como estará en el año `year`, sin nadie que lo haya tocado. El original no cambia. */
export function atYear(world: World, year: number): World {
  const ecosystem = world.ecosystem.fork();
  while (ecosystem.year < year) ecosystem.step();
  return { ...world, ecosystem };
}
