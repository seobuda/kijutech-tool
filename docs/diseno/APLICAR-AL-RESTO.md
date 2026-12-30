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
| L13 | «Sin comprobar» es un estado: una palabra, gris y con su icono (círculo discontinuo) en toda la pantalla. El naranja queda para un aviso de verdad («nuestras descargas fallan»). | Salía en naranja en unos sitios y en gris en otros, y como «no comprobado» o «sin comprobar». | Insignias del hallazgo, Vigilancia de la cuenta, filtro de la Cartera | Tanda 2, 12 dic |
| L14 | La gravedad también por forma (triángulo, círculo con exclamación, «i»), no solo por color. | Rojo y naranja se confunden en pequeño y para quien no distingue colores. | Insignia del tipo de hallazgo | Tanda 2 |
| L15 | Si las filas ya son de una línea, una sola lista: un índice lateral con las mismas filas sobra. Lo útil del índice (avance del día, saltar al siguiente) se queda en una tira encima. | Dos columnas decían lo mismo. | Hoy → Por hacer (decisión de Enric) | Tanda 2 |
| L16 | Ayudas «(?)» de 40 palabras como mucho; errores de carga en una frase con qué hacer («No se pudo cargar. Recarga la página.»), sin «el resto de la página sigue». | Ayudas de 50 a 95 palabras; la frase de consuelo se repetía en cada tarjeta. | Hoy, Resumen y Cartera | Tanda 2 |
| L17 | Un bloque secundario largo nace plegado y dice en su título cuánto hay dentro («· 3 con novedades · 1 con riesgo de baja»). | El resumen semanal duplicaba la prosa de la Cartera. | Cartera: resumen de la semana | Tanda 2 |
| L18 | Una frase que crece con los datos (lista de nombres) se cambia por un recuento y, como mucho, cinco nombres «y N más», solo los que no se ven ya en otra parte. | Una frase de 78 palabras con todas las cuentas con riesgo. | Cartera: resumen de la semana | Tanda 2 |
| L19 | Navegar por preguntas del trabajo («¿qué hago hoy?», «¿por qué cambia?») y no por tipos de dato. Las secciones, **dentro de la columna global**; nunca en un menú lateral propio (regla de `CLAUDE.md`; corregida el 24 dic). | Había que saber en qué pestaña vivía cada cosa. | Todo Google Ads | Ads v2 (23 dic) |
| L20 | Cada aviso dice cuánto se fía Brain de él (Confirmado, Probable, Por comprobar), con sus pruebas. Lo dudoso va aparte y no suma como trabajo. | Las alarmas falsas se leían como hechos. | Mi día, Tarea, Qué hacer | Ads v2 (23 dic) |
| L21 | Una causa, una tarea: el mismo problema en varias cuentas se enseña una vez. | Se repetía cuenta por cuenta. | Mi día, Todas las cuentas | Ads v2 (23 dic) |
| L22 | Todos los contadores salen de la misma lista que pinta la pantalla. | El número del menú y el de la pantalla no coincidían. | Menú, Mi día, Cambios | Ads v2 (23 dic) |
| L23 | Lo que aún puede cambiar se enseña aparte, con la hora de su lectura, y nunca se suma ni se compara con lo cerrado. Mientras algo se descarga, se dice qué falta y qué se puede hacer entre tanto. | O se escondía («sin datos») o se leía como una caída. | Resumen de la cuenta, Mi día, Todas las cuentas | Datos frescos (24 dic) |
| L24 | Una sola columna izquierda y un solo tema para toda la plataforma. Un departamento se integra en la columna; no trae la suya. | Google Ads parecía otra herramienta y no dejaba elegir claro u oscuro. | Columna global, barra y pestañas de cuenta | Enric (24 dic) |
| L25 | Contraída, la columna enseña las secciones de cada espacio al pulsar su icono, y el botón de abrir está siempre. | En portátiles no había forma de llegar a las secciones. | Toda la plataforma | Enric (24 dic) |
| L26 | Un solo ancho y un solo margen por departamento, guardados en un sitio: la cabecera y todas sus pantallas comparten borde izquierdo y derecho. Lo que se lee más estrecho se pega al borde izquierdo, no se centra. | Al cambiar de pestaña el contenido saltaba: 22 archivos medían 1.400 px y la cabecera 1.240. | Todo Ads: `_ui/ancho.ts`, `Pantalla`, `PaginaAds` | Anchos (25 dic) |

## Pendiente en el resto de la herramienta

| Qué | Dónde | Lecciones | Estado |
|---|---|---|---|
| Cabeceras de tabla en MAYÚSCULAS (`.data-table thead th` en `app/globals.css`, una línea). Se ve en Operaciones → Gasto de IA, Salud, Encargos, Automatizaciones, Servidor; Rendimiento; Estrategia. | Pieza compartida | L6 | Pendiente: Enric decide cuándo (12 dic) |
| Pieza `KpiCard` (`components/ui/kpi.tsx`): rótulo en mayúsculas. Hoy no la usa ninguna pantalla. | Pieza compartida | L6 | Sin efecto visible; se corrige si se vuelve a usar |
| Portada de Equipo: departamentos en rejilla, personas en filas, actividad de 24 h con el trabajo automático. | Equipo | L2, L4, L5, L9 | Hecho 12 dic (rama `feature/equipo-ux`) |
| Ficha de persona: enlazar el usuario de la herramienta (antes solo en Operaciones → Fichas, rotulado «Mi panel»). | Equipo | L11 | Hecho 12 dic (rama `feature/equipo-ux`) |
| Medir con `revision-visual` cada sección principal (Inicio, Operaciones, SEO, Estrategia) y hacer su plan de recorte como el de Ads. | Todas | L12 | Pendiente |
| Explicaciones largas a la vista en cabeceras de página (`PageHeader description`). | Todas | L1, L3 | Pendiente |
| SEO de un proyecto: Resumen con tira de 5 cifras, «Ahora» (≤ 3 líneas por reglas), metodología en 7 fases siempre a la vista; navegación por momentos del trabajo; sin párrafo de cabecera. | SEO | L1, L2, L4, L5, L9 | Hecho 13 dic (rama `feature/seo-panel-metodologia`); quedan las sub-vistas con `PageHeader description` |
| Menú lateral plegado en móvil, para que el contenido sea lo primero que se ve. | Todas | L9 | Hecho en Ads (23 dic); pendiente en el resto |
| Una sospecha nunca se cuenta como hecho: confirmado, probable o por comprobar, con texto en condicional. | Todas las que avisan | L3 | Hecho en Ads (23 dic); pendiente en el resto |
| Días sin cerrar de Search Console y Analytics: enseñarlos aparte, con su fecha, en vez de callarlos o sumarlos. | SEO, Rendimiento del cliente | L23 | Pendiente |
| Pestañas que no caben: más juntas y, si aun así faltan, flechas fuera de la fila que se desactivan al llegar al final (`TabRowFrame` con `onMove`). | Demás filas de pestañas | L24 | Hecho en Ads (24 dic) y en SEO de un proyecto (26 dic, `components/ui/tab-row.tsx`); pendiente en el resto |
| Dos estilos de sub-vistas: pastillas antiguas (`sub-nav.tsx`: Salud web, Ficha local, Palabras, Mejoras) y `Vistas` (`components/ui/piezas.tsx`). | SEO de un proyecto | L26 | Pendiente (26 dic) |
| `components/ui/piezas.tsx` repite piezas de `ads/_ui/v2.tsx`: que Ads use las comunes. | Ads y SEO | L26 | Pendiente (26 dic) |
| Un texto largo que se corrige a mano se copia en el navegador mientras se escribe y se puede recuperar. | Todas las que editan textos | — | Hecho en Artículos de SEO (26 dic); pendiente en el resto |
| Lista y ficha de tareas comunes (`components/tareas/`): círculo con «Deshacer», checklist con porcentaje, ficha en ventana, al lado o completa. | Ads y Operaciones | — | Hecho en SEO (30 dic); el resto es T5 y lo decide Enric |
| Una tarea abierta desde Supervisión se cierra en la ficha del cliente, no vuelve a Supervisión. | SEO | — | Pendiente (30 dic) |
| `medir-pantalla.js` cuenta como prosa las celdas con etiqueta para lector de pantalla. | Skill `revision-visual` | — | Pendiente (30 dic) |
| SEO usa títulos de 30, 20 y 18 px en negrita, fuera de la escala de `diseno-visual`: decidir una escala común. | SEO y `components/ui/piezas.tsx` | — | Pendiente (28 dic) |
| Plegados sin flecha que diga que se abren. | SEO | — | Pendiente (30 dic) |
| Estrategia propuesta: 182 palabras de prosa, 86 sobre el pliegue. | SEO | — | Pendiente (30 dic) |
| Al pulsar «Ver N más», el foco debe quedar en la primera fila nueva. | Todas las listas | — | Pendiente (30 dic) |
| Cuando Brain cuelga un artículo de otra página, decir el motivo en «Por qué». | SEO, Contenidos → Páginas | — | Pendiente (30 dic) |
