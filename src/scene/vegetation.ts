import '@babylonjs/core/Meshes/thinInstanceMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { sample, TREE_STRIDE, type Island } from '../gen/island';
import { elevation, toWorldX, toWorldZ } from './space';

type Rgb = [number, number, number];
const BARK: Rgb = [0.42, 0.32, 0.23];

/** Un bosque por especie: un solo draw call cada uno mediante thin instances. */
export function createVegetation(island: Island, scene: Scene): Mesh[] {
  const { trees, height, size: n } = island;
  const material = new StandardMaterial('trees', scene);
  material.specularColor = Color3.Black();

  const species = [palm(scene), broadleaf(scene), conifer(scene), acacia(scene)];
  return species.map((mesh, kind) => {
    const matrices: number[] = [];
    const colors: number[] = [];
    for (let t = 0; t < trees.length; t += TREE_STRIDE) {
      if (trees[t + 2] !== kind) continue;
      const [gx, gy] = [trees[t], trees[t + 1]];
      const s = trees[t + 3] * 0.62;
      const tint = trees[t + 4];
      const c = Math.cos(tint * 40) * s;
      const d = Math.sin(tint * 40) * s;
      const y = elevation(sample(height, n, gx, gy)) - 0.04;
      matrices.push(c, 0, -d, 0, 0, s * (0.85 + 0.3 * tint), 0, 0, d, 0, c, 0, toWorldX(gx, n), y, toWorldZ(gy, n), 1);
      const light = 0.8 + 0.4 * ((tint * 7) % 1);
      colors.push(light * (0.92 + 0.2 * tint), light, light * 0.95, 1);
    }
    mesh.material = material;
    mesh.isPickable = false;
    if (matrices.length === 0) {
      mesh.setEnabled(false);
      return mesh;
    }
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
    mesh.thinInstanceSetBuffer('color', new Float32Array(colors), 4, true);
    return mesh;
  });
}

function build(name: string, parts: [Mesh, Rgb][]): Mesh {
  for (const [part, color] of parts) {
    part.convertToFlatShadedMesh();
    const count = part.getTotalVertices();
    const colors = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) colors.set([...color, 1], i * 4);
    part.setVerticesData(VertexBuffer.ColorKind, colors);
  }
  const mesh = Mesh.MergeMeshes(parts.map(([p]) => p), true)!;
  mesh.name = name;
  return mesh;
}

function trunk(scene: Scene, height: number, diameter: number): [Mesh, Rgb] {
  const mesh = CreateCylinder('trunk', { height, diameterBottom: diameter, diameterTop: diameter * 0.6, tessellation: 4, cap: Mesh.NO_CAP }, scene);
  mesh.position.y = height / 2;
  return [mesh, BARK];
}

function blob(scene: Scene, radius: number, flat: number, at: Rgb, color: Rgb): [Mesh, Rgb] {
  const mesh = CreateIcoSphere('leaves', { radius, subdivisions: 1 }, scene);
  mesh.scaling.y = flat;
  mesh.position.set(...at);
  return [mesh, color];
}

function broadleaf(scene: Scene): Mesh {
  return build('broadleaf', [
    trunk(scene, 0.7, 0.16),
    blob(scene, 0.62, 0.85, [0, 1.0, 0], [0.27, 0.46, 0.2]),
    blob(scene, 0.42, 0.85, [0.32, 1.32, 0.12], [0.34, 0.55, 0.24]),
  ]);
}

function acacia(scene: Scene): Mesh {
  return build('acacia', [trunk(scene, 0.7, 0.12), blob(scene, 0.62, 0.38, [0, 0.82, 0], [0.5, 0.54, 0.25])]);
}

function conifer(scene: Scene): Mesh {
  const layer = (y: number, diameterBottom: number, color: Rgb): [Mesh, Rgb] => {
    const mesh = CreateCylinder('layer', { height: 0.85, diameterBottom, diameterTop: 0, tessellation: 6 }, scene);
    mesh.position.y = y;
    return [mesh, color];
  };
  return build('conifer', [
    trunk(scene, 0.5, 0.14),
    layer(0.75, 1.0, [0.2, 0.36, 0.24]),
    layer(1.3, 0.72, [0.25, 0.43, 0.28]),
  ]);
}

function palm(scene: Scene): Mesh {
  // Cada hoja son dos cuadriláteros que caen desde la copa, con cara por ambos lados.
  const positions: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const base = positions.length / 3;
    for (const [r, y, w] of [[0, 1.5, 0.05], [0.42, 1.62, 0.16], [0.85, 1.28, 0.03]]) {
      positions.push(c * r - s * w, y, s * r + c * w, c * r + s * w, y, s * r - c * w);
    }
    for (const q of [base, base + 2]) {
      indices.push(q, q + 1, q + 2, q + 1, q + 3, q + 2, q, q + 2, q + 1, q + 1, q + 2, q + 3);
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
  data.uvs = new Float32Array((positions.length / 3) * 2);
  const leaves = new Mesh('leaves', scene);
  data.applyToMesh(leaves);
  return build('palm', [trunk(scene, 1.5, 0.12), [leaves, [0.38, 0.56, 0.24]]]);
}
