# Visión e ideas del juego

Lo que se ha hablado y **no está en el código**: hacia dónde va el juego, qué está decidido, qué es solo una idea y qué queda por responder. Cómo funciona lo ya construido está en el [README](../README.md).

Cada punto lleva su origen:

- **[A]** idea o decisión de Álvaro.
- **[OK]** propuesta de Claude que Álvaro aprobó o encargó construir.
- **[P]** propuesta de Claude, sin decidir. Se puede cambiar o tirar.

Cuando una idea se convierte en trabajo, pasa a un issue y aquí queda solo el enlace.

## El juego en pocas líneas

- **[A]** Un generador de islas realista (valles, ríos, montañas, climas), bonito pero rápido y jugable en la web. Sirve también para enseñar lo que Álvaro sabe hacer.
- **[A]** Una tribu pequeña, tipo exploradores de la Polinesia, llega en barco a una isla y tiene que desarrollarse. Inspiración: la serie Civilization.
- **[A]** La isla es un **micromundo** que cambia: mareas, volcanes, ríos de montaña que no siempre corren y que inundan terrenos que por eso no sirven para ciertas cosas.
- **[P]** Lo que lo distingue: no luchas contra otra civilización, **aprendes a leer la isla**. Es finita y reacciona a lo que haces.
- **[P]** Final: prosperar hasta construir una **gran canoa** y zarpar a la siguiente isla sin dejar la tuya arruinada.

## Decisiones que condicionan lo demás

- **[OK]** Todo en el navegador, sin servidor. TypeScript, Vite y Babylon.js. C# solo tendría sentido con multijugador.
- **[OK]** La semilla de la URL define la isla, idéntica en cualquier navegador. En `src/gen` solo se usan `+ - * /` y `Math.sqrt`.
- **[OK]** La malla base (`Island`) manda en las reglas. El detalle cercano es solo visual: acercarse nunca cambia la partida.
- **[OK]** La altura 0 es la pleamar, así que las mareas nunca invaden la tierra.
- **[P]** La isla generada no se modifica. Lo que cambia en la partida (niebla, talas, edificios, lava) irá en capas de estado aparte; guardar una partida será la semilla más esas capas.
- **[P]** Por turnos, y cada turno una estación. El original era en tiempo real.
- **[P]** El visor actual se mantiene como modo libre, para enseñar el generador sin jugar.

## Regla de diseño para cada fenómeno

**[P]** Para que no se quede en decorado, todo fenómeno debe **dar una señal, tener un efecto y pedir una decisión**.

| Fenómeno | Qué cambia | Qué decide el jugador | Estado |
|---|---|---|---|
| Estaciones, torrentes y crecidas | Ríos que se secan, vegas que se inundan | Suelo fértil que se inunda, o vivir más arriba | Simulado y visible; aún no afecta a ninguna partida |
| Mareas y arrecife | Descubren bajíos; el coral cierra el paso | Cuándo y por dónde desembarcar, pescar o zarpar | Simulado y visible; aún no afecta a ninguna partida |
| Tala | Laderas que se erosionan, laguna turbia | Madera hoy o pesca mañana | Idea |
| Años secos y ciclones | Cambia la lluvia | Cuánta reserva guardar | Idea |
| Volcán | Temblores, humo, lava que desvía ríos; años después, suelo muy fértil | Cuánto arriesgar viviendo cerca | Idea; la última, porque cambia el relieve y obliga a recalcular los ríos |

## Verticales

### 1. Juego

Reglas, turnos, tribu, economía y final de partida.

- **Llegada [P]**: la canoa aparece en mar abierto y se mueve con un clic; busca ruta sola, y el coral o la bajamar le cierran el paso. Desembarcar funda el campamento.
- **Exploración [P]**: niebla. Desde el mar solo se distinguen la costa cercana y las cumbres; un explorador descubre el interior.
- **Turnos [P]**: hacen avanzar marea y estación, que dejan de ser botones.
- **Tribu [P]**: unas 20 personas y algunas semillas al llegar.
- **El terreno decide [P]**: el lado húmedo da comida, el seco piedra, los ríos marcan dónde asentarse. Las crecidas dejan suelo fértil.
- **Edificios [P]**: partir de los cuatro del original.

Reglas del original (`legacy/TerrainGenerator.Services/Implementations/Storage/ActionRulesFileStorage.cs`), como punto de partida:

| Acción | Personas | Duración | Resultado |
|---|---|---|---|
| Sin tarea (recolectar) | 1 | continua | 1 de comida |
| Talar un árbol | 1 | 30 s | 1 de madera |
| Tipi | 1 | 60 s | — |
| Choza | 2 | 120 s | — |
| Granero | 3 | 240 s | — |
| Horno | 3 | 240 s | — |

Se empezaba con 5 personas, la mitad trabajaba, y al llenar el cupo de comida nacía alguien. El mensaje de bienvenida: *"Your tribe is tired of walking around. Use the menu to build your first building and settle down."*

### 2. Mundo

El simulador de la isla (`src/gen`): datos deterministas y con tests. No sabe nada de gráficos.

- Suelo fértil tras la crecida **[P]**.
- Erosión por tala, años secos, ciclones y volcán (tabla de arriba).
- Vida: marisco en bajamar, peces en la laguna **[P]**.

### 3. Vista

Lo que se ve y se toca (`src/scene`, interfaz): gráficos, cámara, movimiento, móvil, sonido.

- **[A]** Capas como Google Maps: de lejos, lo general; al acercarse, cada vez más detalle.
- **[P]** Que cambie también la información: de lejos biomas, vientos y nombres; a media distancia cuencas y zonas inundables; de cerca peces y tu gente.
- Animación de la canoa y las personas; sonido **[P]**.
- Avisos conocidos: los nombres de cumbres pueden pisar el título; los ríos terminan antes del mar en bajamar.

### 4. Plataforma

Lo que sostiene al resto: rendimiento, guardado de partidas, publicación, tests y cómo se trabaja en el repo.

- Medir la fluidez en un móvil y en el zoom máximo. Dato conocido: 120 FPS en el ordenador de Álvaro a media distancia, antes de estaciones y mareas.
- Probar gestos táctiles y Safari, que no se han comprobado en dispositivos reales.
- Guardar y compartir partidas **[P]**.

## Preguntas abiertas

1. ¿Turnos por estación, o marea y estación a ritmos distintos? Una estación tiene muchas mareas: quizá dos escalas, una para moverse y otra para construir.
2. ¿Casillas visibles o movimiento libre? La celda mide unos 80 m y la isla unos 500 km².
3. ¿Se gana solo con la gran canoa, o hay más finales? ¿Cómo se pierde?
4. ¿Cuánto dura una partida: veinte minutos o varias tardes?
5. ¿La siguiente isla continúa la partida (archipiélago) o es el final?
6. ¿Los edificios se mantienen o se adaptan a la Polinesia? El tipi no lo es.

## Orden previsto

1. Canoa, niebla y turnos: el primer momento jugable.
2. Tribu: población, comida, madera y edificios.
3. Ecología (tala, años secos) y la gran canoa, con final de partida.
4. Volcán.
