import { describe, expect, it } from 'vitest';
import { Biome } from '../src/gen/biomes';
import { ECO_SCALE } from '../src/gen/ecosystem';
import { riverDistance } from '../src/gen/hydrology';
import { generateIsland } from '../src/gen/island';
import { createRng, hashSeed } from '../src/gen/random';
import { TIDE_RANGE } from '../src/gen/sea';
import { crabSites, crabWalk, perchSites, roostSites } from '../src/scene/critters';
import { settleFry } from '../src/scene/wildlife';
import { toGridX, toGridY } from '../src/scene/space';

const SIZE = 512;
const island = generateIsland(hashSeed('Sevilla'), SIZE);
const full = new Float32Array((SIZE / ECO_SCALE) ** 2).fill(1);

describe('animales a ras de suelo', () => {
  it('los cangrejos viven en seco, cerca del mar, y nunca se meten en el agua', () => {
    const sites = crabSites(island, full);
    expect(sites.length).toBeGreaterThan(200);
    expect(sites.some((s) => island.biome[Math.round(s.y) * SIZE + Math.round(s.x)] === Biome.Mangrove)).toBe(true);
    for (const site of sites.filter((_, i) => i % 5 === 0)) {
      for (let time = 0; time < 60; time += 3.7) {
        const { x, y } = crabWalk(site.seed, time);
        expect(island.height[Math.round(site.y + y) * SIZE + Math.round(site.x + x)]).toBeGreaterThan(0);
        expect(riverDistance(island.riverField, SIZE, site.x + x, site.y + y)).toBeGreaterThan(-0.3);
      }
    }
    expect(crabSites(island, new Float32Array(full.length))).toEqual([]);
  });

  it('andan sin dar saltos y a ratos se paran', () => {
    let still = 0;
    for (let time = 0; time < 120; time += 0.05) {
      const [a, b] = [crabWalk(3, time), crabWalk(3, time + 0.05)];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.15);
      if (!a.moving) still++;
    }
    expect(still).toBeGreaterThan(1200);
    expect(still).toBeLessThan(2400);
  });

  it('las palomas se posan en pocos árboles y por encima del suelo', () => {
    const sites = perchSites(island, () => 0);
    expect(sites.length).toBeGreaterThan(50);
    expect(sites.length).toBeLessThan(island.trees.length / 5 / 10);
    expect(Math.min(...sites.map((s) => s.height))).toBeGreaterThan(0.4);
  });

  it('los murciélagos cuelgan en grupo bajo la copa de su árbol, sin tocar el suelo', () => {
    const sites = roostSites(island, () => 0);
    const trees = new Map<number, number>();
    for (const { x, y, height, tree } of sites) {
      trees.set(tree!, (trees.get(tree!) ?? 0) + 1);
      expect(height).toBeGreaterThan(0.35);
      // El borde de la copa de la mayor higuera, más lo que se pierde al redondear el tronco a su celda.
      expect(Math.hypot(x - (tree! % SIZE), y - ((tree! / SIZE) | 0))).toBeLessThan(5);
    }
    expect(trees.size).toBeGreaterThan(20);
    expect(Math.min(...trees.values())).toBeGreaterThanOrEqual(7);
  });

  it('los alevines nadan donde hay agua también con marea baja, y sin peces en el arrecife no hay', () => {
    const groups = settleFry(island, full, createRng(5));
    expect(groups.length).toBeGreaterThan(5);
    for (const { x, z } of groups) {
      expect(island.height[Math.round(toGridY(z, SIZE)) * SIZE + Math.round(toGridX(x, SIZE))]).toBeLessThan(-TIDE_RANGE);
    }
    expect(settleFry(island, new Float32Array(full.length), createRng(5))).toEqual([]);
  });
});
