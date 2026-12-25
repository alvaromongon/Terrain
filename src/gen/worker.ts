import { buildChunk, CHUNK, chunkVisible, DetailedGround, type ChunkGeometry } from '../scene/chunks';
import { generateIsland, type Island } from './island';

export type WorkerRequest =
  | { type: 'island'; seed: number; size: number }
  | { type: 'chunk'; cx: number; cy: number; level: number };

export interface ChunkMessage {
  type: 'chunk';
  cx: number;
  cy: number;
  level: number;
  geometry: ChunkGeometry;
}
export type WorkerResponse =
  | { type: 'island'; island: Island; chunks: ChunkMessage[]; milliseconds: number }
  | ChunkMessage;

let ground: DetailedGround;
let size = 0;

const build = (cx: number, cy: number, level: number): ChunkMessage => ({
  type: 'chunk', cx, cy, level, geometry: buildChunk(ground, size, cx, cy, level),
});
const buffers = ({ geometry: g }: ChunkMessage) => [
  g.positions.buffer, g.normals.buffer, g.uvs.buffer, g.indices.buffer,
];

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === 'chunk') {
    const message = build(data.cx, data.cy, data.level);
    self.postMessage(message, { transfer: buffers(message) });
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
      island.region.buffer,
      island.reef.buffer,
      island.swell.buffer,
      island.landing.buffer,
      island.trees.buffer,
      island.color.buffer,
      ...island.rivers.flatMap((r) => [r.points.buffer, r.cells.buffer, r.permanent.buffer, r.width.buffer, r.churn.buffer]),
      ...chunks.flatMap(buffers),
    ],
  });
};
