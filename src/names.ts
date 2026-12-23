import { createRng } from './gen/random';

const START = ['Mo', 'Ra', 'Ta', 'Hiva ', 'Nu', 'Ma', 'Va', 'Ao', 'Tu', 'Ha', 'Fa', 'Ka', 'Motu ', 'Pu'];
const MIDDLE = ['re', 'ta', 'nga', 'ro', 'hi', 'ku', 'va', 'pa', 'ri', 'lu', 'ma', 'ke'];
const END = ['a', 'nui', 'roa', 'iti', 'tea', 'ru', 'ra', 'hau', 'mana', 'ua'];

/** Nombre de aire polinesio, siempre el mismo para la misma semilla. */
export function islandName(seed: number): string {
  const rng = createRng(seed ^ 0x51ab);
  const pick = (list: string[]) => list[(rng() * list.length) | 0];
  const start = pick(START);
  const rest = pick(MIDDLE) + (rng() < 0.35 ? pick(MIDDLE) : '') + pick(END);
  return start.endsWith(' ') ? start + rest[0].toUpperCase() + rest.slice(1) : start + rest;
}
