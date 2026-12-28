import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { CRAB } from '../src/scene/critters';
import { FAR } from '../src/scene/foliageMaterial';
import { broadleaf, crown, mangrove } from '../src/scene/vegetation';

describe('detalle de cerca', () => {
  const scene = new Scene(new NullEngine());
  const far = () => crown(scene, 0.68, 0.95, [0.04, 0.95, 0.03], [0.27, 0.45, 0.19]);

  it.each([['hoja ancha', broadleaf], ['mangle', mangrove]])('%s: el tronco detallado añade como mucho 200 triángulos', (_, make) => {
    const [plain, close] = [make(scene, far()), make(scene, far(), true)].map((mesh) => mesh.getTotalIndices() / 3);
    expect(close).toBeGreaterThan(plain + 100);
    expect(close - plain).toBeLessThanOrEqual(200);
  });

  it('antes del relevo, el tronco detallado ya tiene la forma del simple', () => {
    const mesh = broadleaf(scene, far(), true);
    const at = mesh.getVerticesData(FAR)!;
    const alpha = mesh.getVerticesData(VertexBuffer.ColorKind)!;
    let bark = 0;
    for (let i = 0; i < at.length / 4; i++) {
      if (Math.abs(alpha[i * 4 + 3] - 1.2) > 0.01) continue;
      bark++;
      const [x, y, z, range] = at.slice(i * 4, i * 4 + 4);
      expect(range).toBeLessThan(12);
      // Dentro del prisma de cuatro caras que se afina hacia arriba.
      expect(Math.abs(x) + Math.abs(z)).toBeLessThanOrEqual(0.08 * (1 - (0.4 * y) / 0.7) + 1e-5);
    }
    expect(bark).toBeGreaterThan(100);
  });

  it('el cangrejo tiene entre 100 y 150 triángulos', () => {
    const triangles = CRAB.positions.length / 9;
    expect(triangles).toBeGreaterThanOrEqual(100);
    expect(triangles).toBeLessThanOrEqual(150);
  });
});
