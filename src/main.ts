import { BIOMES, PEAK_METERS, temperature } from './gen/biomes';
import type { Island } from './gen/island';
import { hashSeed } from './gen/random';
import { isCoast, Landing, navigable, seaZone, TIDE_RANGE, type SeaZone } from './gen/sea';
import type { LifeMessage, WorkerRequest, WorkerResponse } from './gen/worker';
import { slopeAt, soilLevel, steepness, type SoilLevel, type Steepness } from './gen/soil';
import { fineAshAt, oldLavaAt, type Volcanism } from './gen/volcanoes';
import { FLOOD_YEARLY, floodLevel, isTorrent, permanentWaterDistance, type FloodLevel, type Season } from './gen/seasons';
import { ECO_SCALE, type Asked, type Disturbance, type LifeState, VERY_DRY } from './gen/ecosystem';
import { groundLeft, ASH_BOOST, DRY_BED, explain, LOAM_BOOST, LOAM_FELT, residents, wildlife, streamLeft } from './gen/explain';
import { braked, Clock, dateAt, DEFAULT_PACE, PACES, seasonAt, tideAt, weatherAt } from './clock';
import { islandName } from './names';
import { IslandView } from './scene/view';

const SIZE = 512;
/** Lado del mapa en km; una celda son unos 80 m. */
const MAP_KM = 40;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const seedInput = $<HTMLInputElement>('seed');
const status = $('status');
const info = $('info');
const infoText = $('info-text');

/** `?carga`: prueba de carga con casas y personas de mentira, siempre en la misma isla. */
const loadTesting = new URLSearchParams(location.search).has('carga');

let view: IslandView | null = null;
let worker: Worker | null = null;
let island: Island | null = null;
/** El ecosistema en el año 0 y ahora. */
let origin: LifeState | null = null;
let life: LifeState | null = null;
let ask: (request: WorkerRequest) => void = () => {};

function fail(message: string): void {
  status.textContent = message;
  status.classList.remove('done');
}

function load(text: string, replace = false): void {
  const url = `#${encodeURIComponent(text)}`;
  if (replace) history.replaceState(null, '', url);
  else if (location.hash !== url) history.pushState(null, '', url);
  seedInput.value = text;
  info.hidden = true;
  status.textContent = 'Levantando la isla…';
  status.classList.remove('done');

  // El worker sigue vivo mientras se ve la isla: calcula el detalle de cerca.
  worker?.terminate();
  worker = new Worker(new URL('./gen/worker.ts', import.meta.url), { type: 'module' });
  const current = worker;
  ask = (request) => current.postMessage(request);
  resetYears();
  worker.onerror = () => fail('No se ha podido generar la isla. Prueba con otra semilla.');
  worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
    if (data.type === 'chunk') {
      view!.receive(data);
      return;
    }
    if (data.type === 'life') {
      receiveLife(data);
      return;
    }
    island = data.island;
    view!.show(island, data.chunks, (cx, cy, level) => ask({ type: 'chunk', cx, cy, level }));
    describe(island);
    document.body.dataset.generationMs = String(Math.round(data.milliseconds));
    status.classList.add('done');
    if (loadTesting) void import('./scene/loadTest').then(({ showLoadTest }) => showLoadTest(view!, data.island));
  };
  ask({ type: 'island', seed: hashSeed(text), size: SIZE });
}

/** Radio de una tala o un incendio, en celdas: algo menos de un kilómetro. */
const REACH = 11;
const news = $('news');
const stats = $('stats');
const play = $<HTMLButtonElement>('play');
const tools = [...document.querySelectorAll<HTMLButtonElement>('.tool')];
let playing = false;
let tool: Disturbance | null = null;

const clock = new Clock();
/** Solo un año en camino a la vez: el reloj no pasa al siguiente hasta tener el actual. */
let waiting = false;
/** Cómo acaba el año en curso: se calcula al empezar y se enseña en plena seca. */
let outcome: LifeMessage | null = null;
/** Lluvia del año en curso; 1, lo normal. */
let rain = 1;
/** Si este año trae una crecida excepcional, si trae algún gran temporal, y los pedidos para el que viene. */
let great = false;
let storm = false;
let asked: Asked = {};
/** Lo que ha pasado este año. */
let event = '';

const forced = (name: string) => document.querySelector<HTMLInputElement>(`[name=${name}]:checked`)?.value ?? '';
const SEASON_TEXT: Record<Season, string> = { rains: 'lluvias', flood: 'crecida', dry: 'seca' };

function reveal(): void {
  if (!outcome) return;
  const life = outcome;
  outcome = null;
  const { cyclone = 0, greatFlood = false, nino = 0, rain = 1 } = life.report ?? {};
  if (cyclone || greatFlood) {
    event = [...(cyclone ? [cyclone > 0.75 ? 'ciclón muy fuerte' : 'ciclón'] : []), ...(greatFlood ? ['crecida excepcional'] : [])].join(' y ');
    notify(`Año ${life.year}: ${event}`);
  } else if (nino > 0.8) notify(`Año ${life.year}: El Niño fuerte${rain < VERY_DRY ? ', muy seco' : ''}`);
  showLife(life);
}

const pace = $<HTMLInputElement>('pace');
const brake = $<HTMLInputElement>('brake');
/** Lo más deprisa que deja ir el freno, como posición en `PACES`. */
let limit = PACES.length - 1;
/** La velocidad que ha elegido el jugador; con el freno, el mando enseña la real y esta espera. */
let chosen = DEFAULT_PACE;
let shownPace = '';

/** Pone la velocidad elegida o, con el freno, la que deja ver lo que se tiene cerca. */
function setPace(): void {
  let now = chosen;
  if (brake.checked && view) ({ pace: now, limit } = braked(chosen, view.camera.reach, limit));
  else limit = PACES.length - 1;
  clock.pace = PACES[now];
  const held = now < chosen;
  const text = held ? 'Frenado: aléjate o quita el freno en Pruebas'
    : now === limit && limit < PACES.length - 1 ? 'Tan cerca, no va más deprisa' : clock.pace.shows;
  // Se llama en cada fotograma: el texto solo se toca cuando cambia.
  if (shownPace === clock.pace.name + text) return;
  shownPace = clock.pace.name + text;
  pace.value = String(now);
  pace.disabled = held;
  $('speed').querySelector('output')!.textContent = `1 s = ${clock.pace.name}`;
  $('speed').querySelector('small')!.textContent = text;
  $('speed').classList.toggle('braked', held);
}

/** Un fotograma: corre el reloj y pone el tiempo que toca. */
function tick(dt: number): void {
  setPace();
  if (playing && clock.advance(dt, !waiting)) {
    // A cámara lenta puede cambiarse de velocidad con un año aún sin enseñar.
    reveal();
    event = '';
    great = storm = false;
    waiting = true;
    ask({ type: 'year', asked });
    provoke({});
  }
  if (clock.reckoned || (storm && clock.flooded)) reveal();
  const { time, pace } = clock;
  const season = forced('season');
  const weather = season ? { dry: Number(season === 'dry'), flood: Number(season === 'flood') } : weatherAt(time, rain, pace, great);
  const tide = forced('tide');
  view!.setWeather(weather.dry, weather.flood, tide ? Number(tide) : tideAt(time, pace));
  if (!origin) return;
  const now = playing || time > 0 ? seasonAt(time, rain, pace) : null;
  const text = [dateAt(time, pace), ...(now && !(now === 'dry' && event.startsWith('muy seco')) && !(now === 'flood' && great) ? [SEASON_TEXT[now]] : []), ...(event ? [event] : [])].join(' · ');
  if (news.textContent !== text) news.textContent = text;
}

const notice = $('notice');
let noticeEnd = 0;
/** Avisa de algo que, a esta velocidad, podría pasar sin verse. */
function notify(text: string): void {
  notice.textContent = text;
  notice.hidden = false;
  clearTimeout(noticeEnd);
  noticeEnd = window.setTimeout(() => (notice.hidden = true), 6000);
}

/** Cambia los temporales pedidos para el año que viene. */
const provokers = document.querySelectorAll<HTMLButtonElement>('.provoke');
const stormOf = (button: HTMLButtonElement) => button.dataset.storm as keyof Asked;
function provoke(next: Asked): void {
  asked = next;
  for (const button of provokers) button.setAttribute('aria-pressed', String(Boolean(asked[stormOf(button)])));
}
for (const button of provokers) button.addEventListener('click', () => provoke({ ...asked, [stormOf(button)]: !asked[stormOf(button)] }));

function setPlaying(on: boolean): void {
  playing = on;
  document.body.classList.toggle('playing', on);
  const label = on ? 'Parar' : 'Pasar años';
  play.querySelector('i')!.textContent = on ? '❚❚' : '▶';
  play.querySelector('span')!.textContent = label;
  play.setAttribute('aria-label', label);
}

const mode = $('mode');
const undo = $<HTMLButtonElement>('undo');
/** Si los años pasaban al coger la herramienta, siguen al soltarla. */
let resume = false;
/** Mientras se elige dónde talar o quemar, el tiempo espera: así todo se puede deshacer. */
function setTool(next: Disturbance | null): void {
  if (next && !tool) {
    resume = playing;
    setPlaying(false);
    info.hidden = true;
  }
  const back = !next && tool && resume;
  tool = next;
  view?.aim(null);
  mode.hidden = !next;
  if (next) {
    document.body.dataset.tool = next;
    mode.querySelector('strong')!.textContent = next === 'fell' ? 'Talando.' : 'Quemando.';
  } else delete document.body.dataset.tool;
  for (const button of tools) button.setAttribute('aria-pressed', String(button.dataset.tool === next));
  if (back) setPlaying(true);
}
function resetYears(): void {
  origin = life = null;
  waiting = false;
  outcome = null;
  clock.time = 0;
  rain = 1;
  great = storm = false;
  provoke({});
  notice.hidden = true;
  event = '';
  resume = false;
  undo.disabled = true;
  coral = 1;
  setTool(null);
  setPlaying(false);
  for (const button of [play, ...tools]) button.disabled = true;
  news.textContent = 'Asentando el ecosistema…';
  stats.textContent = '';
}

const total = (field: Float32Array) => field.reduce((a, b) => a + b, 0);

/** Coral que queda: solo se sabe al pasar un año. */
let coral = 1;

/** Cómo viene el año: El Niño y La Niña solo se nombran si se notan. */
function yearText(rain: number, nino: number): string {
  const text = rain < VERY_DRY ? 'muy seco' : rain < 0.85 && nino > 0.5 ? 'seco' : rain > 1.1 ? 'lluvioso' : '';
  const cause = nino > 0.5 ? 'El Niño' : nino < 0 ? 'La Niña' : '';
  return text && cause ? `${text} por ${cause}` : text || cause;
}

function receiveLife(message: LifeMessage): void {
  if (message.change === 'year') {
    waiting = false;
    rain = message.report!.rain;
    great = message.report!.greatFlood;
    storm = great || message.report!.cyclone > 0;
    event = storm ? '' : yearText(rain, message.report!.nino);
    outcome = message;
  } else showLife(message);
}

function showLife({ year, state, report, change, undos }: LifeMessage): void {
  undo.disabled = undos === 0;
  coral = report?.coral ?? coral;
  if (!origin) for (const button of [play, ...tools]) button.disabled = false;
  origin ??= state;
  life = state;
  view!.setLife(state, year, change);
  const share = (v: number) => (100 * v).toLocaleString('es', { maximumFractionDigits: 1 });
  const kept = (field: 'forest' | 'soil' | 'humus' | 'birds' | 'fish' | 'raptors' | 'sharks') => share(total(state[field]) / total(origin![field]));
  if (report && report.burnt > 0.005) event = event ? `${event}, incendios` : 'incendios';
  // De dos en dos: caben sin partirse y sin mover el menú.
  stats.textContent = `Bosque ${kept('forest')} % · aves ${kept('birds')} %\nSuelo ${kept('soil')} % · mantillo ${kept('humus')} %\nCoral ${share(coral)} % · peces ${kept('fish')} %\nRapaces ${kept('raptors')} % · tiburones ${kept('sharks')} %`;
}

play.addEventListener('click', () => {
  // Con una herramienta en la mano, darle al tiempo es soltarla.
  if (tool) {
    resume = false;
    setTool(null);
  }
  setPlaying(!playing);
});

pace.max = String(PACES.length - 1);
pace.value = String(DEFAULT_PACE);
pace.addEventListener('input', () => {
  // Con el freno puesto, el mando no pasa del límite: así no se bloquea al arrastrarlo.
  chosen = Math.min(Number(pace.value), limit);
  pace.value = String(chosen);
  setPace();
});
setPace();

for (const button of tools) {
  button.addEventListener('click', () => setTool(tool === button.dataset.tool ? null : (button.dataset.tool as Disturbance)));
}

undo.addEventListener('click', () => ask({ type: 'undo' }));
$('done').addEventListener('click', () => setTool(null));
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (tool) setTool(null);
  else info.hidden = true;
});

const VOLCANISM_TEXT: Record<Volcanism, string> = {
  active: 'volcán activo', dormant: 'volcán apagado', none: 'sin volcán',
};

function describe({ seed, height, rivers, volcanism }: Island): void {
  let land = 0;
  for (const h of height) if (h > 0) land++;
  const km2 = Math.round((land / height.length) * MAP_KM * MAP_KM);
  const name = islandName(seed);
  $('name').textContent = name;
  $('facts').textContent = `${km2} km² · ${rivers.length} ríos, ${rivers.filter(isTorrent).length} se secan · ${VOLCANISM_TEXT[volcanism]}`;
  document.title = `${name} · Terrain`;
}

const LAYERS = ['soil', 'slope', 'landing', 'risk'] as const;
const showLayers = () => {
  for (const id of LAYERS) {
    const box = $<HTMLInputElement>(id);
    (box.closest('label')!.nextElementSibling as HTMLElement).hidden = !box.checked;
    view?.setLayer(id, box.checked);
  }
};
for (const id of LAYERS) $(id).addEventListener('change', showLayers);
// En pantallas pequeñas manda el mapa: el panel empieza plegado y guarda también los controles de la isla.
const small = matchMedia('(max-width: 720px), (max-height: 520px)');
const panel = $<HTMLDetailsElement>('panel');
function arrange(): void {
  panel.open = !small.matches;
  if (small.matches) panel.append($('controls'));
  else $('years').after($('controls'));
}
small.addEventListener('change', arrange);
panel.addEventListener('toggle', () => panel.open && (info.hidden = true));
arrange();

const LANDING_TEXT: Record<Landing, string> = {
  [Landing.None]: 'Una canoa no puede desembarcar aquí',
  [Landing.Rough]: 'Desembarco peligroso: rompe el oleaje',
  [Landing.HighTide]: 'Desembarco solo con marea alta',
  [Landing.Always]: 'Desembarco con cualquier marea',
};
const ZONE_NAME: Record<SeaZone, string> = {
  open: 'Mar abierto', shelf: 'Mar costero', lagoon: 'Laguna', reef: 'Arrecife', flat: 'Bajío',
};

/** Lo que se cuenta de un sitio: cómo es, qué le ha pasado y quién vive en él. */
interface Report {
  facts: string[];
  changes: string[];
  life: string;
}
const lifeReport = (cell: number): Pick<Report, 'changes' | 'life'> =>
  origin && life ? { changes: [...explain(origin, life, cell), ...wildlife(origin, life, cell)], life: residents(origin, life, cell) } : { changes: [], life: '' };

function seaReport(island: Island, cell: number): Report {
  const passage = island.height[cell] > -TIDE_RANGE ? 'Al descubierto con marea baja'
    : navigable(island, true)[cell] ? 'Navegable con cualquier marea'
    : navigable(island, false)[cell] ? 'Navegable solo con marea alta' : 'Las canoas no pueden pasar';
  return { facts: [passage], ...lifeReport(cell) };
}

const FLOOD_TEXT: Record<FloodLevel, string> = {
  yearly: 'Se inunda cada año',
  rare: 'Se inunda en crecidas excepcionales',
  safe: 'A salvo de crecidas',
};

const SOIL_TEXT: Record<SoilLevel, string> = {
  none: 'No se puede cultivar', poor: 'Suelo pobre', fair: 'Suelo aceptable', good: 'Suelo bueno', rich: 'Suelo excelente',
};

const lifeCell = (island: Island, cell: number) =>
  (((cell / island.size) | 0) / ECO_SCALE | 0) * (island.size / ECO_SCALE) + (((cell % island.size) / ECO_SCALE) | 0);

/** Parte de la riqueza original que conserva la tierra de una celda. */
function soilLeft(cell: number): number {
  if (!island || !origin || !life) return 1;
  return groundLeft(origin, life, lifeCell(island, cell));
}

/** Calidad de la tierra y, si es buena, a qué se debe. */
function soilReport({ fertility, flood, volcanoes, size }: Island, cell: number): string {
  const at = lifeCell(island!, cell);
  const level = soilLevel(Math.min(1, fertility[cell] * soilLeft(cell) * (1 + Math.max(ASH_BOOST * (life?.ash[at] ?? 0), LOAM_BOOST * (life?.loam[at] ?? 0)))));
  const [x, y] = [(cell % size) / size, ((cell / size) | 0) / size];
  const reasons = [
    ...(oldLavaAt(volcanoes, x, y) > 0.4 ? ['lava antigua'] : fineAshAt(volcanoes, x, y) > 0.35 ? ['ceniza volcánica'] : []),
    ...(flood[cell] < FLOOD_YEARLY || (life?.loam[at] ?? 0) > LOAM_FELT ? ['limo de las crecidas'] : []),
  ];
  return SOIL_TEXT[level] + (level !== 'none' && level !== 'poor' && reasons.length ? `: ${reasons.join(' y ')}` : '');
}

const SLOPE_TEXT: Record<Steepness, string> = {
  flat: 'Llano', gentle: 'Pendiente suave', steep: 'Pendiente fuerte', cliff: 'Pendiente muy fuerte',
};

/** Lo que importa para asentarse: altura, pendiente, suelo, crecidas y agua en la estación seca. */
function siteReport(island: Island, cell: number): Report {
  const h = island.height[cell];
  const runs = (river: number) => !origin || !life || streamLeft(origin, life, river) >= DRY_BED;
  const water = (permanentWaterDistance(island, cell, runs) * MAP_KM) / island.size;
  const distance = water < 0.1 ? 'aquí mismo' : `a ${water.toLocaleString('es', { maximumFractionDigits: 1 })} km`;
  const slope = slopeAt(island.height, island.size, cell);
  const kind = steepness(slope);
  const wooded = (life?.forest[lifeCell(island, cell)] ?? 0) > 0.4;
  return {
    facts: [
      `${Math.round(h * PEAK_METERS)} m · ${Math.round(temperature(h))} °C de media`,
      `${SLOPE_TEXT[kind]}, ${Math.round((Math.atan(slope) * 180) / Math.PI)}°${wooded && (kind === 'steep' || kind === 'cliff') ? ': las raíces sujetan el suelo' : ''}`,
      soilReport(island, cell),
      `${FLOOD_TEXT[floodLevel(island, cell)]} · agua todo el año ${distance}`,
      ...(isCoast(island, cell) ? [LANDING_TEXT[island.landing[cell] as Landing]] : []),
    ],
    ...lifeReport(cell),
  };
}

function showReport(name: string, { facts, changes, life }: Report, e: PointerEvent): void {
  const line = (tag: string, text: string) => Object.assign(document.createElement(tag), { textContent: text });
  const list = document.createElement('ul');
  list.append(...changes.map((text) => line('li', text)));
  infoText.replaceChildren(
    line('strong', name), line('p', facts.join('\n')),
    ...(changes.length ? [line('h2', 'Qué ha cambiado'), list] : []),
    ...(life ? [line('p', life)] : []),
  );
  info.hidden = false;
  // Junto al cursor; en pantallas pequeñas, abajo, donde el dedo no lo tapa.
  info.style.left = small.matches ? '' : `${Math.max(12, Math.min(e.clientX + 14, innerWidth - info.offsetWidth - 12))}px`;
  info.style.top = small.matches ? '' : `${Math.max(12, Math.min(e.clientY + 14, innerHeight - info.offsetHeight - 12))}px`;
}

const randomSeed = () => Math.random().toString(36).slice(2, 8);
const seedFromUrl = () => {
  try {
    return decodeURIComponent(location.hash.slice(1)).slice(0, 40);
  } catch {
    return '';
  }
};

$('controls').addEventListener('submit', (e) => {
  e.preventDefault();
  panel.open = !small.matches && panel.open;
  load(seedInput.value.trim() || randomSeed());
});
$('random').addEventListener('click', () => {
  panel.open = !small.matches && panel.open;
  load(randomSeed());
});
$('share').addEventListener('click', async (e) => {
  const button = e.currentTarget as HTMLButtonElement;
  try {
    await navigator.clipboard.writeText(location.href);
    button.textContent = 'Enlace copiado';
  } catch {
    button.textContent = 'Copia la dirección de la barra';
  }
  setTimeout(() => (button.textContent = 'Copiar enlace'), 2000);
});
window.addEventListener('popstate', () => load(seedFromUrl() || randomSeed(), true));

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-turn]')) {
  const stop = () => view && (view.camera.turning = 0);
  button.addEventListener('pointerdown', () => view && (view.camera.turning = Number(button.dataset.turn)));
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, stop);
  // Teclado: cada pulsación gira un paso.
  button.addEventListener('click', (e) => {
    if (e.detail === 0 && view) view.camera.camera.inertialAlphaOffset += 0.05 * Number(button.dataset.turn);
  });
}

$('north').addEventListener('click', () => view?.camera.faceNorth());
$('tilt').addEventListener('click', () => view?.camera.nextTilt());

// La ayuda sobra en cuanto se empieza a navegar.
for (const type of ['pointerdown', 'wheel']) canvas.addEventListener(type, () => ($('help').hidden = true), { once: true, passive: true });

/** Lo que haría un clic en un punto del mapa: lo mismo decide el cursor que el clic. */
type Click = { act: 'close' } | { act: 'none' } | { act: 'inspect' | 'disturb'; island: Island; cell: number };
function clickAt(x: number, y: number, open: boolean): Click {
  const cell = view?.cellAt(x, y);
  if (tool) return cell != null && island && island.height[cell] > 0 ? { act: 'disturb', island, cell } : { act: 'none' };
  if (open) return { act: 'close' };
  return cell != null && island ? { act: 'inspect', island, cell } : { act: 'none' };
}

// Un clic sin arrastre consulta el terreno; con un panel abierto, lo cierra.
let down = { x: 0, y: 0 };
let wasOpen = false;
/** Rueda acumulada con el panel abierto: el trackpad sigue mandando un poco tras cada zoom. */
let scrolled = 0;
canvas.addEventListener('pointerdown', (e) => {
  // Con dos dedos no hay clic que valga.
  down = e.isPrimary ? { x: e.clientX, y: e.clientY } : { x: -Infinity, y: 0 };
  if (e.isPrimary) wasOpen = !info.hidden;
  info.hidden = true;
  if (tool) view?.aim(e.isPrimary && e.button === 0 ? tool : null, e.clientX, e.clientY, REACH);
});
// El círculo sigue al ratón; con el dedo sale al apoyarlo, y arrastrar es mover el mapa.
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && e.buttons === 0) canvas.dataset.click = clickAt(e.clientX, e.clientY, !info.hidden).act;
  if (!tool) return;
  if (e.pointerType === 'mouse') view?.aim(tool, e.clientX, e.clientY, REACH);
  else if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) view?.aim(null);
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
  canvas.addEventListener(type, (e) => (e.pointerType !== 'mouse' || type === 'pointerleave') && view?.aim(null));
}
canvas.addEventListener('wheel', (e) => {
  scrolled += Math.abs(e.deltaY);
  if (scrolled > 60) info.hidden = true;
}, { passive: true });
canvas.addEventListener('dblclick', () => (info.hidden = true));
// Con una herramienta en la mano, dos toques seguidos no son un viaje.
window.addEventListener('dblclick', (e) => tool && e.target === canvas && e.stopPropagation(), { capture: true });
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  const click = clickAt(e.clientX, e.clientY, wasOpen);
  if (click.act === 'disturb') {
    // Lo que falte por enseñar del año va antes que lo que se le haga ahora.
    reveal();
    const { cell, island: { size } } = click;
    ask({ type: 'disturb', kind: tool!, x: cell % size, y: (cell / size) | 0, radius: REACH });
  } else if (click.act === 'inspect') {
    const { island, cell } = click;
    scrolled = 0;
    if (island.height[cell] > 0) showReport(BIOMES[island.biome[cell]].name, siteReport(island, cell), e);
    else showReport(ZONE_NAME[seaZone(island, cell)], seaReport(island, cell), e);
  }
  if (e.pointerType === 'mouse') canvas.dataset.click = clickAt(e.clientX, e.clientY, !info.hidden).act;
});
$('close').addEventListener('click', () => (info.hidden = true));

// Medidor de rendimiento: tecla F o ?fps en la dirección (útil en el móvil).
const meter = $('meter');
const measuring = new URLSearchParams(location.search).has('fps');
const showFps = $<HTMLInputElement>('fps');
const setMeter = (on: boolean) => {
  meter.hidden = !on;
  showFps.checked = on;
};
setMeter(measuring);
showFps.addEventListener('change', () => setMeter(showFps.checked));
canvas.addEventListener('keydown', (e) => {
  if (e.code === 'KeyF') setMeter(!showFps.checked);
});
setInterval(() => {
  if (meter.hidden || !view) return;
  const { fps, triangles, drawCalls, ratio } = view.stats();
  meter.textContent = `${Math.round(fps)} FPS · ${Math.round(triangles / 1000)} mil triángulos · ${drawCalls} mallas · ${ratio.toLocaleString('es', { maximumFractionDigits: 2 })} px`;
}, 500);

try {
  view = new IslandView(canvas, $('labels'));
  const needle = document.querySelector<HTMLElement>('#north span')!;
  view.onHeading = (angle) => (needle.style.transform = `rotate(${angle.toFixed(3)}rad)`);
  view.onFrame = tick;
  showLayers();
  // Para colocar la cámara desde la consola o desde pruebas automáticas.
  if (measuring) Object.assign(window, { terrain: view });
  load(loadTesting ? 'tres' : seedFromUrl() || randomSeed(), true);
} catch (error) {
  console.error(error);
  fail('Este navegador no puede mostrar gráficos 3D (WebGL).');
}
