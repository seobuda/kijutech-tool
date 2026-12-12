# Fuentes de la skill diseno-visual

Leídas el 12 dic 2026 por un subagente (Fable 5.2). Ideas reescritas, nada copiado. Investigación completa:
`docs/diseno/INVESTIGACION-SKILLS-DISENO-2026-12-12.md`. [NV] = no verificado en la fuente original.

| Regla | De dónde sale |
|---|---|
| Tres tamaños y tres contrastes como máximo; jerarquía por proximidad | NN/g, visual hierarchy |
| Cuerpo de tabla 14 px, cabecera 14 px semibold, filas 24/32/40/48/64 px | IBM Carbon, data table style |
| Escala de espaciado base 8 con medios pasos; 0-8 px dentro, 12-24 entre elementos, 32+ entre secciones | Atlassian Design, spacing |
| Modo compacto solo en vistas de datos y en toda la app; ayudas con espaciado cómodo | AWS Cloudscape, content density |
| Cromo neutro, color con significado; temas con pocas variables | Linear, «How we redesigned the Linear UI» |
| Paleta fija de grises y acentos semánticos | Refactoring UI, building your color palette (vista previa) [NV el libro] |
| Semántica estable de colores; nunca solo color; sin indicador si no hay acción | IBM Carbon, status indicator pattern |
| No codificar magnitud con color; longitud antes que área; evitar donuts y medidores | NN/g, dashboards y atributos preatentivos |
| Números a la derecha, unidades en la cabecera, totales | Shopify Polaris, data table |
| `tabular-nums`; enlaces reales; estado en la URL | Vercel Web Interface Guidelines |
| Anatomía de tarjeta de cifra (etiqueta, cifra, delta, referencia, sparkline) | Carbon (differential indicator) y guías de BI [NV en un sistema de diseño mayor] |
| Proporción de tinta de dato, 13 errores de paneles | Stephen Few y Tufte vía la skill `d7mtg/dashboard-design` [NV en el original] |
| Plan con boceto ASCII antes del código; quitar un elemento antes de terminar | Skill `frontend-design` de Anthropic (github.com/anthropics/skills) |
| Escala tipográfica concreta de este proyecto (24 / 15-14 / 14 / 12 px) y tope del 25 % en letra pequeña | **Nuestro**, sobre las piezas existentes (`PageHeader`, `Section`) y las medidas del 12 dic |
