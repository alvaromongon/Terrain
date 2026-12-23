import { describe, expect, it } from 'vitest';
import { classify, effectiveTurn, pair, turn } from '../src/scene/gestures';
import { AdaptiveResolution } from '../src/scene/quality';

const p = (x: number, y: number) => ({ x, y });

describe('gestos con dos dedos', () => {
  it('distingue inclinar de pellizcar y espera a estar seguro', () => {
    const [a, b] = [p(100, 300), p(200, 300)];
    expect(classify(a, b, p(101, 296), p(200, 297))).toBeNull();
    expect(classify(a, b, p(102, 260), p(201, 265))).toBe('tilt');
    expect(classify(a, b, p(70, 300), p(230, 300))).toBe('pinch');
    // Un dedo sube y otro baja: gira.
    expect(classify(a, b, p(100, 270), p(200, 330))).toBe('pinch');
    // En vertical, uno sobre otro, deslizar los dos desplaza.
    expect(classify(p(100, 200), p(100, 300), p(100, 160), p(100, 260))).toBe('pinch');
  });

  it('mide el par y gira por el camino corto', () => {
    expect(pair(p(0, 0), p(30, 40))).toMatchObject({ middle: { x: 15, y: 20 }, distance: 50 });
    expect(turn(3.1, -3.1)).toBeCloseTo(0.083, 2);
    expect(turn(-3.1, 3.1)).toBeCloseTo(-0.083, 2);
    expect(effectiveTurn(0.1)).toBeCloseTo(0);
    expect(effectiveTurn(-0.5)).toBeCloseTo(-0.36);
  });
});

/** Simula segundos de juego; `fps` dice a cuánto va el equipo con cada resolución. */
function play(quality: AdaptiveResolution, seconds: number, fps: (ratio: number) => number): number[] {
  const seen = [quality.ratio];
  for (let t = 0; t < seconds * 1000;) {
    const ms = 1000 / fps(quality.ratio);
    t += ms;
    if (quality.sample(ms)) seen.push(quality.ratio);
  }
  return seen;
}

describe('resolución adaptable', () => {
  it('no toca nada si va fluido', () => {
    expect(play(new AdaptiveResolution(2), 60, () => 60)).toEqual([2]);
  });

  it('baja hasta que va bien y no se pone a oscilar', () => {
    const quality = new AdaptiveResolution(2);
    const seen = play(quality, 120, (r) => Math.min(60, 80 / (r * r)));
    expect(quality.ratio).toBeLessThan(1.5);
    expect(quality.ratio).toBeGreaterThanOrEqual(0.75);
    expect(seen.length).toBeLessThan(14);
  });

  it('se recupera cuando el equipo vuelve a ir sobrado', () => {
    const quality = new AdaptiveResolution(2);
    play(quality, 10, (r) => 60 / (r * r));
    expect(quality.ratio).toBeLessThan(1.5);
    play(quality, 120, () => 60);
    expect(quality.ratio).toBe(2);
  });

  it('no emborrona en balde una pantalla limitada a 30 Hz', () => {
    const quality = new AdaptiveResolution(2);
    const seen = play(quality, 25, () => 30);
    expect(quality.ratio).toBe(2);
    expect(seen.length).toBe(3);
  });

  it('ignora las pausas de una pestaña oculta', () => {
    const quality = new AdaptiveResolution(2);
    for (let k = 0; k < 10; k++) expect(quality.sample(5000)).toBe(false);
  });
});
