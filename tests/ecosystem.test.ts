import { describe, expect, it } from 'vitest';
import { Biome } from '../src/gen/biomes';
import { strikes, tradeWinds } from '../src/gen/climate';
import { FLOOD_YEARLY } from '../src/gen/seasons';
import { Ecosystem, fireSurvival, lifeFields, ECO_SCALE, VERY_DRY, type LifeState, type Year } from '../src/gen/ecosystem';
import { explain, muddiness, murkiness, residents, streamLeft, wildlife } from '../src/gen/explain';
import { generateIsland } from '../src/gen/island';
import { hashSeed } from '../src/gen/random';

const SIZE = 256;
const islands = [1, 2, 3, 42].map((seed) => generateIsland(seed, SIZE));
const settled = (k = 0) => Ecosystem.of(islands[k])();
const sum = (field: Float32Array) => field.reduce((a, b) => a + b, 0);
const run = (eco: Ecosystem, years: number): Year[] => Array.from({ length: years }, () => eco.step());

/** Ladera en pleno bosque, no en su borde, con la pendiente media más parecida a la pedida. */
function slopeLike(eco: Ecosystem, island: (typeof islands)[number], wanted: number): number {
  const { size: m, forest } = eco;
  const h = (i: number) => island.height[((i / m) | 0) * ECO_SCALE * SIZE + (i % m) * ECO_SCALE];
  let [best, gap] = [-1, Infinity];
  for (let i = 0; i < m * m; i++) {
    if (![0, 7, -7, 7 * m, -7 * m].every((d) => forest[i + d] > 0.85)) continue;
    let steep = 0;
    for (const j of [i, i - 2, i + 2, i - 2 * m, i + 2 * m]) steep += Math.hypot(h(j + 1) - h(j - 1), h(j + m) - h(j - m)) * m * 0.033 / 5;
    if (Math.abs(steep - wanted) < gap) [best, gap] = [i, Math.abs(steep - wanted)];
  }
  return best;
}
const patch = (m: number, at: number, r: number) =>
  Array.from({ length: m * m }, (_, i) => i).filter((i) => ((i % m) - (at % m)) ** 2 + (((i / m) | 0) - ((at / m) | 0)) ** 2 <= r * r);
/** La celda de la malla base que corresponde a una del ecosistema. */
const base = (m: number, i: number) => ((i / m) | 0) * ECO_SCALE * SIZE + (i % m) * ECO_SCALE;
const at = (state: LifeState, field: keyof LifeState, cells: number[]) => cells.reduce((a, i) => a + state[field][i], 0);

describe('ecosistema', () => {
  it('la misma semilla vive la misma historia', () => {
    const [a, b] = [settled(), settled()];
    expect(run(a, 20)).toEqual(run(b, 20));
    expect(a.state()).toEqual(b.state());
  });

  it.each([0, 1, 2, 3])('isla %i: sin tocarla, dos siglos después sigue igual de sana', (k) => {
    const eco = settled(k);
    const before = eco.state();
    const years = run(eco, 200);
    // La foto de un año depende del último incendio: se mira la media de los últimos treinta.
    const late = years.slice(-30);
    const early = years.slice(0, 30);
    for (const field of ['forest', 'soil'] as const) {
      const mean = (list: Year[]) => list.reduce((a, y) => a + y[field], 0) / list.length;
      // El año 0 no ha visto ningún ciclón: con ellos, el bosque vive algo por debajo.
      expect(mean(late) / mean(early)).toBeGreaterThan(0.85);
      expect(mean(late) / mean(early)).toBeLessThan(1.1);
    }
    expect(sum(eco.forest) / sum(before.forest)).toBeGreaterThan(0.85);
  });

  it('dice cómo aflojan los alisios para el año que viene, sin cambiar la isla', () => {
    const [asked, untouched] = [settled(), settled()];
    for (let year = 1; year <= 20; year++) {
      expect(asked.tradeWinds()).toBe(tradeWinds(islands[0].seed + 301, year));
      expect(asked.step()).toEqual(untouched.step());
    }
    expect(asked.state()).toEqual(untouched.state());
  });

  it('estable no es quieto: hay años secos e incendios, y ninguno arrasa la isla', () => {
    const years = run(settled(), 200);
    expect(years.some((y) => y.rain < VERY_DRY)).toBe(true);
    expect(years.some((y) => y.burnt > 0)).toBe(true);
    expect(Math.max(...years.map((y) => y.burnt))).toBeLessThan(0.3);
  });

  it('los incendios son raros, casi todos en años secos, y un sitio quemado tarda en volver a arder', () => {
    let [dry, all, big, soon, again] = [0, 0, 0, 0, 0];
    for (const k of [0, 1, 2, 3]) {
      const eco = settled(k);
      const last = new Map<number, number>();
      for (let y = 0; y < 200; y++) {
        const { rain, burnt } = eco.step();
        all += burnt;
        if (rain < VERY_DRY) dry += burnt;
        if (burnt > 0.005) big++;
        eco.scorch.forEach((v, i) => {
          if (v < 1) return;
          if (last.has(i)) {
            again++;
            if (y - last.get(i)! < 10) soon++;
          }
          last.set(i, y);
        });
      }
    }
    expect(all).toBeGreaterThan(0);
    expect(dry / all).toBeGreaterThan(0.8);
    expect(big).toBeLessThan(4 * 20);
    expect(soon).toBeLessThanOrEqual(0.05 * again);
  });

  it('todo se queda entre 0 y 1', () => {
    const eco = settled(2);
    eco.disturb('burn', SIZE / 2, SIZE / 2, SIZE / 4);
    run(eco, 60);
    for (const field of [eco.soil, eco.forest, eco.grass, eco.birds, eco.sown, eco.fish]) {
      for (const v of field) if (!(v >= 0 && v <= 1)) throw new Error(String(v));
    }
  });
});

describe('alterar la isla', () => {
  /** Lo que queda en la zona talada respecto a la misma isla sin tocar. */
  const fell = (wanted: number, years: number) => {
    const [cut, wild] = [settled(), settled()];
    const spot = slopeLike(cut, islands[0], wanted);
    const m = cut.size;
    cut.disturb('fell', (spot % m) * ECO_SCALE, ((spot / m) | 0) * ECO_SCALE, 5 * ECO_SCALE);
    const history = [cut, wild].map((eco) => run(eco, years));
    const cells = patch(m, spot, 5);
    const left = (field: keyof LifeState) => at(cut.state(), field, cells) / at(wild.state(), field, cells);
    return { forest: left('forest'), soil: left('soil'), silt: history[0][0].silt / history[1][0].silt, spot, cut, wild };
  };

  it('en ladera suave el bosque vuelve en un siglo, no en una década', () => {
    expect(fell(0.1, 10).forest).toBeLessThan(0.5);
    expect(fell(0.1, 100).forest).toBeGreaterThan(0.9);
  });

  it('en ladera empinada se pierde suelo, llega barro al mar y la huella dura', () => {
    const [gentle, steep] = [fell(0.1, 100), fell(0.45, 100)];
    // Una sola tala se lleva unos centímetros de un metro de suelo, y un siglo no los devuelve.
    expect(steep.soil).toBeLessThan(gentle.soil - 0.02);
    expect(steep.forest).toBeLessThan(gentle.forest);
    expect(steep.silt).toBeGreaterThan(1.05);
  });

  it('explica lo que ha pasado, y no dice nada donde no ha pasado nada', () => {
    const eco = settled();
    const before = eco.state();
    const spot = slopeLike(eco, islands[0], 0.45);
    const cell = base(eco.size, spot);
    expect(explain(before, before, cell)).toEqual([]);
    eco.disturb('burn', (spot % eco.size) * ECO_SCALE, ((spot / eco.size) | 0) * ECO_SCALE, 10);
    expect(explain(before, eco.state(), cell)[0]).toBe('Ha ardido hace poco');
    run(eco, 4);
    // Con un segundo fuego seguido, la ladera pierde suelo llueva lo que llueva.
    eco.disturb('burn', (spot % eco.size) * ECO_SCALE, ((spot / eco.size) | 0) * ECO_SCALE, 10);
    run(eco, 8);
    const text = explain(before, eco.state(), cell).join('\n');
    expect(text).toMatch(/del bosque/);
    expect(text).toMatch(/del suelo/);
  });
});

describe('lo que dicen los datos reales', () => {
  type Inside = { washed: Float32Array; slope: Float32Array; living: Int32Array };
  const inside = (eco: Ecosystem) => eco as unknown as Inside;
  const sum = (f: ArrayLike<number>) => Array.from(f).reduce((a, b) => a + b, 0);
  const forested = (eco: Ecosystem) => [...inside(eco).living].filter((i) => eco.forest[i] > 0.7);

  it('la lluvia se lleva menos de una décima de milímetro bajo el bosque, y milímetros si queda desnudo', () => {
    const [wild, bare] = [settled(), settled()];
    const flat = forested(wild).filter((i) => inside(wild).slope[i] < 0.15);
    for (const i of flat) bare.forest[i] = bare.grass[i] = 0;
    wild.step();
    bare.step();
    const lost = (eco: Ecosystem) => (1000 * sum(flat.map((i) => inside(eco).washed[i]))) / flat.length;
    expect(lost(wild)).toBeLessThan(0.1);
    expect(lost(bare)).toBeGreaterThan(3);
    expect(lost(bare)).toBeLessThan(25);
  });

  it('el mantillo vuelve en unas décadas; el suelo, no', () => {
    const eco = settled();
    // En el manglar lo repone el barro que atrapa.
    const cells = forested(eco).filter((i) => eco.mangrove[i] === 0);
    const soil = sum(cells.map((i) => eco.soil[i]));
    for (const i of cells) {
      eco.soil[i] *= 0.7;
      eco.humus[i] = 0.1;
    }
    run(eco, 30);
    expect(sum(cells.map((i) => eco.humus[i])) / cells.length).toBeGreaterThan(0.85);
    expect(sum(cells.map((i) => eco.soil[i])) / soil).toBeLessThan(0.72);
  });

  it('talar una vez no seca los ríos; quemar cada tres años, sí', () => {
    const [wild, once, burnt] = [settled(), settled(), settled()];
    for (const i of forested(once)) once.forest[i] *= 0.03;
    for (let y = 0; y < 20; y++) {
      if (y % 3 === 0) burnt.disturb('burn', SIZE / 2, SIZE / 2, SIZE);
      for (const eco of [wild, once, burnt]) eco.step();
      expect(sum(once.stream) / sum(wild.stream)).toBeGreaterThan(0.93);
    }
    expect(sum(burnt.stream) / sum(wild.stream)).toBeLessThan(0.7);
  });

  it('un arrecife arrasado vuelve en una o dos décadas si el agua está clara', () => {
    const eco = settled();
    const reefs = [...eco.fish.keys()].filter((i) => eco.fish[i] > 0);
    for (const i of reefs) {
      eco.coral[i] = 0.02;
      eco.fish[i] = 0.1;
    }
    const cover = (years: number) => {
      run(eco, years);
      return sum(reefs.map((i) => eco.coral[i])) / reefs.length;
    };
    expect(cover(5)).toBeLessThan(0.6);
    expect(cover(10)).toBeGreaterThan(0.75);
    expect(cover(5)).toBeGreaterThan(0.85);
  });
});

describe('deshacer', () => {
  it('deja la isla como estaba, paso a paso, y el futuro no lo nota', () => {
    const [eco, wild] = [settled(), settled()];
    run(eco, 3);
    run(wild, 3);
    eco.disturb('fell', SIZE / 2, SIZE / 2, 20);
    const once = eco.state();
    eco.disturb('burn', SIZE / 2, SIZE / 2, 20);
    expect(eco.undos).toBe(2);
    eco.undo();
    expect(eco.state()).toEqual(once);
    eco.undo();
    expect(eco.undos).toBe(0);
    eco.undo();
    expect(run(eco, 10)).toEqual(run(wild, 10));
    expect(eco.state()).toEqual(wild.state());
  });

  it('devuelve también lo que cambie una regla nueva, sin apuntarlo en ninguna lista', () => {
    const eco = settled();
    const before = eco.state();
    const burn = eco['burn'];
    eco['burn'] = function (this: Ecosystem, i: number) {
      burn.call(this, i);
      this.scar[i] = 1;
      this['loose'][i] += 1;
    };
    const loose = eco['loose'].slice();
    eco.disturb('burn', SIZE / 2, SIZE / 2, 20);
    expect(eco.scar).not.toEqual(before.scar);
    eco.undo();
    expect(eco.state()).toEqual(before);
    expect(eco['loose']).toEqual(loose);
  });

  it('cuando pasa el año ya no hay vuelta atrás', () => {
    const eco = settled();
    eco.disturb('fell', SIZE / 2, SIZE / 2, 20);
    eco.step();
    expect(eco.undos).toBe(0);
  });
});

describe('animales', () => {
  /** El sitio con más aves de la isla, para talar a su alrededor. */
  const roost = (eco: Ecosystem) => eco.sown.indexOf(Math.max(...eco.sown));
  const fellAround = (eco: Ecosystem, spot: number, r: number) =>
    eco.disturb('fell', (spot % eco.size) * ECO_SCALE, ((spot / eco.size) | 0) * ECO_SCALE, r * ECO_SCALE);

  it.each([0, 1, 2, 3])('isla %i: sin tocarla, sigue habiendo las mismas aves y peces', (k) => {
    const eco = settled(k);
    const before = eco.state();
    run(eco, 100);
    // Tras un ciclón faltan peces unos años: se mira si de media siguen y si llegan a volver.
    const fish = Array.from({ length: 50 }, () => {
      eco.step();
      return sum(eco.fish) / sum(before.fish);
    });
    expect(sum(eco.birds) / sum(before.birds)).toBeGreaterThan(0.8);
    expect(sum(eco.birds) / sum(before.birds)).toBeLessThan(1.15);
    expect(fish.reduce((a, b) => a + b, 0) / 50).toBeGreaterThan(0.8);
    expect(Math.max(...fish)).toBeGreaterThan(0.95);
  });

  it('al talar se van las aves, y vuelven cuando vuelve el bosque', () => {
    const eco = settled();
    const before = eco.state();
    const spot = roost(eco);
    fellAround(eco, spot, 5);
    expect(eco.birds[spot]).toBeLessThan(0.1);
    expect(wildlife(before, eco.state(), base(eco.size, spot))[0]).toMatch(/Sin árboles/);
    run(eco, 80);
    expect(eco.birds[spot]).toBeGreaterThan(0.8 * before.birds[spot]);
  });

  it('sin aves ni murciélagos que lleven semillas, el centro de un claro tarda mucho más en cerrarse', () => {
    const [eco, silent] = [settled(), settled()];
    const spot = roost(eco);
    for (const e of [eco, silent]) fellAround(e, spot, 5);
    for (let y = 0; y < 30; y++) {
      eco.step();
      silent.birds.fill(0);
      silent.bats.fill(0);
      silent.step();
    }
    expect(eco.forest[spot]).toBeGreaterThan(2 * silent.forest[spot]);
  });

  it('al centro de un claro enorme solo llegan los murciélagos: sin ellos, tarda más', () => {
    const [eco, batless] = [settled(), settled()];
    const spot = roost(eco);
    for (const e of [eco, batless]) fellAround(e, spot, 14);
    expect(eco.step(false).year).toBe(1);
    batless.bats.fill(0);
    batless.step(false);
    expect(eco.carried[spot]).toBeGreaterThan(2 * eco.sown[spot]);
    for (let y = 0; y < 30; y++) {
      eco.step();
      batless.bats.fill(0);
      batless.step();
    }
    expect(eco.forest[spot]).toBeGreaterThan(1.3 * batless.forest[spot]);
  });

  it('un ciclón deja la mitad de los murciélagos, y tardan décadas en volver', () => {
    const [eco, calm] = [settled(), settled()];
    eco.step(true, { cyclone: true });
    calm.step();
    const left = () => sum(eco.bats) / sum(calm.bats);
    expect(left()).toBeGreaterThan(0.3);
    expect(left()).toBeLessThan(0.65);
    run(eco, 5);
    run(calm, 5);
    expect(left()).toBeLessThan(0.75);
    run(eco, 25);
    run(calm, 25);
    expect(left()).toBeGreaterThan(0.85);
  });

  it('con El Niño más fuerte las aves marinas dejan los nidos, y vuelven en una o dos décadas', () => {
    const [eco, calm] = [settled(), settled()];
    eco.step(true, { nino: true });
    calm.step();
    expect(sum(eco.seabirds)).toBeLessThan(0.4 * sum(calm.seabirds));
    run(eco, 20);
    expect(sum(eco.seabirds)).toBeGreaterThan(0.7 * sum(calm.seabirds));
  });

  it('el arrecife junto a una colonia tiene más peces y el coral vuelve antes', () => {
    const eco = settled();
    const reef = [...eco.fish.keys()].filter((i) => eco.fish[i] > 0).sort((a, b) => eco.guano[b] - eco.guano[a]);
    const [near, far] = [reef.slice(0, 20), reef.slice(-20)];
    const mean = (field: Float32Array, cells: number[]) => cells.reduce((a, i) => a + field[i], 0) / cells.length;
    expect(mean(eco.fish, near) / mean(eco.fish, far)).toBeGreaterThan(1.15);
    expect(mean(eco.fish, near) / mean(eco.fish, far)).toBeLessThan(1.5);
    for (const i of reef) eco.coral[i] = 0.05;
    run(eco, 6);
    expect(mean(eco.coral, near)).toBeGreaterThan(1.1 * mean(eco.coral, far));
    expect(residents(eco.state(), eco.state(), base(eco.size, near[0]))).toMatch(/guano/);
  });

  it('un claro grande se cierra más despacio que uno pequeño: las aves no llegan al centro', () => {
    const middle = (r: number) => {
      const eco = settled();
      const spot = roost(eco);
      fellAround(eco, spot, r);
      run(eco, 40);
      return eco.forest[spot];
    };
    expect(middle(12)).toBeLessThan(0.5 * middle(5));
  });

  it('el agua turbia echa a los peces antes de matar el coral, y sin peces el coral vuelve más despacio', () => {
    const [eco, fished] = [settled(), settled()];
    const before = eco.state();
    for (const e of [eco, fished]) e.disturb('fell', SIZE / 2, SIZE / 2, SIZE);
    run(eco, 2);
    run(fished, 2);
    expect(sum(eco.fish) / sum(before.fish)).toBeLessThan(0.98);
    const reef = before.fish.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);
    const worst = reef.reduce((a, b) => (eco.fish[b] < eco.fish[a] ? b : a));
    expect(eco.fish[worst]).toBeLessThan(eco.coral[worst] + 0.01);
    expect(wildlife(before, eco.state(), base(eco.size, worst))[0]).toMatch(/^Queda el \d+ % de los peces: el barro/);
    for (let y = 0; y < 60; y++) {
      eco.step();
      fished.fish.fill(0);
      fished.step();
    }
    expect(at(eco.state(), 'coral', [...reef])).toBeGreaterThan(at(fished.state(), 'coral', [...reef]));
  });
});

describe('fuego', () => {
  /** La misma ladera, quemada cada `every` años durante 80, frente a sin tocar. */
  const regime = (every: number, slope: number) => {
    const [eco, wild] = [settled(), settled()];
    const spot = slopeLike(eco, islands[0], slope);
    const cells = patch(eco.size, spot, 4);
    const ash: number[] = [];
    for (let y = 0; y < 80; y++) {
      if (y % every === 0) eco.disturb('burn', (spot % eco.size) * ECO_SCALE, ((spot / eco.size) | 0) * ECO_SCALE, 12);
      eco.step();
      wild.step();
      ash.push(at(eco.state(), 'ash', cells) / cells.length);
    }
    return { soil: at(eco.state(), 'soil', cells) / at(wild.state(), 'soil', cells), ash };
  };

  it('la ceniza abona unos pocos años', () => {
    const { ash } = regime(80, 0.1);
    expect(ash[0]).toBeGreaterThan(0.2);
    expect(ash[7]).toBeLessThan(0.05);
  });

  it('quemar de tarde en tarde casi no quita suelo en el llano; cada tres años, lo agota', () => {
    const [rare, often] = [regime(40, 0.1), regime(3, 0.1)];
    expect(rare.soil).toBeGreaterThan(0.85);
    expect(often.soil).toBeLessThan(rare.soil - 0.2);
    expect(often.ash[60]).toBeLessThan(rare.ash[0]);
  });

  it('en pendiente, quemar cuesta más suelo que en el llano', () => {
    expect(regime(20, 0.45).soil).toBeLessThan(regime(20, 0.1).soil - 0.05);
  });

  it('la sabana aguanta el fuego mejor que el bosque cerrado', () => {
    expect(fireSurvival(0.1)).toBeGreaterThan(2 * fireSurvival(0.95));
  });
});

describe('crecidas excepcionales', () => {
  /** La isla con una crecida el primer año, y la misma sin ella. */
  const flooded = (years: number) => {
    const [eco, calm] = [settled(), settled()];
    const before = eco.state();
    const first = eco.step(true, { greatFlood: true });
    calm.step();
    run(eco, years - 1);
    run(calm, years - 1);
    return { eco, calm, before, first };
  };
  const vega = [...islands[0].rivers].flatMap((r) => [...r.cells]).filter((c) => islands[0].height[c] > 0)
    .map((c) => (((c / SIZE) | 0) / ECO_SCALE | 0) * (SIZE / ECO_SCALE) + (((c % SIZE) / ECO_SCALE) | 0));

  it('llegan más o menos una vez cada cincuenta años', () => {
    const count = [0, 1, 2, 3].reduce((a, k) => a + run(settled(k), 400).filter((y) => y.greatFlood).length, 0);
    expect(count).toBeGreaterThan(16);
    expect(count).toBeLessThan(50);
  });

  it('arranca árboles junto al río, deja limo y enturbia la laguna', () => {
    const { eco, calm, before, first } = flooded(1);
    expect(first.greatFlood).toBe(true);
    const trees = at(eco.state(), 'forest', vega) / at(calm.state(), 'forest', vega);
    expect(trees).toBeGreaterThan(0.35);
    expect(trees).toBeLessThan(0.7);
    expect(sum(eco.mud)).toBeGreaterThan(1.5 * sum(calm.mud));
    const wet = vega.find((i) => eco.loam[i] > 0.9)!;
    expect(explain(before, eco.state(), base(eco.size, wet)).join()).toMatch(/dejó limo/);
  });

  it('la isla se repone: en una generación vuelve el bosque y el limo se gasta', () => {
    const { eco, calm } = flooded(30);
    expect(sum(eco.forest) / sum(calm.forest)).toBeGreaterThan(0.97);
    expect(Math.max(...vega.map((i) => eco.loam[i]))).toBeLessThan(0.15);
    expect(sum(eco.coral) / sum(calm.coral)).toBeGreaterThan(0.99);
  });

  it('una vega que ha perdido el suelo lo recupera antes', () => {
    const [eco, calm] = [settled(), settled()];
    for (const e of [eco, calm]) for (const i of vega) e.soil[i] *= 0.4;
    eco.step(true, { greatFlood: true });
    calm.step();
    expect(at(eco.state(), 'soil', vega)).toBeGreaterThan(1.15 * at(calm.state(), 'soil', vega));
  });
});

describe('sucesión', () => {
  /** Tala un claro en plena selva y devuelve su centro y sus celdas. */
  const clearing = (eco: Ecosystem, r: number) => {
    const { size: m } = eco;
    const spot = eco.sown.indexOf(Math.max(...eco.sown));
    eco.disturb('fell', (spot % m) * ECO_SCALE, ((spot / m) | 0) * ECO_SCALE, r * ECO_SCALE);
    return patch(m, spot, r).filter((i) => eco.elders[i] > 0.5);
  };

  it('el bosque vuelve en décadas; sus especies, en más de un siglo', () => {
    const eco = settled();
    const before = eco.state();
    const cells = clearing(eco, 3);
    const share = (field: 'forest' | 'elders') => at(eco.state(), field, cells) / at(before, field, cells);
    run(eco, 40);
    expect(share('forest')).toBeGreaterThan(0.85);
    expect(share('elders')).toBeLessThan(0.5);
    const middle = cells[cells.length >> 1];
    expect(explain(before, eco.state(), base(eco.size, middle)).join()).toMatch(/árboles pioneros/);
    run(eco, 110);
    expect(share('elders')).toBeGreaterThan(0.6);
  });

  it('sin murciélagos ni aves que traigan semillas, la selva vieja tarda mucho más', () => {
    const [eco, silent] = [settled(), settled()];
    const cells = clearing(eco, 7);
    clearing(silent, 7);
    for (let y = 0; y < 80; y++) {
      eco.step(false);
      silent.bats.fill(0);
      silent.birds.fill(0);
      silent.step(false);
    }
    expect(at(eco.state(), 'elders', cells)).toBeGreaterThan(1.8 * at(silent.state(), 'elders', cells));
  });

  it('un ciclón no convierte la selva vieja en bosque joven', () => {
    const [eco, calm] = [settled(), settled()];
    const wild = [...eco.forest.keys()].filter((i) => eco.forest[i] > 0.7 && eco.elders[i] > 0.9);
    eco.step(true, { cyclone: true });
    calm.step();
    run(eco, 10);
    run(calm, 10);
    expect(at(eco.state(), 'elders', wild) / at(calm.state(), 'elders', wild)).toBeGreaterThan(0.9);
  });
});

describe('manglar y cangrejos', () => {
  const swamp = (eco: Ecosystem) => [...eco.mangrove.keys()].filter((i) => eco.mangrove[i] > 0);
  const share = (eco: Ecosystem, before: LifeState) => at(eco.state(), 'forest', swamp(eco)) / at(before, 'forest', swamp(eco));

  it('crece en la orilla baja, y en calma o junto a un río', () => {
    for (const { biome, height, swell, flood, size } of islands) {
      const cells = [...biome.keys()].filter((i) => biome[i] === Biome.Mangrove);
      expect(cells.length).toBeGreaterThan(20);
      for (const i of cells) {
        expect(height[i]).toBeLessThan(0.0031);
        const calm = [-2, -1, 0, 1, 2].some((dy) => [-2, -1, 0, 1, 2].some((dx) => height[i + dy * size + dx] <= 0 && swell[i + dy * size + dx] < 0.3));
        expect(calm || flood[i] <= FLOOD_YEARLY).toBe(true);
      }
    }
  });

  it('talado, vuelve en unas décadas; tras un ciclón, en una o dos', () => {
    const [cut, blown] = [settled(1), settled(1)];
    const before = cut.state();
    for (const i of swamp(cut)) cut.forest[i] *= 0.03;
    blown.step(true, { cyclone: true });
    expect(share(blown, before)).toBeLessThan(0.9);
    expect(share(blown, before)).toBeGreaterThan(0.6);
    for (let y = 0; y < 10; y++) cut.step(false);
    expect(share(cut, before)).toBeLessThan(0.65);
    for (let y = 0; y < 25; y++) cut.step(false);
    expect(share(cut, before)).toBeGreaterThan(0.75);
  });

  it('sin manglar llega más barro al mar y hay menos peces', () => {
    const [eco, bare] = [settled(1), settled(1)];
    const mouth = swamp(bare);
    const reef = [...eco.fish.keys()].filter((i) => eco.fish[i] > 0 && eco.nursery[i] > 0.5);
    for (let y = 0; y < 8; y++) {
      for (const i of mouth) bare.forest[i] = 0;
      eco.step();
      bare.step();
    }
    expect(sum(bare.mud)).toBeGreaterThan(1.05 * sum(eco.mud));
    expect(reef.length).toBeGreaterThan(0);
    expect(at(bare.state(), 'fish', reef)).toBeLessThan(0.95 * at(eco.state(), 'fish', reef));
  });

  it('los cangrejos viven cerca del mar, y sin ellos el bosque de la costa vuelve antes', () => {
    const [eco, crabless] = [settled(), settled()];
    const coast = [...eco.crabs.keys()].filter((i) => eco.crabs[i] > 0.7 && eco.mangrove[i] === 0);
    expect(coast.length).toBeGreaterThan(20);
    expect(eco.crabs[eco.sown.indexOf(Math.max(...eco.sown))]).toBeLessThan(0.1);
    for (const e of [eco, crabless]) for (const i of coast) e.forest[i] *= 0.4;
    for (let y = 0; y < 8; y++) {
      crabless.crabs.fill(0);
      eco.step(false);
      crabless.step(false);
    }
    const [some, none] = [at(eco.state(), 'forest', coast), at(crabless.state(), 'forest', coast)];
    expect(none).toBeGreaterThan(some);
    expect(none).toBeLessThan(1.3 * some);
    expect(residents(settled().state(), settled().state(), base(eco.size, coast[0]))).toMatch(/cangrejos de tierra/);
  });
});

describe('El Niño', () => {
  const years = [0, 1, 2, 3].flatMap((k) => run(settled(k), 300));
  const mean = (list: Year[]) => list.reduce((a, y) => a + y.rain, 0) / list.length;

  it('llega cada pocos años y el fuerte quita cerca de un tercio de la lluvia', () => {
    const all = years.filter((y) => y.nino > 0);
    expect(years.length / all.length).toBeCloseTo(5, 0);
    const strong = years.filter((y) => y.nino > 0.8 && !y.greatFlood && !y.cyclone);
    expect(mean(strong) / mean(years)).toBeGreaterThan(0.62);
    expect(mean(strong) / mean(years)).toBeLessThan(0.78);
    expect(mean(years.filter((y) => y.nino < 0))).toBeGreaterThan(1.05 * mean(years));
  });

  it('es la causa de los años muy secos', () => {
    const dry = years.filter((y) => y.rain < VERY_DRY);
    expect(dry.length / years.length).toBeGreaterThan(0.02);
    expect(dry.length / years.length).toBeLessThan(0.08);
    for (const y of dry) expect(y.nino).toBeGreaterThan(0.5);
  });

  it('solo el más fuerte blanquea coral, y se explica', () => {
    const [eco, calm] = [settled(), settled()];
    const before = eco.state();
    const reef = [...eco.fish.keys()].filter((i) => before.fish[i] > 0);
    expect(eco.step(true, { nino: true }).coral).toBeLessThan(0.9);
    calm.step();
    const worst = reef.reduce((a, i) => (eco.bleached[i] > eco.bleached[a] ? i : a), reef[0]);
    expect(explain(before, eco.state(), base(eco.size, worst)).join()).toMatch(/blanqueó el agua caliente/);
    expect(sum(calm.bleached)).toBe(0);
    // Sin el calentamiento de hoy, una vez por siglo o menos.
    expect(years.filter((y) => y.nino > 0.97).length).toBeLessThan(18);
  });
});

describe('ciclones y deslizamientos', () => {
  type Inside = { living: Int32Array; roots: Float32Array; uphill: { x: Float32Array; y: Float32Array } };
  const inside = (eco: Ecosystem) => eco as unknown as Inside;

  it('golpean más o menos una vez cada veinticinco años', () => {
    const hits = [0, 1, 2, 3].flatMap((k) => run(settled(k), 300)).filter((y) => y.cyclone > 0).length;
    expect(hits).toBeGreaterThan(30);
    expect(hits).toBeLessThan(70);
  });

  it.each([0, 1, 2, 3])('isla %i: mata pocos árboles, parte muchos más y rompe coral; en décadas se recupera', (k) => {
    const [eco, calm] = [settled(k), settled(k)];
    const reefs = [...eco.fish.keys()].filter((i) => eco.fish[i] > 0);
    const wooded = [...inside(eco).living].filter((i) => eco.forest[i] > 0.7);
    const year = eco.step(true, { cyclone: true });
    calm.step();
    const killed = 1 - at(eco.state(), 'forest', wooded) / at(calm.state(), 'forest', wooded);
    expect(killed).toBeGreaterThan(0.04);
    expect(killed).toBeLessThan(0.15);
    const broken = at(eco.state(), 'broken', wooded) / wooded.length;
    expect(broken).toBeGreaterThan(2 * killed);
    expect(broken).toBeLessThan(0.55);
    expect(year.coral).toBeGreaterThan(0.4);
    expect(year.coral).toBeLessThan(0.75);
    expect(sum(eco.birds)).toBeLessThan(0.95 * sum(calm.birds));
    expect(at(eco.state(), 'coral', reefs) / reefs.length).toBeCloseTo(year.coral, 5);
    run(eco, 30);
    run(calm, 30);
    expect(at(eco.state(), 'forest', wooded) / at(calm.state(), 'forest', wooded)).toBeGreaterThan(0.95);
  });

  it('un gran temporal suelta laderas empinadas, y muchas más si hace años que no hay raíces', () => {
    const [wooded, fresh, bare] = [settled(), settled(), settled()];
    for (const i of inside(bare).living) bare.forest[i] = inside(bare).roots[i] = 0;
    for (const i of inside(fresh).living) fresh.forest[i] = 0;
    const [a, b, c] = [wooded, fresh, bare].map((eco) => eco.step(true, { greatFlood: true }).slid);
    expect(a).toBeGreaterThan(0.0005);
    expect(a).toBeLessThan(0.01);
    expect(c).toBeGreaterThan(2 * a);
    // Recién talado, las raíces aún aguantan.
    expect(b).toBeLessThan(c);
  });

  it('explica el ciclón y la ladera deslizada', () => {
    const eco = settled();
    const before = eco.state();
    eco.step(true, { cyclone: true });
    const now = eco.state();
    const most = (field: Float32Array, cells: number[]) => cells.reduce((a, i) => (field[i] > field[a] ? i : a), cells[0]);
    const living = [...inside(eco).living];
    const reefs = [...eco.fish.keys()].filter((i) => before.fish[i] > 0);
    expect(explain(before, now, base(eco.size, most(now.scar, living))).join()).toMatch(/se deslizó la ladera/);
    expect(explain(before, now, base(eco.size, most(now.broken, living))).join()).toMatch(/ciclón partió/);
    expect(explain(before, now, base(eco.size, most(now.broken, reefs))).join()).toMatch(/oleaje de un ciclón/);
  });
});

describe('aguas abajo', () => {
  const [island] = islands;
  const river = [...island.rivers].sort((a, b) => b.cells.length - a.cells.length)[0];
  const land = [...river.cells].filter((c) => island.height[c] > 0);
  const middle = land[land.length >> 1];
  const spring = land[land.length >> 2];
  /** La isla con la cuenca alta del río más largo talada, y cómo era. */
  const cleared = (years: number) => {
    const eco = settled();
    const before = eco.state();
    eco.disturb('fell', spring % SIZE, (spring / SIZE) | 0, 34);
    return { eco, before, last: run(eco, years) };
  };
  /** Quema cada tres años un círculo durante `years` años. */
  const burnOften = (eco: Ecosystem, x: number, y: number, r: number, years: number) =>
    Array.from({ length: years }, (_, year) => {
      if (year % 3 === 0) eco.disturb('burn', x, y, r);
      return eco.step();
    });

  it('sin tocarla, ni barro en los ríos ni coral perdido', () => {
    const eco = settled();
    const before = eco.state();
    for (const { coral } of run(eco, 60)) expect(coral).toBeGreaterThan(0.99);
    const after = eco.state();
    const muddy = land.filter((c) => muddiness(before, after, c) > 0.15);
    expect(muddy.length).toBe(0);
  });

  it('talar arriba enturbia el río unos años; quemar una y otra vez le quita el agua de la seca', () => {
    const first = cleared(1);
    expect(muddiness(first.before, first.eco.state(), middle)).toBeGreaterThan(0.2);
    const later = cleared(10);
    const wild = settled();
    run(wild, 10);
    const usual = streamLeft(later.before, wild.state(), middle);
    expect(streamLeft(later.before, later.eco.state(), middle)).toBeGreaterThan(0.85 * usual);
    const burnt = settled();
    burnOften(burnt, spring % SIZE, (spring / SIZE) | 0, 34, 20);
    run(wild, 10);
    expect(streamLeft(later.before, burnt.state(), middle)).toBeLessThan(0.8 * streamLeft(later.before, wild.state(), middle));
    expect(muddiness(later.before, later.eco.state(), middle)).toBeLessThan(muddiness(first.before, first.eco.state(), middle));
  });

  it('el barro de años de quemas ahoga coral, y al parar vuelve en unas décadas', () => {
    const eco = settled();
    const worst = Math.min(...burnOften(eco, SIZE / 2, SIZE / 2, SIZE, 20).map((y) => y.coral));
    expect(worst).toBeLessThan(0.95);
    expect(run(eco, 50)[49].coral).toBeGreaterThan(0.97);
    for (const v of eco.coral) if (!(v >= 0 && v <= 1)) throw new Error(String(v));
  });

  it('distingue la sequía de lo que pasa ladera arriba', () => {
    const eco = settled();
    const before = eco.state();
    const dry = { ...before, stream: before.stream.map((v) => v * 0.7) };
    expect(explain(before, dry, middle).join()).toMatch(/lloviendo poco/);
    const near = (i: number) => Math.abs((i % SIZE) - (middle % SIZE)) < 4 && Math.abs(((i / SIZE) | 0) - ((middle / SIZE) | 0)) < 4;
    const local = { ...before, stream: before.stream.map((v, i) => (near(i) ? v * 0.5 : v)) };
    expect(explain(before, local, middle).join()).toMatch(/se corta en la seca: arriba/);
  });
});

describe('cadena trófica', () => {
  const kept = (now: Float32Array, then: Float32Array) => sum(now) / sum(then);

  it('sin bosque faltan aves, y las rapaces caen más y vuelven las últimas', () => {
    const eco = settled();
    const before = eco.state();
    eco.disturb('fell', SIZE / 2, SIZE / 2, 60);
    run(eco, 15);
    const birds = kept(eco.birds, before.birds);
    expect(birds).toBeLessThan(0.6);
    expect(kept(eco.raptors, before.raptors)).toBeLessThan(0.75 * birds);
    run(eco, 45);
    expect(kept(eco.birds, before.birds)).toBeGreaterThan(birds + 0.1);
    expect(kept(eco.raptors, before.raptors)).toBeLessThan(kept(eco.birds, before.birds));
    // Más de un siglo para volver a ser casi las de una isla intacta, que también sufre ciclones.
    run(eco, 90);
    const intact = settled();
    run(intact, 150);
    expect(kept(eco.raptors, intact.raptors)).toBeGreaterThan(0.85);
  });

  it('los tiburones caen después que los peces, y tardan más de una década en volver', () => {
    const eco = settled();
    const before = eco.state();
    eco.coral.fill(0.05);
    run(eco, 1);
    expect(kept(eco.sharks, before.sharks)).toBeGreaterThan(kept(eco.fish, before.fish));
    run(eco, 9);
    expect(kept(eco.sharks, before.sharks)).toBeLessThan(kept(eco.fish, before.fish));
    run(eco, 20);
    expect(kept(eco.sharks, before.sharks)).toBeGreaterThan(0.85);
  });

  it('las algas tapan el coral muerto solo si faltan peces que se las coman, y lo frenan', () => {
    const after = (fished: boolean) => {
      const eco = settled();
      const reefs = [...eco.fish.keys()].filter((i) => eco.fish[i] > 0);
      for (const i of reefs) eco.coral[i] = 0.05;
      for (let y = 0; y < 8; y++) {
        if (fished) for (const i of reefs) eco.fish[i] = 0;
        eco.step();
      }
      const mean = (field: Float32Array) => sum(reefs.map((i) => field[i]) as unknown as Float32Array) / reefs.length;
      return { algae: mean(eco.algae), coral: mean(eco.coral) };
    };
    const [grazed, bare] = [after(false), after(true)];
    // En Moorea, con peces, las algas se quedaron por debajo del 10 %.
    expect(grazed.algae).toBeLessThan(0.1);
    expect(bare.algae).toBeGreaterThan(0.3);
    expect(bare.coral).toBeLessThan(0.75 * grazed.coral);
  });

  it('una ladera talada se explica hasta el arrecife: barro, agua turbia y menos peces', () => {
    const eco = Ecosystem.of(generateIsland(hashSeed('ola'), 512))();
    const before = eco.state();
    const at = (i: number) => ((i / 256) | 0) * 2 * 512 + (i % 256) * 2;
    for (const [dx, dy] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) eco.disturb('fell', 195 + dx, 170 + dy, 11);
    run(eco, 3);
    const now = eco.state();
    const told = [...now.mud.keys()].filter((i) => murkiness(before, now, i) > 0.15 && before.fish[i] < 0.05).map((i) => explain(before, now, at(i)).join());
    expect(told.length).toBeGreaterThan(5);
    expect(told.filter((text) => /Ese barro llega al arrecife cercano/.test(text)).length).toBeGreaterThan(0.8 * told.length);
    // Mientras el barro los echa, no puede decir que el agua ya está clara.
    const worst = [...now.fish.keys()].filter((i) => before.fish[i] > 0.05 && Math.hypot((i % 256) - 67, ((i / 256) | 0) - 78) < 12)
      .reduce((a, b) => (now.fish[a] / before.fish[a] < now.fish[b] / before.fish[b] ? a : b));
    expect(wildlife(before, now, at(worst))[0]).toMatch(/Queda el \d+ % de los peces: el barro/);
  });

  it('donde todo sigue igual no hay nada que contar, solo quién vive allí', () => {
    const now = settled().state();
    const wooded = [...now.birds.keys()].filter((i) => now.birds[i] > 0.8 && now.bats[i] > 0.8);
    for (const i of wooded.filter((_, k) => k % 97 === 0)) {
      expect(wildlife(now, now, base(256 / ECO_SCALE, i))).toEqual([]);
      expect(residents(now, now, base(256 / ECO_SCALE, i))).toMatch(/^Viven aquí: aves/);
    }
  });

  it('si el suelo aguanta sin bosque, dice por qué', () => {
    const eco = settled();
    const before = eco.state();
    const flat = [...before.soil.keys()].filter((i) => before.soil[i] > 0.95 && before.forest[i] > 0.8 && before.mangrove[i] === 0)[0];
    eco.disturb('fell', (flat % eco.size) * 2, ((flat / eco.size) | 0) * 2, 8);
    run(eco, 5);
    expect(explain(before, eco.state(), base(eco.size, flat)).join()).toMatch(/El suelo aguanta: en llano/);
  });

  it('sin tocar la isla, los depredadores aguantan dos siglos', () => {
    const eco = settled(2);
    const before = eco.state();
    let [raptors, sharks] = [0, 0];
    for (let y = 0; y < 200; y++) {
      eco.step();
      raptors += kept(eco.raptors, before.raptors) / 200;
      sharks += kept(eco.sharks, before.sharks) / 200;
    }
    expect(raptors).toBeGreaterThan(0.85);
    expect(sharks).toBeGreaterThan(0.85);
  });
});

describe('campos del estado', () => {
  it('state() devuelve todos los campos declarados, copiados', () => {
    const eco = Ecosystem.of(generateIsland(hashSeed('sevilla'), SIZE))();
    const declared = lifeFields(eco.size);
    const [state, again] = [eco.state(), eco.state()];
    expect(Object.keys(state)).toEqual(Object.keys(declared));
    for (const name of Object.keys(declared) as (keyof LifeState)[]) {
      // El agua y el barro de los ríos van por celda de la malla base; el resto, del ecosistema.
      const side = name === 'stream' || name === 'silt' ? SIZE : eco.size;
      expect(state[name], name).toHaveLength(side * side);
      expect(state[name], name).toEqual(eco[name]);
      expect(state[name].buffer, name).not.toBe(eco[name].buffer);
      expect(state[name].buffer, name).not.toBe(again[name].buffer);
    }
  });
});

describe('lo que usan las reglas del juego', () => {
  it('una copia vive la misma historia y no toca el original', () => {
    const eco = settled();
    const before = eco.state();
    const copy = eco.fork();
    const years = run(copy, 10);
    expect(eco.state()).toEqual(before);
    expect(run(eco, 10)).toEqual(years);
    expect(eco.state()).toEqual(copy.state());
  });

  it('talar celdas da la madera del bosque que había y labrar quita además la hierba', () => {
    const eco = settled();
    const cell = slopeLike(eco, islands[0], 0.2);
    const [forest, grass] = [eco.forest[cell], eco.grass[cell]];
    expect(eco.clear([cell])).toBeCloseTo(forest * 0.97, 4);
    expect(eco.till([cell])).toBeGreaterThan(0);
    expect(eco.grass[cell]).toBeCloseTo(grass * 0.3, 5);
  });

  it('los años de temporal se saben antes de vivirlos', () => {
    const eco = settled();
    for (let year = 1; year <= 60; year++) {
      const { cyclone, greatFlood } = eco.step();
      if (year > 1) expect(strikes(eco.climateSeed, year)).toBe(cyclone > 0 || greatFlood);
    }
  });
});
