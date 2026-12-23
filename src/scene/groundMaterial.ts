import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { RIVER_FIELD_REACH, RIVER_FIELD_SCALE } from '../gen/hydrology';
import type { Island } from '../gen/island';
import { hash2 } from '../gen/random';
import { WORLD } from './space';

/** Añade al suelo grano cercano y ríos con corriente, nítidos a cualquier zoom. */
class GroundPlugin extends MaterialPluginBase {
  constructor(
    material: Material,
    private readonly size: number,
    private readonly rivers: RawTexture,
    private readonly detail: RawTexture,
  ) {
    super(material, 'Ground', 200, { GROUND: true }, false);
    // Registrar desde super() pediría el shader antes de tener asignados estos campos.
    this._pluginManager._addPlugin(this);
    this._enable(true);
  }

  override getClassName(): string {
    return 'GroundPlugin';
  }
  override isReadyForSubMesh(): boolean {
    return this.rivers.isReady() && this.detail.isReady();
  }
  override getSamplers(samplers: string[]): void {
    samplers.push('riverField', 'detailNoise');
  }
  override getUniforms() {
    return { ubo: [{ name: 'groundTime', size: 1, type: 'float' }], fragment: 'uniform float groundTime;' };
  }
  override bindForSubMesh(uniforms: UniformBuffer): void {
    uniforms.updateFloat('groundTime', (performance.now() / 1000) % 3600);
    uniforms.setTexture('riverField', this.rivers);
    uniforms.setTexture('detailNoise', this.detail);
  }

  override getCustomCode(shader: string): Record<string, string> | null {
    if (shader !== 'fragment') return null;
    const n = this.size.toFixed(1);
    const world = WORLD.toFixed(1);
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        uniform sampler2D riverField;
        uniform sampler2D detailNoise;
        float riverShine = 0.0;`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        vec2 gp = vPositionW.xz;
        float gd = length(vEyePosition.xyz - vPositionW);
        float close = 1.0 / (1.0 + gd * gd * 0.0012);
        vec4 fine = texture2D(detailNoise, gp * 0.55);
        vec4 broad = texture2D(detailNoise, gp * 0.13 + 0.37);
        vec3 slopeNormal = normalW;
        float rocky = smoothstep(0.86, 0.68, slopeNormal.y);
        // En las paredes la proyección desde arriba se estira: se usan las dos laterales.
        vec2 facing = abs(slopeNormal.xz) + 0.001;
        vec4 wall = mix(texture2D(detailNoise, vec2(gp.x, vPositionW.y) * 0.5),
                        texture2D(detailNoise, vec2(gp.y, vPositionW.y) * 0.5), facing.x / (facing.x + facing.y));
        float grain = mix(fine.b, wall.b, rocky) - 0.5;
        baseColor.rgb *= 1.0 + grain * (0.7 + 0.25 * rocky) * close + (broad.b - 0.5) * 0.35;
        normalW = normalize(normalW + vec3(fine.r - 0.5, 0.0, fine.g - 0.5) * 0.7 * (1.0 - rocky * 0.7) * close);

        vec2 cell = vec2(gp.x / ${world} + 0.5, 0.5 - gp.y / ${world}) * (${n} - 1.0);
        vec2 fieldUv = (cell * ${RIVER_FIELD_SCALE.toFixed(1)} + 0.5) / (${n} * ${RIVER_FIELD_SCALE.toFixed(1)});
        float bank = (texture2D(riverField, fieldUv).r * 255.0 - 128.0) / 127.0 * ${RIVER_FIELD_REACH.toFixed(1)};
        bank += (fine.b - 0.5) * 0.25 * close;
        // El borde ocupa siempre un píxel, y de lejos el cauce se ensancha para no perderse.
        float px = length(fwidth(cell)) * 0.7;
        float river = (1.0 - smoothstep(-px, px, bank - px * 0.4)) * smoothstep(0.0, 0.05, vPositionW.y);
        baseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.7, bank));

        // Corriente: dos fases desfasadas del mismo ruido, arrastrado ladera abajo.
        vec2 down = slopeNormal.xz * 1.6;
        float p0 = fract(groundTime * 0.5), p1 = fract(groundTime * 0.5 + 0.5);
        float flow = mix(texture2D(detailNoise, gp * 1.1 - down * p0).b,
                         texture2D(detailNoise, gp * 1.1 - down * p1 + 0.5).b, abs(p0 * 2.0 - 1.0));
        float rapids = smoothstep(0.93, 0.7, slopeNormal.y) * smoothstep(0.42, 0.7, flow) * close;
        vec3 stream = mix(vec3(0.10, 0.33, 0.40), vec3(0.20, 0.50, 0.56), flow);
        stream = mix(stream, vec3(0.9, 0.96, 0.97), rapids);
        baseColor.rgb = mix(baseColor.rgb, stream, river * 0.94);
        normalW = normalize(mix(normalW, vec3((flow - 0.5) * 0.5, 1.0, (flow - 0.5) * 0.3), river * 0.6));
        riverShine = river * smoothstep(0.55, 0.75, flow) * close;`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `color.rgb += riverShine * 0.18;`,
    };
  }

  override dispose(): void {
    this.rivers.dispose();
    this.detail.dispose();
  }
}

export function createGroundMaterial(island: Island, scene: Scene): StandardMaterial {
  const material = new StandardMaterial('ground', scene);
  material.specularColor = Color3.Black();
  const side = island.size * RIVER_FIELD_SCALE;
  const rivers = new RawTexture(
    island.riverField, side, side, Constants.TEXTUREFORMAT_R, scene, false, false,
    Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  rivers.wrapU = rivers.wrapV = Texture.CLAMP_ADDRESSMODE;
  new GroundPlugin(material, island.size, rivers, detailTexture(scene));
  return material;
}

/** Ruido que se repite sin costuras: RG relieve, B grano. */
function detailTexture(scene: Scene): RawTexture {
  const n = 256;
  const h = new Float32Array(n * n);
  let weight = 0;
  for (const [period, amp] of [[8, 1], [16, 0.8], [32, 0.7], [64, 0.6], [128, 0.45]]) {
    weight += amp;
    const at = (x: number, y: number) => hash2((y % period) * period + (x % period), period);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const [fx, fy] = [(x * period) / n, (y * period) / n];
        const [i, j] = [fx | 0, fy | 0];
        const u = (fx - i) ** 2 * (3 - 2 * (fx - i));
        const v = (fy - j) ** 2 * (3 - 2 * (fy - j));
        h[y * n + x] +=
          amp * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v);
      }
    }
  }
  const data = new Uint8Array(n * n * 4);
  const get = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)] / weight;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const o = (y * n + x) * 4;
      const clamp = (v: number) => Math.min(255, Math.max(0, v));
      data[o] = clamp(128 + (get(x - 1, y) - get(x + 1, y)) * 900);
      data[o + 1] = clamp(128 + (get(x, y - 1) - get(x, y + 1)) * 900);
      data[o + 2] = clamp(128 + (get(x, y) - 0.5) * 2.2 * 255);
      data[o + 3] = 255;
    }
  }
  const texture = RawTexture.CreateRGBATexture(data, n, n, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}
