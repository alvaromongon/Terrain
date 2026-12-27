import { defineConfig } from 'vitest/config';

// Rutas relativas: el build funciona en cualquier subcarpeta (p. ej. GitHub Pages).
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 2000 },
  // Algunos tests simulan más de mil años: en una máquina lenta del CI pasan de los 5 s de serie.
  test: { testTimeout: 30_000 },
});
