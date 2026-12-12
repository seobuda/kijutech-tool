# Ads: menos texto, tanda 2 (Hoy, Resumen y Cartera) y una sola lista en Hoy
**Fecha:** 2026-12-12  
**Rama:** feature/ads-recorte-tanda2  
**Commit:** 8246d84

## Qué se construyó
Solo presentación: sin consultas, acciones de servidor, permisos, esquema ni migraciones nuevos. Lista ejecutable rehecha
por el agente `arquitecto-producto` (Fable) leyendo el código (el detalle de la auditoría original no se había guardado);
resumen en `docs/diseno/PLAN-RECORTE-ADS-2026-12-12.md`, sección «Tanda 2».

- `app/(dashboard)/dashboard/ads/page.tsx`: «Por hacer» con una sola lista (decisión de Enric); vacíos y aviso de «Solo lo
  mío» cortos, sin el botón «Ver todo» repetido.
- `bandeja-index.tsx`: lógica en `useBandeja`; `BandejaAvance` nuevo (avance del día encima de las bandas y, al responder,
  se abre el siguiente); sin avance que enseñar no se pinta. `BandejaIndex` se conserva sin uso (reversible).
- `hoy-franja.tsx`: «Pendiente aparte» en lista; «Solo lectura» aparte; ayudas de las cuatro tarjetas ≤ 40 palabras;
  «Datos al día» sin repetir la cifra; naranja solo si falla una descarga; errores en una frase.
- `hoy-views.tsx`: «En seguimiento» como sección; `diagText` corto; vacíos cortos.
- `finding-card.tsx`: gravedad también por icono (`SeverityBadge`); «sin comprobar» gris con icono (`UncheckedBadge`); sin
  «comprueba la cuenta» dentro de la ficha de la cuenta.
- `task-proposals.tsx`: ayuda, insignia «Simulada» y «Creando…» cortos.
- `cuentas/[accountId]/estado-view.tsx`: hallazgos abiertos y cerrados en filas; abierto el más grave (abiertos antes que
  silenciados, vencidos, gravedad, dinero en riesgo); vacío gris «N de M reglas sin comprobar» o «Reglas aún sin evaluar».
- `cuentas/[accountId]/resumen-top.tsx`: sin la nota del selector ni la de ritmo bajo Gasto; recuento igual que la pestaña.
- `cuentas/[accountId]/resumen-panel.tsx`: ayudas de PMax, auditoría, recomendaciones, nivel de calidad, páginas de destino y
  cambios ≤ 40 palabras; «normal»; «Otras redes: X € · N conv.» sin el código; vacíos y notas cortos.
- `cuentas/[accountId]/watch-panel.tsx`: «sin comprobar» gris con `CircleDashed`; ayuda corta; `text-base` en el donut.
- `cartera/page.tsx`, `cartera-panel.tsx`, `cartera-table.tsx`, `week-summary.tsx`: frescura en la cabecera; sin explicación
  de pantalla, notas repetidas ni pies a `#cuentas`; rótulo del panel solo para lectores; filtro «Sin comprobar»; resumen
  semanal plegado con chevron, recuento por nivel y sin la frase de 78 palabras.
- `lib/ads/glossary.ts` (`HEALTH_HELP`), `lib/ads/hoy-cartera.ts` (`evaluatedLine`, titular y respuestas cortos),
  `lib/ads/cartera-health.ts` (motivos cortos), `lib/ads/resumen-panel.ts` (redes y dispositivos sin rótulo).
- Pruebas: trinquetes nuevos en `tests/ads-ux-patrones.test.ts`; aserciones actualizadas en `ads-bandeja`,
  `ads-cartera-periodo`, `ads-cartera-salud`, `ads-hoy-cartera`, `ads-resumen-panel` y `ux-perfiles-11dic`.
- Documentos: plan del recorte, `docs/ads/PATRONES-UI-ADS.md` (PA-CONT-01), `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`
  (vista Estado), `docs/diseno/APLICAR-AL-RESTO.md` (lecciones L13-L18), `.claude/skills/diseno-visual/referencia/anatomia.md`
  (maestro-detalle) y `docs/ESTADO.md` (§6.121).

- **Una sola palabra (decisión de Enric):** «no comprobado/a» pasa a «sin comprobar» en todo el módulo (46 archivos:
  pantallas, avisos de Telegram, auditoría, glosario, Mapa Visual y pruebas); la medición «sin comprobar» de la Cartera, en
  gris. Ningún código dependía del texto. Pruebas sobre 8246d84: 2.390 bien. La tira de 8 cifras se queda (Enric).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Una sola lista en Hoy (decisión de Enric):** se conserva lo útil de la lista lateral (avance del día y salto al
  siguiente) en una tira encima; `BandejaIndex` queda en el código para volver atrás.
- **Resumen semanal de la Cartera plegado** (reversible): con él abierto la vista pasaba de 600 palabras. El texto que va al
  informe semanal de Operaciones no se toca.
- **«Sin comprobar» en gris en todo el hallazgo y la vigilancia** (PA-06); el naranja queda para «nuestras descargas
  fallan». La palabra «no comprobado» sigue en `lib/ads` (55 literales, avisos incluidos): pregunta para Enric.
- **No se hizo T2-R21** (pies «Ver…» a la cabecera de las tarjetas): hay que verlo pintado a 1024 px.
- **`normal-case tracking-normal` en las cabeceras de grupo de la Cartera se quedan:** anulan las mayúsculas de
  `.data-table th` de `globals.css`, que espera a Enric.
- Revisor de código (Fable): 4 aserciones antiguas que habrían fallado, arregladas, y dos detalles. Auditoría de UX (Fable,
  primera vuelta): «aprobar con cambios», sin hallazgos altos; arreglados los cinco medios (U1-U5), U6, U7, U14, U15 y U17.

### Arreglo de la prueba de la simulación de un mes (13 dic, rama `fix/simulacion-mes-reloj`)
El despliegue de la tanda 2 se paró 3 veces por `tests/simulacion-mes-agencia.test.ts`, que no tocaba a Ads y fallaba
2 de cada 3 veces. **Causa:** con `kijutech_app` arrancado, la app trabajaba sobre las cuentas de la simulación con la
fecha real (13 dic) mientras la prueba simulaba septiembre. Su trabajador de la cola (`claimNextJob`) reclama trabajos
de cualquier cuenta, y su planificador recorre todas las cuentas. Por eso el curador marcaba la regla «Fechas en
festivo» como obsoleta y los turnos del objetivo A se descuadraban. Arreglos, todos en la prueba salvo el 1:
1. `lib/agentes/goals/runner.ts`: `dueGoals` desempata por `created_at` e `id`. Antes, los empates salían en
   cualquier orden. No era la causa, pero hace el orden determinista.
2. Cuentas simuladas con `receive_mode = 'simulado'`: el planificador de la app ya se salta ese modo.
3. `quarantine()` tras cada sello: los trabajos pendientes de la cuenta se aplazan al año 2999 y sus programaciones se
   desactivan. La simulación nunca ejecuta la cola; solo comprueba que existen.

Resultado: 8 de 8 pasadas en verde. La hipótesis de los «90 días» que le di a Enric antes de investigar era falsa.

## Qué verificar manualmente
- **Pruebas:** `bash scripts/test-commit.sh` sobre 4c4ef62: 2.390 bien, 1 omitida, 13 pendientes; Mapa Visual OK. En la primera
  pasada fallaron tres aserciones de texto (frescura de «Datos al día», hora en «Última comprobación», vacío de Máximo
  rendimiento), ajustadas en 4c4ef62.
- Hoy → Por hacer: una sola columna; la tira «Bandeja de hoy» con la barra; al responder un hallazgo se abre el siguiente.
  Con «Solo lo mío», sin tira.
- Hoy, franja: «Pendiente aparte» en una línea por asunto; «Datos al día» en gris si solo faltan reglas.
- Resumen de una cuenta con varios hallazgos: filas, el más grave abierto, sin «comprueba la cuenta»; sin hallazgos y con
  reglas sin comprobar, el recuadro gris con «Ver la vigilancia».
- Cartera: la frescura arriba a la derecha; el resumen semanal plegado con su flecha; a 1024 y 1440 px.

## Pendientes detectados
- Hallazgos bajos de la auditoría sin arreglar: «cuentas comprobadas» tres veces en el estado tranquilo de Hoy (U8); el
  mismo icono `CircleAlert` para «media» y «con problema» (U9); vocabulario («sin comprobar»/«no comprobado», «reglas»/
  «comprobaciones», «Bandeja de hoy»/«Por hacer»; U10); insignias de más de 2 palabras (U11); «Detalle parcial» en naranja
  en cuentas nuevas (U12); vacío largo de «Ideas rápidas» (U13, bloque pendiente de Enric); plurales con paréntesis del
  resumen semanal en `lib/ads/revision-rules.ts` (U16); `scope="col"` y «N cuentas» repetido en la tabla de la Cartera
  (U18); contraste de la franja y el aviso «Ver · Deshacer» encima de la tarjeta abierta (U19, verlo en navegador).
- `helpWords` del trinquete cuenta de menos (no cuenta palabras de una letra y no usa el periodo más largo).
- Recuento de prosa pintada por vista en `tests/ads-ux-vistas.test.ts`: falta calibrar la línea base ejecutando las pruebas.
- Revisión visual en navegador (`revision-visual`) sin hacer: el entorno local estaba parado.
- **Decisión de Enric (12 dic):** los bloques del Resumen («Ideas rápidas», «Cambios en la cuenta», «Dispositivos» y
  «Redes», «Campañas» del final) **se quedan de momento**.
- Resueltas: una sola palabra (hecho en 8246d84); la tira de 8 cifras se queda.
- Mapa Visual: sin procesos nuevos (solo presentación); `node scripts/check-architecture-map.js` pasó («Mapa Visual OK»).
