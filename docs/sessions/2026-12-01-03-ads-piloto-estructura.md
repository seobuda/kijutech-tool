# Product Architect · piloto de estructura de Hoy y de la ficha de cuenta (Google Ads), commits 1 a 9
**Fecha:** 2026-12-01  
**Rama:** feature/ads-arquitecto-producto  
**Commit:** 77fd6e78

Ejecutor: Claude Opus 5.5, siguiendo el diseño v2 de Fable 5.2 (`PILOTO-DISENO-ESTRUCTURA-v2.md`, tras la auditoría de Opus
`AUDITORIA-OPUS-PILOTO.md`; los dos en el proyecto de Claude, no en el repo). Se han hecho los commits 1 a 9 del plan (§4.3)
y se **para en la parada de validación**: ni tanda 2 (commit 10) ni cierre (commit 11: `docs/ESTADO.md`,
`ARQUITECTURA-INFORMACION-ADS.md`, revisor de código y auditor de UX). Nada fusionado, subido ni desplegado (decisión 10).

## Qué se construyó

Commits: `a9fc1027` (1) · `bd739e15` (2) · `d7b1975e` (3) · `aa2b8a82` (4) · `b7b9d96e` (5) · `819e3e7b` (6) · `98e3194a` (7) ·
`655627ee` (8) · `77fd6e78` (9).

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
- `tsc --noEmit` (con `--max-old-space-size=4096`): sin errores.
- `node scripts/check-architecture-map.js`: pasa.
- `next build` en la carpeta temporal: **compila** (Turbopack, todas las rutas). Con `node_modules` enlazado falla por
  entorno (Turbopack no sigue un enlace fuera de la raíz); se copió `node_modules` en la carpeta temporal para compilar.
- Carpetas temporales del contenedor borradas al terminar.

## Qué verificar manualmente
Es la parada de validación (§4.5 del diseño v2), con Chrome y la app aislada del bot:
- N2/N3: `scrollHeight` de Hoy (peor caso y día corriente, variantes A y B cambiando `DECIDIR_COMPACTO` en `ADS/hoy-views.tsx`)
  y del Resumen antes (en `main`) y después, a 1440×900 y 1280×720; dónde empieza la primera tarjeta.
- N4: nombre y número en las seis pestañas; «Abrir Google Ads» a un clic desde Términos (en simuladas no sale).
- N5: `…/cuentas/{id}#dinero`, `#cambios`, `#visibilidad`, `#reglas`, `#acuerdo` acaban en su vista con el plegado abierto.
- N6: tiempo de cambio de vista, que la pestaña pulsada se marque al instante y que la página no salte arriba.
- N7: `?mio=1` y `?detalle=1` sobreviven al cambiar de vista; «Ver estos datos» desde un hallazgo de cuota enseña periodo y
  cifra sin clic.
- N8: responder un hallazgo en «Por hacer» → aviso con «Ver» y «Deshacer», y «Deshacer» lo devuelve.
- N9: la fila compacta con teclado (Tab, Intro) y que no se pliega con un formulario abierto.
- N14: tras «Marcar revisada», la próxima revisión de la cabecera cambia (el layout se refresca con `router.refresh()`; sin verificar).
- N12: consola sin avisos de hidratación y `docker logs` sin `ReferenceError`/`TypeError`.

## Pendientes detectados
- **Para Enric y Eury (parada):** A o B en «Por decidir»; Estado/Revisión como dos vistas; Visibilidad plegada en el punto 5 o
  a la vista en Estado; aprobar PA-PRES-01 (hasta entonces CA5 informa); la miga «Detalle» y «saltar al contenido» (armazón
  compartido, no tocado); tanda 2 seguida o no.
- **A reevaluar por Fable:** decisiones 3, 4 y 5 de arriba; el objetivo de 450 px con aviso SIMULADO y «Pendiente aparte».
- **Commit 11 (no hecho):** `docs/ESTADO.md`, mapa de navegación de `ARQUITECTURA-INFORMACION-ADS.md` con las vistas,
  revisor de código y auditor de UX sobre el diff.
- **Fase A, sigue sin verificar:** criterio 24.3 (carga de `.claude/rules/ads-ui.md` por ruta): hay que abrir una sesión nueva
  en el worktree; esta no podía. Criterio 24.1 (los cinco modos de la skill): este piloto ejercitó `diseñar` (Fable) fuera de
  la skill; `revisar` y `validar` quedan para el cierre.
- **Trinquetes:** el de formateadores baja a 12; otras ramas de Ads que añadan uno fallarán (es lo buscado; avisar a Enric).
- `tests/ads-hallazgos.test.ts` depende de la hora (falla de 00:00 a 04:00 de Madrid): conviene fijar la hora en la prueba.
