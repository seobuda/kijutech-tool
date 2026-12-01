# Product Architect · piloto de estructura de Hoy y de la ficha de cuenta (Google Ads), tanda 1 y su cierre
**Fecha:** 2026-12-01  
**Rama:** feature/ads-arquitecto-producto  
**Commit:** f71ae369

Ejecutor: Claude Opus 5.5, siguiendo el diseño v2 de Fable 5.2 (`PILOTO-DISENO-ESTRUCTURA-v2.md`, tras la auditoría de Opus
`AUDITORIA-OPUS-PILOTO.md`; los dos en el proyecto de Claude, no en el repo). Se han hecho los commits 1 a 9 del plan (§4.3)
y, tras la supervisión de Fable (`SUPERVISION-FABLE-PILOTO.md`, con el auditor de UX y el revisor de código), sus 12
arreglos más dos condicionales y el cierre de la tanda 1 (`ARQUITECTURA-INFORMACION-ADS.md`, `docs/ESTADO.md` §6.92). **No se
ha hecho la tanda 2.** Nada fusionado, subido ni desplegado (decisión 10). **Nada se ha validado en navegador** (ver el
apartado «Sin validar en navegador»).

## Qué se construyó

Commits: `a9fc1027` (1) · `bd739e15` (2) · `d7b1975e` (3) · `aa2b8a82` (4) · `b7b9d96e` (5) · `819e3e7b` (6) · `98e3194a` (7) ·
`655627ee` (8) · `77fd6e78` (9) · `58131f14` (documento) · arreglos de la supervisión `a1b21924` (Hoy), `f71ae369` (cuenta),
`6b55b16b` (excepciones y regla) · cierre `579430ff` (`ARQUITECTURA-INFORMACION-ADS.md` y `docs/ESTADO.md`).

**Quién hizo qué:** diseño v1 y v2, Claude Fable 5.2 (la v2 tras la auditoría independiente de Opus 5.5); construcción y
arreglos, Opus 5.5; revisor de código («aprobar»); auditor de UX («aprobar con cambios»); supervisión, Fable 5.2.

**Arreglos de la supervisión (todos hechos):**
- F1: `responseDestination` (pura, en `lib/ads/hoy-cartera.ts`, probada): el aviso tras responder dice «Descartado: no se
  volverá a avisar de esta causa. Queda en “Cerrados” de la ficha de la cuenta» (sin «Ver», con «Deshacer») para «el
  cliente lo quiere» y «no es un problema»; el resto, «Ahora está en En espera · Ver · Deshacer».
- F2: el aviso es `sticky top-16 z-20` y opaco.
- F3: Técnico se titula «Cuentas sin vigilar (N)» con el mismo N de la pestaña y del titular (`technicalAccountCount`) y,
  si difiere del nº de tarjetas, «M descargas caídas en N cuentas». En la prueba de recuentos.
- F4: `AccountCrumb` refresca la cabecera una vez al cambiar de sub-pestaña si tiene más de 10 minutos (sin temporizadores).
- F5: `accountHeaderView` en dos pasos; si falla el estado, la cabecera pinta nombre, número y «Simulada» con «No se pudo
  cargar el estado de la cuenta». Caso nuevo en `tests/ads-ux-vistas.test.ts` (estado que falla a propósito).
- F6: `MEASUREMENT_TITLE` en `lib/ads/glossary.ts`, usado en Estado y en el punto 1 de Revisión («No comprobada»).
- F7: en la tira de Datos, nombres enteros con «(Búsqueda)» y «Sale en (cuota de impresiones, Búsqueda)»; las abreviaturas
  quedan en la cabecera de la tabla.
- F8: la fila compacta enseña «sin comprobar» y «tarea propuesta». F9: la gravedad en texto oculto en la insignia.
- F10: el enlace a la tarea conserva `mio` y `detalle` y, fuera de «Por hacer», acaba en «→ Por hacer».
- F11: un identificador mal formado en `cuentas/[accountId]/page.tsx` da «no encontrada».
- F12: prueba que ata `TAB_LABEL` (`account-crumb.tsx`) a las etiquetas y rutas de `ads-tabs.tsx`.
- F13 (el dato estaba): «Línea de tiempo de cambios (N en 30 días)» (la lista trae los últimos 60: si los 60 caen dentro,
  «60 o más») y «Visibilidad (N campañas)».
- F14 (se daba): en una simulada con acuerdo de muestra (`SIM_AGREEMENTS`), Estado dice «Acuerdo: de muestra (simulado) ·
  Ver el acuerdo →» en vez de «Sin objetivo» con el botón de objetivo provisional.
- §4: excepciones de `revision` y del bloque «Hallazgos abiertos» de `estado` en `PATRONES-UI-ADS.md` §5, cuadradas con lo
  que imprime la prueba (que ahora da, por bloque, sub-apartados `h3` y plegados a cualquier profundidad). Regla 4 de
  `principios.md` con la frase de los sub-apartados; regla 6, con «24 por línea condicional del titular».
- **No se tocó** (decisión de la supervisión): tareas pedidas en las 4 vistas; `hoyTabCounts` sin `canApprove`; acuerdo sin
  `scriptView`; enlace «Leads del cliente» para lectores; comparación de las 7 cifras tras un clic; pestañas a 390 px y
  foco al desplegar (a la validación).

**Nuevos**
- `lib/ads/vistas.ts`: vistas de Hoy y del Resumen con su pregunta, `parseVista` (valor desconocido o `tecnico` sin ser
  admin → vista por defecto), `hoyHref` (arrastra `mio` y `detalle`), `resumenHref`, `LEGACY_ANCHORS` (las 11 anclas antiguas).
- `lib/ads/account-header.ts` (`server-only`): `accountHeaderView` para la cabecera persistente de la cuenta.
- `ADS/view-tabs.tsx` (cliente): pestañas de vista con enlaces reales, `scroll={false}`, transición con `aria-busy`,
  `aria-current="true"`, recuento en el nombre del enlace, icono en el tono de aviso, `scrollIntoView` de la activa.
- `ADS/fold.tsx` (plegado con `summary` obligatorio y `data-plegado`), `ADS/block.tsx` (`data-bloque`; sustituye a `Band` y `Anchor`).
- `ADS/hoy-views.tsx`: `HacerView`, `EsperaView`, `ActividadView`, `TecnicoView` (presentación pura) y la constante `DECIDIR_COMPACTO`.
- `ADS/moved-notice.tsx`: aviso tras responder un hallazgo, con «Ver» (En espera) y «Deshacer» (`reopenAdsFindingAction`).
- `CTA/account-header.tsx` (`AccountHeader` de servidor, `AccountHeaderView` puro, esqueleto) y `CTA/account-crumb.tsx` (cliente).
- `CTA/estado-view.tsx` y `CTA/revision-view.tsx`: las dos vistas del Resumen (presentación pura).
- `tests/ads-ux-vistas.test.ts`: CA1, CA3, CA4, CA5 (informa), CA9, CA10, CA11.

**Modificados**
- `components/app-shell/nav.ts`: los 7 nombres de miga (decisión 8). Único cambio compartido.
- `lib/ads/views.ts`: `accountViewsCached` y `portfolioForAccount` con `cache()` de React; `accountDetail` los usa solo sin `now`.
- `lib/ads/hoy-cartera.ts`: `HACER_BANDS`, `ESPERA_BANDS`, `hoyTabCounts` (pura). `todayHeadline` y `todayCounts` sin tocar.
- `ADS/page.tsx` (Hoy): cuatro vistas, titular de cuatro líneas, «Ir a» bajo las pestañas, vacío con el total de «Por hacer».
- `ADS/finding-card.tsx`: `compact` (fila que se despliega en el sitio) y evento `ads:hallazgo-respondido`.
- `CTA/layout.tsx` (guard, `<Suspense>` con la cabecera), `CTA/loading.tsx`, `CTA/page.tsx` (dos vistas, datos por vista),
  `CTA/account-actions.tsx` (`OpenFoldOnHash` con vista; formato común), `CTA/review-script.tsx` (enlace a hallazgos con
  `resumenHref`; fuera los botones que repetían pestañas).
- Sub-pantallas `datos`, `terminos`, `planificacion`, `mes`, `acuerdo`: sin `PageHeader`, «Volver» ni SIMULADO genérico;
  `h2` oculto; acciones en una barra. Datos: barra de periodo y 4 cifras + tira de 7. Planificación y `plan-section.tsx`:
  formato común (P14).
- `ADS/cartera/cartera-table.tsx`: la revisión vencida enlaza a la vista Revisión. `ADS/hallazgos/[findingId]/page.tsx`: «Ficha de la cuenta».
- Pruebas: `ads-ux-navegacion` (migas, CA6, P1, P11), `ads-ux-patrones` (P14, trinquete de formateadores 25 → 12, regla
  escrita), `ads-ficha` (estructura por vista, CA7 en la cabecera), `ads-hoy-cartera` (`hoyTabCounts`), `ads-carga` (CA14).
- `.claude/skills/arquitecto-producto/referencia/principios.md` y `docs/ads/PATRONES-UI-ADS.md` §5 y §4: textos de la regla
  (§2.2 y §2.3 del diseño v2, literales). `SKILL.md`: «`revisar` lo ejecuta la sesión principal». `docs/ads/INFORME-FASE1-PRODUCT-ARCHITECT.md`
  criterio 24.4: admite `docs/ESTADO.md` y `docs/sessions/**`.

**Qué cambió por pantalla**
- **Hoy:** cuatro vistas (Por hacer · En espera · Actividad · Técnico solo admin) con recuento en la pestaña. El titular
  sale en las cuatro con 4 líneas como mucho: texto, frescura + aviso de sombra, «Pendiente aparte» (cuentas sin vigilar →
  Técnico, diagnóstico también con caídas ya puntuadas, acceso de lectura) y cobertura plegada. En «Por hacer», «Por decidir»
  en filas compactas (variante B) con «Desplegar todas»; Urgente y Vencido enteras. La descripción de la cabecera se quita y
  `SAFETY_NOTE` pasa a la primera línea de «Palabras de esta pantalla».
- **Cuenta (las seis pestañas):** cabecera persistente (nombre `h1`, número copiable, nivel, Simulada, «Abrir Google Ads»
  salvo simuladas, cliente, leads, frescura, próxima revisión, «Sin comprobar»). Última miga «{cuenta} · {pestaña}».
- **Resumen:** de 12 bloques + índice de 11 anclas a «Estado» (4 bloques) y «Revisión» (5 bloques, 2 plegados de evidencia
  declarados). El acuerdo pasa a una línea.
- **Datos:** el periodo es una barra con el texto siempre visible y el formulario plegado; 4 cifras destacadas y 7 secundarias.

**Recuento real que imprime la prueba (cuentas simuladas, admin):** `revision` 5 bloques: `guion` 3 sub-apartados y 1
plegado; `dinero` 1 y 0 (la auditoría completa añade los suyos cuando hay tandas); `margen` 1 y 2-4 (visibilidad y lo que va
dentro); `despues-del-clic` 5-6 y 0; `cierre` 2 y 0-1. `estado` 4 bloques (los `h3` de «Hallazgos» son los títulos de las
tarjetas). Hoy peor caso: `hacer` 4 bloques (5 con tareas), `espera` 2, `actividad` 2, `tecnico` 2.

**Mapa Visual:** no cambia (solo presentación; ninguna automatización, tarea, prompt ni tabla nueva).
`node scripts/check-architecture-map.js` pasa (22 automatizaciones, 20 tareas, 7 prompts, 43 tablas, 116 pasos en 16 mapas).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
1. **N2 «antes» estimado, no medido.** No había ningún navegador conectado (`list_connected_browsers` vacío) y la app local
   no se arranca (comparte el bot). Apunté la medida antes de tocar Hoy, calculada con las clases de Tailwind (tabla abajo).
2. **`AccountCrumb` en archivo propio** (`account-crumb.tsx`): el diseño lo pone en `account-header.tsx`, pero es de cliente y
   la cabecera es de servidor; `'use client'` es por archivo.
3. **Las tareas por aprobar se piden en las cuatro vistas de Hoy** (el diseño, §3.2.11, las pedía solo en «Por hacer»): si
   no, el titular y el recuento de «Por hacer» cambiarían al cambiar de vista. Es una consulta pequeña. *A reevaluar por Fable.*
4. **`hoyTabCounts` sin `canApprove`**: el recuento es la suma de las bandas que se pintan (CA2), y la banda de tareas se
   pinta también para quien no puede aprobar («esperando aprobación»). Con `mio`, las tareas no cuentan. *A reevaluar por Fable*
   si prefiere que el número solo cuente lo que es pendiente de quien mira (como hace el tono del titular).
5. **Línea del acuerdo en «Estado» sin `scriptView`** (pregunta abierta del diseño, §3.5): sale de `d.goal` (tipo, versión,
   desde, CPL máximo, presupuesto) más `reviewTriggers` con `listCloses` (una consulta). Se pierden la calidad del dato, quién
   lo pactó y el acuerdo de muestra de las cuentas simuladas (siguen en la pestaña Acuerdo y en Revisión).
6. **Peor caso de Hoy en la prueba**: el simulado da pocos hallazgos de madrugada; la prueba añade un peor caso con copias de
   sus hallazgos reales (2 + 2 + 5 + 3 + 6 + 3 + 3 + 3 + 1) además del simulado tal cual y de una cuenta vacía.
7. **CA3 sin plan B**: Vitest transforma los `.tsx` con la configuración actual; no se tocó `vitest.config.ts` ni `lib/operaciones/sim`.
8. **Excepción del trinquete P14 en `cuentas/[accountId]`**: `datos-ui.tsx` conserva dos `toFixed` porque son coordenadas
   del trazo SVG, no cifras que se lean.
9. **Datos:** la etiqueta «Personalizado» es una insignia (no un enlace) y los periodos rápidos llevan `aria-current="true"`
   (un filtro, no una pestaña de página).

## Medidas (CA14 medido; alturas ESTIMADAS)

**Carga, con 25 cuentas simuladas** (`tests/ads-carga.test.ts`, mediana de 3, base de datos local; fuera de una petición de
Next `cache()` no guarda, así que la cabecera se mide sola): ficha completa (`accountDetail`) 29 ms; cabecera 23 ms; datos de
la vista Estado 50 ms; datos de la ficha entera de antes (= vista Revisión) 60 ms; Hoy 22 ms; Cartera 63 ms.

**Alturas (sin navegador: ESTIMADAS con las clases de Tailwind, a 1280-1440 de ancho; N2 y N3 quedan para la parada)**

| Vista | Antes | Después, variante B (construida) | Después, variante A |
|---|---|---|---|
| Hoy, peor caso | ≈ 6.000 px (Fable) / ≈ 6.700 px (ejecutor) | ≈ 3.050 px | ≈ 4.000 px |
| Hoy, día corriente | ≈ 4.100 / ≈ 4.200 px | ≈ 1.550 px | ≈ 2.450 px |
| Hoy, primer bloque empieza en | ≈ 526-530 px | ≈ 470-495 px (≈ 425-450 sin el aviso SIMULADO) | igual |
| Resumen → Estado | 12 bloques, índice fijo | ≈ 1.700 px con 3 hallazgos y 6 campañas | — |

El objetivo de 450 px (N3) solo se cumple descontando el aviso SIMULADO; con la línea «Pendiente aparte» se pasa. Hay que
medirlo en el navegador.

**Recuento por vista** (salida de `tests/ads-ux-vistas.test.ts`: bloques · h2 visibles · cifras destacadas · plegados):
Hoy `hacer` peor caso 4 · 4 · 0 (no hay tareas en el simulado; con ellas, 5) · `espera` 2 · 1 · `actividad` 2 · 1 ·
`tecnico` 2 · 1 · 3 cifras. Resumen `estado` 4 · 2 · 4 cifras; `revision` 5 · 5 · 0 · `guion:1, margen:1`. Cabecera 0
bloques. Ninguna vista pasa del presupuesto: CA5 no avisó de nada.

## Pruebas
- Batería en carpeta propia del contenedor (`/tmp/kiju-piloto.*`, copia con tar, sin `node_modules`, `.next` ni `.git`):
  `vitest run --no-file-parallelism tests/ads*.test.ts tests/arquitectura-guardrails.test.ts tests/seguridad.test.ts
  tests/auditoria.test.ts tests/pantallas*.test.ts` → **42 archivos, 904 pruebas en verde, 13 pendientes, 1 fallo ajeno**:
  `tests/ads-hallazgos.test.ts` («descarga, evalúa y encuentra los escenarios del simulado») falla entre las 00:00 y las 04:00
  de Madrid. Comprobado que falla igual en el commit de partida `cea273f1` (sin el piloto), a la misma hora. A las 01:37, antes
  de empezar, pasaba.
- Tras los arreglos de la supervisión: **42 archivos, 907 pruebas en verde, 13 pendientes, 1 fallo ajeno** (el mismo de
  `ads-hallazgos`, de madrugada).
- `tsc --noEmit` (con `--max-old-space-size=4096`): sin errores.
- `node scripts/check-architecture-map.js`: pasa.
- `next build` en la carpeta temporal: **compila** (Turbopack, todas las rutas). Con `node_modules` enlazado falla por
  entorno (Turbopack no sigue un enlace fuera de la raíz); se copió `node_modules` en la carpeta temporal para compilar.
- Carpetas temporales del contenedor borradas al terminar.

## Qué verificar manualmente
La lista N1-N15 del apartado siguiente, en navegador y con la rama aislada del bot; y que Enric lea la regla PA-PRES-01
(`PATRONES-UI-ADS.md` §5) antes de aprobarla.

## Sin validar en navegador

**Ningún navegador ha abierto estas pantallas** (no había ninguno conectado y la app local comparte el bot de Telegram con
producción). Todo lo de abajo está **pendiente**, y todas las alturas de este documento son **estimaciones** con las clases de
Tailwind, no medidas. Para hacerlo hace falta levantar la rama en un entorno aislado del bot y un navegador (§4.5 del diseño v2).

| # | Qué | Estado |
|---|---|---|
| N1 | Bloques reales por vista (`[data-bloque]`, anidados, `h2` visibles) | pendiente (la prueba lo mide sobre el HTML del servidor) |
| N2 | Altura total de Hoy (peor caso y día corriente, A y B, 1440×900 y 1280×720) y del Resumen antes y después | pendiente; solo estimada |
| N3 | Dónde empieza el bloque principal (objetivo 450 px + 48 por aviso + 24 por línea condicional del titular) | pendiente; estimado ≈ 470-495 px |
| N4 | Cabecera en las 6 pestañas; «Abrir Google Ads» a un clic desde Términos | pendiente |
| N5 | Anclas antiguas `#dinero`, `#cambios`, `#visibilidad`, `#reglas`, `#acuerdo` en su vista y con el plegado abierto | pendiente |
| N6 | Latencia del cambio de vista, pestaña marcada al instante, sin salto arriba | pendiente |
| N7 | `?mio=1` y `?detalle=1` al cambiar de vista; atrás y adelante; «Ver estos datos» con periodo y cifra a la vista | pendiente |
| N8 | Responder y deshacer: aviso fijo con «Ver»/«Deshacer» y el texto de descartado | pendiente |
| N9 | Fila compacta con teclado; no se pliega con un formulario abierto | pendiente |
| N10 | Accesibilidad: un solo `aria-current="page"` por fila, recuento en el nombre, pestaña activa visible a 390 px | pendiente |
| N11 | Cartera → Revisión con la revisión vencida | pendiente |
| N12 | Sin desbordes en 4 anchos; consola sin avisos de hidratación; `docker logs` sin `ReferenceError`/`TypeError` | pendiente |
| N13 | Estados: cuenta sin hallazgos, sin objetivo, sin comprobar; Hoy vacío con algo en espera; lector | pendiente (en servidor, cubiertos por la prueba) |
| N14 | La cabecera se refresca tras «Marcar revisada» y tras 10 minutos al cambiar de pestaña | pendiente |
| N15 | Capturas de Hoy y del Resumen, antes y después | pendiente |

**Alturas (ESTIMADAS):**

| Vista | Antes | Después, B (construida) | Después, A |
|---|---|---|---|
| Hoy, peor caso | ≈ 6.000-6.700 px | ≈ 3.050 px | ≈ 4.000 px |
| Hoy, día corriente | ≈ 4.100-4.200 px | ≈ 1.550 px | ≈ 2.450 px |
| Hoy, primer bloque | ≈ 526-530 px | ≈ 470-495 px | igual |
| Resumen → Estado | 12 bloques e índice | ≈ 1.700 px (3 hallazgos, 6 campañas) | — |

## Pendientes detectados
- **Para Enric y Eury (parada):** A o B en «Por decidir»; Estado/Revisión como dos vistas; Visibilidad plegada en el punto 5 o
  a la vista en Estado; aprobar PA-PRES-01 (hasta entonces CA5 informa); la miga «Detalle» y «saltar al contenido» (armazón
  compartido, no tocado); tanda 2 seguida o no.
- **A reevaluar por Fable:** decisiones 3, 4 y 5 de arriba; el objetivo de 450 px con aviso SIMULADO y «Pendiente aparte».
- **Cierre hecho** (`ARQUITECTURA-INFORMACION-ADS.md` §2 bis y AI-08, `docs/ESTADO.md` §6.92). Falta la última pasada del
  auditor de UX sobre el diff de los arreglos (la lanza la sesión principal).
- **Fase A, sigue sin verificar:** criterio 24.3 (carga de `.claude/rules/ads-ui.md` por ruta): hay que abrir una sesión nueva
  en el worktree; esta no podía. Criterio 24.1 (los cinco modos de la skill): este piloto ejercitó `diseñar` (Fable) fuera de
  la skill; `revisar` y `validar` quedan para el cierre.
- **Trinquetes:** el de formateadores baja a 12; otras ramas de Ads que añadan uno fallarán (es lo buscado; avisar a Enric).
- `tests/ads-hallazgos.test.ts` depende de la hora (falla de 00:00 a 04:00 de Madrid): conviene fijar la hora en la prueba.

## Segunda vuelta del auditor UX (cierre)
- Veredicto: aprobar con cambios, sin hallazgos ALTA. Resueltos F1, F3, F5-F10, F13 y F14; excepciones de §5 cuadran.
- S1 (MEDIA): el aviso «Ver · Deshacer» no se pegaba (sticky dentro de un contenedor que acababa con él). Arreglado moviéndolo a hijo directo del contenedor de la página. Comprobar en navegador (N8).
- Pendientes menores sin arreglar: S2 (el título «Línea de tiempo de cambios (N en 30 días)» puede no cuadrar con las filas, que muestran hasta 60) y S3 (sangría en finding-card.tsx:305-308, estético).
