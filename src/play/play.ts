import type { End, Turn, View } from '../tribe/game';
import { idle, RULES_VERSION, type Plan, type Task } from '../tribe/rules';
import type { SiteId } from '../tribe/world';
import { movePlan } from './plan';
import type { Request, Response } from './session';
import { toRow, type Summary } from './summary';

/** Lo que se está viendo. */
export type Screen =
  | { step: 'loading' }
  | { step: 'sites'; seed: number; sites: Record<SiteId, View> }
  /** `pause`: el año ha acabado y se espera a que se quiera seguir. */
  | { step: 'turn'; seed: number; site: SiteId; view: View; plan: Plan; last: Turn | null; pause: boolean }
  | { step: 'end'; seed: number; view: View; last: Turn; end: End; summary: Summary };

/** Una partida en la web: lo que se ve en cada momento y lo que hace cada botón. */
export class Play {
  screen: Screen = { step: 'loading' };
  /** Hay una respuesta pendiente: hasta que llegue, los botones no hacen nada. */
  busy = false;
  private start_ = 0;
  private since = 0;
  private site: SiteId = 'valley';
  private rows: number[][] = [];
  private sent: Plan = idle();

  constructor(
    private readonly ask: (request: Request) => void,
    private readonly now: () => number,
    private readonly changed: () => void = () => {},
  ) {}

  start(seed: number): void {
    this.screen = { step: 'loading' };
    this.send({ type: 'new', seed });
  }

  choose(site: SiteId): void {
    if (this.busy || this.screen.step !== 'sites') return;
    this.site = site;
    this.send({ type: 'choose', site });
  }

  move(task: Task, delta: number): void {
    const { screen } = this;
    if (this.busy || screen.step !== 'turn') return;
    screen.plan = movePlan(screen.plan, task, delta, screen.view.people);
    this.changed();
  }

  decide(): void {
    const { screen } = this;
    if (this.busy || screen.step !== 'turn' || screen.pause) return;
    this.sent = screen.plan;
    this.send({ type: 'decide', plan: screen.plan });
  }

  /** Deja atrás el final de año. */
  resume(): void {
    if (this.screen.step !== 'turn' || !this.screen.pause) return;
    this.screen.pause = false;
    this.changed();
  }

  receive(response: Response): void {
    this.busy = false;
    const { screen } = this;
    if (response.type === 'sites') {
      this.start_ = response.start;
      this.rows = [];
      this.since = this.now();
      this.screen = { step: 'sites', seed: response.seed, sites: response.sites };
    } else if (response.type === 'game' && screen.step === 'sites') {
      this.screen = { step: 'turn', seed: screen.seed, site: this.site, view: response.view, plan: idle(), last: null, pause: false };
    } else if (response.type === 'turn' && screen.step === 'turn') {
      const { turn, view } = response;
      this.rows.push(toRow(this.sent));
      this.screen = turn.end
        ? { step: 'end', seed: screen.seed, view, last: turn, end: turn.end, summary: this.summary(screen.seed, turn) }
        : { ...screen, view, plan: movePlan(screen.plan, 'gather', 0, view.people), last: turn, pause: turn.season === 'dry' };
    }
    this.changed();
  }

  private send(request: Request): void {
    this.busy = true;
    this.changed();
    this.ask(request);
  }

  private summary(seed: number, turn: Turn): Summary {
    const { won, cause } = turn.end!;
    return {
      reglas: RULES_VERSION,
      isla: seed,
      inicio: this.start_,
      sitio: this.site,
      decisiones: this.rows,
      final: { ganada: won, causa: cause },
      años: turn.year,
      minutos: Math.round((this.now() - this.since) / 6000) / 10,
    };
  }
}
