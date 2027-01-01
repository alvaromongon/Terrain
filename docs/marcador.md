# El marcador de los bots

Cómo se mide la [dinámica](dinamica.md) con bots, cómo se lee cada número y lo que ha salido en cada versión de las reglas. Los benchmarks y sus umbrales (estimados) son los de [la spec](https://github.com/alvaromongon/Terrain/issues/59).

## Cómo medir

| Orden | Qué hace |
|---|---|
| `npm run bots` | Las 20 islas de ajuste desde 10 años de inicio distintos |
| `npm run bots -- 3 4` | Una prueba: 3 islas desde 4 inicios |
| `npm run bots -- --reservadas` | Las 20 islas reservadas |
| `npm run bots -- --historial "qué se cambió"` | Además apunta la medida en el historial; vale con `--reservadas` |

Cada isla se juega en un procesador y al final se dice cuánto ha tardado. La medida completa de un juego de islas tarda unos 10 minutos con 4 procesadores (medido el 2026-12-31 en una sesión en la nube, una vez cada juego: 600 s las de ajuste y 487 s las reservadas). El CI no ejecuta la orden entera: solo sus tests, con partidas pequeñas.

Las 20 islas reservadas (`reservada-1` a `reservada-20`) son siempre las mismas. Sirven para ver si las reglas se han ajustado solo a las otras 20: **no se miran al ajustar**. La orden normal ni las juega ni las enseña.

## Cómo leer cada número

**El margen de error** va entre corchetes y es del 90 %: se repite la cuenta 1.000 veces sorteando las islas con repetición (bootstrap) y se queda el 90 % central. Se sortean islas, y no partidas, porque las de una misma isla se parecen. Con pocas islas es muy ancho. Si sale igual por los dos lados (`0 [0; 0]`) es que todas las islas dan lo mismo, no que el número sea exacto.

| Número | Fórmula | Cómo se lee |
|---|---|---|
| Gana | Partidas ganadas entre jugadas, de cada bot, y las causas de las derrotas | El contexto de los demás |
| B1, aprender sirve | % de partidas que gana el lector − % que gana la mejor estrategia que no lee la isla, en puntos. Compiten el de corto plazo, el prudente, el de plan fijo, los nueve repartos fijos y las nueve recetas; el azar, no | Pasa con 15 o más, si además el margen no baja de 0 |
| B2, ningún plan manda | Se juegan 18 planes: los repartos «mar», «campo» y «prisa» en cada sitio, y las recetas (abajo). En cada isla manda el que más gana; si empatan en cabeza, mandan todos, y si ninguno gana, ninguno. B2 es el % de islas del plan que manda en más | Pasa con 40 % como mucho |
| B3, decisiones difíciles | % de años con decisión difícil (abajo) | Sin umbral: se anota hasta compararla con partidas de personas |
| B4, tensión | Mirando la partida a la mitad (abajo), de los finales que no acertaría decir siempre el más común, % que se adivina | Pasa con 50 % como mucho. Solo vale si el lector gana entre el 30 % y el 80 %: fuera de ahí casi todas acaban igual |
| Remontadas | De las partidas en que un ciclón o una crecida excepcional llegó cuando iba bien (al menos 16 personas y comida para una estación), % que acaban ganadas. Sin el bot al azar | Sin umbral |
| Uso de las tareas | De cada 100 personas enviadas a alguna tarea, cuántas van a cada una, en todas las partidas y en las ganadas. Sin el bot al azar | Sin umbral. Una tarea que nadie elige sobra; una que siempre está al ganar manda demasiado |

### De dónde salen los umbrales

Se revisaron una sola vez, el 2027-01-01, con la primera medida, y ya no cambian. Están en `THRESHOLDS` (`src/tribe/benchmarks.ts`).

- **B1** comparaba con el bot de corto plazo, que no gana nunca, y pedía 30 puntos. Los 15 frente a un rival mucho más fuerte son una estimación.
- **B2** solo probaba los nueve repartos fijos, y por eso no vio que una receta ganaba casi siempre.
- **B3** pedía el 50 %, pero según los márgenes que se elijan sale entre casi 0 % y el 32 % (medido una vez en las islas de ajuste, con las partidas del primer inicio).
- **B4** pedía acertar el 75 % como mucho. Cuando se gana la mitad de las partidas, es lo mismo que adivinar el 50 % de lo que queda.

Con las fórmulas anteriores, la versión 1 daba en las islas de ajuste / reservadas: B1 34 / 60, B2 0 / 5 y B4 93 / 88. Esas cifras no se pueden comparar con las del historial.

### Qué es una receta

Una persona que no lee la isla: elige un sitio, pone siempre 4, 7 o 10 personas en la canoa hasta acabarla y manda al resto donde más comida dé un año normal. No mira la lluvia ni los alisios. **Si alguien encuentra jugando otra que gane siempre, se añade a `PLANS`** (`src/tribe/bots.ts`).

### B3, qué es una decisión difícil

Se mira en las partidas del lector desde los 2 primeros inicios de cada isla, antes de las lluvias de cada año.

1. Se prueban seis repartos: el del lector, el de corto plazo, el prudente, el de plan fijo, todos a la comida, y mitad a la comida (a partes iguales entre pescar y recolectar) con la otra mitad entre talar y la canoa.
2. Con cada uno se copia la partida, se aplica y sigue el lector hasta 5 años en total. La copia trae el tiempo que de verdad va a venir: mide lo que vale cada opción, no lo que se podía saber.
3. Cada opción vale 1 si gana, 0 si pierde y, si sigue, 0,9 × la media de canoa (la madera cortada sin labrar cuenta la mitad), gente (sobre 20) y comida (sobre 2 raciones por persona), cada una hasta 1.
4. Es difícil si la mejor y otra distinta se llevan 0,05 o menos y alguna queda 0,15 o más por debajo de la mejor. Dos repartos son distintos si cambian de sitio al menos a la cuarta parte de la gente.

Los márgenes 0,05 y 0,15, los 5 años y los seis repartos son una primera elección sin validar. Los años cercanos al límite de 30, en que se pierde se haga lo que se haga, no cuentan como difíciles.

### B4, cómo se acierta el final

Con las partidas del lector. Para cada isla se aprende con las demás y se comprueba con ella, así que todas se comprueban y ninguna consigo misma.

- **La mitad** es la de cada partida: lo que se veía antes de la decisión que la parte en dos.
- **Lo que se mira**: gente, comida por persona, canoa, madera cortada, bosque, pesca y sitio. No va el año, que diría cuánto ha durado.
- **Cómo acierta**: busca las partidas aprendidas más parecidas (como mucho 15) y dice el final de la mayoría.

Es una cota por abajo de lo que se puede adivinar: otro método podría acertar más.

## Historial

Una fila por versión de las reglas (`RULES_VERSION`) y juego de islas; volver a medir la misma versión sustituye su fila. Las cifras, como arriba: valor y margen. En B1 va además la mejor estrategia sin leer la isla; en B2, el plan que manda, y en el uso, cada tarea en todas las partidas / en las ganadas.

| Versión | Islas | Fecha | B1 | B2 | B3 | B4 | Remontadas | Gana el lector (%) | Uso de las tareas | Qué se cambió |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | ajuste | 2027-01-01 | -55 [-72; -38] 10 a la canoa en la costa | 95 [85; 100] 10 a la canoa en la costa | 3 [1; 5] | 79 [45; 100] | 24 [6; 43] | 34 [19; 51] | recolectar 14 [12; 16] / 0 [0; 1]<br>pescar 32 [26; 38] / 54 [49; 57]<br>cultivar 37 [32; 43] / 22 [18; 27]<br>talar 5 [4; 5] / 7 [6; 8]<br>canoa 11 [10; 13] / 17 [15; 20] | Mismas reglas, medidas de otra forma: recetas en B1 y B2, B4 por encima del final más común |
| 1 | reservadas | 2027-01-01 | -39 [-57; -23] 10 a la canoa en la costa | 100 [100; 100] 10 a la canoa en la costa | 6 [3; 10] | 69 [42; 89] | 34 [10; 55] | 60 [42; 77] | recolectar 15 [13; 17] / 1 [0; 1]<br>pescar 34 [28; 40] / 52 [47; 56]<br>cultivar 33 [27; 38] / 26 [22; 29]<br>talar 6 [5; 6] / 6 [6; 7]<br>canoa 13 [12; 15] / 16 [15; 17] | Mismas reglas, medidas de otra forma: recetas en B1 y B2, B4 por encima del final más común |
<!-- historial -->
