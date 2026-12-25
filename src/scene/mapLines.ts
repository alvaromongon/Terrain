import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Island } from '../gen/island';
import { FLOOD_YEARLY } from '../gen/seasons';
import type { Levels } from './levels';
import { broadParts, traceOutlines } from './outlines';
import { surfaceAt, toWorldX, toWorldZ } from './space';

/** Por encima de casi todas las copas: a ras de suelo, la selva las taparía. */
const LIFT = 1;

const enum Line {
  Region,
  Basin,
  Flood,
}

Effect.ShadersStore.mapLinesVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 ahead;
attribute vec3 trait;
uniform mat4 viewProjection;
uniform vec3 screen;
uniform vec3 strength;
varying float vSide;
varying float vAlong;
varying float vKind;
varying float vStrength;
void main(void) {
  vec4 p = viewProjection * vec4(position, 1.0);
  vec4 q = viewProjection * vec4(position + ahead * 0.05, 1.0);
  vec2 run = (q.xy / q.w - p.xy / p.w) * screen.xy;
  run /= max(length(run), 1e-6);
  vSide = trait.x;
  vAlong = trait.y;
  vKind = trait.z;
  vStrength = vKind < 0.5 ? strength.x : vKind < 1.5 ? strength.y : strength.z;
  // Ancho fijo en pantalla; lo apagado se recoge en un punto y no se pinta.
  float width = vStrength > 0.004 ? (vKind < 0.5 ? 2.4 : 1.9) * screen.z : 0.0;
  p.xy += vec2(-run.y, run.x) * trait.x * width * 2.0 / screen.xy * p.w;
  gl_Position = p;
}`;

Effect.ShadersStore.mapLinesFragmentShader = `
precision highp float;
varying float vSide;
varying float vAlong;
varying float vKind;
varying float vStrength;
void main(void) {
  float across = abs(vSide);
  // Trazo claro con un borde oscuro: se lee igual sobre la nieve y sobre la selva.
  float core = 1.0 - smoothstep(0.35, 0.6, across);
  float halo = 1.0 - smoothstep(0.5, 1.0, across);
  vec3 ink = vKind < 1.5 ? vec3(1.0, 0.97, 0.86) : vec3(1.0, 0.62, 0.36);
  float dash = 1.0;
  if (vKind > 0.5) {
    float period = vKind < 1.5 ? 1.8 : 0.9;
    float t = abs(fract(vAlong / period) - 0.5) * 2.0;
    dash = 1.0 - smoothstep(0.55, 0.7, t);
  }
  gl_FragColor = vec4(mix(vec3(0.05, 0.12, 0.13), ink, core), max(core * 0.85, halo * 0.35) * dash * vStrength);
}`;

/** Lindes de comarcas y cuencas, y borde de las vegas que se inundan cada año. */
export function createMapLines(island: Island, levels: () => Levels, scene: Scene): Mesh {
  const n = island.size;
  const positions: number[] = [];
  const ahead: number[] = [];
  const traits: number[] = [];
  const indices: number[] = [];

  const draw = (points: Float32Array, kind: Line) => {
    const count = points.length / 2;
    if (count < 2) return;
    const spots = Array.from({ length: count }, (_, k) => {
      const [x, z] = [toWorldX(points[k * 2], n), toWorldZ(points[k * 2 + 1], n)];
      return [x, surfaceAt(island, x, z) + LIFT, z];
    });
    let along = 0;
    spots.forEach((p, k) => {
      const [before, after] = [spots[Math.max(0, k - 1)], spots[Math.min(count - 1, k + 1)]];
      if (k > 0) along += Math.hypot(p[0] - before[0], p[2] - before[2]);
      const run = [after[0] - before[0], after[1] - before[1], after[2] - before[2]];
      const base = positions.length / 3;
      for (const side of [-1, 1]) {
        positions.push(...p);
        ahead.push(...run);
        traits.push(side, along, kind);
      }
      if (k > 0) indices.push(base - 2, base - 1, base, base, base - 1, base + 1);
    });
  };

  for (const { points } of traceOutlines(island.region, n)) draw(points, Line.Region);
  for (const { points, a, b } of traceOutlines(island.basin, n)) {
    // Dos cuencas de la misma comarca; si no, ya la separa la línea anterior.
    if (island.basinRegion[a] === island.basinRegion[b]) draw(points, Line.Basin);
  }
  const plains = broadParts(Uint8Array.from(island.flood, (f, i) => (island.height[i] > 0 && f < FLOOD_YEARLY ? 1 : 0)), n, 2);
  for (const { points } of traceOutlines(plains, n, true)) if (points.length > 40) draw(points, Line.Flood);

  const mesh = new Mesh('map-lines', scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData('ahead', ahead, false, 3);
  mesh.setVerticesData('trait', traits, false, 3);

  const material = new ShaderMaterial('map-lines', scene, 'mapLines', {
    attributes: ['position', 'ahead', 'trait'],
    uniforms: ['viewProjection', 'screen', 'strength'],
    needAlphaBlending: true,
  });
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  const engine = scene.getEngine();
  material.onBindObservable.add(() => {
    const { island: far, district } = levels();
    material.getEffect()
      .setFloat3('screen', engine.getRenderWidth(), engine.getRenderHeight(), 1 / engine.getHardwareScalingLevel())
      .setFloat3('strength', Math.max(far, district), district * 0.75, district * 0.9);
  });
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  // Sobre el agua y bajo las nubes.
  mesh.alphaIndex = 2;
  return mesh;
}
