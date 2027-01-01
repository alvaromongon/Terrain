/**
 * Qué hay en la partida y cómo se relaciona: qué crea cada cosa, qué la gasta, cómo se arregla y cómo se aprovecha.
 * Es la fuente de `docs/relaciones.md`, que se genera desde aquí. Todos los números son estimaciones sin probar,
 * y las reglas de `rules.ts` (versión 1) todavía no los leen.
 */

/** Las medidas que tienen que sostener las relaciones, con su nombre en la spec. */
export const MEASURES = {
  B1: 'aprender sirve',
  B2: 'ningún plan manda',
  B3: 'decisiones difíciles',
  B4: 'tensión',
  B5: 'se entiende',
} as const;
export type Measure = keyof typeof MEASURES;

/** Parte que se pierde, de 0 a 1: en cada salida, en cada estación y con cada golpe. */
export interface Wear {
  use?: number;
  season?: number;
  cyclone?: number;
  flood?: number;
}

export interface Thing {
  name: string;
  text: string;
  /** Con cuánto se llega. En lo que se construye, su estado: 0 es roto y 1, como nuevo. */
  start?: number;
  wears?: Wear;
  /** Si se construye: se arregla, se hace otra vez y se desmonta. */
  built?: boolean;
  /** Parte de la gente que enferma en una estación, por cada causa; se suman. Cada enfermo guarda la suya. */
  ill?: { always: number; hungry: number; crowded: number };
  /** Parte de los enfermos que muere. */
  dies?: number;
  /** Parte de la gente que nace al año, si hay comida y sitio. */
  births?: number;
  /** Lo que queda del desgaste por uso con los alisios flojos, que avisan de un año seco. Que calmen el mar es una suposición. */
  calm?: number;
}

export type ThingId = 'island' | 'weather' | 'material' | 'canoe' | 'shelter' | 'food' | 'people' | 'leave';

export const THINGS: Record<ThingId, Thing> = {
  island: { name: 'Isla', text: 'bosque, suelo y laguna' },
  weather: { name: 'Tiempo', text: 'estaciones y temporales', calm: 0.5 },
  material: { name: 'Material', text: 'madera, fibra y cuerda', start: 0 },
  canoe: { name: 'Canoa', text: 'se gasta al usarla', start: 0.4, built: true, wears: { use: 0.04, season: 0.02, cyclone: 0.3, flood: 0.2 } },
  shelter: { name: 'Refugio', text: 'se gasta con el tiempo', start: 0, built: true, wears: { season: 0.05, cyclone: 0.4, flood: 0.3 } },
  food: { name: 'Comida', text: 'se come y se estropea', start: 4, wears: { season: 0.25, cyclone: 0.4, flood: 0.6 } },
  people: { name: 'Gente', text: 'manos, bocas y salud', start: 8, ill: { always: 0.05, hungry: 0.25, crowded: 0.15 }, dies: 0.1, births: 0.06 },
  leave: { name: 'Salir de la isla', text: '' },
};

/**
 * `make`, da; `build`, hace de cero; `repair`, arregla; `reuse`, desmonta: el objeto se pierde;
 * `care`, mantiene sana a la gente; `need`, hace falta para salir; `wear`, gasta.
 */
export type Kind = 'make' | 'build' | 'repair' | 'reuse' | 'care' | 'need' | 'wear';

export interface Relation {
  from: ThingId;
  to: ThingId;
  kind: Kind;
  text: string;
  amount?: number;
  /** Qué cuenta `amount`. */
  unit?: string;
  /** Trabajo que pide, en personas durante una estación, además del material. */
  hands?: number;
  /** Personas a las que siempre da de comer, pase lo que pase: evita morir en cadena. */
  floor?: number;
  supports: readonly Measure[];
}

export const RELATIONS: readonly Relation[] = [
  { from: 'island', to: 'food', kind: 'make', text: 'recolectar y pescar en la orilla', floor: 3, supports: ['B4'] },
  { from: 'island', to: 'food', kind: 'make', text: 'cultivar; un año seco lo pierde', supports: ['B1'] },
  { from: 'island', to: 'material', kind: 'make', text: 'talar y trenzar fibra', amount: 1, unit: 'por persona y estación', supports: ['B3'] },
  { from: 'canoe', to: 'food', kind: 'make', text: 'pescar lejos; se gasta menos con el mar en calma', supports: ['B1', 'B3'] },

  { from: 'material', to: 'canoe', kind: 'build', text: 'hacer otra', amount: 100, unit: 'de material', hands: 30, supports: ['B2'] },
  { from: 'material', to: 'canoe', kind: 'repair', text: 'arreglar', amount: 40, unit: 'de material, de rota a nueva', hands: 10, supports: ['B2', 'B3'] },
  { from: 'canoe', to: 'material', kind: 'reuse', text: 'desmontar', amount: 30, unit: 'de material si está nueva, y menos cuanto más gastada', supports: ['B2', 'B3'] },
  { from: 'material', to: 'shelter', kind: 'build', text: 'construir', amount: 24, unit: 'de material', hands: 8, supports: ['B2', 'B3'] },
  { from: 'material', to: 'shelter', kind: 'repair', text: 'arreglar', amount: 12, unit: 'de material, de roto a nuevo', hands: 4, supports: ['B3'] },
  { from: 'shelter', to: 'material', kind: 'reuse', text: 'desmontar', amount: 8, unit: 'de material si está nuevo, y menos cuanto más gastado', supports: ['B4'] },

  { from: 'food', to: 'people', kind: 'care', text: 'alimenta; sin ella, más enfermos', amount: 1, unit: 'ración por persona y estación', supports: ['B5'] },
  { from: 'shelter', to: 'people', kind: 'care', text: 'cobija; si falta sitio, más enfermos', amount: 12, unit: 'personas si está nuevo, y menos cuanto más gastado', supports: ['B5'] },

  { from: 'weather', to: 'canoe', kind: 'wear', text: 'gasta y rompe', supports: ['B4'] },
  { from: 'weather', to: 'shelter', kind: 'wear', text: 'gasta y rompe', supports: ['B4'] },
  { from: 'weather', to: 'food', kind: 'wear', text: 'estropea', supports: ['B1'] },

  { from: 'canoe', to: 'leave', kind: 'need', text: 'en buen estado', amount: 0.8, unit: 'o más, de 0 a 1', supports: ['B4'] },
  { from: 'food', to: 'leave', kind: 'need', text: 'víveres', amount: 2, unit: 'raciones por tripulante', supports: ['B3'] },
  { from: 'people', to: 'leave', kind: 'need', text: 'tripulación; el resto puede quedarse', amount: 4, unit: 'personas', supports: ['B2'] },
];

/** Lo que no tiene sentido en el modelo, en frases; vacío si está bien. */
export function problems(things: Record<ThingId, Thing> = THINGS, relations: readonly Relation[] = RELATIONS): string[] {
  const found: string[] = [];
  for (const [id, thing] of Object.entries(things) as [ThingId, Thing][]) {
    const say = (text: string) => found.push(`${thing.name}: ${text}`);
    const into = relations.filter((r) => r.to === id);
    const from = relations.filter((r) => r.from === id);
    // Lo que se aprovecha o se gasta no cuenta: hay que poder crearlo, y que sirva para algo.
    if (id !== 'island' && id !== 'weather' && !into.some((r) => r.kind !== 'reuse' && r.kind !== 'wear')) say('no sale de ningún sitio');
    if (id !== 'leave' && !from.some((r) => r.kind !== 'reuse')) say('no sirve para nada');
    if (into.some((r) => r.kind === 'wear') && !thing.wears) say('se gasta y no dice cuánto');
    if (!thing.built) continue;
    const build = into.find((r) => r.kind === 'build');
    const repair = into.find((r) => r.kind === 'repair');
    const reuse = from.find((r) => r.kind === 'reuse');
    if (!build) say('se gasta y no se puede hacer');
    if (!repair) say('se gasta y no se puede arreglar');
    if (!reuse) say('se gasta y no se puede desmontar');
    if (build && reuse && reuse.amount! >= build.amount!) say('desmontar da tanto material como cuesta hacerlo');
    if (build && repair && repair.amount! >= build.amount!) say('arreglar cuesta tanto como hacer otra');
    if ([build, repair].some((r) => r && !r.hands)) say('arreglarlo o hacerlo no pide manos');
    if (thing.start! < 0 || thing.start! > 1) say('su estado va de 0 a 1');
  }
  for (const measure of Object.keys(MEASURES) as Measure[]) {
    if (!relations.some((r) => r.supports.includes(measure))) found.push(`${measure}: ninguna relación la sostiene`);
  }
  return found;
}
