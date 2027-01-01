# La dinámica: leer y apostar

Las reglas de la partida, tal como están en `src/tribe` (versión 1). Los números viven en `src/tribe/rules.ts`; lo que rinde cada tarea, en `src/tribe/yields.ts`. Son una primera propuesta sin ajustar.

La próxima versión cambia la premisa: unos náufragos con hambre y una canoa dañada. Sus relaciones y números están en [Las relaciones del juego](relaciones.md), y estas reglas todavía no los usan.

## La partida

Una tribu de 20 personas con 30 raciones llega a una isla donde nadie ha vivido y elige uno de tres sitios, sacados del terreno de esa isla:

| Sitio | Qué tiene |
|---|---|
| Vega | La tierra más fértil, donde el río se sale |
| Costa | A la orilla, con el mayor arrecife para pescar |
| Alto | A salvo de las crecidas, y pobre |

Cada año se decide dos veces, **antes de las lluvias** y **antes de la seca**, cuánta gente va a cada tarea. Quien no va a ninguna no hace nada. Antes de la seca ya se sabe cuánto ha llovido.

| Tarea | Qué da | Qué le hace a la isla |
|---|---|---|
| Recolectar | Comida del bosque que rodea al poblado; en la seca, menos | Nada |
| Pescar | Comida del arrecife cercano | Nada |
| Cultivar | Comida según el suelo; un año seco la pierde, y en la seca da mucho menos, algo más en las vegas | Una parcela por persona queda sin bosque y casi sin hierba |
| Talar | Madera: cada persona tala 8 celdas (unas 20 ha) | El suelo queda al aire, la lluvia se lleva tierra a la laguna y, con los años, hay menos pesca |
| Canoa | Labra la madera cortada: 3 celdas de bosque por persona y estación, 160 en total | Nada |

Cuanta más gente va a una tarea de comida, menos saca cada uno, con un tope que da el sitio. Lo que hay en el bosque, el arrecife y el suelo sale del simulador en cada momento.

## Comer, morir y nacer

- Cada persona come una ración por estación. De lo que sobra, aguanta tres cuartas partes hasta la siguiente.
- De cada ración que falta mueren 0,4 personas.
- Si al acabar el año sobra comida para todos, nace un 6 % más de gente.

## Cómo acaba

- **Se gana** al zarpar, en cuanto la canoa está terminada, hay al menos 15 personas y víveres para 2 raciones por persona.
- **Se pierde** con menos de 6 personas, o si pasan 30 años sin zarpar.
- Cada final guarda su causa principal. En un hambre, la que más raciones ha quitado desde la última vez que hubo comida de sobra, sin volver a contar las que ya explicaron un hambre anterior: sequía, ciclón, crecida, isla agotada (bosque, pesca o suelo peor que al llegar) o reparto (lo que ninguna de las otras explica). El límite de 30 años es la causa «tiempo».

## Lo que se puede leer y lo que no

- **El año seco avisa** en la seca anterior: los alisios vienen flojos o muy flojos ([detalle](../README.md)). Antes de las lluvias se recuerda lo visto en la seca.
- **El ciclón y la crecida excepcional llegan sin aviso.** Se llevan parte de la despensa, de lo sembrado, de la canoa y algo de gente. La crecida solo llega a lo que está en zona inundable.
- El daño a la isla no se rebaja: se elige cuándo empieza la partida. El primer año no trae ninguno de los dos, y nunca vienen dos años seguidos con alguno.

**Ir bien** es tener al menos 16 personas y comida para una estación. A una partida que va bien, un solo golpe no la acaba, y el golpe por sí solo no deja a nadie por debajo de quienes hacen falta para seguir.

## En la web

Con `?partida` en la dirección (<https://alvaromongon.github.io/Terrain/?partida>) se juega una partida con textos y botones, sin dibujos, con las mismas reglas de `src/tribe` que usan los bots. Antes de decidir se ve lo mismo que ven ellos; después, lo que ha pasado y por qué. Cada año acaba en una pantalla donde parar.

La isla es al azar y cada partida nueva usa otra; con `?partida#semilla`, la primera es la de esa semilla. La partida empieza siempre en el primer año de inicio válido de la isla, el primero que juegan los bots. No se guarda: al recargar se pierde.

Al acabar se copia un resumen para enviarlo: versión de las reglas (`reglas`), semilla numérica de la isla (`isla`), año de inicio (`inicio`), sitio (`sitio`), decisiones (`decisiones`, cada una con la gente en recolectar, pescar, cultivar, talar y canoa), final (`final`), años jugados (`años`) y tiempo desde que la isla estuvo lista (`minutos`). No lleva datos personales. `replay` (`src/play/summary.ts`) repite la partida a partir de él.

El código está en `src/play`: la isla y las reglas corren en un worker (`session.ts`), y lo que se ve en cada momento (`play.ts`, `render.ts`) no toca la pantalla, que es cosa de `page.ts`.

## Los bots

Cómo se ejecutan, qué miden y qué ha salido en cada versión: [El marcador de los bots](marcador.md).

| Bot | Cómo juega |
|---|---|
| Al azar | Reparte a suertes |
| A corto plazo | Busca comida solo para esta estación; el resto, a la canoa |
| Prudente | Quiere dos estaciones de sobra antes de poner gente en la canoa |
| De plan fijo | En la costa, el mismo reparto pase lo que pase |
| Lector | Guarda de más si los alisios aflojan, no siembra lo que la sequía va a perder y deja de talar si la pesca baja |

Todos ven lo mismo que vería una persona: ninguno sabe qué tiempo viene, salvo lo que dicen los alisios.
