import { defineConfig } from 'vite';

// Rutas relativas: el build funciona en cualquier subcarpeta (p. ej. GitHub Pages).
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 2000 },
});
