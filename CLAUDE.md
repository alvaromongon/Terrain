# Terrain

Generador de islas en el navegador, base de un juego de estrategia. Qué es, cómo se ejecuta y cómo funciona por dentro: [README](README.md). Hacia dónde va: [docs/vision.md](docs/vision.md).

## Antes de dar un cambio por terminado

`npm test` y `npm run build`, lo mismo que el CI. Si el cambio se ve, míralo en la aplicación construida (`npm run preview`) con Chromium y una semilla fija, por ejemplo `#sevilla`.

## Reglas del código

- `src/gen` es determinista y no importa nada de `src/scene` ni de Babylon.js. Solo usa `+ - * /` y `Math.sqrt`: la misma semilla debe dar la misma isla en cualquier navegador.
- Las reglas del juego usan la malla base (`Island`). El detalle cercano es solo visual.
- `legacy/` es la versión original y no se toca.

## Push and merge policy

Agents may push `issue-*` branches, open PRs, and merge PRs of `ready-for-agent` issues once CI is green, and both reviews when the PR is guarded (see [docs/agents/workflow.md](docs/agents/workflow.md)). Ask before any other push. Merging to `master` publishes the site.

## Cambios respecto a las normas globales

El repo está en modo `prototype`: nadie depende de él y un error se deshace revirtiendo.

- **Idioma**: identificadores en inglés; comentarios, commits y textos de la interfaz en español, como el código existente.
- **Sin Docker, pruebas de carga, umbral de cobertura ni hook de pre-push**: es un sitio estático sin servidor, y el CI es el control.
