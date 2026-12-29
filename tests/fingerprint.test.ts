import { describe, expect, it } from 'vitest';
import { changes, fingerprint } from './fingerprint';

const sample = () => ({ size: 2, height: new Float32Array([0.5, -1]), rivers: [{ points: new Float32Array([1, 2]), name: 'a' }] });

describe('huella', () => {
  it('no depende del orden en que se declaren los campos, tampoco dentro de otros', () => {
    const reordered = { rivers: [{ name: 'a', points: new Float32Array([1, 2]) }], height: new Float32Array([0.5, -1]), size: 2 };
    expect(fingerprint(reordered)).toEqual(fingerprint(sample()));
  });

  it.each<[string, string, unknown, unknown]>([
    ['un bit de una matriz', 'height', new Float32Array([0.5, -1]), new Float32Array([0.5 + 2 ** -24, -1])],
    ['un número suelto, sin redondear', 'size', 2, 2 + 2 ** -51],
    ['el signo de un cero', 'size', 0, -0],
    ['un valor dentro de una lista', 'rivers', [{ name: 'a' }], [{ name: 'b' }]],
    ['el tipo de una matriz', 'height', new Float32Array([0.5]), new Float64Array([0.5])],
  ])('cambia con %s', (_, field, before, after) => {
    expect(changes(fingerprint({ [field]: before }), fingerprint({ [field]: after }))).toEqual([field]);
  });

  it('dice qué campos faltan o sobran', () => {
    expect(changes({ a: '1', b: '2' }, { b: '2', c: '3' })).toEqual(['a', 'c']);
  });

  it('no acepta lo que no sabe leer entero', () => {
    expect(() => fingerprint({ cells: new Set([1]) })).toThrow('cells');
  });
});
