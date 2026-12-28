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
import { ASH_BOOST, LOAM_BOOST, DRY_BED } from '../gen/explain';
import { FLOOD_RARE, FLOOD_SAFE, FLOOD_YEARLY } from '../gen/seasons';
import { RIVER_CURRENT_SCALE } from '../gen/hydrology';
import type { Island } from '../gen/island';
import { hash2 } from '../gen/random';
import { Landing } from '../gen/sea';
import { SLOPE_STEPS, SOIL_STEPS } from '../gen/soil';
import type { LifeMap } from './lifeMap';
import { shoreGlsl, surfTime, type ShoreMaps } from './shore';
import { seaLevel, WORLD } from './space';

/** Estado visual de la estación, de 0 a 1; la vista lo anima entre valores. */
export interface SeasonState {
  dry: number;
  flood: number;
  risk: number;
  /** 0 bajamar, 1 pleamar. */
  tide: number;
  /** Capa de desembarcos. */
  landing: number;
  /** Capa de calidad del suelo. */
  soil: number;
  /** Capa de pendiente. */
  slope: number;
  /** Zona señalada para talar (1) o quemar (2), en unidades de escena; 0 si no hay. */
  aim: { x: number; z: number; radius: number; kind: number };
}

/** Añade al suelo grano cercano y ríos con corriente, y lo que cambia con las estaciones. */
class GroundPlugin extends MaterialPluginBase {
  constructor(
    material: Material,
    private readonly size: number,
    private readonly season: SeasonState,
    private readonly textures: Record<string, RawTexture>,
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
    return Object.values(this.textures).every((t) => t.isReady());
  }
  override getSamplers(samplers: string[]): void {
    samplers.push(...SAMPLERS);
  }
  override getUniforms() {
    return { 
      ubo: [{ name: 'groundState', size: 4, type: 'vec4' }, { name: 'coastState', size: 4, type: 'vec4' }, { name: 'aimState', size: 4, type: 'vec4' }, { name: 'slopeState', size: 1, type: 'float' }],
      fragment: 'uniform vec4 groundState; uniform vec4 coastState; uniform vec4 aimState; uniform float slopeState;',
    };
  }
  override bindForSubMesh(uniforms: UniformBuffer): void {
    const { dry, flood, risk, tide, landing, soil, aim } = this.season;
    uniforms.updateFloat('slopeState', this.season.slope);
    uniforms.updateFloat4('aimState', aim.x, aim.z, aim.radius, aim.kind);
    uniforms.updateFloat4('groundState', surfTime(), dry, flood, risk);
    uniforms.updateFloat4('coastState', seaLevel(tide), landing, 1 - tide, soil);
    for (const name of SAMPLERS) uniforms.setTexture(name, this.textures[name]);
  }

  override getCustomCode(shader: string): Record<string, string> | null {
    if (shader !== 'fragment') return null;
    const n = this.size.toFixed(1);
    const world = WORLD.toFixed(1);
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
${SAMPLERS.map((s) => `uniform sampler2D ${s};`).join('\n')}
        float riverShine = 0.0;
        // Vetas a lo largo de la corriente: el mismo ruido leído en tres puntos seguidos.
        float streaks(vec2 p, vec2 along, float lod) {
          return (textureLod(detailNoise, p, lod).b + textureLod(detailNoise, p + along, lod).b
                + textureLod(detailNoise, p - along, lod).b) / 3.0;
        }
${shoreGlsl(this.size)}`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        float groundTime = groundState.x, dry = groundState.y, flood = groundState.z, risk = groundState.w;
        vec2 gp = vPositionW.xz;
        float gd = length(vEyePosition.xyz - vPositionW);
        float close = 1.0 / (1.0 + gd * gd * 0.0012);
        vec4 fine = texture2D(detailNoise, gp * 0.55);
        vec4 broad = texture2D(detailNoise, gp * 0.13 + 0.37);
        vec3 slopeNormal = normalW;

        // Los pastos amarillean en la seca y reverdecen con las lluvias; la selva apenas cambia.
        float leafy = smoothstep(0.0, 0.06, min(baseColor.r, baseColor.g) - baseColor.b);
        float pasture = leafy * smoothstep(0.58, 0.85, baseColor.r / max(baseColor.g, 0.01));
        // La arena no es pasto, aunque tire a amarillo.
        pasture *= 1.0 - smoothstep(0.70, 0.76, baseColor.b / max(baseColor.g, 0.01));
        float tone = dot(baseColor.rgb, vec3(0.35, 0.55, 0.1));
        vec3 straw = tone * vec3(1.22, 1.08, 0.66), lush = tone * vec3(0.72, 1.18, 0.44);
        float sandy = smoothstep(1.08, 1.16, baseColor.r / max(baseColor.g, 0.01));
        baseColor.rgb = mix(baseColor.rgb, straw, pasture * dry * 0.8);
        baseColor.rgb = mix(baseColor.rgb, lush, pasture * (1.0 - dry) * (0.55 - 0.4 * sandy));

        // Lo que ha cambiado el ecosistema: donde falta bosque asoma el pasto; donde falta
        // también el pasto, tierra; y donde se ha ido el suelo, roca y subsuelo pálido.
        vec4 life = texture2D(lifeMap, (vec2(gp.x, 0.0 - gp.y) / ${world} + 0.5));
        float patchy = (broad.b - 0.5) * 0.5 + (fine.b - 0.5) * 0.4 * close;
        float cleared = smoothstep(0.1, 0.75, 1.0 - life.r + patchy * (1.0 - life.r));
        float bareSoil = smoothstep(0.08, 0.7, 1.0 - life.g + patchy * (1.0 - life.g));
        float eroded = smoothstep(0.12, 0.75, 1.0 - life.b + patchy * (1.0 - life.b));
        baseColor.rgb = mix(baseColor.rgb, mix(vec3(0.52, 0.62, 0.26), vec3(0.72, 0.64, 0.36), dry) * (0.75 + 0.5 * tone), cleared * 0.8);
        baseColor.rgb = mix(baseColor.rgb, vec3(0.44, 0.35, 0.25) * (0.75 + 0.5 * tone), bareSoil * 0.85);
        baseColor.rgb = mix(baseColor.rgb, vec3(0.66, 0.56, 0.46) * (0.8 + 0.5 * tone), eroded * 0.7);
        baseColor.rgb = mix(baseColor.rgb, vec3(0.13, 0.11, 0.10), smoothstep(0.1, 0.8, life.a + patchy * life.a) * 0.8);

        // Agua que queda en la seca, barro y coral muerto, que pierde el color.
        vec4 wetLife = texture2D(waterLife, (vec2(gp.x, 0.0 - gp.y) / ${world} + 0.5));
        float onLand = step(0.0, vPositionW.y);
        baseColor.rgb = mix(baseColor.rgb, vec3(0.78, 0.76, 0.70) * (0.7 + 0.6 * fine.b), smoothstep(0.05, 0.7, wetLife.b) * 0.8 * (1.0 - onLand));
        // Algas sobre el coral muerto, a manchas.
        baseColor.rgb = mix(baseColor.rgb, vec3(0.24, 0.34, 0.08) * (0.6 + 0.8 * fine.b), smoothstep(0.05, 0.55, wetLife.a * (0.7 + 0.6 * broad.b)) * 0.85 * (1.0 - onLand));
        // Limo de una crecida excepcional: primero barro a la vista, luego un verde más vivo.
        float loam = wetLife.b * onLand;
        baseColor.rgb = mix(baseColor.rgb, vec3(0.34, 0.58, 0.20) * (0.75 + 0.5 * tone), smoothstep(0.1, 0.5, loam) * 0.45 * leafy);
        baseColor.rgb = mix(baseColor.rgb, vec3(0.47, 0.37, 0.25) * (0.8 + 0.4 * fine.b), smoothstep(0.5, 0.95, loam + patchy * 0.4) * 0.85);

        // Playa: arena clara junto a la orilla, con el borde irregular y sin tapar roca, lava ni manglar.
        float shoreAbove = vPositionW.y - coastState.x;
        vec3 shoreInfo = shoreAt(texture2D(shoreMap, shoreUv(gp)), coastState.z);
        float highShore = shoreAt(texture2D(shoreMap, shoreUv(gp)), 0.0).x;
        float beach = smoothstep(-1.5, -0.7, highShore + (broad.b - 0.5) * 1.3) * smoothstep(0.8, 0.93, slopeNormal.y)
                    * smoothstep(0.98, 1.08, baseColor.r / max(baseColor.g, 0.01)) * smoothstep(0.18, 0.28, baseColor.r);
        baseColor.rgb = mix(baseColor.rgb, vec3(0.95, 0.86, 0.68) * clamp(baseColor.r * 1.75, 0.62, 1.0), beach * 0.85 * (1.0 - smoothstep(1.5, 5.0, highShore) * 0.6));

        float rocky = smoothstep(0.86, 0.68, slopeNormal.y);
        // En las paredes la proyección desde arriba se estira: se usan las dos laterales.
        vec2 facing = abs(slopeNormal.xz) + 0.001;
        vec4 wall = mix(texture2D(detailNoise, vec2(gp.x, vPositionW.y) * 0.5),
                        texture2D(detailNoise, vec2(gp.y, vPositionW.y) * 0.5), facing.x / (facing.x + facing.y));
        float grain = mix(fine.b, wall.b, rocky) - 0.5;
        baseColor.rgb *= 1.0 + (grain * (0.7 + 0.25 * rocky) * close + (broad.b - 0.5) * 0.35) * (1.0 - (0.65 + 0.15 * smoothstep(0.0, 0.8, highShore)) * beach);
        normalW = normalize(normalW + vec3(fine.r - 0.5, 0.0, fine.g - 0.5) * 0.7 * (1.0 - rocky * 0.7) * close);

        vec2 cell = vec2(gp.x / ${world} + 0.5, 0.5 - gp.y / ${world}) * (${n} - 1.0);
        vec2 fieldUv = riverUv(cell);
        float bank = riverBank(texture2D(riverField, fieldUv).r);
        // El borde ocupa siempre un píxel, y de lejos el cauce se ensancha para no perderse.
        float px = length(fwidth(cell)) * 0.7;
        float above = vPositionW.y - coastState.x;
        float shore = smoothstep(0.0, 0.015, above);
        float channel = (1.0 - smoothstep(-px, px, bank - px * 0.4)) * shore;
        // El río sigue un poco bajo el mar y se apaga poco a poco: si acabara en la orilla se vería el corte.
        float outlet = 1.0 - smoothstep(0.0, 0.45, shoreInfo.x);
        float brackish = smoothstep(-2.2, 0.1, shoreInfo.x);
        // Dentro de una rama no hay derivadas: el nivel de detalle se calcula fuera, y una sola vez.
        float streamLod = log2(max(length(fwidth(gp)) * 256.0 * 1.6 * 0.7, 1.0));
        float river = 0.0, flow = 0.5;
        // Lejos de los ríos no se calcula nada de esto: son muchas lecturas de textura.
        if (bank < 1.2 + px * 1.5) {
        vec4 current = textureLod(riverCurrent, fieldUv, 0.0);
        // En la seca los torrentes desaparecen y los permanentes encogen: queda el lecho a la vista.
        float regime = smoothstep(0.35, 0.65, current.r);
        float halfWidth = max(current.a * 2.0, 0.1);
        // Con menos agua de la habitual el río se estrecha; si falta mucha, en la seca se corta.
        regime *= smoothstep(${(DRY_BED - 0.08).toFixed(2)}, ${(DRY_BED + 0.08).toFixed(2)}, wetLife.r);
        float ebb = dry * mix(3.0, 0.3 * halfWidth, regime) + (1.0 - wetLife.r) * halfWidth * 0.8;
        float edge = bank + ebb;
        river = (1.0 - smoothstep(-px, px + 0.5 * brackish * brackish, edge - px * 0.4)) * outlet;

        // Ribera: tierra húmeda y, a manchas, grava; más ancha en el llano.
        float gentle = smoothstep(0.86, 0.97, slopeNormal.y);
        float pebbles = textureLod(detailNoise, gp * 1.7, streamLod).b;
        float patches = smoothstep(0.42, 0.62, broad.b);
        float strand = mix(0.06, 0.55, patches * gentle) * min(1.0, halfWidth * 1.6) + (pebbles - 0.5) * 0.3 * close * gentle;
        vec3 bed = mix(vec3(0.34, 0.31, 0.26), vec3(0.72, 0.67, 0.57), smoothstep(0.3, 0.72, pebbles));
        baseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 0.9, bank + (fine.b - 0.5) * 0.3 * close * gentle));
        float gravel = max(channel, (1.0 - smoothstep(-0.05, 0.1, bank - strand)) * shore);
        baseColor.rgb = mix(baseColor.rgb, bed * mix(0.6, 1.0, smoothstep(0.0, 0.35, edge)), gravel * 0.92);

        // Corriente: dos fases del mismo dibujo, arrastradas río abajo; más deprisa en pendiente.
        vec2 heading = vec2(current.g, 0.0 - current.b) * 255.0 - vec2(128.0, -128.0);
        float churn = clamp((0.96 - length(heading) / 127.0) / 0.42, 0.0, 1.0);
        heading /= max(length(heading), 1.0);
        // La pendiente que cuenta es la del agua, no la del talud del cauce.
        float steep = smoothstep(0.15, 0.8, dot(slopeNormal.xz, heading) / max(slopeNormal.y, 0.1));
        if (river > 0.0 && close > 0.05) {
        float p0 = fract(groundTime * 0.45), p1 = fract(groundTime * 0.45 + 0.5);
        vec2 travel = heading * mix(0.35, 1.1, steep), along = heading * 0.055;
        flow = mix(streaks(gp * 1.5 - travel * (p0 - 0.5), along, streamLod),
                   streaks(gp * 1.5 - travel * (p1 - 0.5) + 0.5, along, streamLod), abs(p0 * 2.0 - 1.0));
        }

        // Profundidad, de 0 en la orilla a 1 en el centro: en lo somero se transparenta el fondo.
        float deep = smoothstep(0.0, 0.85, -edge / halfWidth) * smoothstep(0.05, 0.6, halfWidth);
        float graze = 1.0 - abs(normalize(vEyePosition.xyz - vPositionW).y);
        vec3 stream = mix(vec3(0.24, 0.52, 0.47), vec3(0.05, 0.33, 0.39), deep);
        stream = mix(stream, mix(vec3(0.44, 0.29, 0.14), vec3(0.64, 0.47, 0.26), flow), max(min(flood, 1.0) * 0.75, wetLife.g * 0.9));
        // Cerca del mar toma su color y se amansa.
        stream = mix(stream, vec3(0.30, 0.62, 0.58), brackish * 0.75);
        stream = mix(stream, vec3(0.60, 0.76, 0.84), (1.0 - 0.7 * brackish) * clamp(0.04 + 0.4 * graze * graze + (flow - 0.47) * 0.8 * close, 0.0, 0.6));
        // Espuma: vetas blancas en los rápidos y un hilo donde el agua roza la orilla.
        float lace = smoothstep(0.60 - 0.12 * steep, 0.78 - 0.10 * steep, flow + (fine.b - 0.5) * 0.12);
        float foam = lace * steep * 0.85 + smoothstep(0.52, 0.64, flow) * smoothstep(-0.22, -0.02, edge) * 0.35 * (0.3 + steep);
        // Al pie de un salto el agua hierve; río abajo la espuma se deshace en vetas.
        foam += churn * smoothstep(0.62 - 0.3 * churn, 0.74 - 0.22 * churn, flow + (fine.b - 0.5) * 0.25);
        stream = mix(stream, vec3(0.90, 0.96, 0.97), clamp(foam, 0.0, 0.9) * close);
        // De lejos no se distingue el fondo: el río se lee como una línea de agua.
        float clear = mix(0.95, mix(0.42, 0.93, deep), close);
        baseColor.rgb = mix(baseColor.rgb, stream, river * max(clear, foam * close));
        normalW = normalize(mix(normalW, vec3((flow - 0.5) * 0.7, 1.0, (flow - 0.5) * 0.5), river * 0.7));
        }

        // Crecida: el agua sale del cauce hasta el límite de la inundación anual.
        // Lo que está apagado no se calcula: son lecturas de textura en cada píxel.
        float flooded = 0.0, height = 0.0, blur = 0.0;
        if (flood + risk > 0.001) {
        height = texture2D(floodMap, (cell + 0.5) / ${n}).r * ${FLOOD_SAFE.toFixed(1)};
        blur = clamp(fwidth(height), 0.02, 0.4) * 0.7;
        }
        if (flood > 0.001) {
        float level = flood * ${FLOOD_YEARLY.toFixed(1)} * 1.02 - 0.45 * max(0.0, 1.0 - flood);
        float ragged = height + (fine.b - 0.5) * 0.3 * close;
        flooded = (1.0 - smoothstep(level - blur, level + blur, ragged)) * shore;
        // Agua turbia y casi quieta: refleja más cielo cuanto más rasante se mira.
        float grazing = 1.0 - abs(normalize(vEyePosition.xyz - vPositionW).y);
        float ripple = texture2D(detailNoise, gp * 0.35 + vec2(groundTime * 0.03, groundTime * 0.02)).b - 0.5;
        float mirror = clamp(0.28 + 0.5 * grazing * grazing + ripple * 0.5 * close, 0.0, 0.8);
        vec3 lake = mix(vec3(0.46, 0.36, 0.23), vec3(0.66, 0.78, 0.84), mirror);
        baseColor.rgb = mix(baseColor.rgb, lake, flooded * mix(0.75, 0.96, smoothstep(0.0, 0.5, level - height)));
        normalW = normalize(mix(normalW, vec3(ripple * 0.12, 1.0, ripple * 0.08), flooded * 0.9));
        }
        // Lo que descubre la marea queda mojado: más oscuro cerca del agua.
        float wet = (1.0 - smoothstep(0.02, 0.3 + 0.1 * fine.b, above)) * (1.0 - smoothstep(0.0, 0.12, vPositionW.y)) * coastState.z;
        // Cada ola sube por la arena deprisa, se retira despacio y deja el borde de espuma.
        float wave = fract(surfPhase(gp, groundTime));
        float climb = smoothstep(0.0, 0.22, wave) * (1.0 - smoothstep(0.3, 1.0, wave));
        float highest = mix(0.022, 0.05, shoreInfo.z) * (0.75 + 0.5 * broad.b);
        // Hasta dónde ha subido un punto, de 0 a 1: por altura y, en playas muy llanas, por distancia.
        float rise = max(above / highest, -shoreInfo.x / (mix(0.45, 0.95, shoreInfo.z) * (0.7 + 0.6 * broad.b)));
        float open = shore * (1.0 - river) * smoothstep(0.8, 0.93, slopeNormal.y);
        float damp = 1.0 - smoothstep(0.75, 1.3, rise);
        baseColor.rgb *= mix(vec3(1.0), vec3(0.74, 0.66, 0.56), max(wet * 0.85, damp) * open);
        float film = (1.0 - smoothstep(climb * 0.95, climb + 0.02, rise)) * open * smoothstep(0.0, 0.05, climb);
        float foamLace = texture2D(foamMap, gp * 0.42 + 0.3).r;
        float edge0 = film * smoothstep(climb - 0.3, climb - 0.05, rise + 0.2 * foamLace);
        baseColor.rgb = mix(baseColor.rgb, baseColor.rgb * vec3(0.8, 0.97, 1.0) + vec3(0.0, 0.05, 0.06), film * 0.8);
        baseColor.rgb = mix(baseColor.rgb, vec3(0.97, 0.98, 0.96), clamp(edge0 * 0.9 + film * smoothstep(0.55, 0.8, foamLace) * 0.5 * (1.0 - wave), 0.0, 1.0) * close);
        riverShine = river * (1.0 - flooded) * smoothstep(0.52, 0.66, flow) * close;

        // Capa de suelo: de claro a oscuro cuanto mejor es la tierra; la excelente, además, punteada.
        if (coastState.w > 0.001) {
        float worth = texture2D(landingMap, (cell + 0.5) / ${n}).a * life.b * (1.0 + max(${ASH_BOOST.toFixed(2)} * wetLife.a, ${LOAM_BOOST.toFixed(2)} * loam));
        float soften = clamp(fwidth(worth), 0.004, 0.05);
        vec3 land = vec3(0.50, 0.48, 0.47);
        land = mix(land, vec3(0.95, 0.88, 0.70), smoothstep(-soften, soften, worth - ${SOIL_STEPS[0].toFixed(3)}));
        land = mix(land, vec3(0.90, 0.70, 0.22), smoothstep(-soften, soften, worth - ${SOIL_STEPS[1].toFixed(3)}));
        land = mix(land, vec3(0.46, 0.66, 0.18), smoothstep(-soften, soften, worth - ${SOIL_STEPS[2].toFixed(3)}));
        vec2 stipple = abs(fract(cell * 0.4) - 0.5) * 2.0;
        // De lejos los puntos no caben en un píxel: se funden en su color medio.
        float seeds = mix(1.0 - smoothstep(0.35, 0.5, length(stipple)), 0.2, smoothstep(0.5, 1.2, px));
        land = mix(land, mix(vec3(0.05, 0.36, 0.20), vec3(0.75, 0.95, 0.55), seeds), smoothstep(-soften, soften, worth - ${SOIL_STEPS[3].toFixed(3)}));
        baseColor.rgb = mix(baseColor.rgb, land, coastState.w * 0.9 * shore * (1.0 - river) * (1.0 - flooded * 0.7));
        }

        // Capa de pendiente: cuanto más fuerte, más roja; lo más empinado, a rayas.
        if (slopeState > 0.001) {
        float incline = length(slopeNormal.xz) / max(slopeNormal.y, 0.05);
        float melt = clamp(fwidth(incline), 0.01, 0.06);
        vec3 tilt = vec3(0.62, 0.80, 0.52);
        tilt = mix(tilt, vec3(0.97, 0.88, 0.48), smoothstep(-melt, melt, incline - ${SLOPE_STEPS[0].toFixed(3)}));
        tilt = mix(tilt, vec3(0.93, 0.55, 0.20), smoothstep(-melt, melt, incline - ${SLOPE_STEPS[1].toFixed(3)}));
        float hatch = mix(smoothstep(0.35, 0.5, abs(fract((cell.x + cell.y) * 0.45) - 0.5) * 2.0), 0.5, smoothstep(0.5, 1.2, px));
        tilt = mix(tilt, mix(vec3(0.52, 0.10, 0.10), vec3(0.80, 0.24, 0.16), hatch), smoothstep(-melt, melt, incline - ${SLOPE_STEPS[2].toFixed(3)}));
        baseColor.rgb = mix(baseColor.rgb, tilt, slopeState * 0.88 * shore * (1.0 - river) * (1.0 - flooded * 0.7));
        }

        // Lo que se va a talar o quemar: borde nítido y un velo dentro.
        if (aimState.w > 0.5) {
        float off = length(gp - aimState.xy) - aimState.z;
        float line = max(length(fwidth(gp)) * 1.5, 0.12);
        vec3 mark = aimState.w > 1.5 ? vec3(1.0, 0.36, 0.18) : vec3(1.0, 0.80, 0.30);
        baseColor.rgb = mix(baseColor.rgb, mark, max(0.3 * step(off, 0.0), 1.0 - smoothstep(line * 0.5, line, abs(off))));
        }

        // Capa de riesgo: anual en liso, excepcional a rayas, para no depender solo del color.
        if (risk > 0.001) {
        float yearly = 1.0 - smoothstep(${FLOOD_YEARLY.toFixed(1)} - blur, ${FLOOD_YEARLY.toFixed(1)} + blur, height);
        float rare = 1.0 - smoothstep(${FLOOD_RARE.toFixed(1)} - blur, ${FLOOD_RARE.toFixed(1)} + blur, height);
        float stripes = smoothstep(0.35, 0.5, abs(fract((cell.x + cell.y) * 0.45) - 0.5) * 2.0);
        vec3 warning = mix(vec3(0.95, 0.74, 0.22), vec3(0.86, 0.27, 0.16), yearly);
        baseColor.rgb = mix(baseColor.rgb, warning, risk * shore * (1.0 - channel) * max(yearly * 0.72, rare * (0.2 + 0.5 * stripes)));
        }

        // Capa de desembarcos: liso, a rayas o a puntos según cuándo y cómo se puede llegar.
        if (coastState.y > 0.001) {
        vec3 berth = texture2D(landingMap, (cell + 0.5) / ${n}).rgb;
        float bands = smoothstep(0.4, 0.55, abs(fract((cell.x + cell.y) * 0.3) - 0.5) * 2.0);
        vec2 dot2 = abs(fract(cell * 0.55) - 0.5) * 2.0;
        float dots = 1.0 - smoothstep(0.45, 0.62, length(dot2));
        baseColor.rgb = mix(baseColor.rgb, vec3(0.16, 0.86, 0.42), coastState.y * smoothstep(0.4, 0.6, berth.r) * 0.85);
        baseColor.rgb = mix(baseColor.rgb, mix(vec3(0.16, 0.5, 0.95), vec3(0.95), bands), coastState.y * smoothstep(0.4, 0.6, berth.g) * 0.85);
        baseColor.rgb = mix(baseColor.rgb, mix(vec3(0.93, 0.45, 0.12), vec3(0.45, 0.1, 0.05), dots), coastState.y * smoothstep(0.4, 0.6, berth.b) * 0.85);
        }`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `color.rgb += riverShine * 0.18;`,
    };
  }

  override dispose(): void {
    for (const texture of Object.values(this.textures)) texture.dispose();
  }
}

const SAMPLERS = ['riverField', 'riverCurrent', 'floodMap', 'landingMap', 'detailNoise', 'shoreMap', 'foamMap', 'lifeMap', 'waterLife'] as const;

export function createGroundMaterial(island: Island, season: SeasonState, shore: ShoreMaps, life: LifeMap, scene: Scene): StandardMaterial {
  const material = new StandardMaterial('ground', scene);
  material.specularColor = Color3.Black();
  const n = island.size;
  const map = (data: Uint8Array, size: number) => {
    const texture = new RawTexture(
      data, size, size, Constants.TEXTUREFORMAT_R, scene, false, false,
      Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE,
    );
    texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    return texture;
  };
  new GroundPlugin(material, n, season, {
    riverCurrent: rgba(island.riverCurrent, n * RIVER_CURRENT_SCALE, scene),
    floodMap: map(Uint8Array.from(island.flood, (v) => (v / FLOOD_SAFE) * 255), n),
    landingMap: landingTexture(island, scene),
    detailNoise: detailTexture(scene),
    lifeMap: life.land,
    waterLife: life.water,
    ...shore,
  });
  return material;
}

/** Ruido que se repite sin costuras: RG relieve, B grano. */
export function detailTexture(scene: Scene): RawTexture {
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

/** Un canal por tipo de desembarco, para poder interpolar los bordes, y la calidad del suelo en el alfa. */
function landingTexture({ landing, fertility, size: n }: Island, scene: Scene): RawTexture {
  const data = new Uint8Array(n * n * 4);
  landing.forEach((kind, i) => {
    data[i * 4] = kind === Landing.Always ? 255 : 0;
    data[i * 4 + 1] = kind === Landing.HighTide ? 255 : 0;
    data[i * 4 + 2] = kind === Landing.Rough ? 255 : 0;
    data[i * 4 + 3] = fertility[i] * 255;
  });
  return rgba(data, n, scene);
}

function rgba(data: Uint8Array, size: number, scene: Scene): RawTexture {
  const texture = RawTexture.CreateRGBATexture(data, size, size, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}
