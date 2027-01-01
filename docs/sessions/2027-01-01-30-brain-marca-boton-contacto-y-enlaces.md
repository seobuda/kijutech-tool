# Botón de contacto en el móvil y enlaces de artículos
**Fecha:** 2027-01-01  
**Rama:** feature/marca-o-contenido-y-movil  
**Commit:** de1d6aa77de816e7261c7189753183aa8e43d16c

## Qué se construyó
Encargo BRAIN-MARCA, base `693f70dd` (en producción). Construye Opus 5.6.

**Habilidad nueva, `boton_contacto`** (en prueba: solo webs de pruebas)
- `lib/web/habilidades/conversion/boton_contacto/`: pone en el móvil un botón fijo para llamar. Si la web solo tiene WhatsApp, usa ese. Sin IA. El plugin ya sabía pintarlo desde la 2.1.
- `lib/web/habilidades/comun/telefonos.ts`: lee los teléfonos y los WhatsApp que se pueden pulsar y reconoce los botones y chats que ya flotan.
- `lib/web/diagnostico/reglas.ts`: fallo «Sin botón de contacto en el móvil». Sale si el mismo teléfono está en media web o más. No sale en tiendas ni en blogs.
- Tarea «Poner un botón de contacto en el móvil», con su guía.

**Artículos**, tras usarlos de verdad en DecoranWo
- `lib/seo/articulos/rules.ts`: un titular que se repite en muchas páginas (el lateral de «Novedades») ya no cuenta como contenido. Por eso «habitación infantil» se quedó sin enlaces.
- `lib/seo/articulos/articulos.ts`: lo publicado desde Brain cuenta para enlazar aunque el rastreo no lo haya leído.
- `lib/seo/inventario/rules.ts`: los archivos por fecha son listados, no artículos.
- Página del artículo: «Enlaces», «Imágenes» y «Control» no salen hechos si no se han pasado.

Mapa Visual: comprobación pasada.

**Revisiones**
- `revisor-codigo` (Sonnet 5.6), sobre `ccbad6fd`: «fastidio» contaba como un chat (Tidio) y un fax podía pasar por teléfono. Corregidos.
- `auditor-ux` (Fable 5.2), sobre `ccbad6fd`: «Enlaces» salía sin hacer en el flujo normal y el aviso del borrador no decía las dos salidas. Corregidos, con cuatro textos más.
- Mirando muynoni.com: una regla de estilo de Divi parecía un botón flotante. Corregido.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **El número nunca se adivina.** Tiene que estar en la web y en la ficha. Sin ficha, solo vale si en la web hay uno.
- **Solo en el móvil.** En el ordenador un botón de llamar no sirve de mucho.
- **El piloto no lo pide.** Cambia el aspecto de toda la web: lo encarga una persona y lo ve antes.
- **Si puede haber algo en esa esquina** (la flecha de subir), se pone en duda para que una persona lo mire en el móvil.

## Qué verificar manualmente
- En una web de pruebas, encargar «Poner el botón de contacto», mirar la captura, publicarlo y deshacerlo.
- En DecoranWo, «Actualizar el mapa» y rehacer los enlaces de «habitación infantil».

## Pendientes detectados
- La prueba real del botón en las dos webs, tras publicar. Hasta entonces sigue en prueba.
- Un botón flotante que se cargue solo con JavaScript no se ve en el código de la página.
