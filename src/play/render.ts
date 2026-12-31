import { islandName } from '../names';
import type { Cause, End, Turn, View } from '../tribe/game';
import { BUILT, CANOE_WOOD, FELLED, FOOD_TASKS, HORIZON, KEPT, MIN_PEOPLE, SAIL, TASKS, type Plan, type Season, type Task } from '../tribe/rules';
import type { SiteId } from '../tribe/world';
import { food, harvest } from '../tribe/yields';
import type { Screen } from './play';

const SITES: Record<SiteId, { name: string; text: string }> = {
  valley: { name: 'Vega', text: 'La tierra más fértil, donde el río se sale.' },
  coast: { name: 'Costa', text: 'A la orilla, con el mayor arrecife para pescar.' },
  highland: { name: 'Alto', text: 'A salvo de las crecidas, y pobre.' },
};
const TASK_TEXT: Record<Task, { name: string; text: string }> = {
  gather: { name: 'Recolectar', text: 'Comida del bosque.' },
  fish: { name: 'Pescar', text: 'Comida del arrecife.' },
  farm: { name: 'Cultivar', text: 'Comida del suelo; sin lluvia se pierde. Deja la parcela sin bosque.' },
  fell: { name: 'Talar', text: `Cada persona tala ${FELLED} celdas de bosque: madera para la canoa, y suelo al aire.` },
  build: { name: 'Canoa', text: `Cada persona labra ${BUILT} celdas de madera; la canoa pide ${CANOE_WOOD}.` },
};
const SEASON_TEXT: Record<Season, string> = { rains: 'antes de las lluvias', dry: 'antes de la seca' };
const CAUSE_TEXT: Record<Cause, string> = {
  sailed: 'habéis zarpado en la gran canoa',
  drought: 'la sequía',
  cyclone: 'los ciclones',
  flood: 'las crecidas excepcionales',
  exhausted: 'la isla agotada: su bosque, su pesca o su suelo dan menos que al llegar',
  allocation: 'el reparto: poca gente buscando comida',
  time: `han pasado ${HORIZON} años sin zarpar`,
};

const num = (v: number) => (Math.round(v * 10) / 10).toLocaleString('es', { useGrouping: false });
const percent = (v: number) => `${Math.round(100 * v)} %`;
const count = (n: number, one: string, many: string) => `${num(n)} ${num(n) === '1' ? one : many}`;
const people = (n: number) => count(n, 'persona', 'personas');
const rations = (n: number) => count(n, 'ración', 'raciones');

/** Qué avisan los alisios: antes de las lluvias, de este año; en la seca, del que viene. */
function windsText({ tradeWinds, season }: View): string {
  const rains = season === 'rains';
  if (tradeWinds === 'none') return `Los alisios ${rains ? 'soplaron' : 'soplan'} como siempre: nada anuncia un año seco.`;
  const how = tradeWinds === 'clear' ? 'muy flojos' : 'flojos';
  return rains ? `En la última seca los alisios vinieron ${how}: este año puede ser seco.` : `Los alisios vienen ${how}: el año que viene puede ser seco.`;
}

function readings(view: View): string {
  return `<ul class="readings">
    <li>${windsText(view)}</li>
    ${view.rain === null ? '' : `<li>Este año ha llovido el ${percent(view.rain)} de lo normal.</li>`}
    <li>Bosque alrededor: ${percent(view.forest)} del que había al llegar. Quedan ${view.woods} celdas por talar.</li>
    <li>Pesca: ${percent(view.fish)} de la que había al llegar.</li>
    <li>${percent(view.flooded)} de lo sembrado está donde llegaría una crecida excepcional.</li>
  </ul>`;
}

/** Lo que rinde cada tarea de comida en esta estación si no falta lluvia. */
function yieldsText(view: View, task: Task): string {
  if (task !== 'gather' && task !== 'fish' && task !== 'farm') return '';
  const { first, cap } = view.yields[task];
  return ` La primera persona trae ${rations(first)}; entre todas, menos de ${num(cap)}.`;
}

/** Lo que daría el reparto: la lluvia solo se cuenta cuando ya ha caído. */
function estimate(view: View, plan: Plan): string {
  const sent = TASKS.reduce((a, task) => a + plan[task], 0);
  const got = food(plan, view.yields, view.rain === null ? undefined : harvest(view.rain));
  const when = view.rain === null ? 'En un año de lluvia normal y sin golpes' : 'Con lo que ha llovido';
  return `<p class="free">Sin tarea: <strong>${view.people - sent}</strong> de ${view.people}.</p>
    <p>${when}, este reparto trae ${rations(got)}. Se comen ${rations(view.people)} y hay ${rations(view.food)} guardadas.</p>`;
}

function status(view: View): string {
  return `<dl class="status">
    <div><dt>Gente</dt><dd>${view.people}</dd></div>
    <div><dt>Comida</dt><dd>${num(view.food)}</dd></div>
    <div><dt>Canoa</dt><dd>${percent(view.canoe)}</dd></div>
    <div><dt>Madera sin labrar</dt><dd>${num(view.wood)}</dd></div>
  </dl>`;
}

/** Qué ha pasado en la estación y por qué. */
export function report(turn: Turn): string {
  const rains = turn.season === 'rains';
  const lines = [];
  if (rains) lines.push(`Ha llovido el ${percent(turn.rain)} de lo normal.`);
  if (turn.cyclone || turn.greatFlood) {
    const what = turn.cyclone && turn.greatFlood ? 'un ciclón y una crecida excepcional' : turn.cyclone ? 'un ciclón' : 'una crecida excepcional';
    const gone = [
      `${rations(turn.lost.food)} de la despensa`,
      `${rations(turn.lost.harvest)} de lo que se iba a traer`,
      `${percent(turn.lost.canoe)} de la canoa`,
      people(turn.struck),
    ];
    lines.push(`<strong>Ha habido ${what}. Se ha llevado ${gone.join(', ')}.</strong>`);
  }
  if (turn.drought >= 0.5) lines.push(`La falta de lluvia ha quitado ${rations(turn.drought)}.`);
  lines.push(`Se han traído ${rations(turn.harvested)}.`);
  if (turn.felled) lines.push(`Se han talado ${count(turn.felled, 'celda', 'celdas')} de bosque.`);
  const starved = turn.deaths - turn.struck;
  if (turn.hunger) {
    lines.push(`<strong>Faltaron ${rations(turn.short)} y ${starved === 1 ? 'ha muerto' : 'han muerto'} ${people(starved)} de hambre.</strong> La causa que más ha pesado: ${CAUSE_TEXT[turn.hunger]}.`);
  } else lines.push('Nadie ha pasado hambre.');
  if (turn.births) lines.push(`Ha sobrado comida y ${turn.births === 1 ? 'ha nacido' : 'han nacido'} ${people(turn.births)}.`);
  return lines.map((line) => `<p>${line}</p>`).join('');
}

const happened = (turn: Turn) => `<section class="report"><h2>Qué ha pasado</h2>${report(turn)}</section>`;

function sites(all: Record<SiteId, View>): string {
  const cards = (Object.keys(SITES) as SiteId[]).map((id) => {
    const view = all[id];
    const yields = FOOD_TASKS.map((task) => `<li>${TASK_TEXT[task].name}:${yieldsText(view, task)}</li>`).join('');
    return `<section class="card"><h2>${SITES[id].name}</h2><p>${SITES[id].text}</p>${readings(view)}<ul>${yields}</ul>
      <button type="button" class="primary" data-site="${id}">Vivir en ${SITES[id].name.toLowerCase()}</button></section>`;
  });
  const { people: n, food: stored } = all.valley;
  return `<p>Una tribu de ${people(n)} llega con ${rations(stored)} a una isla donde nadie ha vivido. Gana si zarpa en la gran canoa:
    terminada, con al menos ${SAIL.people} personas y ${SAIL.rations} raciones por persona. Pierde con menos de ${MIN_PEOPLE} personas
    o si pasan ${HORIZON} años. Cada persona come una ración por estación, y de lo que sobra aguanta el ${percent(KEPT)}.</p>
    <h2>Dónde vivir</h2>${cards.join('')}`;
}

function decision(view: View, plan: Plan): string {
  const sent = TASKS.reduce((a, task) => a + plan[task], 0);
  const rows = TASKS.map((task) => {
    const { name, text } = TASK_TEXT[task];
    const button = (delta: number, label: string, off: boolean, what: string) =>
      `<button type="button" data-task="${task}" data-delta="${delta}" aria-label="${what} en ${name}"${off ? ' disabled' : ''}>${label}</button>`;
    return `<li><div><strong>${name}</strong><small>${text}${yieldsText(view, task)}</small></div>
      <div class="stepper">${button(-5, '−5', !plan[task], 'Cinco menos')}${button(-1, '−', !plan[task], 'Una persona menos')}
      <output>${plan[task]}</output>${button(1, '+', sent >= view.people, 'Una persona más')}${button(5, '+5', sent >= view.people, 'Cinco más')}</div></li>`;
  });
  return `<section><h2>Año ${view.year}, ${SEASON_TEXT[view.season]}</h2>${readings(view)}
    <ul class="tasks">${rows.join('')}</ul>${estimate(view, plan)}
    <button type="button" class="primary" data-decide>${view.season === 'rains' ? 'Que lleguen las lluvias' : 'Que pase la seca'}</button></section>`;
}

/** El año ha acabado: aquí se puede parar. */
function yearEnd(view: View, last: Turn): string {
  return `${happened(last)}<section class="card"><h2>Fin del año ${last.year}</h2>
    <p>Lo siguiente: repartir a la gente antes de las lluvias del año ${view.year}. ${windsText(view)}</p>
    <button type="button" class="primary" data-resume>Empezar el año ${view.year}</button></section>`;
}

function ending(end: End, last: Turn): string {
  const how = end.won ? `Ganada: ${CAUSE_TEXT.sailed}.` : `Perdida. Causa: ${CAUSE_TEXT[end.cause]}.`;
  return `${happened(last)}<section class="card"><h2>Fin de la partida, en el año ${last.year}</h2><p><strong>${how}</strong></p></section>`;
}

/** La pantalla entera, en HTML. */
export function render(screen: Screen): string {
  if (screen.step === 'loading') return '<p role="status">Preparando la isla… Tarda unos segundos.</p>';
  const title = `<h1>${islandName(screen.seed)}</h1>`;
  if (screen.step === 'sites') return title + sites(screen.sites);
  if (screen.step === 'end') {
    return `${title}${status(screen.view)}${ending(screen.end, screen.last)}
      <section><h2>Resumen para enviar</h2><p>No lleva datos tuyos.</p>
      <textarea readonly rows="6" aria-label="Resumen de la partida">${JSON.stringify(screen.summary)}</textarea>
      <button type="button" data-copy>Copiar resumen</button>
      <button type="button" class="primary" data-again>Otra partida, en otra isla</button></section>`;
  }
  const { view, plan, last, pause, site } = screen;
  const body = pause ? yearEnd(view, last!) : (last ? happened(last) : '') + decision(view, plan);
  return `${title}<p>Poblado: ${SITES[site].name.toLowerCase()}.</p>${status(view)}${body}`;
}
