import { cardAt, type Card } from './cards';
import { type Game, REACH } from './game';
import type { Island } from './gen/island';
import type { IslandView } from './scene/view';

interface MapContext {
  game: Game;
  /** Pantalla pequeña: la ficha va abajo. */
  small: MediaQueryList;
  view: () => IslandView | null;
  island: () => Island | null;
}

/** Los clics sobre el mapa: la ficha de un sitio o, con una herramienta en la mano, talar y quemar. */
export function watchMap(canvas: HTMLCanvasElement, { game, small, view, island }: MapContext): void {
  const info = document.getElementById('info')!;
  const infoText = document.getElementById('info-text')!;
  const panel = document.getElementById('panel')!;

  function showCard({ name, facts, changes, life }: Card, e: PointerEvent): void {
    const line = (tag: string, text: string) => Object.assign(document.createElement(tag), { textContent: text });
    const list = document.createElement('ul');
    list.append(...changes.map((text) => line('li', text)));
    infoText.replaceChildren(
      line('strong', name), line('p', facts.join('\n')),
      ...(changes.length ? [line('h2', 'Qué ha cambiado'), list] : []),
      ...(life ? [line('p', life)] : []),
    );
    info.hidden = false;
    // Junto al cursor y sin meterse bajo el panel; en pantallas pequeñas, abajo, donde el dedo no lo tapa.
    info.style.left = small.matches ? '' : `${Math.max(12, Math.min(e.clientX + 14, panel.offsetLeft - info.offsetWidth - 12))}px`;
    info.style.top = small.matches ? '' : `${Math.max(12, Math.min(e.clientY + 14, innerHeight - info.offsetHeight - 12))}px`;
  }

  /** Lo que haría un clic en un punto del mapa: lo mismo decide el cursor que el clic. */
  type Click = { act: 'close' } | { act: 'none' } | { act: 'inspect' | 'disturb'; island: Island; cell: number };
  function clickAt(x: number, y: number, open: boolean): Click {
    const cell = view()?.cellAt(x, y);
    const land = island();
    if (game.tool) return cell != null && land && land.height[cell] > 0 ? { act: 'disturb', island: land, cell } : { act: 'none' };
    if (open) return { act: 'close' };
    return cell != null && land ? { act: 'inspect', island: land, cell } : { act: 'none' };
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
    const { tool } = game;
    if (tool) view()?.aim(e.isPrimary && e.button === 0 ? tool : null, e.clientX, e.clientY, REACH);
  });
  // El círculo sigue al ratón; con el dedo sale al apoyarlo, y arrastrar es mover el mapa.
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && e.buttons === 0) canvas.dataset.click = clickAt(e.clientX, e.clientY, !info.hidden).act;
    const { tool } = game;
    if (!tool) return;
    if (e.pointerType === 'mouse') view()?.aim(tool, e.clientX, e.clientY, REACH);
    else if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) view()?.aim(null);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
    canvas.addEventListener(type, (e) => (e.pointerType !== 'mouse' || type === 'pointerleave') && view()?.aim(null));
  }
  canvas.addEventListener('wheel', (e) => {
    scrolled += Math.abs(e.deltaY);
    if (scrolled > 60) info.hidden = true;
  }, { passive: true });
  canvas.addEventListener('dblclick', () => (info.hidden = true));
  // Con una herramienta en la mano, dos toques seguidos no son un viaje.
  window.addEventListener('dblclick', (e) => game.tool && e.target === canvas && e.stopPropagation(), { capture: true });
  canvas.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const click = clickAt(e.clientX, e.clientY, wasOpen);
    if (click.act === 'disturb') {
      const { cell, island: { size } } = click;
      game.disturb(cell % size, (cell / size) | 0);
    } else if (click.act === 'inspect') {
      scrolled = 0;
      showCard(cardAt(click.island, click.cell, game), e);
    }
    if (e.pointerType === 'mouse') canvas.dataset.click = clickAt(e.clientX, e.clientY, !info.hidden).act;
  });
  document.getElementById('close')!.addEventListener('click', () => (info.hidden = true));
}
