import { BIOMES, PEAK_METERS, temperature } from './gen/biomes';
import { ECO_SCALE, type LifeState } from './gen/ecosystem';
import { ASH_BOOST, DRY_BED, explain, groundLeft, LOAM_BOOST, LOAM_FELT, residents, streamLeft, wildlife } from './gen/explain';
import type { Island } from './gen/island';
import { isCoast, Landing, navigable, seaZone, TIDE_RANGE, type SeaZone } from './gen/sea';
import { FLOOD_YEARLY, floodLevel, permanentWaterDistance, type FloodLevel } from './gen/seasons';
import { slopeAt, soilLevel, steepness, type SoilLevel, type Steepness } from './gen/soil';
import { fineAshAt, oldLavaAt } from './gen/volcanoes';

/** Lado del mapa en km; una celda son unos 80 m. */
export const MAP_KM = 40;

/** El ecosistema en el año 0 y ahora; `null` mientras se asienta. */
export interface Eco {
  origin: LifeState | null;
  life: LifeState | null;
}

/** Lo que se cuenta de un sitio: cómo es, qué le ha pasado y quién vive en él. */
export interface Card {
  name: string;
  facts: string[];
  changes: string[];
  life: string;
}

const LANDING_TEXT: Record<Landing, string> = {
  [Landing.None]: 'Una canoa no puede desembarcar aquí',
  [Landing.Rough]: 'Desembarco peligroso: rompe el oleaje',
  [Landing.HighTide]: 'Desembarco solo con marea alta',
  [Landing.Always]: 'Desembarco con cualquier marea',
};
const ZONE_NAME: Record<SeaZone, string> = {
  open: 'Mar abierto', shelf: 'Mar costero', lagoon: 'Laguna', reef: 'Arrecife', flat: 'Bajío',
};
const FLOOD_TEXT: Record<FloodLevel, string> = {
  yearly: 'Se inunda cada año',
  rare: 'Se inunda en crecidas excepcionales',
  safe: 'A salvo de crecidas',
};
const SOIL_TEXT: Record<SoilLevel, string> = {
  none: 'No se puede cultivar', poor: 'Suelo pobre', fair: 'Suelo aceptable', good: 'Suelo bueno', rich: 'Suelo excelente',
};
const SLOPE_TEXT: Record<Steepness, string> = {
  flat: 'Llano', gentle: 'Pendiente suave', steep: 'Pendiente fuerte', cliff: 'Pendiente muy fuerte',
};

const lifeCell = (island: Island, cell: number) =>
  (((cell / island.size) | 0) / ECO_SCALE | 0) * (island.size / ECO_SCALE) + (((cell % island.size) / ECO_SCALE) | 0);

function lifeCard({ origin, life }: Eco, cell: number): Pick<Card, 'changes' | 'life'> {
  return origin && life ? { changes: [...explain(origin, life, cell), ...wildlife(origin, life, cell)], life: residents(origin, life, cell) } : { changes: [], life: '' };
}

/** La ficha de una celda de la malla base, sea de tierra o de mar. */
export function cardAt(island: Island, cell: number, eco: Eco): Card {
  return island.height[cell] > 0 ? siteCard(island, cell, eco) : seaCard(island, cell, eco);
}

function seaCard(island: Island, cell: number, eco: Eco): Card {
  const passage = island.height[cell] > -TIDE_RANGE ? 'Al descubierto con marea baja'
    : navigable(island, true)[cell] ? 'Navegable con cualquier marea'
    : navigable(island, false)[cell] ? 'Navegable solo con marea alta' : 'Las canoas no pueden pasar';
  return { name: ZONE_NAME[seaZone(island, cell)], facts: [passage], ...lifeCard(eco, cell) };
}

/** Parte de la riqueza original que conserva la tierra de una celda. */
function soilLeft(island: Island, cell: number, { origin, life }: Eco): number {
  if (!origin || !life) return 1;
  return groundLeft(origin, life, lifeCell(island, cell));
}

/** Calidad de la tierra y, si es buena, a qué se debe. */
function soilText(island: Island, cell: number, eco: Eco): string {
  const { fertility, flood, volcanoes, size } = island;
  const { life } = eco;
  const at = lifeCell(island, cell);
  const level = soilLevel(Math.min(1, fertility[cell] * soilLeft(island, cell, eco) * (1 + Math.max(ASH_BOOST * (life?.ash[at] ?? 0), LOAM_BOOST * (life?.loam[at] ?? 0)))));
  const [x, y] = [(cell % size) / size, ((cell / size) | 0) / size];
  const reasons = [
    ...(oldLavaAt(volcanoes, x, y) > 0.4 ? ['lava antigua'] : fineAshAt(volcanoes, x, y) > 0.35 ? ['ceniza volcánica'] : []),
    ...(flood[cell] < FLOOD_YEARLY || (life?.loam[at] ?? 0) > LOAM_FELT ? ['limo de las crecidas'] : []),
  ];
  return SOIL_TEXT[level] + (level !== 'none' && level !== 'poor' && reasons.length ? `: ${reasons.join(' y ')}` : '');
}

/** Lo que importa para asentarse: altura, pendiente, suelo, crecidas y agua en la estación seca. */
function siteCard(island: Island, cell: number, eco: Eco): Card {
  const { origin, life } = eco;
  const h = island.height[cell];
  const runs = (river: number) => !origin || !life || streamLeft(origin, life, river) >= DRY_BED;
  const water = (permanentWaterDistance(island, cell, runs) * MAP_KM) / island.size;
  const distance = water < 0.1 ? 'aquí mismo' : `a ${water.toLocaleString('es', { maximumFractionDigits: 1 })} km`;
  const slope = slopeAt(island.height, island.size, cell);
  const kind = steepness(slope);
  const wooded = (life?.forest[lifeCell(island, cell)] ?? 0) > 0.4;
  return {
    name: BIOMES[island.biome[cell]].name,
    facts: [
      `${Math.round(h * PEAK_METERS)} m · ${Math.round(temperature(h))} °C de media`,
      `${SLOPE_TEXT[kind]}, ${Math.round((Math.atan(slope) * 180) / Math.PI)}°${wooded && (kind === 'steep' || kind === 'cliff') ? ': las raíces sujetan el suelo' : ''}`,
      soilText(island, cell, eco),
      `${FLOOD_TEXT[floodLevel(island, cell)]} · agua todo el año ${distance}`,
      ...(isCoast(island, cell) ? [LANDING_TEXT[island.landing[cell] as Landing]] : []),
    ],
    ...lifeCard(eco, cell),
  };
}
