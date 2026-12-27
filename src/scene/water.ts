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
import { shoreGlsl, surfTime, type ShoreMaps } from './shore';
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
uniform vec3 sea;
varying vec3 vPos;
void main() {
  vPos = position + vec3(0.0, sea.x, 0.0);
  gl_Position = viewProjection * vec4(vPos, 1.0);
}`;

const waterFragment = (n: number) => `
precision highp float;
varying vec3 vPos;
uniform vec3 eye;
uniform vec3 sun;
uniform float time;
uniform sampler2D depthMap;
uniform sampler2D shoreMap;
uniform sampler2D foamMap;
uniform sampler2D riverField;
uniform sampler2D waterLife;
// x: altura del mar en la escena; y: lo que ha bajado, en la escala de depthMap; z: lo mismo, de 0 a 1.
uniform vec3 sea;
${SKY}
${shoreGlsl(n)}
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

  // Barro de los ríos: penachos irregulares que tapan el fondo.
  float murk = texture2D(waterLife, vec2(uv.x, 1.0 - uv.y)).g * inside;
  murk = smoothstep(0.02, 0.75, murk * (0.75 + 0.5 * noise(vPos.xz * 0.35 + time * 0.04)));
  water = mix(water, mix(vec3(0.62, 0.47, 0.29), vec3(0.36, 0.42, 0.34), smoothstep(0.1, 0.7, depth)), murk * 0.85);

  float fresnel = 0.03 + 0.75 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
  vec3 r = reflect(-view, n);
  r.y = abs(r.y);
  vec3 color = mix(water, skyColor(r), fresnel);

  vec3 shore = shoreAt(texture2D(shoreMap, shoreUv(vPos.xz)), sea.z);
  float reefward = mix(9.0, shore.y, inside);
  float coast = mix(9.0, max(shore.x, 0.0), inside);
  float foam = 0.0;
  // En mar abierto no hay nada que calcular.
  if (min(coast, reefward) < 3.6) {
  // La corriente de los ríos deshace las olas en la desembocadura.
  float outflow = (1.0 - smoothstep(-0.2, 1.8, riverBank(texture2D(riverField, riverUv((vec2(uv.x, 1.0 - uv.y)) * ${(n - 1).toFixed(1)})).r))) * inside;
  // Encaje de espuma; de lejos, su media.
  vec2 drift = vec2(noise(vPos.xz * 0.9 + time * 0.1), noise(vPos.xz * 0.9 + 7.0 - time * 0.1)) * 0.12;
  float lace = texture2D(foamMap, vPos.xz * 0.42 + drift).r * 0.6 + texture2D(foamMap, vPos.zx * 0.19 - drift).r * 0.4;

  // Olas que avanzan hacia la orilla: frente nítido y, detrás, espuma que se deshace.
  float reach = mix(0.8, 3.4, swell);
  float phase = surfPhase(vPos.xz, time) + coast / mix(0.9, 1.7, swell) + (drift.x + drift.y) * 3.0;
  float behind = fract(phase);
  // Cada ola rompe por tramos distintos.
  float set = smoothstep(0.3, 0.6, noise(vPos.xz * 0.22 + floor(phase) * 17.0));
  float zone = (1.0 - smoothstep(reach * 0.25, reach, coast)) * mix(0.55, 1.0, swell);
  float front = smoothstep(0.0, 0.05, behind) * exp(-behind * 14.0);
  float trail = exp(-behind * 3.2) * smoothstep(0.0, 0.12, behind) * smoothstep(0.45, 0.75, lace + 0.25 * exp(-behind * 5.0));
  float surf = zone * set * max(front * smoothstep(0.15, 0.5, lace + 0.2), trail * 0.75) * (1.0 - outflow);

  // En el borde del arrecife el mar rompe siempre: de lejos es la línea blanca que marca los pasos.
  float pulse = 0.86 + 0.14 * sin(6.2832 * (surfPhase(vPos.xz, time) + reefward * 0.5));
  float breaking = smoothstep(0.25, 0.75, swell) * (1.0 - smoothstep(0.0, 1.05, reefward)) * 0.95;
  float spill = (1.0 - smoothstep(0.0, 2.2, reefward)) * (1.0 - smoothstep(0.1, 0.7, swell)) * 0.35;
  float reefFoam = smoothstep(1.0 - (breaking * pulse + spill), 1.5 - (breaking * pulse + spill), lace + 0.2 + 0.25 * noise(vPos.xz * 2.3 - time * 0.3)) * smoothstep(0.0, 0.2, breaking + spill);

  // Labio de la orilla: una línea fina, no una mancha.
  float lip = (1.0 - smoothstep(0.02, 0.16, coast + 0.12 * lace)) * mix(0.3, 0.7, swell) * (1.0 - outflow);
  foam = clamp(max(max(surf, reefFoam), lip), 0.0, 1.0);
  }
  // Con el terreno a medio detalle el agua puede cubrir algo de playa: ahí apenas se nota.
  float afloat = mix(1.0, smoothstep(-0.35, -0.05, shore.x), inside);
  foam *= afloat;
  color = mix(color, vec3(0.96, 0.98, 0.97), foam * 0.94);

  // En el borde el agua es una película transparente sobre la arena.
  float alpha = max(mix(0.08, 0.42, smoothstep(0.0, 0.03, depth)), smoothstep(0.0, 0.24, depth));
  alpha = max(alpha, murk * 0.85 * smoothstep(0.0, 0.03, depth));
  alpha = max(max(alpha, foam), fresnel * smoothstep(0.0, 0.02, depth)) * mix(0.3, 1.0, afloat);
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

export function createWater(island: Island, state: Tide, shore: ShoreMaps, life: RawTexture, scene: Scene, sun: Vector3): Mesh {
  const water = CreateGround('water', { width: 4000, height: 4000 }, scene);
  const material = new ShaderMaterial('water', scene, { vertex: 'water', fragmentSource: waterFragment(island.size) }, {
    attributes: ['position'],
    uniforms: ['viewProjection', 'eye', 'sun', 'time', 'sea'],
    samplers: ['depthMap', 'shoreMap', 'foamMap', 'riverField', 'waterLife'],
    needAlphaBlending: true,
  });
  material.setVector3('sun', sun);
  const depth = depthTexture(island, scene);
  material.setTexture('depthMap', depth);
  material.setTexture('shoreMap', shore.shoreMap);
  material.setTexture('foamMap', shore.foamMap);
  material.setTexture('riverField', shore.riverField);
  material.setTexture('waterLife', life);
  material.onBindObservable.add(() => {
    material.getEffect().setVector3('eye', scene.activeCamera!.globalPosition).setFloat('time', surfTime())
      .setFloat3('sea', seaLevel(state.tide), ((1 - state.tide) * TIDE_RANGE) / DEPTH_SCALE, 1 - state.tide);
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
