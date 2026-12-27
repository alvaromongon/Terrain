export const enum Biome {
  Ocean,
  Beach,
  Arid,
  Savanna,
  Woodland,
  Rainforest,
  MontaneForest,
  CloudForest,
  Alpine,
  Snow,
  Mangrove,
  Lava,
}

export interface BiomeInfo {
  name: string;
  color: [number, number, number];
  /** Probabilidad de que haya un árbol en cada punto de siembra. */
  trees: number;
}

export const BIOMES: readonly BiomeInfo[] = [
  { name: 'Mar', color: [206, 208, 172], trees: 0 },
  { name: 'Playa', color: [231, 214, 165], trees: 0.1 },
  { name: 'Zona árida', color: [201, 174, 118], trees: 0.05 },
  { name: 'Sabana', color: [170, 168, 90], trees: 0.12 },
  { name: 'Bosque seco', color: [112, 142, 70], trees: 0.42 },
  { name: 'Selva', color: [58, 108, 52], trees: 0.95 },
  { name: 'Bosque montano', color: [90, 124, 72], trees: 0.5 },
  { name: 'Bosque nuboso', color: [54, 98, 66], trees: 0.85 },
  { name: 'Alta montaña', color: [142, 134, 118], trees: 0.015 },
  { name: 'Nieve', color: [242, 245, 248], trees: 0 },
  { name: 'Manglar', color: [74, 104, 66], trees: 0.8 },
  { name: 'Campo de lava', color: [74, 66, 64], trees: 0 },
];

export interface RainBands {
  arid: number;
  dry: number;
  wet: number;
}

/** Lluvia media de la isla en un año, en milímetros. */
export const MEAN_RAIN = 2400;
/** Como en Hawái antes de la gente: hierba y matorral hasta unos 500 mm, bosque seco hasta 2.000 y selva desde ahí. */
export const rainBands = (mean: number): RainBands => {
  const band = (mm: number) => (mm / MEAN_RAIN) * mean;
  return { arid: band(450), dry: band(800), wet: band(2000) };
};

/** Altitud de la cumbre más alta. */
export const PEAK_METERS = 2400;

/** Temperatura media en °C; `height` normalizada: 0 costa, 1 cumbre. */
export const temperature = (height: number) => 27 - 24 * height;

/** `ash`: de 0 a 1, cercanía a un cráter activo. El manglar no sale del clima: ver `growMangrove`. */
export function classify(height: number, rain: number, bands: RainBands, ash = 0): Biome {
  if (height <= 0) return Biome.Ocean;
  const t = temperature(height);
  if (ash > 0.5) return Biome.Lava;
  if (t < 7) return Biome.Snow;
  if (t < 14.5) return Biome.Alpine;
  if (height < 0.004) return Biome.Beach;
  if (rain < bands.arid) return Biome.Arid;
  if (rain < bands.dry) return Biome.Savanna;
  const cool = t < 22.5;
  if (rain < bands.wet) return cool ? Biome.MontaneForest : Biome.Woodland;
  return cool ? Biome.CloudForest : Biome.Rainforest;
}
