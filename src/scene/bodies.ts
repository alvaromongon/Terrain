export type Rgb = readonly [number, number, number];
export type Point = readonly [x: number, y: number, z: number];

/** Triángulos sueltos con su color y, en el alfa, cuánto se mueve cada vértice. */
export interface Body {
  positions: number[];
  colors: number[];
}

/** Corte de un cuerpo alargado, simétrico respecto a x = 0: centro, media anchura y medio alto. */
export interface Ring {
  y: number;
  z: number;
  w: number;
  h: number;
  /** Cuánto se tumba el corte: 0 si el cuerpo va a lo largo de z; un cuarto de vuelta, si sube. */
  lean?: number;
}

export class Shape implements Body {
  readonly positions: number[] = [];
  readonly colors: number[] = [];

  /** `flex`: cuánto se mueve cada punto, si la cara no lo dice. */
  constructor(private readonly flex: (p: Point) => number = () => 0) {}

  /** Cada cara recibe más luz cuanto más mira al cielo. */
  face(color: Rgb, a: Point, b: Point, c: Point, move?: number): this {
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const light = 0.62 + 0.42 * (Math.abs(normal[1]) / (Math.hypot(...normal) || 1));
    for (const p of [a, b, c]) {
      this.positions.push(...p);
      this.colors.push(color[0] * light, color[1] * light, color[2] * light, move ?? this.flex(p));
    }
    return this;
  }

  quad(color: Rgb, a: Point, b: Point, c: Point, d: Point): this {
    return this.face(color, a, b, c).face(color, a, c, d);
  }

  /** La misma cara a los dos lados. */
  pair(color: Rgb, a: Point, b: Point, c: Point): this {
    const flip = ([x, y, z]: Point): Point => [-x, y, z];
    return this.face(color, a, b, c).face(color, flip(a), flip(b), flip(c));
  }

  /**
   * Cuerpo que pasa por los cortes y se cierra en punta en `start` y `end`. `paint` da el color de cada cara:
   * tramo (0 es la punta de `start`) y altura en el corte, de -1 a 1.
   */
  loft(rings: readonly Ring[], sides: number, start: Point, end: Point, paint: (part: number, up: number) => Rgb): this {
    const angle = (k: number) => Math.PI / 2 + (k / sides) * Math.PI * 2;
    const at = ({ y, z, w, h, lean = 0 }: Ring, k: number): Point =>
      [Math.cos(angle(k)) * w, y + Math.sin(angle(k)) * h * Math.cos(lean), z - Math.sin(angle(k)) * h * Math.sin(lean)];
    for (let k = 0; k < sides; k++) {
      const up = Math.sin(angle(k + 0.5));
      this.face(paint(0, up), start, at(rings[0], k), at(rings[0], k + 1));
      for (let r = 1; r < rings.length; r++) this.quad(paint(r, up), at(rings[r - 1], k), at(rings[r], k), at(rings[r], k + 1), at(rings[r - 1], k + 1));
      this.face(paint(rings.length, up), end, at(rings[rings.length - 1], k), at(rings[rings.length - 1], k + 1));
    }
    return this;
  }
}
