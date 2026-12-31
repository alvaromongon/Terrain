import { describe, expect, it } from 'vitest';
import { causeOf, suffered } from '../src/tribe/famine';

describe('la causa de un hambre', () => {
  it('lo que un ciclón se llevó en las lluvias cuenta en la seca que viene', () => {
    const harm = suffered(suffered({}, { cyclone: 12 }), {});
    expect(causeOf(harm, 10)).toBe('cyclone');
  });

  it('lo que cubría la despensa no falta por el reparto', () => {
    // 20 personas, 13 guardadas y 2 cosechadas: faltan 5, y sin la sequía habrían sido 6 más de cosecha.
    expect(causeOf(suffered({}, { drought: 6 }), 5)).toBe('drought');
  });

  it('lo que ningún golpe explica es del reparto', () => {
    expect(causeOf({}, 20)).toBe('allocation');
    expect(causeOf(suffered({}, { exhausted: 2 }), 20)).toBe('allocation');
  });
});
