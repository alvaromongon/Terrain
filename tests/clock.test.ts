import { describe, expect, it } from 'vitest';
import { Clock, dayAt, PACES, seasonAt, tideAt, weatherAt } from '../src/clock';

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

  it('nada salta de golpe, tampoco al cambiar de año', () => {
    for (let t = 2.9; t < 4.1; t += 1 / 365) {
      const [a, b] = [weatherAt(t, 1, week), weatherAt(t + 1 / 365, 1, week)];
      expect(Math.abs(a.dry - b.dry) + Math.abs(a.flood - b.flood)).toBeLessThan(0.15);
    }
  });

  it('los días solo se cuentan si da tiempo a leerlos', () => {
    expect(dayAt(4, day)).toBe(1);
    expect(dayAt(4.999, day)).toBe(365);
    expect(dayAt(4, week)).toBeNull();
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
    clock.time = 3.8;
    expect(clock.reckoned).toBe(true);
    clock.time = 3.1;
    clock.pace = fast;
    expect(clock.reckoned).toBe(true);
  });
});
