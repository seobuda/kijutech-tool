# Plan · rendimiento de la web, más allá de aligerar fotos

2 ene 2027. Encargo BRAIN-MARCA. Prioridad de Enric del mismo día: que Brain y Jesús lleven un proyecto web entero. **Sin construir: falta la auditoría independiente (Fable).**

## Lo que se ha medido
| Portada | Código (JS) | Estilos | Fotos | Primera respuesta |
|---|---|---|---|---|
| decoranwo.com (Elementor) | 945 KB en 35 archivos, 539 de Google Tag Manager | 46 KB | 793 KB | 0,76 s, sin caché en esa visita |
| muynoni.com (Divi) | 223 KB en 16 archivos | 59 KB | sin medir | 0,31 s, con caché |

Es una sola visita a cada una, desde fuera. No es una nota de velocidad.

- «Aligerar las imágenes» deja un PNG de foto casi igual: 7.044 a 6.318 KB, sumando sus copias.
- El mismo PNG con 256 colores: de 2.990 a 812 KB. Otro con transparencia: de 942 a 263 KB. Misma dirección y mismo formato. Mirados a simple vista se parecen mucho; en zonas lisas hay un ligero escalón.
- En la portada de decoranwo.com se carga React por un plugin de Instagram.

## Tres puntos de vista
- **Rendimiento:** el código de los plugins pesa más que las fotos. Ordenar por lo que de verdad retrasa la página exige PageSpeed.
- **Mantenimiento:** apagar código a ciegas rompe formularios, menús y carritos, y a menudo nadie lo nota hasta días después.
- **Quien visita:** nota que la foto principal tarda y que la página salta. No nota 30 KB menos.

## Alternativas
| Opción | A favor | En contra |
|---|---|---|
| A. Nada | Coste cero | El área sigue en dos habilidades |
| B. Convertir todo a WebP | El mayor ahorro por foto | Cambia direcciones, o exige reglas en el servidor. Deshacer es más delicado |
| **C. PNG con paleta, en la misma operación** | Mismo archivo, misma dirección, misma vuelta atrás | Solo con Imagick. Puede marcar escalones |
| **D. Plugins que cargan código donde no se usan: avisar con nombre y peso** | Ataca lo que más pesa | Decide una persona |
| E. Tocar la caché y juntar archivos | Nota mejor en las pruebas | Es la causa clásica de webs rotas. Fuera, como ya decía el plan |

**Decisión propuesta: C y D.** B, más adelante y solo si C se queda corta.

## Cómo sería
1. **C, plugin 2.7.0:** dentro de `imagen.optimizar`, cada PNG se prueba también con 256 colores. Solo se usa si ahorra un 30 % más que la vía normal y el parecido (PSNR) es de 40 o más; entre 36 y 40, se enseña antes. Por debajo, no. La transparencia tiene que quedar igual. El límite está sin ajustar: hay que mirarlo con más fotos.
2. **D, sin plugin nuevo:** el rastreo ya guarda qué archivos carga cada página. Se agrupan por plugin y se suma lo que pesan. Aviso único: «Este plugin carga N KB en todas las páginas». Dónde se usa de verdad solo se afirma si se puede demostrar.
3. Velocidad medida antes y después de cada trabajo de rendimiento, cuando haya clave de PageSpeed.

Va también en el plugin 2.7.0, aunque no es rendimiento: al cambiar si una página sale en Google, vaciar el mapa guardado de Rank Math (`RankMath\Sitemap\Cache::invalidate_storage()`). Probado a mano: sin eso, la página sigue en el mapa.

## La decisión, puesta a prueba
- **¿Sirve al objetivo final?** C sí. D deja un paso a la persona, con el motivo y el dato delante.
- **¿Qué coste oculto tiene?** Tiempo de servidor: 2,3 s por foto grande y hasta diez copias. Hay que respetar el límite de tiempo del plugin.
- **¿Hay algo que ya tenemos?** La operación, su copia y su vuelta atrás. Y los archivos por página.

## Cuándo se da por bueno
- Las siete fotos de la portada de decoranwo.com bajan a la mitad o menos y, en captura, se ven igual.
- Deshacer deja cada archivo idéntico.
- Sin Imagick, hace lo de ahora.

## Sin verificar
- **Riesgo visto en local:** con la reducción normal de Imagick, un PNG semitransparente perdió la transparencia (PSNR 16). Uno opaco con degradados se quedó en 32,6, por debajo del límite. Comparar también el canal de transparencia, no solo el color, y descartar si cambia.
- Si los hostings de los clientes tienen Imagick.
- Si hay clave de PageSpeed puesta en producción.
