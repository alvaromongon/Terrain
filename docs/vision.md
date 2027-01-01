# Visión e ideas del juego

Lo que se ha hablado y **no está en el código**: hacia dónde va el juego, qué está decidido, qué es solo una idea y qué queda por responder. Cómo funciona lo ya construido está en el [README](../README.md).

Cada punto lleva su origen:

- **[A]** idea o decisión de Álvaro.
- **[OK]** propuesta de Claude que Álvaro aprobó o encargó construir.
- **[P]** propuesta de Claude, sin decidir. Se puede cambiar o tirar.

Cuando una idea se convierte en trabajo, pasa a un issue y aquí queda solo el enlace.

## El juego en pocas líneas

- **[A]** **Primer objetivo: simular el ecosistema de una isla.** Se ha ido estabilizando con los años y ahora es estable; lluvia, terreno, plantas y, más adelante, animales se influyen entre sí. A escala de una isla, para acotar la complejidad. Spec: [La isla viva](https://github.com/alvaromongon/Terrain/issues/16).
- **[A]** El hombre llega después e introduce variaciones que pueden cambiar ese ecosistema. Es jugar sobre una isla viva, no sobre un terreno que no se altera.
  - **[A]** Al aparecer el hombre todo se trastoca: come animales de todos los niveles de la cadena trófica.
  - **[P]** También trae ratas, cerdos y perros, que cazan y crían por su cuenta. En Fiyi y Tonga, los primeros pobladores [comían peces, tortugas, lagartos y aves](https://pmc.ncbi.nlm.nih.gov/articles/PMC122582/), y varias especies se extinguieron.
- **[A]** Realismo e información van juntos: si se explica de forma inteligente, quien juega lo entiende y además aprende.
- **[A]** Un generador de islas realista (valles, ríos, montañas, climas), bonito pero rápido y jugable en la web. Sirve también para enseñar lo que Álvaro sabe hacer.
- **[A]** Unos pocos náufragos de la Polinesia, perdidos de su grupo, llegan a una isla con hambre y una canoa dañada. Tienen que desarrollarse y ser capaces de salir. Usar las cosas las gasta: se arreglan o se aprovechan ([relaciones](relaciones.md)). Inspiración: la serie Civilization.
- **[A]** La isla es un **micromundo** que cambia: mareas, volcanes, ríos de montaña que no siempre corren y que inundan terrenos que por eso no sirven para ciertas cosas.
- **[OK]** Lo que lo distingue: no luchas contra otra civilización, **aprendes a leer la isla**. Es finita y reacciona a lo que haces.
- **[OK]** La dinámica es **leer y apostar**: cada año lees las señales de la isla, repartes a tu gente y la isla responde. Spec: [Leer la isla y apostar](https://github.com/alvaromongon/Terrain/issues/59).
- **[OK]** Final: zarpar con una tripulación y víveres en una canoa en buen estado, arreglando la que se trajo o haciendo otra.

## Decisiones que condicionan lo demás

- **[OK]** Todo en el navegador, sin servidor. TypeScript, Vite y Babylon.js. C# solo tendría sentido con multijugador.
- **[OK]** La semilla de la URL define la isla, idéntica en cualquier navegador. En `src/gen` solo se usan `+ - * /` y `Math.sqrt`.
- **[OK]** La malla base (`Island`) manda en las reglas. El detalle cercano es solo visual: acercarse nunca cambia la partida.
- **[OK]** La altura 0 es la pleamar, así que las mareas nunca invaden la tierra.
- **[P]** La isla generada no se modifica. Lo que cambia en la partida (niebla, talas, edificios, lava) irá en capas de estado aparte; guardar una partida será la semilla más esas capas.
- **[A]** Tiempo continuo, no turnos: se decidió tras probarlo en el simulador. Se puede parar, y acercarse frena sin que alejarse pase nunca de la velocidad elegida.
  - **[OK]** El tiempo se para solo cuando hay algo que decidir, y cada acción dura.
  - **[P]** El resultado no depende de la velocidad, del zoom ni del equipo.
- **[OK]** Movimiento libre con un clic, sin rejilla a la vista; las reglas usan las celdas de la malla base.
- **[A]** La duración de la partida no se limita por ahora: se verá al jugar.
- **[A]** El flujo del juego se cambiará tantas veces como haga falta. Las specs se escriben para poder cambiarlas.
- **[P]** El simulador actual se mantiene como modo libre, para enseñar el generador sin jugar.

## Qué es tener éxito

- **[A]** **Simulador**: simular de manera fehaciente el ecosistema de una isla. Spec: [La isla viva](https://github.com/alvaromongon/Terrain/issues/16).
- **[A]** **Juego**: que a las personas les guste jugar y quieran continuar. No se busca vender ni hacer perder el tiempo, sino **enseñar**.
  - **[OK]** Se mide por si empiezan otra partida y si han aprendido algo. El tiempo de juego se anota, pero no decide solo.
  - **[A]** Unos benchmarks dicen si cada cambio mejora: los bots y agentes filtran, y las personas deciden. Cuáles son y sus umbrales: [spec](https://github.com/alvaromongon/Terrain/issues/59).
- **[A]** Para enganchar, apoyarse en las teorías probadas que explican el scroll infinito o las tragaperras.

**[P]** Cómo llevarlo a la isla:

| Qué engancha | En la isla |
|---|---|
| La curiosidad: saber que falta algo por saber. Además, [se recuerda mejor lo que se aprende con curiosidad](https://pmc.ncbi.nlm.nih.gov/articles/PMC4252494) | Siempre hay una pregunta a la vista: qué hay tras la niebla, por qué baja turbio el río |
| Lo incierto: un resultado que no se sabe seguro atrae más que uno fijo | El año seco avisa antes, aunque no siempre acierta; el ciclón y la crecida excepcional llegan sin avisar |
| [Decidir por uno mismo y notar que se mejora](https://link.springer.com/content/pdf/10.1007%2Fs11031-006-9051-8.pdf): es lo que predice disfrutar de un juego y volver | Acertar con el sitio porque se ha entendido la isla |
| Lo que queda a medias pide terminarse | Un bosque que vuelve, un campamento que espera su primera crecida |

**[OK]** Se toman lo incierto y el bucle, sin engaños. Lo que no se copia, porque alarga el tiempo sin enseñar: premios por sorteo, rachas que se pierden por no entrar, avisos para que vuelvas y pantallas sin final. Los premios prometidos de antemano pueden incluso [quitar las ganas de hacer lo que ya gustaba](https://pubmed.ncbi.nlm.nih.gov/10589297/).

**[P]** Por qué el tiempo no decide solo: en un estudio con 38.000 jugadores, [importaba más por qué jugaban que cuánto](https://pmc.ncbi.nlm.nih.gov/articles/PMC9326284).

## Regla de diseño para cada fenómeno

**[P]** Para que no se quede en decorado, todo fenómeno debe **dar una señal, tener un efecto y pedir una decisión**. En el ecosistema, una pieza solo entra si se ve en el mapa y se puede explicar en una frase.

| Fenómeno | Qué cambia | Qué decide el jugador | Estado |
|---|---|---|---|
| Estaciones, torrentes y crecidas | Ríos que se secan, vegas que se inundan | Suelo fértil que se inunda, o vivir más arriba | Simulado y visible; aún no afecta a ninguna partida |
| Mareas y arrecife | Descubren bajíos; el coral cierra el paso | Cuándo y por dónde desembarcar, pescar o zarpar | Simulado y visible; aún no afecta a ninguna partida |
| Tala | Laderas que se erosionan, laguna turbia | Madera hoy o pesca mañana | Idea |
| Años secos y ciclones | Cambia la lluvia | Cuánta reserva guardar | Idea |
| Volcán (ya da forma a la isla; erupciones, **[A]** como evento remoto) | Temblores, humo, lava que desvía ríos; años después, suelo muy fértil | Cuánto arriesgar viviendo cerca | Idea; la última, porque cambia el relieve y obliga a recalcular los ríos |

## Verticales

### 1. Juego

Reglas, tiempo, tribu, economía y final de partida.

- **La dinámica** (leer y apostar, con sus benchmarks): [spec](https://github.com/alvaromongon/Terrain/issues/59). Va primero.
- **La llegada** (canoa, niebla, exploración, campamento y tiempo continuo): [spec](https://github.com/alvaromongon/Terrain/issues/2). Espera a la dinámica.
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

- **[A]** Erupciones: en las islas con volcán activo hay una pequeña probabilidad de que entre en erupción y cubra parte de la isla. Los tipos de isla y el suelo volcánico ya están hechos; ver el [README](../README.md).
  - **[P]** Avisa antes, baja por los valles, arruina la cosecha cercana y años después mejora el suelo. Necesita cultivos.
- Erosión por tala, años secos, ciclones y volcán (tabla de arriba).
- Vida: marisco en bajamar, peces en la laguna **[P]**.

### 3. Vista

Lo que se ve y se toca (`src/scene`, interfaz): gráficos, cámara, movimiento, móvil, sonido.

- **[A]** Capas como Google Maps: de lejos, lo general; al acercarse, cada vez más detalle.
- **[OK]** Cada altura responde a una pregunta del jugador. Es una idea inicial: puede cambiar cuando se pruebe. Ya está lo que cambia con el zoom y, de los botones, la calidad del suelo; faltan biomas, lluvia y cuencas.

  | Altura | Pregunta | Qué se vería |
  |---|---|---|
  | Isla entera | ¿Qué lado me conviene? | Cuencas y qué hay en ellas, viento |
  | Una cuenca | ¿Dónde me instalo? | Agua que no se seca, zonas inundables, desembarcos |
  | Un valle | ¿Qué hay aquí? | El paisaje; más adelante, peces y tu gente |

  - **[OK]** Solo conceptos naturales: por ahora se simula el ecosistema de una isla. Nada de regiones, territorios ni otras divisiones políticas.
  - **Con el zoom**, solo rótulos y líneas finas: el terreno nunca se colorea solo.
  - **Con botones**, las capas que pintan el mapa: biomas, lluvia, cuencas y las que ya existen (calidad del suelo, desembarcos y zonas inundables).
  - Con la niebla de la partida, las capas solo muestran lo explorado.
- Animación de la canoa y las personas; sonido **[P]**.
- Avisos conocidos: los nombres de cumbres pueden pisar el título; los ríos terminan antes del mar en bajamar.

### 4. Plataforma

Lo que sostiene al resto: rendimiento, guardado de partidas, publicación, tests y cómo se trabaja en el repo.

- Rendimiento: medido en el ordenador y el móvil de Álvaro, con límites y conclusiones en [rendimiento](rendimiento/README.md). Falta probar un móvil más modesto.
- Probar los gestos táctiles y Safari en dispositivos reales: solo se han simulado.
- Guardar y compartir partidas **[P]**.

## Preguntas abiertas

1. ¿Hay más finales que salir en canoa?
2. ¿La siguiente isla continúa la partida (archipiélago) o es el final?
3. ¿Los edificios se mantienen o se adaptan a la Polinesia? El tipi no lo es.

## Dos líneas en paralelo

**[A]** El juego no sustituye al mapa: se avanza en los dos.

- **Mapa** (verticales Mundo, Vista y Plataforma): controles, gráficos, capas y rendimiento se siguen afinando por iteraciones cortas, probando y corrigiendo sobre la marcha. No necesita una spec por cada ajuste.
- **Juego**: por specs que se prueban jugando y se corrigen.

## Dos modos, una isla

**[A]** El **simulador** sirve para probar y entender la isla: velocidad libre, talar y quemar donde se quiera, deshacer, datos exactos y controles de prueba. El **juego** usará las mismas reglas, sin esos controles.

- **[OK]** El simulador es lo más real posible: manda el dato real, aunque el proceso sea lento.
- **[A]** La isla es de antes de llegar el hombre, en un mundo antiguo con mínima polución. Quedan fuera la industrialización y el efecto invernadero.
- **[OK]** El juego puede elegir qué pasa y cuándo, pero no por qué pasa ni qué consecuencias tiene. Para enganchar se ajustan el ritmo, el momento de los sucesos, los retos y la tribu.
- **[OK]** Si un proceso real aburre en partida, se puede hacer una excepción, escrita en su spec y con el motivo.

## Orden previsto del juego

**[OK]** La isla viva va antes que el juego. **[A]** En el juego, primero la dinámica; después, las acciones y los tiempos; los gráficos, al final.

1. Plantas, suelo y agua que evolucionan con los años y responden a una tala o un incendio.
2. Animales con un papel en el ecosistema **[A]**: hechas las aves que siembran el bosque y los peces que cuidan el coral. Quedan como propuesta **[P]** las aves marinas que abonan la laguna, y las ratas que llegan con el hombre y acaban con ellas.
3. La dinámica «leer y apostar», solo con reglas: gente, comida, material, refugio y canoa, probada con bots, agentes y personas.
4. Llegada en canoa, niebla y tiempo continuo, ya sobre la isla en pantalla.
5. Edificios y más acciones: solo lo que mejore algún benchmark.
6. Erupciones.
