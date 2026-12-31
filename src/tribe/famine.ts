import { KEPT } from './rules';

/** Lo que quita comida sin que lo decida el reparto. */
export type Blow = 'drought' | 'cyclone' | 'flood' | 'exhausted';
/** Raciones que cada golpe ha quitado y aún se echan de menos. */
export type Harm = Partial<Record<Blow, number>>;

/** Lo de antes pesa lo que habría quedado en la despensa; se le suma lo de esta estación. */
export function suffered(before: Harm, now: Harm): Harm {
  const harm: Harm = {};
  for (const blow of ['drought', 'cyclone', 'flood', 'exhausted'] as const) {
    harm[blow] = (before[blow] ?? 0) * KEPT + Math.max(0, now[blow] ?? 0);
  }
  return harm;
}

/** La que más raciones ha quitado. Lo que ninguna explica es del reparto: poca gente buscando comida. */
export function causeOf(harm: Harm, short: number): Blow | 'allocation' {
  const blows = Object.entries(harm) as [Blow, number][];
  const unexplained = short - blows.reduce((a, [, rations]) => a + rations, 0);
  return blows.reduce<[Blow | 'allocation', number]>((a, b) => (b[1] > a[1] ? b : a), ['allocation', unexplained])[0];
}
