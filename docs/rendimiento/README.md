# Rendimiento

Qué aguanta la isla, qué se ha probado y qué se decidió. Los datos en crudo están en [mediciones.md](mediciones.md).

## Estado

**Optimización parada desde el 2026-12-29, por decisión de Álvaro.** El Mac y el móvil medidos mantienen 60 FPS o más en todas las pruebas, también con 20.000 personas y 4.000 casas de mentira.

Se retoma si algo baja de 60 FPS o al probar un móvil más modesto.

## Límites para diseñar

| Qué | Límite | Por qué |
|---|---|---|
| Personas y casas | 5.000 y 1.000, provisional | Dibujar 20.000 y 4.000 ya se puede, pero falta el coste de lo que decida cada persona. En el móvil, solo moverlas cuesta 11 ms de los 16,7 |
| Detalle de cerca | 120.000 triángulos más: 100.000 en troncos y 20.000 en animales. Gastados, 77.000 y 12.000 | Ver [detalle-cercano.md](../detalle-cercano.md) |

Los dos equipos son de gama alta (M3 Pro y Adreno 740). Otros aguantarán menos.

## Qué se sabe

- **Los triángulos no son lo que más cuesta en el Mac.** La isla entera tiene menos que la selva de cerca y tarda más. Con las personas y casas de la prueba, 3 millones de triángulos cuestan alrededor de 1,5 ms en el Mac y 5,6 en el móvil.
- **En el Mac no hay una capa culpable.** En la isla entera, suelo, plantas y mar cuestan entre 1,2 y 1,4 ms cada uno, de 7,9. Casi la mitad no se va al apagar ninguna.
- **El detalle de cerca no se nota en el Mac**: entre 0,2 ms menos y 0,2 más que antes del PR 47, lo mismo que varía la medida. En el móvil la diferencia va en los dos sentidos y no se puede concluir nada, salvo que mantiene 60 FPS.
- **En el móvil lo más caro son las plantas**: entre 6,9 y 8,9 ms según la vista y la pasada. Si hay que ganar tiempo, se empieza por ahí.
- **Los milisegundos del móvil varían mucho**: la misma vista marcó 14,8 y 20,1 en una sola pasada. Ahí valen más los FPS.

## Qué se ha hecho

| Cambio | Efecto | PR |
|---|---|---|
| Bloques de plantas de 8 celdas en vez de 16, y margen justo de cerca (`src/scene/vegetation.ts`) | En las panorámicas bajas, de 956.000 a 706.000 triángulos de media; la peor, de 1.162.000 a 773.000. Al girar, elegir qué se pinta cuesta alrededor de un 50 % más de procesador, por debajo de 1 ms | [44](https://github.com/alvaromongon/Terrain/pull/44) |
| Pandano a media distancia, de 272 a unos 120 triángulos | Entre un 1 y un 3 % menos en costas con muchos pandanos | [45](https://github.com/alvaromongon/Terrain/pull/45) |

Entre los dos, en el Mac: poblado de 6,4 a 6,3 ms y selva de cerca de 6,1 a 5,8. En el móvil no se puede concluir nada.

## Qué se descartó

- **No pintar los árboles que tapa un monte.** Son la mitad de los triángulos de árboles que quedan en las panorámicas bajas, pero ahorraría como mucho unos 0,1 ms en el Mac y 0,3 en el móvil (estimado). Gasta procesador y pueden aparecer árboles de golpe.
- **Simplificar el suelo.** Sin tarjeta gráfica parecía la mitad del coste; en el Mac es menos de una quinta parte.

## Cómo medir

**En un equipo real, tiempo.** Abrir <https://alvaromongon.github.io/Terrain/?carga>, pulsar «Empezar» y copiar el resultado (`src/scene/loadTest.ts`). El Mac, enchufado; el móvil, sin ahorro de batería y con dos pasadas.

- «ms» es dibujar un fotograma y esperar a que la gráfica termine. Es prudente: puede marcar 30 ms y mantener 60 FPS.
- Los ahorros por capa no suman el total: al apagar una se ve lo que tapaba.

**En una sesión en la nube, triángulos.** No hay tarjeta gráfica: los tiempos, y también su reparto por capas, no se parecen a los de un equipo real. Lo que sí vale es contar triángulos:

```bash
npm run build
npx vite preview --port 5198 --strictPort
```

Y en otra terminal, una semilla cada vez:

```bash
node docs/rendimiento/panoramicas.cjs tres
```

```bash
node docs/rendimiento/panoramicas.cjs sevilla
```

Son seis vistas bajas, tres por semilla. Para comparar un cambio, se ejecuta antes y después. El total varía hasta un 8 % entre pasadas, según el terreno que haya llegado a cargar; las columnas de árboles y troncos apenas cambian. Necesita Playwright, que no es una dependencia del repo.

Al añadir una medida, los datos van a [mediciones.md](mediciones.md) con la fecha, el equipo y el commit; aquí, solo lo que cambie una conclusión.
