import { ECO_SCALE, type LifeState } from './ecosystem';

const percent = (v: number) => `${Math.round(v * 100)} %`;
const total = (field: Float32Array) => field.reduce((a, b) => a + b, 0);

/** Parte del agua habitual con la que un río deja de correr en la estación seca. */
export const DRY_BED = 0.6;
/** Ceniza a partir de la cual se nota en la tierra. */
const ASH_FELT = 0.12;
/** Cuánto mejora la tierra con toda la ceniza posible. */
export const ASH_BOOST = 0.35;
/** Limo a partir del cual se nota, y cuánto mejora la tierra recién dejado. */
export const LOAM_FELT = 0.15;
export const LOAM_BOOST = 0.3;
/** Agua por debajo de la cual no hay río, sino un hilo. */
const TRICKLE = 8;

/** Parte del agua habitual que baja en la seca por una celda de la malla base. */
export const streamLeft = (before: LifeState, now: LifeState, cell: number) =>
  before.stream[cell] > 0 ? now.stream[cell] / before.stream[cell] : 1;

/** Barro que lleva el agua por encima del habitual, de 0 a 1. */
export function muddiness(before: LifeState, now: LifeState, cell: number): number {
  const load = (s: LifeState) => s.silt[cell] / Math.max(0.01, s.stream[cell]);
  return Math.min(1, Math.max(0, load(now) - 1.6 * load(before)) / 0.015);
}

/** Lo mismo en el mar, por celda del ecosistema. */
export const murkiness = (before: LifeState, now: LifeState, at: number) =>
  Math.min(1, Math.max(0, now.mud[at] - 1.6 * before.mud[at]) / 0.04);

/** Barro que echa a los peces: mucho menos del que se ve en el agua. */
const choking = (before: LifeState, now: LifeState, at: number) => now.mud[at] - 2.5 * before.mud[at] > 0.001;

/** Hasta dónde se busca el arrecife que sufre el agua turbia, en celdas del ecosistema. */
const REEF_NEAR = 10;

/** Lo que les hace el barro a los peces del arrecife cercano, donde peor están. */
function reefNews(before: LifeState, now: LifeState, at: number): string {
  const m = Math.sqrt(now.soil.length);
  const [x, y] = [at % m, (at / m) | 0];
  let least = Infinity;
  for (let j = Math.max(0, y - REEF_NEAR); j <= Math.min(m - 1, y + REEF_NEAR); j++) {
    for (let i = Math.max(0, x - REEF_NEAR); i <= Math.min(m - 1, x + REEF_NEAR); i++) {
      const near = j * m + i;
      if (before.fish[near] > 0.05) least = Math.min(least, now.fish[near] / before.fish[near]);
    }
  }
  if (least === Infinity) return '';
  return least < 0.95
    ? `Ese barro llega al arrecife cercano: donde más, queda el ${percent(least)} de los peces`
    : 'El arrecife cercano aguanta por ahora: el barro le llega muy diluido';
}

/** Ladera deslizada y árboles o coral rotos a partir de los que se nota. */
const SCAR_FELT = 0.1;
const BROKEN_FELT = 0.12;
const BLEACHED_FELT = 0.08;

/** Semillas que traen las aves, a partir de las que un claro se cierra a buen paso. */
const SOWN_FELT = 0.12;
/** Lo mismo para los murciélagos, y abono de aves marinas que se nota. */
const CARRIED_FELT = 0.15;
const GUANO_FELT = 0.3;
/** Manglar cercano que se nota en los peces. */
const NURSERY_FELT = 0.4;

/** Algas que se notan sobre el coral muerto. */
const ALGAE_FELT = 0.15;

const crowd = (v: number, what: string) => (v > 0.65 ? `Muchas ${what}` : v > 0.3 ? `Algunas ${what}` : v > 0.05 ? `Pocas ${what}` : `Sin ${what}`);

/** Qué animales hay en una celda de la malla base y por qué; nada donde nunca los hubo. */
export function wildlife(before: LifeState, now: LifeState, cell: number): string[] {
  const at = lifeCell(now, cell);
  const lines: string[] = [];
  const [birds, birdsThen] = [now.birds[at], before.birds[at]];
  if (Math.max(birds, birdsThen) > 0.05) {
    lines.push(`${crowd(birds, 'aves')}: ${
      birds < 0.7 * birdsThen
        ? now.forest[at] < 0.35 * before.forest[at] ? 'sin árboles no tienen fruta ni dónde anidar'
          : now.forest[at] < 0.9 * before.forest[at] ? 'van volviendo con los árboles' : 'el bosque está sano y van volviendo'
        : birds > 0.65 ? 'el bosque les da fruta, y ellas llevan sus semillas' : 'hay pocos árboles con fruta'}`);
  }
  const [raptors, raptorsThen] = [now.raptors[at], before.raptors[at]];
  if (raptorsThen > 0.3) {
    lines.push(`${raptors > 0.7 * raptorsThen ? 'Rapaces: pocas, como siempre; cazan aves y murciélagos y necesitan mucho bosque alrededor'
      : now.birds[at] > 0.8 * before.birds[at] ? 'Faltan rapaces: ya hay aves que cazar, pero crían despacio y son las últimas en volver'
      : 'Faltan rapaces: con menos aves y murciélagos que cazar, pasan hambre y se van casi todas'}`);
  }
  const [bats, batsThen] = [now.bats[at], before.bats[at]];
  if (batsThen > 0.3) {
    lines.push(`${crowd(bats, 'murciélagos de la fruta').replace('uchas', 'uchos').replace('lgunas', 'lgunos').replace('ocas', 'ocos')}: ${
      bats > 0.7 * batsThen ? 'llevan semillas a los claros lejanos' : 'tienen pocas crías y tardan décadas en volver a ser muchos'}`);
  }
  const [crabs, crabsThen] = [now.crabs[at], before.crabs[at]];
  if (crabsThen > 0.3) {
    lines.push(`${crowd(crabs, 'cangrejos de tierra').replace('uchas', 'uchos').replace('lgunas', 'lgunos').replace('ocas', 'ocos')}: ${
      crabs > 0.7 * crabsThen ? 'entierran la hojarasca y se comen los brotes' : 'sin sombra húmeda se van; las crías llegan del mar y tardan años'}`);
  }
  const [nests, nestsThen] = [now.seabirds[at], before.seabirds[at]];
  if (Math.max(nests, nestsThen) > 0.15) {
    lines.push(`${crowd(nests, 'aves marinas')}: ${
      nests > 0.7 * nestsThen ? 'pescan mar adentro y su guano abona la tierra y la laguna' : 'han dejado los nidos y vuelven despacio'}`);
  }
  const [fish, fishThen] = [now.fish[at], before.fish[at]];
  if (Math.max(fish, fishThen) > 0.05) {
    lines.push(fish > 0.85 * fishThen
      ? `${crowd(fish, 'peces').replace('uchas', 'uchos').replace('lgunas', 'lgunos').replace('ocas', 'ocos')}: el coral los alimenta y los esconde, y ellos le quitan las algas`
      : `Faltan peces, queda el ${percent(fish / fishThen)}: ${
        choking(before, now, at) ? 'el barro que traen los ríos los echa'
        : now.coral[at] < 0.85 ? 'con menos coral tienen menos comida y refugio' : 'el agua ya está clara y van volviendo'}`);
  }
  const [sharks, sharksThen] = [now.sharks[at], before.sharks[at]];
  if (fishThen > 0.05 && sharksThen > 0.3) {
    lines.push(sharks > 0.7 * sharksThen ? 'Tiburones y meros: pocos, como siempre; viven de los demás peces'
      : fish > 0.8 * fishThen ? 'Faltan tiburones y meros: ya hay peces, pero son los últimos en volver'
      : 'Faltan tiburones y meros: con menos peces que comer, pasan hambre y se van');
  }
  if (now.algae[at] > ALGAE_FELT) lines.push('Las algas tapan el coral muerto: faltan peces que se las coman, y así el coral tarda más en volver');
  if (fishThen > 0.05 && now.guano[at] > GUANO_FELT) lines.push('El guano de las aves marinas abona el agua: hay más peces y el coral crece antes');
  if (fishThen > 0.05 && before.nursery[at] > NURSERY_FELT) {
    lines.push(now.nursery[at] > 0.7 * before.nursery[at] ? 'Muchos peces se crían entre las raíces del manglar cercano' : 'Falta manglar donde se críen los peces jóvenes');
  }
  return lines;
}

/** Cuánto vale la tierra de una celda respecto al año 0: cuentan la profundidad y el mantillo. */
export function groundLeft(before: LifeState, now: LifeState, at: number): number {
  const left = (field: 'soil' | 'humus') => (before[field][at] > 0.05 ? Math.min(1, now[field][at] / before[field][at]) : 1);
  return left('soil') * left('humus');
}

/** Celda del ecosistema en la que cae una de la malla base. */
function lifeCell(state: LifeState, cell: number): number {
  const n = Math.sqrt(state.stream.length);
  return ((((cell / n) | 0) / ECO_SCALE) | 0) * (n / ECO_SCALE) + (((cell % n) / ECO_SCALE) | 0);
}

/**
 * Qué ha cambiado en una celda de la malla base respecto al año 0, y por qué. Solo lo que se nota:
 * una isla sana no tiene nada que contar.
 */
export function explain(before: LifeState, now: LifeState, cell: number): string[] {
  const lines: string[] = [];
  const n = Math.sqrt(now.stream.length);
  const at = lifeCell(now, cell);
  const soilLeft = before.soil[at] > 0.05 ? now.soil[at] / before.soil[at] : 1;
  const wooded = before.forest[at] > 0.15;
  const forestLeft = wooded ? now.forest[at] / before.forest[at] : 1;

  if (now.scorch[at] > 0.15) lines.push('Ha ardido hace poco');
  if (now.ash[at] > ASH_FELT) lines.push('La ceniza abona la tierra, pero solo unos años');
  if (now.loam[at] > LOAM_FELT) lines.push('Una crecida excepcional arrancó árboles y dejó limo, que abona la tierra unos años');
  if (now.scar[at] > SCAR_FELT) lines.push('Aquí se deslizó la ladera: la lluvia de un temporal empapó la tierra y las raíces no la sujetaron');
  if (wooded && now.broken[at] > BROKEN_FELT) lines.push('Un ciclón partió muchos árboles; casi todos rebrotan');
  const swamp = before.mangrove[at] > 0;
  if (swamp) lines.push('Las raíces del manglar frenan el barro de los ríos antes de que llegue al coral');
  if (forestLeft < 0.85) {
    lines.push(`Queda el ${percent(forestLeft)} del bosque: ${
      swamp ? 'sus semillas llegan flotando de otros manglares y vuelve en una o dos décadas'
      : soilLeft < 0.6 ? 'sin suelo donde enraizar, apenas vuelve'
      : now.sown[at] > SOWN_FELT ? 'las aves traen semillas del bosque cercano'
      : now.carried[at] > CARRIED_FELT ? 'queda lejos para las aves; solo los murciélagos traen semillas'
      : 'el bosque queda lejos y casi no llegan semillas'}`);
  }
  if (wooded && forestLeft > 0.3 && now.elders[at] < 0.7 * before.elders[at]) {
    lines.push(`Bosque joven, de árboles pioneros: ${
      now.carried[at] + now.sown[at] > SOWN_FELT ? 'los de la selva vieja tardan más de un siglo en volver' : 'casi nadie trae semillas de los de la selva vieja'}`);
  }
  if (soilLeft < 0.97) lines.push(`Ha perdido el ${percent(1 - soilLeft)} del suelo: la lluvia lo arrastró y la roca tarda milenios en reponerlo`);
  else if (forestLeft < 0.6 && before.soil[at] > 0.5) {
    // Solo hay suelo tan hondo donde la pendiente es suave.
    if (before.soil[at] > 0.9) lines.push('El suelo aguanta: la pendiente es suave y la lluvia no coge fuerza para arrastrarlo');
    else if (now.grass[at] > 0.4) lines.push('El suelo aguanta: la hierba lo sujeta mientras vuelve el bosque');
  }
  if (now.humus[at] < 0.8 * before.humus[at]) lines.push('Tierra empobrecida: le falta mantillo, que las plantas reponen en unas décadas');

  // El clic rara vez cae justo en el cauce: cuenta el río más grande de al lado.
  let river = cell;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const j = cell + dy * n + dx;
      if (before.stream[j] > before.stream[river]) river = j;
    }
  }
  if (before.soil[at] > 0 && before.stream[river] > TRICKLE) {
    const left = streamLeft(before, now, river);
    if (left < 0.85) {
      // Si a toda la isla le falta agua es el clima; si solo a este río, algo ha pasado arriba.
      const climate = total(now.stream) / total(before.stream);
      lines.push(`${left < DRY_BED ? 'El río se corta en la seca' : `En la seca el río baja con un ${percent(1 - left)} menos de agua`}: ${
        left < 0.9 * climate ? 'arriba falta mantillo y la lluvia escurre en vez de calar' : 'lleva tiempo lloviendo poco'}`);
    }
    if (muddiness(before, now, river) > 0.15) lines.push('El río baja turbio: arrastra el suelo perdido ladera arriba');
  }

  if (murkiness(before, now, at) > 0.15) {
    lines.push('Agua turbia: los ríos traen el suelo que ha perdido la isla');
    const reef = before.fish[at] > 0.05 ? '' : reefNews(before, now, at);
    if (reef) lines.push(reef);
  }
  if (now.coral[at] < 0.9) lines.push(`Queda el ${percent(now.coral[at])} del coral: ${now.bleached[at] > Math.max(BLEACHED_FELT, now.broken[at]) ? 'lo blanqueó el agua caliente de El Niño' : now.broken[at] > BROKEN_FELT ? 'lo rompió el oleaje de un ciclón' : 'el barro le tapa la luz'}, y tarda una o dos décadas en volver`);
  return lines;
}
