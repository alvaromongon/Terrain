/** Línea sobre la malla, en celdas: x, y alternadas. */
export interface Outline {
  points: Float32Array;
  /** Zonas que separa; `b` es 0 si al otro lado no hay ninguna. */
  a: number;
  b: number;
}

/**
 * Lindes entre zonas distintas de una malla, ya suavizadas. Con `open`, también las que dan a la
 * zona 0. Se cortan donde se juntan tres, así que cada línea separa siempre el mismo par.
 */
export function traceOutlines(zone: ArrayLike<number>, n: number, open = false): Outline[] {
  // Grafo de esquinas: cada lado entre dos celdas de zonas distintas une dos esquinas.
  const links = new Map<number, number[]>();
  const side = n + 1;
  const link = (p: number, q: number) => {
    for (const [from, to] of [[p, q], [q, p]]) {
      const list = links.get(from);
      if (list) list.push(to);
      else links.set(from, [to]);
    }
  };
  const apart = (i: number, j: number) => zone[i] !== zone[j] && (open || (zone[i] > 0 && zone[j] > 0));
  for (let y = 1; y < n; y++) {
    for (let x = 1; x < n; x++) {
      const i = y * n + x;
      if (apart(i, i - 1)) link(y * side + x, (y + 1) * side + x);
      if (apart(i, i - n)) link(y * side + x, y * side + x + 1);
    }
  }
  const pairOf = (p: number, q: number): [number, number] => {
    const c = Math.min(p, q);
    const [x, y] = [c % side, (c / side) | 0];
    const i = y * n + x;
    const j = Math.abs(p - q) === 1 ? i - n : i - 1;
    return zone[i] > zone[j] ? [zone[i], zone[j]] : [zone[j], zone[i]];
  };

  const outlines: Outline[] = [];
  const walk = (start: number, first: number) => {
    const path = [start];
    let [from, at] = [start, first];
    const cut = (p: number, q: number) => {
      links.set(p, links.get(p)!.filter((o) => o !== q));
      links.set(q, links.get(q)!.filter((o) => o !== p));
    };
    const [a, b] = pairOf(start, first);
    for (;;) {
      path.push(at);
      cut(from, at);
      const next = links.get(at)!;
      if (at === start || joints.has(at) || next.length === 0) break;
      [from, at] = [at, next[0]];
    }
    outlines.push({ points: smooth(path.map((c) => [(c % side) - 0.5, ((c / side) | 0) - 0.5]), at === start), a, b });
  };
  const joints = new Set([...links].filter(([, to]) => to.length !== 2).map(([node]) => node));
  for (const node of joints) while (links.get(node)!.length > 0) walk(node, links.get(node)![0]);
  // Lo que queda son anillos cerrados.
  for (const node of links.keys()) while (links.get(node)!.length > 0) walk(node, links.get(node)![0]);
  return outlines;
}

/** Quita los escalones de la malla y la mitad de los puntos. Los extremos no se mueven. */
function smooth(path: number[][], closed: boolean): Float32Array {
  let points = path;
  const last = path.length - 1;
  for (let pass = 0; pass < 10; pass++) {
    points = points.map((p, k) => {
      if (!closed && (k === 0 || k === last)) return p;
      const before = points[k === 0 ? last - 1 : k - 1];
      const after = points[k === last ? 1 : k + 1];
      return [(before[0] + 2 * p[0] + after[0]) / 4, (before[1] + 2 * p[1] + after[1]) / 4];
    });
  }
  return Float32Array.from(points.filter((_, k) => k % 2 === 0 || k === last).flat());
}

/** Zonas donde cabe un cuadrado de lado `2 * radius + 1`: quita hilos y motas. */
export function broadParts(mask: Uint8Array, n: number, radius: number): Uint8Array {
  const spread = (from: Uint8Array, value: number) => {
    let current = from;
    for (const step of [1, n]) {
      const next = current.slice();
      for (let i = radius * n; i < current.length - radius * n; i++) {
        for (let k = -radius; k <= radius; k++) if (current[i + k * step] === value) next[i] = value;
      }
      current = next;
    }
    return current;
  };
  return spread(spread(mask, 0), 1);
}
