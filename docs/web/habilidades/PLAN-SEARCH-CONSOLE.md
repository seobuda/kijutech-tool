# Search Console completo: saber por qué cada página sale o no sale en Google

Propuesta del 1 ene 2027 (Opus 5.6). Encargo BRAIN-MARCA, tanda D de [PLAN-MARCA-ENTERA.md](PLAN-MARCA-ENTERA.md).

## Hoy
Los detectores semanales preguntan a Google por 8 páginas: la portada y las 7 con más clics (`lib/seo/vigilancia/vigilancia.ts`). Son las que casi seguro están bien. El resultado no se guarda: solo queda un aviso genérico, «Google no la tiene indexada», sin el motivo ni qué hacer. Nadie mira los sitemaps ni los resultados enriquecidos que Google ya ha leído.

## Qué se busca
Cada página que debe salir en Google tiene su estado, su motivo y su fecha, de hace menos de 30 días. Cada motivo que se puede arreglar abre el trabajo que toca, no uno genérico.

## Tres puntos de vista
- **SEO técnico:** el motivo decide el trabajo. «Rastreada, sin indexar» pide mejorar o unir; «descubierta, sin indexar» pide enlaces; «otra canonical» pide decidir cuál manda; «noindex» pide saber si es a propósito. Una sola tarea para todo no ayuda.
- **Datos y costes:** la API permite 2.000 consultas al día y 600 por minuto en cada propiedad (documentación de Google, leída el 1 ene 2027). Una web de 500 páginas se recorre en un mes con 20 al día. Es gratis. Hace falta guardar una fila por página.
- **Jesús:** no quiere un informe de cobertura más. Quiere ver lo que se puede arreglar y que no le salga lo que está bien así (redirecciones, páginas de gracias, etiquetas).

## Alternativas
| Opción | Por qué sí o no |
|---|---|
| No hacer nada | Se mira en Search Console a mano, cliente a cliente. No pasa |
| Subir de 8 a 50 por semana, sin guardar | Barato. No hay fecha ni historia, y no se sabe si algo ha mejorado |
| Exportar el informe de cobertura | La API no lo da. Habría que usar un navegador con sesión: no |
| **Inspección rotatoria guardada** | Una tabla y un trabajo diario pequeño. Da motivo, fecha e historia |

## Hipótesis
1. **Tabla `gsc_inspecciones`** (núcleo, migración aditiva): propiedad, dirección, estado (`verdict`), motivo normalizado, robots, canonical de Google y de la página, último rastreo, resultados enriquecidos y fecha. Una fila por dirección, la última.
2. **Qué se mira:** páginas del último rastreo que abren bien (200) y se pueden indexar, más las del sitemap. Nunca filtros, búsquedas ni parámetros.
3. **Orden:** primero las que nunca se han mirado y son importantes (páginas de dinero, artículos publicados por Brain en los últimos 30 días), luego las que están mal, luego las más antiguas. Hasta 50 al día por web, tope de 600 al mes.
4. **Motivo normalizado por código**, pidiendo la respuesta en inglés y mirando antes los campos con valores fijos (`robotsTxtState`, `indexingState`, `pageFetchState`). Un texto desconocido es «otro» y no abre trabajo.
5. **Cada motivo, su trabajo:**

| Motivo | Trabajo | Quién |
|---|---|---|
| Rastreada, sin indexar | Ampliar el contenido, o unir si otra trata lo mismo | Brain |
| Descubierta, sin indexar / desconocida para Google | Enlazarla desde otras páginas | Brain |
| `noindex` en una página que vende | Revisar si debe salir | Persona decide, Brain lo quita |
| Google elige otra canonical | Decidir cuál manda | Persona decide, Brain une |
| Bloqueada por robots.txt | Corregir robots | Persona |
| 404 o error del servidor que la web no da | Nada si ya abre bien: solo se anota | — |
| Falso 404 | El trabajo que ya existe | Brain |
| Resultado enriquecido con errores | Corregir datos estructurados | Brain o persona |

6. **Espera:** una página de menos de 21 días no avisa. «Sin indexar» tiene que salir en dos miradas con 14 días de diferencia.
7. **Sitemaps:** se lee su estado en Google (enviado, último día leído, errores). Si no hay ninguno enviado o da errores, un aviso. Enviarlo es de una persona: pide permiso de escritura y cambia su cuenta.
8. **Dónde se ve:** en Salud web, una línea con el resumen («412 de 430 páginas están en Google; 12 por arreglar; 6 no deben salir») y los avisos de siempre. Sin pantalla nueva.
9. Sustituye a las 8 de los detectores. `seo.not_indexed` sigue siendo el aviso de las importantes.

## Tres preguntas
1. **¿Cumple el objetivo?** Sí: une lo que Google ve con un trabajo que Brain ya sabe hacer.
2. **¿Coste o riesgo oculto?** Webs con miles de páginas de etiquetas llenarían la lista: por eso solo páginas indexables del rastreo y del sitemap. Y el límite es de toda la propiedad: si la agencia usa otra herramienta con la misma cuenta, se comparte.
3. **¿Algo que ya tenemos?** El conector de Search Console (`inspectUrl`), los avisos, las técnicas y casi todas las habilidades.

## Sin verificar
- La lista de textos de `coverageState` y si cambian con el idioma: Google no los documenta. Los campos con valores fijos sí (`pageFetchState`, `robotsTxtState`, `indexingState`).
- Si el permiso actual (solo lectura) deja leer los sitemaps. Debería.
- Las webs de prueba no tienen Search Console conectado: se prueba en simulado y, en solo lectura, con clientes que ya lo tienen.
