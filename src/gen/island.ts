import { BIOMES, Biome, classify, rainBands, type RainBands } from './biomes';
import { accumulate, buildRiverField, computeDrainage, erode, RIVER_CURRENT_SCALE, riverDistance, shapeRivers, traceRivers, type River, type RiverField } from './hydrology';
import { buildSeaFloor, findLandings } from './sea';
import { FLOOD_RARE, FLOOD_YEARLY, floodRisk, markPermanent } from './seasons';
import { findBasins, type Basins } from './basins';
import { soilFertility } from './soil';
import { ashAt, carveCrater, coneHeight, oldLavaAt, placeVolcanoes, shieldUplift, volcanismOf, type Volcanism, type Volcano } from './volcanoes';
import { createNoise, createRng, fbm, hash2, unitVector } from './random';

export interface Island extends Basins {
  seed: number;
  /** Lado de la malla, en celdas. y = 0 es el norte. */
  size: number;
  /** Altura: <= 0 mar, (0, 1] tierra. */
  height: Float32Array;
  volcanism: Volcanism;
  /** Volcanes de los que nació la isla, del más joven al más viejo; ninguno si ya no se reconocen. */
  volcanoes: Volcano[];
  /** Lluvia relativa. */
  rain: Float32Array;
  biome: Uint8Array;
  /** Caudal acumulado, incluida la lluvia de toda la cuenca. */
  flow: Float32Array;
  receiver: Int32Array;
  rivers: River[];
  /** Distancia a la orilla del río más cercano, lado `size * RIVER_FIELD_SCALE`. Ver `riverDistance`. */
  riverField: Uint8Array<ArrayBuffer>;
  /** Régimen, corriente y anchura del río más cercano. Ver `RiverField.current`. */
  riverCurrent: Uint8Array<ArrayBuffer>;
  /** Riesgo de inundación por celda. Ver `floodRisk`. */
  flood: Float32Array;
  /** Lo buena que es la tierra para cultivar, 0..1. Ver `soilFertility`. */
  fertility: Float32Array;
  /** Coral, 0..1. */
  reef: Float32Array;
  /** Oleaje: 0 laguna, 1 mar abierto. */
  swell: Float32Array;
  /** Desembarco en la franja de costa. Ver `Landing`. */
  landing: Uint8Array;
  /** Árboles: x, y (celdas), tipo, escala, tono. */
  trees: Float32Array;
  /** Color del suelo RGBA con relieve sombreado; lado `colorSize`. */
  color: Uint8ClampedArray<ArrayBuffer>;
  colorSize: number;
}

export const enum Tree {
  Palm,
  Broadleaf,
  Conifer,
  Acacia,
  /** Mangle, con raíces en zancos. */
  Mangrove,
  /** Higuera baniana: la fruta de la que viven aves y murciélagos. */
  Fig,
  /** Helecho arborescente. */
  Fern,
  Pandanus,
  /** Metrosidero, de flor roja. */
  Rata,
  /** Árboles altos que asoman por encima de la selva, como la Pometia. */
  Emergent,
}
export const TREE_KINDS = 10;
export const TREE_STRIDE = 5;

/** Dirección hacia el sol: x este, y sur (como la malla), z arriba. Compartida con la escena. */
export const SUN: readonly [number, number, number] = [-0.56, -0.5, 0.66];
/** Altura de la cumbre en unidades de lado de mapa: 2.400 m sobre 40 km, exagerada un 10 %. */
export const PEAK = 0.066;
/** Cuánto relieve bajo queda tras aplanar: 1 deja el de la erosión, 0 lo aplasta contra la costa. */
const LOWLAND = 0.48;
/** Altura de la cumbre: sin un volcán que la levante, la erosión rebaja la isla. */
const SUMMIT: Record<Volcanism, number> = { active: 1, dormant: 0.8, none: 0.58 };

export function generateIsland(seed: number, size = 512): Island {
  const { height, volcanoes } = buildHeight(seed, size);
  const rain = buildRain(height, size, seed);

  const net = computeDrainage(height, size, seed);
  const flow = rain.slice();
  accumulate(flow, net);
  // Las depresiones interiores se han rellenado, así que lo que queda <= 0 es océano.

  const land = Float32Array.from(net.order.subarray(net.seaCount), (i) => rain[i]);
  const bands = rainBands(land.reduce((a, b) => a + b, 0) / land.length);

  const biome = new Uint8Array(size * size);
  for (let i = 0; i < biome.length; i++) biome[i] = classify(height[i], rain[i], bands, ashAt(volcanoes, (i % size) / size, ((i / size) | 0) / size));

  const rivers = traceRivers(flow, net, size, 0.03);
  markPermanent(rivers, rain, net);
  shapeRivers(rivers, height, size, seed);
  const flood = floodRisk(height, flow, rivers, net, size);
  const { reef, swell } = buildSeaFloor(seed, height, flow, rivers, size);
  growMangrove({ height, rain, bands, biome, flood, swell }, size);
  const fertility = soilFertility({ height, rain, bands, biome, flood, volcanoes }, size);
  const basins = findBasins(biome, net, size);
  const landing = findLandings({ height, size });
  const { distance: riverField, current: riverCurrent } = buildRiverField(rivers, size);
  const trees = plantTrees(seed, height, biome, { distance: riverField, current: riverCurrent }, size);
  const colorSize = size * 2;
  const color = paintGround(seed, height, rain, reef, biome, volcanoes, bands, size, colorSize);
  return { seed, size, height, volcanism: volcanismOf(seed), volcanoes, rain, biome, flow, receiver: net.receiver, rivers, riverField, riverCurrent, flood, fertility, ...basins, reef, swell, landing, trees, color, colorSize };
}

function buildHeight(seed: number, size: number): { height: Float32Array; volcanoes: Volcano[] } {
  const noiseA = createNoise(seed);
  const noiseB = createNoise(seed + 7);
  const [c, s] = unitVector(createRng(seed + 3));
  const half = size >> 1;

  // 1. Forma y levantamiento tectónico a media resolución.
  const h = new Float32Array(half * half);
  const shapes = new Float32Array(half * half);
  const up = new Float32Array(half * half);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const i = y * half + x;
      const u = (x / half) * 2 - 1;
      const v = (y / half) * 2 - 1;
      const wx = u + 0.4 * fbm(noiseB, u * 2 + 5, v * 2, 4);
      const wy = v + 0.4 * fbm(noiseB, u * 2, v * 2 + 31, 4);
      const a = (wx * c + wy * s) * 1.0;
      const b = (-wx * s + wy * c) * 1.4;
      // El último término asegura mar abierto en los bordes del mapa.
      const rim = Math.max(0, Math.sqrt(u * u + v * v) - 0.75);
      const shape = 0.72 - Math.sqrt(a * a + b * b) + 0.32 * fbm(noiseA, u * 3 + 3, v * 3, 5) - rim * 1.5;
      const border = Math.min(x, y, half - 1 - x, half - 1 - y) < 3;
      h[i] = border ? Math.min(-0.05, shape * 0.15) : shape * 0.15;
      shapes[i] = border ? -1 : shape;
    }
  }
  const volcanoes = placeVolcanoes(seed, shapes, half);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const i = y * half + x;
      if (shapes[i] <= 0) continue;
      const u = (x / half) * 2 - 1;
      const v = (y / half) * 2 - 1;
      const ridge = 1 - Math.abs(fbm(noiseA, u * 1.7 + 50, v * 1.7, 3)) * 2.2;
      up[i] = Math.min(1, shapes[i] * 3) * (0.14 + 0.75 * ridge * ridge + shieldUplift(volcanoes, x / half, y / half));
    }
  }
  erode(h, up, half, { iterations: 45, erodibility: 0.09, uplift: 0.02, diffusion: 0.12, salt: seed });

  // El volcán joven crece sobre un relieve ya gastado: su cono sigue entero.
  const [youngest] = volcanoes;
  let top = 0;
  for (const v of h) if (v > top) top = v;
  for (let y = 0; youngest?.active && y < half; y++) {
    for (let x = 0; x < half; x++) {
      const i = y * half + x;
      if (h[i] > 0) h[i] = Math.max(h[i], top * coneHeight(youngest, x / half, y / half));
    }
  }

  // 2. A resolución completa, con detalle fino que la erosión integra en el relieve.
  const height = new Float32Array(size * size);
  const uplift = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const v = sample(h, half, x / 2, y / 2);
      height[i] = v + (v > -0.05 ? 0.012 * fbm(noiseB, (x / size) * 40, (y / size) * 40, 3) : 0);
      uplift[i] = sample(up, half, x / 2, y / 2);
    }
  }
  erode(height, uplift, size, { iterations: 6, erodibility: 0.09, uplift: 0.02, diffusion: 0.1, salt: seed + 99 });

  let max = 0;
  for (const v of height) if (v > max) max = v;
  // Aplana lo bajo y deja las pendientes para lo alto. Como conserva el orden de alturas,
  // los valles que excavó la erosión siguen bajando hasta el mar.
  for (let i = 0; i < height.length; i++) {
    const v = height[i] / max;
    height[i] = v > 0 ? LOWLAND * v + (1 - LOWLAND) * v * v : v;
  }
  for (const volcano of volcanoes) carveCrater(volcano, height, size, noiseB);
  max = 0;
  for (const v of height) if (v > max) max = v;
  for (let i = 0; i < height.length; i++) if (height[i] > 0) height[i] *= SUMMIT[volcanismOf(seed)] / max;
  return { height, volcanoes };
}

/** Parte de la lluvia que cae igual en toda la isla, como en el mar: poca en unas, como las Marquesas; más en otras, como Fiyi. */
const SEA_RAIN = { least: 0.05, most: 0.3 };

/** Alisios del oeste: el aire se carga sobre el mar y descarga al subir las montañas. */
function buildRain(height: Float32Array, n: number, seed: number): Float32Array {
  const scale = 512 / n;
  let rain = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    let moisture = 1;
    let previous = 0;
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const h = Math.max(0, height[i]);
      if (h === 0) {
        moisture = Math.min(1, moisture + 0.02 * scale);
      } else {
        const p = Math.min(moisture, moisture * (0.0025 * scale + Math.max(0, h - previous) * 1.6));
        moisture -= p;
        rain[i] = p * 160;
      }
      previous = h;
    }
  }
  const radius = Math.round(7 / scale);
  for (let pass = 0; pass < 3; pass++) {
    rain = boxBlur(rain, n, radius, 1);
    rain = boxBlur(rain, n, radius, n);
  }
  let [total, cells] = [0, 0];
  for (let i = 0; i < rain.length; i++) {
    if (height[i] <= 0) continue;
    total += rain[i];
    cells++;
  }
  const part = SEA_RAIN.least + (SEA_RAIN.most - SEA_RAIN.least) * hash2(seed, 61);
  for (let i = 0; i < rain.length; i++) rain[i] = (1 - part) * rain[i] + (part * total) / cells;
  return rain;
}

function boxBlur(src: Float32Array, n: number, radius: number, step: 1 | number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(n * n);
  const line = step === 1 ? n : 1;
  const width = 2 * radius + 1;
  for (let l = 0; l < n; l++) {
    let sum = 0;
    // El borde del mapa es mar sin lluvia: fuera de rango cuenta como 0.
    for (let k = -radius; k < n + radius; k++) {
      if (k + radius < n) sum += src[l * line + (k + radius) * step];
      if (k - radius - 1 >= 0) sum -= src[l * line + (k - radius - 1) * step];
      if (k >= 0 && k < n) out[l * line + k * step] = Math.max(0, sum / width);
    }
  }
  return out;
}

/** Muestreo bilineal con los bordes fijados. */
export function sample(grid: Float32Array, n: number, x: number, y: number): number {
  x = Math.min(Math.max(x, 0), n - 1.001);
  y = Math.min(Math.max(y, 0), n - 1.001);
  const i = x | 0;
  const j = y | 0;
  const f = x - i;
  const g = y - j;
  const k = j * n + i;
  return (
    (grid[k] * (1 - f) + grid[k + 1] * f) * (1 - g) + (grid[k + n] * (1 - f) + grid[k + n + 1] * f) * g
  );
}

/** Altura hasta la que llega el manglar: la orilla más baja, que cubre la marea. */
const TIDAL = 0.003;
/** Oleaje a partir del que no arraiga. */
const CALM = 0.3;
/** Hasta dónde entra, en celdas de una malla de 256: desde la laguna, y río arriba por un estuario. */
const TIDE_REACH = { lagoon: 2, estuary: 4 };

/** El manglar crece donde la marea entra sin olas, en la laguna o en un estuario, y llega agua dulce, de un río o de mucha lluvia. */
function growMangrove(
  { height, rain, bands, biome, flood, swell }: Pick<Island, 'height' | 'rain' | 'biome' | 'flood' | 'swell'> & { bands: RainBands },
  n: number,
): void {
  for (let i = 0; i < biome.length; i++) {
    if (height[i] <= 0 || height[i] > TIDAL || biome[i] === Biome.Lava) continue;
    if (flood[i] > FLOOD_RARE && rain[i] < bands.wet) continue;
    // En un estuario el propio cauce lo resguarda.
    const estuary = flood[i] <= FLOOD_YEARLY;
    const reach = Math.round((n / 256) * TIDE_REACH[estuary ? 'estuary' : 'lagoon']);
    let sheltered = false;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const j = i + dy * n + dx;
        if (height[j] <= 0 && (estuary || swell[j] < CALM)) sheltered = true;
      }
    }
    if (sheltered) biome[i] = Biome.Mangrove;
  }
}

/** Qué especie crece en cada sitio, en vez de la más común de su forma. */
function speciesFor(common: Tree, b: Biome, height: number, riverside: boolean, pick: number): Tree {
  const wet = b === Biome.Rainforest || b === Biome.CloudForest;
  if (common === Tree.Palm) return height < 0.012 && pick < 0.35 ? Tree.Pandanus : wet && height > 0.012 && pick < 0.45 ? Tree.Emergent : common;
  if (common !== Tree.Broadleaf) return b === Biome.MontaneForest && pick < 0.3 ? Tree.Rata : common;
  if (b === Biome.CloudForest) return pick < 0.38 ? Tree.Fern : pick < 0.62 ? Tree.Rata : common;
  if (b === Biome.MontaneForest) return pick < 0.45 ? Tree.Rata : pick < 0.55 ? Tree.Fern : common;
  if (b === Biome.Rainforest) return pick < 0.09 ? Tree.Fig : pick < 0.36 ? Tree.Emergent : pick < (riverside ? 0.6 : 0.44) ? Tree.Fern : common;
  return b === Biome.Woodland && pick < 0.07 ? Tree.Fig : common;
}

function plantTrees(
  seed: number,
  height: Float32Array,
  biome: Uint8Array,
  river: RiverField,
  n: number,
): Float32Array {
  const rng = createRng(seed + 11);
  const clearing = createNoise(seed + 13);
  const step = (n / 512) * 1.6;
  const trees: number[] = [];
  for (let gy = 1; gy < n - 2; gy += step) {
    for (let gx = 1; gx < n - 2; gx += step) {
      const x = gx + rng() * step;
      const y = gy + rng() * step;
      const roll = rng();
      const size = rng();
      const tint = rng();
      const i = (y | 0) * n + (x | 0);
      const b = biome[i] as Biome;
      let chance = BIOMES[b].trees;
      if (chance === 0) continue;
      const bank = riverDistance(river.distance, n, x, y);
      if (bank < 0.35) continue;
      // Claros: agrupa los árboles en manchas en vez de repartirlos por igual.
      chance *= 0.9 + 1.5 * clearing((x / n) * 38, (y / n) * 38);
      const slope = Math.abs(height[i + 1] - height[i - 1]) + Math.abs(height[i + n] - height[i - n]);
      if (slope * n > 24) chance *= 0.25;
      // Bosque de ribera: tupido junto al agua que no se seca; en los torrentes, una hilera de
      // árboles que viven de la humedad bajo la grava y delatan el cauce en terreno seco.
      const at = (Math.round(y * RIVER_CURRENT_SCALE) * n * RIVER_CURRENT_SCALE + Math.round(x * RIVER_CURRENT_SCALE)) * 4;
      const beside = b !== Biome.Beach && bank > 0.8 && bank < 1.9;
      const riverside = beside && river.current[at] > 127;
      if (b === Biome.Mangrove) chance = 1;
      if (beside) chance = Math.max(chance, riverside ? 0.42 : 0.24);
      if (roll > chance) continue;
      const h = height[i];
      let kind = Tree.Broadleaf;
      if (b === Biome.Mangrove) kind = Tree.Mangrove;
      else if (b === Biome.Beach || (h < 0.035 && tint < 0.6 && b !== Biome.Arid)) kind = Tree.Palm;
      else if (!riverside && (b === Biome.Arid || b === Biome.Savanna)) kind = Tree.Acacia;
      else if (b === Biome.Alpine || (b === Biome.MontaneForest && tint < 0.7)) kind = Tree.Conifer;
      kind = speciesFor(kind, b, h, riverside, hash2(i, 83));
      trees.push(x, y, kind, (kind === Tree.Fig ? 1.4 : 1) * (0.7 + 0.6 * size) * (b === Biome.Mangrove ? 0.85 : 1), tint);
      // Un manglar es una maraña: cada árbol tiene otros pegados, si caen también en él.
      for (let k = 0; b === Biome.Mangrove && k < 3; k++) {
        const [mx, my] = [x + (hash2(i, 91 + k) - 0.5) * 1.8 * step, y + (hash2(i, 95 + k) - 0.5) * 1.8 * step];
        if (biome[(my | 0) * n + (mx | 0)] !== Biome.Mangrove || riverDistance(river.distance, n, mx, my) < 0.35) continue;
        trees.push(mx, my, Tree.Mangrove, 0.58 + 0.32 * hash2(i, 99 + k), tint);
      }
    }
  }
  return Float32Array.from(trees);
}

function paintGround(
  seed: number,
  height: Float32Array,
  rain: Float32Array,
  reef: Float32Array,
  biome: Uint8Array,
  volcanoes: Volcano[],
  bands: RainBands,
  n: number,
  m: number,
): Uint8ClampedArray<ArrayBuffer> {
  const shadow = castShadows(height, n);
  const blurred = boxBlur(boxBlur(height, n, 5, 1), n, 5, n);
  const mottle = createNoise(seed + 21);
  const out = new Uint8ClampedArray(m * m * 4);
  const k = n / m;
  const rock = [128, 116, 100];
  const corals = [[168, 122, 98], [128, 118, 74], [196, 156, 128], [112, 92, 96]];
  for (let py = 0; py < m; py++) {
    for (let px = 0; px < m; px++) {
      const o = (py * m + px) * 4;
      const x = px * k;
      const y = py * k;
      const h = sample(height, n, x, y);
      out[o + 3] = 255;
      if (h < -0.6) {
        [out[o], out[o + 1], out[o + 2]] = BIOMES[Biome.Ocean].color;
        continue;
      }
      // Desplaza la consulta al azar para que los biomas se mezclen en vez de cortarse.
      const cell = py * m + px;
      const jitter = 5 * mottle(x * 0.11, y * 0.11);
      const jx = x + (hash2(cell, 1) - 0.5) * 5 + jitter;
      const jy = y + (hash2(cell, 2) - 0.5) * 5 + jitter;
      const swamp = h > 0 && biome[Math.round(Math.min(n - 1, Math.max(0, y + (hash2(cell, 2) - 0.5) * 1.2))) * n + Math.round(Math.min(n - 1, Math.max(0, x + (hash2(cell, 1) - 0.5) * 1.2)))] === Biome.Mangrove;
      const b = swamp ? Biome.Mangrove : classify(
        h > 0 ? h * (0.94 + 0.12 * hash2(cell, 3)) : h,
        sample(rain, n, jx, jy),
        bands,
        ashAt(volcanoes, jx / n, jy / n),
      );
      let [r, g, bl] = BIOMES[b].color;
      if (h <= 0) {
        const living = sample(reef, n, x, y) * (0.75 + 0.5 * mottle(x * 0.5, y * 0.5));
        const coral = corals[Math.min(3, Math.max(0, Math.floor(2 + 2.6 * mottle(x * 0.23 + 60, y * 0.23) + hash2(cell, 5) - 0.5)))];
        const cover = Math.min(1, Math.max(0, living * 1.2));
        r += (coral[0] - r) * cover;
        g += (coral[1] - g) * cover;
        bl += (coral[2] - bl) * cover;
      }

      if (h > 0 && b !== Biome.Lava && b !== Biome.Beach) {
        // La lava antigua se nota en el suelo: más oscuro, y más verde donde llueve.
        const old = oldLavaAt(volcanoes, jx / n, jy / n) * 0.55;
        r += (r * 0.62 - r) * old;
        g += (g * 0.82 - g) * old;
        bl += (bl * 0.62 - bl) * old;
      }

      const gx = sample(height, n, x + 1, y) - sample(height, n, x - 1, y);
      const gy = sample(height, n, x, y + 1) - sample(height, n, x, y - 1);
      const slope = Math.sqrt(gx * gx + gy * gy) * n * PEAK * 0.5;
      const bare = h > 0 ? Math.min(0.85, Math.max(0, (slope - (b === Biome.Alpine || b === Biome.Snow ? 0.55 : 0.85)) * 1.5)) : 0;
      r += (rock[0] - r) * bare;
      g += (rock[1] - g) * bare;
      bl += (rock[2] - bl) * bare;

      // Oclusión: los fondos de valle quedan algo más oscuros que las crestas.
      const cavity = Math.min(1.12, Math.max(0.72, 1 + (h - sample(blurred, n, x, y)) * 5));
      const light = (0.62 + 0.38 * sample(shadow, n, x, y)) * cavity;
      const grain = 1 + 0.09 * mottle(x * 0.35, y * 0.35) + 0.07 * (hash2(cell, 4) - 0.5);
      const f = h > 0 ? light * grain : 1;
      out[o] = r * f;
      out[o + 1] = g * f;
      out[o + 2] = bl * f;
    }
  }
  return out;
}

/** Sombra proyectada por el relieve: 1 al sol, 0 en sombra, con penumbra. */
function castShadows(height: Float32Array, n: number): Float32Array {
  const [sx, sy, sz] = SUN;
  const flat = Math.sqrt(sx * sx + sy * sy);
  const dx = sx / flat;
  const dy = sy / flat;
  const rise = sz / flat / (n * PEAK);
  const out = new Float32Array(n * n).fill(1);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      if (height[i] <= 0) continue;
      let lit = 1;
      for (let d = 2, step = 1.5; d < n / 4; d += step, step *= 1.06) {
        const ray = height[i] + rise * d;
        if (ray > 1) break;
        lit = Math.min(lit, 0.5 + ((ray - sample(height, n, x + dx * d, y + dy * d)) * 40) / Math.sqrt(d));
        if (lit <= 0) break;
      }
      out[i] = Math.max(0, lit);
    }
  }
  return boxBlur(boxBlur(out, n, 1, 1), n, 1, n);
}
