import { FLOOD_RARE, FLOOD_YEARLY, type Season } from './gen/seasons';

const DAY = 1 / 365;
const HOUR = DAY / 24;
/** Lo que dura una marea, de pleamar a pleamar. */
const TIDE_CYCLE = 12.42 * HOUR;

export interface Pace {
  /** Años que pasan por segundo. */
  years: number;
  /** Lo que es un segundo. */
  name: string;
  /** Qué se puede ver a esta velocidad. */
  shows: string;
}

/** De más lento a más rápido. */
export const PACES: readonly Pace[] = [
  { years: HOUR, name: '1 hora', shows: 'Se ve subir y bajar la marea' },
  { years: DAY, name: '1 día', shows: 'Se ven las crecidas; la marea va demasiado rápida' },
  { years: 7 * DAY, name: '1 semana', shows: 'Se ven lluvias, crecida y seca' },
  { years: 1 / 12, name: '1 mes', shows: 'Se ven lluvias y seca; la crecida, demasiado rápida' },
  { years: 1, name: '1 año', shows: 'Se ve cambiar el bosque; las estaciones, demasiado rápidas' },
  { years: 2.5, name: '2,5 años', shows: 'Un siglo en 40 segundos' },
];
export const DEFAULT_PACE = 3;

/** Distancia a la que hay que alejarse para pasar de cada velocidad, de la más lenta en adelante; más lejos, sin freno. */
const BRAKES = [12, 32, 70, 125] as const;
/** Lo que hay que alejarse de más para soltar el freno: en el límite, la velocidad iría y vendría. */
const RELEASE = 1.12;

/**
 * Velocidad con el freno puesto, como posición en `PACES`: de cerca, la que deja ver lo que se mira,
 * y nunca más de la elegida. `before` es el freno anterior; `limit`, el de ahora.
 */
export function braked(chosen: number, reach: number, before: number): { pace: number; limit: number } {
  const top = PACES.length - 1;
  const at = (distance: number) => {
    const step = BRAKES.findIndex((edge) => distance < edge);
    return step < 0 ? top : step;
  };
  // Al alejarse cuenta algo menos de distancia; al acercarse, la que hay.
  const limit = Math.max(at(reach / RELEASE), Math.min(before, at(reach)));
  return { pace: Math.min(chosen, limit), limit };
}

/** Segundos que tiene que durar algo en pantalla para pintarlo: menos sería un parpadeo. */
const GLIMPSE = 2;
const visible = (duration: number, { years }: Pace) => duration / years >= GLIMPSE;

const ramp = (from: number, to: number, v: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));

/** La crecida de cada año, en partes del año: mes y medio dentro de las lluvias, que ocupan la primera mitad. */
const FLOOD = { rise: 0.2, full: 0.23, ebb: 0.3, end: 0.345 };
const DRY_START = 0.5;

export interface Weather {
  dry: number;
  /** 1 es la crecida de cada año; una excepcional sube más. */
  flood: number;
}

/** De 0 a 1, cómo de seco es un año según su lluvia. */
const drought = (rain: number) => 1 - ramp(0.55, 0.9, rain);

/** Lo que se ve en un momento del año, según lo que ha llovido y la velocidad. */
export function weatherAt(time: number, rain: number, pace: Pace, great = false): Weather {
  if (!visible(1 - DRY_START, pace)) return { dry: drought(rain), flood: 0 };
  const at = time - Math.floor(time);
  const thirst = drought(rain);
  // Amarillea al acabar las lluvias y reverdece con las primeras; en un año seco, casi no reverdece.
  const season = at < DRY_START ? 1 - ramp(0, 0.08, at) : ramp(DRY_START, 0.72, at);
  // El primer año empieza ya con todo verde.
  const dry = Math.max(time < 0.1 ? 0 : season, 0.6 * thirst);
  if (!visible(FLOOD.end - FLOOD.rise, pace)) return { dry, flood: 0 };
  const height = great ? FLOOD_RARE / FLOOD_YEARLY : ramp(0.65, 0.95, rain);
  return { dry, flood: ramp(FLOOD.rise, FLOOD.full, at) * (1 - ramp(FLOOD.ebb, FLOOD.end, at)) * height };
}

/** Altura de la marea, de 0 a 1; pleamar cuando pasa demasiado deprisa para verla. */
export const tideAt = (time: number, pace: Pace) => (visible(TIDE_CYCLE / 2, pace) ? 0.5 + 0.5 * Math.cos((time / TIDE_CYCLE) * 2 * Math.PI) : 1);

/** Estación, si a esta velocidad da tiempo a verla. */
export function seasonAt(time: number, rain: number, pace: Pace): Season | null {
  if (!visible(1 - DRY_START, pace)) return null;
  if (time - Math.floor(time) >= DRY_START) return 'dry';
  return weatherAt(time, rain, pace).flood > 0.3 ? 'flood' : 'rains';
}

/** La fecha, con el detalle que cambia cada segundo a esta velocidad: contar menos parecería que el tiempo está parado. */
export function dateAt(time: number, { years }: Pace): string {
  const year = Math.floor(time);
  const part = time - year;
  // El margen evita que el redondeo retrase el cambio.
  const count = (parts: number) => Math.min(parts, Math.floor(part * parts + 1e-6) + 1);
  if (years >= 1) return `Año ${year}`;
  if (years > 7 * DAY) return `Año ${year}, mes ${count(12)}`;
  if (years > DAY) return `Año ${year}, semana ${count(52)}`;
  const day = `Año ${year}, día ${count(365)}`;
  return years > HOUR ? day : `${day}, ${(count(365 * 24) - 1) % 24} h`;
}

/** Parte del año en la que se ve lo que ha cambiado: en plena seca, cuando hay fuegos. */
const RECKONING = 0.75;

/** El paso del tiempo. Cuenta en años; no cruza al siguiente hasta que el ecosistema ha calculado el actual. */
export class Clock {
  time = 0;
  pace = PACES[DEFAULT_PACE];

  get year(): number {
    return Math.floor(this.time);
  }

  /** Ya toca enseñar lo que ha cambiado este año. */
  get reckoned(): boolean {
    return this.past(RECKONING);
  }

  /** El río ya se ha salido: lo que arrastra una crecida excepcional cambia bajo el agua. */
  get flooded(): boolean {
    return this.past(FLOOD.full);
  }

  /** Si ya se ha llegado a esa parte del año; cuando las estaciones no se ven, siempre. */
  private past(part: number): boolean {
    return !visible(1 - DRY_START, this.pace) || this.time - this.year >= part;
  }

  /** Avanza `dt` segundos; `ready` dice si el año actual está calculado. Devuelve si empieza otro. */
  advance(dt: number, ready: boolean): boolean {
    const { year } = this;
    const next = this.time + dt * this.pace.years;
    if (next < year + 1) {
      this.time = next;
      return false;
    }
    if (!ready) return false;
    // De uno en uno, aunque se atasque: no se salta ningún año.
    this.time = Math.min(next, year + 1.9);
    return true;
  }
}
