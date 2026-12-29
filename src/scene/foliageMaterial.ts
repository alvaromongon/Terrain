import '@babylonjs/core/Engines/Extensions/engine.dynamicTexture';
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { LifeMap } from './lifeMap';
import type { SeasonState } from './groundMaterial';
import { WORLD } from './space';
import type { Scene } from '@babylonjs/core/scene';
import { createRng } from '../gen/random';
import { detailTexture } from './groundMaterial';

/**
 * Qué es cada parte del modelo. Viaja en el alfa del color de vértice: Babylon lo ignora
 * si la malla no es transparente.
 */
export const enum Part {
  /** Roca: cada una se talla distinta según dónde está. */
  Stone = 2,
  /** Tronco de palmera visto de cerca, con los anillos que dejan las hojas al caer. */
  Rings = 1.35,
  /** Tronco visto de cerca, con la corteza agrietada. */
  Bark = 1.2,
  Solid = 1,
  /** Se mece con el viento: hierba. */
  Blade = 0.8,
  /** Volumen de la copa: se mece y lleva manchas suaves. */
  Crown = 0.6,
  /** Lámina con un ramillete de hojas dibujado. */
  Leaves = 0.4,
  /** Hoja de palma: los foliolos se recortan aquí. */
  Frond = 0.2,
}

/**
 * Atributos con la forma que toma la planta de lejos: posición y distancia a la que ya la ha
 * tomado del todo (0 si no cambia), normal y color.
 */
export const FAR = 'far';
export const FAR_NORMAL = 'farNormal';
export const FAR_COLOR = 'farColor';

class FoliagePlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly season: SeasonState, private readonly life: LifeMap, private readonly noise: RawTexture, private readonly leaves: DynamicTexture) {
    super(material, 'Foliage', 200, { FOLIAGE: true }, false);
    this._pluginManager._addPlugin(this);
    this._enable(true);
  }

  override getClassName(): string {
    return 'FoliagePlugin';
  }
  override isReadyForSubMesh(): boolean {
    return this.noise.isReady() && this.leaves.isReady();
  }
  override getSamplers(samplers: string[]): void {
    samplers.push('leafNoise', 'leafSprig', 'lifeMap', 'treeMap');
  }
  override getAttributes(attributes: string[]): void {
    attributes.push('uv', FAR, FAR_NORMAL, FAR_COLOR);
  }
  override getUniforms() {
    return {
      ubo: [{ name: 'windTime', size: 1, type: 'float' }, { name: 'plantEye', size: 3, type: 'vec3' }, { name: 'plantGrowth', size: 1, type: 'float' }, { name: 'plantAim', size: 4, type: 'vec4' }],
      vertex: 'uniform float windTime; uniform vec3 plantEye; uniform float plantGrowth; uniform vec4 plantAim;',
    };
  }
  override bindForSubMesh(uniforms: UniformBuffer, scene: Scene): void {
    uniforms.updateVector3('plantEye', scene.activeCamera!.globalPosition);
    // La capa de suelo encoge las plantas: lo que se quiere ver está debajo.
    uniforms.updateFloat('plantGrowth', 1 - 0.72 * Math.max(this.season.soil, this.season.slope));
    const { aim } = this.season;
    uniforms.updateFloat4('plantAim', aim.x, aim.z, aim.radius, aim.kind);
    uniforms.updateFloat('windTime', (performance.now() / 1000) % 3600);
    uniforms.setTexture('leafNoise', this.noise);
    uniforms.setTexture('leafSprig', this.leaves);
    uniforms.setTexture('lifeMap', this.life.land);
    uniforms.setTexture('treeMap', this.life.trees);
  }
  override dispose(): void {
    this.noise.dispose();
    this.leaves.dispose();
    // Solo la usan las plantas; las demás de `life` las libera el suelo.
    this.life.trees.dispose();
  }

  override getCustomCode(shader: string): Record<string, string> {
    if (shader === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
        #ifndef UV1
        attribute vec2 uv;
        #endif
        uniform sampler2D lifeMap;
        uniform sampler2D treeMap;
        attribute vec4 far;
        attribute vec3 farNormal;
        attribute vec3 farColor;
        varying float vPart;
        varying vec2 vSprig;
        varying vec3 vSpot;
        varying vec3 vFacing;`,
        CUSTOM_VERTEX_UPDATE_POSITION: `
        #ifdef INSTANCES
        if (color.a > 1.5) {
          // Unos cuantos cortes planos al azar, como fracturas: ninguna roca repite forma.
          vec3 seed = fract(sin(world3.xzx * vec3(12.9898, 78.233, 39.425)) * 43758.5453);
          for (int k = 0; k < 5; k++) {
            seed = fract(seed * vec3(7.13, 5.71, 9.37) + 0.317);
            vec3 cut = normalize(vec3(seed.x - 0.5, seed.y * 0.75 - 0.1, seed.z - 0.5));
            positionUpdated -= cut * max(0.0, dot(positionUpdated, cut) - (0.42 + 0.3 * seed.y));
          }
        }
        if (far.w > 0.0) {
          // Cada planta cambia a su distancia, algo distinta de la de su vecina: no se ve un frente.
          float range = far.w * (0.9 + 0.1 * fract(sin(dot(world3.xz, vec2(12.9898, 78.233))) * 43758.5453));
          float away = smoothstep(range * 0.5, range, distance(plantEye, world3.xyz));
          positionUpdated = mix(positionUpdated, far.xyz, away);
          normalUpdated = normalize(mix(normalUpdated, farNormal, away));
          colorUpdated.rgb = mix(colorUpdated.rgb, farColor, away);
        }
        if (color.a < 1.5) {
          float size;
          if (length(world0.xyz) > 0.34) {
            // Cada árbol tiene su propia vida, apuntada en la celda donde crece.
            ivec2 side = textureSize(treeMap, 0);
            // Tras un fuego las copas quedan chamuscadas hasta que rebrotan.
            float singed = textureLod(lifeMap, vec2(world3.x, 0.0 - world3.z) / ${WORLD.toFixed(1)} + 0.5, 0.0).a;
            colorUpdated.rgb = mix(colorUpdated.rgb, vec3(0.30, 0.20, 0.12), smoothstep(0.1, 0.8, singed) * 0.88);
            vec2 tree = texelFetch(treeMap, clamp(ivec2((vec2(world3.x, 0.0 - world3.z) / ${WORLD.toFixed(1)} + 0.5) * vec2(side - 1)), ivec2(0), side - 1), 0).rg;
            size = tree.r;
            // Los pioneros tienen la hoja más clara y amarillenta.
            colorUpdated.rgb = mix(colorUpdated.rgb, colorUpdated.rgb * vec3(1.45, 1.22, 0.75) + vec3(0.05, 0.05, 0.0), tree.g * 0.5);
          } else {
            // Las matas bajas siguen al pasto: ralean a medida que falta.
            float left = textureLod(lifeMap, vec2(world3.x, 0.0 - world3.z) / ${WORLD.toFixed(1)} + 0.5, 0.0).g;
            float turn = fract(sin(dot(world3.xz, vec2(39.3468, 11.135))) * 24634.6345) * 0.85;
            size = smoothstep(turn, turn + 0.15, left);
          }
          positionUpdated *= plantGrowth * size;
          if (plantAim.w > 0.5 && distance(world3.xz, plantAim.xy) < plantAim.z) {
            colorUpdated.rgb = mix(colorUpdated.rgb, plantAim.w > 1.5 ? vec3(1.0, 0.36, 0.18) : vec3(1.0, 0.80, 0.30), 0.55);
          }
        }
        #endif`,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        vPart = color.a;
        vSprig = uv;
        // Anclado a la planta, no al mundo: si no, las hojas resbalan por la copa al mecerse.
        float plantScale = length(finalWorld[0].xyz);
        vSpot = positionUpdated * plantScale + finalWorld[3].xyz;
        vFacing = normalUpdated;
        if (color.a < 0.9) {
          // Brisa: una inclinación lenta de toda la planta que cruza la isla con el alisio.
          vec2 root = finalWorld[3].xz;
          float gust = sin(windTime * 0.7 - root.x * 0.35 + root.y * 0.12) + 0.4 * sin(windTime * 1.3 + root.x * 1.7 + root.y * 2.3);
          float reach = max(positionUpdated.y - 0.2, 0.0) * plantScale;
          worldPos.x += 0.018 * gust * reach;
          worldPos.z += 0.007 * gust * reach;
        }`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        uniform sampler2D leafNoise;
        uniform sampler2D leafSprig;
        varying float vPart;
        varying vec2 vSprig;
        varying vec3 vSpot;
        varying vec3 vFacing;`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        if (vPart > 1.5) {
          // Aristas vivas: la normal de la cara, algo suavizada y con grano.
          vec3 face = normalize(cross(dFdx(vPositionW), dFdy(vPositionW)));
          face *= sign(dot(face, viewDirectionW));
          vec3 side = face * face;
          vec3 spot = vSpot * 2.3;
          vec4 grain = texture2D(leafNoise, spot.xz) * side.y + texture2D(leafNoise, spot.xy) * side.z + texture2D(leafNoise, spot.zy) * side.x;
          float veins = texture2D(leafNoise, vSpot.xz * 0.7 + vSpot.y * vec2(0.3, 2.9)).b;
          normalW = normalize(face * 0.8 + normalW * 0.35 + (grain.rbg - 0.5) * 0.7);
          // El tono de la instancia tira a verde donde hay humedad: ahí cría musgo por arriba.
          float damp = smoothstep(0.96, 1.1, baseColor.g / max(baseColor.r, 0.01));
          baseColor.rgb *= 1.0 + (grain.b - 0.5) * 0.8 + (veins - 0.5) * 0.45;
          float moss = damp * smoothstep(0.45, 0.8, face.y + (grain.b - 0.5) * 0.9);
          baseColor.rgb = mix(baseColor.rgb, vec3(0.25, 0.38, 0.13) * (0.7 + 0.7 * grain.b), moss * 0.85);
        } else if (vPart > 1.28) {
          // Anillos algo irregulares. Se borran con la distancia, como la corteza.
          float rough = 1.0 - smoothstep(5.0, 10.0, length(vEyePosition.xyz - vPositionW));
          float grain = texture2D(leafNoise, vSpot.xz * 3.0 + vSpot.y * 0.7).b;
          float ring = fract(vSpot.y * 15.0 + grain * 0.5);
          float scar = smoothstep(0.0, 0.1, ring) * smoothstep(0.4, 0.15, ring);
          baseColor.rgb *= 1.0 + rough * ((ring - 0.5) * 0.22 - 0.3 * scar + (grain - 0.5) * 0.4);
        } else if (vPart > 1.1) {
          // Grietas a lo largo del tronco. Se borran antes de que lo releve el modelo sin corteza.
          float rough = 1.0 - smoothstep(5.0, 10.0, length(vEyePosition.xyz - vPositionW));
          vec3 facing = normalize(vFacing);
          facing *= facing;
          vec2 fine = vec2(7.0, 0.9);
          float bark = texture2D(leafNoise, vSpot.xy * fine).b * facing.z + texture2D(leafNoise, vSpot.zy * fine).b * facing.x
                     + texture2D(leafNoise, vSpot.xz * fine.x).b * facing.y;
          float crack = smoothstep(0.52, 0.3, bark);
          baseColor.rgb *= 1.0 + rough * ((bark - 0.5) * 0.7 - 0.22 * crack);
        } else if (vPart < 0.3) {
          // u va de borde a borde y v del tallo a la punta.
          float across = abs(vSprig.x * 2.0 - 1.0), along = vSprig.y;
          float outline = smoothstep(0.0, 0.18, along) * (1.0 - 0.75 * along * along);
          // Los foliolos apuntan hacia la punta. De lejos, cuando no caben en un píxel, se funden.
          float stripe = along * 17.0 - across * 2.6;
          float blur = clamp(fwidth(stripe) * 1.6, 0.0, 1.0);
          float gap = abs(fract(stripe) - 0.5) * 2.0;
          float cut = mix(gap, 0.0, blur);
          if (across > outline || (across > 0.09 && cut > 0.98 - 0.85 * across / max(outline, 0.05))) discard;
          baseColor.rgb *= 1.0 + 0.35 * (0.5 - gap) * (1.0 - blur) + 0.22 * smoothstep(0.1, 0.03, across);
        } else if (vPart < 0.5) {
          vec4 sprig = texture2D(leafSprig, vSprig);
          if (sprig.a < 0.45) discard;
          // El color viene multiplicado por el alfa: dividirlo evita un cerco oscuro en el borde.
          baseColor.rgb *= sprig.rgb / sprig.a * 1.45;
        } else if (vPart < 0.7) {
          float leafDistance = length(vEyePosition.xyz - vPositionW);
          float close = 1.0 / (1.0 + leafDistance * leafDistance * 0.0004);
          vec3 facing = normalize(vFacing);
          facing *= facing;
          vec3 spot = vSpot * 1.15;
          float leaves = texture2D(leafNoise, spot.xz).b * facing.y + texture2D(leafNoise, spot.xy).b * facing.z
                       + texture2D(leafNoise, spot.zy).b * facing.x;
          baseColor.rgb *= 1.0 + (leaves - 0.5) * 1.5 * close;
        }`,
    };
  }
}

/** Ramillete de hojas con contorno nítido, en grises: el color lo pone cada especie. */
function sprigTexture(scene: Scene): DynamicTexture {
  const side = 256;
  const texture = new DynamicTexture('sprig', side, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const rng = createRng(5);
  ctx.clearRect(0, 0, side, side);
  ctx.translate(side / 2, side / 2);
  // De atrás adelante: las de fuera primero y más oscuras.
  const count = 46;
  for (let k = 0; k < count; k++) {
    const front = k / count;
    const length = side * (0.15 + 0.06 * rng());
    const width = length * (0.24 + 0.08 * rng());
    const tone = Math.round(105 + 85 * front + 50 * rng());
    ctx.save();
    ctx.rotate(rng() * Math.PI * 2);
    ctx.translate(side * 0.31 * (1 - front) * (0.75 + 0.35 * rng()), 0);
    ctx.rotate((rng() - 0.5) * 1.3);
    ctx.beginPath();
    ctx.moveTo(-length * 0.4, 0);
    ctx.quadraticCurveTo(length * 0.1, -width * 1.5, length * 0.65, 0);
    ctx.quadraticCurveTo(length * 0.1, width * 1.5, -length * 0.4, 0);
    ctx.fillStyle = `rgb(${tone}, ${tone}, ${tone})`;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-length * 0.4, 0);
    ctx.lineTo(length * 0.5, 0);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }
  texture.update(true, true);
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

export function createFoliageMaterial(season: SeasonState, life: LifeMap, scene: Scene): StandardMaterial {
  const material = new StandardMaterial('trees', scene);
  material.specularColor = Color3.Black();
  // Las láminas de hojas se ven por los dos lados.
  material.backFaceCulling = false;
  new FoliagePlugin(material, season, life, detailTexture(scene), sprigTexture(scene));
  return material;
}
