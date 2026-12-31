import { describe, expect, it } from 'vitest';
import { causeOf, suffered, unaccounted, type Harm } from '../src/tribe/famine';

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

  /** Estaciones seguidas con la despensa corta: la causa de cada una, como las encadena la partida. */
  const hungry = (blows: Harm[], short: number) => {
    let harm: Harm = {};
    return blows.map((now) => {
      harm = suffered(harm, now);
      const cause = causeOf(harm, short);
      harm = unaccounted(harm, short);
      return cause;
    });
  };

  it('un golpe pequeño que se repite no se suma de un hambre a otra', () => {
    const blows = Array.from({ length: 8 }, () => ({ exhausted: 2.5 }));
    expect(hungry(blows, 10)).toEqual(Array(8).fill('allocation'));
  });

  it('un golpe grande sigue contando mientras falte lo que se llevó, y luego ya no', () => {
    // De 60 raciones, cada hambre da cuenta de 10, y de lo demás aguantan tres cuartos.
    expect(hungry([{ cyclone: 60 }, {}, {}, {}, {}], 10)).toEqual(['cyclone', 'cyclone', 'cyclone', 'cyclone', 'allocation']);
  });
});
