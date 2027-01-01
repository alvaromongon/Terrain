import { describe, expect, it } from 'vitest';
import { problems, RELATIONS, THINGS, type Relation, type Thing, type ThingId } from '../src/tribe/relations';
import { relationsDoc } from '../src/tribe/relationsDoc';

const without = (drop: (r: Relation) => boolean) => RELATIONS.filter((r) => !drop(r));
const changed = (pick: (r: Relation) => boolean, change: Partial<Relation>) => RELATIONS.map((r) => (pick(r) ? { ...r, ...change } : r));
const things = (id: ThingId, change: Partial<Thing>): Record<ThingId, Thing> => ({ ...THINGS, [id]: { ...THINGS[id], ...change } });

describe('las relaciones del juego', () => {
  it('no tienen problemas', () => {
    expect(problems()).toEqual([]);
  });

  it('avisan si algo que se gasta no se puede arreglar, hacer otra vez o desmontar', () => {
    for (const [kind, text] of [['repair', 'arreglar'], ['build', 'hacer'], ['reuse', 'desmontar']] as const) {
      expect(problems(THINGS, without((r) => r.kind === kind && (r.to === 'canoe' || r.from === 'canoe')))).toEqual([`Canoa: se gasta y no se puede ${text}`]);
    }
  });

  it('avisan si desmontar da tanto como cuesta hacer, o si arreglar no sale a cuenta', () => {
    expect(problems(THINGS, changed((r) => r.kind === 'reuse' && r.from === 'shelter', { amount: 999 }))).toEqual(['Refugio: desmontar da tanto material como cuesta hacerlo']);
    expect(problems(THINGS, changed((r) => r.kind === 'repair' && r.to === 'canoe', { amount: 999 }))).toEqual(['Canoa: arreglar cuesta tanto como hacer otra']);
  });

  it('avisan si construir o arreglar no pide manos, o si algo se gasta sin decir cuánto', () => {
    expect(problems(THINGS, changed((r) => r.kind === 'repair' && r.to === 'shelter', { hands: 0 }))).toEqual(['Refugio: arreglarlo o hacerlo no pide manos']);
    expect(problems(things('canoe', { wears: undefined }))).toEqual(['Canoa: se gasta y no dice cuánto']);
  });

  it('avisan de lo que no se crea y de lo que no sirve para nada', () => {
    expect(problems(THINGS, without((r) => r.to === 'material' && r.kind === 'make'))).toEqual(['Material: no sale de ningún sitio']);
    expect(problems(THINGS, without((r) => r.from === 'people'))).toEqual(['Gente: no sirve para nada']);
  });

  it('avisan de una medida sin relaciones', () => {
    expect(problems(THINGS, RELATIONS.map((r) => ({ ...r, supports: r.supports.filter((m) => m !== 'B5') })))).toEqual(['B5: ninguna relación la sostiene']);
  });

  it('avisan si se llega con algo que ya está entero o no es posible', () => {
    expect(problems(things('canoe', { start: 1.2 }))).toEqual(['Canoa: su estado va de 0 a 1']);
  });

  it('recogen lo decidido en la spec', () => {
    const { people, canoe, weather, food } = THINGS;
    expect(people.start).toBe(8);
    expect(food.start!).toBeLessThan(people.start!);
    expect(canoe.start!).toBeGreaterThan(0);
    expect(canoe.start!).toBeLessThan(RELATIONS.find((r) => r.from === 'canoe' && r.to === 'leave')!.amount!);
    // Sin arreglarla, una canoa nueva que sale a pescar todo el año dura lo que un casco real: entre 8 y 10 años.
    expect(1 / (2 * (canoe.wears!.use! + canoe.wears!.season!))).toBeGreaterThanOrEqual(8);
    expect(1 / (2 * (canoe.wears!.use! + canoe.wears!.season!))).toBeLessThanOrEqual(10);
    expect(people.ill!.always).toBeGreaterThan(0);
    expect(weather.calm).toBeLessThan(1);
    expect(RELATIONS.some((r) => r.floor! > 0)).toBe(true);
    expect(RELATIONS.find((r) => r.from === 'people' && r.to === 'leave')!.amount).toBeLessThan(people.start!);
  });
});

it('docs/relaciones.md sale de los datos', async () => {
  await expect(relationsDoc()).toMatchFileSnapshot('../docs/relaciones.md');
});
