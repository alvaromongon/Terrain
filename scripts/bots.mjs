// Juega las partidas de los bots. Uso: npm run bots [-- islas inicios]
import { build } from 'vite';

await build({ configFile: false, logLevel: 'warn', build: { ssr: 'src/tribe/cli.ts', outDir: '.bots', emptyOutDir: true } });
const { run } = await import('../.bots/cli.js');
const [islands, starts] = process.argv.slice(2).map(Number);
run({ islands: islands || undefined, starts: starts || undefined });
