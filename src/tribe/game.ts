import type { Signal } from '../gen/climate';
import type { Asked, Ecosystem, Year } from '../gen/ecosystem';
import { causeOf, suffered, unaccounted, type Blow, type Harm } from './famine';
import {
  BIRTHS, BUILT, CANOE_WOOD, CYCLONE, FELLED, GREAT_FLOOD, HORIZON, KEPT, MIN_PEOPLE, SAIL, START, STARVED, TASKS, type Plan, type Season,
} from './rules';
import type { Site, SiteId, World } from './world';
import { food, harvest, yields, type Yields } from './yields';

/** Por qué se acaba una partida. */
export type Cause = 'sailed' | 'drought' | 'cyclone' | 'flood' | 'exhausted' | 'allocation' | 'time';
export interface End {
  won: boolean;
  cause: Cause;
}

/** Lo que ve quien decide: nada del clima que viene, salvo lo que avisan los alisios. */
export interface View {
  /** Años desde que empezó la partida, desde 1. */
  year: number;
  season: Season;
  people: number;
  food: number;
  /** Madera cortada sin labrar, y parte de la canoa hecha. */
  wood: number;
  canoe: number;
  tradeWinds: Signal;
  /** Lluvia de este año respecto a la normal; antes de las lluvias aún no se sabe. */
  rain: number | null;
  /** Lo que rinde cada tarea si no falta lluvia. */
  yields: Yields;
  /** Lo sano que está lo que hay alrededor respecto a como se encontró, de 0 a 1 o más. */
  forest: number;
  fish: number;
  /** Parte de lo sembrado donde llegaría una crecida excepcional. */
  flooded: number;
  /** Celdas de bosque que quedan por talar. */
  woods: number;
}

/** Lo que ha pasado tras una decisión. */
export interface Turn {
  year: number;
  season: Season;
  rain: number;
  /** Fuerza del ciclón, o 0, y si ha habido crecida excepcional. */
  cyclone: number;
  greatFlood: boolean;
  harvested: number;
  felled: number;
  deaths: number;
  births: number;
  /** De los muertos, quienes se ha llevado el golpe; el resto, el hambre. */
  struck: number;
  /** Lo que se ha llevado un golpe: de la despensa, de la canoa y de la comida que se iba a traer. */
  lost: { food: number; canoe: number; harvest: number };
  /** Raciones que ha quitado la falta de lluvia. */
  drought: number;
  /** Raciones que han faltado y, si por ello ha muerto gente, por qué. */
  short: number;
  hunger: Cause | null;
  end: End | null;
}

/** Una partida: una tribu en un sitio de la isla, dos decisiones al año. Mismas decisiones, misma partida. */
export class TribeGame {
  private readonly eco: Ecosystem;
  readonly site: Site;
  private year = 1;
  private season: Season = 'rains';
  private people = START.people;
  private stored = START.food;
  private wood = 0;
  private canoe = 0;
  /** El año del simulador en curso, desde que pasan las lluvias. */
  private report: Year | null = null;
  private readonly origin: { forest: number; fish: number; yields: Record<Season, Yields> };
  /** Muertes por cada causa: la mayor es la causa de la derrota. */
  private readonly toll: Partial<Record<Cause, number>> = {};
  /** Las raciones que cada golpe ha quitado y ningún hambre ha contado aún, desde la última vez que la despensa dio para todos. */
  private harm: Harm = {};
  end: End | null = null;

  /** `world` está en el año en que empieza la partida; no se toca. */
  constructor(world: World, site: SiteId) {
    this.eco = world.ecosystem.fork();
    this.site = world.sites.find((s) => s.id === site)!;
    this.origin = { ...this.around(), yields: { rains: yields(this.site, this.eco, 'rains'), dry: yields(this.site, this.eco, 'dry') } };
  }

  /** Una copia que sigue por su cuenta, para probar qué pasaría con cada reparto. */
  fork(): TribeGame {
    return Object.assign(Object.create(TribeGame.prototype) as TribeGame, this, { eco: this.eco.fork(), toll: { ...this.toll } });
  }

  private around() {
    const sum = (cells: number[], field: Float32Array) => cells.reduce((a, i) => a + field[i], 0);
    return { forest: sum(this.site.land, this.eco.forest), fish: sum(this.site.sea, this.eco.fish) };
  }

  view(): View {
    const now = this.around();
    return {
      year: this.year,
      season: this.season,
      people: this.people,
      food: this.stored,
      wood: this.wood,
      canoe: this.canoe,
      // Antes de las lluvias se recuerda lo que se vio en la seca anterior.
      tradeWinds: this.eco.tradeWinds(),
      rain: this.report?.rain ?? null,
      yields: yields(this.site, this.eco, this.season),
      forest: this.origin.forest ? now.forest / this.origin.forest : 0,
      fish: this.origin.fish ? now.fish / this.origin.fish : 0,
      flooded: this.site.flooded,
      woods: this.trees().length,
    };
  }

  private trees(): number[] {
    return this.site.woods.filter((i) => this.eco.forest[i] > 0.3);
  }

  /** Reparte a la gente y deja que pase la estación. `asked` fuerza temporales, para probar las reglas. */
  decide(plan: Plan, asked: Asked = {}): Turn {
    if (this.end) throw new Error('La partida ha terminado');
    const sent = TASKS.reduce((a, task) => a + plan[task], 0);
    if (TASKS.some((task) => plan[task] < 0 || !Number.isInteger(plan[task])) || sent > this.people) throw new Error('Reparto imposible');
    const { eco, site, season, year } = this;
    const rains = season === 'rains';

    // Lo que la tribu le hace a la isla va antes: la lluvia cae sobre lo talado y lo sembrado.
    const felled = plan.fell ? eco.till(this.trees().slice(0, plan.fell * FELLED)) : 0;
    eco.till(site.plots.slice(0, plan.farm));
    this.wood += felled;
    if (rains) this.report = eco.step(true, asked);
    const report = this.report!;
    const cyclone = rains ? report.cyclone : 0;
    const greatFlood = rains && report.greatFlood;

    const weather = harvest(report.rain);
    const left = { ...weather };
    for (const task of ['gather', 'fish', 'farm'] as const) {
      left[task] *= 1 - CYCLONE[task] * cyclone;
      if (greatFlood) left[task] *= 1 - GREAT_FLOOD[task] * (task === 'farm' ? site.flooded : 1);
    }
    const of = yields(site, eco, season);
    const harvested = food(plan, of, left);

    const built = Math.min(this.wood, plan.build * BUILT, (1 - this.canoe) * CANOE_WOOD);
    this.wood -= built;
    this.canoe += built / CANOE_WOOD;

    const flood = greatFlood ? site.flooded : 0;
    const lost = {
      food: this.stored * (1 - (1 - CYCLONE.food * cyclone) * (1 - GREAT_FLOOD.food * flood)),
      canoe: this.canoe * (1 - (1 - CYCLONE.canoe * cyclone) * (1 - GREAT_FLOOD.canoe * flood)),
    };
    this.stored += harvested - lost.food;
    this.canoe -= lost.canoe;

    // El golpe no mata por sí solo más allá de quienes sobran para seguir.
    const struck = Math.min(Math.floor(CYCLONE.deaths * cyclone + GREAT_FLOOD.deaths * flood), Math.max(0, this.people - MIN_PEOPLE));
    this.people -= struck;
    this.blame(cyclone >= flood ? 'cyclone' : 'flood', struck);

    const short = Math.max(0, this.people - this.stored);
    const starved = short >= 1 ? Math.min(this.people, Math.max(1, Math.round(short * STARVED))) : 0;
    const blows = this.blows(plan, { harvested, lost: lost.food, weather });
    this.harm = suffered(this.harm, blows);
    const hunger = starved ? causeOf(this.harm, short) : null;
    if (hunger) this.blame(hunger, starved);
    // Con la despensa otra vez llena para todos, lo perdido ya no se echa de menos.
    else if (this.stored >= 2 * this.people) this.harm = {};
    this.harm = unaccounted(this.harm, short);
    this.stored = Math.max(0, this.stored - this.people);
    this.people -= starved;

    let births = 0;
    if (!rains && !starved && this.stored >= this.people) births = Math.floor(this.people * BIRTHS);
    this.people += births;

    if (this.people < MIN_PEOPLE) this.end = { won: false, cause: this.worst() };
    else if (this.canoe >= 1 - 1e-9 && this.people >= SAIL.people && this.stored >= SAIL.rations * this.people) this.end = { won: true, cause: 'sailed' };
    else if (!rains && year >= HORIZON) this.end = { won: false, cause: 'time' };

    this.stored *= this.end ? 1 : KEPT;
    this.season = rains ? 'dry' : 'rains';
    if (!rains) {
      this.year++;
      this.report = null;
    }
    const harvestLost = cyclone || greatFlood ? Math.max(0, blows[greatFlood ? 'flood' : 'cyclone']! - lost.food) : 0;
    return {
      year, season, rain: report.rain, cyclone, greatFlood, harvested, felled, deaths: struck + starved, births, struck,
      lost: { ...lost, harvest: harvestLost }, drought: Math.max(0, blows.drought!), short, hunger, end: this.end,
    };
  }

  private blame(cause: Cause, deaths: number): void {
    this.toll[cause] = (this.toll[cause] ?? 0) + deaths;
  }

  /** Las raciones que ha quitado en esta estación cada cosa que no es el reparto. */
  private blows(plan: Plan, { harvested, lost, weather }: { harvested: number; lost: number; weather: Record<'gather' | 'fish' | 'farm', number> }): Harm {
    const of = yields(this.site, this.eco, this.season);
    const calm = food(plan, of, weather);
    const fine = food(plan, of);
    const struck: Blow = this.report!.greatFlood && this.season === 'rains' ? 'flood' : 'cyclone';
    return { [struck]: calm - harvested + lost, drought: fine - calm, exhausted: food(plan, this.origin.yields[this.season]) - fine };
  }

  private worst(): Cause {
    return (Object.entries(this.toll) as [Cause, number][]).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  }
}
