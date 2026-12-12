# Lo aprendido en Google Ads, para aplicarlo al resto de la herramienta

**Documento vivo.** Pedido de Enric (12 dic 2026): todo lo que se mejora en la sección de Google Ads queda apuntado aquí
para aplicarlo después al resto (Operaciones, Equipo, SEO, Estrategia, Rendimiento, Agentes, Sistema).

**Regla:** cada cambio de diseño o de texto en Ads que valga para otras pantallas añade aquí una fila en «Lecciones» (qué,
por qué, cómo se ve en Ads) y, si afecta a una pieza compartida, una fila en «Pendiente en el resto». Lo recuerdan
`.claude/rules/ads-ui.md` y las skills `contenido-interfaz` y `diseno-visual`. Al aplicar una lección en otra sección, se
marca su fila de «Pendiente» como hecha con la fecha y el commit.

## Lecciones

| # | Lección | Por qué | Dónde se ve en Ads | Origen |
|---|---|---|---|---|
| L1 | La lectora es experta: la explicación genérica de cada tipo de cosa va plegada («Cómo se resuelve», «(?)»); a la vista, solo el dato del caso. | Seis tarjetas repetían seis veces la misma receta. | Hallazgo: `finding-card.tsx` | Tanda 1, 12 dic |
| L2 | Las listas largas nacen en filas de una línea, con la primera (la más urgente) abierta y «Desplegar todas». | Hoy medía 7 pantallas de alto; ahora 4. | Hoy: Urgente, Vencido, Por decidir | Tanda 1 |
| L3 | La honestidad del dato se dice una vez, donde aplica, y con estado visual (insignia o color), no con frases repetidas en cada pieza. | «Eso no es "todo bien"» aparecía en cinco sitios. | Franja de Hoy; `freshnessLine` del Resumen | Tanda 1 |
| L4 | Una línea común arriba en vez de notas al pie de cada tarjeta (frescura, periodo, cobertura). | Cinco notas iguales al pie de cinco tarjetas. | Resumen de la cuenta | Tanda 1 |
| L5 | Escala tipográfica de cuatro tamaños: 24 px cifra o título de página, 15 px título de bloque, 14 px texto, 12 px meta. Nada de 10, 11, 13, 16, 18 o 26 px. | Nueve tamaños distintos aplanaban la jerarquía. | Todo Ads | Skill `diseno-visual` |
| L6 | Sin rótulos en MAYÚSCULAS: en 12 px se leen más despacio y parecen iguales. | 15 rótulos en mayúsculas en el Resumen; ahora 0. | Todo Ads | Tanda 1 |
| L7 | Ningún código interno o de Google en crudo (`FORECASTING_SET_TARGET_CPA`): se traduce o se suma en «otros». | Constantes en inglés en pantalla. | Recomendaciones del Resumen | Tanda 1 |
| L8 | En celdas de tabla, solo la excepción a la vista; el resto, en un plegable «detalle». | Cuatro líneas grises bajo cada cifra de la Cartera. | Cartera: ritmo del mes | Tanda 1 |
| L9 | Nada de tarjeta dentro de tarjeta: dentro de un bloque, filas con `divide-y`. | Ruido de bordes; más alto. | (Auditoría U17, pendiente en Ads) | Auditoría 12 dic |
| L10 | Un mismo índice o enlace no se repite (índice lateral + «Ir a:» + tarjeta de bandas). | Tres índices de lo mismo antes de la primera fila. | Hoy: fuera «Ir a:» | Auditoría U10 |
| L11 | Un aviso que obliga a arreglar algo enlaza al sitio donde se arregla («sin usuario · enlazar»). | Eury salía «sin usuario» y no había dónde pulsar. | Ajustes de Ads → Avisos | 12 dic, Enric |
| L12 | Medir antes y después con `revision-visual` (palabras de prosa, letra pequeña, pantallas de alto, repetidos) en vez de opinar. | La queja era «agobia»; la medida dice cuánto y dónde. | Medidas en `docs/sessions/2026-12-12-03-*` | Skill `revision-visual` |

## Pendiente en el resto de la herramienta

| Qué | Dónde | Lecciones | Estado |
|---|---|---|---|
| Cabeceras de tabla en MAYÚSCULAS (`.data-table thead th` en `app/globals.css`, una línea). Se ve en Operaciones → Gasto de IA, Salud, Encargos, Automatizaciones, Servidor; Rendimiento; Estrategia. | Pieza compartida | L6 | Pendiente: Enric decide cuándo (12 dic) |
| Pieza `KpiCard` (`components/ui/kpi.tsx`): rótulo en mayúsculas. Hoy no la usa ninguna pantalla. | Pieza compartida | L6 | Sin efecto visible; se corrige si se vuelve a usar |
| Portada de Equipo: departamentos en rejilla, personas en filas, actividad de 24 h con el trabajo automático. | Equipo | L2, L4, L5, L9 | Hecho 12 dic (rama `feature/equipo-ux`) |
| Ficha de persona: enlazar el usuario de la herramienta (antes solo en Operaciones → Fichas, rotulado «Mi panel»). | Equipo | L11 | Hecho 12 dic (rama `feature/equipo-ux`) |
| Medir con `revision-visual` cada sección principal (Inicio, Operaciones, SEO, Estrategia) y hacer su plan de recorte como el de Ads. | Todas | L12 | Pendiente |
| Explicaciones largas a la vista en cabeceras de página (`PageHeader description`). | Todas | L1, L3 | Pendiente |
