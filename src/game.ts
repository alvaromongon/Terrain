import { braked, Clock, dateAt, DEFAULT_PACE, PACES, seasonAt, tideAt, weatherAt } from './clock';
import type { Signal } from './gen/climate';
import { type Asked, type Disturbance, type LifeState, VERY_DRY } from './gen/ecosystem';
import type { Season } from './gen/seasons';
import type { LifeMessage, WorkerRequest } from './worker';

/** Radio de una tala o un incendio, en celdas: algo menos de un kilómetro. */
export const REACH = 11;

/** Lo que la partida pide fuera. */
export interface Table {
  ask(request: WorkerRequest): void;
  /** Avisa de algo que, a esta velocidad, podría pasar sin verse. */
  notify(text: string): void;
  /** Enseña cómo está ahora el ecosistema. */
  show(message: LifeMessage, stats: string): void;
  /** Ha cambiado algo de lo que se ve en los mandos: tiempo, herramienta, temporales o deshacer. */
  changed(): void;
}

/** La estación y la marea forzadas en Pruebas; vacío, las que toquen. */
export interface Forced {
  season: string;
  tide: string;
}

export interface Frame {
  dry: number;
  flood: number;
  tide: number;
  /** La fecha y lo que pasa; `null` mientras se asienta el ecosistema. */
  news: string | null;
}

const SEASON_TEXT: Record<Season, string> = { rains: 'lluvias', flood: 'crecida', dry: 'seca' };
const WINDS_TEXT: Record<Signal, string> = { none: '', weak: 'alisios flojos', clear: 'alisios muy flojos' };

/** Cómo viene el año: El Niño y La Niña solo se nombran si se notan. */
function yearText(rain: number, nino: number): string {
  const text = rain < VERY_DRY ? 'muy seco' : rain < 0.85 && nino > 0.5 ? 'seco' : rain > 1.1 ? 'lluvioso' : '';
  const cause = nino > 0.5 ? 'El Niño' : nino < 0 ? 'La Niña' : '';
  return text && cause ? `${text} por ${cause}` : text || cause;
}

const total = (field: Float32Array) => field.reduce((a, b) => a + b, 0);
const share = (v: number) => (100 * v).toLocaleString('es', { maximumFractionDigits: 1 });

/** El paso de los años en una isla: el reloj, los sucesos y las herramientas. */
export class Game {
  private clock = new Clock();
  playing = false;
  tool: Disturbance | null = null;
  /** Si los años pasaban al coger la herramienta, siguen al soltarla. */
  private resume = false;
  /** El ecosistema en el año 0 y ahora. */
  origin: LifeState | null = null;
  life: LifeState | null = null;
  canUndo = false;
  /** Temporales pedidos para el año que viene. */
  asked: Asked = {};
  /** Solo un año en camino a la vez: el reloj no pasa al siguiente hasta tener el actual. */
  private waiting = false;
  /** Cómo acaba el año en curso: se calcula al empezar y se enseña en plena seca. */
  private outcome: LifeMessage | null = null;
  /** Lluvia del año en curso; 1, lo normal. */
  private rain = 1;
  /** Si este año trae una crecida excepcional y si trae algún gran temporal. */
  private great = false;
  private storm = false;
  /** Lo que ha pasado este año. */
  private event = '';
  /** Lo que avisan los alisios del año que viene. */
  private tradeWinds: Signal = 'none';
  /** Coral que queda: solo se sabe al pasar un año. */
  private coral = 1;
  /** La velocidad que ha elegido el jugador; con el freno, el mando enseña la real y esta espera. */
  private chosen = DEFAULT_PACE;
  /** Lo más deprisa que deja ir el freno, como posición en `PACES`. */
  private limit = PACES.length - 1;

  constructor(private table: Table) {}

  /** Si ya hay ecosistema: hasta entonces no se puede pasar años ni tocar nada. */
  get ready(): boolean {
    return this.origin !== null;
  }

  get pace() {
    return this.clock.pace;
  }

  /** Vuelve al año 0 de otra isla; la velocidad elegida se queda. */
  reset(): void {
    this.origin = this.life = null;
    this.waiting = false;
    this.outcome = null;
    this.clock.time = 0;
    this.rain = 1;
    this.great = this.storm = false;
    this.asked = {};
    this.event = '';
    this.tradeWinds = 'none';
    this.resume = false;
    this.canUndo = false;
    this.coral = 1;
    this.tool = null;
    this.playing = false;
    this.table.changed();
  }

  /** Elige velocidad y devuelve la que queda: con el freno puesto, no pasa del límite. */
  choose(pace: number): number {
    this.chosen = Math.min(pace, this.limit);
    this.clock.pace = PACES[this.chosen];
    return this.chosen;
  }

  /** Pone la velocidad elegida o, con el freno, la que deja ver lo que se tiene a `reach`; `null`, sin freno. */
  brake(reach: number | null): { pace: number; held: boolean; text: string } {
    let now = this.chosen;
    if (reach !== null) ({ pace: now, limit: this.limit } = braked(this.chosen, reach, this.limit));
    else this.limit = PACES.length - 1;
    this.clock.pace = PACES[now];
    const held = now < this.chosen;
    const text = held ? 'Frenado: aléjate o quita el freno en Pruebas'
      : now === this.limit && this.limit < PACES.length - 1 ? 'Tan cerca, no va más deprisa' : this.clock.pace.shows;
    return { pace: now, held, text };
  }

  /** Un fotograma: corre el reloj y dice qué tiempo toca. */
  tick(dt: number, forced: Forced): Frame {
    const { clock } = this;
    if (this.playing && clock.advance(dt, !this.waiting)) {
      // A cámara lenta puede cambiarse de velocidad con un año aún sin enseñar.
      this.reveal();
      this.event = '';
      this.tradeWinds = 'none';
      this.great = this.storm = false;
      this.waiting = true;
      this.table.ask({ type: 'year', asked: this.asked });
      this.asked = {};
      this.table.changed();
    }
    if (clock.reckoned || (this.storm && clock.flooded)) this.reveal();
    const { time, pace } = clock;
    const { season, tide } = forced;
    const { dry, flood } = season ? { dry: Number(season === 'dry'), flood: Number(season === 'flood') } : weatherAt(time, this.rain, pace, this.great);
    return { dry, flood, tide: tide ? Number(tide) : tideAt(time, pace), news: this.news() };
  }

  private news(): string | null {
    if (!this.origin) return null;
    const { event, great, clock: { time, pace } } = this;
    const now = this.playing || time > 0 ? seasonAt(time, this.rain, pace) : null;
    const season = now && !(now === 'dry' && event.startsWith('muy seco')) && !(now === 'flood' && great) ? SEASON_TEXT[now] : '';
    // Los alisios solo se notan en la seca.
    const winds = now === 'dry' ? WINDS_TEXT[this.tradeWinds] : '';
    return [dateAt(time, pace), season, winds, event].filter(Boolean).join(' · ');
  }

  /** Lo que llega del worker. */
  receive(message: LifeMessage): void {
    // Los alisios no esperan a que se enseñe el año: se notan desde que empieza su seca.
    this.tradeWinds = message.tradeWinds;
    if (message.change !== 'year') return this.apply(message);
    const report = message.report!;
    this.waiting = false;
    this.rain = report.rain;
    this.great = report.greatFlood;
    this.storm = this.great || report.cyclone > 0;
    this.event = this.storm ? '' : yearText(this.rain, report.nino);
    this.outcome = message;
  }

  /** Enseña cómo ha acabado el año, si aún no se ha hecho. */
  private reveal(): void {
    const message = this.outcome;
    if (!message) return;
    this.outcome = null;
    const { cyclone = 0, greatFlood = false, nino = 0, rain = 1 } = message.report ?? {};
    if (cyclone || greatFlood) {
      this.event = [...(cyclone ? [cyclone > 0.75 ? 'ciclón muy fuerte' : 'ciclón'] : []), ...(greatFlood ? ['crecida excepcional'] : [])].join(' y ');
      this.table.notify(`Año ${message.year}: ${this.event}`);
    } else if (nino > 0.8) this.table.notify(`Año ${message.year}: El Niño fuerte${rain < VERY_DRY ? ', muy seco' : ''}`);
    this.apply(message);
  }

  private apply(message: LifeMessage): void {
    const { state, report, undos } = message;
    this.canUndo = undos > 0;
    this.coral = report?.coral ?? this.coral;
    const origin = (this.origin ??= state);
    this.life = state;
    if (report && report.burnt > 0.005) this.event = this.event ? `${this.event}, incendios` : 'incendios';
    const kept = (field: 'forest' | 'soil' | 'humus' | 'birds' | 'fish' | 'raptors' | 'sharks') => share(total(state[field]) / total(origin[field]));
    // De dos en dos: caben sin partirse y sin mover el menú.
    this.table.show(message, `Bosque ${kept('forest')} % · aves ${kept('birds')} %\nSuelo ${kept('soil')} % · mantillo ${kept('humus')} %\nCoral ${share(this.coral)} % · peces ${kept('fish')} %\nRapaces ${kept('raptors')} % · tiburones ${kept('sharks')} %`);
    this.table.changed();
  }

  toggleStorm(storm: keyof Asked): void {
    this.asked = { ...this.asked, [storm]: !this.asked[storm] };
    this.table.changed();
  }

  togglePlay(): void {
    // Con una herramienta en la mano, darle al tiempo es soltarla.
    if (this.tool) {
      this.resume = false;
      this.take(null);
    }
    this.playing = !this.playing;
    this.table.changed();
  }

  /** Coger la herramienta que ya se tiene es soltarla. */
  toggleTool(tool: Disturbance): void {
    this.take(this.tool === tool ? null : tool);
  }

  /** Mientras se elige dónde talar o quemar, el tiempo espera: así todo se puede deshacer. */
  take(tool: Disturbance | null): void {
    if (tool && !this.tool) {
      this.resume = this.playing;
      this.playing = false;
    }
    const back = !tool && this.tool && this.resume;
    this.tool = tool;
    if (back) this.playing = true;
    this.table.changed();
  }

  /** Aplica la herramienta en una celda de la malla base. */
  disturb(x: number, y: number): void {
    // Lo que falte por enseñar del año va antes que lo que se le haga ahora.
    this.reveal();
    this.table.ask({ type: 'disturb', kind: this.tool!, x, y, radius: REACH });
  }

  undo(): void {
    this.table.ask({ type: 'undo' });
  }
}
