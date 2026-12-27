import { describe, expect, it } from 'vitest';
import { braked, Clock, dateAt, PACES, seasonAt, tideAt, weatherAt } from '../src/clock';

const [hour, day, week, month, year, fast] = PACES;
const moments = Array.from({ length: 400 }, (_, k) => 3 + k / 400);

describe('qué se ve a cada velocidad', () => {
  it('la marea, solo en la más lenta; en las demás, pleamar quieta', () => {
    const range = moments.map((t) => tideAt(t, hour));
    expect(Math.min(...range)).toBeLessThan(0.1);
    expect(Math.max(...range)).toBeGreaterThan(0.9);
    for (const pace of [day, week, month, year, fast]) expect(moments.every((t) => tideAt(t, pace) === 1)).toBe(true);
  });

  it('la crecida, hasta una semana por segundo; las estaciones, hasta un mes', () => {
    const peak = (pace: typeof hour) => Math.max(...moments.map((t) => weatherAt(t, 1, pace).flood));
    for (const pace of [hour, day, week]) expect(peak(pace)).toBe(1);
    for (const pace of [month, year, fast]) expect(peak(pace)).toBe(0);
    const seasons = (pace: typeof hour) => new Set(moments.map((t) => seasonAt(t, 1, pace)));
    expect(seasons(week)).toEqual(new Set(['rains', 'flood', 'dry']));
    expect(seasons(month)).toEqual(new Set(['rains', 'dry']));
    expect(seasons(year)).toEqual(new Set([null]));
  });

  it('un año muy seco amarillea más y no trae crecida', () => {
    const mean = (rain: number) => moments.reduce((a, t) => a + weatherAt(t, rain, week).dry, 0);
    expect(mean(0.52)).toBeGreaterThan(1.2 * mean(1));
    expect(Math.max(...moments.map((t) => weatherAt(t, 0.52, week).flood))).toBe(0);
    expect(weatherAt(3.2, 0.52, fast).dry).toBe(1);
    expect(weatherAt(3.2, 1, fast).dry).toBe(0);
  });

  it('una crecida excepcional sube más que la anual, y tampoco se pinta deprisa', () => {
    const peak = (pace: typeof hour) => Math.max(...moments.map((t) => weatherAt(t, 1.3, pace, true).flood));
    expect(peak(week)).toBeGreaterThan(2);
    expect(peak(month)).toBe(0);
  });

  it('nada salta de golpe, tampoco al cambiar de año', () => {
    for (let t = 2.9; t < 4.1; t += 1 / 365) {
      const [a, b] = [weatherAt(t, 1, week), weatherAt(t + 1 / 365, 1, week)];
      expect(Math.abs(a.dry - b.dry) + Math.abs(a.flood - b.flood)).toBeLessThan(0.15);
    }
  });

  it('la fecha cambia cada segundo a cualquier velocidad', () => {
    for (const pace of PACES) {
      const dates = Array.from({ length: 11 }, (_, k) => dateAt(4.2 + (k + 0.5) * pace.years, pace));
      expect(new Set(dates).size).toBeGreaterThanOrEqual(10);
    }
    expect(PACES.map((pace) => dateAt(4, pace))).toEqual(['Año 4, día 1, 0 h', 'Año 4, día 1', 'Año 4, semana 1', 'Año 4, mes 1', 'Año 4', 'Año 4']);
    expect(PACES.map((pace) => dateAt(4.99999, pace))).toEqual(['Año 4, día 365, 23 h', 'Año 4, día 365', 'Año 4, semana 52', 'Año 4, mes 12', 'Año 4', 'Año 4']);
  });
});

describe('frenar al acercarse', () => {
  const top = PACES.length - 1;

  it('cuanto más cerca, más despacio; con la isla entera a la vista, sin freno', () => {
    const paces = [220, 100, 50, 20, 8].map((reach) => braked(top, reach, top).pace);
    expect(paces).toEqual([top, 3, 2, 1, 0]);
  });

  it('nunca pasa de la velocidad elegida', () => {
    for (let chosen = 0; chosen <= top; chosen++) {
      for (let reach = 5; reach < 400; reach += 5) expect(braked(chosen, reach, top).pace).toBeLessThanOrEqual(chosen);
    }
  });

  it('al alejarse vuelve a la elegida, y en el límite no va y viene', () => {
    let limit = top;
    const at = (reach: number) => {
      const next = braked(4, reach, limit);
      limit = next.limit;
      return next.pace;
    };
    expect(at(220)).toBe(4);
    expect([124, 126, 124, 126].map(at)).toEqual([3, 3, 3, 3]);
    expect([31, 33, 31, 33].map(at)).toEqual([1, 1, 1, 1]);
    expect(at(220)).toBe(4);
  });
});

describe('reloj', () => {
  it('no pasa de año hasta tener calculado el actual', () => {
    const clock = new Clock();
    clock.pace = fast;
    let years = 0;
    for (let k = 0; k < 100; k++) if (clock.advance(0.1, false)) years++;
    expect([years, clock.year]).toEqual([0, 0]);
    expect(clock.advance(0.1, true)).toBe(true);
    expect(clock.year).toBe(1);
  });

  it('cada velocidad dura lo que dice', () => {
    const clock = new Clock();
    clock.pace = month;
    let seconds = 0;
    while (!clock.advance(0.02, true)) seconds += 0.02;
    expect(seconds).toBeCloseTo(12, 0);
  });

  it('despacio, los cambios del año se enseñan en la seca; deprisa, enseguida', () => {
    const clock = new Clock();
    clock.pace = week;
    clock.time = 3.4;
    expect(clock.reckoned).toBe(false);
    expect(clock.flooded).toBe(true);
    clock.time = 3.1;
    expect(clock.flooded).toBe(false);
    clock.time = 3.8;
    expect(clock.reckoned).toBe(true);
    clock.time = 3.1;
    clock.pace = fast;
    expect(clock.reckoned).toBe(true);
  });
});
