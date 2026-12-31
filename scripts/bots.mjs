// Juega las partidas de los bots. Uso: npm run bots [-- islas inicios]
import { build } from 'vite';

await build({ configFile: false, logLevel: 'warn', build: { ssr: 'src/tribe/cli.ts', outDir: '.bots', emptyOutDir: true } });
const { run } = await import('../.bots/cli.js');
const [islands, starts] = [2, 3].map((k) => Number(process.argv[k] ?? NaN));
run({ islands: Number.isNaN(islands) ? undefined : islands, starts: Number.isNaN(starts) ? undefined : starts });
