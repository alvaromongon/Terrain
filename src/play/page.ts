import './play.css';
import { hashSeed } from '../gen/random';
import type { Task } from '../tribe/rules';
import type { SiteId } from '../tribe/world';
import { Play } from './play';
import { render } from './render';
import type { Response } from './session';

/** `?partida`: la partida con textos y botones, sin vista 3D. Con `#semilla`, la primera isla es esa. */
const main = document.createElement('main');
document.body.className = 'partida';
document.body.replaceChildren(main);
document.title = 'Terrain: una partida';

const randomSeed = () => Math.random().toString(36).slice(2, 8);
const seedFromUrl = () => {
  try {
    return decodeURIComponent(location.hash.slice(1)).slice(0, 40);
  } catch {
    return '';
  }
};

let worker: Worker;
let play: Play;
/** La pantalla y la estación dibujadas: al cambiar, se vuelve arriba. */
let shown = '';

function draw(): void {
  const { screen } = play;
  const at = screen.step === 'turn' ? `${screen.view.year} ${screen.view.season} ${screen.pause}` : screen.step;
  const focused = document.activeElement instanceof HTMLButtonElement ? { ...document.activeElement.dataset } : null;
  main.innerHTML = render(screen);
  main.setAttribute('aria-busy', String(play.busy));
  if (at !== shown) window.scrollTo(0, 0);
  else if (focused?.task) main.querySelector<HTMLElement>(`[data-task="${focused.task}"][data-delta="${focused.delta}"]`)?.focus();
  shown = at;
}

function start(text: string): void {
  worker?.terminate();
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  play = new Play((request) => worker.postMessage(request), () => performance.now(), draw);
  worker.onmessage = ({ data }: MessageEvent<Response>) => play.receive(data);
  worker.onerror = () => {
    main.innerHTML = '<p role="alert">No se ha podido seguir con esta isla.</p><button type="button" class="primary" data-again>Probar con otra</button>';
  };
  play.start(hashSeed(text));
}

main.addEventListener('click', async (e) => {
  const button = (e.target as Element).closest('button');
  if (!button) return;
  const { site, task, delta } = button.dataset;
  if (site) play.choose(site as SiteId);
  else if (task) play.move(task as Task, Number(delta));
  else if ('decide' in button.dataset) play.decide();
  else if ('resume' in button.dataset) play.resume();
  else if ('again' in button.dataset) {
    // La isla de la dirección era la de la primera partida: recargar no debe repetirla.
    history.replaceState(null, '', location.pathname + location.search);
    start(randomSeed());
  } else if ('copy' in button.dataset) {
    const text = main.querySelector('textarea')!;
    try {
      await navigator.clipboard.writeText(text.value);
      button.textContent = 'Resumen copiado';
    } catch {
      text.select();
      button.textContent = 'Cópialo del cuadro';
    }
  }
});

start(seedFromUrl() || randomSeed());
