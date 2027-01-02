# El H1 «N comentarios» se quita de una vez
**Fecha:** 2027-01-02  
**Rama:** feature/marca-p-comentarios  
**Commit:** 4934f86e  

Encargo BRAIN-MARCA. Base: 83a1fa1c. Construye Opus 5.6. Sale de pedir a Brain «Ordenar el H1 de 6 páginas» en muynoni.com: no pudo con ninguna.

## Qué se construyó
- `kijutech-connector/includes/class-v26-comentarios.php` y `plantilla-comentarios.php` (plugin 2.6.0): operación `comentarios.titulo`. El rótulo de los comentarios sale como H2 sin tocar el tema. Solo cambia lo que va antes de la lista de comentarios.
- `lib/web/habilidades/contenido/comentarios/`: habilidad nueva, en prueba.
- `lib/core/h1.ts`, `lib/seo/plan/rules.ts`: «1 Comentario» y «0 comentarios» son el mismo rótulo. Técnica nueva `h1_comentarios`, que hace Brain. Los demás H1 repetidos siguen en la tarea de la plantilla, para una persona.
- `encabezados`: cuando el H1 lo pone el tema o es una categoría, el motivo dice qué hacer.
- `lib/seo/autoridad/autoridad.ts`: el hallazgo de huecos cuenta la misma lista que se ve.

- `lib/web/runs/register.ts`: si al plugin le falta algo, Brain se lo vuelve a preguntar por detrás. Antes, tras actualizarlo, la tarea seguía sin botón hasta seis horas.
- `lib/seo/posiciones/`: con pocas búsquedas de Search Console se siguen hasta 15 del mapa de palabras con página en la web. Si el cliente cambia de nombre, el anterior deja de seguirse. DecoranWo solo seguía «kijutech».
- `lib/seo/posiciones/posiciones.ts`: la búsqueda de marca ya no lleva la nota entre paréntesis del nombre del cliente.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Tres opciones: editar el tema hijo, cambiar la etiqueta al pintar, o dejarlo a una persona. Se cambia al pintar: vale para cualquier tema clásico, no se pierde al actualizar y se deshace con un clic. Editar archivos del tema es más arriesgado.
- No vale para los temas de bloques: no usan la plantilla de comentarios. Allí Brain dice que se cambie en el tema.

## Qué verificar manualmente
- MuyNoni → Arreglos → «Rehacer con los hallazgos de ahora»: sale «Quitar el H1 de los comentarios».

## Pendientes detectados
- Cuatro categorías de MuyNoni no enseñan su nombre en la página: su plantilla de Divi no lo lleva. Brain no lo arregla todavía.
- En producción, `coletilla` publicada, deshecha y rehecha en muynoni.com desde su tarea: bien. Pasa a probada, así que también vale para webs de clientes.
- MuyNoni solo sigue una búsqueda en Posiciones, con el nombre viejo: quitarla y mirar cuáles entran solas.
- Probar en muynoni.com antes de pasarla a probada.
