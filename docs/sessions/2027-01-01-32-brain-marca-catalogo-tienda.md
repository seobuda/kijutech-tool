# El catálogo entero de una tienda, mirado cada semana
**Fecha:** 2027-01-01  
**Rama:** feature/marca-q-catalogo  
**Commit:** 7b73e41c34b9add70eddef75f4d755996ac237b0

## Qué se construyó
Encargo BRAIN-MARCA, base `af5d7e06` (en producción). Construye Opus 5.6.

**Auditor de tienda** ([plan y decisión](../web/habilidades/PLAN-CATALOGO.md))
- `lib/web/diagnostico/catalogo.ts`: lee el catálogo público de WooCommerce, sin clave ni plugin. Hasta 2.000 productos.
- `lib/web/diagnostico/tienda.ts`: reglas sin IA. Textos que faltan, productos o referencias repetidas, medidas que no cuadran, sin foto o sin precio, texto copiado, sin marca ni código.
- `lib/web/diagnostico/motor.ts`: el catálogo manda sobre lo que se ve en doce páginas. Si no contesta, ni abre ni cierra avisos.
- `lib/seo/plan/`: fichas y categorías de 20 en 20, primero las que pesan más. Técnica nueva `datos_tienda`, para una persona.
- `lib/seo/tareas/`: en esa tarea, cada producto dice qué le pasa.

**Botón «Revisar la web»** en Webs gestionadas: la revisión semanal, cuando se quiera. El resultado queda en el historial.

**Artículos**
- Al crear el borrador, publicarlo o quitarlo, su tarea cambia en el momento.
- Los pasos hablan del botón «Publicar en la web», no de copiar la dirección.
- Un artículo aprobado muy concreto ya no tapa el tema amplio.

**Botón de contacto:** el WhatsApp de la portada va antes que un teléfono de la página de contacto.

**Como Jesús en DecoranWo:** comprobado en real que el botón ya no tapa el sello (plugin 2.3.1) y deshecho. Revisados dos títulos y dos H1.

Mapa Visual: actualizado y comprobación pasada.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Protocolo de decisión** con auditoría de Fable 5.2: seguir con ocho cambios, todos aceptados. Están en el plan.
- **Medidas con intervalos.** La regla simple daba 25 avisos en jlrled.com, casi todos falsos. Con intervalos quedan 3, y son ciertos.

## Qué verificar manualmente
- En Webs gestionadas, «Revisar la web» en DecoranWo. En unos minutos, el historial dice cuántas cosas hay por mejorar.
- En las propuestas de DecoranWo, la tarea «Revisar los datos de N productos» dice qué pasa en cada uno.

## Pendientes detectados
- Próxima acción: poner fallos a propósito en la tienda de ensayo y seguirlos hasta la tarea.
- Sin verificar: cuántas tiendas cierran su catálogo público.
