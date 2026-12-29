# Detalle de cerca

Troncos y animales con más forma al acercarse. **Terminado para todas las especies**, a falta del visto bueno de Álvaro a los modelos del 2026-12-29. El estilo lo aprobó el 2026-12-28.

## Tope

120.000 triángulos más en la peor vista: 100.000 en troncos y 20.000 en animales. Por árbol, unos 200 más como mucho. No se añaden hojas: se tapan unas a otras y cargan más la gráfica.

En la peor de las seis panorámicas, los troncos gastan 77.000. Los animales, 12.000 con todos los grupos a la vez. Datos en [mediciones.md](rendimiento/mediciones.md).

## Hecho

| Modelo | Triángulos antes | Ahora | Qué tiene |
|---|---|---|---|
| Árbol de hoja ancha | 100 | 252 | Tronco curvo con la base ensanchada, cuatro ramas y corteza |
| Mangle | 192 | 392 | Raíces en arco que se afinan, y corteza |
| Palmera | 132 | 296 | Tronco con anillos y base ancha, y cocos |
| Helecho | 164 | 344 | Tronco fibroso y dos hojas nuevas enrolladas |
| Pandano | 416 | 608 | Raíces en arco, ramas curvas y una piña naranja |
| Conífera | 152 | 310 | Raíz ensanchada, ramas bajo el primer piso y piñas |
| Acacia | 100 | 272 | Cinco ramas abiertas como un paraguas |
| Higuera | 394 | 572 | Tronco con lomos y raíces columna redondas |
| Metrosidero | 122 | 306 | Tres ramas y dos raíces enroscadas al tronco |
| Emergente | 136 | 292 | Contrafuertes en el pie y ramas curvas |
| Cangrejo | 34 | 122 | Caparazón abombado, ocho patas y pinzas desiguales |
| Paloma posada | 21 | 110 | Cuerpo redondo, alas plegadas, ojos y patas |
| Murciélago colgado | 24 | 108 | Alas que lo envuelven, collar dorado, hocico y orejas |
| Palomas en vuelo | 11 | 80 | Cuerpo con volumen, alas de dos tonos y cola en abanico |
| Aves marinas | 18 | 86 | Capirote y pico marcados, alas con codo |
| Murciélago en vuelo | 28 | 76 | Dedos sobre la membrana |
| Aguilucho | 26 | 76 | Plumas separadas en la punta del ala y obispillo blanco |
| Tiburón | 26 | 84 | Cuerpo en huso, dos dorsales y vientre claro |

Los peces y alevines se quedan en 10: son muchos y apenas se distinguen.

## Cómo está hecho

- **Troncos** (`src/scene/vegetation.ts`): `close` guarda el modelo detallado de cada especie, y se usa a menos de `CLOSE_RANGE`. `closeTrunk`, `closeLimb`, `boughs` y `closeStilts` dan las piezas; cada una lleva en `far` la forma del modelo que la releva, para que el cambio no se vea.
- **Corteza** (`src/scene/foliageMaterial.ts`): `Part.Bark`, y `Part.Rings` para los anillos de la palmera.
- **Animales**: `Shape` (`src/scene/bodies.ts`) da caras sueltas ya sombreadas, y `loft`, un cuerpo a partir de sus cortes. Los pequeños están en `src/scene/critters.ts`; los que vuelan o nadan, en `src/scene/wildlife.ts`.
- **Tests** (`tests/closeup.test.ts`): el tope de triángulos y que la forma lejana coincida con el modelo simple.

Si se añade o cambia un modelo, se mide con las panorámicas de [rendimiento](rendimiento/README.md) y se enseña un antes y después.

## Sin comprobar por Álvaro

- Si el panel de información se abre bien de cerca con el trackpad.
- Si la cantidad de pájaros y cangrejos está bien.
