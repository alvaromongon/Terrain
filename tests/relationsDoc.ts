import { MEASURES, RELATIONS, THINGS, type Measure, type Relation, type Thing, type ThingId } from '../src/tribe/relations';

const WEARS = { use: 'por salida', season: 'por estación', cyclone: 'con un ciclón fuerte', flood: 'con una crecida excepcional' } as const;

const num = (v: number) => String(v).replace('.', ',');
const percent = (v: number) => `${Math.round(100 * v)} %`;
const table = (head: string[], rows: string[][]) => [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

/** Una flecha por cada par de cosas: con una por relación, el dibujo se enreda. */
function diagram(): string {
  const arrows = new Map<string, Relation[]>();
  for (const r of RELATIONS) {
    const key = `${r.from} ${r.kind === 'reuse' || r.kind === 'wear' ? '-.->' : '-->'} ${r.to}`;
    arrows.set(key, [...(arrows.get(key) ?? []), r]);
  }
  return [
    '```mermaid',
    'flowchart LR',
    ...Object.entries(THINGS).map(([id, { name, text }]) => `  ${id}["${name}${text && `<br/>${text}`}"]`),
    ...[...arrows].map(([key, all]) => {
      const [from, arrow, to] = key.split(' ');
      return `  ${from} ${arrow}|"${all.map((r) => r.text).join('<br/>')}"| ${to}`;
    }),
    '```',
  ].join('\n');
}

function start({ start: value, built }: Thing): string {
  if (value === undefined) return '—';
  return built ? `estado ${percent(value)}` : num(value);
}

function wears({ wears: wear }: Thing): string {
  return wear ? (Object.keys(WEARS) as (keyof typeof WEARS)[]).filter((k) => wear[k]).map((k) => `${percent(wear[k]!)} ${WEARS[k]}`).join('; ') : '—';
}

function amount({ amount: value, unit, hands, floor }: Relation): string {
  const parts = [];
  if (value !== undefined) parts.push(`${num(value)} ${unit}`);
  if (hands) parts.push(`${num(hands)} personas-estación de trabajo`);
  if (floor) parts.push(`siempre para ${floor} personas`);
  return parts.join('; ') || 'lo que dé la isla';
}

/** `docs/relaciones.md` entero. */
export function relationsDoc(): string {
  const { ill, dies, births } = THINGS.people;
  const ids = (Object.keys(THINGS) as ThingId[]).filter((id) => THINGS[id].start !== undefined);
  return `# Las relaciones del juego

<!-- Generado desde src/tribe/relations.ts. No lo edites a mano. -->

Qué se crea, se usa, se gasta, se arregla y se aprovecha en la próxima versión de la [dinámica](dinamica.md). **Se genera desde \`src/tribe/relations.ts\`**: cambia los datos y ejecuta \`npx vitest run tests/relations.test.ts -u\`. Si no coinciden, los tests fallan.

Los números son estimaciones sin probar, y las reglas versión 1, las que se juegan hoy, todavía no los leen.

## El diagrama

Las flechas de puntos son lo que se gasta y lo que se aprovecha al desmontar.

${diagram()}

## Las cosas

Usar algo lo gasta. Si no se arregla, se rompe. Lo construido se puede desmontar: da material para otra cosa, y se pierde.

${table(['Cosa', 'Al llegar', 'Se gasta'], ids.map((id) => [`**${THINGS[id].name}**`, start(THINGS[id]), wears(THINGS[id])]))}

Con los alisios flojos, que avisan de un año seco, cada salida gasta la canoa al ${percent(THINGS.weather.calm!)} de lo normal. Que el mar esté entonces más en calma es una suposición sin comprobar.

## La gente

- **Siempre hay quien enferma**: el ${percent(ill!.always)} en cada estación. Con hambre se suma un ${percent(ill!.hungry)}, y sin sitio en el refugio, un ${percent(ill!.crowded)}.
- De los enfermos muere el ${percent(dies!)}. Cada uno guarda su causa: mala suerte, hambre o hacinamiento.
- Si hay comida y sitio, nace un ${percent(births!)} al año.

## Las relaciones

Una persona-estación es el trabajo de una persona durante una estación. La canoa llega a medias y hace falta casi nueva para salir: esa diferencia es lo primero que hay que trabajar.

${table(['De', 'A', 'Qué', 'Cuánto', 'Sostiene'], RELATIONS.map((r) => [THINGS[r.from].name, THINGS[r.to].name, r.text, r.kind === 'wear' ? 'ver «Las cosas»' : amount(r), r.supports.join(', ')]))}

## Qué sostiene cada medida

Las medidas son las de la [spec](https://github.com/alvaromongon/Terrain/issues/59). Que una relación la sostenga es lo que se espera; lo que sale de verdad lo dirá [el marcador](marcador.md).

${table(['Medida', 'Relaciones'], (Object.keys(MEASURES) as Measure[]).map((m) => [`${m}, ${MEASURES[m]}`, RELATIONS.filter((r) => r.supports.includes(m)).map((r) => `${THINGS[r.from].name} → ${THINGS[r.to].name}: ${r.text}`).join('<br>')]))}
`;
}
