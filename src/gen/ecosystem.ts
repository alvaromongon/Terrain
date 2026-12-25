import { Biome, temperature } from './biomes';
import { computeDrainage, type Drainage } from './hydrology';
import { PEAK, type Island } from './island';
import { hash2 } from './random';
import { FLOOD_RARE, FLOOD_YEARLY } from './seasons';
import { fineAshAt, oldLavaAt } from './volcanoes';

/** Una celda del ecosistema son 2 × 2 de la malla base: unos 160 m. */
export const ECO_SCALE = 2;
/** Años que se dejan pasar antes de mostrar la isla, para que se asiente. */
const SETTLING = 150;

/** Lo que se le puede hacer a un terreno. */
export type Disturbance = 'fell' | 'burn';

/** Cómo ha ido un año en toda la isla. */
export interface Year {
  year: number;
  /** Lluvia respecto a un año normal. */
  rain: number;
  /** Parte de la tierra que ha ardido. */
  burnt: number;
  /** Medias de la tierra, de 0 a 1. */
  forest: number;
  grass: number;
  soil: number;
  /** Suelo que ha llegado al mar. */
  silt: number;
}

/** Lo que se cuenta fuera del simulador; todo por celda. */
export interface LifeState {
  forest: Float32Array<ArrayBuffer>;
  grass: Float32Array<ArrayBuffer>;
  soil: Float32Array<ArrayBuffer>;
  stream: Float32Array<ArrayBuffer>;
  /** 1 recién quemado; se borra en unos pocos años. */
  scorch: Float32Array<ArrayBuffer>;
}

const BARREN: ReadonlySet<number> = new Set([Biome.Ocean, Biome.Beach, Biome.Snow, Biome.Lava]);
const ramp = (from: number, to: number, v: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));

/**
 * El ecosistema de la isla, año a año. Pocas piezas que se influyen:
 *
 * - La cubierta vegetal ayuda a que la lluvia se infiltre; lo que se infiltra y no usan las
 *   plantas alimenta los ríos en la estación seca.
 * - Donde el suelo está desnudo, la lluvia que escurre lo arrastra ladera abajo hasta el mar.
 * - El suelo guarda la humedad de la que viven las plantas, y el bosque crea suelo.
 * - El bosque avanza desde donde ya lo hay; el pasto ocupa enseguida lo que queda libre.
 * - El pasto seco arde y se lleva por delante los árboles jóvenes; el bosque húmedo casi no arde.
 *
 * Mismo resultado en cualquier navegador: solo usa `+ - * /`, `Math.sqrt` y azar con semilla.
 */
export class Ecosystem {
  /** Lado de la malla, en celdas. */
  readonly size: number;
  year = 0;
  /** Por celda, de 0 a 1. */
  readonly soil: Float32Array;
  readonly forest: Float32Array;
  readonly grass: Float32Array;
  /** Agua que lleva cada celda en la estación seca, con todo lo que le llega de arriba. */
  readonly stream: Float32Array;
  /** Suelo que arrastra el agua que pasa por cada celda. */
  readonly silt: Float32Array;
  readonly scorch: Float32Array;
  /** Celdas donde puede vivir algo, para no recorrer el mar. */
  private readonly living: Int32Array;
  private readonly net: Drainage;
  private readonly seed: number;
  private readonly rain: Float32Array;
  private readonly slope: Float32Array;
  private readonly warmth: Float32Array;
  /** Lo que el volcán y las crecidas añaden al suelo. */
  private readonly rich: Float32Array;
  /** Humedad extra de las vegas. */
  private readonly damp: Float32Array;
  private readonly moisture: Float32Array;
  private readonly seeds: Float32Array;

  constructor(island: Island) {
    const n = island.size;
    const m = (this.size = n / ECO_SCALE);
    this.seed = island.seed + 301;
    const field = () => new Float32Array(m * m);
    this.soil = field();
    this.forest = field();
    this.grass = field();
    this.stream = field();
    this.silt = field();
    this.scorch = field();
    this.rain = field();
    this.slope = field();
    this.warmth = field();
    this.rich = field();
    this.damp = field();
    this.moisture = field();
    this.seeds = field();

    const height = field();
    const living: number[] = [];
    let mean = 0;
    let land = 0;
    for (let i = 0; i < m * m; i++) {
      const at = ((i / m) | 0) * ECO_SCALE * n + (i % m) * ECO_SCALE;
      height[i] = island.height[at];
      if (height[i] <= 0) continue;
      this.rain[i] = island.rain[at];
      mean += this.rain[i];
      land++;
    }
    mean /= land;
    this.net = computeDrainage(height, m, island.seed);
    for (let i = 0; i < m * m; i++) {
      if (height[i] <= 0) continue;
      const at = ((i / m) | 0) * ECO_SCALE * n + (i % m) * ECO_SCALE;
      this.rain[i] /= mean;
      const gx = height[i + 1] - height[i - 1];
      const gy = height[i + m] - height[i - m];
      this.slope[i] = Math.sqrt(gx * gx + gy * gy) * m * PEAK * 0.5;
      if (BARREN.has(island.biome[at])) continue;
      living.push(i);
      const [x, y] = [(i % m) / m, ((i / m) | 0) / m];
      const valley = 1 - ramp(FLOOD_YEARLY, FLOOD_RARE, island.flood[at]);
      this.warmth[i] = ramp(8, 18, temperature(height[i]));
      this.rich[i] = Math.max(oldLavaAt(island.volcanoes, x, y), 0.6 * fineAshAt(island.volcanoes, x, y), valley);
      this.damp[i] = 0.35 * valley;
      this.soil[i] = 1 - 0.9 * ramp(0.15, 1.2, this.slope[i]);
      this.forest[i] = ramp(0.4, 1, this.rain[i]) * this.warmth[i];
      this.grass[i] = 0.5;
    }
    this.living = Int32Array.from(living);
  }

  /** Prepara el ecosistema y devuelve cómo asentarlo, que lleva más tiempo y puede esperar. */
  static of(island: Island, settling = SETTLING): () => Ecosystem {
    const ecosystem = new Ecosystem(island);
    return () => {
      for (let k = 0; k < settling; k++) ecosystem.step();
      ecosystem.year = 0;
      ecosystem.scorch.fill(0);
      return ecosystem;
    };
  }

  /** Pasa un año. */
  step(): Year {
    this.year++;
    const rain = this.weather();
    this.flowWater(rain);
    const burnt = this.wildfires();
    this.grow();
    const { living, forest, grass, soil, silt, net } = this;
    let [f, g, s, lost] = [0, 0, 0, 0];
    for (const i of living) {
      f += forest[i];
      g += grass[i];
      s += soil[i];
    }
    for (let q = net.seaCount; q < net.order.length; q++) {
      const i = net.order[q];
      if (net.receiver[net.receiver[i]] === net.receiver[i]) lost += silt[i];
    }
    const count = living.length;
    return { year: this.year, rain, burnt: burnt / count, forest: f / count, grass: g / count, soil: s / count, silt: lost / count };
  }

  /** Copia del estado, para enseñarlo o compararlo. */
  state(): LifeState {
    const { forest, grass, soil, stream, scorch } = this;
    return { forest: forest.slice(), grass: grass.slice(), soil: soil.slice(), stream: stream.slice(), scorch: scorch.slice() } as LifeState;
  }

  /** Tala o quema un círculo; `x`, `y` y `radius` en celdas de la malla base. */
  disturb(kind: Disturbance, x: number, y: number, radius: number): void {
    const { size: m, forest, grass, soil } = this;
    const [cx, cy, r] = [x / ECO_SCALE, y / ECO_SCALE, radius / ECO_SCALE];
    for (const i of this.living) {
      const [dx, dy] = [(i % m) - cx, ((i / m) | 0) - cy];
      if (dx * dx + dy * dy > r * r) continue;
      forest[i] *= kind === 'fell' ? 0.03 : 0.12;
      if (kind === 'fell') continue;
      // El fuego se lleva también el pasto y la hojarasca que protegen el suelo.
      grass[i] = 0;
      soil[i] *= 0.95;
      this.scorch[i] = 1;
    }
  }

  /** Años corrientes, con alguno muy seco: lluvia respecto a la normal. */
  private weather(): number {
    const roll = hash2(this.year, this.seed);
    return roll < 0.07 ? 0.5 + roll : 0.82 + 0.36 * hash2(this.year, this.seed + 1);
  }

  /** Reparte la lluvia: lo que se infiltra, lo que escurre y el suelo que se lleva. */
  private flowWater(year: number): void {
    const { net, rain, soil, forest, grass, slope, damp, moisture, stream, silt } = this;
    stream.fill(0);
    silt.fill(0);
    // De arriba abajo: cada celda recibe todo lo suyo antes de pasarlo.
    for (let q = net.order.length - 1; q >= net.seaCount; q--) {
      const i = net.order[q];
      const fallen = rain[i] * year;
      const cover = Math.min(1, forest[i] + 0.55 * grass[i]);
      const soaked = fallen * (0.15 + 0.75 * cover * Math.min(1, soil[i] * 1.6));
      moisture[i] = fallen * (0.35 + 0.65 * Math.min(1, soil[i] * 1.6)) + damp[i];
      stream[i] += Math.max(0, soaked - 0.3 * forest[i] - 0.15 * grass[i]);
      const bare = 1 - 0.97 * cover;
      // Cuanto menos suelo queda, más abrigado está entre las rocas: nunca se va todo.
      const washed = Math.min(0.4, 0.4 * (fallen - soaked) * slope[i] * bare * bare) * soil[i] * soil[i];
      soil[i] -= washed;
      silt[i] += washed;
      const down = net.receiver[i];
      stream[down] += stream[i];
      silt[down] += silt[i];
    }
  }

  /** Rayos al azar que prenden donde hay algo seco. Devuelve las celdas quemadas. */
  private wildfires(): number {
    const { living, size: m, forest, grass, moisture, seed, year } = this;
    for (const i of living) this.scorch[i] *= 0.45;
    const strikes = Math.max(1, Math.round(living.length / 3000));
    const burning = new Uint8Array(m * m);
    const queue: number[] = [];
    const flammable = (i: number) => (1 - ramp(0.3, 1, moisture[i])) * Math.min(1, 1.6 * grass[i] + 0.5 * forest[i]);
    for (let k = 0; k < strikes; k++) {
      const i = living[Math.floor(hash2(year * 64 + k, seed + 2) * living.length)];
      if (!burning[i] && hash2(year * 64 + k, seed + 3) < flammable(i)) {
        burning[i] = 1;
        queue.push(i);
      }
    }
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      for (const j of [i - 1, i + 1, i - m, i + m]) {
        if (burning[j] || this.warmth[j] === 0) continue;
        if (hash2(j, seed + year * 7) > flammable(j) * 0.68) continue;
        burning[j] = 1;
        queue.push(j);
      }
    }
    for (const i of queue) {
      // Los árboles adultos resisten mejor que los jóvenes.
      forest[i] *= 0.3 + 0.4 * forest[i];
      grass[i] *= 0.15;
      this.scorch[i] = 1;
    }
    return queue.length;
  }

  private grow(): void {
    const { living, size: m, soil, forest, grass, moisture, warmth, rich, seeds } = this;
    for (const i of living) {
      seeds[i] = (forest[i] * 2 + forest[i - 1] + forest[i + 1] + forest[i - m] + forest[i + m]) / 6;
    }
    for (const i of living) {
      const depth = soil[i];
      const room = ramp(0.45, 0.95, moisture[i]) * ramp(0.12, 0.45, depth) * warmth[i];
      const f = forest[i];
      // Crece si caben más árboles y hay semillas; un año seco mata solo una parte.
      forest[i] = f < room ? f + (room - f) * (0.09 * seeds[i] + 0.003) : f + (room - f) * 0.08;
      const pasture = ramp(0.02, 0.3, moisture[i]) * ramp(0.02, 0.2, depth) * (1 - 0.9 * forest[i]) * (0.35 + 0.65 * warmth[i]);
      grass[i] += (pasture - grass[i]) * 0.5;
      soil[i] += 0.0016 * (1 + 2 * forest[i] + rich[i]) * (1 - depth);
    }
  }
}
