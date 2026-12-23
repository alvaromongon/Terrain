import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { detailTexture } from './groundMaterial';

/**
 * Qué es cada parte del modelo. Viaja en el alfa del color de vértice: Babylon lo ignora
 * si la malla no es transparente.
 */
export const enum Part {
  Solid = 1,
  /** Se mece con el viento: hierba y palmas. */
  Blade = 0.7,
  /** Además es una copa: borde recortado y manchas de hojas. */
  Leaves = 0.5,
}

class FoliagePlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly noise: RawTexture) {
    super(material, 'Foliage', 200, { FOLIAGE: true }, false);
    this._pluginManager._addPlugin(this);
    this._enable(true);
  }

  override getClassName(): string {
    return 'FoliagePlugin';
  }
  override isReadyForSubMesh(): boolean {
    return this.noise.isReady();
  }
  override getSamplers(samplers: string[]): void {
    samplers.push('leafNoise');
  }
  override getUniforms() {
    return { ubo: [{ name: 'windTime', size: 1, type: 'float' }], vertex: 'uniform float windTime;' };
  }
  override bindForSubMesh(uniforms: UniformBuffer): void {
    uniforms.updateFloat('windTime', (performance.now() / 1000) % 3600);
    uniforms.setTexture('leafNoise', this.noise);
  }
  override dispose(): void {
    this.noise.dispose();
  }

  override getCustomCode(shader: string): Record<string, string> {
    if (shader === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying float vPart;',
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        vPart = color.a;
        if (color.a < 0.75) {
          // Rachas que cruzan la isla con el alisio, más un temblor propio de cada planta.
          float gust = sin(windTime * 0.9 - worldPos.x * 0.35 + worldPos.z * 0.12);
          float shiver = sin(windTime * 2.7 + worldPos.x * 3.1 + worldPos.z * 2.3);
          float reach = max(positionUpdated.y - 0.2, 0.0) * length(finalWorld[0].xyz);
          worldPos.x += (0.05 * gust + 0.025 * shiver + 0.03) * reach;
          worldPos.z += 0.03 * shiver * reach;
        }`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform sampler2D leafNoise; varying float vPart;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        if (vPart < 0.6) {
          float leafDistance = length(vEyePosition.xyz - vPositionW);
          float close = 1.0 / (1.0 + leafDistance * leafDistance * 0.0025);
          // Por los tres ejes, para que las hojas no se estiren en ningún lado de la copa.
          vec3 facing = normalW * normalW;
          vec3 spot = vPositionW * 1.15;
          vec4 leaves = texture2D(leafNoise, spot.xz) * facing.y + texture2D(leafNoise, spot.xy) * facing.z
                      + texture2D(leafNoise, spot.zy) * facing.x;
          // La copa se deshilacha donde se ve de canto: rompe el contorno de polígono.
          if (abs(dot(normalize(normalW), viewDirectionW)) < leaves.b * 0.75 * close) discard;
          baseColor.rgb *= 1.0 + (leaves.b - 0.5) * 1.3 * close;
          normalW = normalize(normalW + (leaves.rbg - 0.5) * 1.1 * close);
        }`,
    };
  }
}

export function createFoliageMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial('trees', scene);
  material.specularColor = Color3.Black();
  new FoliagePlugin(material, detailTexture(scene));
  return material;
}
