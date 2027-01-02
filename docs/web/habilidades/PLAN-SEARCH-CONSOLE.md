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

## Decisión
Auditada por Fable 5.2 el 1 ene 2027: **seguir con cambios**. Lo que cambió:
- **Un solo dueño del aviso.** Los detectores dejan de mirar la indexación. Si los dos la llevaran, uno cerraría lo que abre el otro.
- **Un fallo de Google no guarda ni cierra nada.**
- **Solo avisa un motivo conocido.** Redirecciones, duplicadas y textos sin aclarar se guardan y callan.
- **Cada motivo va a una técnica que ya existe**, y calla si esa página ya tiene su trabajo abierto.
- **Las fechas mandan.** Un bloqueo que Google vio antes que Brain solo significa que Google aún no ha vuelto.
- **El texto de Google sigue en castellano** y no decide: el motivo sale de los campos con valores fijos.

| Motivo | Trabajo | Quién |
|---|---|---|
| Leída y no guardada | Ampliar el contenido | Brain |
| Aún no leída | Enlazarla desde otras páginas | Brain |
| «noindex», robots, error o falso 404 visto después que Brain | Revisar si puede salir | Persona decide, Brain lo quita |
| Google prefiere otra dirección | Se enseña, sin trabajo | — |

- **Tabla** `gsc_inspections`: una fila por dirección, con motivo, fecha y desde cuándo está mal.
- **Qué se mira:** las páginas del inventario que se pueden guardar. Sin legales, listados ni parámetros.
- **Ritmo:** cada día, entre 30 y 200. Lo que está mal se repite a los 14 días; lo que está bien, a los 27.
- **Espera:** 21 días antes de avisar, salvo la portada y las 7 con más clics. Se cuentan desde que se publicó la página o desde la última visita de Google, no desde que Brain la mira (2 ene 2027).
- **Dónde se ve:** una línea en Salud web, con la lista de las que no salen y su motivo.

### Tandas
1. Hecha en `feature/marca-d-search-console`: todo lo de arriba.
2. Canonical distinta: que una persona decida cuál manda.
3. Sitemaps y errores de resultados enriquecidos (ya se guardan; falta avisar).

Límite: una web de más de unas 5.000 páginas no da la vuelta en un mes. El resumen dice cuántas faltan por mirar.

## Tres preguntas
1. **¿Cumple el objetivo?** Sí: une lo que Google ve con un trabajo que Brain ya sabe hacer.
2. **¿Coste o riesgo oculto?** Webs con miles de páginas de etiquetas llenarían la lista: por eso solo páginas indexables del rastreo y del sitemap. Y el límite es de toda la propiedad: si la agencia usa otra herramienta con la misma cuenta, se comparte.
3. **¿Algo que ya tenemos?** El conector de Search Console (`inspectUrl`), los avisos, las técnicas y casi todas las habilidades.

## Sin verificar
- La lista de textos de `coverageState` y si cambian con el idioma: Google no los documenta. Los campos con valores fijos sí (`pageFetchState`, `robotsTxtState`, `indexingState`).
- Si el permiso actual (solo lectura) deja leer los sitemaps. Debería.
- Las webs de prueba no tienen Search Console conectado: se prueba en simulado y, en solo lectura, con clientes que ya lo tienen.
