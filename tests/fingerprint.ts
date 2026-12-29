/** Un resumen por campo: así un fallo dice cuál ha cambiado. */
export type Fingerprint = Record<string, string>;

/** Huella de los valores exactos de cada campo, sin redondear. */
export function fingerprint(record: object): Fingerprint {
  return Object.fromEntries(
    Object.entries(record)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([field, value]) => {
        const hash = createHash();
        feed(hash, value, field);
        return [field, hash.digest()];
      }),
  );
}

/** Campos distintos entre dos huellas, también los que solo están en una. */
export function changes(saved: Fingerprint, actual: Fingerprint): string[] {
  return [...new Set([...Object.keys(saved), ...Object.keys(actual)])].filter((field) => saved[field] !== actual[field]).sort();
}

interface Hash {
  update(data: string | Uint8Array): void;
  digest(): string;
}

/**
 * Dos FNV-1a de 32 bits con distinto arranque: basta para notar cambios, no contra quien busque una
 * colisión. Sin `node:crypto`, que pediría los tipos de Node como dependencia.
 */
function createHash(): Hash {
  let [a, b] = [0x811c9dc5, 0x050c5d1f];
  const byte = (value: number) => {
    a = Math.imul(a ^ value, 0x01000193);
    b = Math.imul(b ^ value, 0x01000193);
  };
  return {
    update(data) {
      if (typeof data !== 'string') return data.forEach(byte);
      for (let i = 0; i < data.length; i++) {
        byte(data.charCodeAt(i) & 255);
        byte(data.charCodeAt(i) >> 8);
      }
    },
    digest: () => [a, b].map((half) => (half >>> 0).toString(16).padStart(8, '0')).join(''),
  };
}

/** Cada valor entra con su tipo y sus límites; las claves de un objeto, por orden alfabético. */
function feed(hash: Hash, value: unknown, path: string): void {
  if (typeof value === 'number') hash.update(`n${Object.is(value, -0) ? '-0' : value};`);
  else if (typeof value === 'string' || typeof value === 'boolean') hash.update(`${JSON.stringify(value)};`);
  else if (ArrayBuffer.isView(value)) {
    hash.update(`${value.constructor.name}:${value.byteLength};`);
    hash.update(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  } else if (Array.isArray(value)) {
    hash.update(`[${value.length};`);
    value.forEach((item, i) => feed(hash, item, `${path}.${i}`));
  } else if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    hash.update(`{${entries.length};`);
    for (const [key, item] of entries) {
      hash.update(`${JSON.stringify(key)}:`);
      feed(hash, item, `${path}.${key}`);
    }
  } else throw new Error(`La huella no sabe leer ${path}: ${String(value)}`);
}
