import { describe, expect, it } from 'vitest';
import { eyeOf, turnAround, zoomAt, type Orbit, type Vec } from '../src/scene/orbit';

const start = (): Orbit => ({ alpha: -1.9, beta: 0.86, radius: 150, target: { x: 5, y: 0, z: -8 } });
const point: Vec = { x: 40, y: 7, z: 22 };

/** Dónde se ve un punto: proyección en perspectiva sobre los ejes de la pantalla. */
function seen(o: Orbit, p: Vec): [number, number] {
  const eye = eyeOf(o);
  const [ca, sa, cb, sb] = [Math.cos(o.alpha), Math.sin(o.alpha), Math.cos(o.beta), Math.sin(o.beta)];
  const v = [p.x - eye.x, p.y - eye.y, p.z - eye.z];
  const along = (x: number, y: number, z: number) => v[0] * x + v[1] * y + v[2] * z;
  const depth = along(-ca * sb, -cb, -sa * sb);
  return [along(-sa, 0, ca) / depth, along(-ca * cb, sb, -sa * cb) / depth];
}

describe('órbita', () => {
  it('el zoom deja quieto en pantalla el punto señalado, aunque esté en alto', () => {
    const o = start();
    const before = seen(o, point);
    for (let k = 0; k < 20; k++) zoomAt(o, point, 0.85);
    expect(seen(o, point)[0]).toBeCloseTo(before[0], 6);
    expect(seen(o, point)[1]).toBeCloseTo(before[1], 6);
    expect(o.radius).toBeCloseTo(150 * 0.85 ** 20, 6);
  });

  it('girar e inclinar deja quieto el punto agarrado y a la misma distancia', () => {
    const o = start();
    const before = seen(o, point);
    const distance = () => Math.hypot(...(['x', 'y', 'z'] as const).map((k) => eyeOf(o)[k] - point[k]));
    const far = distance();
    turnAround(o, point, -0.4, 0.5);
    turnAround(o, point, 1.2, 1.2);
    expect(seen(o, point)[0]).toBeCloseTo(before[0], 6);
    expect(seen(o, point)[1]).toBeCloseTo(before[1], 6);
    expect(distance()).toBeCloseTo(far, 6);
  });
});
