import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('../src/gen/**/*.ts', { query: '?raw', import: 'default', eager: true });

/** Lo que importa o reexporta un fuente, también con `import()` y aunque solo sean tipos. */
function imports(source: string): string[] {
  return [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

/** De lo que importa el fichero, lo que `src/gen` no puede usar. */
function forbidden(file: string, source: string): string[] {
  return imports(source).filter(
    (target) => target.startsWith('@babylonjs') || /^\/src\/scene(\/|$)/.test(new URL(target, `file://${file}`).pathname),
  );
}

describe('src/gen no depende de la escena', () => {
  it.each([
    `import { a } from '../scene/chunks';`,
    `import type { A } from "../scene/chunks";`,
    `export * from '../scene';`,
    `import '../scene/view';`,
    `const a = await import('../scene/view');`,
    `import {\n  Engine,\n} from '@babylonjs/core/Engines/engine';`,
  ])('detecta %s', (source) => {
    expect(forbidden('/src/gen/x.ts', source)).toHaveLength(1);
  });

  it('ningún fichero de src/gen importa de src/scene ni de Babylon.js', () => {
    expect(Object.keys(sources)).toContain('../src/gen/island.ts');
    const found = Object.entries(sources).flatMap(([path, source]) =>
      forbidden(path.slice(2), source).map((target) => `${path}: ${target}`),
    );
    expect(found).toEqual([]);
  });
});
