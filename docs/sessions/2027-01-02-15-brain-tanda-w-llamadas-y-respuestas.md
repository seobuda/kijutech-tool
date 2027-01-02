# Llamadas a mitad de artículo y respuestas que sirven
**Fecha:** 2027-01-02  
**Rama:** feature/marca-w-siguiente  
**Commit:** 40d1ba92

Encargo BRAIN-MARCA. Sale de la tanda V (`7ef94c82`) mientras esta espera la revisión de diseño. Base de publicación: la que esté en producción.

## Qué se construyó
- `lib/web/diagnostico/reglas.ts` y `motor.ts`: aviso `web.articulo_sin_llamada`. Artículos de 500 palabras o más, con 10 clics o más en tres meses, donde la primera forma de contactar llega tarde o no está. Cuatro artículos nuevos por semana. No sale en webs hechas de artículos.
- `lib/web/habilidades/conversion/llamada/`: con `medio`, la pone a mitad del texto y antes de un apartado, y comprueba que ha quedado ahí. Si no hay hueco, a mano.
- `elige` en página nueva, sección, respuesta, llamada y descripción: cuando Brain no da con un texto, la persona escribe qué quiere y lo repite. Descripción y llamada rechazaban esa respuesta como dato inventado.
- `lib/web/runs/rules.ts` (`arranqueVisto`) y `motor.ts` (`hermanas`): una descripción que empieza por «Descubre…» o como otra del mismo trabajo se reintenta una vez.
- `lib/seo/contenido/article-rules.ts`: la misma indicación para la descripción de los artículos.
- `lib/seo/inventario/rules.ts` (`esFicha`): una ficha de producto ya no impide proponer un artículo de ese tema.
- Redirecciones: el título cuenta redirecciones y el resultado dice «15 páginas, 22 enlaces».
- `lib/seo/tareas/guia-fichas.ts`: cinco pasos como máximo en todas las guías (40 tenían más).
- `lib/web/habilidades/comun.ts`: motivos sin códigos internos.
- `docs/web/habilidades/PLAN-FOTOS-SIN-DESCRIBIR.md`: plan con medidas, sin construir.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **No avisar en páginas de servicio de que el contacto queda lejos.** En las medidas salía entre 0 y 181 palabras: sería ruido. En artículos de CentrosDym, entre 660 y 1.615.
- **Medir antes de construir** el caso de las imágenes de plantilla: faltar el atributo casi no ocurre; lo que ocurre es que está vacío. Toca el núcleo, así que queda en plan hasta pasar la auditoría del protocolo.
- **Revisión de código (Sonnet 5.6) sobre 389a36e9: no aprobar.** Dos altos y tres medios, corregidos: la llamada se pone antes de las 400 palabras, para que el aviso se cierre y no se ponga otra; si una web es una revista se decide con las páginas de siempre, no con las añadidas por visitas; los artículos visitados rotan cada semana; y solo vale como dato lo que la persona contesta cuando Brain se lo pide (`contesta`), que se conserva al elegir otra opción.
- **Una descripción repetida no se queda a mano:** si el segundo intento empieza igual, vale.

## Pruebas
- Examen con IA real (Opus 5.6): 11 de 11 en descripciones y llamadas, 0,27 $. Caso nuevo: llamada a mitad de un artículo.
- Relacionadas sobre el conjunto: 1.094 bien, 81 omitidas, tipos sin errores.
- Construyó Opus 5.6, con dos subagentes. Revisión de código y de diseño: pendientes; se anotan en el registro de Brain.

## Qué verificar manualmente
- En una web de prueba: artículo con visitas → la llamada sale antes de un apartado y el botón funciona.
- Un «no ha dado con…» → «Responder» → el segundo intento usa lo escrito.
- Tarea de redirecciones: título y resultado cuentan lo mismo.

## Pendientes detectados
- Sin ver en navegador. El aviso nuevo necesita Search Console: solo MuyNoni, y es una revista, así que allí no saldrá.
- El botón «Que lo haga Brain · N páginas» cuenta la plantilla como una página.
