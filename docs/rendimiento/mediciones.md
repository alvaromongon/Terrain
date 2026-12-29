# Mediciones

Datos en crudo, de la más reciente a la más antigua. Qué significan: [README.md](README.md).

Cada celda es **ms por fotograma (de ellos, los de mover a la gente)**. Casas: una por cada cinco personas.

## 2026-12-29 · Con el detalle de cerca en todas las especies (PR 47), en equipos reales

Commit `dcb9b00`. Una pasada por equipo. Se compara con «Con los PR 44 y 45».

### Mac: M3 Pro, 3024×1724 px, ANGLE Metal

120 FPS en todo; el peor 5 %, entre 110 y 118.

| Personas | Poblado | Isla entera | Selva de cerca |
|---|---|---|---|
| 0 | 6,4 (0) | 7,5 (0) | 5,7 (0) |
| 1.000 | 6,5 (0,1) | 7,7 (0,1) | 5,8 (0,1) |
| 5.000 | 7,1 (0,4) | 8,4 (0,4) | 6,4 (0,4) |
| 20.000 | 9,5 (1,6) | 10,9 (1,6) | 8,8 (1,6) |
| Triángulos sin gente | 481.000 | 405.000 | 655.000 |

### Móvil: Adreno 740, 720×1178 px

60 FPS en todo; el peor 5 %, entre 56 y 60.

| Personas | Poblado | Isla entera | Selva de cerca |
|---|---|---|---|
| 0 | 20,5 (0) | 23,8 (0) | 17,1 (0) |
| 1.000 | 21,8 (0,7) | 23,7 (0,7) | 17,3 (0,6) |
| 5.000 | 25,1 (3,2) | 22,9 (2,6) | 21,8 (3,1) |
| 20.000 | 28,5 (11,2) | 30,5 (11,1) | 28,9 (11,3) |
| Triángulos sin gente | 308.000 | 348.000 | 450.000 |

### Lo que se ahorra al apagar cada capa, en ms

| Capa | Mac, isla entera | Mac, selva | Móvil, isla entera | Móvil, selva |
|---|---|---|---|---|
| Total | 8 | 6 | 28,6 | 18,4 |
| Suelo | 1,4 | −0,1 | 5,7 | 1 |
| Plantas | 1,3 | 1,3 | 8,9 | 6,9 |
| Mar | 1,3 | 0 | 1,7 | 0 |
| Nubes | 0,1 | 0 | −0,4 | −0,5 |
| Cielo | 0,2 | 0,1 | −2,6 | 0,2 |
| Lo demás | 0,1 | 0,1 | 0,2 | 0,7 |

## 2026-12-29 · Detalle de cerca en todas las especies, sin tarjeta gráfica

Triángulos en las seis panorámicas bajas (`tres` y `sevilla`), una pasada. «Antes» es el commit `124a2d1`.

| | Antes | Con palmera, helecho y pandano | Con todos los árboles | Con los animales |
|---|---|---|---|---|
| Total, media | 712.000 | 714.000 | 750.000 | 757.000 |
| Total, peor vista | 778.000 | 783.000 | 868.000 | 907.000 |
| Extra de los troncos, media | 22.000 | 30.000 | 51.000 | 51.000 |
| Extra de los troncos, peor vista | 41.000 | 50.000 | 77.000 | 77.000 |

Entre las dos últimas columnas los árboles no cambian: la diferencia en la peor vista mezcla los animales con lo que varía el terreno de una pasada a otra.

Animales, con todos los grupos y los cupos llenos; sale igual en las dos semillas:

| | Antes | Ahora |
|---|---|---|
| Palomas, aves marinas, murciélagos, rapaces y tiburones | 2.069 | 9.086 |
| Palomas posadas y murciélagos colgados | 1.074 | 4.988 |
| Cangrejos, peces y alevines, sin cambios | 11.872 | 11.872 |
| Total | 15.015 | 25.946 |

## 2026-12-29 · Con los PR 44 y 45

Commit `7260c18`. Una pasada por equipo.

### Mac: M3 Pro, 3024×1724 px, ANGLE Metal

120 FPS en todo; el peor 5 %, entre 107 y 118.

| Personas | Poblado | Isla entera | Selva de cerca |
|---|---|---|---|
| 0 | 6,3 (0) | 7,7 (0) | 5,8 (0) |
| 1.000 | 6,3 (0,1) | 7,6 (0,1) | 5,9 (0,1) |
| 5.000 | 6,9 (0,4) | 8,3 (0,4) | 6,5 (0,4) |
| 20.000 | 9,4 (1,5) | 10,7 (1,5) | 8,7 (1,5) |
| Triángulos sin gente | 451.000 | 405.000 | 595.000 |

### Móvil: Adreno 740, 720×1178 px

60 FPS en todo; el peor 5 %, entre 56 y 60.

| Personas | Poblado | Isla entera | Selva de cerca |
|---|---|---|---|
| 0 | 12,7 (0) | 29 (0) | 14,8 (0) |
| 1.000 | 22,9 (0,9) | 26,2 (0,9) | 18,8 (0,8) |
| 5.000 | 28,1 (3,7) | 24,9 (3,5) | 21,9 (2,9) |
| 20.000 | 29,5 (10,4) | 32 (11) | 29,5 (11,1) |
| Triángulos sin gente | 279.000 | 341.000 | 405.000 |

### Lo que se ahorra al apagar cada capa, en ms

| Capa | Mac, isla entera | Mac, selva | Móvil, isla entera | Móvil, selva |
|---|---|---|---|---|
| Total | 7,9 | 6,1 | 24,1 | 20,1 |
| Suelo | 1,4 | 0 | 5,6 | 2,8 |
| Plantas | 1,2 | 1,4 | 7,7 | 7,7 |
| Mar | 1,2 | 0 | 1,3 | 0,4 |
| Nubes | 0,1 | 0 | 0 | 0,6 |
| Cielo | 0,2 | 0,1 | −0,8 | 0,4 |
| Lo demás | 0,1 | 0 | 0,9 | 0,9 |

## 2026-12-28 · Con los troncos nuevos, antes de los PR 44 y 45

Commit `07b8d9d`. Una pasada por equipo.

### Mac: M3 Pro, 3024×1724 px, ANGLE Metal

120 FPS en todo; el peor 5 %, entre 108 y 119.

| Personas | Poblado | Isla entera | Selva de cerca |
|---|---|---|---|
| 0 | 6,4 (0) | 7,4 (0) | 6,1 (0) |
| 1.000 | 6,6 (0,1) | 7,6 (0,1) | 6,3 (0,1) |
| 5.000 | 7,2 (0,4) | 8,3 (0,4) | 6,9 (0,4) |
| 20.000 | 9,4 (1,5) | 10,7 (1,6) | 9,1 (1,5) |
| Triángulos sin gente | 651.000 | 405.000 | 916.000 |

### Móvil: Adreno 740, 720×1294 px

60 FPS en todo; el peor 5 %, entre 59 y 60.

| Personas | Poblado | Isla entera | Selva de cerca |
|---|---|---|---|
| 0 | 12 (0) | 13,2 (0) | 19,2 (0) |
| 1.000 | 12,3 (0,2) | 26,1 (0,8) | 17,6 (0,8) |
| 5.000 | 16,1 (1) | 24,5 (3,1) | 23,9 (3,2) |
| 20.000 | 21,9 (4,3) | 30,7 (11,2) | 30 (11,8) |
| Triángulos sin gente | 498.000 | 348.000 | 780.000 |

## 2026-12-28 · Panorámicas bajas, sin tarjeta gráfica

Triángulos, media de seis vistas (`tres` y `sevilla`), antes y después del PR 44.

| | Antes | Después |
|---|---|---|
| Total | 956.000 | 706.000 |
| Peor vista | 1.162.000 | 773.000 |
| Árboles | 571.000 | 383.000 |
| Árboles fuera de la pantalla | 266.000 | 90.000 |
| Árboles tapados por el relieve | 194.000 | 189.000 |
| Extra de los troncos detallados, peor vista | 107.000 | 41.000 |

## 2026-12-28 · Primera pasada, antes de los troncos nuevos

Commit `4648504`. MacBook con M3 Pro (gráfica de 14 núcleos, 18 GB), enchufado. Una pasada por navegador.

| Personas | Poblado, Chrome | Poblado, Safari | Isla entera, Chrome | Isla entera, Safari |
|---|---|---|---|---|
| 0 | 6,4 (0) | 5,5 (0) | 8,2 (0) | 6,8 (0) |
| 1.000 | 6,9 (0,1) | 5,5 (0,1) | 8,6 (0,1) | 7,0 (0,1) |
| 5.000 | 7,6 (0,4) | 6,3 (0,5) | 9,4 (0,5) | 7,5 (0,5) |
| 20.000 | 10,0 (1,7) | 9,0 (2,1) | 12,2 (2,2) | 10,3 (1,9) |

Chrome, a 3024×1724 px: 120 FPS; el peor 5 %, entre 108 y 117. Safari, a unos 3024×1794 px (deducido del código): 60 FPS; el peor 5 %, entre 55 y 57.
