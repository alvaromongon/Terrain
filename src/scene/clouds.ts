import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Island } from '../gen/island';
import { createRng } from '../gen/random';
import type { SeasonState } from './groundMaterial';
import { elevation, toWorldX, toWorldZ, WORLD } from './space';

const COUNT = 14;
const PUFFS = 16;
/** Separación mínima entre nubes y recorrido de cada una, en unidades de escena. */
const SPACING = 20;
const DRIFT = 13;

export interface Cloud {
  x: number;
  y: number;
  z: number;
  /** 0 en el sitio más lluvioso, 1 en el último: las primeras están incluso en la seca. */
  rank: number;
}

/** Nubes sobre los sitios donde más llueve, de más a menos. */
export function placeClouds({ rain, height, size: n }: Pick<Island, 'rain' | 'height' | 'size'>): Cloud[] {
  const step = 8;
  const spots: { x: number; y: number; wet: number }[] = [];
  for (let y = step; y < n - step; y += step) {
    for (let x = step; x < n - step; x += step) {
      const i = y * n + x;
      if (height[i] > 0) spots.push({ x, y, wet: rain[i] });
    }
  }
  spots.sort((a, b) => b.wet - a.wet);
  const clouds: Cloud[] = [];
  const cell = WORLD / n;
  for (const spot of spots) {
    if (clouds.length === COUNT) break;
    const [x, z] = [toWorldX(spot.x, n), toWorldZ(spot.y, n)];
    if (clouds.some((c) => Math.hypot(c.x - x, c.z - z) < SPACING)) continue;
    // Por encima de todo lo que va a cruzar: si no, las laderas la cortarían.
    let top = 0;
    const [rx, ry] = [Math.ceil((DRIFT + 5) / cell), Math.ceil(5 / cell)];
    for (let v = -ry; v <= ry; v += 3) {
      for (let u = -rx; u <= rx; u += 3) {
        const [px, py] = [spot.x + u, spot.y + v];
        if (px >= 0 && py >= 0 && px < n && py < n) top = Math.max(top, height[py * n + px]);
      }
    }
    clouds.push({ x, y: Math.max(9, elevation(top) + 3.5), z, rank: clouds.length / (COUNT - 1) });
  }
  return clouds;
}

Effect.ShadersStore.cloudsVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec4 anchor;
attribute vec4 puff;
uniform mat4 viewProjection;
uniform vec3 eye;
uniform vec3 right;
uniform vec3 up;
uniform float time;
// x: cuántas hay, de 0 a 1; y: temporal; z: visibilidad general.
uniform vec3 weather;
varying vec2 corner;
varying vec3 look;
varying float body;
void main() {
  // Se forma a barlovento, cruza con el alisio hacia el este y se deshace.
  float life = fract(time / 150.0 + anchor.w * 7.37);
  float grown = smoothstep(0.0, 0.3, life) * (1.0 - smoothstep(0.65, 1.0, life));
  float present = smoothstep(-0.12, 0.12, weather.x - anchor.w);
  float size = puff.w * (0.55 + 0.45 * grown) * (1.0 + 0.25 * weather.y);
  vec3 center = anchor.xyz + vec3((life - 0.5) * ${(2 * DRIFT).toFixed(1)}, 0.0, 0.0) + puff.xyz * (0.7 + 0.3 * grown);
  vec3 at = center + (right * position.x + up * position.y) * size;
  corner = position.xy;
  // Desplaza el ruido de cada bocanada, la altura dentro de la nube y el temporal.
  look = vec3(position.z * 3.7 + time * 0.02, puff.y, weather.y);
  // Al acercarse se abren, para no tapar lo que se mira.
  body = grown * present * weather.z * smoothstep(16.0, 46.0, distance(eye, center));
  gl_Position = body < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : viewProjection * vec4(at, 1.0);
}`;

Effect.ShadersStore.cloudsFragmentShader = `
precision highp float;
varying vec2 corner;
varying vec3 look;
varying float body;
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
  float r = length(corner);
  if (r > 1.0) discard;
  vec2 p = corner * 1.9 + look.x;
  float billow = 0.6 * noise(p) + 0.4 * noise(p * 2.6 + 5.0);
  float shape = smoothstep(0.95, 0.35, r + (billow - 0.5) * 0.9);
  // Blanca donde le da el sol, azulada por debajo; con temporal, plomiza.
  float lit = clamp(0.62 + 0.34 * corner.y + 0.2 * look.y + (billow - 0.5) * 0.5, 0.0, 1.0);
  vec3 color = mix(mix(vec3(0.74, 0.81, 0.88), vec3(1.0, 1.0, 0.99), lit), mix(vec3(0.36, 0.40, 0.45), vec3(0.72, 0.75, 0.78), lit), look.z * 0.85);
  gl_FragColor = vec4(color, shape * body * 0.72 * smoothstep(1.0, 0.8, r));
}`;

export function createClouds(island: Island, season: SeasonState, scene: Scene): Mesh {
  const rng = createRng(island.seed ^ 0x5bd1e995);
  const data = new VertexData();
  data.positions = [];
  data.indices = [];
  const anchors: number[] = [];
  const puffs: number[] = [];
  let k = 0;
  for (const cloud of placeClouds(island)) {
    const width = 3.4 + 2.4 * rng();
    for (let p = 0; p < PUFFS; p++, k++) {
      // Alargadas con el viento, planas por debajo y más altas en el centro.
      const along = (p / (PUFFS - 1)) * 2 - 1;
      const bulge = 1 - along * along;
      const offset = [along * width * 1.5 + (rng() - 0.5), bulge * rng() * 2.8, (rng() - 0.5) * width * 1.1];
      const size = 1.7 + 1.9 * bulge * (0.6 + 0.6 * rng());
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        data.positions.push(x, y, k);
        anchors.push(cloud.x, cloud.y, cloud.z, cloud.rank);
        puffs.push(...offset, size);
      }
      data.indices.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
    }
  }
  const mesh = new Mesh('clouds', scene);
  data.applyToMesh(mesh);
  mesh.setVerticesData('anchor', anchors, false, 4);
  mesh.setVerticesData('puff', puffs, false, 4);

  const material = new ShaderMaterial('clouds', scene, 'clouds', {
    attributes: ['position', 'anchor', 'puff'],
    uniforms: ['viewProjection', 'eye', 'right', 'up', 'time', 'weather'],
    needAlphaBlending: true,
  });
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.onBindObservable.add(() => {
    const m = scene.getViewMatrix().m;
    const { dry, flood, risk, landing, soil, slope } = season;
    material.getEffect()
      .setVector3('eye', scene.activeCamera!.globalPosition)
      .setFloat3('right', m[0], m[4], m[8])
      .setFloat3('up', m[1], m[5], m[9])
      .setFloat('time', (performance.now() / 1000) % 3600)
      // Con una capa de datos encendida, el cielo se despeja.
      .setFloat3('weather', 0.6 - 0.35 * dry + 0.6 * Math.min(1, flood), Math.min(1, flood), 1 - 0.9 * Math.max(risk, landing, soil, slope));
  });
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  // Después del agua y del humo.
  mesh.alphaIndex = 3;
  return mesh;
}
