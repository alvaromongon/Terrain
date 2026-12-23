import { hash2 } from './random';

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
const FILL_STEP = 1e-5;

/** Red de drenaje: a dónde desagua cada celda y en qué orden recorrerlas. */
export interface Drainage {
  /** Celda a la que desagua cada una (el mar se apunta a sí mismo). */
  receiver: Int32Array;
  /** Distancia al receptor, en celdas. */
  distance: Float32Array;
  /** Celdas de abajo arriba: primero el océano, luego tierra; el receptor siempre va antes. */
  order: Int32Array;
  /** Número de celdas de océano al principio de `order`. */
  seaCount: number;
}

/**
 * Priority-flood desde el océano. Rellena las depresiones de `h` (la modifica) para que
 * toda celda de tierra tenga un camino descendente hasta el mar.
 *
 * `salt` varía el peso de las diagonales (Rho8): sin ese azar los ríos se alinean con
 * las 8 direcciones de la malla y los valles salen rectos.
 */
export function computeDrainage(h: Float32Array, n: number, salt: number): Drainage {
  const total = n * n;
  const receiver = new Int32Array(total);
  const distance = new Float32Array(total).fill(1);
  const order = new Int32Array(total);
  const seen = new Uint8Array(total);
  const heap = new Int32Array(total + 1);
  let heapSize = 0;
  let count = 0;

  const push = (cell: number) => {
    let c = heapSize++;
    const key = h[cell];
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (h[heap[p]] <= key) break;
      heap[c] = heap[p];
      c = p;
    }
    heap[c] = cell;
  };
  const pop = () => {
    const top = heap[0];
    const last = heap[--heapSize];
    const key = h[last];
    let c = 0;
    for (;;) {
      let child = 2 * c + 1;
      if (child >= heapSize) break;
      if (child + 1 < heapSize && h[heap[child + 1]] < h[heap[child]]) child++;
      if (h[heap[child]] >= key) break;
      heap[c] = heap[child];
      c = child;
    }
    heap[c] = last;
    return top;
  };

  // Océano: agua conectada con la esquina del mapa (el borde siempre es mar).
  const stack = [0];
  seen[0] = 1;
  while (stack.length > 0) {
    const i = stack.pop()!;
    receiver[i] = i;
    order[count++] = i;
    const x = i % n;
    const y = (i / n) | 0;
    for (let d = 0; d < 4; d++) {
      const a = x + DX[d];
      const b = y + DY[d];
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const j = b * n + a;
      if (!seen[j] && h[j] <= 0) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  const seaCount = count;

  const visitNeighbours = (i: number) => {
    const x = i % n;
    const y = (i / n) | 0;
    const minimum = Math.max(h[i], 0) + FILL_STEP;
    for (let d = 0; d < 8; d++) {
      const a = x + DX[d];
      const b = y + DY[d];
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const j = b * n + a;
      if (seen[j]) continue;
      seen[j] = 1;
      receiver[j] = i;
      distance[j] = d < 4 ? 1 : Math.SQRT2;
      if (h[j] < minimum) h[j] = minimum;
      push(j);
    }
  };
  for (let q = 0; q < seaCount; q++) visitNeighbours(order[q]);

  while (heapSize > 0) {
    const i = pop();
    order[count++] = i;
    const x = i % n;
    const y = (i / n) | 0;
    const diagonal = 1 / (2 - hash2(i, salt));
    let best = 0;
    for (let d = 0; d < 8; d++) {
      const j = (y + DY[d]) * n + x + DX[d];
      // Una vecina más baja sin visitar es un hoyo que aún se rellenará: no vale como salida.
      if (!seen[j]) continue;
      const slope = (h[i] - Math.max(h[j], 0)) * (d < 4 ? 1 : diagonal);
      if (slope > best) {
        best = slope;
        receiver[i] = j;
        distance[i] = d < 4 ? 1 : Math.SQRT2;
      }
    }
    visitNeighbours(i);
  }
  return { receiver, distance, order, seaCount };
}

/** Suma `flow` aguas abajo, en el propio array. */
export function accumulate(flow: Float32Array, { receiver, order, seaCount }: Drainage): void {
  for (let q = order.length - 1; q >= seaCount; q--) flow[receiver[order[q]]] += flow[order[q]];
}

export interface ErosionOptions {
  iterations: number;
  erodibility: number;
  uplift: number;
  diffusion: number;
  salt: number;
}

/** Erosión fluvial (stream power, esquema implícito de Braun y Willett) más difusión de ladera. */
export function erode(h: Float32Array, uplift: Float32Array, n: number, o: ErosionOptions): void {
  const cell = 2 / n;
  const area = new Float32Array(n * n);
  for (let it = 0; it < o.iterations; it++) {
    const net = computeDrainage(h, n, o.salt + it);
    area.fill(cell * cell);
    accumulate(area, net);
    for (let q = net.seaCount; q < n * n; q++) {
      const i = net.order[q];
      const f = (o.erodibility * Math.sqrt(area[i])) / (net.distance[i] * cell);
      h[i] = (h[i] + o.uplift * uplift[i] + f * Math.max(h[net.receiver[i]], 0)) / (1 + f);
    }
    for (let y = 1; y < n - 1; y++) {
      for (let x = 1; x < n - 1; x++) {
        const i = y * n + x;
        if (h[i] > 0) h[i] += o.diffusion * (h[i - 1] + h[i + 1] + h[i - n] + h[i + n] - 4 * h[i]);
      }
    }
  }
}

export interface River {
  /** x, y, caudal relativo [0, 1] por punto, de la fuente a la desembocadura. */
  points: Float32Array;
  /** Celdas del cauce, en el mismo orden que `points`. La última es la confluencia o el mar. */
  cells: Int32Array;
  /** Por punto: 1 si lleva agua todo el año, 0 si es un torrente que se seca. */
  permanent: Float32Array;
}

/** Extrae los ríos como polilíneas suavizadas: las celdas de tierra con más caudal. */
export function traceRivers(flow: Float32Array, net: Drainage, n: number, share: number): River[] {
  const land = net.order.subarray(net.seaCount);
  const sorted = Float32Array.from(land, (i) => flow[i]).sort();
  const threshold = sorted[Math.floor(sorted.length * (1 - share))];
  const max = sorted[sorted.length - 1];

  const isRiver = new Uint8Array(n * n);
  const hasDonor = new Uint8Array(n * n);
  for (const i of land) if (flow[i] > threshold) isRiver[i] = 1;
  for (const i of land) if (isRiver[i]) hasDonor[net.receiver[i]] = 1;
  const heads = Array.from(land).filter((i) => isRiver[i] && !hasDonor[i]);
  heads.sort((a, b) => flow[b] - flow[a] || a - b);

  const taken = new Uint8Array(n * n);
  const rivers: River[] = [];
  for (const head of heads) {
    const cells: number[] = [];
    let i = head;
    for (;;) {
      cells.push(i);
      const r = net.receiver[i];
      if (taken[i] || r === i) break; // confluencia o mar
      taken[i] = 1;
      i = r;
    }
    if (cells.length < 8) continue;
    let xs = cells.map((c) => c % n);
    let ys = cells.map((c) => (c / n) | 0);
    // Media móvil con extremos fijos: quita el escalonado de la malla.
    const smooth = (v: number[]) =>
      v.map((p, k) => (k === 0 || k === v.length - 1 ? p : (v[k - 1] + 2 * p + v[k + 1]) / 4));
    for (let pass = 0; pass < 4; pass++) {
      xs = smooth(xs);
      ys = smooth(ys);
    }
    const points = new Float32Array(cells.length * 3);
    cells.forEach((c, k) => {
      // En el mar o en la confluencia el caudal es de otro río: se mantiene el propio.
      const own = k === cells.length - 1 && k > 0 ? cells[k - 1] : c;
      points[k * 3] = xs[k];
      points[k * 3 + 1] = ys[k];
      points[k * 3 + 2] = Math.sqrt(flow[own] / max);
    });
    rivers.push({ points, cells: Int32Array.from(cells), permanent: new Float32Array(cells.length) });
  }
  return rivers;
}

/** Puntos del campo de ríos por celda: con menos, los arroyos finos se cortarían en cuentas. */
export const RIVER_FIELD_SCALE = 4;
/** Alcance del campo en celdas; más lejos satura. */
export const RIVER_FIELD_REACH = 2;

/** Ancho del cauce en celdas para un caudal relativo. */
export const riverWidth = (flow: number) => 0.45 + 1.9 * flow;

export interface RiverField {
  distance: Uint8Array<ArrayBuffer>;
  /** Régimen del río más cercano: 255 permanente, 0 torrente. */
  regime: Uint8Array<ArrayBuffer>;
}

/**
 * Distancia con signo a la orilla (negativa dentro del agua), en 8 bits con 128 en la orilla.
 * Interpolada, da un borde nítido a cualquier zoom, cosa que un río pintado no consigue.
 */
export function buildRiverField(rivers: River[], n: number): RiverField {
  const m = n * RIVER_FIELD_SCALE;
  const field = new Uint8Array(m * m).fill(255);
  const regime = new Uint8Array(m * m);
  for (const { points, permanent } of rivers) {
    for (let k = 3; k < points.length; k += 3) {
      const [ax, ay, aw] = [points[k - 3], points[k - 2], riverWidth(points[k - 1]) / 2];
      const [bx, by, bw] = [points[k], points[k + 1], riverWidth(points[k + 2]) / 2];
      const reach = RIVER_FIELD_REACH + Math.max(aw, bw);
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach) * RIVER_FIELD_SCALE));
      const x1 = Math.min(m - 1, Math.ceil((Math.max(ax, bx) + reach) * RIVER_FIELD_SCALE));
      const y0 = Math.max(0, Math.floor((Math.min(ay, by) - reach) * RIVER_FIELD_SCALE));
      const y1 = Math.min(m - 1, Math.ceil((Math.max(ay, by) + reach) * RIVER_FIELD_SCALE));
      const [dx, dy] = [bx - ax, by - ay];
      const length2 = dx * dx + dy * dy || 1;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x / RIVER_FIELD_SCALE - ax;
          const py = y / RIVER_FIELD_SCALE - ay;
          const t = Math.min(1, Math.max(0, (px * dx + py * dy) / length2));
          const ex = px - t * dx;
          const ey = py - t * dy;
          const d = Math.sqrt(ex * ex + ey * ey) - (aw + (bw - aw) * t);
          const v = Math.min(255, Math.max(0, Math.round(128 + (d / RIVER_FIELD_REACH) * 127)));
          if (v < field[y * m + x]) {
            field[y * m + x] = v;
            regime[y * m + x] = 255 * (permanent[k / 3 - 1] * (1 - t) + permanent[k / 3] * t);
          }
        }
      }
    }
  }
  return { distance: field, regime };
}

/** Distancia a la orilla en celdas, negativa dentro del río. */
export function riverDistance(field: Uint8Array, n: number, x: number, y: number): number {
  const m = n * RIVER_FIELD_SCALE;
  const fx = Math.min(Math.max(x * RIVER_FIELD_SCALE, 0), m - 1.001);
  const fy = Math.min(Math.max(y * RIVER_FIELD_SCALE, 0), m - 1.001);
  const i = fx | 0;
  const j = fy | 0;
  const u = fx - i;
  const v = fy - j;
  const k = j * m + i;
  const value =
    (field[k] * (1 - u) + field[k + 1] * u) * (1 - v) + (field[k + m] * (1 - u) + field[k + m + 1] * u) * v;
  return ((value - 128) / 127) * RIVER_FIELD_REACH;
}
