import { buildChunk, CHUNK, chunkVisible, DetailedGround, type ChunkGeometry } from './scene/chunks';
import type { Signal } from './gen/climate';
import { Ecosystem, type Asked, type Disturbance, type LifeState, type Year } from './gen/ecosystem';
import { generateIsland, type Island } from './gen/island';

export type WorkerRequest =
  | { type: 'island'; seed: number; size: number }
  | { type: 'chunk'; cx: number; cy: number; level: number }
  | { type: 'year'; asked: Asked }
  | { type: 'disturb'; kind: Disturbance; x: number; y: number; radius: number }
  | { type: 'undo' };

/** Cómo está el ecosistema; `report` falta en el año 0 y justo después de alterarlo. */
export interface LifeMessage {
  type: 'life';
  year: number;
  state: LifeState;
  report?: Year;
  /** Cómo aflojan los alisios: avisa del año siguiente. No va en el resumen, que es lo que ha pasado. */
  tradeWinds: Signal;
  /** Qué lo ha cambiado. */
  change: LifeChange;
  /** Alteraciones que aún se pueden deshacer. */
  undos: number;
}
export type LifeChange = 'start' | 'year' | 'disturb' | 'undo';
export interface ChunkMessage {
  type: 'chunk';
  cx: number;
  cy: number;
  level: number;
  geometry: ChunkGeometry;
}
export type WorkerResponse =
  | { type: 'island'; island: Island; chunks: ChunkMessage[]; milliseconds: number }
  | ChunkMessage
  | LifeMessage;

let ground: DetailedGround;
let size = 0;
let ecosystem: Ecosystem;

const build = (cx: number, cy: number, level: number): ChunkMessage => ({
  type: 'chunk', cx, cy, level, geometry: buildChunk(ground, size, cx, cy, level),
});
const buffers = ({ geometry: g }: ChunkMessage) => [
  g.positions.buffer, g.normals.buffer, g.uvs.buffer, g.indices.buffer,
];

function tell(change: LifeChange, report?: Year): void {
  const state = ecosystem.state();
  const message: LifeMessage = { type: 'life', year: ecosystem.year, state, report, tradeWinds: ecosystem.tradeWinds(), change, undos: ecosystem.undos };
  self.postMessage(message, { transfer: Object.values(state).map((field: Float32Array<ArrayBuffer>) => field.buffer) });
}

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === 'chunk') {
    const message = build(data.cx, data.cy, data.level);
    self.postMessage(message, { transfer: buffers(message) });
    return;
  }
  if (data.type === 'year') {
    tell('year', ecosystem.step(true, data.asked));
    return;
  }
  if (data.type === 'disturb') {
    ecosystem.disturb(data.kind, data.x, data.y, data.radius);
    tell('disturb');
    return;
  }
  if (data.type === 'undo') {
    ecosystem.undo();
    tell('undo');
    return;
  }
  const start = performance.now();
  const island = generateIsland(data.seed, data.size);
  size = data.size;
  // El worker se queda con su copia para poder dar detalle a los bloques cercanos.
  ground = new DetailedGround({
    seed: data.seed, size, height: island.height.slice(), riverField: island.riverField.slice(),
  });
  const chunks: ChunkMessage[] = [];
  for (let cy = 0; cy < size / CHUNK; cy++) {
    for (let cx = 0; cx < size / CHUNK; cx++) {
      if (chunkVisible(island, cx, cy)) chunks.push(build(cx, cy, 0));
    }
  }
  // Copia lo que necesita antes de que la isla se transfiera; los siglos de asentamiento, después.
  const settle = Ecosystem.of(island);
  const response: WorkerResponse = { type: 'island', island, chunks, milliseconds: performance.now() - start };
  self.postMessage(response, {
    transfer: [
      island.height.buffer,
      island.rain.buffer,
      island.biome.buffer,
      island.flow.buffer,
      island.receiver.buffer,
      island.riverField.buffer,
      island.riverCurrent.buffer,
      island.flood.buffer,
      island.fertility.buffer,
      island.basin.buffer,
      island.reef.buffer,
      island.swell.buffer,
      island.landing.buffer,
      island.trees.buffer,
      island.color.buffer,
      ...island.rivers.flatMap((r) => [r.points.buffer, r.cells.buffer, r.permanent.buffer, r.width.buffer, r.churn.buffer]),
      ...chunks.flatMap(buffers),
    ],
  });  // La isla ya se ve: ahora se deja asentar el ecosistema.
  ecosystem = settle();
  tell('start');
};
