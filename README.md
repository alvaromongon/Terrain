# Terrain

Generador de islas en el navegador, base de un futuro juego de estrategia: una tribu llega en canoa a una isla deshabitada y tiene que prosperar sin agotarla.

Todo se calcula en el cliente, sin servidor. La misma semilla da siempre la misma isla, así que basta compartir el enlace.

## Uso

Requiere Node 22 o superior.

```bash
npm install
npm run dev
```

| Orden | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm test` | Tests del generador |
| `npm run build` | Comprueba tipos y genera el sitio estático en `dist/` |

**Controles:** arrastrar o WASD para moverse, botón derecho o Q/E para girar, rueda o pellizco para acercar, clic para consultar el terreno.

## Cómo se genera una isla

1. **Forma y levantamiento** (`src/gen/island.ts`): ruido de gradiente deformado, a media resolución.
2. **Erosión fluvial** (`src/gen/hydrology.ts`): en cada paso se calcula el drenaje con *priority-flood* y el agua excava los valles (*stream power*). Garantiza que todo río baja hasta el mar.
3. **Clima**: el viento húmedo entra por el oeste y descarga al subir las montañas. El este queda seco.
4. **Biomas, ríos, vegetación y color del suelo**, con sombras del relieve precalculadas.

La generación corre en un Web Worker y no depende de Babylon.js, que solo se usa en `src/scene`. En `src/gen` no se usan `Math.sin`, `Math.pow` y similares: su resultado puede variar entre navegadores y romper la reproducibilidad.

## Niveles de zoom

La isla se divide en bloques de 32×32 celdas (`src/scene/chunks.ts`) y cada uno usa el nivel que toca según su distancia a la cámara:

| Distancia | Terreno | Vegetación | Mapa |
|---|---|---|---|
| Lejos | Media resolución | Árboles simplificados | Cumbres y ríos principales |
| Media | Malla base (80 m) | Árboles completos | Todos los nombres |
| Cerca | Hasta 20 m, con relieve fino | Hierba, arbustos y rocas | Sin nombres |

El detalle cercano se calcula al acercarse, en el worker y a partir de la semilla. Es **solo visual**: las reglas del juego usan siempre la malla base (`Island`).

Para medir el rendimiento, pulsa `F` sobre el mapa o añade `?fps` a la dirección, antes de `#`.

## Estaciones y crecidas

Se calculan al generar la isla (`src/gen/seasons.ts`), así que el juego puede usarlas, no solo pintarlas:

- **Régimen de los ríos**: cada tramo es permanente o torrente según el agua que su cuenca aporta sin lluvias. Un mismo río puede secarse al cruzar la zona árida.
- **Riesgo de inundación**: altura de cada celda sobre el cauce al que desagua, comparada con lo que sube ese río en una crecida. Distingue lo que se inunda cada año, lo que solo se inunda en crecidas excepcionales y lo que está a salvo.

Cambiar de estación no regenera nada: el material del suelo interpola entre estados.

## Mareas, arrecife y desembarcos

`src/gen/sea.ts` modela el fondo marino sin tocar la tierra:

- **Arrecife**: una barrera de coral separa la laguna del mar abierto. Frente a los ríos grandes, el agua dulce deja un paso.
- **Mareas**: la altura 0 de la malla es la pleamar. En bajamar el mar desciende y descubre playas, bajíos y la cresta del coral.
- **Desembarcos**: se busca ruta para una canoa, con su calado, desde mar abierto y en ambas mareas. Cada tramo de costa queda como accesible siempre, solo en pleamar, peligroso por el oleaje o inaccesible.

## Siguientes pasos

- [x] Isla 3D navegable
- [x] Niveles de zoom
- [x] Estaciones, torrentes y crecidas
- [x] Mareas y arrecife
- [ ] Desembarco, exploración y niebla
- [ ] Tribu: población, comida, madera y edificios
- [ ] Ecología y construcción de la gran canoa

## `legacy/`

La versión original (2014-2017): generador en C++ con libnoise, servicios y WebApi en .NET 4.5 y cliente en TypeScript 1.6 con Babylon 2. Se conserva como referencia; el código nuevo no la usa. De ahí vendrán las reglas de acciones y edificios (`legacy/TerrainGenerator.Services`).
