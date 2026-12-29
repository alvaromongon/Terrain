import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { CRAB, PIGEON, ROOSTING_BAT } from '../src/scene/critters';
import { FAR } from '../src/scene/foliageMaterial';
import { TRIANGLES } from '../src/scene/wildlife';
import { acacia, broadleaf, buttresses, conifer, crown, emergent, FEW_FRONDS, fern, fig, mangrove, palm, pandanus, rata } from '../src/scene/vegetation';

describe('detalle de cerca', () => {
  const scene = new Scene(new NullEngine());
  const far = () => crown(scene, 0.68, 0.95, [0.04, 0.95, 0.03], [0.27, 0.45, 0.19]);

  it.each([['hoja ancha', broadleaf], ['mangle', mangrove], ['conífera', conifer], ['acacia', acacia], ['higuera', fig], ['metrosidero', rata], ['emergente', emergent]])('%s: el tronco detallado añade como mucho 200 triángulos', (_, make) => {
    const [plain, close] = [make(scene, far()), make(scene, far(), true)].map((mesh) => mesh.getTotalIndices() / 3);
    expect(close).toBeGreaterThan(plain + 100);
    expect(close - plain).toBeLessThanOrEqual(200);
  });

  it.each([['palmera', palm, 9], ['helecho', fern, 13], ['pandano', pandanus, 9]])('%s: el tronco detallado añade entre 50 y 200 triángulos', (_, make, fronds) => {
    const extra = (make(scene, fronds, true).getTotalIndices() - make(scene, fronds).getTotalIndices()) / 3;
    expect(extra).toBeGreaterThan(50);
    expect(extra).toBeLessThanOrEqual(200);
  });

  it.each([['palmera', palm, 9], ['helecho', fern, 13], ['pandano', pandanus, 9]])('%s: antes del relevo, el tronco detallado se ciñe al del completo', (_, make, fronds) => {
    const [close, full] = [make(scene, fronds, true), make(scene, fronds)];
    const far = close.getVerticesData(FAR)!;
    const simple = full.getVerticesData(VertexBuffer.PositionKind)!;
    const box = (data: ArrayLike<number>, stride: number, keep: (i: number) => boolean) => {
      const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      for (let i = 0; i < data.length / stride; i++) {
        if (!keep(i)) continue;
        for (let k = 0; k < 3; k++) {
          low[k] = Math.min(low[k], data[i * stride + k]);
          high[k] = Math.max(high[k], data[i * stride + k]);
        }
      }
      return [...low, ...high];
    };
    const wooden = (mesh: typeof close) => {
      const alpha = mesh.getVerticesData(VertexBuffer.ColorKind)!;
      return (i: number) => alpha[i * 4 + 3] > 0.9;
    };
    const [a, b] = [box(far, 4, wooden(close)), box(simple, 3, wooden(full))];
    a.forEach((v, k) => expect(Math.abs(v - b[k])).toBeLessThan(0.03));
    for (let i = 0; i < far.length / 4; i++) if (wooden(close)(i)) expect(far[i * 4 + 3]).toBeLessThan(12);
  });

  it.each([['conífera', conifer], ['acacia', acacia], ['higuera', fig], ['metrosidero', rata], ['emergente', emergent]])('%s: antes del relevo, el detalle no asoma del modelo completo', (_, make) => {
    const [close, full] = [make(scene, far(), true), make(scene, far())];
    const reach = (data: ArrayLike<number>, stride: number, mesh: typeof close) => {
      const alpha = mesh.getVerticesData(VertexBuffer.ColorKind)!;
      let [wide, tall] = [0, 0];
      for (let i = 0; i < data.length / stride; i++) {
        if (alpha[i * 4 + 3] < 0.9) continue;
        wide = Math.max(wide, Math.hypot(data[i * stride], data[i * stride + 2]));
        tall = Math.max(tall, data[i * stride + 1]);
      }
      return { wide, tall };
    };
    const [a, b] = [reach(close.getVerticesData(FAR)!, 4, close), reach(full.getVerticesData(VertexBuffer.PositionKind)!, 3, full)];
    expect(a.wide).toBeLessThanOrEqual(b.wide + 0.01);
    expect(a.tall).toBeLessThanOrEqual(b.tall + 0.01);
  });

  it.each([false, true])('ningún modelo deja piezas sueltas en la escena (de cerca: %s)', (close) => {
    const own = new Scene(new NullEngine());
    for (const make of [broadleaf, mangrove, conifer, acacia, fig, rata, emergent]) {
      const top = crown(own, 0.68, 0.95, [0.04, 0.95, 0.03], [0.27, 0.45, 0.19]);
      const mesh = make(own, top, close);
      expect(own.meshes.filter((m) => m !== mesh && m !== top.mesh)).toEqual([]);
      mesh.dispose();
      top.mesh.dispose();
    }
    for (const [make, fronds] of [[palm, 9], [fern, 13], [pandanus, 9]] as const) {
      const mesh = make(own, fronds, close);
      expect(own.meshes.filter((m) => m !== mesh)).toEqual([]);
      mesh.dispose();
    }
  });

  it('cada cara de un contrafuerte mira hacia su lado', () => {
    const { mesh } = buttresses(scene, 5, 0.6, 0.38, [1, 1, 1]);
    const [p, n] = [mesh.getVerticesData(VertexBuffer.PositionKind)!, mesh.getVerticesData(VertexBuffer.NormalKind)!];
    // Por tabla, dos caras de ocho vértices; los impares están en el suelo, a un lado u otro del filo.
    for (let k = 0; k < 5; k++) {
      const [c, s] = [Math.cos(k * 2.39996 + 0.7), Math.sin(k * 2.39996 + 0.7)];
      for (const start of [k * 16, k * 16 + 8]) {
        const foot = start + 1;
        const side = Math.sign(-s * p[foot * 3] + c * p[foot * 3 + 2]);
        for (let i = start; i < start + 6; i++) expect((-s * n[i * 3] + c * n[i * 3 + 2]) * side).toBeGreaterThan(0);
      }
    }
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

  it.each([['palmera', palm, 9], ['helecho', fern, 13], ['pandano', pandanus, 9]])('%s: al alejarse acaba con la forma del modelo que la releva', (_, make, fronds) => {
    const [full, simple] = [make(scene, fronds), make(scene, FEW_FRONDS)];
    const [far, near] = [full.getVerticesData(FAR)!, simple.getVerticesData(VertexBuffer.PositionKind)!];
    const apart = (i: number) => {
      const [x, y, z] = far.slice(i * 4, i * 4 + 3);
      // Lo que se recoge en el eje queda dentro del tronco.
      if (x === 0 && z === 0) return 0;
      let best = Infinity;
      for (let k = 0; k < near.length; k += 3) best = Math.min(best, Math.hypot(near[k] - x, near[k + 1] - y, near[k + 2] - z));
      return best;
    };
    // El nervio puede caer entre los dos bordes de la hoja simple, que mide como mucho 0,1 de ancho.
    for (let i = 0; i < far.length / 4; i++) expect(apart(i)).toBeLessThan(0.051);
  });

  it('el pandano a media distancia no pasa de 130 triángulos', () => {
    expect(pandanus(scene, FEW_FRONDS).getTotalIndices() / 3).toBeLessThanOrEqual(130);
  });

  it.each(['birds', 'seabirds', 'bats', 'raptors', 'sharks'])('%s: entre 60 y 100 triángulos', (name) => {
    expect(TRIANGLES[name]).toBeGreaterThanOrEqual(60);
    expect(TRIANGLES[name]).toBeLessThanOrEqual(100);
  });

  it('peces y alevines siguen en 11 triángulos o menos', () => {
    expect(Math.max(TRIANGLES.fish, TRIANGLES.fry)).toBeLessThanOrEqual(11);
  });

  it.each([['cangrejo', CRAB], ['paloma posada', PIGEON], ['murciélago colgado', ROOSTING_BAT]])('%s: entre 100 y 150 triángulos', (_, body) => {
    const triangles = body.positions.length / 9;
    expect(triangles).toBeGreaterThanOrEqual(100);
    expect(triangles).toBeLessThanOrEqual(150);
  });
});
