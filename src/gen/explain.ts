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
/** Manglar cercano que se nota en los peces. */
const NURSERY_FELT = 0.4;

/** Abono de aves marinas que se nota en los peces. */
const GUANO_FELT = 0.3;
/** Algas que se notan sobre el coral muerto. */
const ALGAE_FELT = 0.15;

const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`);

/** Animales que se notan en un sitio: el campo, lo mínimo para contarlos y su nombre. */
const DWELLERS = [
  ['birds', 0.05, 'aves'], ['bats', 0.3, 'murciélagos de la fruta'], ['raptors', 0.3, 'rapaces'], ['crabs', 0.3, 'cangrejos de tierra'],
  ['seabirds', 0.15, 'aves marinas, que abonan con su guano'], ['fish', 0.05, 'peces del coral'], ['sharks', 0.3, 'tiburones y meros'],
] as const;
/** Parte de los de siempre por debajo de la cual se nota que faltan. */
const missed = (what: (typeof DWELLERS)[number][0]) => (what === 'fish' ? 0.85 : 0.7);

const thrives = (before: LifeState, now: LifeState, at: number, what: (typeof DWELLERS)[number][0], least: number) =>
  before[what][at] > least && now[what][at] >= missed(what) * before[what][at];

/** Los animales que viven en una celda de la malla base como siempre, en una sola línea. */
export function residents(before: LifeState, now: LifeState, cell: number): string {
  const at = lifeCell(now, cell);
  const names = DWELLERS.filter(([what, least]) => (what !== 'sharks' || before.fish[at] > 0.05) && thrives(before, now, at, what, least)).map(([what, , name]) => (what === 'fish' && now.guano[at] > GUANO_FELT ? 'muchos peces, gracias al guano de las aves marinas' : name));
  return names.length ? `Viven aquí: ${listed(names)}` : '';
}

/** Qué animales faltan en una celda de la malla base y por qué; nada donde todo sigue igual. */
export function wildlife(before: LifeState, now: LifeState, cell: number): string[] {
  const at = lifeCell(now, cell);
  const lines: string[] = [];
  const forest = before.forest[at] > 0.15 ? now.forest[at] / before.forest[at] : 1;
  const gone = DWELLERS.slice(0, 4).filter(([what, least]) => before[what][at] > least && !thrives(before, now, at, what, least));
  // Las rapaces dependen de los alrededores, no solo de este sitio.
  const local = gone.filter(([what]) => what !== 'raptors');
  const left = ([what, , name]: (typeof gone)[number]) => `${name.split(' ')[0]} ${percent(now[what][at] / before[what][at])}`;
  if (local.length) {
    lines.push(forest < 0.35 ? `Animales que quedan: ${gone.map(left).join(', ')}. Sin árboles no hay fruta, sombra ni nidos`
      : forest < 0.9 ? `Los animales vuelven con los árboles: ${gone.map(left).join(', ')}` : `Animales que aún se recuperan: ${gone.map(left).join(', ')}. El bosque está sano, pero crían despacio`);
  } else if (gone.length) lines.push(`Queda el ${percent(now.raptors[at] / before.raptors[at])} de las rapaces: hay menos presas en los alrededores`);
  if (before.seabirds[at] > 0.15 && !thrives(before, now, at, 'seabirds', 0.15)) lines.push('Faltan aves marinas: dejaron los nidos y vuelven despacio');

  const [fish, fishThen] = [now.fish[at], before.fish[at]];
  if (fishThen <= 0.05) return lines;
  if (!thrives(before, now, at, 'fish', 0.05)) {
    lines.push(`Queda el ${percent(fish / fishThen)} de los peces: ${
      choking(before, now, at) ? 'el barro de los ríos los echa' : now.coral[at] < 0.85 ? 'con menos coral hay menos comida y refugio' : 'el agua ya está clara y van volviendo'}`);
  }
  if (before.sharks[at] > 0.3 && !thrives(before, now, at, 'sharks', 0.3)) {
    lines.push(fish > 0.8 * fishThen ? 'Faltan tiburones y meros: son los últimos en volver' : 'Faltan tiburones y meros: tienen menos peces que comer');
  }
  if (now.algae[at] > ALGAE_FELT) lines.push('Las algas tapan el coral muerto: faltan peces que se las coman');
  if (before.nursery[at] > NURSERY_FELT && now.nursery[at] <= 0.7 * before.nursery[at]) lines.push('Falta manglar donde se críen los peces jóvenes');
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
  if (now.ash[at] > ASH_FELT) lines.push('La ceniza abona la tierra unos años');
  if (now.loam[at] > LOAM_FELT) lines.push('Una gran crecida arrancó árboles y dejó limo, que abona unos años');
  if (now.scar[at] > SCAR_FELT) lines.push('Aquí se deslizó la ladera: un temporal empapó la tierra y las raíces no la sujetaron');
  if (wooded && now.broken[at] > BROKEN_FELT) lines.push('Un ciclón partió muchos árboles; casi todos rebrotan');
  const swamp = before.mangrove[at] > 0;
  if (swamp) lines.push('El manglar frena el barro antes de que llegue al coral');
  if (forestLeft < 0.85) {
    lines.push(`Queda el ${percent(forestLeft)} del bosque: ${
      swamp ? 'sus semillas llegan flotando y vuelve en una o dos décadas'
      : soilLeft < 0.6 ? 'sin suelo donde enraizar, apenas vuelve'
      : now.sown[at] > SOWN_FELT ? 'las aves traen semillas de cerca'
      : now.carried[at] > CARRIED_FELT ? 'está lejos para las aves; solo los murciélagos traen semillas'
      : 'casi no llegan semillas'}`);
  }
  if (wooded && forestLeft > 0.3 && now.elders[at] < 0.7 * before.elders[at]) {
    lines.push(`Bosque joven, de árboles pioneros: ${
      now.carried[at] + now.sown[at] > SOWN_FELT ? 'los de la selva vieja tardan más de un siglo' : 'casi nadie trae semillas de la selva vieja'}`);
  }
  if (soilLeft < 0.97) lines.push(`Ha perdido el ${percent(1 - soilLeft)} del suelo: la lluvia lo arrastró y tarda milenios en reponerse`);
  else if (forestLeft < 0.6 && before.soil[at] > 0.5) {
    // Solo hay suelo tan hondo donde la pendiente es suave.
    if (before.soil[at] > 0.9) lines.push('El suelo aguanta: en llano la lluvia no coge fuerza');
    else if (now.grass[at] > 0.4) lines.push('El suelo aguanta: lo sujeta la hierba');
  }
  if (now.humus[at] < 0.8 * before.humus[at]) lines.push('Tierra empobrecida: las plantas tardan décadas en reponer el mantillo');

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
        left < 0.9 * climate ? 'arriba falta mantillo y la lluvia no cala' : 'lleva tiempo lloviendo poco'}`);
    }
    if (muddiness(before, now, river) > 0.15) lines.push('El río baja turbio: arrastra suelo de ladera arriba');
  }

  if (murkiness(before, now, at) > 0.15) {
    lines.push('Agua turbia: los ríos traen el suelo que ha perdido la isla');
    const reef = before.fish[at] > 0.05 ? '' : reefNews(before, now, at);
    if (reef) lines.push(reef);
  }
  if (now.coral[at] < 0.9) lines.push(`Queda el ${percent(now.coral[at])} del coral: ${now.bleached[at] > Math.max(BLEACHED_FELT, now.broken[at]) ? 'lo blanqueó el agua caliente de El Niño' : now.broken[at] > BROKEN_FELT ? 'lo rompió el oleaje de un ciclón' : 'el barro le tapa la luz'}, y tarda una o dos décadas en volver`);
  return lines;
}
