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
| B1, aprender sirve | % de partidas que gana el lector − % que gana el de corto plazo, en puntos | Pasa con 30 o más |
| B2, ningún plan manda | Se juegan 9 planes fijos (los repartos «mar», «campo» y «prisa» de `src/tribe/bots.ts` en cada uno de los tres sitios). En cada isla manda el que más gana; si empatan en cabeza, mandan todos, y si ninguno gana, ninguno. B2 es el % de islas del plan que manda en más | Pasa con 40 % como mucho. Un 0 % quiere decir que ningún plan fijo gana nada: pasa, pero no dice nada |
| B3, decisiones difíciles | % de años con decisión difícil (abajo) | Pasa con 50 % o más |
| B4, tensión | % de finales acertados mirando la partida a la mitad (abajo) | Pasa con 75 % como mucho. Se lee junto a lo que se acertaría diciendo siempre el final más común: si casi todas acaban igual, acertar es fácil |
| Remontadas | De las partidas en que un ciclón o una crecida excepcional llegó cuando iba bien (al menos 16 personas y comida para una estación), % que acaban ganadas. Sin el bot al azar | Sin umbral |
| Uso de las tareas | De cada 100 personas enviadas a alguna tarea, cuántas van a cada una, en todas las partidas y en las ganadas. Sin el bot al azar | Sin umbral. Una tarea que nadie elige sobra; una que siempre está al ganar manda demasiado |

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

Una fila por versión de las reglas (`RULES_VERSION`) y juego de islas; volver a medir la misma versión sustituye su fila. Las cifras, como arriba: valor y margen. En B2 va además el plan que manda, y en el uso, cada tarea en todas las partidas / en las ganadas.

| Versión | Islas | Fecha | B1 | B2 | B3 | B4 | Remontadas | Gana el lector (%) | Uso de las tareas | Qué se cambió |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | ajuste | 2026-12-31 | 34 [19; 51] | 0 [0; 0] | 3 [1; 5] | 93 [85; 100] | 24 [6; 43] | 34 [19; 51] | recolectar 14 [12; 16] / 0 [0; 1]<br>pescar 32 [26; 38] / 54 [49; 57]<br>cultivar 37 [32; 43] / 22 [18; 27]<br>talar 5 [4; 5] / 7 [6; 8]<br>canoa 11 [10; 13] / 17 [15; 20] | Primera medida |
| 1 | reservadas | 2026-12-31 | 60 [42; 77] | 5 [0; 15] campo en la vega | 6 [3; 10] | 88 [77; 97] | 34 [10; 55] | 60 [42; 77] | recolectar 15 [13; 17] / 1 [0; 1]<br>pescar 34 [28; 40] / 52 [47; 56]<br>cultivar 33 [27; 38] / 26 [22; 29]<br>talar 6 [5; 6] / 6 [6; 7]<br>canoa 13 [12; 15] / 16 [15; 17] | Primera medida |
<!-- historial -->
