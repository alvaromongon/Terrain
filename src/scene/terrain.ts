import '@babylonjs/core/Engines/Extensions/engine.dynamicTexture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { Tree, TREE_STRIDE, type Island } from '../gen/island';
import { elevation, toWorldX, toWorldZ, WORLD } from './space';

/** Por debajo de esta altura el agua es opaca y no hace falta dibujar el fondo. */
const SEABED_LIMIT = -0.14;

export function createTerrain(island: Island, scene: Scene): Mesh {
  const { size: n, height } = island;
  const remap = new Int32Array(n * n).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cell = WORLD / (n - 1);
  const at = (x: number, y: number) =>
    elevation(height[Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))]);

  const vertex = (x: number, y: number) => {
    const i = y * n + x;
    if (remap[i] >= 0) return remap[i];
    positions.push(toWorldX(x, n), at(x, y), toWorldZ(y, n));
    const nx = at(x - 1, y) - at(x + 1, y);
    const nz = at(x, y + 1) - at(x, y - 1);
    const l = Math.sqrt(nx * nx + nz * nz + 4 * cell * cell);
    normals.push(nx / l, (2 * cell) / l, nz / l);
    uvs.push((x + 0.5) / n, 1 - (y + 0.5) / n);
    return (remap[i] = positions.length / 3 - 1);
  };

  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const i = y * n + x;
      if (Math.max(height[i], height[i + 1], height[i + n], height[i + n + 1]) < SEABED_LIMIT) continue;
      const a = vertex(x, y);
      const b = vertex(x + 1, y);
      const c = vertex(x, y + 1);
      const d = vertex(x + 1, y + 1);
      // La diagonal sigue la arista más llana: evita dientes de sierra en las crestas.
      if (Math.abs(height[i] - height[i + n + 1]) < Math.abs(height[i + 1] - height[i + n])) {
        indices.push(a, d, b, a, c, d);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  const mesh = new Mesh('terrain', scene);
  data.applyToMesh(mesh);

  const material = new StandardMaterial('ground', scene);
  material.diffuseTexture = paintTexture(island, scene);
  material.specularColor = Color3.Black();
  mesh.material = material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

/** Suelo generado en el worker, más ríos y la sombra de cada árbol, a doble resolución. */
function paintTexture(island: Island, scene: Scene): DynamicTexture {
  const { size: n, color, colorSize, rivers, trees } = island;
  const side = Math.min(colorSize * 2, scene.getEngine().getCaps().maxTextureSize);
  const base = document.createElement('canvas');
  base.width = base.height = colorSize;
  base.getContext('2d')!.putImageData(new ImageData(color, colorSize, colorSize), 0, 0);

  const texture = new DynamicTexture('ground-color', side, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(base, 0, 0, side, side);
  ctx.save();
  ctx.scale(side / n, side / n);
  ctx.translate(0.5, 0.5);

  ctx.fillStyle = 'rgba(14, 30, 18, 0.34)';
  for (let t = 0; t < trees.length; t += TREE_STRIDE) {
    const scale = trees[t + 3];
    const r = (trees[t + 2] === Tree.Conifer ? 0.8 : 1.1) * scale;
    ctx.beginPath();
    // El sol viene del noroeste: la sombra cae hacia el sureste.
    ctx.ellipse(trees[t] + 0.7 * scale, trees[t + 1] + 0.6 * scale, r * 1.25, r * 0.8, 0.73, 0, 7);
    ctx.fill();
  }

  ctx.lineCap = ctx.lineJoin = 'round';
  const strokeRivers = (style: string, extra: number) => {
    ctx.strokeStyle = style;
    for (const { points } of rivers) {
      for (let k = 3; k < points.length; k += 3) {
        ctx.lineWidth = 0.35 + 2.1 * points[k + 2] + extra;
        ctx.beginPath();
        ctx.moveTo(points[k - 3], points[k - 2]);
        ctx.lineTo(points[k], points[k + 1]);
        ctx.stroke();
      }
    }
  };
  strokeRivers('#5d7a4a', 0.7); // ribera
  strokeRivers('#3d8fa8', 0);
  ctx.restore();

  texture.update();
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}
