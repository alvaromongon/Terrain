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

## Siguientes pasos

- [x] Isla 3D navegable
- [ ] Desembarco, exploración y niebla
- [ ] Tribu: población, comida, madera y edificios
- [ ] Ecología y construcción de la gran canoa

## `legacy/`

La versión original (2014-2017): generador en C++ con libnoise, servicios y WebApi en .NET 4.5 y cliente en TypeScript 1.6 con Babylon 2. Se conserva como referencia; el código nuevo no la usa. De ahí vendrán las reglas de acciones y edificios (`legacy/TerrainGenerator.Services`).
