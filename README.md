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
| `npm test` | Tests |
| `npm run build` | Comprueba tipos y genera el sitio estático en `dist/` |

La **huella** es un resumen guardado en `tests/fingerprints/` de los valores exactos de tres islas y de su historia: `npm test` falla, diciendo qué semilla, momento y campo, si cambia cualquiera de ellos. Solo es legítimo actualizarla (`npm test -- -u`) cuando el cambio de la isla es intencionado, y diciéndolo en el PR.

**Controles:** arrastrar o WASD para moverse, rueda o pellizco para acercarse a lo que señala el cursor, botón derecho (o mayúsculas y arrastrar) para girar e inclinar alrededor de ese punto, doble clic para ir a un sitio, brújula para volver al norte y clic para consultar el terreno. Q/E también giran. Con los dedos: uno desplaza; dos acercan, giran o, deslizando ambos en vertical, inclinan la vista.

**Prueba de carga:** con `?carga` en la dirección se mide cuánto aguanta el equipo con hasta 20.000 personas y 4.000 casas de mentira, en un poblado, con la isla entera y en la selva de cerca, y lo que cuesta cada capa: suelo, plantas, mar, nubes y cielo (`src/scene/loadTest.ts`). No envía nada: el resultado se copia a mano.

**Jugar una partida:** con `?partida` en la dirección se juega una partida entera con textos y botones, sin vista 3D: [La dinámica](docs/dinamica.md#en-la-web).

## Cómo se genera una isla

1. **Forma y levantamiento** (`src/gen/island.ts`): ruido de gradiente deformado, a media resolución, más el escudo de los volcanes, si los hay (`src/gen/volcanoes.ts`). La semilla decide la clase de isla: 35 % con un volcán activo, que conserva el cono, el cráter y la lava; 40 % con calderas apagadas; 25 % sin volcán reconocible. Cuanto más vieja, más baja.
2. **Erosión fluvial** (`src/gen/hydrology.ts`): en cada paso se calcula el drenaje con *priority-flood* y el agua excava los valles (*stream power*). Garantiza que todo río baja hasta el mar.
3. **Relieve habitable**: las tierras bajas se aplanan y las pendientes quedan para lo alto, sin cambiar qué celda está por encima de cuál, así que los ríos siguen valiendo.
4. **Clima**: el viento húmedo entra por el oeste y descarga al subir las montañas. El este queda seco.
5. **Biomas, ríos, vegetación y color del suelo**, con sombras del relieve precalculadas.

La generación corre en un Web Worker (`src/worker.ts`) y no depende de Babylon.js, que solo se usa en `src/scene`. En `src/gen` no se usan `Math.sin`, `Math.pow` y similares: su resultado puede variar entre navegadores y romper la reproducibilidad.

## Niveles de zoom

La isla se divide en bloques de 32×32 celdas (`src/scene/chunks.ts`) y cada uno usa el nivel que toca según su distancia a la cámara:

| Distancia | Terreno | Vegetación | Mapa |
|---|---|---|---|
| Lejos | Media resolución | Árboles simplificados | Cumbres y ríos principales |
| Media | Malla base (80 m) | Árboles completos | Todos los nombres |
| Cerca | Hasta 20 m, con relieve fino | Hierba, arbustos y rocas; troncos con corteza, ramas y raíces | Sin nombres |

El detalle cercano se calcula al acercarse, en el worker y a partir de la semilla. Es **solo visual**: las reglas del juego usan siempre la malla base (`Island`).

Las olas avanzan hacia la orilla, mojan la arena y rompen en el borde del arrecife, así que los pasos se ven desde lejos (`src/scene/shore.ts`). Las nubes se forman donde más llueve, las cruza el alisio y se apartan al acercarse o al activar una capa (`src/scene/clouds.ts`). Las copas tienen hojas y se mecen con el viento (`src/scene/foliageMaterial.ts`), y el volcán activo echa humo (`src/scene/smoke.ts`). Solo se dibuja la vegetación que queda a la vista. Si el equipo baja de 40 FPS se reduce la resolución, y se recupera cuando va sobrado (`src/scene/quality.ts`).

Para medir el rendimiento, marca «Mostrar FPS» en «Pruebas», pulsa `F` sobre el mapa o añade `?fps` a la dirección, antes de `#`. Límites, resultados y decisiones: [docs/rendimiento](docs/rendimiento/README.md).

## Estaciones y crecidas

Se calculan al generar la isla (`src/gen/seasons.ts`), así que el juego puede usarlas, no solo pintarlas:

- **Desembocaduras** (`src/scene/groundMaterial.ts` y `src/scene/water.ts`): el río toma el color del mar al acercarse, sigue un poco bajo él y deshace las olas a su salida, para que no se vea dónde acaba uno y empieza el otro.
- **Árboles** (`src/gen/island.ts` y `src/scene/vegetation.ts`): diez especies según el sitio. Mangles con raíces en zancos en la orilla, pandanos y palmeras en la costa, higueras banianas y árboles emergentes en la selva, helechos arborescentes en el bosque nuboso y metrosideros de flor roja en la montaña, como en [los bosques de Tonga y Samoa](https://www.fao.org/4/AD672E/ad672e17.htm). No hay frutales cultivados: los trajo la gente.
- **Forma de los ríos** (`shapeRivers` en `src/gen/hydrology.ts`): meandros en el llano, anchos variables, nacimientos finos y afluentes que entran a favor de la corriente. El agua fluye río abajo, con el fondo visible en la orilla, piedras en los rápidos y espuma al pie de los saltos y en las confluencias. En las orillas mansas crecen taro y juncos, y los árboles se juntan junto a los cauces, también en los torrentes de la zona seca.
- **Régimen de los ríos**: cada tramo es permanente o torrente según el agua que su cuenca aporta sin lluvias. Un mismo río puede secarse al cruzar la zona árida.
- **Riesgo de inundación**: altura de cada celda sobre el cauce al que desagua, comparada con lo que sube ese río en una crecida. Distingue lo que se inunda cada año, lo que solo se inunda en crecidas excepcionales y lo que está a salvo.
- **Plantas de lejos** (`src/scene/vegetation.ts`): cada especie tiene varios modelos, más simples cuanto más lejos, y pasa de uno a otro sin saltos. En la peor panorámica baja medida se dibujan unos 900 mil triángulos.
- **Suelo** (`src/gen/soil.ts`): lo buena que es cada celda para cultivar. Cuentan la lluvia, la lava antigua, la ceniza que el alisio lleva hacia el este, el limo de las crecidas, la pendiente y el frío. La lava reciente es estéril. Se consulta con un clic en el terreno o con la capa «Calidad del suelo», que encoge los árboles para que se vea lo que hay debajo.
- **Cuencas** (`src/gen/basins.ts`): la isla se divide por sus divisorias de aguas. Cada cuenca se llama como su río principal y se describe por los biomas que más ocupan.
- **Rótulos por altura** (`src/scene/levels.ts`): de lejos, cuencas con lo que hay en ellas y viento; a media altura, ríos, cumbres, calas y el borde de lo que se inunda cada año; de cerca, solo el paisaje y los nombres próximos. Son rótulos y líneas: el terreno solo se colorea con los botones.

### Una isla viva

`src/gen/ecosystem.ts` hace pasar los años sobre la isla generada, con la mitad de detalle. Son pocas piezas que se influyen:

- La cubierta vegetal ayuda a que la lluvia cale; esa agua alimenta los arroyos en la seca.
- Donde el suelo queda desnudo, la lluvia lo arrastra, más cuanto más empinado, y baja por los ríos hasta el mar.
- El suelo guarda la humedad de la que viven las plantas. La roca da menos de dos décimas de milímetro al año: el suelo perdido no vuelve a escala humana.
- Encima está el mantillo, que las plantas reponen en unos 25 años. Abona y hace de esponja: tras una tala los ríos siguen bajando casi igual, pero con quemas repetidas se pierde y el caudal de la estación seca cae a la mitad.
- El barro se queda unos años en los cauces y en la laguna, enturbia el agua y ahoga el coral, que tarda una o dos décadas en volver.
- La lluvia decide qué crece: hierba por debajo de unos 800 mm al año, bosque seco hasta 2.000 y selva desde ahí, como en Hawái antes de la gente. Unas islas reciben más lluvia del mar y casi no tienen sabana; otras tienen una vertiente seca.
- El bosque avanza desde donde ya lo hay; el pasto ocupa enseguida lo libre.
- Las aves viven del bosque y llevan sus semillas hasta casi 1 km. Un claro pequeño se cierra en unas décadas; uno muy grande tarda más, porque a su centro solo llegan los murciélagos.
- Los murciélagos de la fruta vuelan varios kilómetros cada noche. Tienen pocas crías: tras un ciclón fuerte queda la mitad y tardan décadas en volver a ser muchos.
- Un claro lo ocupan primero árboles pioneros, de hoja más clara y madera blanda, que el viento tumba con facilidad. El bosque parece hecho en unas décadas, pero los árboles de la selva vieja tardan más de un siglo en volver, y mucho más si nadie trae sus semillas.
- El manglar crece en la orilla baja y en calma, en la laguna o en los estuarios. Sus raíces frenan parte del barro de los ríos y esconden a los peces jóvenes. Un ciclón lo castiga, pero sus semillas flotan y vuelve en una o dos décadas.
- Los cangrejos de tierra viven bajo los árboles, cerca del mar. De cerca se ven en la arena y entre las raíces del manglar, y hay palomas posadas en las copas y murciélagos colgados de higueras y árboles altos (`src/scene/critters.ts`); los alevines, en las desembocaduras (`src/scene/wildlife.ts`). Entierran la hojarasca y se comen los brotes: allí el bosque vuelve algo más despacio.
- Las aves marinas pescan mar adentro y anidan en las laderas de la costa. Su guano abona la tierra y la laguna: junto a una colonia hay más peces y el coral crece antes. Con El Niño más fuerte se marchan casi todas.
- Los peces viven del coral y del agua clara. El barro los echa antes de matar el coral; cuando vuelven, se comen las algas y ayudan al coral a recuperarse.
- Las algas tapan el coral muerto solo si faltan peces que se las coman, y frenan al coral nuevo. En Moorea, con peces, [se quedaron por debajo del 10 %](https://link.springer.com/doi/10.1007/s00338-016-1423-2).
- Arriba de la cadena están los tiburones y los meros, que viven de los peces, y las rapaces, que cazan aves y murciélagos ([en Fiyi, una pareja de halcones comía sobre todo murciélagos](https://www.birdsnz.org.nz/wp-content/uploads/2021/12/Notornis_23_1.pdf)). Son pocos: en un arrecife sin pesca hay [unos 20 tiburones grises por km²](https://link.springer.com/10.1038/srep43131), diez veces menos de lo que se creía. Si faltan presas caen más que ellas, un par de años después, y son los últimos en volver. Lo que tardan es una estimación: al protegerlos, en Ashmore se [multiplicaron por cuatro en ocho años](https://www.aims.gov.au/information-centre/news-and-stories/protected-marine-areas-allow-reef-shark-numbers-recover).
- Las hierbas y ramas secas se acumulan durante décadas; en un año muy seco, un rayo las prende. Lo quemado tarda décadas en poder arder otra vez.
- La crecida de cada año deja limo en las vegas. Una excepcional arranca hasta la mitad de los árboles de la orilla, duplica durante un año el barro de la laguna y deja un limo que abona la tierra unos diez años. El bosque tarda unos treinta en volver.
- El Niño llega cada 5 años de media, unos flojos y otros fuertes. El fuerte quita entre un cuarto y un tercio de la lluvia y es la causa de los años muy secos y de casi todos los incendios. El más fuerte, una vez por siglo, calienta tanto el agua que blanquea parte del coral. Después suele venir La Niña, más lluviosa.
- El año seco avisa en la seca anterior: los alisios aflojan, y la línea de la fecha dice si vienen flojos o muy flojos. Tras «muy flojos», el año sale seco unas 7 de cada 10 veces; tras «flojos», unas 2 de cada 10, y sin aviso casi nunca (medido en 2.000 partidas de 20 años). El ciclón y la crecida excepcional llegan sin avisar, y un El Niño pedido a mano tampoco se anuncia. Que los alisios aflojen ya en la seca anterior es una suposición: no se ha encontrado con cuánta antelación se nota.
- Un ciclón de los que dañan el bosque llega cada 25 años de media. Mata menos de uno de cada diez árboles y parte alrededor de un tercio, sobre todo en las laderas que miran al viento; los partidos rebrotan. Su oleaje rompe el coral de los arrecifes abiertos.
- Los grandes temporales sueltan laderas empinadas: pocas con bosque, varias veces más si hace años que faltan las raíces. La hierba cubre la cicatriz en un par de años; el suelo no vuelve.
- Un fuego deja ceniza que abona la tierra unos años, y se lleva mantillo. De tarde en tarde y en llano casi sale gratis; cada pocos años, lo agota.
- La sabana aguanta el fuego mejor que el bosque cerrado, de corteza fina.

Sin tocarla, la isla se mantiene estable durante siglos, con años secos y algún incendio, cada 40 a 80 años en la mayoría de las islas: sin gente, solo los enciende el rayo. Al talar o quemar, una ladera suave se recupera en menos de un siglo y una empinada queda marcada. Mientras se elige dónde, el tiempo se para y un círculo enseña lo que se va a tocar; se puede deshacer hasta que pase el año siguiente. Aguas abajo, el río baja turbio unos años; si la tierra se quema una y otra vez, baja con menos agua en la seca y, si pierde más de un 40 %, se corta.

La isla es de antes de llegar el hombre: sin industria ni calentamiento del mar. Manda el dato real, aunque el proceso sea lento. El suelo, el agua y el coral se contrastaron con estudios sobre [erosión bajo bosque y en tierra desnuda](https://www.fao.org/4/T1765E/t1765e09.htm), [lo que tarda la roca en dar suelo](https://pmc.ncbi.nlm.nih.gov/articles/PMC1948917), [bosques que vuelven tras una tala](https://edepot.wur.nl/561095), [el caudal al perder el bosque](https://research.wur.nl/en/publications/forests-as-sponges-and-pumps-assessing-the-impact-of-deforestatio) y [el coral de Moorea](https://pmc.ncbi.nlm.nih.gov/articles/PMC6018695). Los ciclones y deslizamientos, con [un ciclón en Tonga](https://asu.elsevierpure.com/en/publications/the-effects-of-cyclone-waka-on-the-structure-of-lowland-tropical-), [el arrecife de Fiyi tras el Winston](https://programs.wcs.org/newsroom/News-Releases/articleType/ArticleView/articleId/25386/categoryId/125/Fijis-Coral-Reefs-Show-Remarkable-Recovery-After-Category-5-Cyclone.aspx) y [los deslizamientos del huracán María](https://pubs.usgs.gov/publication/70207195). Las aves marinas, con [islas con y sin ratas en Chagos](https://www.nature.com/articles/s41586-018-0202-3) y [las que abandonaron la isla de Christmas en 1983](https://pubs.usgs.gov/publication/70189788); el manglar, con [el barro que frena en Palaos](https://agris.fao.org/search/en/providers/122535/records/65de490363b8185d9ca7f900) y [los peces que cría en el Caribe](https://pubmed.ncbi.nlm.nih.gov/14765193/); los cangrejos, con [un experimento sin ellos en Costa Rica](https://link.springer.com/doi/10.1007/s00442-004-1673-5); la sucesión, con [los bosques que vuelven en Tonga](https://agris.fao.org/search/en/records/65dfea4fb766d82b180378ba); los murciélagos, con [los de Tonga](https://pmc.ncbi.nlm.nih.gov/articles/PMC4583771). El Niño, con [la sequía de Fiyi](https://www.worldweatherattribution.org/el-nino-not-climate-change-driving-melanesia-drought/) y [las marcas de blanqueo en corales antiguos](https://www.nature.com/articles/s42003-018-0183-7). Cada cuánto golpea un ciclón fuerte es una estimación. Las de los animales se contrastaron con estudios sobre [la pérdida de aves en Guam](https://www.nature.com/articles/ncomms14557), [los peces que quedan sin coral](https://pmc.ncbi.nlm.nih.gov/articles/PMC419589) y [los que comen algas en Moorea](https://pmc.ncbi.nlm.nih.gov/articles/PMC3162008). Las del fuego, con estudios sobre [la ceniza y el barbecho](https://ri.conicet.gov.ar/bitstream/11336/15296/1/CONICET_Digital_Nro.18693.pdf), [los incendios en islas del Pacífico](https://people.smu.edu/croos/?p=411) y [la corteza de los árboles](https://scholars.uky.edu/en/publications/tree-topkill-not-mortality-governs-the-dynamics-of-savanna-forest/). Se calcula en el worker, después de enseñar la isla. El ecosistema calcula cuánto bosque queda en cada zona, no árboles sueltos: `src/scene/stands.ts` decide cuáles faltan, y cada uno crece, se mantiene o muere, sin encoger nunca. `src/scene/wildlife.ts` dibuja bandadas y bancos de peces donde el ecosistema dice que los hay: cambia cuántos animales se ven, no su tamaño. `src/gen/explain.ts` cuenta con palabras qué ha cambiado en cada sitio y por qué, y `src/cards.ts` monta la ficha que sale al consultar un punto de tierra o de mar (`src/mapClicks.ts` recoge el clic).

### El paso del tiempo

`src/clock.ts` lleva el calendario y `src/game.ts` la partida: el paso de los años, lo que pasa en cada uno y las herramientas, sin tocar la pantalla; `src/main.ts` solo lo conecta todo. La velocidad se elige con un deslizador, de «1 s = 1 hora» a «1 s = 2,5 años», y solo se pinta lo que dura al menos 2 segundos en pantalla; lo demás sería un parpadeo:

- La marea se ve a 1 hora por segundo; más deprisa, el mar se queda en pleamar.
- La crecida anual, de mes y medio, hasta 1 semana por segundo. Un año muy seco no la trae.
- La crecida excepcional, una cada 50 años de media, dura lo mismo pero sube más. Más deprisa no se pinta: sale un aviso y queda el limo. En «Pruebas» se puede pedir una para el año siguiente.
- Lluvias y seca, hasta 1 mes por segundo. Más deprisa, la isla amarillea solo en los años muy secos.

El ecosistema se calcula de año en año, al empezar cada uno; a cámara lenta, sus cambios se enseñan en plena seca, que es cuando hay fuegos. En «Pruebas» se puede forzar una estación o una marea.

**Frenar al acercarse**, también en «Pruebas», baja la velocidad según el zoom: con la isla entera, la elegida; después, como mucho 1 mes, 1 semana, 1 día y 1 hora por segundo. Mientras frena, el mando enseña la velocidad real y no se puede mover. Al alejarse vuelve a la elegida y nunca la pasa.

Cambiar de estación no regenera nada: el material del suelo interpola entre estados.

## Mareas, arrecife y desembarcos

`src/gen/sea.ts` modela el fondo marino sin tocar la tierra:

- **Arrecife**: una barrera de coral separa la laguna del mar abierto. Frente a los ríos grandes, el agua dulce deja un paso.
- **Mareas**: la altura 0 de la malla es la pleamar. En bajamar el mar desciende y descubre playas, bajíos y la cresta del coral.
- **Desembarcos**: se busca ruta para una canoa, con su calado, desde mar abierto y en ambas mareas. Cada tramo de costa queda como accesible siempre, solo en pleamar, peligroso por el oleaje o inaccesible.

## Hacia dónde va

La visión del juego, las ideas pendientes por vertical y las preguntas abiertas están en [docs/vision.md](docs/vision.md).

## `legacy/`

La versión original (2014-2017): generador en C++ con libnoise, servicios y WebApi en .NET 4.5 y cliente en TypeScript 1.6 con Babylon 2. Se conserva como referencia; el código nuevo no la usa. De ahí vendrán las reglas de acciones y edificios (`legacy/TerrainGenerator.Services`).
