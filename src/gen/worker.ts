import { generateIsland } from './island';

export interface IslandRequest {
  seed: number;
  size: number;
}

self.onmessage = (event: MessageEvent<IslandRequest>) => {
  const { seed, size } = event.data;
  const start = performance.now();
  const island = generateIsland(seed, size);
  self.postMessage(
    { island, milliseconds: performance.now() - start },
    {
      transfer: [
        island.height.buffer,
        island.rain.buffer,
        island.biome.buffer,
        island.flow.buffer,
        island.receiver.buffer,
        island.trees.buffer,
        island.color.buffer,
        ...island.rivers.map((r) => r.points.buffer),
      ],
    },
  );
};
