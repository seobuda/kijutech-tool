# Brain: ensayos en webs reales, plugin 2.1, traducir, reseñas e informes
**Fecha:** 2026-12-31  
**Rama:** feature/habilidades-base  
**Commit:** 71176abb

## Qué se construyó
- **Ensayar un trabajo** (Webs → Trabajos de Brain, solo administración): `lib/web/runs/ensayos.ts`. Encarga cualquier trabajo a una web de pruebas, siempre enseñado antes, y suma el coste por habilidad. Publicado antes que lo demás (`095df552`).
- **Plugin de WordPress 2.1.0** (`integrations/wordpress-connector`): menús, plantillas, secciones, imágenes, medición, copias y actualizaciones con vuelta atrás. Al actualizar una web que ya lo tenía, los permisos nuevos nacen apagados.
- **Habilidades** `traducir` (copia la página en borrador y traduce cada texto) y `agotados` (propone otros productos).
- **Diagnóstico** (`lib/web/diagnostico`): diez avisos más, 32 en total. Contacto sin forma de contactar, formulario roto, sitemap roto, idiomas sin unir, páginas sin traducir, preguntas sin respuesta, servicios y productos sin datos para Google, y dos de productos agotados.
- **SEO** (`lib/seo/prepara`): responder una reseña pegada, publicación para la ficha de Google, informe mensual que se prepara solo (apagado por defecto y siempre con aprobación) y revisión de tres meses.
- **Rastreador** (`lib/core/crawler.ts`): sigue la redirección del sitemap. En WordPress `/sitemap.xml` lleva a otro archivo y la web salía como «sin sitemap».
- **Pantalla del trabajo**: «Publicar el cambio» en vez de «Publicar la página», y si no hacía falta nada se ve por qué.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **El plugin y la aplicación van juntos.** Una prueba exige que el código del plugin y el paquete firmado coincidan, así que los ensayos se publicaron antes en una entrega aparte.
- **Tres habilidades no se construyeron.** Preguntas frecuentes: ya lo hacen `respuesta` y `seccion`. Limpiar datos duplicados y filtros de tienda: el plugin aún no puede hacerlo de forma reversible.
- **Las siglas no son nombres propios.** «IVA» es «VAT» en inglés: `traducir` las rechazaba. Se corrigió la habilidad, no el examen.
- **Las imágenes que no se enseñan no se describen.** Salió en DecoranWo: estaba en el editor y no en la página.
- **Las cifras de los informes llevan su fecha** y solo se comparan si la fuente cubre todo el periodo.
- **No se usan los textos de reseñas de Google.** La reseña se pega a mano y se le quitan nombre, correos y teléfonos.

## Qué verificar manualmente
- Un proyecto → Estrategia → Reseñas: pegar una reseña y ver las dos respuestas.
- Ficha local → Publicación para la ficha, y Leads y visitas → Informes para el cliente.
- Webs → Trabajos de Brain → Ensayar un trabajo.

## Pendientes detectados
- ID: BRAIN-HABILIDADES. Base `095df552`. Construyó Opus 5.6; revisan Sonnet 5.6 (código) y Fable 5.2 (diseño). Veredictos y batería: ver el registro de control.
- **Pruebas en webs reales:** las que hay, en `docs/web/habilidades/ESTADO.md`. Las que necesitan el plugin 2.1 van después de publicarlo.
- Sin verificar del plugin: Divi en imágenes, Gravity Forms de pago, Elementor Pro y plugins de caché.
- El plugin se actualiza solo en las webs conectadas. Hoy son dos, las de prueba. Al conectar clientes: los permisos nuevos siguen apagados hasta encenderlos en Ajustes → Kijutech.
- Los avisos nuevos del diagnóstico no se han visto en una tienda real.
- Las tres pantallas nuevas de SEO no se han mirado en un navegador.
