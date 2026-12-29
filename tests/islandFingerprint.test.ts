import { describe, expect, it } from 'vitest';
import { Ecosystem, type Year } from '../src/gen/ecosystem';
import { generateIsland } from '../src/gen/island';
import { hashSeed } from '../src/gen/random';
import { volcanismOf } from '../src/gen/volcanoes';
import { changes, fingerprint, type Fingerprint } from './fingerprint';

// Si falla porque la isla cambia a propósito: `npm test -- -u`, y se dice en el PR.
type Moments = Record<string, Fingerprint>;
const saved = import.meta.glob<Moments>('./fingerprints/*.json', { eager: true, import: 'default' });

/** Una semilla por clase de isla; `sevilla`, al tamaño de la aplicación. */
const CASES = [
  { name: 'sevilla', seed: hashSeed('sevilla'), size: 512, volcanism: 'dormant' },
  { name: '1', seed: 1, size: 256, volcanism: 'active' },
  { name: '2', seed: 2, size: 256, volcanism: 'none' },
];

/** La huella de la isla en cada momento de una historia con todo lo que se le puede hacer. */
function story(seed: number, size: number): Moments {
  const island = generateIsland(seed, size);
  const moments: Moments = { 'isla generada': fingerprint(island) };
  const eco = Ecosystem.of(island)();
  const note = (moment: string, years: Year[] = []) => {
    moments[moment] = fingerprint({ ...eco.state(), years });
  };
  note('al asentarse');
  note('a los 50 años', Array.from({ length: 50 }, () => eco.step()));
  const [middle, radius] = [size / 2, size / 4];
  eco.disturb('fell', middle, middle, radius);
  note('tras una tala');
  eco.disturb('burn', middle, middle, radius);
  note('tras un incendio');
  eco.undo();
  note('tras deshacer');
  note('tras un año con temporales pedidos', [eco.step(true, { greatFlood: true, cyclone: true, nino: true })]);
  return moments;
}

describe('huella guardada de la isla', () => {
  it.each(CASES)('semilla $name a $size: la isla y su historia no cambian', async ({ name, seed, size, volcanism }) => {
    expect(volcanismOf(seed)).toBe(volcanism);
    const moments = story(seed, size);
    // La tala y el incendio tienen que notarse, y deshacer, volver justo a la tala.
    expect(moments['tras una tala'].forest).not.toBe(moments['a los 50 años'].forest);
    expect(moments['tras un incendio'].forest).not.toBe(moments['tras una tala'].forest);
    expect(moments['tras deshacer']).toEqual(moments['tras una tala']);

    const before = saved[`./fingerprints/${name}.json`] ?? {};
    const different = Object.entries(moments).flatMap(([moment, now]) =>
      changes(before[moment] ?? {}, now).map((field) => `semilla ${name}, ${moment}: cambia ${field}`),
    );
    // Vitest compara el fichero entero y es quien lo reescribe con `-u`; el mensaje dice qué ha cambiado.
    await expect(`${JSON.stringify(moments, null, 2)}\n`).toMatchFileSnapshot(
      `./fingerprints/${name}.json`,
      `La huella no coincide:\n${different.join('\n')}`,
    );
  });
});
