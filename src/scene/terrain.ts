import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import '@babylonjs/core/Engines/Extensions/engine.dynamicTexture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { Tree, TREE_STRIDE, type Island } from '../gen/island';
import type { ChunkMessage } from '../gen/worker';
import { LEVELS, levelFor } from './chunks';
import { createGroundMaterial, type SeasonState } from './groundMaterial';
import type { ShoreMaps } from './shore';

export type ChunkRequester = (cx: number, cy: number, level: number) => void;

interface Chunk {
  cx: number;
  cy: number;
  shown: number;
  pending: number;
  meshes: (Mesh | undefined)[];
}

/** Peticiones simultáneas al worker: pocas, para que al moverse rápido no se acumulen. */
const MAX_PENDING = 3;

/** Terreno por bloques: cada uno muestra el nivel de detalle que toca según la distancia. */
export class Terrain {
  private readonly chunks: Chunk[];
  private readonly material: StandardMaterial;
  private pending = 0;

  constructor(
    island: Island,
    messages: ChunkMessage[],
    season: SeasonState,
    shore: ShoreMaps,
    life: RawTexture,
    private readonly scene: Scene,
    private readonly request: ChunkRequester,
  ) {
    this.material = createGroundMaterial(island, season, shore, life, scene);
    this.material.diffuseTexture = paintTexture(island, scene);
    this.chunks = messages.map((m) => ({
      cx: m.cx, cy: m.cy, shown: 0, pending: -1, meshes: [this.createMesh(m, true)],
    }));
  }

  /** Recibe un bloque detallado del worker. */
  receive(message: ChunkMessage): void {
    const chunk = this.chunks.find((c) => c.cx === message.cx && c.cy === message.cy);
    if (!chunk || chunk.pending !== message.level) return;
    chunk.pending = -1;
    this.pending--;
    chunk.meshes[message.level] = this.createMesh(message, false);
  }

  update(eye: Vector3): void {
    const wanted: { chunk: Chunk; level: number; distance: number }[] = [];
    for (const chunk of this.chunks) {
      const distance = this.distance(chunk, eye);
      const level = levelFor(distance, chunk.shown);
      if (chunk.meshes[level]) this.show(chunk, level);
      else if (chunk.pending < 0 && this.inView(chunk)) wanted.push({ chunk, level, distance });

      // Al alejarse se liberan los niveles finos, con margen para no rehacerlos enseguida.
      for (let l = 1; l < LEVELS.length; l++) {
        if (chunk.meshes[l] && l !== chunk.shown && distance > LEVELS[l].range * 1.7) {
          chunk.meshes[l]!.dispose();
          chunk.meshes[l] = undefined;
        }
      }
    }
    wanted.sort((a, b) => a.distance - b.distance);
    for (const { chunk, level } of wanted) {
      if (this.pending >= MAX_PENDING) break;
      chunk.pending = level;
      this.pending++;
      this.request(chunk.cx, chunk.cy, level);
    }
  }

  dispose(): void {
    for (const chunk of this.chunks) for (const mesh of chunk.meshes) mesh?.dispose();
    this.material.dispose(true, true);
  }

  private show(chunk: Chunk, level: number): void {
    if (chunk.shown === level) return;
    chunk.meshes[level]!.setEnabled(true);
    chunk.meshes[chunk.shown]?.setEnabled(false);
    chunk.shown = level;
  }

  private inView(chunk: Chunk): boolean {
    const planes = this.scene.frustumPlanes;
    return !!planes && chunk.meshes[0]!.isInFrustum(planes);
  }

  private distance(chunk: Chunk, eye: Vector3): number {
    const { minimumWorld: lo, maximumWorld: hi } = chunk.meshes[0]!.getBoundingInfo().boundingBox;
    const dx = Math.max(lo.x - eye.x, 0, eye.x - hi.x);
    const dy = Math.max(lo.y - eye.y, 0, eye.y - hi.y);
    const dz = Math.max(lo.z - eye.z, 0, eye.z - hi.z);
    return Math.hypot(dx, dy, dz);
  }

  private createMesh({ cx, cy, level, geometry }: ChunkMessage, enabled: boolean): Mesh {
    const data = new VertexData();
    data.positions = geometry.positions;
    data.normals = geometry.normals;
    data.uvs = geometry.uvs;
    data.indices = geometry.indices;
    const mesh = new Mesh(`terrain-${cx}-${cy}-${level}`, this.scene);
    data.applyToMesh(mesh);
    mesh.material = this.material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    mesh.setEnabled(enabled);
    return mesh;
  }
}

/** Suelo generado en el worker, a doble resolución, más la sombra de cada árbol. */
function paintTexture(island: Island, scene: Scene): DynamicTexture {
  const { size: n, color, colorSize, trees } = island;
  const side = Math.min(colorSize * 2, scene.getEngine().getCaps().maxTextureSize);
  const base = document.createElement('canvas');
  base.width = base.height = colorSize;
  base.getContext('2d')!.putImageData(new ImageData(color, colorSize, colorSize), 0, 0);

  const texture = new DynamicTexture('ground-color', side, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(base, 0, 0, side, side);
  ctx.scale(side / n, side / n);
  ctx.translate(0.5, 0.5);
  // Negro puro: con cualquier tinte, el suelo tomaría la sombra sobre arena por pasto.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  for (let t = 0; t < trees.length; t += TREE_STRIDE) {
    const scale = trees[t + 3];
    const r = (trees[t + 2] === Tree.Conifer ? 0.8 : 1.1) * scale;
    ctx.beginPath();
    // El sol viene del noroeste: la sombra cae hacia el sureste.
    ctx.ellipse(trees[t] + 0.7 * scale, trees[t + 1] + 0.6 * scale, r * 1.25, r * 0.8, 0.73, 0, 7);
    ctx.fill();
  }
  texture.update();
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}
