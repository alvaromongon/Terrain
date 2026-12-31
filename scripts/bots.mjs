// Juega las partidas de los bots, repartiendo las islas entre los procesadores.
// Uso: npm run bots [-- islas inicios] [--reservadas] [--historial "qué se cambió"]
import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';

if (!isMainThread) {
  const { measureIsland } = await import('../.bots/cli.js');
  parentPort.on('message', ({ k, name, options }) => parentPort.postMessage({ k, result: measureIsland(name, options) }));
} else {
  const { build } = await import('vite');
  await build({ configFile: false, logLevel: 'warn', build: { ssr: 'src/tribe/cli.ts', outDir: '.bots', emptyOutDir: true } });
  const { run, quantities, historyRow, addRow } = await import('../.bots/cli.js');

  const playAll = (names, options, log) =>
    new Promise((resolve, reject) => {
      const workers = Array.from({ length: Math.min(availableParallelism(), names.length) }, () => new Worker(new URL(import.meta.url)));
      log(`${names.length} islas en ${workers.length} procesadores`);
      const results = [];
      let next = 0;
      let done = 0;
      const give = (worker) => {
        if (next < names.length) worker.postMessage({ k: next, name: names[next++], options });
      };
      for (const worker of workers) {
        worker.on('error', reject);
        worker.on('message', ({ k, result }) => {
          results[k] = result;
          log(`${++done}/${names.length} ${names[k]}`);
          give(worker);
          if (done === names.length) Promise.all(workers.map((w) => w.terminate())).then(() => resolve(results));
        });
        give(worker);
      }
    });

  const options = quantities(process.argv.slice(2));
  const report = await run(options, console.log, playAll);
  if (options.change) {
    const path = new URL('../docs/marcador.md', import.meta.url);
    const date = new Date().toISOString().slice(0, 10);
    await writeFile(path, addRow(await readFile(path, 'utf8'), historyRow(report, date, options.change)));
    console.log('Apuntado en docs/marcador.md');
  }
}
