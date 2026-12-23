const SLOW = 40;
const FAST = 55;
const STEP = 0.8;
/** Por debajo la imagen se ve borrosa y ya no compensa. */
const MIN_RATIO = 0.75;

/**
 * Baja la resolución si el equipo no llega y la recupera cuando va sobrado.
 * Si bajarla no mejora nada (pantalla a 30 Hz, ahorro de batería, límite de CPU), la devuelve.
 */
export class AdaptiveResolution {
  ratio: number;
  private time = 0;
  private elapsed = 0;
  private frames = 0;
  private trial: { fps: number; ratio: number } | null = null;
  private calm = 0;
  private patience = 5;
  private raisedAt = -Infinity;
  private lowerFrom = 0;

  constructor(private readonly max: number) {
    this.ratio = max;
  }

  /** Recibe lo que ha durado cada fotograma, en ms. Devuelve true si cambia `ratio`. */
  sample(ms: number): boolean {
    // Pestaña oculta o equipo suspendido: no dice nada del rendimiento.
    if (ms > 1000) {
      this.elapsed = this.frames = 0;
      return false;
    }
    this.elapsed += ms;
    this.frames++;
    if (this.elapsed < 1000) return false;
    const fps = (this.frames * 1000) / this.elapsed;
    this.time += this.elapsed / 1000;
    this.elapsed = this.frames = 0;
    return this.judge(fps);
  }

  private judge(fps: number): boolean {
    const before = this.ratio;
    const trial = this.trial;
    this.trial = null;
    if (trial && fps < trial.fps * 1.08) {
      this.ratio = trial.ratio;
      this.lowerFrom = this.time + 30;
    } else if (fps < SLOW) {
      this.calm = 0;
      if (this.time >= this.lowerFrom && this.ratio > MIN_RATIO) {
        // Se acaba de subir y no aguanta: la próxima vez se espera más.
        if (this.time - this.raisedAt < 5) this.patience = Math.min(80, this.patience * 2);
        this.trial = { fps, ratio: this.ratio };
        this.ratio = Math.max(MIN_RATIO, this.ratio * STEP);
      }
    } else if (fps >= FAST && this.ratio < this.max) {
      if (++this.calm >= this.patience) {
        this.calm = 0;
        this.raisedAt = this.time;
        this.ratio = Math.min(this.max, this.ratio / STEP);
      }
    } else {
      this.calm = 0;
    }
    return this.ratio !== before;
  }
}
