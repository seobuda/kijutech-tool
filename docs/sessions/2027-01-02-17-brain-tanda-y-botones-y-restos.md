# Botones que no llevan a nada, restos de la IA y años pasados
**Fecha:** 2027-01-02  
**Rama:** feature/marca-z-siguiente (incluye feature/marca-y-siguiente)  
**Commit:** 6b681fd9

Encargo BRAIN-MARCA. Va encima de la tanda X (`8de7279f`). Base de publicación: la que esté en producción.

## Qué se construyó
- `lib/web/habilidades/conversion/botones/` y `lib/core/botones.ts`: habilidad nueva. Encuentra botones sin dirección, a un apartado que no existe o con un teléfono sin número, y los lleva a contactar. Si no sabe a dónde, lo pregunta.
- `lib/web/habilidades/contenido/restos/` y `lib/core/restos-ia.ts`: habilidad nueva. Quita frases copiadas de una conversación con una IA y la etiqueta de ChatGPT en los enlaces propios.
- `lib/web/habilidades/contenido/al_dia/` y `lib/core/fechado.ts`: habilidad nueva. Quita el año pasado del título, de Google y de los textos de un artículo que se sigue buscando. Examen con la IA real: 4 de 4, 0,05 $.
- `lib/core/formulario-roto.ts`: el código de un formulario a la vista se busca en toda la web, también en ventanas emergentes.
- `lib/web/diagnostico/paginas.ts`: las cuatro páginas que más venden se miran cada semana; las demás se turnan.
- `lib/web/habilidades/tecnico/mapa_sitio/`: oculta a Google las páginas de gracias y de pedido que hoy pueden salir. Ahora se ve siempre antes.
- `lib/core/crawler.ts`, `lib/seo/salud/audit-rules.ts` y `kinds.ts`: avisos `seo.dead_button`, `seo.broken_form`, `seo.past_year`, `seo.ai_leftover`, `seo.ai_tagged_links` y `seo.thanks_indexable` en el repaso de toda la web.
- `lib/seo/estrategia/ciclos.ts`: la estrategia ya no da por hecho un trabajo porque su ficha caducara o se encargara aparte.
- `lib/web/habilidades/comun/destino.ts`: a dónde lleva un botón de contacto; sale de `llamada`, que lo comparte.
- Técnicas `botones_arreglados`, `restos_ia` y `anio_quitado`, con su guía para hacerlo a mano.

**Tanda AA (rama `feature/marca-aa-siguiente`, encima de la Z):**
- `lib/web/habilidades/tecnico/ocultar/`: oculta a Google una página antigua, una copia o la de un anuncio, sin cerrarla. En prueba.
- `lib/core/tramite.ts` (`esDeOtraEpoca`) y aviso `seo.old_page`: solo si no le llegan visitas de Google.
- Aviso `web.sin_aviso_legal`: hay privacidad y falta el aviso legal.
- El aviso del formulario con su código a la vista ya no culpa solo al plugin: en CentrosDym está encendido.
- El informe del mes cuenta lo hecho página por página (`hechoPorPagina` en `lib/seo/vivo/para-cliente.ts`): las ocho con más trabajo y cuántas más.
- `docs/web/habilidades/PLAN-FORMULARIO-A-LA-VISTA.md`: sin construir, espera auditoría.

**Tanda CC (rama `feature/marca-cc-seguridad`, encima de la AA; es la que se publica):**
- `lib/web/diagnostico/seguridad.ts`: aviso `web.plugin_con_fallo`. Cruza los plugins de la web con WPVulnerability, sin IA ni clave. Solo se manda el nombre público del plugin. Cuenta los desactivados.
- «Actualizar plugins» empieza por los que tienen un fallo. Sin versión nueva, lo decide una persona.
- `alt`: examen con fotos reales, 3 de 3.
- Informe del mes: solo páginas de la web del cliente.
- Diseño: «Revisar la portada» no pierde el foco, Salud web y la tarea dicen qué botón o qué frase falla, y cada motivo dice qué hacer.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Se detecta en el rastreo y no en el diagnóstico semanal**: el diagnóstico mira unas diez páginas y solo en webs con plugin.
- **Una oferta suelta de ayuda no se toca.** Solo sobra si la sigue «¿Te lo preparo?»: una persona que trabaja sola podría escribirla.
- **Ver precios, tarifas y demás no se adivina.** Solo se lleva a contacto el botón que habla de contactar.
- **El año nuevo no se pone nunca.** Cambiar la fecha sin cambiar el contenido engaña a quien lee. Si el artículo cuenta algo que pasó entonces, no se toca.
- **Para ocultar una página a Google hay una lista más estricta** que para no llamarla aislada: `/basket/` puede ser baloncesto. Lo encontró la revisión de código.
- **El freno de «han desaparecido textos» no se ha tocado**: en una página muy corta puede deshacer el cambio, y es lo prudente.

## Visto en real, solo leyendo
- centrosdym.com: 11 de 45 páginas de la muestra llevan un botón a `#CONTACTO` y el apartado se llama `#contacto`. Brain lo corrige sin preguntar.
- rfserveis.com: un artículo dice «el artículo del clúster» y unas 55 páginas llevan enlaces propios con la etiqueta de ChatGPT.
- muynoni.com: un artículo termina con «¿Te lo preparo?».
- Títulos con un año pasado: 13 en decoranwo.com, unos 10 en rfserveis.com, 2 en muynoni.com.
- centrosdym.com: 7 de 48 páginas enseñan el código de un formulario.
- kidlandpark.com: cinco páginas con un botón de contacto sin dirección.
- Los detectores, pasados tal cual por unas 48 páginas de cada web: sin avisos falsos entre los que se han mirado.
- decoranwo.com: 38 de 39 descripciones escritas por Brain; desde fuera, 0 páginas sin descripción (antes, 33).

## Pruebas
- Relacionadas, tipos sin errores. La batería completa se anota en el registro de Brain.
- WordPress real de pruebas, título, texto y Google en la misma operación y vuelta atrás: 31 bien, 0 mal.
- Construyó Opus 5.6. Sonnet 5.6 revisó `7a38227e`: aprobar con cambios, tres medios y dos bajos, corregidos en `62122850`. En el conjunto (`4be41e09`) vio cuatro medios y dos bajos, corregidos después: solo se va el año del título, las guías de ayudas o impuestos no se tocan y lo que se dice de toda la web sale de páginas fijas. La revisión final y la de diseño se anotan en el registro de Brain.

- Sonnet 5.6 aprobó `43a692c6`, rango completo desde `6142fe75`. Fable 5.2 (`auditor-ux`) sobre ese commit: aprobar con cambios, sin altos, tres medios y trece bajos. Corregidos los medios y casi todos los bajos en la tanda CC.
- Fable 5.2 auditó los planes pendientes: [resultado](../web/habilidades/AUDITORIA-PLANES-2-ENE.md).

## Qué verificar manualmente
- En muynoni.com: la frase de `/nutricion/te-miras-al-espejo-…/` y el teléfono sin número de `/barcelona/centros-de-estetica-en-gava/`.
- En decoranwo.com: «Quitar el año pasado» en un artículo de tendencias de 2024.
- En decoranwo.com: `/gracias-por-contactarnos/` deja de salir en el mapa del sitio.

## Pendientes detectados
- Las cuatro habilidades siguen en prueba hasta hacerlas en real, en una o dos páginas.
- Diseño, sin corregir: en «PÁGINA POR PÁGINA» el cliente lee la ruta y no el nombre, y algunas frases van en plural para una sola página.
- Lo que falta está en [PLAN-HUECOS-PROFESIONALES](../web/habilidades/PLAN-HUECOS-PROFESIONALES.md).
