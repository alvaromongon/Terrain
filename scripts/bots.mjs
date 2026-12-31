// Juega las partidas de los bots. Uso: npm run bots [-- islas inicios]
import { build } from 'vite';

await build({ configFile: false, logLevel: 'warn', build: { ssr: 'src/tribe/cli.ts', outDir: '.bots', emptyOutDir: true } });
const { run, quantities } = await import('../.bots/cli.js');
run(quantities(process.argv.slice(2)));
