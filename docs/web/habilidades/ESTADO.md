# Brain por habilidades · por dónde vamos

Plan aprobado por Enric el 31 dic 2026: [PLAN.md](PLAN.md). Este archivo dice qué está hecho **de verdad**. Nada figura como
probado sin su prueba.

| Tanda | Qué lleva | Estado |
|---|---|---|
| 1 | Base: Opus 5.6 con esfuerzo por habilidad, segunda pasada, contexto completo, topes, notas de las personas, webs de prueba, copia previa y los 9 trabajos en su carpeta | `761e8dea`: batería 5.811 bien y 0 fallos, revisión de código y de diseño aprobadas. **En producción** (127 migraciones). MuyNoni y DecoranWo marcadas como webs de prueba; tope duro encendido en 150 $ al mes y 12 $ al día |
| 2 | Plugin 2.1: menús, plantillas, secciones, estilos, imágenes, medición, copias, actualizaciones | Construido y probado en WordPress local (6.4 y actual, PHP 7.4 y 8.3). La 2.1.4, firmada e instalada en las dos webs de prueba |
| 3 | Habilidades técnicas y de enlaces: cadenas, canonical, indexación, soft 404, enlaces rotos a otras webs, textos de enlace y reforzar páginas | Construidas, con pruebas simuladas. En real, ver la tabla de abajo |
| 4 | Páginas nuevas (servicio, zona, campaña, respuesta), unir dos páginas y datos para Google | Páginas, respuesta y unir: probadas en real. Los datos para Google, sin probar en una web real |
| 5 | Diagnóstico semanal de las webs conectadas: 32 avisos que nadie miraba, sin IA | Construido. Los 16 primeros, probados leyendo tres webs reales; los demás, solo con webs simuladas |
| 6 | Teléfono, llamada a la acción, imágenes, nombres de botones, pie, contacto y actualizaciones | Imágenes, nombres y actualizaciones: probadas en real. Lo demás, ver la tabla |
| 7 | Menú, migas, medir contactos, idiomas, categorías y fichas de producto | Menú, migas y medir contactos: probadas en real. Lo demás, ver la tabla |
| 7 bis | Traducir una página y productos agotados | Traducir: construida, con examen de IA. Agotados: en prueba. Ninguna de las dos, en una web real |
| 8 | Sección nueva con dos o tres versiones, reseñas en la web, equipo y trabajos hechos, y recuperar títulos perdidos | Recuperar: probada en real. Sección: bien en Divi, rechazada en Elementor |

## Pruebas en webs reales
31 dic 2026, en muynoni.com (Divi) y decoranwo.com (Elementor), con el plugin 2.0.2. Cada una se preparó, se aprobó, se miró en la web y se deshizo.

| Trabajo | Web | Resultado | Deshecho |
|---|---|---|---|
| Títulos y descripciones | las dos | Bien. Los datos están en la página | sí |
| Respuesta directa | MuyNoni | Bien, con el diseño intacto. En DecoranWo no hacía falta y no tocó nada | sí |
| Mejorar textos | MuyNoni | Bien. Dice qué datos faltan en vez de inventarlos | sí |
| Describir imágenes | las dos | Bien en MuyNoni. En DecoranWo la imagen no se enseñaba: lo detectó y se corrigió la habilidad | sí |
| Poner enlaces | DecoranWo | Bien | sí |
| Página de servicio | DecoranWo | Bien, en borrador | sí |
| Redirigir y retirar una página | una cada una | Bien | sí |
| Encabezados, unir, direcciones rotas y datos del negocio | varias | No estaba claro y lo dejó a una persona, con el motivo | no tocó nada |

### Segunda ronda, con el plugin 2.1.0
Mismo día y mismas webs. Al terminar se compararon 15 páginas con la foto de antes: solo cambia lo que la web ya cambia sola.

| Trabajo | Web | Resultado | Deshecho |
|---|---|---|---|
| Aligerar imágenes | DecoranWo | Bien. Ocho fotos o más, entre un 21 y un 48 % menos de peso | sí |
| Actualizar plugins | las dos | Bien, con copia antes | sí, a la versión anterior |
| Menú | MuyNoni | Bien. En DecoranWo el menú es de Elementor y lo dejó a una persona | sí |
| Migas de pan | DecoranWo | Bien, bajo el título | sí |
| Medir contactos | DecoranWo | Bien. Avisa de que falta Google Tag Manager | sí |
| Respuesta directa y nombres de botones | DecoranWo | Bien | sí |
| Unir dos páginas | DecoranWo | Preguntó cuál se queda; después, bien, con su redirección | sí |
| Página de zona y página de campaña | DecoranWo | Bien, en borrador, y dicen qué datos faltan | sí |
| Recuperar el título de antes | MuyNoni | Bien | sí |
| Sección nueva | las dos | Bien en Divi. En Elementor, dos rechazos con la página intacta y, con la 2.1.2, publicada pero **con los títulos en blanco sobre gris claro: no se leían**. Desde la 2.1.3 copia la letra y el color de la propia página: repetida, bien | sí |
| Categoría | las dos | Escrita, pero ninguna de las dos plantillas la enseña. Ahora se quita sola | sí |
| Traducir | DecoranWo | A la tercera, bien: la página entera en catalán, en borrador y con el mismo diseño. Los campos del formulario se quedan en castellano, y ahora lo avisa | sí |
| Canonical | MuyNoni | La primera vez lo dejaba a una persona. Corregido y repetido: bien | sí |
| Enlaces con saltos | MuyNoni | Bien. El caso se montó con dos trabajos de Brain, porque no había ninguno | sí |
| Textos de enlace | MuyNoni | No encontró un texto que encajara y lo dejó a una persona | no tocó nada |
| Imagen principal, llamada, pie, teléfono, soft 404, indexación, enlaces a otras webs | varias | No hacía falta, y lo dijo | no tocó nada |
| Equipo y reseñas | una cada una | Solo preparadas: eran datos inventados para la prueba | no se publicó |

### Tercera ronda, creando los casos
1 ene 2027, con el plugin 2.1.4. Enric dio permiso para crear y cambiar cosas en las dos webs. Se hicieron páginas de prueba con los fallos puestos a propósito, con datos ficticios, y al terminar fueron a la papelera. Cada trabajo se publicó, se miró y se deshizo.

| Trabajo | Web | Resultado |
|---|---|---|
| Encabezados, nofollow y direcciones rotas | DecoranWo | Bien. Estaban activadas sin haberlas visto cambiar nada |
| Mapa del sitio (`mapa_sitio`) | Ninguna todavía | En prueba. Falta verla en decoranwo.com tras publicar |
| Enlaces rotos a otras webs, teléfono pulsable, teléfono bueno, imagen principal | DecoranWo | Bien. Los teléfonos, solo en una página; en la cabecera y el pie, no |
| Página vacía | DecoranWo | Bien, respondiendo «retirar». Y el 2 ene 2027, bien al llevarla a otra: eligió sola la página parecida, puso la redirección y dejó la vieja en borrador |
| Oculta a Google | DecoranWo | Bien. Se paró porque la página estaba abierta en el editor, con un mensaje confuso: corregido. Con «Seguir», terminó |
| Textos de enlace | DecoranWo | A medias: resolvió dos de cuatro. No supo con «pulsa aquí» en una frase cerrada, ni veía «esto»: lo segundo, corregido |
| Llamada a la acción, equipo | DecoranWo | Bien, y se leen |
| Reseñas | DecoranWo | Bien. Sigue apagada: falta de dónde sacarlas y la duda legal |
| Datos de servicio y de producto, unir idiomas | DecoranWo | Bien. El producto era una página normal, no una tienda |
| Datos del negocio | MuyNoni | Bien como empresa. Con local a la calle, sin probar |
| Año del pie | DecoranWo | Bien, en dos pies a la vez; uno estaba atrasado de verdad |
| Botón de contacto en el móvil | las dos | Bien, sin número se niega. En DecoranWo tapaba el sello de reCAPTCHA: corregido en el plugin 2.3.1 y visto en real |
| Quitar el H1 de los comentarios | MuyNoni | **Probada.** 2 ene 2027: 133 entradas de una vez; solo cambia la etiqueta. Deshecha con vuelta exacta, rehecha y dada por buena |
| Acortar el final de todos los títulos | muynoni.com (Yoast) | Probada el 2 ene 2027: publicada, deshecha y rehecha desde su tarea. Rank Math, solo en el WordPress de pruebas |

**Tienda:** fichas, categorías y agotados, probadas en la tienda de ensayo de decoranwo.com.

### Tienda de ensayo
1 ene 2027, en decoranwo.com con WooCommerce. Doce productos ficticios con fallos puestos a propósito, fuera de Google, sin formas de pago y con aviso de tienda de pruebas.

| Trabajo | Resultado |
|---|---|
| Ficha de producto | Bien en dos. En la tercera no había datos y los pidió en vez de inventarlos |
| Agotados | Bien en dos: propone lo que sí se vende en su categoría. La tercera se podía comprar y no la tocó |
| Categoría | Bien. Con la plantilla de WooCommerce el texto se ve encima de los productos |
| La tienda entera, desde los avisos | 9 fichas y 5 categorías de DecoranWo publicadas y dadas por buenas. Otras 5 fichas casi vacías: pide los datos. Las tareas marcan solas lo arreglado |
| Datos del producto | No hizo falta: los pone la tienda |

Aprendido: una tienda en «Próximamente» se ve normal desde WordPress, pero nadie de fuera entra. Brain decía «no hay nada que se pueda comprar». Tiene que avisar de eso (tanda F). También que dos medidas de una ficha se contradicen (10 m y 5 m): ahora copia las dos.

## Coste real por página
Lo que gastó la IA en los ensayos de las dos webs. Lo que no sale aquí va sin IA.

| Trabajo | $ por página |
|---|---|
| Página nueva, de zona o de campaña | 0,09 |
| Traducir | 0,07 |
| Respuesta directa y sección nueva | 0,04 |
| Unir dos páginas | 0,03 |
| Mejorar textos y categoría | 0,02 |
| Títulos y descripciones, describir imágenes, equipo | 0,01 |
| Enlaces y menú | menos de 0,01 |

### Previsión al mes
Es una estimación: el precio por página está medido; cuántas páginas se harán, supuesto. Un mes cargado de un cliente:
páginas nuevas, 2; títulos y descripciones, 10; mejorar textos, 5; describir imágenes, 10; enlaces, 10; respuesta directa, 3; sección nueva, 1; unir dos páginas, 1; traducir, 1. Son 0,87 $, y 1,31 $ contando la mitad más por repeticiones.

| Clientes con ese ritmo | Al mes, con repeticiones |
|---|---|
| 5 | 7 $ |
| 10 | 13 $ |
| 20 | 26 $ |
| 40 | 52 $ |

El tope de webs es de 90 $ al mes y el de todo Brain, de 150 $. Aquí no entra lo demás que gasta Brain: estrategia, Google Ads, avisos y correo.

Lo que aún no sabe hacer, por orden de impacto: [QUE-FALTA.md](QUE-FALTA.md).

## Lo que nadie encarga todavía
- **Reseñas en la web**: Brain no guarda reseñas y las condiciones de Google Places no dejan guardarlas. Hay que dárselas a mano. Enseñar solo las de 4 y 5 estrellas puede exigir explicar cómo se eligen: consultarlo antes de usarlo con un cliente.
- **Página de campaña**: falta que Google Ads mande qué se anuncia.
- **Sección nueva, equipo y trabajos hechos**: funcionan si se piden; ningún aviso del diagnóstico las propone.

## Quién propone lo demás
Cada aviso del diagnóstico semanal abre una tarea, y la tarea prepara el trabajo.

| Trabajo | Aviso que lo propone | Cuándo sale |
|---|---|---|
| Respuesta directa | `web.pregunta_sin_respuesta` | La gente busca esa pregunta en Google y la página no la responde. Hace falta Search Console |
| Datos de servicio | `web.servicio_sin_datos` | Página de servicio sin sus datos para Google |
| Datos de producto | `web.producto_sin_datos` | Ficha de producto sin sus datos para Google |
| Unir idiomas (hreflang) | `web.idiomas_sin_unir` | La web tiene varios idiomas y no los une. Solo une las parejas que el selector de idioma confirma de ida y de vuelta; las demás, a mano |
| Productos agotados | `web.agotado_en_google` y `web.aviso_agotado_de_mas` | Sale en Google, está agotado y no propone otro; o lleva el aviso de Brain y ya se puede comprar. El primero necesita Search Console |
| Traducir | `web.sin_traducir` | A una página que vende le falta un idioma que las demás sí tienen. Deja un borrador: publicarlo y unirlo es de una persona |

## Examen con IA real (Opus 5.6)
Primera pasada, 31 dic 2026. Cada uno con el esfuerzo que tiene puesto.

| Habilidad | Casos bien | Gasto total | Por página, de media |
|---|---|---|---|
| Títulos y descripciones | 4 de 4 | 0,106 $ | 0,027 $ |
| Mejorar textos | 4 de 4 | 0,200 $ | 0,050 $ |
| Poner enlaces | 1 de 2, y 2 de 2 tras el arreglo | 0,014 $ | 0,004 $ |
| Mejorar textos de enlace | 5 de 5 | 0,047 $ | 0,009 $ |
| Respuesta directa | 4 de 4 | 0,059 $ | 0,015 $ |
| Unir dos páginas | 5 de 5 (*) | 0,038 $ | 0,009 $ |
| Página de servicio | 5 de 5 | 0,277 $ | 0,090 $ por página escrita |
| Página de zona | 4 de 4 (*) | 0,181 $ | 0,086 $ por página escrita |
| Página de campaña | 4 de 4 | 0,233 $ | 0,078 $ por página escrita |
| Llamada a la acción | 6 de 6 | 0,117 $ | 0,023 $ |
| Menú | 6 de 6 | 0,030 $ | 0,006 $ |
| Categoría de tienda | 6 de 6 | 0,126 $ | 0,025 $ |
| Ficha de producto | 6 de 6 | 0,105 $ | 0,021 $ |
| Sección nueva | 6 de 6 | 0,162 $ | 0,032 $ |
| Traducir | 6 de 6 | 0,094 $ | sin calcular |
| Equipo y trabajos hechos | 3 de 5, y 5 de 5 tras el arreglo (**) | 0,048 $ | 0,012 $ |

(*) En la primera pasada, «unir» sacó 4 de 5 y «zona» 3 de 4. Lo decidió el revisor, que es otro modelo (Sonnet 5.6), no quien
construye. En «unir», el caso pedía ver una dirección que solo sale en la columna «antes». En «zona», el corrector leía como
publicado el dato que se enseña a la persona. Se cambió ese caso y el corrector, y se repitió el examen.

(**) Los nombres iban como rótulo y no como texto que se publica: quien revisa podía no fijarse. Se cambió la habilidad, no el caso.

El fallo de enlaces era del código: no veía que «baño» y «baños» son lo mismo. El caso y el listón no se tocaron.
Son pocos casos: sirven para ver fallos, no para dar un porcentaje de acierto.

## Esfuerzo medio o alto
31 dic 2026, los mismos casos con los dos esfuerzos. Todo lo medido aprueba con los dos; cambia poco el precio.

| Habilidad | Medio | Alto | Se queda en |
|---|---|---|---|
| Títulos y descripciones | 0,106 $ | 0,107 $ | medio |
| Enlaces | 0,007 $ | 0,007 $ | medio |
| Textos de enlace | 0,047 $ | 0,048 $ | medio |
| Menú | 0,030 $ | 0,029 $ | medio |
| Llamada a la acción | 0,117 $ | 0,114 $ | medio |
| Mejorar textos | 0,198 $ | 0,193 $ | alto |
| Respuesta directa | 0,052 $ y 0,059 $ (dos pasadas) | sin medir | medio |
| Unir dos páginas | 0,034 $ | 0,038 $ | alto |
| Página de servicio | 0,211 $ | 0,277 $ | alto |
| Página de zona | 0,152 $ | 0,181 $ | alto |
| Página de campaña | 0,188 $ | 0,233 $ | alto |
| Categoría de tienda | 0,102 $ | 0,126 $ | alto |
| Ficha de producto | 0,095 $ | 0,105 $ | alto |

Con tan pocos casos no se ve diferencia de calidad. Los textos siguen en alto porque la diferencia son céntimos y es lo que lee la gente.

## Cambiar la dirección de una página, en real
2 ene 2027, en muynoni.com (Divi) con el plugin 2.4.0. Diez direcciones en un solo trabajo, con páginas que se enlazan entre ellas y cambian a la vez.

- Comprobado desde fuera de Brain: las diez antiguas llegan a la nueva con un solo salto, los enlaces de otras páginas están corregidos y los parámetros de los anuncios se conservan.
- Deshecho entero: las diez vuelven a su dirección, los enlaces también y las nuevas dan 404.
- Tardó unos 8 minutos en publicar las diez.
- Sin probar en real: Elementor, una web con varios idiomas y una caché que sirva la antigua sin pasar por WordPress.
