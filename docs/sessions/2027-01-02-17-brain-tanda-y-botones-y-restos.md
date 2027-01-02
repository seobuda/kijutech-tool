# Botones que no llevan a nada, restos de la IA y páginas de gracias
**Fecha:** 2027-01-02  
**Rama:** feature/marca-y-siguiente  
**Commit:** 7a38227e

Encargo BRAIN-MARCA. Va encima de la tanda X (`8de7279f`). Base de publicación: la que esté en producción.

## Qué se construyó
- `lib/web/habilidades/conversion/botones/` y `lib/core/botones.ts`: habilidad nueva. Encuentra botones sin dirección, a un apartado que no existe o con un teléfono sin número, y los lleva a contactar. Si no sabe a dónde, lo pregunta.
- `lib/web/habilidades/contenido/restos/` y `lib/core/restos-ia.ts`: habilidad nueva. Quita frases copiadas de una conversación con una IA y la etiqueta de ChatGPT en los enlaces propios.
- `lib/web/habilidades/tecnico/mapa_sitio/`: oculta a Google las páginas de gracias y de pedido que hoy pueden salir. Ahora se ve siempre antes.
- `lib/core/crawler.ts`, `lib/seo/salud/audit-rules.ts` y `kinds.ts`: avisos `seo.dead_button`, `seo.ai_leftover`, `seo.ai_tagged_links` y `seo.thanks_indexable` en el repaso de toda la web.
- `lib/seo/estrategia/ciclos.ts`: la estrategia ya no da por hecho un trabajo porque su ficha caducara o se encargara aparte.
- `lib/web/habilidades/comun/destino.ts`: a dónde lleva un botón de contacto; sale de `llamada`, que lo comparte.
- Técnicas `botones_arreglados` y `restos_ia`, con su guía para hacerlo a mano.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Se detecta en el rastreo y no en el diagnóstico semanal**: el diagnóstico mira unas diez páginas y solo en webs con plugin.
- **Una oferta suelta de ayuda no se toca.** Solo sobra si la sigue «¿Te lo preparo?»: una persona que trabaja sola podría escribirla.
- **Ver precios, tarifas y demás no se adivina.** Solo se lleva a contacto el botón que habla de contactar.
- **El freno de «han desaparecido textos» no se ha tocado**: en una página muy corta puede deshacer el cambio, y es lo prudente.

## Visto en real, solo leyendo
- centrosdym.com: 11 de 45 páginas de la muestra llevan un botón a `#CONTACTO`, que no existe en ellas.
- rfserveis.com: un artículo dice «el artículo del clúster» y unas 55 páginas llevan enlaces propios con la etiqueta de ChatGPT.
- muynoni.com: un artículo termina con «¿Te lo preparo?».
- decoranwo.com: 38 de 39 descripciones escritas por Brain; desde fuera, 0 páginas sin descripción (antes, 33).

## Pruebas
- Relacionadas: 536, tipos sin errores. La batería completa y la revisión se anotan en el registro de Brain.
- Construyó Opus 5.6. Revisión de código y de diseño: pendientes al escribir esto.

## Qué verificar manualmente
- En muynoni.com: la frase de `/nutricion/te-miras-al-espejo-…/` y el teléfono sin número de `/barcelona/centros-de-estetica-en-gava/`.
- En decoranwo.com: `/gracias-por-contactarnos/` deja de salir en el mapa del sitio.

## Pendientes detectados
- Las tres habilidades siguen en prueba hasta hacerlas en real, en una o dos páginas.
- Lo que falta está en [PLAN-HUECOS-PROFESIONALES](../web/habilidades/PLAN-HUECOS-PROFESIONALES.md).
