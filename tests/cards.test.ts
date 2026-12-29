import { describe, expect, it } from 'vitest';
import { cardAt } from '../src/cards';
import { Ecosystem } from '../src/gen/ecosystem';
import { generateIsland } from '../src/gen/island';
import { hashSeed } from '../src/gen/random';
import { isCoast } from '../src/gen/sea';

const island = generateIsland(hashSeed('sevilla'), 256);
const origin = Ecosystem.of(island)().state();
const cells = Array.from(island.height.keys());
const inland = cells.find((i) => island.height[i] > 0.1 && !isCoast(island, i))!;
const coast = cells.find((i) => island.height[i] > 0 && isCoast(island, i))!;
const sea = cells.find((i) => island.height[i] < -0.05)!;
const settled = { origin, life: origin };
const landings = /desembarc/i;

describe('las fichas', () => {
  it('de un punto de tierra: altura, pendiente, suelo, agua y quién vive', () => {
    const { name, facts, changes, life } = cardAt(island, inland, settled);
    expect(name).not.toBe('Mar abierto');
    expect(facts).toHaveLength(4);
    expect(facts[0]).toMatch(/^\d+ m · \d+ °C de media$/);
    expect(facts[1]).toMatch(/^(Llano|Pendiente [a-z ]+), \d+°/);
    expect(facts[2]).toMatch(/^(No se puede cultivar|Suelo )/);
    expect(facts[3]).toMatch(/(inunda|A salvo).* · agua todo el año (aquí mismo|a [\d,]+ km)$/);
    expect(changes).toEqual([]);
    expect(life).not.toBe('');
  });

  it('de un punto de costa, además cómo se desembarca', () => {
    const { facts } = cardAt(island, coast, settled);
    expect(facts).toHaveLength(5);
    expect(facts[4]).toMatch(landings);
  });

  it('de un punto de mar: cómo se navega', () => {
    const { name, facts } = cardAt(island, sea, settled);
    expect(name).toMatch(/^(Mar abierto|Mar costero|Laguna|Arrecife|Bajío)$/);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatch(/(Navegable|canoas|marea baja)/);
  });

  it('cuenta lo que ha cambiado', () => {
    const eco = Ecosystem.of(island)();
    const at = eco.state();
    eco.disturb('fell', inland % island.size, (inland / island.size) | 0, 20);
    eco.step();
    expect(cardAt(island, inland, { origin: at, life: eco.state() }).changes.length).toBeGreaterThan(0);
  });

  it('antes de que se asiente el ecosistema, solo lo que es el sitio', () => {
    const { facts, changes, life } = cardAt(island, inland, { origin: null, life: null });
    expect(facts).toHaveLength(4);
    expect(changes).toEqual([]);
    expect(life).toBe('');
  });
});
