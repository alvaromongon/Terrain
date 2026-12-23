import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Island } from '../gen/island';
import { TIDE_RANGE } from '../gen/sea';
import { seaLevel, WORLD } from './space';

/** La marea actual, de 0 a 1. */
export interface Tide {
  tide: number;
}

const SKY = `
vec3 skyColor(vec3 d) {
  float up = max(d.y, 0.0);
  vec3 c = mix(vec3(0.80, 0.89, 0.91), vec3(0.24, 0.52, 0.74), pow(up, 0.55));
  float s = max(dot(d, sun), 0.0);
  return c + vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) + 0.18 * pow(s, 12.0));
}`;

Effect.ShadersStore.waterVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec2 sea;
varying vec3 vPos;
void main() {
  vPos = position + vec3(0.0, sea.x, 0.0);
  gl_Position = viewProjection * vec4(vPos, 1.0);
}`;

Effect.ShadersStore.waterFragmentShader = `
precision highp float;
varying vec3 vPos;
uniform vec3 eye;
uniform vec3 sun;
uniform float time;
uniform sampler2D depthMap;
// x: altura del mar en la escena; y: lo que ha bajado, en la escala de depthMap.
uniform vec2 sea;
${SKY}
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
float waves(vec2 p) {
  return noise(p * 0.55 + time * vec2(0.35, 0.12)) + 0.6 * noise(p * 1.3 - time * vec2(0.2, 0.42))
       + 0.3 * noise(p * 3.1 + time * vec2(0.5, -0.4));
}
void main() {
  vec2 uv = vPos.xz / ${WORLD.toFixed(1)} + 0.5;
  // Profundidad 0 en la costa, 1 en mar abierto. Fuera del mapa todo es mar abierto.
  float inside = 1.0 - smoothstep(0.44, 0.5, length(uv - 0.5));
  vec2 bottom = texture2D(depthMap, uv).rg;
  float depth = mix(1.0, max(0.0, bottom.r - sea.y), inside);
  // Oleaje: 0 en la laguna, 1 en mar abierto.
  float swell = mix(1.0, bottom.g, inside);

  vec3 view = eye - vPos;
  float dist = length(view);
  view /= dist;
  // De lejos el oleaje sería puro parpadeo: se atenúa con la distancia.
  float calm = 1.0 / (1.0 + dist * dist * 0.00004);
  float e = 0.25;
  float w = waves(vPos.xz);
  vec3 n = normalize(vec3(w - waves(vPos.xz + vec2(e, 0.0)), e / (0.16 * calm * (0.3 + 0.7 * swell)), w - waves(vPos.xz + vec2(0.0, e))));

  vec3 shallow = vec3(0.24, 0.74, 0.72), mid = vec3(0.06, 0.47, 0.58), deep = vec3(0.03, 0.21, 0.38);
  vec3 water = mix(shallow, mid, smoothstep(0.0, 0.28, depth));
  water = mix(water, deep, smoothstep(0.2, 1.0, depth));

  float fresnel = 0.03 + 0.75 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
  vec3 r = reflect(-view, n);
  r.y = abs(r.y);
  vec3 color = mix(water, skyColor(r), fresnel);

  // Rompiente: espuma pegada a la orilla más una ola que avanza hacia ella.
  float ragged = noise(vPos.xz * 1.6 + time * 0.15);
  float swash = smoothstep(0.035, 0.0, depth - 0.02 * ragged) * mix(0.25, 1.0, swell);
  float line = depth * 22.0 + time * 0.35 + ragged * 1.2;
  float breaker = smoothstep(0.86, 1.0, sin(line * 3.1416)) * smoothstep(0.2, 0.03, depth) * ragged * swell;
  float foam = clamp(swash * 0.75 + breaker * 0.8, 0.0, 1.0);
  color = mix(color, vec3(0.96, 0.98, 0.97), foam);

  float alpha = max(mix(0.3, 1.0, smoothstep(0.0, 0.22, depth)), foam);
  alpha = max(alpha, fresnel);
  color = mix(color, skyColor(vec3(0.0)), smoothstep(400.0, 1500.0, dist));
  gl_FragColor = vec4(color, alpha);
}`;

Effect.ShadersStore.skyVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec3 eye;
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = viewProjection * vec4(position + eye, 1.0);
}`;

Effect.ShadersStore.skyFragmentShader = `
precision highp float;
varying vec3 vDir;
uniform vec3 sun;
${SKY}
void main() { gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0); }`;

export function createSky(scene: Scene, sun: Vector3): Mesh {
  const sky = CreateSphere('sky', { diameter: 3600, segments: 12, sideOrientation: 1 }, scene);
  const material = new ShaderMaterial('sky', scene, 'sky', {
    attributes: ['position'],
    uniforms: ['viewProjection', 'eye', 'sun'],
  });
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.setVector3('sun', sun);
  material.onBindObservable.add(() => material.getEffect().setVector3('eye', scene.activeCamera!.globalPosition));
  sky.material = material;
  sky.isPickable = false;
  sky.alwaysSelectAsActiveMesh = true;
  return sky;
}

export function createWater(island: Island, state: Tide, scene: Scene, sun: Vector3): Mesh {
  const water = CreateGround('water', { width: 4000, height: 4000 }, scene);
  const material = new ShaderMaterial('water', scene, 'water', {
    attributes: ['position'],
    uniforms: ['viewProjection', 'eye', 'sun', 'time', 'sea'],
    samplers: ['depthMap'],
    needAlphaBlending: true,
  });
  material.setVector3('sun', sun);
  const depth = depthTexture(island, scene);
  material.setTexture('depthMap', depth);
  let time = 0;
  material.onBindObservable.add(() => {
    time = (time + scene.getEngine().getDeltaTime() / 1000) % 3600;
    material.getEffect().setVector3('eye', scene.activeCamera!.globalPosition).setFloat('time', time)
      .setFloat2('sea', seaLevel(state.tide), ((1 - state.tide) * TIDE_RANGE) / DEPTH_SCALE);
  });
  water.material = material;
  water.alphaIndex = 1;
  water.isPickable = false;
  water.onDisposeObservable.add(() => depth.dispose());
  return water;
}

/** Profundidad de la malla que en la textura vale 1. */
const DEPTH_SCALE = 0.16;

/** Profundidad en pleamar (R) y oleaje (G). */
function depthTexture({ height, swell, size: n }: Island, scene: Scene): RawTexture {
  // En coma flotante de 16 bits: con 8 bits la espuma mostraría escalones.
  const data = new Uint16Array(n * n * 2);
  const float = new Float32Array(1);
  const bits = new Uint32Array(float.buffer);
  const half = (v: number) => {
    float[0] = Math.min(1, Math.max(0, v));
    const exponent = ((bits[0] >>> 23) & 255) - 112;
    return exponent <= 0 ? 0 : (exponent << 10) | ((bits[0] >>> 13) & 1023);
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // v crece hacia el norte y las filas van de norte a sur.
      const o = ((n - 1 - y) * n + x) * 2;
      data[o] = half(-height[y * n + x] / DEPTH_SCALE);
      data[o + 1] = half(swell[y * n + x]);
    }
  }
  const texture = new RawTexture(
    data, n, n, Constants.TEXTUREFORMAT_RG, scene, false, false,
    Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_HALF_FLOAT,
  );
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}
