# Google Ads · paso 10 (planificación, landing, anuncios, propuestas R2) y paso final (estadística entre cuentas y aprendizaje)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-planificacion (desde feature/ads-paso4)  
**Commit:** 66f5b1a2

## Qué se construyó
- `lib/db/migrations/0092_ads_planificacion.sql` y bloque al final de `lib/db/schema.ts`: nueve tablas aditivas y el prompt del redactor.
- `lib/ads/plan-queries.ts`: consultas GAQL aisladas de planificación (simulaciones, nivel de calidad, palabras, anuncios, recursos, audiencias, segmentos, zonas, páginas, topes) y su traducción.
- `lib/ads/plan-stats.ts`: estadística pura (Wilson, curva Conv = a·gasto^b, escenarios con lead adicional, reparto por retorno marginal, LMDI con ruido y mezcla/tasa, CUSUM, referencia del sector con bayes empírico, encogimiento jerárquico, evaluación con control, memoria, mitades al azar, índice estacional).
- `lib/ads/plan-rules.ts`: las capacidades del paso 10 como elementos de la revisión de cuenta (semáforo de tres luces, escenarios, reducción honesta, pujas, marca, landing, anuncios, palabras, estructura, redes, SEO, estacionalidad, expansión, venta adicional, DIA-02, benchmark), apagado por volumen y «manos quietas»; texto de la revisión trimestral.
- `lib/ads/plan.ts`: proceso `ads.planificar` (datos, fuentes del núcleo, sintonía, revisión según el nivel), referencia del sector, propuestas aplicadas y su evaluación, experimentos.
- `lib/ads/plan-ai.ts` y `lib/ads/plan-evals.ts`: embeddings de la sintonía y redactor de anuncios (borrador a petición) con su examen.
- `lib/ads/plan-store.ts`, `plan-decisions.ts`, `plan-actions.ts` (acciones con guard), `plan-views.ts`, `plan-labels.ts`, `plan-tool.ts` (INF-06, herramienta de solo lectura para agentes).
- `lib/ads/sim-plan.ts` (+ enganche en `sim.ts`): un caso de cada cosa y dos «pares» por sector para la referencia.
- Pantallas: `cuentas/[accountId]/planificacion` (nueva), sección «5 · ¿Dónde hay margen?» y botón «Planificación» en la cuenta, `aprendizaje` (nueva).
- `lib/ads/register.ts`, `sync.ts` (trabajo `ads.planificar`), `thresholds.ts` (umbrales «Planificación»), `queries.ts` (claves `plan_*`), `process-map.ts` (4 pasos nuevos), `scripts/check-architecture-map.js` (bloque nuevo).
- Pruebas: `tests/ads-planificacion.test.ts` (23) y acciones nuevas en `tests/seguridad.test.ts`.
- Diseño: apartado «Paso planificacion» al final de `docs/ads/DISENO-TECNICO-ADS.md`.

## Migraciones aplicadas
`0092_ads_planificacion.sql` (aplicada en la base local con `psql`, tras `pg_dump` a `backups/backup_pre_ads_planificacion_20261129.sql`). Su `when` en el journal es 1799200000000 (el coordinador renumera al fusionar). SQL completo: ver el archivo (nueve `CREATE TABLE IF NOT EXISTS` con sus índices y CHECK: `ads_plan_data`, `ads_quality_daily`, `ads_simulation_daily`, `ads_plan_accounts`, `ads_plan_reviews`, `ads_plan_items`, `ads_outcomes`, `ads_experiments`, `ads_sector_reference`; y el `INSERT … ON CONFLICT DO NOTHING` del prompt `ads_redactor_anuncios`).

## Decisiones técnicas tomadas en auto mode
- **Todo en la revisión de cuenta**, no como hallazgos: tablas propias de revisión y elementos (reversible). La lista de 15 no crece.
- **IA mínima** (protocolo en el diseño, P.6): embeddings solo en la sintonía; Sonnet solo para el borrador de anuncio a petición, con anclaje, vetos y longitudes por código (sin segundo modelo de juez); vetos y coherencia de anuncios, revisión trimestral, expansión y estructura, por código. Sin auditoría con Opus: nada es caro de deshacer ni escribe en Google Ads.
- **Pares simulados del sector como cifras agregadas** en vez de cuentas simuladas nuevas (no cambia los recuentos de las pruebas de los pasos 1-4 ni choca con otras ramas).
- **Aprendizaje sin tarea nueva del planificador**: el pase diario (evaluar lo aplicado y cerrar experimentos) va dentro de `ads.planificar`, una vez al día por cuenta de la herramienta.
- **Aplicado = «hecho» o visto en el historial** de la agencia sobre las campañas afectadas y el tipo de recurso esperado; las ventanas sin cubrir dan «sin datos», nunca un veredicto inventado.
- **AGE-01 solo en la pantalla de administradores** (la cuota no puede ir en elementos que ve un lector).
- **LAN-07 queda «sin comprobar»**: la fuente de Analytics del núcleo no da datos por página de destino; ampliarla es tocar el núcleo.
- **APR-05 no se conecta al lote de términos**: cambiaría la simulación previa de cada cuenta del paso 4.

## Qué verificar manualmente
- En modo simulado: Google Ads → una cuenta → «Planificación» → «Hacer la revisión ahora»: semáforo, escenarios con rango, secciones con un caso de cada cosa; responder «Hecho» a una R2 y ver «se mide el…» en «Lo aplicado».
- Cuenta → sección «5 · ¿Dónde hay margen?» con los 3 primeros.
- «Pedir borrador» en la Clínica (simulado, sin gasto) y ver las líneas marcadas.
- `/dashboard/ads/aprendizaje`: referencia del sector con dental y fontanería (3 cuentas) y AGE-01 solo como administrador.
- IA → Prompts → «Google Ads · Redactor de anuncios anclado»: pasar el examen antes de usarlo con cuentas reales.

## Pendientes detectados
- Pruebas que ya fallaban en `feature/ads-paso4` sin cambios míos (comprobado sobre `git archive` de esa rama): `tests/ads.test.ts` «procesos de la cola… se apagan» y `tests/ads-hallazgos.test.ts` «las reglas diarias solo se repiten…».
- Campos v26 sin probar (diseño P.3); LAN-07 y PRO-10 por página necesitan ampliar Analytics en el núcleo; APR-05 para términos; valor del lead por servicio (NEG-01) para PUJ-05 y EST-03.
- Mapa Visual actualizado (4 pasos) y `node scripts/check-architecture-map.js` pasa. `tsc --noEmit` limpio; `tests/ads-planificacion.test.ts` (23) y `tests/seguridad.test.ts` pasan.
- Revisor de código: sin graves; arreglados los 4 importantes (resultados duplicados al rehacer, tope de IA a 0, borradores perdidos al rehacer, experimentos sin cobertura) y los menores 5, 6, 8 y 9. Quedan: resultados «sin datos» sin reintento (7) y títulos de la revisión sin marcar como dato no fiable en la herramienta de agentes (10, riesgo bajo).
- **Migración con `when` 1799200000000** (enero de 2027): cualquier migración posterior debe llevar un `when` mayor o Drizzle la saltará; el coordinador la renumera al fusionar.
