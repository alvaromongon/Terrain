import { Biome, temperature } from './biomes';
import { PEAK, type Island } from './island';
import { hash2 } from './random';
import { FLOOD_RARE, FLOOD_YEARLY } from './seasons';
import { fineAshAt, oldLavaAt } from './volcanoes';

/** Una celda del ecosistema son 2 × 2 de la malla base: unos 160 m. */
export const ECO_SCALE = 2;
/** Años que se dejan pasar antes de mostrar la isla, para que se asiente. */
const SETTLING = 150;
/** Últimos años del asentamiento, de los que sale lo que es normal en la isla. */
const NORMAL = 30;
/** Hasta dónde llega el barro desde la costa, en celdas del ecosistema. */
const COAST = 26;

/** Una crecida excepcional cada tantos años, de media. */
const GREAT_FLOOD_EVERY = 50;
/** Parte de los árboles que arranca una crecida excepcional junto al cauce; en su borde, ninguno. */
const UPROOTED = 0.55;
/** Lluvia por debajo de la cual el río no se desborda ese año. */
const FLOODING_RAIN = 0.65;

/** Suelo que la roca da en un año, en metros: cerca de una décima de milímetro. Lo perdido no vuelve a escala humana. */
const NEW_SOIL = 0.00004;
/** Mantillo que se repone cada año bajo las plantas: nueve décimas partes en unos 25 años. */
const HUMUS_GAIN = 0.09;
/** Coral que vuelve cada año, solo y con todos sus peces: con ellos, casi todo en década y media. */
const CORAL_GAIN = { alone: 0.05, fish: 0.14 };

/** Cada cuántos años, de media, golpea la isla un ciclón de los que dañan el bosque. */
export const CYCLONE_EVERY = 25;
/** Lo peor que hace el viento más fuerte en lo más expuesto: árboles muertos, y partidos que rebrotan. */
const GALE = { killed: 0.2, snapped: 0.75 };
/**
 * El Niño llega una vez en cada tramo de estos años, unos flojos y otros fuertes. `drought`: lluvia que quita
 * el más fuerte. `bleaching`: fuerza a partir de la que el agua caliente blanquea coral: sin el
 * calentamiento de hoy, una vez por siglo o menos.
 */
const NINO = { every: 5, drought: 0.42, bleaching: 0.97 };
/** Lluvia por debajo de la que un año es muy seco: el bosque arde. */
export const VERY_DRY = 0.7;
/** Deslizamientos: parte de lo más empinado que se suelta en un gran temporal, y cuántas veces más sin raíces. */
const SLIDE = { chance: 0.05, rootless: 4.5 };

/** Lo que se le puede hacer a un terreno. */
export type Disturbance = 'fell' | 'burn';

/** Cómo ha ido un año en toda la isla. */
export interface Year {
  year: number;
  /** Lluvia respecto a un año normal. */
  rain: number;
  /** Si ha habido una crecida excepcional. */
  greatFlood: boolean;
  /** Cómo está el Pacífico: hacia 1, El Niño; por debajo de 0, La Niña. */
  nino: number;
  /** Fuerza del ciclón que ha golpeado la isla, hasta 1; 0 si no ha habido. */
  cyclone: number;
  /** Parte de la tierra que se ha deslizado ladera abajo. */
  slid: number;
  /** Parte de la tierra que ha ardido. */
  burnt: number;
  /** Medias de la tierra, de 0 a 1. */
  forest: number;
  grass: number;
  soil: number;
  /** Suelo que ha llegado al mar. */
  silt: number;
  /** Coral vivo. */
  coral: number;
}

/** Lo que se cuenta fuera del simulador, por celda del ecosistema salvo que se diga otra cosa. */
export interface LifeState {
  forest: Float32Array<ArrayBuffer>;
  grass: Float32Array<ArrayBuffer>;
  /** Profundidad del suelo: 1 es un metro. */
  soil: Float32Array<ArrayBuffer>;
  /** Mantillo: hojarasca y materia orgánica que alimentan a las plantas y hacen de esponja. */
  humus: Float32Array<ArrayBuffer>;
  /** Agua en la estación seca, por celda de la malla base. */
  stream: Float32Array<ArrayBuffer>;
  /** Barro que arrastra el agua, por celda de la malla base. */
  silt: Float32Array<ArrayBuffer>;
  /** Barro en el mar. */
  mud: Float32Array<ArrayBuffer>;
  /** Coral vivo, de 0 a 1; donde nunca lo hubo, 1. */
  coral: Float32Array<ArrayBuffer>;
  /** 1 recién quemado; se borra en unos pocos años. */
  scorch: Float32Array<ArrayBuffer>;
  /** Ceniza que abona la tierra. */
  ash: Float32Array<ArrayBuffer>;
  /** Limo fértil de la última crecida excepcional, de 0 a 1. */
  loam: Float32Array<ArrayBuffer>;
  /** Parte de los árboles que ha partido un ciclón, mientras rebrotan; en el arrecife, coral que ha roto. */
  broken: Float32Array<ArrayBuffer>;
  /** Parte del coral que blanqueó el agua caliente, mientras vuelve. */
  bleached: Float32Array<ArrayBuffer>;
  /** Parte de la celda que se deslizó; se borra en unos años. */
  scar: Float32Array<ArrayBuffer>;
  /** Aves del bosque, de 0 a 1. */
  birds: Float32Array<ArrayBuffer>;
  /** Semillas que traen, de 0 a 1. */
  sown: Float32Array<ArrayBuffer>;
  /** Parte del bosque que son árboles de selva vieja; el resto son pioneros. */
  elders: Float32Array<ArrayBuffer>;
  /** Murciélagos de la fruta, de 0 a 1. */
  bats: Float32Array<ArrayBuffer>;
  /** Semillas que traen ellos, de 0 a 1. */
  carried: Float32Array<ArrayBuffer>;
  /** Aves marinas que anidan en la costa, de 0 a 1. */
  seabirds: Float32Array<ArrayBuffer>;
  /** Abono que dejan, en tierra y en el mar, de 0 a 1. */
  guano: Float32Array<ArrayBuffer>;
  /** Manglar que hay, de 0 a 1; donde nunca lo hubo, 0. */
  mangrove: Float32Array<ArrayBuffer>;
  /** Lo que aporta el manglar cercano a la cría de peces, de 0 a 1. */
  nursery: Float32Array<ArrayBuffer>;
  /** Cangrejos de tierra, de 0 a 1. */
  crabs: Float32Array<ArrayBuffer>;
  /** Peces del arrecife, de 0 a 1; fuera de él, 0. */
  fish: Float32Array<ArrayBuffer>;
  /** Algas que tapan el coral muerto, de 0 a 1. */
  algae: Float32Array<ArrayBuffer>;
  /** Tiburones, meros y jureles: los depredadores del arrecife, de 0 a 1. */
  sharks: Float32Array<ArrayBuffer>;
  /** Rapaces, de 0 a 1. */
  raptors: Float32Array<ArrayBuffer>;
}

/** Temporales que se piden a mano. */
export interface Asked {
  greatFlood?: boolean;
  cyclone?: boolean;
  nino?: boolean;
}

/** Barro de más, sobre el habitual, con el que no sobrevive el coral. */
const MUD_LETHAL = 0.03;
/** Barro habitual con el que nunca llega a haber coral: el de las desembocaduras. */
const MUD_USUAL = 0.02;

/** Parte del combustible que falta y se acumula cada año. */
const FUEL_GAIN = 0.03;

/**
 * Parte del bosque que sobrevive a un fuego. Los árboles de sabana tienen la corteza gruesa y casi
 * todos rebrotan; los del bosque cerrado, fina, porque allí casi nunca arde.
 */
export const fireSurvival = (forest: number) => 0.75 - 0.6 * forest;

/** Barro de más con el que se va el último pez: antes de que muera el coral. */
const MUD_FISH = 0.02;
/** Parte de los pioneros que da paso cada año a árboles de selva vieja, si llegan sus semillas: más de un siglo en total. */
const SUCCESSION = 0.022;
/** Barro de un río que se queda entre las raíces de un manglar denso; en Palaos, del 30 al 60 %. */
const TRAPPED = 0.45;
/** Peces de más en un arrecife junto a un gran manglar, donde se crían los jóvenes. */
const NURSERY = 0.2;
/** Celdas a las que se nota el manglar por pasada: en el barro que pasa y en los peces que cría. */
const ROOTS_REACH = 2;
const NURSERY_REACH = 6;
/** Lo que frenan los cangrejos la vuelta del bosque, al comerse los brotes, y la hojarasca que entierran. */
const CRABS = { eaten: 0.25, buried: 0.5 };
/** Hasta dónde vuela un murciélago de la fruta en una noche, en celdas y por pasada: varios kilómetros. */
const NIGHT_FLIGHT = 14;
/** Hasta dónde llega el abono de una colonia de aves marinas, en celdas y por pasada. */
const GUANO_REACH = 4;
/** Hasta dónde lleva un ave las semillas, en celdas y por pasada: en dos, casi 1 km. */
const FLIGHT = 3;

/** De abono repartido a abono que se nota: en plena colonia, 1. */
const GUANO = 8;
/** Peces que da un arrecife sano: con abono de aves marinas, casi la mitad más que sin él. */
const plenty = (guano: number, nursery: number) => Math.min(1, (0.68 + 0.32 * guano) * (1 + NURSERY * nursery));

/** Peces con los que apenas quedan algas, y lo que unas algas espesas frenan al coral nuevo. */
const GRAZED = { from: 0.03, enough: 0.35 };
const SMOTHER = 0.5;
/** Hasta dónde busca comida un depredador, en celdas y por pasada. */
const HUNT = { sharks: 5, raptors: 10 };
/** Parte de sus presas habituales con la que se va el último depredador, y con la que caben todos. */
const HUNGER = { none: 0.25, all: 0.95 };
/** Peces pequeños de más cuando faltan los depredadores. */
const UNHUNTED = 0.08;

const MAX_UNDO = 12;
const BARREN: ReadonlySet<number> = new Set([Biome.Ocean, Biome.Beach, Biome.Snow, Biome.Lava]);
const ramp = (from: number, to: number, v: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));

/**
 * El ecosistema de la isla, año a año. Pocas piezas que se influyen:
 *
 * - El mantillo hace de esponja: la lluvia se infiltra, y lo que no beben las plantas alimenta los
 *   ríos en la estación seca. Sin árboles que beban baja más agua; sin mantillo, mucha menos.
 * - Las plantas hacen mantillo en unas décadas; la roca tarda milenios en hacer suelo.
 * - Donde el suelo está desnudo, la lluvia que escurre lo arrastra ladera abajo hasta el mar.
 * - El suelo guarda la humedad de la que viven las plantas.
 * - El bosque avanza desde donde ya lo hay; el pasto ocupa enseguida lo que queda libre.
 * - Lo que rebrota en un claro son pioneros: crecen deprisa y el viento los tumba con facilidad. A su
 *   sombra vuelven, en más de un siglo, los árboles de selva vieja, si algún animal trae sus semillas.
 * - El barro que llega al mar enturbia la laguna y ahoga el coral, que tarda una o dos décadas en volver.
 * - Las aves viven del bosque y llevan sus semillas a los claros cercanos.
 * - Los murciélagos de la fruta vuelan mucho más lejos y siembran los claros grandes. Tienen pocas
 *   crías: tras un ciclón tardan décadas en volver a ser muchos.
 * - Las aves marinas pescan mar adentro y anidan en las laderas de la costa. Su guano abona la
 *   tierra y la laguna: donde lo hay, el coral crece antes y viven más peces.
 * - El manglar vive en la orilla en calma. Sus raíces frenan el barro de los ríos y esconden a los peces
 *   jóvenes; el viento lo castiga, pero sus semillas flotan y vuelve en una o dos décadas.
 * - Los cangrejos de tierra viven bajo los árboles, cerca del mar, donde crían. Entierran la hojarasca,
 *   que ya no arde, y se comen los brotes: allí el bosque vuelve algo más despacio.
 * - Los peces viven del coral y del agua clara. Donde muere el coral crecen algas, que no dejan sitio al
 *   nuevo; los peces se las comen.
 * - Arriba de la cadena, los tiburones viven de los peces y las rapaces, de aves y murciélagos. Son pocos y crían
 *   despacio: si faltan presas caen más que ellas y son los últimos en volver.
 * - La crecida de cada año deja limo en las vegas. Muy de vez en cuando, una excepcional cubre también
 *   lo que las rodea: arranca árboles, lleva barro a la laguna y deja un limo que abona unos años.
 * - Un ciclón mata pocos árboles y parte muchos, sobre todo en las laderas que miran al viento, y
 *   rompe el coral de los arrecifes abiertos. Deja leña en el suelo y a las aves sin copas.
 * - Cada pocos años, El Niño trae menos lluvia; el más fuerte, sequía, incendios y agua tan caliente
 *   que blanquea coral. Después suele venir La Niña, lluviosa.
 * - Los grandes temporales sueltan laderas empinadas, más cuantas menos raíces las sujetan. Las raíces
 *   de un bosque talado aún aguantan unos años.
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
  readonly humus: Float32Array;
  readonly broken: Float32Array;
  readonly scar: Float32Array;
  readonly elders: Float32Array;
  readonly bats: Float32Array;
  readonly carried: Float32Array;
  readonly seabirds: Float32Array;
  readonly guano: Float32Array;
  readonly mangrove: Float32Array;
  readonly nursery: Float32Array;
  readonly crabs: Float32Array;
  /** Celdas de manglar. */
  private readonly tidal: Int32Array;
  /** Manglar denso alrededor, que frena el barro que pasa. */
  private readonly fringe: Float32Array;
  /** Lo cerca que queda el mar, para los cangrejos. */
  private readonly shore: Float32Array;
  /** Lo buena que es la costa para anidar. */
  private readonly ledge: Float32Array;
  readonly bleached: Float32Array;
  private nino = 0;
  readonly forest: Float32Array;
  readonly grass: Float32Array;
  /** Agua que lleva cada celda de la malla base en la estación seca, con todo lo que le llega de arriba. */
  readonly stream: Float32Array;
  /** Suelo que arrastra el agua que pasa por cada celda de la malla base. */
  readonly silt: Float32Array;
  readonly mud: Float32Array;
  readonly coral: Float32Array;
  readonly birds: Float32Array;
  readonly sown: Float32Array;
  readonly fish: Float32Array;
  readonly algae: Float32Array;
  readonly sharks: Float32Array;
  readonly raptors: Float32Array;
  /** Presas que hay alrededor en una isla sana, y depredadores que caben con ellas. */
  private readonly pantry: Record<'sharks' | 'raptors', { usual: Float32Array; room: Float32Array }>;
  private readonly prey: Float32Array;
  /** Lo habitual en la isla: contra eso se mide lo que cambia. */
  private readonly normal: { stream: Float32Array; silt: Float32Array; mud: Float32Array };
  /** Agua que guarda el subsuelo y suelta poco a poco. */
  private readonly aquifer: Float32Array;
  /** Suelo arrastrado este año en cada celda. */
  private readonly washed: Float32Array;
  private readonly undoable: Float32Array[][] = [];
  /** Ceniza de lo quemado: abona unos pocos años y se la llevan la lluvia y las plantas. */
  readonly ash: Float32Array;
  /** Hierba y ramas secas acumuladas, de 0 a 1: lo que arde. Un fuego lo gasta y tarda décadas en juntarse otra vez. */
  private readonly fuel: Float32Array;
  /** Suelo arrancado que sigue en barrancos y cauces: tarda años en salir al mar. */
  private readonly loose: Float32Array;
  readonly scorch: Float32Array;
  /** Limo de la última crecida excepcional: abona mientras dura. */
  readonly loam: Float32Array;
  /** Mientras la isla se asienta no hay crecidas excepcionales: falsearían lo que es normal. */
  private settled = false;
  /** Celdas donde puede vivir algo, para no recorrer el mar. */
  private readonly living: Int32Array;
  /** Toda la tierra, también la nieve y la lava: ahí no crece nada, pero llueve. */
  private readonly land: Int32Array;
  /** Red de ríos de la malla base, de las cumbres al mar: es la misma que se dibuja. */
  private readonly receiver: Int32Array;
  private readonly downhill: Int32Array;
  /** Mar cercano a la costa, y dónde hay coral. */
  private readonly shallows: Int32Array;
  private reefs: Int32Array;
  /** Última celda de tierra de cada desembocadura, y celda de mar donde suelta el barro. */
  private readonly lastCells: Int32Array;
  private readonly mouths: Int32Array;
  private readonly swell: Float32Array;
  private readonly seed: number;
  private readonly rain: Float32Array;
  private readonly slope: Float32Array;
  /** Hacia dónde sube la ladera. */
  private readonly uphill: { x: Float32Array; y: Float32Array };
  /** Raíces que sujetan la tierra: siguen al bosque con unos años de retraso. */
  private readonly roots: Float32Array;
  private readonly warmth: Float32Array;
  /** Lo que el volcán añade al suelo. */
  private readonly rich: Float32Array;
  /** Vegas: 1 donde el río deja limo cada año, y menos hasta donde llega la crecida excepcional. */
  private readonly valley: Float32Array;
  /** Fuerza de una crecida excepcional: 1 en el cauce y 0 donde ya no llega. */
  private readonly torrent: Float32Array;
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
    this.humus = field();
    this.broken = field();
    this.scar = field();
    this.bleached = field();
    this.elders = field();
    this.bats = field();
    this.carried = field();
    this.seabirds = field();
    this.guano = field();
    this.mangrove = field();
    this.nursery = field();
    this.crabs = field();
    this.fringe = field();
    this.shore = field();
    this.ledge = field();
    this.uphill = { x: field(), y: field() };
    this.roots = field();
    this.forest = field();
    this.grass = field();
    this.stream = new Float32Array(n * n);
    this.silt = new Float32Array(n * n);
    this.mud = field();
    this.coral = field().fill(1);
    this.birds = field();
    this.sown = field();
    this.fish = field();
    this.algae = field();
    this.sharks = field();
    this.raptors = field();
    this.pantry = { sharks: { usual: field(), room: field() }, raptors: { usual: field(), room: field() } };
    this.prey = field();
    this.normal = { stream: new Float32Array(n * n), silt: new Float32Array(n * n), mud: field() };
    this.aquifer = field();
    this.washed = field();
    this.loose = field();
    this.fuel = field();
    this.ash = field();
    this.swell = field();
    this.scorch = field();
    this.rain = field();
    this.slope = field();
    this.warmth = field();
    this.rich = field();
    this.valley = field();
    this.torrent = field();
    this.loam = field();
    this.damp = field();
    this.moisture = field();
    this.seeds = field();

    const height = field();
    const living: number[] = [];
    const land: number[] = [];
    const tidal: number[] = [];
    let mean = 0;
    for (let i = 0; i < m * m; i++) {
      const at = ((i / m) | 0) * ECO_SCALE * n + (i % m) * ECO_SCALE;
      height[i] = island.height[at];
      this.swell[i] = island.swell[at];
      if (height[i] <= 0) continue;
      this.rain[i] = island.rain[at];
      mean += this.rain[i];
      land.push(i);
    }
    mean /= land.length;
    this.land = Int32Array.from(land);
    this.receiver = island.receiver.slice();
    this.downhill = downhillOrder(island);
    this.shallows = nearCoast(height, m);
    this.lastCells = this.downhill.filter((i) => this.receiver[this.receiver[i]] === this.receiver[i]);
    this.mouths = this.lastCells.map((i) => {
      const sea = this.receiver[i];
      return closest(this.shallows, m, ((sea % n) / ECO_SCALE) | 0, (((sea / n) | 0) / ECO_SCALE) | 0);
    });
    this.reefs = this.shallows.filter((i) => island.reef[((i / m) | 0) * ECO_SCALE * n + (i % m) * ECO_SCALE] > 0.2);
    for (let i = 0; i < m * m; i++) {
      if (height[i] <= 0) continue;
      const at = ((i / m) | 0) * ECO_SCALE * n + (i % m) * ECO_SCALE;
      this.rain[i] /= mean;
      const gx = height[i + 1] - height[i - 1];
      const gy = height[i + m] - height[i - m];
      this.uphill.x[i] = gx * m * PEAK * 0.5;
      this.uphill.y[i] = gy * m * PEAK * 0.5;
      this.slope[i] = Math.sqrt(gx * gx + gy * gy) * m * PEAK * 0.5;
      const swamp = [at, at + 1, at + n, at + n + 1].some((j) => island.biome[j] === Biome.Mangrove);
      if (BARREN.has(island.biome[at]) && !swamp) continue;
      living.push(i);
      const [x, y] = [(i % m) / m, ((i / m) | 0) / m];
      const valley = (this.valley[i] = 1 - ramp(FLOOD_YEARLY, FLOOD_RARE, island.flood[at]));
      this.torrent[i] = 1 - ramp(0, FLOOD_RARE, island.flood[at]);
      this.warmth[i] = ramp(8, 18, temperature(height[i]));
      this.rich[i] = Math.max(oldLavaAt(island.volcanoes, x, y), 0.6 * fineAshAt(island.volcanoes, x, y));
      this.damp[i] = 0.35 * valley;
      this.soil[i] = 1 - 0.9 * ramp(0.15, 1.2, this.slope[i]);
      this.forest[i] = ramp(0.18, 0.55, this.rain[i]) * this.warmth[i];
      this.roots[i] = this.forest[i];
      this.elders[i] = 1;
      this.grass[i] = 0.5;
      this.humus[i] = 0.8;
      if (swamp) {
        tidal.push(i);
        // La marea lo riega: ni le falta agua ni arde.
        this.damp[i] = 1;
        this.soil[i] = this.forest[i] = this.roots[i] = this.mangrove[i] = 1;
        this.grass[i] = 0;
      }
      this.birds[i] = this.forest[i];
    }
    this.tidal = Int32Array.from(tidal);
    this.living = Int32Array.from(living);
    // Anidan cerca del mar, sobre todo donde la ladera cae empinada: desde ahí despegan mejor.
    const sea = height.map((h) => Number(h <= 0));
    const shore = sea.slice();
    blur(shore, m, 6);
    blur(sea, m, 3);
    for (const i of living) {
      this.ledge[i] = ramp(0.05, 0.3, sea[i]) * (0.1 + 0.9 * ramp(0.04, 0.16, this.slope[i]));
      this.seabirds[i] = this.ledge[i];
      this.bats[i] = this.forest[i];
      this.shore[i] = ramp(0.02, 0.4, shore[i]);
      this.crabs[i] = this.shore[i] * this.forest[i];
    }
  }

  /** Prepara el ecosistema y devuelve cómo asentarlo, que lleva más tiempo y puede esperar. */
  static of(island: Island, settling = SETTLING): () => Ecosystem {
    const ecosystem = new Ecosystem(island);
    return () => {
      const { normal } = ecosystem;
      for (let k = 0; k < settling; k++) {
        // Lo que baja por los ríos solo hace falta para saber qué es normal.
        ecosystem.step(k >= settling - NORMAL - 5);
        if (k < settling - NORMAL) continue;
        for (const name of ['stream', 'silt', 'mud'] as const) {
          const now = ecosystem[name];
          for (let i = 0; i < now.length; i++) normal[name][i] += now[i] / NORMAL;
        }
      }
      // Hasta aquí el coral no contaba: el que hay es el que tolera el barro de siempre.
      ecosystem.reefs = ecosystem.reefs.filter((i) => normal.mud[i] < MUD_USUAL);
      ecosystem.coral.fill(1);
      ecosystem.fish.fill(0);
      for (const i of ecosystem.reefs) ecosystem.fish[i] = plenty(ecosystem.guano[i], ecosystem.nursery[i]);
      ecosystem.stockPredators();
      ecosystem.stream.set(normal.stream);
      ecosystem.silt.set(normal.silt);
      ecosystem.mud.set(normal.mud);
      ecosystem.year = 0;
      ecosystem.scorch.fill(0);
      ecosystem.scar.fill(0);
      ecosystem.bleached.fill(0);
      ecosystem.ash.fill(0);
      ecosystem.settled = true;
      return ecosystem;
    };
  }

  /** Pasa un año. `asked` trae una crecida excepcional o un ciclón sin esperar a que toquen. */
  step(downstream = true, asked: Asked = {}): Year {
    this.year++;
    this.undoable.length = 0;
    const greatFlood = asked.greatFlood || (this.settled && hash2(this.year, this.seed + 5) * GREAT_FLOOD_EVERY < 1);
    // Hace falta un año de mucha lluvia para que el río se salga tanto.
    const nino = (this.nino = this.pacific(asked.nino));
    const cyclone = this.cyclone(asked.cyclone);
    const rain = greatFlood ? 1.3 : this.weather() + (cyclone > 0 ? 0.2 : 0);
    this.spreadMangrove();
    this.flowWater(rain);
    const slid = this.landslides(greatFlood ? 1 : cyclone > 0 ? 0.4 + 0.6 * cyclone : rain > 1.1 ? 0.1 : 0);
    this.gale(cyclone);
    this.bleach(nino);
    if (downstream) {
      this.runRivers(greatFlood);
      this.muddySea();
      if (this.settled) this.hunt('sharks');
    }
    this.leaveSilt(rain, greatFlood);
    const burnt = this.wildfires(rain);
    this.flyBirds();
    this.flyBats();
    this.nestSeabirds(nino);
    if (this.settled) this.hunt('raptors');
    this.crawl();
    this.grow();
    const { living, forest, grass, soil, washed, coral, reefs } = this;
    let [f, g, s, lost, alive] = [0, 0, 0, 0, 0];
    for (const i of living) {
      f += forest[i];
      g += grass[i];
      s += soil[i];
    }
    for (const i of this.land) lost += washed[i];
    for (const i of reefs) alive += coral[i];
    const count = living.length;
    return { year: this.year, rain, greatFlood, nino, cyclone, slid: slid / count, burnt: burnt / count, forest: f / count, grass: g / count, soil: s / count, silt: lost / count, coral: reefs.length ? alive / reefs.length : 1 };
  }

  /** Copia del estado, para enseñarlo o compararlo. */
  state(): LifeState {
    const { forest, grass, soil, scorch, ash, stream, silt, mud, coral, birds, sown, fish, loam, humus, broken, scar, bleached, elders, bats, carried, seabirds, guano, mangrove, nursery, crabs, algae, sharks, raptors } = this;
    return {
      forest: forest.slice(), grass: grass.slice(), soil: soil.slice(), scorch: scorch.slice(), ash: ash.slice(),
      stream: stream.slice(), silt: silt.slice(), mud: mud.slice(), coral: coral.slice(),
      birds: birds.slice(), sown: sown.slice(), fish: fish.slice(), loam: loam.slice(), humus: humus.slice(), broken: broken.slice(), scar: scar.slice(), bleached: bleached.slice(), elders: elders.slice(), bats: bats.slice(), carried: carried.slice(), seabirds: seabirds.slice(), guano: guano.slice(), mangrove: mangrove.slice(), nursery: nursery.slice(), crabs: crabs.slice(),
      algae: algae.slice(), sharks: sharks.slice(), raptors: raptors.slice(),
    } as LifeState;
  }

  /** Tala o quema un círculo; `x`, `y` y `radius` en celdas de la malla base. */
  disturb(kind: Disturbance, x: number, y: number, radius: number): void {
    this.undoable.push(this.fragile().map((field) => field.slice()));
    if (this.undoable.length > MAX_UNDO) this.undoable.shift();
    const { size: m, forest } = this;
    const [cx, cy, r] = [x / ECO_SCALE, y / ECO_SCALE, radius / ECO_SCALE];
    for (const i of this.living) {
      const [dx, dy] = [(i % m) - cx, ((i / m) | 0) - cy];
      if (dx * dx + dy * dy > r * r) continue;
      const before = forest[i];
      if (kind === 'fell') forest[i] *= 0.03;
      else this.burn(i);
      // Las aves se van en cuanto cae el árbol.
      if (before > 0) for (const animals of [this.birds, this.bats]) animals[i] *= forest[i] / before;
      if (kind === 'burn') this.seabirds[i] *= 0.3;
      if (kind === 'burn') this.crabs[i] *= 0.4;
    }
  }

  /** Cuántas alteraciones se pueden deshacer: las hechas desde el último año. */
  get undos(): number {
    return this.undoable.length;
  }

  /** Deshace la última alteración. Una vez pasa el año, ya no tiene vuelta. */
  undo(): void {
    const saved = this.undoable.pop();
    if (saved) this.fragile().forEach((field, k) => field.set(saved[k]));
  }

  /** Lo que cambia al talar o quemar. */
  private fragile(): Float32Array[] {
    return [this.forest, this.grass, this.humus, this.ash, this.fuel, this.scorch, this.birds, this.bats, this.seabirds, this.crabs];
  }

  /** Arde una celda. Deja ceniza que abona, pero se lleva mantillo; el suelo lo arrastra después la lluvia. */
  private burn(i: number): void {
    const { forest, grass, humus, fuel, ash, scorch } = this;
    const before = forest[i];
    forest[i] *= fireSurvival(before);
    // Abona lo que había para arder: quemar otra vez enseguida apenas deja ceniza.
    ash[i] = Math.min(1, ash[i] + 0.7 * fuel[i] + 0.6 * (before - forest[i]));
    grass[i] *= 0.1;
    humus[i] *= 0.8;
    fuel[i] = 0;
    scorch[i] = 1;
  }

  /** El Niño y La Niña de este año, de -1 a 1. */
  private pacific(asked = false): number {
    if (asked) return 1;
    const { year, seed, nino } = this;
    const span = Math.floor(year / NINO.every);
    if (year - span * NINO.every === Math.floor(hash2(span, seed + 14) * NINO.every)) {
      return 0.3 + 0.7 * hash2(span, seed + 15);
    }
    // Tras uno fuerte, el Pacífico se pasa al otro lado.
    return nino > 0.55 ? -0.6 * nino : 0;
  }

  /** Lluvia del año respecto a la normal: algo de azar y lo que diga el Pacífico. */
  private weather(): number {
    const { nino } = this;
    const usual = 0.86 + 0.3 * hash2(this.year, this.seed + 1);
    return usual - (nino > 0 ? NINO.drought * nino * nino : 0.3 * nino);
  }

  /** El agua muy caliente blanquea el coral, sobre todo en la laguna, donde apenas se renueva. */
  private bleach(nino: number): void {
    const { reefs, coral, swell, bleached } = this;
    const heat = ramp(NINO.bleaching, 1, nino);
    for (const i of reefs) {
      const lost = heat * (0.4 - 0.25 * swell[i]);
      coral[i] *= 1 - lost;
      bleached[i] = Math.max(0.9 * bleached[i], lost);
    }
  }

  /** Reparte la lluvia: lo que se infiltra, lo que escurre y el suelo que se lleva. */
  /** Fuerza del ciclón de este año, o 0. Casi todos son de los menos fuertes. */
  private cyclone(asked = false): number {
    const { year, seed } = this;
    const force = hash2(year, seed + 7);
    if (asked) return 0.7 + 0.3 * force;
    return this.settled && hash2(year, seed + 6) * CYCLONE_EVERY < 1 + 0.3 * this.nino ? 0.4 + 0.6 * force * force : 0;
  }

  /** El viento del ciclón: qué árboles parte y qué coral rompe su oleaje. */
  private gale(cyclone: number): void {
    const { living, reefs, size: m, forest, broken, fuel, coral, swell, uphill, elders, mangrove, year, seed } = this;
    for (const i of living) broken[i] *= 0.55;
    for (const i of reefs) broken[i] *= 0.9;
    if (cyclone === 0) return;
    const [a, b] = [hash2(year, seed + 8) - 0.5, hash2(year, seed + 9) - 0.5];
    const length = Math.sqrt(a * a + b * b) + 1e-6;
    const [wx, wy] = [a / length, b / length];
    for (const i of living) {
      // Donde la ladera sube con el viento, pega de lleno; detrás del monte, poco.
      const open = cyclone * Math.min(1, Math.max(0.15, 0.55 + 1.2 * (uphill.x[i] * wx + uphill.y[i] * wy)));
      // La madera blanda de los pioneros aguanta peor, y el manglar, en primera línea, aún peor.
      forest[i] *= 1 - GALE.killed * open * (mangrove[i] > 0 ? 2.6 : 1.7 - 0.8 * elders[i]);
      broken[i] = Math.max(broken[i], GALE.snapped * open * Math.min(1, 2 * forest[i]));
      fuel[i] += (1 - fuel[i]) * 0.4 * broken[i];
    }
    for (const i of reefs) {
      const [x, y] = [(i % m) - m / 2, ((i / m) | 0) - m / 2];
      const windward = 0.5 - (0.5 * (x * wx + y * wy)) / Math.sqrt(x * x + y * y + 1);
      const lost = cyclone * (0.35 + 0.65 * swell[i]) * (0.4 + 0.6 * windward);
      coral[i] *= 1 - lost;
      broken[i] = Math.max(broken[i], lost);
    }
  }

  /** Laderas que se sueltan en un temporal, de 0 a 1. Devuelve cuántas celdas de tierra suman. */
  private landslides(storm: number): number {
    const { living, slope, rain, soil, humus, forest, grass, scar, roots, loose, seed, year } = this;
    let slid = 0;
    for (const i of living) {
      // La hierba la cubre en un par de años.
      scar[i] *= 0.55;
      roots[i] += (forest[i] - roots[i]) * (forest[i] < roots[i] ? 0.3 : 0.1);
      if (storm === 0 || slope[i] < 0.25) continue;
      const chance = SLIDE.chance * storm * ramp(0.25, 0.9, slope[i]) * Math.min(1.5, rain[i]) * (1 + SLIDE.rootless * (1 - roots[i])) * soil[i];
      if (hash2(i, seed + 11 + year * 13) >= chance) continue;
      const part = 0.25 + 0.45 * hash2(i, seed + 12 + year * 13);
      forest[i] *= 1 - part;
      grass[i] *= 1 - part;
      humus[i] *= 1 - part;
      soil[i] *= 1 - 0.6 * part;
      // Buena parte de lo que cae no llega al río: se queda al pie de la ladera.
      loose[i] += 0.5 * part;
      scar[i] = Math.max(scar[i], part);
      slid += part;
    }
    return slid;
  }

  private flowWater(year: number): void {
    const { rain, soil, humus, forest, grass, slope, damp, moisture, aquifer, washed } = this;
    for (const i of this.land) {
      const fallen = rain[i] * year;
      // La hierba protege del golpe de la lluvia casi tanto como los árboles.
      const cover = Math.min(1, forest[i] + 0.95 * grass[i]);
      const soaked = fallen * (0.15 + 0.75 * humus[i] * (0.85 + 0.15 * cover) * Math.min(1, soil[i] * 1.6));
      moisture[i] = fallen * (0.35 + 0.65 * Math.min(1, soil[i] * 1.6)) + damp[i];
      aquifer[i] = aquifer[i] * 0.65 + Math.max(0, soaked - 0.3 * forest[i] - 0.15 * grass[i]);
      const bare = 1 - 0.97 * cover;
      // Cuanto menos suelo queda, más abrigado está entre las rocas: nunca se va todo.
      washed[i] = Math.min(0.4, 0.2 * (fallen - soaked) * slope[i] * bare * bare) * soil[i] * soil[i];
      soil[i] -= washed[i];
      // Lo primero que se va es la capa de arriba, que es la buena.
      humus[i] *= 1 - Math.min(0.9, 8 * washed[i]);
      // En pendiente, el primer aguacero se lleva la ceniza.
      this.ash[i] *= 1 - Math.min(0.9, 8 * washed[i]);
      this.loose[i] = this.loose[i] * 0.72 + 2 * washed[i];
    }
  }

  /** Lleva agua y barro aguas abajo por los ríos de la isla: cada celda recibe todo lo suyo antes de pasarlo. */
  private runRivers(greatFlood: boolean): void {
    const { size: m, stream, silt, aquifer, loose, receiver, downhill } = this;
    const n = m * ECO_SCALE;
    const part = 1 / (ECO_SCALE * ECO_SCALE);
    stream.fill(0);
    silt.fill(0);
    // Una gran crecida limpia los cauces: sale de golpe el barro de varios años.
    const flushed = greatFlood ? 0.7 : 0.28;
    for (const i of downhill) {
      const at = ((((i / n) | 0) / ECO_SCALE) | 0) * m + (((i % n) / ECO_SCALE) | 0);
      stream[i] += aquifer[at] * 0.35 * part;
      silt[i] += loose[at] * flushed * part;
      stream[receiver[i]] += stream[i];
      silt[receiver[i]] += silt[i];
    }
    if (greatFlood) for (const i of this.land) loose[i] *= (1 - flushed) / 0.72;
  }

  /** El río se desborda y deja limo; si es una crecida excepcional, también arranca árboles. */
  private leaveSilt(rain: number, greatFlood: boolean): void {
    const { living, soil, humus, forest, grass, valley, torrent, loam } = this;
    const yearly = rain > FLOODING_RAIN ? 0.0016 : 0;
    for (const i of living) {
      loam[i] *= 0.85;
      if (valley[i] === 0) continue;
      soil[i] += yearly * valley[i] * (1 - soil[i]);
      if (!greatFlood) continue;
      forest[i] *= 1 - UPROOTED * torrent[i];
      // La hierba queda enterrada y vuelve al año siguiente.
      grass[i] *= 1 - 0.7 * valley[i];
      soil[i] += 0.15 * valley[i] * (1 - soil[i]);
      humus[i] += 0.3 * valley[i] * (1 - humus[i]);
      loam[i] = Math.max(loam[i], valley[i]);
    }
  }

  /** El barro sale por las desembocaduras, se reparte por la costa y ahoga el coral. */
  private muddySea(): void {
    const { size: m, shallows, reefs, mud, coral, fish, normal, silt, swell, seeds, mouths, guano, nursery, fringe, algae, sharks, pantry } = this;
    // Mar abierto adentro el oleaje lo limpia; en la laguna se queda.
    for (const i of shallows) mud[i] *= 0.8 - 0.6 * swell[i];
    mouths.forEach((sea, k) => (mud[sea] += silt[this.lastCells[k]] * (1 - TRAPPED * fringe[sea])));
    for (let pass = 0; pass < 16; pass++) {
      for (const i of shallows) seeds[i] = (mud[i] * 2 + mud[i - 1] + mud[i + 1] + mud[i - m] + mud[i + m]) / 6;
      for (const i of shallows) mud[i] = seeds[i];
    }
    for (const i of reefs) {
      const excess = mud[i] - 2.5 * normal.mud[i];
      const healthy = 1 - ramp(0, MUD_LETHAL, excess);
      // Los peces se comen las algas que, si no, ocupan el sitio del coral.
      const overgrown = (1 - coral[i]) * (1 - ramp(GRAZED.from, GRAZED.enough, fish[i]));
      algae[i] += (overgrown - algae[i]) * 0.5;
      coral[i] += (healthy - coral[i]) * (healthy < coral[i] ? 0.3 : (CORAL_GAIN.alone + CORAL_GAIN.fish * fish[i]) * (1 + 0.3 * guano[i]) * (1 - SMOTHER * algae[i]));
      // El coral muerto aún da algún refugio; el agua turbia los echa a todos.
      const missing = pantry.sharks.room[i] > 0 ? 1 - sharks[i] / pantry.sharks.room[i] : 0;
      const shelter = Math.min(1, plenty(guano[i], nursery[i]) * (1 + UNHUNTED * missing)) * (0.4 + 0.6 * coral[i]) * (1 - ramp(0, MUD_FISH, excess));
      fish[i] += (shelter - fish[i]) * (shelter < fish[i] ? 0.6 : 0.2);
    }
  }

  /** Lo que hay para comer alrededor de cada celda. */
  private findPrey(who: 'sharks' | 'raptors'): Float32Array {
    const { prey, fish, birds, seabirds, bats, size: m } = this;
    if (who === 'sharks') prey.set(fish);
    else for (let i = 0; i < prey.length; i++) prey[i] = birds[i] + 0.5 * (seabirds[i] + bats[i]);
    blur(prey, m, HUNT[who]);
    blur(prey, m, HUNT[who]);
    return prey;
  }

  /** Pone los depredadores que caben en la isla sana. */
  private stockPredators(): void {
    for (const who of ['sharks', 'raptors'] as const) {
      const { usual, room } = this.pantry[who];
      usual.set(this.findPrey(who));
      // Con poca comida alrededor no se queda ninguno.
      for (const i of who === 'sharks' ? this.reefs : this.living) this[who][i] = room[i] = who === 'sharks' ? ramp(0.02, 0.2, usual[i]) : ramp(0.15, 0.9, usual[i]);
    }
  }

  /** Los depredadores siguen a sus presas: sin comida se van pronto, y vuelven a ser muchos poco a poco. */
  private hunt(who: 'sharks' | 'raptors'): void {
    const { usual, room } = this.pantry[who];
    const now = this[who];
    const prey = this.findPrey(who);
    for (const i of who === 'sharks' ? this.reefs : this.living) {
      if (room[i] === 0) continue;
      const home = room[i] * ramp(HUNGER.none, HUNGER.all, prey[i] / usual[i]);
      now[i] += (home - now[i]) * (home < now[i] ? 0.3 : 0.03 + 0.2 * now[i]);
    }
  }

  /** Rayos al azar que prenden donde hay algo seco. Devuelve las celdas quemadas. */
  private wildfires(rain: number): number {
    const { living, size: m, forest, grass, moisture, fuel, crabs, seed, year } = this;
    for (const i of living) {
      this.scorch[i] *= 0.4;
      fuel[i] += (Math.min(1, grass[i] + 0.6 * forest[i]) - fuel[i]) * FUEL_GAIN * (1 - CRABS.buried * crabs[i]);
    }
    // En un año corriente la vegetación guarda humedad de sobra; en uno seco, un rayo basta.
    const parched = 0.12 + 0.88 * (1 - ramp(0.65, 0.95, rain));
    const strikes = Math.max(1, Math.round(living.length / 6000));
    const burning = new Uint8Array(m * m);
    const queue: number[] = [];
    const flammable = (i: number) => (1 - ramp(0.3, 1, moisture[i])) * Math.min(1, 1.6 * fuel[i]) * parched;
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
        if (hash2(j, seed + year * 7) > flammable(j) * 0.72) continue;
        burning[j] = 1;
        queue.push(j);
      }
    }
    for (const i of queue) this.burn(i);
    return queue.length;
  }

  /** Las aves van a donde hay árboles y llevan semillas del bosque a los alrededores. */
  private flyBirds(): void {
    const { living, size: m, forest, birds, seeds, sown } = this;
    for (const i of living) seeds[i] = (birds[i - 1] + birds[i + 1] + birds[i - m] + birds[i + m]) / 4;
    for (const i of living) {
      // Sin copas no hay fruta ni dónde anidar.
      const home = (1 - 0.6 * this.broken[i]) * ramp(0.1, 0.8, (forest[i] * 2 + forest[i - 1] + forest[i + 1] + forest[i - m] + forest[i + m]) / 6);
      // Se van enseguida; vuelven poco a poco, antes si las hay cerca.
      birds[i] += (home - birds[i]) * (home < birds[i] ? 0.5 : 0.04 + 0.2 * seeds[i]);
    }
    sown.fill(0);
    for (const i of living) sown[i] = birds[i] * forest[i];
    blur(sown, m, FLIGHT);
    blur(sown, m, FLIGHT);
  }

  private flyBats(): void {
    const { living, size: m, forest, bats, broken, carried } = this;
    for (const i of living) {
      // Tras un ciclón no hay fruta ni sombra donde colgarse, y muchos mueren.
      const home = ramp(0.2, 0.8, forest[i]) * (1 - Math.min(0.95, 2.6 * broken[i]));
      bats[i] += (home - bats[i]) * (home < bats[i] ? 0.7 : 0.07);
    }
    carried.fill(0);
    for (const i of living) carried[i] = bats[i] * forest[i];
    blur(carried, m, NIGHT_FLIGHT);
    blur(carried, m, NIGHT_FLIGHT);
  }

  private nestSeabirds(nino: number): void {
    const { living, size: m, forest, grass, scorch, scar, broken, ledge, seabirds, guano, seeds } = this;
    for (const i of living) seeds[i] = (seabirds[i - 1] + seabirds[i + 1] + seabirds[i - m] + seabirds[i + m]) / 4;
    // Con El Niño fuerte el pescado se va hondo y muchas parejas dejan el nido.
    const catching = 1 - 0.95 * ramp(0.7, 1, nino);
    for (const i of living) {
      const cover = Math.min(1, 0.3 + forest[i] + grass[i]);
      const home = ledge[i] * cover * catching * (1 - 0.5 * broken[i]) * (1 - Math.min(1, scorch[i] + scar[i]));
      // Vuelven a donde ya hay otras: una colonia vacía tarda en llenarse.
      seabirds[i] += (home - seabirds[i]) * (home < seabirds[i] ? 0.8 : 0.08 + 0.2 * seeds[i]);
    }
    guano.set(seabirds);
    blur(guano, m, GUANO_REACH);
    blur(guano, m, GUANO_REACH);
    for (let i = 0; i < guano.length; i++) guano[i] = Math.min(1, GUANO * guano[i]);
  }

  /** Lo que hace el manglar que hay: frenar barro y criar peces. */
  private spreadMangrove(): void {
    const { tidal, size: m, forest, mangrove, fringe, nursery } = this;
    for (const i of tidal) mangrove[i] = Math.max(0.001, forest[i]);
    fringe.set(mangrove);
    blur(fringe, m, ROOTS_REACH);
    nursery.set(mangrove);
    blur(nursery, m, NURSERY_REACH);
    blur(nursery, m, NURSERY_REACH);
    for (let i = 0; i < fringe.length; i++) {
      fringe[i] = Math.min(1, 4 * fringe[i]);
      nursery[i] = Math.min(1, 25 * nursery[i]);
    }
  }

  /** Los cangrejos necesitan sombra húmeda y el mar cerca. Las crías llegan del mar y tardan años en crecer. */
  private crawl(): void {
    const { living, forest, scorch, shore, crabs } = this;
    for (const i of living) {
      const home = shore[i] * ramp(0.1, 0.7, forest[i]) * (1 - 0.6 * Math.min(1, scorch[i]));
      crabs[i] += (home - crabs[i]) * (home < crabs[i] ? 0.4 : 0.1);
    }
  }

  private grow(): void {
    const { living, size: m, soil, humus, forest, grass, moisture, warmth, rich, seeds, sown, carried, ash, loam, guano, elders, mangrove, crabs } = this;
    // Los árboles viejos de alrededor, de los que caen semillas grandes.
    for (const i of living) {
      seeds[i] = (elders[i - 1] * forest[i - 1] + elders[i + 1] * forest[i + 1] + elders[i - m] * forest[i - m] + elders[i + m] * forest[i + m]) / 4;
    }
    for (const i of living) {
      const brought = Math.min(1, 0.05 + 0.6 * seeds[i] + 0.8 * carried[i]);
      elders[i] += (1 - elders[i]) * SUCCESSION * brought * ramp(0.1, 0.6, forest[i]);
    }
    for (const i of living) {
      seeds[i] = (forest[i] * 2 + forest[i - 1] + forest[i + 1] + forest[i - m] + forest[i + m]) / 6;
    }
    for (const i of living) {
      if (mangrove[i] > 0) {
        // Sus semillas llegan flotando, y crece deprisa.
        const near = (mangrove[i - 1] + mangrove[i + 1] + mangrove[i - m] + mangrove[i + m]) / 4;
        forest[i] += (1 - forest[i]) * (0.05 + 0.15 * near);
        humus[i] += (forest[i] - humus[i]) * HUMUS_GAIN;
        soil[i] += 0.05 * (1 - soil[i]);
        elders[i] = 1;
        ash[i] *= 0.62;
        continue;
      }
      const depth = soil[i];
      const room = ramp(0.18, 0.55, moisture[i]) * ramp(0.12, 0.45, depth) * warmth[i];
      const f = forest[i];
      // Crece si caben más árboles y hay semillas; un año seco mata solo una parte.
      forest[i] = f < room ? f + (room - f) * (0.03 * seeds[i] + 0.055 * sown[i] + 0.012 * carried[i] + 0.001) * (1 - CRABS.eaten * crabs[i]) * (0.4 + 0.6 * humus[i]) * (1 + 0.5 * Math.max(ash[i], loam[i], guano[i])) : f + (room - f) * 0.08;
      if (forest[i] > f) {
        // Un claro lo ocupan pioneros; un hueco en la selva, los árboles jóvenes que esperaban a la sombra.
        const waiting = elders[i] * (0.1 + 0.85 * ramp(0.2, 0.6, f));
        elders[i] += ((waiting - elders[i]) * (forest[i] - f)) / forest[i];
      }
      const pasture = ramp(0.02, 0.3, moisture[i]) * ramp(0.02, 0.2, depth) * (1 - 0.9 * forest[i]) * (0.35 + 0.65 * warmth[i]);
      grass[i] += (pasture - grass[i]) * (0.5 + 0.3 * Math.max(ash[i], loam[i], guano[i]));
      ash[i] *= 0.62;
      const litter = Math.min(1, forest[i] + 0.9 * grass[i]);
      humus[i] += (litter - humus[i]) * HUMUS_GAIN;
      soil[i] += NEW_SOIL * (1 + 2 * forest[i] + rich[i]) * (1 - depth);
    }
  }
}

/** Media de cada celda con las que tiene a `r` o menos, por filas y por columnas. */
function blur(field: Float32Array, m: number, r: number): void {
  const line = new Float32Array(m);
  for (const [along, across] of [[1, m], [m, 1]]) {
    for (let k = 0; k < m; k++) {
      let sum = 0;
      for (let j = 0; j < m; j++) line[j] = field[k * across + j * along];
      for (let j = 0; j < r; j++) sum += line[j];
      for (let j = 0; j < m; j++) {
        if (j + r < m) sum += line[j + r];
        if (j > r) sum -= line[j - r - 1];
        field[k * across + j * along] = Math.max(0, sum / (2 * r + 1));
      }
    }
  }
}

/** Celdas de tierra de la malla base, cada una antes que aquella a la que desagua. */
function downhillOrder({ receiver }: Island): Int32Array {
  const pending = new Uint8Array(receiver.length);
  receiver.forEach((down, i) => down !== i && pending[down]++);
  const order: number[] = [];
  receiver.forEach((_, i) => {
    let at = i;
    while (pending[at] === 0 && receiver[at] !== at) {
      order.push(at);
      // Marcada como hecha: ya no vuelve a empezar por aquí.
      pending[at] = 255;
      at = receiver[at];
      pending[at]--;
      if (at > i) break;
    }
  });
  return Int32Array.from(order);
}

/** La celda de `cells` más cercana a un punto. */
function closest(cells: Int32Array, m: number, x: number, y: number): number {
  let [best, gap] = [cells[0], Infinity];
  for (const i of cells) {
    const [dx, dy] = [(i % m) - x, ((i / m) | 0) - y];
    if (dx * dx + dy * dy < gap) [best, gap] = [i, dx * dx + dy * dy];
  }
  return best;
}

/** Celdas de mar a poca distancia de la costa, sin tocar el borde del mapa. */
function nearCoast(height: Float32Array, m: number): Int32Array {
  const distance = new Uint8Array(m * m);
  let ring: number[] = [];
  height.forEach((h, i) => h > 0 && ring.push(i));
  const found: number[] = [];
  for (let d = 1; d <= COAST; d++) {
    const next: number[] = [];
    for (const i of ring) {
      for (const j of [i - 1, i + 1, i - m, i + m]) {
        const [x, y] = [j % m, (j / m) | 0];
        if (height[j] > 0 || distance[j] || x < 2 || y < 2 || x > m - 3 || y > m - 3) continue;
        distance[j] = d;
        next.push(j);
        found.push(j);
      }
    }
    ring = next;
  }
  return Int32Array.from(found);
}
