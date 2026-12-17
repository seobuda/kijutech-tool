# ADS-17 · Departamento de Ads: piloto en Hoy, horas, franjas, pantallas compactas y avisos de términos
**Fecha:** 2026-12-17
**Rama:** codex/ads-departamento-17
**Commit:** sin commit. Los cambios están sin confirmar en la copia de trabajo, sobre la base `9f1a2c17`. Codex anota el SHA al integrar.

Este documento recoge el diff local de ADS-17 (sub-encargos HOY, DATOS, HORAS, PLAN, TERMINOS, AVISOS, RESTO y METODO).
Lo redactó ADS-17-DOC solo con lectura de archivos y sin Git, shell ni pruebas. Las pruebas y revisiones del cierre son
las que informó Codex. **No declara la CI final ni publicación.** En la rama trabajan otros, así que la lista sale de las marcas `ADS-17-*` del código y no del `git diff`.

## Qué se construyó

**Hoy (ADS-17-HOY): diagnóstico y decisión, sin escrituras**
- `lib/ads/pilot-inbox.ts` (nuevo): son reglas puras.
  - `pilotAccess` decide quién lo ve: el piloto titular o suplente, o administración, siempre con `edit`.
  - `splitPilotCards` evita duplicar «Tareas por aprobar».
  - Además: recuentos, paginación (`pa`, `pv`) y «Ir a» sin cifras inventadas si una lectura falla.
  - `approvedUnappliedLots` hace una consulta agrupada por tenant.
- `app/(dashboard)/dashboard/ads/_piloto/pilot-data.ts` y `pilot-inbox.tsx` (nuevos): unen la bandeja de Operaciones
  (`cardsForUser`, `pendingVerifications`) con las reglas de Ads. Lo hace la página, porque un módulo no importa a otro.
  - Solo leen: no barren verificaciones ni crean tarjetas trampa.
- `app/(dashboard)/dashboard/ads/page.tsx` y `hoy-views.tsx`: llevan el piloto dentro de la banda «tareas» y los lotes por
  aplicar dentro de «lotes».

**Datos → Por horas (ADS-17-DATOS): solo diagnóstico**
- `lib/ads/hour-matrix.ts` (nuevo, puro): matriz día de la semana × hora con total o media por día visto.
  - Una celda no vista es «sin datos», una vista en parte es «parcial» y un CPL sin conversiones es «sin conversiones».
- `datos/hour-matrix-data.ts` (nuevo): lee `ads_hourly_campaign`, sin llamadas a Google. `datos/table-styles.ts` (nuevo)
  guarda las clases de las tablas largas.
- `datos/page.tsx` y `datos-ui.tsx`: la matriz solo se lee en «Por horas»; si falla, se dice. Incluye CSV.

**Planificación · PUJ-07 (ADS-17-HORAS): diagnóstico exploratorio, nada que aplicar desde aquí**
- `lib/ads/hour-opportunities.ts` (nuevo, puro): busca franjas de 2-6 h fuera de la madrugada.
  - Saca un «Revisar» R0 por franja (como mucho 2 por campaña), sin predicción. Nunca propone porcentaje de puja,
    exclusión, ahorro ni probabilidad de azar (`NOT_CLAIMED`), porque prueba 120 franjas por campaña.
  - El cribado de Poisson corregido por las franjas probadas es interno. Los pasos (`REVIEW_TODO`) son validar en otro
    periodo y comprobar retardo, calidad y seguimiento.
  - Con datos insuficientes muestra «sin comprobar» con el motivo; las campañas de búsqueda no evaluadas van en una nota.
- `lib/ads/plan-rules.ts`: junta dispositivo, madrugada y franjas bajo el mismo apagado por volumen, con una sola
  definición de madrugada (`nightTotals`, `nightFlagged`). Si `nightGaps` ve huecos, la madrugada también pasa a «Revisar».
  - `nightGaps` exige ahora el historial de cambios completo y la puja estable.
- `lib/ads/plan.ts`: `ajuste_franja_horaria` se conserva solo para propuestas antiguas ya guardadas; hoy la clave es
  `revisar_franja_horaria`.

**Pantallas compactas (ADS-17-PLAN, TERMINOS y RESTO): solo presentación, mismas acciones y guards**
- Planificación: `plan-rows.ts` (nuevo, puro) da impacto, riesgo, estado, siguiente acción y respuestas en tres grupos.
  Lo usan `plan-view.tsx` y `plan-section.tsx`.
- Acuerdo (`page.tsx`, `agreement-form.tsx`, `agreement-check.ts`): lectura del vigente, grupos plegables y guardado fijo.
- Mes (`mes-view.tsx`): cierre a la vista; el resto, plegado con resumen.
- Términos (`term-batch.tsx`, `apply-section.tsx`, `page.tsx`):
  - tabla paginada y acotada, con filtros, revisión múltiple con «Deshacer» y franja con el siguiente paso;
  - el motivo para no aplicar se dice arriba, sin permisos nuevos;
  - «Aplicar» sigue con «Preparar» y «Confirmar».
- Ajustes (`ajustes-view.tsx`, `avisos-tareas-view.tsx`, `calibracion-view.tsx`, `escrituras-view.tsx`), Aprendizaje
  (`page.tsx`, `usefulness-view.tsx`) y Leads (`page.tsx`, `leads-overview.tsx`, `leads-ui.tsx`, `client-leads.tsx`):
  altura acotada con cabecera fija, lo cerrado plegado con recuento y formato común.

**Avisos de términos (ADS-17-AVISOS)**
- `lib/ads/terms.ts`: `termFindingPath` y `termFindingUrl`. La cuenta sale del `accountId` de la fila, solo http(s).
- `lib/ads/alerts.ts`: el aviso, el parte y el grupo de los hallazgos 9 y 10 enlazan a Términos de su cuenta.
- `lib/ads/dia-cero-rules.ts`: el parte ya no promete el lote, que tiene canal propio. Entra `termino_come_gasto`.

**Método (ADS-17-METODO)**
- `docs/ads/OPTIMIZACION-PPC.md` (nuevo) es un manual de 53 técnicas.
  - Cada una indica estado, dónde se ve, evidencia, recomendación al piloto, riesgo, comprobación y vuelta atrás.
  - Estados: implementado, solo diagnóstico, manual o falta.
  - Incluye rutinas y una matriz de botones sin ninguno que escriba en Google Ads.
  - El análisis toma como referencia la forma de trabajar de herramientas tipo Optmyzr, que ya era la referencia de
    diseño del rediseño. **No copia su producto, sus textos ni sus pantallas**: se basa en la investigación propia
    (`docs/ads/INVESTIGACION-GOOGLE-ADS.md`) y en el código.

**Pruebas añadidas en el diff (sin ejecutar en esta sesión):** `tests/ads-pilot-inbox.test.ts`,
`ads-hour-matrix.test.ts`, `ads-hour-opportunities.test.ts`, `ads-plan-ui.test.ts`, `ads-terminos-ui.test.ts` y
`ads-rutas-avisos.test.ts`.

**Temporal, no versionar:** `ads17-visual.test.ts` (raíz) siembra datos visuales en una base efímera. Tiene guardas
(`POSTGRES_URL` exacta, `ADS17_VISUAL=1`, contraseña por entorno).

**Alineación de ADS-17-DOC con el código actual:** el mapa, ESTADO §6.131 y esta sesión describían una versión anterior
de las franjas (R2 con −20 %). Ahora reflejan el «Revisar» exploratorio. OPTIMIZACION-PPC suma T13 bis (franjas) y las
dos salidas de T13 (madrugada); solo cita los porcentajes que fija el código.

**Revisión visual (Codex, en la simulación, 1440 × 900):** Planificación pasa de 2168 a 1111 px de alto. La primera
acción manual pasa de estar a 1106 px a estar a 517 px. Son datos simulados y provisionales; no es una cuenta real.

**Documentación de ADS-17-DOC (esta sesión):** `lib/ads/process-map.ts` (cinco pasos `in_progress`: matriz por horas,
franjas, piloto en Hoy, avisos de términos y pantallas compactas), `docs/ads/ARQUITECTURA-INFORMACION-ADS.md` (§2 bis y
AI-11, sin tocar la tabla de rutas), `docs/ESTADO.md` (cabecera y §6.131) y `docs/SEGUIMIENTO.md` (fila ADS-17).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Tipos del mapa revisados: los cinco pasos usan `status: 'in_progress'`, válido en `ProcessStep`; `lane` es texto libre.
- Los pasos nuevos del Mapa Visual van con `status: 'in_progress'` y no `built`: el diff no está revisado ni integrado.
- El mapa recibe pasos nuevos y no se reescriben los existentes. Así se conserva el histórico de lo ya `built`.
- AI-11 queda como decisión de arquitectura de información: nada nuevo crea rutas, pestañas ni vistas.

## Qué verificar manualmente
- Hoy · «Por hacer»:
  - el piloto ve «Por aprobar» y «Por verificar» con 3 filas y el resto plegado, y la paginación no pierde tarjetas;
  - un administrador sin piloto ve «Asignar piloto»; un lector no ve nada;
  - aprobar no escribe en Google Ads.
- Datos → Por horas: la matriz muestra «sin datos», «parcial» y «sin conversiones» donde corresponde, y el CSV coincide.
- Planificación:
  - una franja solo sale con todos los mínimos y como «Revisar», sin porcentaje ni predicción; si falta algo, sale
    «Franjas horarias: sin comprobar» con su motivo;
  - las respuestas salen en tres grupos.
- Términos: los filtros, la paginación y «Deshacer» funcionan, y «Aplicar» sigue pidiendo «Preparar» y «Confirmar».
- Aviso del hallazgo 9 o 10 con y sin `BASE_URL`: lleva a Términos de su cuenta.
- `tests/ads-ux-navegacion.test.ts` sigue verde, porque la tabla de rutas no cambia.

## Pendientes detectados
- **ID:** ADS-17 (con ADS-17-DOC). **Base:** `9f1a2c17`. **SHA candidato:** ninguno todavía.
- **Criterios:**
  - Ninguna escritura nueva en Google Ads ni permiso nuevo.
  - Lo manual se aplica a mano y lo de diagnóstico solo describe.
  - Sin rutas nuevas.
  - Honestidad del dato («sin datos» nunca es 0).
- **Revisiones:** revisor de código aprobado; arquitectura sin bloqueos. La auditoría UX dio tres bloqueos y los tres
  están corregidos.
- **Pruebas:** 204 pruebas específicas pasaron antes de las últimas correcciones. La CI final (suite Docker completa,
  tipos y `node scripts/check-architecture-map.js`) está pendiente; la ejecuta Codex.
- **Base efímera (ya retirada):** se comprobó que no se crearon avisos ni escrituras (0 y 0).
- **Fallos conocidos:** ninguno abierto.
- **Sin verificar:**
  - el comportamiento con una cuenta real;
  - las últimas correcciones, hasta que pase la CI final;
  - la revisión visual del resto de pantallas (Codex solo midió Planificación en la simulación);
  - los umbrales de `HOUR_RULES`, provisionales;
  - si los textos nuevos caben en el presupuesto de `contenido-interfaz`.
- **Limitaciones conocidas** (OPTIMIZACION-PPC §4):
  - la matriz mezcla llamada y formulario y no separa dispositivo;
  - no hay curva de cualificación del CRM;
  - el informe de subastas sigue siendo manual.
- **Próxima acción:** Codex pasa la CI final. Antes del commit, deja fuera `ads17-visual.test.ts`. Publicar es una
  decisión aparte. Revisión independiente: sin enlace todavía.
