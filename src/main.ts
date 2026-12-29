import { MAP_KM } from './cards';
import { Game } from './game';
import type { Island } from './gen/island';
import { hashSeed } from './gen/random';
import type { WorkerRequest, WorkerResponse } from './gen/worker';
import type { Volcanism } from './gen/volcanoes';
import { isTorrent } from './gen/seasons';
import type { Asked, Disturbance } from './gen/ecosystem';
import { DEFAULT_PACE, PACES } from './clock';
import { watchMap } from './mapClicks';
import { islandName } from './names';
import { IslandView } from './scene/view';

const SIZE = 512;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const seedInput = $<HTMLInputElement>('seed');
const status = $('status');
const info = $('info');

/** `?carga`: prueba de carga con casas y personas de mentira, siempre en la misma isla. */
const loadTesting = new URLSearchParams(location.search).has('carga');

let view: IslandView | null = null;
let worker: Worker | null = null;
let island: Island | null = null;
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
  notice.hidden = true;
  game.reset();
  view?.aim(null);
  news.textContent = 'Asentando el ecosistema…';
  stats.textContent = '';
  worker.onerror = () => fail('No se ha podido generar la isla. Prueba con otra semilla.');
  worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
    if (data.type === 'chunk') {
      view!.receive(data);
      return;
    }
    if (data.type === 'life') {
      game.receive(data);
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

const news = $('news');
const stats = $('stats');
const play = $<HTMLButtonElement>('play');
const tools = [...document.querySelectorAll<HTMLButtonElement>('.tool')];
const provokers = document.querySelectorAll<HTMLButtonElement>('.provoke');
const stormOf = (button: HTMLButtonElement) => button.dataset.storm as keyof Asked;
const mode = $('mode');
const undo = $<HTMLButtonElement>('undo');
const notice = $('notice');
let noticeEnd = 0;

const game = new Game({
  ask: (request) => ask(request),
  notify(text) {
    notice.textContent = text;
    notice.hidden = false;
    clearTimeout(noticeEnd);
    noticeEnd = window.setTimeout(() => (notice.hidden = true), 6000);
  },
  show({ state, year, change }, text) {
    view!.setLife(state, year, change);
    stats.textContent = text;
  },
  changed: showControls,
});

/** Pone los mandos del tiempo como está la partida. */
function showControls(): void {
  const { playing, tool } = game;
  document.body.classList.toggle('playing', playing);
  const label = playing ? 'Parar' : 'Pasar años';
  play.querySelector('i')!.textContent = playing ? '❚❚' : '▶';
  play.querySelector('span')!.textContent = label;
  play.setAttribute('aria-label', label);
  mode.hidden = !tool;
  if (tool) {
    document.body.dataset.tool = tool;
    const doing = tool === 'fell' ? 'Talando.' : 'Quemando.';
    // Solo si cambia: un lector de pantalla lo volvería a anunciar.
    const title = mode.querySelector('strong')!;
    if (title.textContent !== doing) title.textContent = doing;
  } else delete document.body.dataset.tool;
  for (const button of tools) button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  for (const button of provokers) button.setAttribute('aria-pressed', String(Boolean(game.asked[stormOf(button)])));
  for (const button of [play, ...tools]) button.disabled = !game.ready;
  undo.disabled = !game.canUndo;
}

/** Coge o suelta una herramienta, y quita el círculo de la anterior. */
function setTool(next: Disturbance | null): void {
  if (next && !game.tool) info.hidden = true;
  game.take(next);
  view?.aim(null);
}

const forced = (name: string) => document.querySelector<HTMLInputElement>(`[name=${name}]:checked`)?.value ?? '';
const pace = $<HTMLInputElement>('pace');
const brake = $<HTMLInputElement>('brake');
let shownPace = '';

/** Pone la velocidad elegida o, con el freno, la que deja ver lo que se tiene cerca. */
function setPace(): void {
  const { pace: now, held, text } = game.brake(brake.checked && view ? view.camera.reach : null);
  // Se llama en cada fotograma: el texto solo se toca cuando cambia.
  if (shownPace === game.pace.name + text) return;
  shownPace = game.pace.name + text;
  pace.value = String(now);
  pace.disabled = held;
  $('speed').querySelector('output')!.textContent = `1 s = ${game.pace.name}`;
  $('speed').querySelector('small')!.textContent = text;
  $('speed').classList.toggle('braked', held);
}

/** Un fotograma: corre el reloj y pone el tiempo que toca. */
function tick(dt: number): void {
  setPace();
  const { dry, flood, tide, news: text } = game.tick(dt, { season: forced('season'), tide: forced('tide') });
  view!.setWeather(dry, flood, tide);
  if (text !== null && news.textContent !== text) news.textContent = text;
}

for (const button of provokers) button.addEventListener('click', () => game.toggleStorm(stormOf(button)));
play.addEventListener('click', () => {
  if (game.tool) view?.aim(null);
  game.togglePlay();
});

pace.max = String(PACES.length - 1);
pace.value = String(DEFAULT_PACE);
pace.addEventListener('input', () => {
  // Con el freno puesto, el mando no pasa del límite: así no se bloquea al arrastrarlo.
  pace.value = String(game.choose(Number(pace.value)));
  setPace();
});
setPace();

for (const button of tools) {
  const kind = button.dataset.tool as Disturbance;
  button.addEventListener('click', () => setTool(game.tool === kind ? null : kind));
}

undo.addEventListener('click', () => game.undo());
$('done').addEventListener('click', () => setTool(null));
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (game.tool) setTool(null);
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

watchMap(canvas, { game, small, view: () => view, island: () => island });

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
