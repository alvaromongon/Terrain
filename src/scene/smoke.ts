import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Island } from '../gen/island';
import { surfaceAt, toWorldX, toWorldZ } from './space';

const PUFFS = 36;

Effect.ShadersStore.smokeVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec3 crater;
uniform vec3 right;
uniform vec3 up;
uniform float time;
varying vec2 corner;
varying vec2 puff;
void main() {
  // Cada bocanada nace en el cráter, sube, crece y la arrastra el alisio hacia el este.
  float seed = fract(position.z * 0.618);
  float life = fract(time * 0.035 + position.z / ${PUFFS.toFixed(1)});
  vec3 at = crater + vec3(
    life * life * 17.0 + (seed - 0.5) * (0.5 + 2.0 * life),
    17.0 * life * (1.0 - 0.4 * life),
    (fract(seed * 7.3) - 0.5) * (0.5 + 2.6 * life));
  float size = 0.8 + 4.6 * life;
  corner = position.xy;
  puff = vec2(life, seed);
  gl_Position = viewProjection * vec4(at + (right * position.x + up * position.y) * size, 1.0);
}`;

Effect.ShadersStore.smokeFragmentShader = `
precision highp float;
varying vec2 corner;
varying vec2 puff;
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1130));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = corner * 2.2 + puff.y * 60.0;
  float billow = 0.65 * noise(p) + 0.35 * noise(p * 2.3);
  float body = smoothstep(1.0, 0.25, length(corner) + (billow - 0.5) * 0.9);
  float fade = smoothstep(0.0, 0.06, puff.x) * (1.0 - puff.x);
  // Iluminado desde arriba; recién salido lleva algo del resplandor de la lava.
  vec3 color = mix(vec3(0.42, 0.40, 0.40), vec3(0.93, 0.93, 0.92), clamp(0.35 + 0.35 * corner.y + 0.5 * puff.x + (billow - 0.5) * 0.5, 0.0, 1.0));
  color = mix(color, vec3(1.0, 0.45, 0.15), 0.6 * smoothstep(0.12, 0.0, puff.x));
  gl_FragColor = vec4(color, body * fade * 0.8);
}`;

/** Penacho del volcán activo: la señal de que sigue vivo. Sin él, no hay humo. */
export function createSmoke(island: Island, scene: Scene): Mesh | null {
  const [volcano] = island.volcanoes;
  if (!volcano?.active) return null;
  const n = island.size;
  const [x, z] = [toWorldX(volcano.x * n, n), toWorldZ(volcano.y * n, n)];
  const crater = new Vector3(x, surfaceAt(island, x, z) + 0.3, z);

  const data = new VertexData();
  data.positions = [];
  data.indices = [];
  for (let k = 0; k < PUFFS; k++) {
    data.positions.push(-1, -1, k, 1, -1, k, 1, 1, k, -1, 1, k);
    data.indices.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  }
  const mesh = new Mesh('smoke', scene);
  data.applyToMesh(mesh);

  const material = new ShaderMaterial('smoke', scene, 'smoke', {
    attributes: ['position'],
    uniforms: ['viewProjection', 'crater', 'right', 'up', 'time'],
    needAlphaBlending: true,
  });
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.setVector3('crater', crater);
  material.onBindObservable.add(() => {
    const m = scene.getViewMatrix().m;
    material.getEffect()
      .setFloat3('right', m[0], m[4], m[8])
      .setFloat3('up', m[1], m[5], m[9])
      .setFloat('time', (performance.now() / 1000) % 3600);
  });
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  // Después del agua, que también es transparente.
  mesh.alphaIndex = 2;
  return mesh;
}
