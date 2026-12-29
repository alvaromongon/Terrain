# Detalle de cerca

Troncos y animales con más forma al acercarse. **A medias**: el estilo lo aprobó Álvaro el 2026-12-28 y falta llevarlo al resto de especies.

## Tope

120.000 triángulos más en la peor vista: 100.000 en troncos y 20.000 en animales. Por árbol, unos 200 más como mucho. No se añaden hojas: se tapan unas a otras y cargan más la gráfica.

En la peor de las seis panorámicas, los troncos hechos gastan 41.000.

## Hecho ([PR 43](https://github.com/alvaromongon/Terrain/pull/43))

| Modelo | Triángulos antes | Ahora | Qué tiene |
|---|---|---|---|
| Árbol de hoja ancha | 100 | 252 | Tronco curvo con la base ensanchada, cuatro ramas y corteza |
| Mangle | 192 | 392 | Raíces en arco que se afinan, y corteza |
| Cangrejo | 34 | Entre 100 y 150 | Caparazón abombado, ocho patas y pinzas desiguales |

## Falta

| Modelo | Triángulos ahora | Objetivo |
|---|---|---|
| Palmera, conífera, acacia, higuera, helecho, pandano, metrosidero y emergente | De 100 a 416 | Tronco detallado, hasta 200 más |
| Paloma posada y murciélago colgado | 21 y 24 | De 100 a 150 |
| Aves, murciélagos en vuelo, rapaces y tiburones | De 11 a 28 | Hasta 100 |

Los peces y alevines se quedan en 10: son muchos y apenas se distinguen.

## Cómo está hecho

- **Troncos** (`src/scene/vegetation.ts`): `close` guarda el modelo detallado de cada especie, y se usa a menos de `CLOSE_RANGE`. `closeTrunk`, `boughs` y `closeStilts` dan las piezas; cada una lleva en `far` la forma del modelo que la releva, para que el cambio no se vea.
- **Corteza** (`src/scene/foliageMaterial.ts`): `Part.Bark`.
- **Animales pequeños** (`src/scene/critters.ts`): un `Body` de caras sueltas. Los que vuelan o nadan están en `src/scene/wildlife.ts`.
- **Tests** (`tests/closeup.test.ts`): el tope de triángulos y que la forma lejana coincida con el modelo simple.

Después de cada grupo se mide con las panorámicas de [rendimiento](rendimiento/README.md) y se enseña un antes y después.

## Sin comprobar por Álvaro

- Si el panel de información se abre bien de cerca con el trackpad.
- Si la cantidad de pájaros y cangrejos está bien.
