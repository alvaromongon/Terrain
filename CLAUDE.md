# Terrain

Generador de islas en el navegador, base de un juego de estrategia.

## Documentación

Lee lo que toque antes de empezar y actualízalo en el mismo PR que el cambio. Un documento nuevo va en `docs/` y se apunta aquí.

| Documento | Cuándo leerlo |
|---|---|
| [README.md](README.md) | Qué es, cómo se ejecuta y cómo funciona por dentro cada parte |
| [docs/vision.md](docs/vision.md) | Hacia dónde va el juego, qué está decidido y qué es solo una idea |
| [docs/dinamica.md](docs/dinamica.md) | Tocar la partida: reglas de `src/tribe`, qué se gana y se pierde, la página `?partida` (`src/play`) y los bots |
| [docs/relaciones.md](docs/relaciones.md) | Cambiar qué se crea, se gasta o se arregla en el juego. Se genera desde `src/tribe/relations.ts`: no se edita a mano |
| [docs/marcador.md](docs/marcador.md) | Medir un cambio de reglas (`npm run bots`), leer cada benchmark y su historial |
| [docs/detalle-cercano.md](docs/detalle-cercano.md) | Tocar los troncos y animales de cerca: qué tiene cada modelo, cómo está hecho y su tope |
| [docs/rendimiento/README.md](docs/rendimiento/README.md) | Antes de optimizar o de añadir algo que se dibuje mucho: límites, conclusiones, lo descartado y cómo medir |
| [docs/rendimiento/mediciones.md](docs/rendimiento/mediciones.md) | Datos en crudo de cada medida, para comparar con una nueva |
| [docs/agents/workflow.md](docs/agents/workflow.md) | Trabajar con issues, PR y revisiones |

La fidelidad del ecosistema, con sus fuentes, está en la issue [La isla viva](https://github.com/alvaromongon/Terrain/issues/16).

## Antes de dar un cambio por terminado

`npm test` y `npm run build`, lo mismo que el CI. Si el cambio se ve, míralo en la aplicación construida (`npm run preview`) con Chromium y una semilla fija, por ejemplo `#sevilla`.

## Reglas del código

- `src/gen` es determinista y no importa nada de `src/scene` ni de Babylon.js. Solo usa `+ - * /` y `Math.sqrt`: la misma semilla debe dar la misma isla en cualquier navegador.
- Las reglas del juego usan la malla base (`Island`). El detalle cercano es solo visual.
- `src/tribe` son las reglas de la partida: sin pantalla, solo importa de sí mismo y de `src/gen`, y usa la misma aritmética que `src/gen`.
- `legacy/` es la versión original y no se toca.

## Push and merge policy

Agents may push `issue-*` branches, open PRs, and merge PRs of `ready-for-agent` issues once CI is green, and both reviews when the PR is guarded (see [docs/agents/workflow.md](docs/agents/workflow.md)). Ask before any other push. Merging to `master` publishes the site.

## Cambios respecto a las normas globales

El repo está en modo `prototype`: nadie depende de él y un error se deshace revirtiendo.

- **Idioma**: identificadores en inglés; comentarios, commits y textos de la interfaz en español, como el código existente.
- **Sin Docker, pruebas de carga, umbral de cobertura ni hook de pre-push**: es un sitio estático sin servidor, y el CI es el control.
