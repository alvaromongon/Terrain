/**
 * Los números de las reglas, explicados en `docs/dinamica.md`. Cambiar cualquiera cambia las partidas:
 * sube entonces `RULES_VERSION`.
 */
export const RULES_VERSION = '1';

export const TASKS = ['gather', 'fish', 'farm', 'fell', 'build'] as const;
export type Task = (typeof TASKS)[number];
/** Las tareas que dan de comer. */
export type FoodTask = 'gather' | 'fish' | 'farm';
export const FOOD_TASKS: readonly FoodTask[] = ['gather', 'fish', 'farm'];
/** Cuánta gente va a cada tarea; los que no van a ninguna no hacen nada. */
export type Plan = Record<Task, number>;
export type Season = 'rains' | 'dry';

export const idle = (): Plan => ({ gather: 0, fish: 0, farm: 0, fell: 0, build: 0 });

/** Con lo que llega la tribu. Una persona come una ración por estación. */
export const START = { people: 20, food: 30 };
/** Parte de la despensa que aguanta de una estación a otra. */
export const KEPT = 0.75;
/** De cada ración que falta, cuánta gente muere. */
export const STARVED = 0.4;
/** Parte de la gente que nace cada año, si sobra comida. */
export const BIRTHS = 0.06;
/** Con menos gente no queda quien lleve la tribu. */
export const MIN_PEOPLE = 6;
/** Lo que hace falta para zarpar: canoa terminada, gente y comida (raciones por persona). */
export const SAIL = { people: 15, rations: 2 };
/** Años que dura como mucho una partida. */
export const HORIZON = 30;

/** Celdas que tala una persona en una estación, y madera que pide la canoa, en celdas llenas de árboles. */
export const FELLED = 8;
export const CANOE_WOOD = 160;
/** Madera que labra una persona en una estación. */
export const BUILT = 3;

/**
 * Lo que se lleva un golpe, en partes: de la despensa, la cosecha, la recolección, la pesca y la canoa.
 * El ciclón, según su fuerza; la crecida, según cuánto de lo sembrado y guardado está donde llega.
 */
export const CYCLONE = { food: 0.4, farm: 0.6, gather: 0.5, fish: 0.4, canoe: 0.2, deaths: 2 };
export const GREAT_FLOOD = { food: 0.6, farm: 1, gather: 0.3, fish: 0, canoe: 0.25, deaths: 3 };
/** Cuánto va «bien» una partida: con esto, un solo golpe no la acaba. Gente y raciones por persona. */
export const DOING_WELL = { people: 16, rations: 1 };
