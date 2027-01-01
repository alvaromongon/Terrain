# Las relaciones del juego

<!-- Generado desde src/tribe/relations.ts. No lo edites a mano. -->

Qué se crea, se usa, se gasta, se arregla y se aprovecha en la próxima versión de la [dinámica](dinamica.md). **Se genera desde `src/tribe/relations.ts`**: cambia los datos y ejecuta `npx vitest run tests/relations.test.ts -u`. Si no coinciden, los tests fallan.

Los números son estimaciones sin probar, y las reglas versión 1, las que se juegan hoy, todavía no los leen.

## El diagrama

Las flechas de puntos son lo que se gasta y lo que se aprovecha al desmontar.

```mermaid
flowchart LR
  island["Isla<br/>bosque, suelo y laguna"]
  weather["Tiempo<br/>estaciones y temporales"]
  material["Material<br/>madera, fibra y cuerda"]
  canoe["Canoa<br/>se gasta al usarla"]
  shelter["Refugio<br/>se gasta con el tiempo"]
  food["Comida<br/>se come y se estropea"]
  people["Gente<br/>manos, bocas y salud"]
  leave["Salir de la isla"]
  island -->|"recolectar y pescar en la orilla<br/>cultivar; un año seco lo pierde"| food
  island -->|"talar y trenzar fibra"| material
  canoe -->|"pescar lejos; se gasta menos con el mar en calma"| food
  material -->|"hacer otra<br/>arreglar"| canoe
  canoe -.->|"desmontar"| material
  material -->|"construir<br/>arreglar"| shelter
  shelter -.->|"desmontar"| material
  food -->|"alimenta; sin ella, más enfermos"| people
  shelter -->|"cobija; si falta sitio, más enfermos"| people
  weather -.->|"gasta y rompe"| canoe
  weather -.->|"gasta y rompe"| shelter
  weather -.->|"estropea"| food
  canoe -->|"en buen estado"| leave
  food -->|"víveres"| leave
  people -->|"tripulación; el resto puede quedarse"| leave
```

## Las cosas

Usar algo lo gasta. Si no se arregla, se rompe. Lo construido se puede desmontar: da material para otra cosa, y se pierde.

| Cosa | Al llegar | Se gasta |
| --- | --- | --- |
| **Material** | 0 | — |
| **Canoa** | estado 40 % | 4 % por salida; 2 % por estación; 30 % con un ciclón fuerte; 20 % con una crecida excepcional |
| **Refugio** | estado 0 % | 5 % por estación; 40 % con un ciclón fuerte; 30 % con una crecida excepcional |
| **Comida** | 4 | 25 % por estación; 40 % con un ciclón fuerte; 60 % con una crecida excepcional |
| **Gente** | 8 | — |

Con los alisios flojos, que avisan de un año seco, cada salida gasta la canoa al 50 % de lo normal. Que el mar esté entonces más en calma es una suposición sin comprobar.

## La gente

- **Siempre hay quien enferma**: el 5 % en cada estación. Con hambre se suma un 25 %, y sin sitio en el refugio, un 15 %.
- De los enfermos muere el 10 %. Cada uno guarda su causa: mala suerte, hambre o hacinamiento.
- Si hay comida y sitio, nace un 6 % al año.

## Las relaciones

Una persona-estación es el trabajo de una persona durante una estación. La canoa llega a medias y hace falta casi nueva para salir: esa diferencia es lo primero que hay que trabajar.

| De | A | Qué | Cuánto | Sostiene |
| --- | --- | --- | --- | --- |
| Isla | Comida | recolectar y pescar en la orilla | siempre para 3 personas | B4 |
| Isla | Comida | cultivar; un año seco lo pierde | lo que dé la isla | B1 |
| Isla | Material | talar y trenzar fibra | 1 por persona y estación | B3 |
| Canoa | Comida | pescar lejos; se gasta menos con el mar en calma | lo que dé la isla | B1, B3 |
| Material | Canoa | hacer otra | 100 de material; 30 personas-estación de trabajo | B2 |
| Material | Canoa | arreglar | 40 de material, de rota a nueva; 10 personas-estación de trabajo | B2, B3 |
| Canoa | Material | desmontar | 30 de material si está nueva, y menos cuanto más gastada | B2, B3 |
| Material | Refugio | construir | 24 de material; 8 personas-estación de trabajo | B2, B3 |
| Material | Refugio | arreglar | 12 de material, de roto a nuevo; 4 personas-estación de trabajo | B3 |
| Refugio | Material | desmontar | 8 de material si está nuevo, y menos cuanto más gastado | B4 |
| Comida | Gente | alimenta; sin ella, más enfermos | 1 ración por persona y estación | B5 |
| Refugio | Gente | cobija; si falta sitio, más enfermos | 12 personas si está nuevo, y menos cuanto más gastado | B5 |
| Tiempo | Canoa | gasta y rompe | ver «Las cosas» | B4 |
| Tiempo | Refugio | gasta y rompe | ver «Las cosas» | B4 |
| Tiempo | Comida | estropea | ver «Las cosas» | B1 |
| Canoa | Salir de la isla | en buen estado | 0,8 o más, de 0 a 1 | B4 |
| Comida | Salir de la isla | víveres | 2 raciones por tripulante | B3 |
| Gente | Salir de la isla | tripulación; el resto puede quedarse | 4 personas | B2 |

## Qué sostiene cada medida

Las medidas son las de la [spec](https://github.com/alvaromongon/Terrain/issues/59). Que una relación la sostenga es lo que se espera; lo que sale de verdad lo dirá [el marcador](marcador.md).

| Medida | Relaciones |
| --- | --- |
| B1, aprender sirve | Isla → Comida: cultivar; un año seco lo pierde<br>Canoa → Comida: pescar lejos; se gasta menos con el mar en calma<br>Tiempo → Comida: estropea |
| B2, ningún plan manda | Material → Canoa: hacer otra<br>Material → Canoa: arreglar<br>Canoa → Material: desmontar<br>Material → Refugio: construir<br>Gente → Salir de la isla: tripulación; el resto puede quedarse |
| B3, decisiones difíciles | Isla → Material: talar y trenzar fibra<br>Canoa → Comida: pescar lejos; se gasta menos con el mar en calma<br>Material → Canoa: arreglar<br>Canoa → Material: desmontar<br>Material → Refugio: construir<br>Material → Refugio: arreglar<br>Comida → Salir de la isla: víveres |
| B4, tensión | Isla → Comida: recolectar y pescar en la orilla<br>Refugio → Material: desmontar<br>Tiempo → Canoa: gasta y rompe<br>Tiempo → Refugio: gasta y rompe<br>Canoa → Salir de la isla: en buen estado |
| B5, se entiende | Comida → Gente: alimenta; sin ella, más enfermos<br>Refugio → Gente: cobija; si falta sitio, más enfermos |
