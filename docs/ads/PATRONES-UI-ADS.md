# Patrones de interfaz · Google Ads

**Documento vivo.** Cómo se construyen las pantallas del módulo Google Ads: patrones aprobados, antipatrones y la lista de
control (UX Quality Gate). Creado el 1 dic 2026 (Product Architect, fase A) a partir de la auditoría
`docs/ads/AUDITORIA-UX-2026-12-01.md` (R4 §2 y §3) y del informe `docs/ads/INFORME-FASE1-PRODUCT-ARCHITECT.md` (§15).

## Gobierno de este documento

| | |
|---|---|
| **Es fuente de verdad de** | Cómo se construye: qué piezas usar, qué evitar y qué comprobar antes de fusionar |
| **Por encima** | `CLAUDE.md` (seguridad, Regla de UX mínima), el sistema de diseño (`app/globals.css`, `components/ui/`) y `ARQUITECTURA-INFORMACION-ADS.md` |
| **Lo actualiza** | Quien construye, cuando Enric o el auditor aprueban o rechazan un patrón. El agente `arquitecto-producto` y el `auditor-ux` proponen; no editan |
| **Cuándo** | Al aprobar o rechazar un patrón; cuando un mismo rechazo del auditor o una corrección de Enric se repite |
| **Registrar** | Fila nueva en §4 con identificador `PA-NN` (patrón) o `AP-NN` (antipatrón), fecha, motivo y quién aprobó. Si es objetivo, además, prueba en `tests/ads-ux-*.test.ts` |
| **Retirar** | No se borra: estado `retirado el AAAA-MM-DD` con motivo |

## 1. Patrones aprobados (los que ya funcionan)

| ID | Patrón | Dónde está | Por qué |
|---|---|---|---|
| PA-01 | Pestañas como enlaces con `aria-current`, sin estado de cliente | `_navigation/account-tabs.tsx` | Funcionan en servidor, se comparten y respetan «atrás» |
| PA-02 | Explicación plegable accesible (`Explain`, `<details>`) en vez de `title` | `explain.tsx` | Llega a teclado y táctil |
| PA-03 | Banda «SIMULADO» encima de lo simulado | 13 usos (`rounded-xl border bg-warning-soft`) | No mezclar simulado con real |
| PA-04 | Estado en la dirección: filtros, orden, periodo, vista, «Solo lo mío» | `cartera-table.tsx`, `datos/page.tsx`, `page.tsx` | Se comparte y sobrevive a «atrás» |
| PA-05 | Formato y vocabulario centralizados | `lib/ads/format.ts`, `lib/ads/glossary.ts`, `tests/ads-idioma.test.ts` | Un nombre por concepto, un formato por tipo de cifra |
| PA-06 | Cero frente a sin dato, y gris para lo no comprobado | `cplCell`, `checkedCount`, filas en gris de Cartera | Honestidad del dato |
| PA-07 | Mensaje de resultado junto al botón pulsado (`role="status"`) | `finding-card.tsx` | Se ve dónde se actuó |
| PA-08 | `loading.tsx` y `error.tsx` con «Reintentar» y registro central | `ads/error.tsx` | Ningún fallo deja la pantalla en blanco |
| PA-09 | Bandeja por urgencia con tope (5 decisiones + 3 «para que lo sepas», resto plegado) | `page.tsx` (Hoy) | Responde a «qué hago ahora» antes que a «qué cifras hay» |
| PA-10 | «Preparar» y «Confirmar» por la misma persona para lo que escribe en Google Ads | `write-plan.tsx` | Nada cambia fuera sin confirmación humana |
| PA-11 | Piezas de `components/ui/page.tsx` en toda pantalla (`PageHeader`, `Section`, `Badge`, `StatCard`, `EmptyState`) | 164 archivos de la app | Un solo producto |
| PA-13 | Estados de un día: hoy con «a las 11:20», abierto «sin cerrar», cerrado sin palabra. «Provisional» queda para objetivos y previsiones. Lo que no cuenta va sin coste por lead, comparación ni color, y un cero es «sin leads todavía» | `lib/ads/dias-frescos.ts`, `AunNoCuentan` (Resumen) | Una cifra a medias no se lee como un resultado |
| PA-15 | Un solo ancho de página: `Pantalla` o `PaginaAds`; `lectura` para leer y contestar, `dentro` si la página va montada en otra. Nunca `PageContainer` ni un `max-w` propio | `_ui/ancho.ts`, `_ui/pagina.tsx`, `_ui/v2.tsx` | Cabecera y contenido comparten bordes (`tests/ads-ux-anchos.test.ts`) |
| PA-14 | Secciones en la columna global; apartados de la cuenta en pestañas, bajo una barra con el nombre que abre «Cambiar de cuenta» | `components/app-shell/nav.ts`, `_navigation/` | La misma columna en toda la plataforma (AI-13) |

## 2. Antipatrones (lo que la auditoría encontró y no debe crecer)

| ID | Antipatrón | Evidencia (auditoría) | Qué hacer en su lugar | Vigilado por prueba |
|---|---|---|---|---|
| AP-01 | Dos estilos de cabecera de tabla; ninguna tabla usa `.data-table` | V1, V2 | `.data-table` o una pieza de tabla de la carpeta de Ads | No |
| AP-02 | Copias locales de `function Flash` | V3 (15 hoy) | Una pieza común del módulo (o `useFlash` de `components/ui/flash`) | **Sí: no crece** |
| AP-03 | Formateadores locales que esquivan `lib/ads/format.ts` | V4 | `lib/ads/format.ts` | **Sí: no crece** |
| AP-04 | Pestañas reimplementadas a mano | V5 (`datos/page.tsx`) | Reutilizar `view-tabs.tsx` (`useTabRow`, `TabRowFrame`) | No |
| AP-05 | Tres piezas de plegado distintas | V6 | `Explain` o una sola pieza de plegado | No |
| AP-06 | Semáforo de gravedad propio | V7 | Pendiente de decidir si se adopta `SeverityBadge` | No |
| AP-07 | `<select>` y `<input type="date">` con la cadena de clases copiada | V8 (40 y 17 veces) | Pieza propia en la carpeta de Ads | No |
| AP-08 | Confirmar lo irreversible con la ventana del navegador | P16 (33 usos en la auditoría; 31 desde la tanda 2 del piloto) | Confirmación propia sobre `components/ui/dialog` para lo irreversible | **Sí: no crece** |
| AP-09 | Explicación solo en `title` | P17 | `Explain` | **Sí: no crece** |
| AP-10 | Botones de cabecera que repiten pestañas o «Volver a…» | P11 | La navegación va en las pestañas | Pendiente del piloto (`it.todo`) |
| AP-11 | Colores fijos (hexadecimales o de la paleta de Tailwind) | Hoy, cero en Ads | Tokens de `app/globals.css` | **Sí: cero** |
| AP-12 | Claves internas en crudo en pantalla | P14 | Etiqueta del glosario | Pendiente del piloto (`it.todo`) |
| AP-13 | Dos tablas para la misma entidad en la misma cuenta | P6 | Una tabla; las demás enlazan | No |
| AP-14 | Columna de navegación, tema, paleta o letra propios del módulo | Ads v2 (23 dic) | Columna global y tokens de `app/globals.css` | **Sí: `tests/plataforma-una-columna.test.ts`** |

«No crece» = prueba de trinquete en `tests/ads-ux-patrones.test.ts`: fija el recuento de hoy y falla si sube. Al arreglar
casos, se baja el número en la misma rama.

## 3. Lista de control (UX Quality Gate)

Sin puntuación: cada punto **cumple**, **no cumple** o **no aplica**, con evidencia. La aplica la skill `auditoria-ux` (subagente `auditor-ux`) en cambios
medios y mayores; en los menores, quien construye. La Regla de UX mínima de `CLAUDE.md` va incluida (puntos 12-15).

| # | Comprobación | Cómo | Automática |
|---|---|---|---|
| 1 | Coherente con la arquitectura de información (la función está donde dice el mapa) | `tests/ads-ux-navegacion.test.ts` + auditor | Parte |
| 2 | Responde a una pregunta operativa escrita | Auditor contra los criterios | No |
| 3 | Sin duplicidades (paso 0 hecho) | Arquitecto y auditor | No |
| 4 | Jerarquía: un punto focal; bloques de primer nivel declarados (presupuesto de pantalla, §5) | Auditor; navegador | No |
| 5 | Navegación: migas con nombre, pestaña activa, una forma de volver | Prueba (parte pendiente del piloto) | Sí |
| 6 | Una acción principal; lo destructivo separado | Auditor | No |
| 7 | Contexto preservado: la cuenta se nombra en cada sub-pantalla; filtros en la dirección | Prueba (pendiente del piloto) | Sí |
| 8 | Reutilización: ningún formateador ni `Flash` local nuevo | `tests/ads-ux-patrones.test.ts` | Sí |
| 9 | Solo tokens; ningún color fijo | `tests/ads-ux-patrones.test.ts` | Sí |
| 10 | Accesibilidad de código: `scope`, `aria-*`, ninguna explicación solo en `title` | Prueba (parte) + auditor | Parte |
| 11 | Accesibilidad en pantalla: contraste, foco, teclado | Navegador | No |
| 12-14 | Estados de carga, vacío y error | Prueba (existen) + navegador (se ven bien) | Parte |
| 15 | Casos límite: sin datos, no comprobado, simulado, lector | Auditor; pruebas existentes | Parte |
| 16 | Responsive (1440, 1024, 768, 390 px) | Navegador | No |
| 17 | Integridad funcional | `pnpm test` | Sí |
| 18 | Seguridad y permisos | `revisor-codigo` y `tests/seguridad.test.ts` | Sí |
| 19 | Sin regresiones fuera de Ads | Batería completa y `git diff --stat main...HEAD` | Sí |
| 20 | Validación en navegador real (o declarado lo que no se vio) | skill `revision-visual` | No |
| 21 | Documentación al día: `ESTADO.md`, mapa, estos tres documentos | Cierre de paso | Parte |
| 22 | Contenido: ≤ 150 palabras de prosa por vista, ≤ 60 sobre el pliegue, ninguna frase ≥ 25 palabras, nada repetido, lo didáctico plegado (skill `contenido-interfaz`) | `revision-visual` (medición) + auditor | Parte |
| 23 | Jerarquía visual: ≤ 4 tamaños de la escala, ningún `text-[Npx]` nuevo, sin mayúsculas decorativas, frases en letra ≤ 12 px ≤ 40 palabras, punto focal visible con desenfoque (skill `diseno-visual`) | `revision-visual` + auditor | Parte |
| 24 | Sustracción: el diseño dice qué se quita (o por qué no sobra nada) | Arquitecto y auditor | No |
| 25 | Prueba de los 5 segundos sobre la captura: qué pantalla es, qué pide atención, qué se pulsa primero | `revision-visual` | No |
| 26 | Una sola columna izquierda, idéntica a la de Inicio, y pantalla legible en claro y en oscuro | Prueba, `revision-visual` y auditor | Parte |

**Una preferencia estética nunca bloquea.** Pasarse de un presupuesto medible de los puntos 22-23 no es estética: es
clase D.

## 4. Registro de patrones

| ID | Fecha | Cambio | Motivo | Aprobó | Estado |
|---|---|---|---|---|---|
| PA-01…PA-11, AP-01…AP-13 | 2026-12-01 | Alta inicial desde la auditoría R4 | Recoger lo que ya funciona y lo que no debe crecer | Enric (decisión 4: tres documentos) | vigente |
| PA-PRES-01, AP-PRES-01 | 2026-12-01 | Presupuesto de pantalla (§5), del piloto de estructura (diseño v2 de Fable, auditoría de Opus) | Demasiadas secciones apiladas en Hoy y en la ficha (observación de Enric del 1 dic) | pendiente de Enric (el recuento informa y no bloquea) | propuesto |
| PA-12 | 2026-12-10 | Tabla ancha con scroll propio: la Cartera (`cartera-table.tsx`) limita su recuadro a `max-h-[65dvh]` (cabe con la cabecera de la sección y los filtros a 768 px de alto, según el auditor) con `overflow-auto`, así que la barra horizontal queda siempre al pie del recuadro visible. Sin cabecera fija y sin mover columnas | El auditor de UX vio que la barra quedaba bajo la última fila y costaba llegar a «Próxima». Descartado mover «Próxima» a la izquierda (rompe los grupos «Cifras del periodo» / «Estado de hoy» de la cabecera) y la cabecera fija (cambio de diseño aparte, H-02 del juez). Coste: un scroll dentro de otro; con pocas cuentas no aparece | Enric (tanda 2, aprobada el 10 dic) | vigente, sin validar en navegador |
| PA-13 | 2026-12-24 | Vocabulario único para los días que aún no cuentan (AI-12) | Había cuatro palabras («provisional», «prov.», «inmaduro», «completo») para lo mismo | Plan de datos frescos (versión 2) | en la rama, sin validar en navegador |
| PA-CONT-01, PA-VIS-01 | 2026-12-12 | Presupuesto de prosa por vista y escala visual (puntos 22-25 de la lista de control); persona por defecto: gestora experta | Eury y Enric ven Ads «agobiante, demasiado texto»; medido: Hoy 2.639 palabras, Resumen 2.884 y 10 pantallas de alto, Cartera con 60 % en letra de 12 px | Decisión de Claude con protocolo y auditoría de Fable (pendiente de revisión de Enric) | vigente: el objetivo **informa** hasta calibrarlo con Eury; **bloquea empeorar** una vista frente a su línea base (trinquete). Trinquetes estáticos en `tests/ads-ux-patrones.test.ts` desde la tanda 2 (ayudas ≤ 40 palabras, `text-[Npx]`, mayúsculas, «eso no es», códigos en crudo); el recuento de prosa pintada por vista sigue pendiente |
| PA-PRES-01 (excepción) | 2026-12-04 | El Resumen de la cuenta (`estado`) pasa a ser un panel denso de tarjetas; excepción escrita en §5 | Pedido de Enric: acercarlo al panel de la herramienta de referencia | Enric | vigente |
| PA-15 | 2026-12-25 | Un solo ancho de página en Ads (1.240 px) | Había tres (1.240, 1.400 y 1.020) y el contenido no quedaba alineado con la cabecera | Pedido de Enric; el valor y las piezas, Claude | medido en navegador con datos inventados |
| PA-14, AP-14 | 2026-12-24 | Una sola columna y un solo tema | Regla de Enric para toda la plataforma | Enric | vigente |

## 5. Presupuesto de pantalla (regla del piloto, 1 dic 2026)

**Patrón PA-PRES-01 · Una vista, una pregunta, cinco bloques.** Aprobado por: pendiente de Enric (piloto).
La regla completa está en `.claude/skills/arquitecto-producto/referencia/principios.md` («Presupuesto de pantalla»).
Resumen: cada vista declara su pregunta; presupuesto de 5 bloques de primer nivel; no se cumple agrupando; se declara la
altura además del recuento; bloque principal antes de 450 px; 4 cifras destacadas; 3 filas de pestañas; sin índices de
anclas; estado en la dirección; nada accionable escondido sin recuento.

**Cómo se comprueba.** `tests/ads-ux-vistas.test.ts` pinta cada vista con los tres roles y cuenta bloques, bloques
anidados y encabezados. Hasta calibrarlo en navegador, el recuento **informa y no bloquea**; sí bloquean: bloque dentro
de bloque, vista sin pregunta, índice de anclas y vista que falla al pintarse.

**Vistas y recuento vigente**

| Pantalla | Vista (`?vista=`) | Pregunta | Bloques |
|---|---|---|---|
| Hoy | `hacer` (por defecto) | ¿Qué tengo que hacer hoy, y en qué orden? | ≤ 5 |
| Hoy | `espera` | ¿Qué está parado esperando a otros o a que se confirme? | 2 |
| Hoy | `actividad` | ¿Qué ha pasado en las cuentas sin que yo lo pidiera? | 2 |
| Hoy | `tecnico` (admin) | ¿Están funcionando nuestras descargas? | 2 |
| Cuenta · Resumen | `estado` (por defecto) | ¿Cómo está esta cuenta y qué tengo que hacer en ella ahora? | 4, más la parte de arriba y el panel de 13 tarjetas (panel denso: excepción del 4 dic, abajo) |
| Cuenta · Resumen | `revision` | Hoy toca la revisión: ¿qué repaso, en orden, y cómo la cierro? | 5 |
| Cuenta · Datos | `dias`, `campanas`, `conversiones`, `horas` | (las que ya tiene) | ≤ 4 |
| Cuenta · Términos | `lote` (por defecto) | ¿Qué búsquedas excluyo esta semana y cómo llegan a Google Ads? | 4 (sin lote: 1) |
| Cuenta · Términos | `explorar` | ¿Qué patrones hay en las búsquedas que la regla no propone? | 1 |
| Cuenta · Términos | `listas` | ¿Qué sabe la herramienta de esta cuenta y de cuándo es el lote? | 2 |
| Cuenta · Mes e informe | `cierre` (por defecto) | ¿Cómo cerró el mes frente a lo pactado y qué presupuesto propongo? | 3 |
| Cuenta · Mes e informe | `informe` | ¿Qué le cuento al cliente y en qué me apoyo? | 4 |
| Cuenta · Planificación | `margen` (por defecto) | ¿Dónde hay margen y se puede escalar? | 5 |
| Cuenta · Planificación | `dinero` | ¿Dónde se va el dinero sin resultado y qué anuncios flojean? | 2 |
| Cuenta · Planificación | `cliente` | ¿Qué le argumento al cliente y qué espero de terceros? | 2 |
| Cuenta · Planificación | `resultados` | ¿Funcionó lo que aplicamos? | 2 |
| Cuenta · Planificación | `ajustes` | ¿Qué sabe la herramienta de esta cuenta y se descargó todo? | 2 |

Tanda 2 (3 dic 2026): Términos pasa de 7 bloques a 4 · 1 · 2; Mes, de 7 a 3 · 4 (y de 7 cifras destacadas a 4 + 3);
Planificación, de 14 a 5 · 2 · 2 · 2 · 2, con la «Revisión de planificación» como barra común (no es bloque). No se quitó
ninguna pieza ni ninguna acción. **Sin validar en navegador**: en `margen` las propuestas empiezan bajo cifras y semáforo
(hipótesis: bloque principal antes de 450 px; si no cumple, `sec-margen` sube encima del semáforo), y cinco pestañas de
vista a 390 px.

**Excepciones escritas**

| Vista | Qué | Por qué | Revisar |
|---|---|---|---|
| Cuenta · `revision` | 5 bloques que contienen 12-15 sub-apartados con título (puntos 1, 2 y 3 en fila; el de la auditoría; el del margen; 5-6 señales de «Después del clic»; puntos 6 y 7) y hasta 6 plegados medidos en las cuentas simuladas (evidencia: «Línea de tiempo de cambios» en 1-3 y «Visibilidad» en 5, con hasta 3 plegados más dentro de la visibilidad; en el cierre: «Avisar al cliente» y «Revisiones anteriores»; la auditoría completa añade los suyos cuando hay tandas). Recuento real: lo imprime `tests/ads-ux-vistas.test.ts` por bloque | Es el guion de revisión: se recorre entero y en orden cada 7-30 días, no en el día a día. El recuento de 5 no refleja su longitud: su altura real se mide (N2) y se enseña a Enric y a Eury | Tras verla Eury. Si pide partirla: «Repaso (1-5)» y «Cierre (6-7)» |
| Cuenta · `estado` (Resumen), panel de la cuenta | Panel denso: «En pocas palabras» y «Vigilancia», tira de 8 cifras, «Día a día» y, debajo, 13 tarjetas en dos columnas con 4 rótulos («Dónde se va el dinero», «Qué ha cambiado», «Por dispositivo y red», «Salud de la cuenta»), antes de los bloques de siempre (cifras y acuerdo, hallazgos, campañas). Supera el presupuesto de 5 bloques y de 4 cifras destacadas | **Decisión expresa de Enric (4 dic 2026)**, tras el segundo recorrido de la herramienta de referencia (`REFERENCIA-PANEL-2026-12-04.md`): la pregunta sigue siendo una («¿cómo está esta cuenta?») y cada tarjeta es una pieza de la respuesta, con su ayuda y un enlace a su pantalla de detalle. La regla «una vista, una pregunta» no cambia en Revisión, Términos, Mes ni Planificación. Las tarjetas no llevan acciones (solo enlazan) y, si una falla al cargar, las demás se pintan | Cuando Enric y Eury lo vean en navegador: altura real, orden de las tarjetas y si alguna sobra |
| Cuenta · `estado`, bloque «Hallazgos abiertos» | 2 plegados («Casos de oro», «Cerrados en 30 días») | Ya existían; son dos listas distintas | Al hacer el piloto del hallazgo |
| Cartera, Leads, Aprendizaje, Ajustes, Hallazgo | Sin medir | Fuera del piloto | Al extender la regla |

**Antipatrón AP-PRES-01.** Cumplir el recuento metiendo varias secciones con título dentro de un bloque, o poniendo un
índice de anclas para navegar una página larga.

## 6. Candidatos a evaluar (benchmark R3, no aprobados)

Acción en lote sobre hallazgos reversibles; atajos de teclado en la bandeja; histórico por hallazgo; volver con el filtro
intacto desde el detalle; agrupar avisos iguales de varias cuentas (ya existe en el diagnóstico como «causa común»). Cada
uno entra solo con una pregunta operativa detrás y pasando por `/arquitecto-producto planificar`.

**No copiar** (R3 y el informe): árboles de reglas de reparto, rotación de asignación, paneles personalizables, una nota
única de 0 a 100.
