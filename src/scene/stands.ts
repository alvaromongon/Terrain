import { hash2 } from '../gen/random';

/** Años que tarda un árbol en hacerse grande. */
const MATURITY = 25;
/** Bosque de más que hace falta para que vuelva un árbol: sin margen, una racha seca lo quitaría y pondría. */
const MARGIN = 0.1;

/**
 * Los árboles, cada uno con su vida. El ecosistema solo dice cuánto bosque queda en cada zona; aquí
 * se decide qué árboles faltan. Un árbol crece, se mantiene y muere: nunca encoge.
 */
export class Stands {
  /** Tamaño de cada árbol, de 0 a 1. */
  readonly size: Float32Array;
  private readonly saved: Uint8Array[] = [];
  private year = 0;
  private readonly age: Uint8Array;
  /** Bosque que tiene que quedar para que el árbol siga en pie. */
  private readonly need: Float32Array;

  constructor(count: number) {
    this.size = new Float32Array(count).fill(1);
    this.age = new Uint8Array(count).fill(MATURITY);
    this.need = Float32Array.from({ length: count }, (_, i) => 0.03 + 0.8 * hash2(i, 71));
  }

  /** Guarda cómo están antes de talar o quemar, para poder deshacerlo. */
  save(): void {
    this.saved.push(this.age.slice());
  }
  undo(): void {
    const age = this.saved.pop();
    if (age) this.age.set(age);
  }

  /**
   * `left`: parte del bosque original que queda alrededor de cada árbol. `survival`: si acaba de
   * arder, qué parte de los árboles sigue en pie; el que cae puede rebrotar al año siguiente.
   */
  pass(years: number, left: (tree: number) => number, survival: (tree: number) => number = () => 1): void {
    this.year += years;
    if (years > 0) this.saved.length = 0;
    const { size, age, need } = this;
    for (let i = 0; i < size.length; i++) {
      const now = left(i);
      if (now < need[i] || hash2(i, 977 + this.year) > survival(i)) age[i] = 0;
      else if (age[i] > 0) age[i] = Math.min(MATURITY, age[i] + years);
      else if (years > 0 && now > need[i] + MARGIN) age[i] = 1;
      const rest = 1 - age[i] / MATURITY;
      size[i] = 1 - rest * rest;
    }
  }
}
