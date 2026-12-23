import { BIOMES, PEAK_METERS, temperature } from './gen/biomes';
import type { Island } from './gen/island';
import { hashSeed } from './gen/random';
import type { WorkerRequest, WorkerResponse } from './gen/worker';
import { floodLevel, isTorrent, permanentWaterDistance, type FloodLevel, type Season } from './gen/seasons';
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

let view: IslandView | null = null;
let worker: Worker | null = null;
let island: Island | null = null;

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
  const ask = (request: WorkerRequest) => current.postMessage(request);
  worker.onerror = () => fail('No se ha podido generar la isla. Prueba con otra semilla.');
  worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
    if (data.type === 'chunk') {
      view!.receive(data);
      return;
    }
    island = data.island;
    view!.show(island, data.chunks, (cx, cy, level) => ask({ type: 'chunk', cx, cy, level }));
    describe(island);
    document.body.dataset.generationMs = String(Math.round(data.milliseconds));
    status.classList.add('done');
  };
  ask({ type: 'island', seed: hashSeed(text), size: SIZE });
}

function describe({ seed, height, rivers }: Island): void {
  let land = 0;
  for (const h of height) if (h > 0) land++;
  const km2 = Math.round((land / height.length) * MAP_KM * MAP_KM);
  const name = islandName(seed);
  $('name').textContent = name;
  $('facts').textContent = `${km2} km² · ${rivers.length} ríos, ${rivers.filter(isTorrent).length} se secan`;
  document.title = `${name} · Terrain`;
}

for (const input of document.querySelectorAll<HTMLInputElement>('[name=season]')) {
  input.addEventListener('change', () => view?.setSeason(input.value as Season));
}
const risk = $<HTMLInputElement>('risk');
const showRisk = () => {
  $('legend').hidden = !risk.checked;
  view?.setRiskLayer(risk.checked);
};
risk.addEventListener('change', showRisk);

const FLOOD_TEXT: Record<FloodLevel, string> = {
  yearly: 'Se inunda cada año',
  rare: 'Se inunda en crecidas excepcionales',
  safe: 'A salvo de crecidas',
};

/** Lo que importa para asentarse: altura, crecidas y agua en la estación seca. */
function siteReport(island: Island, cell: number): string {
  const h = island.height[cell];
  const water = (permanentWaterDistance(island, cell) * MAP_KM) / island.size;
  const distance = water < 0.1 ? 'aquí mismo' : `a ${water.toLocaleString('es', { maximumFractionDigits: 1 })} km`;
  return [
    `${Math.round(h * PEAK_METERS)} m · ${Math.round(temperature(h))} °C de media`,
    FLOOD_TEXT[floodLevel(island, cell)],
    `Agua todo el año ${distance}`,
  ].join('\n');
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
  load(seedInput.value.trim() || randomSeed());
});
$('random').addEventListener('click', () => load(randomSeed()));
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

// Un clic sin arrastre consulta el terreno.
let down = { x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY };
  info.hidden = true;
});
canvas.addEventListener('wheel', () => (info.hidden = true), { passive: true });
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  const cell = view?.cellAt(e.clientX, e.clientY);
  if (cell == null || !island) return;
  const h = island.height[cell];
  const title = document.createElement('strong');
  title.textContent = BIOMES[island.biome[cell]].name;
  info.replaceChildren(title);
  if (h > 0) info.append(siteReport(island, cell));
  info.hidden = false;
  info.style.left = `${Math.min(e.clientX + 14, innerWidth - info.offsetWidth - 12)}px`;
  info.style.top = `${Math.min(e.clientY + 14, innerHeight - info.offsetHeight - 12)}px`;
});

// Medidor de rendimiento: tecla F o ?fps en la dirección (útil en el móvil).
const meter = $('meter');
const measuring = new URLSearchParams(location.search).has('fps');
meter.hidden = !measuring;
canvas.addEventListener('keydown', (e) => {
  if (e.code === 'KeyF') meter.hidden = !meter.hidden;
});
setInterval(() => {
  if (meter.hidden || !view) return;
  const { fps, triangles, drawCalls } = view.stats();
  meter.textContent = `${Math.round(fps)} FPS · ${Math.round(triangles / 1000)} mil triángulos · ${drawCalls} mallas`;
}, 500);

try {
  view = new IslandView(canvas, $('labels'));
  // El navegador puede restaurar los controles al recargar: la vista los sigue.
  view.setSeason((document.querySelector<HTMLInputElement>('[name=season]:checked')?.value ?? 'rains') as Season);
  showRisk();
  // Para colocar la cámara desde la consola o desde pruebas automáticas.
  if (measuring) Object.assign(window, { terrain: view });
  load(seedFromUrl() || randomSeed(), true);
} catch (error) {
  console.error(error);
  fail('Este navegador no puede mostrar gráficos 3D (WebGL).');
}
