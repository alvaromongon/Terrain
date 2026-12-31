import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('../src/tribe/**/*.ts', { query: '?raw', import: 'default', eager: true });

/** Lo que importa o reexporta un fuente, también con `import()` y aunque solo sean tipos. */
const imports = (source: string) => [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
/** Solo se importa de las propias reglas y del simulador. */
const outside = (source: string) => imports(source).filter((target) => !/^(\.\/|\.\.\/gen\/)/.test(target));
/** Ni pantalla, ni azar sin semilla, ni cuentas que cambian de un navegador a otro. */
const UNSTABLE = /\b(document|window|HTMLElement|Date)\b|Math\.(random|sin|cos|tan|pow|exp|log|hypot|atan2?)\b|\*\*/;
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

describe('las reglas no dependen de la pantalla', () => {
  it.each([`import { a } from '../scene/view';`, `import { Engine } from '@babylonjs/core';`, `import { Game } from '../game';`])('detecta %s', (source) => {
    expect(outside(source)).toHaveLength(1);
  });

  it('ningún fichero de src/tribe importa la escena, Babylon.js ni la interfaz', () => {
    expect(Object.keys(sources)).toContain('../src/tribe/game.ts');
    expect(Object.entries(sources).flatMap(([path, source]) => outside(source).map((target) => `${path}: ${target}`))).toEqual([]);
  });

  it('ni usa nada que haga distinta la misma partida', () => {
    expect(Object.entries(sources).filter(([, source]) => UNSTABLE.test(code(source))).map(([path]) => path)).toEqual([]);
  });
});
