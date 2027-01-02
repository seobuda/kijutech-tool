# Coletilla de los títulos: arreglar la plantilla y no página a página

**Estado:** decisión en auditoría (2 ene 2027). Sin construir.

## Qué pasa

En muynoni.com, 37 de 136 artículos tienen el título de más de 65 caracteres (medido desde fuera el 2 ene). En 35 la causa es la
misma: Yoast añade « - Revista de Belleza y Cuidado Personal | MuyNoni», 49 caracteres, porque el nombre de la web es ese.
Con « | MuyNoni» quedarían largos 7 de esos 35. Brain propone hoy «Reescribir el título de 39 páginas»: cada título nuevo
arregla el suyo, pero todo artículo futuro volverá a nacer largo.

## Tres puntos de vista

- **SEO:** se arregla la causa. El tema va delante y la marca corta detrás. No se cambia lo que la página dice, solo lo que sobra.
- **WordPress:** la plantilla vive en los ajustes del plugin de SEO. El nombre de la web no se toca: sale en la cabecera, los
  correos, `og:site_name` y los datos estructurados.
- **Quien aprueba (Jesús):** una tarea con un antes y un después, no 39 títulos que leer.

## Alternativas

| Opción | A favor | En contra |
|---|---|---|
| Nada: lo cambia una persona en Yoast | Sin código | Brain lo puede hacer; hoy ni siquiera dice la causa |
| Seguir página a página | Ya existe | Coste por página, 39 revisiones, y lo nuevo nace mal |
| Filtro propio del conector sobre el título | Vale para todos los plugins | Al quitar el conector, los títulos cambian solos; un segundo sitio que manda sobre el título |
| **Cambiar la plantilla en el plugin de SEO** | Arregla la causa; se ve y se edita donde siempre | Operación nueva en el conector (2.5.0); un formato por plugin |
| Cambiar el nombre de la web | Un solo campo | Toca cabecera, correos y marca: descartado |

## Hipótesis

Brain detecta la coletilla común con código, sin IA, y propone una sola tarea: «Acortar la coletilla de los títulos».

1. **Detectar** (auditoría): al menos 10 páginas con el mismo final tras un separador, ese final mide más de 20 caracteres y al menos
   5 títulos pasan de 65 por su culpa. Hallazgo `seo.title_suffix`, uno por web. Los títulos que se arreglan con ella dejan de
   salir en `seo.title_long`, para no pedir lo mismo dos veces.
2. **Proponer la marca corta**: el tramo del nombre de la web que coincide con el nombre del cliente. Si no coincide ninguno, no se
   inventa: queda para una persona.
3. **Operación nueva `seo.plantilla`** (conector 2.5.0): en la plantilla de un tipo de contenido cambia solo la variable del nombre de la
   web por un texto corto (hasta 30 caracteres, sin etiquetas ni variables). Lo demás de la plantilla queda igual. Empieza con Yoast y
   Rank Math; en el resto, a mano con los pasos. Mismo contrato que `css`, `migas` y `boton`: antes, después, estado y deshacer.
4. **Comprobar** desde fuera: los títulos de tres páginas acaban en la marca corta y ninguna ha perdido su título.
5. Las páginas con título propio no cambian.

## Riesgos que hay que mirar

- Títulos que se quedan repetidos al acortar. Se comprueba con los títulos del último rastreo antes de proponer.
- Plantillas ya personalizadas, sin la variable del nombre: no se tocan.
- Caché de página: la comprobación ya sabe esperar y vaciarla.
- Google puede reescribir los títulos de todas formas: se mide como un cambio de CTR a 28 días, sin prometer clics.

## Sin verificar

- Que Yoast recalcule el título al cambiar la plantilla sin reindexar sus datos.
- El nombre exacto de la variable en cada versión de Rank Math.
