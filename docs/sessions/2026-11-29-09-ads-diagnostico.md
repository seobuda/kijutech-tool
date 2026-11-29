# Google Ads, paso 6: diagnóstico con el porqué, en modo sombra
**Fecha:** 2026-11-29  
**Rama:** feature/ads-diagnostico (desde feature/ads-paso4)  
**Commit:** 9a378259

## Qué se construyó
- `lib/ads/diagnosis.ts`: motor puro. Detección (PRO-02 y PRO-03: leads con binomial negativa, CPL frente al gasto, clics con mediana y MAD de la semana y de ayer), madurez (5.4), línea base por día de la semana sin periodos especiales, festivos, cierres ni días marcados (5.5). Árbol (DIA-01): hechos duros → ¿es real? → medición → cambios con filtro de peso, Smart Bidding (PUJ-01) y calendario de Google (DIA-05; el 17 ago como «posible», PUJ-03) → negocio del cliente (DIA-07) → causa común (PRO-09) → descomposición LMDI, aditiva u orden (cuota por presupuesto o por ranking frente a su base, competencia CUO-05, demanda CUO-07, CTR, CPC y conversión) → ¿dónde? (DIA-03) → confianza por fecha, magnitud y contraste. Salida: las cuatro líneas de 4.7 (en código, sin IA), lo descartado, lo que no pudo mirar con cómo comprobarlo, y el contexto (PUJ-01, PUJ-03, CUO-01, CUO-03, EST-10). También la calibración con 90 días.
- `lib/ads/diagnosis-calendar.ts`: GOO-04 (cambios de Google de 9.5), Pascua, Black Friday, periodos especiales y APR-08 (prácticas obsoletas).
- `lib/ads/diagnosis-queries.ts`: consulta aislada de la curva de madurez (`conversion_lag_bucket`, sin verificar en v26).
- `lib/ads/diagnosis-store.ts`, `diagnostics.ts`, `diagnosis-views.ts`, `diagnosis-actions.ts`: tablas, orquestación (trabajo `ads.diagnostico` de toda la agencia cada 2 h, interruptor, hallazgo 13 «caida_leads», calibración semanal), datos de las pantallas y 6 acciones con guard.
- Pantallas `app/(dashboard)/dashboard/ads/hallazgos/` (Diagnóstico en sombra: estadísticas, «listo para encender», calibración, interruptor y calendario) y `hallazgos/[findingId]/` (Hallazgo, para cualquier hallazgo o diagnóstico: evidencia, lo descartado, lo no comprobado, factores, ¿dónde?, contexto, enlaces a Google Ads, respuestas, puntuación y «¿cambió algo del cliente?»). En Hoy, una banda «N por puntuar»; en cada tarjeta, «Abrir el hallazgo».
- Retoques compartidos, en bloques delimitados: `sim.ts` (escenarios: competidor en la clínica, bajada de presupuesto propia en abogados, 17 ago en reformas, festivo y conversiones que tardan en la academia; cuota coherente y parte superior), `queries.ts` (`search_top_impression_share` y la clave `diag_conversion_lag`), `finding-rules.ts` (tipo 13), `thresholds.ts` (7 umbrales `diag*`), `sync.ts` y `register.ts` (proceso), `views.ts` (`findingViewById`), `findings-store.ts` (filtro por id), `process-map.ts` (3 pasos), `check-architecture-map.js`, `tests/seguridad.test.ts`.
- `tests/ads-diagnostico.test.ts`: 36 pruebas y 11 pendientes (ver abajo).
- `docs/ads/DISENO-TECNICO-ADS.md`, apartado «Paso diagnostico».
- **Mapa Visual actualizado; `node scripts/check-architecture-map.js` pasa.**

## Migraciones aplicadas
`0088_ads_diagnostico.sql` (aditiva; copia previa en `backups/backup_pre_ads_diagnostico_20261129.sql`). Aplicada en local con `psql` (no con `pnpm db:migrate`, por el brief). En el journal, `when` = 1797388000000: con la fórmula del brief (1797088000000) quedaba por debajo de la 0086 y Drizzle se la habría saltado. SQL:

```sql
CREATE TABLE IF NOT EXISTS "ads_diagnoses" (id uuid PK, tenant_id → tenants CASCADE, account_id → ads_accounts CASCADE, as_of date, status varchar(20), kpi varchar(12), would_alert bool DEFAULT false, fyi bool DEFAULT false, confidence varchar(10), cause_kind varchar(40), title varchar(300), exposure numeric(14,2), currency varchar(3), diagnosis jsonb DEFAULT '{}', finding_id uuid → ads_findings SET NULL, created_at, updated_at, UNIQUE (account_id, as_of), CHECK status IN ('sin_anomalia','anotado','diagnosticado','no_concluyente','no_comprobado'));
CREATE INDEX IF NOT EXISTS "ads_diagnoses_tenant_idx" ON "ads_diagnoses" ("tenant_id", "as_of");
CREATE TABLE IF NOT EXISTS "ads_diagnosis_scores" (id uuid PK, tenant_id, diagnosis_id → ads_diagnoses CASCADE, user_id → users SET NULL, score varchar(12), note varchar(500), created_at, updated_at, UNIQUE (diagnosis_id, user_id), CHECK score IN ('acertado','no_acertado','no_se'));
CREATE INDEX IF NOT EXISTS "ads_diagnosis_scores_tenant_idx" ON "ads_diagnosis_scores" ("tenant_id", "created_at");
CREATE TABLE IF NOT EXISTS "ads_diag_events" (id uuid PK, tenant_id, account_id → ads_accounts CASCADE NULL, kind varchar(12), day date, end_day date, title varchar(300), measured_for_leads bool DEFAULT false, created_by → users SET NULL, created_at, CHECK kind IN ('plataforma','festivo','cierre','marketing','precio','otro'));
CREATE INDEX IF NOT EXISTS "ads_diag_events_tenant_idx" ON "ads_diag_events" ("tenant_id", "day");
CREATE TABLE IF NOT EXISTS "ads_conversion_lag" (tenant_id, account_id → ads_accounts CASCADE, conversion_action varchar(200), buckets jsonb DEFAULT '{}', total numeric(14,4) DEFAULT 0, computed_at, PRIMARY KEY (account_id, conversion_action));
CREATE INDEX IF NOT EXISTS "ads_conversion_lag_tenant_idx" ON "ads_conversion_lag" ("tenant_id");
```
(El texto literal está en `lib/db/migrations/0088_ads_diagnostico.sql`.)

## Decisiones técnicas tomadas en auto mode
- **Sin IA para redactar (DIA-06)**: plantillas en código sobre las cifras calculadas. Coste 0 y sin examen que mantener; si en la sombra se marca a menudo «no lo entiendo», se pasa a Haiku con prompt por migración y examen (protocolo en el diseño, D.8). Sin auditoría Opus: es reversible y barato.
- **La sombra vive en `ads_diagnoses`**, no en `ads_findings` con una marca: no toca Hoy, Cartera, Para ti ni los avisos de los pasos 2-4, y guarda también lo anotado y lo no comprobado.
- **Los hechos duros se leen de los hallazgos abiertos** de las otras reglas: si hay uno, el 13 no avisa (una alerta por causa).
- **Proceso de toda la agencia** (`scopeId` «»): PRO-09 necesita ver todas las cuentas a la vez. Rehace una cuenta solo si no tiene diagnóstico de hoy, quedó «no comprobado» o hay métricas nuevas.
- **Un 13 vivo por cuenta** (`diagnostico:<cuenta>`): si el porqué cambia, se actualiza el mismo.
- **Cuota con PMax**: se usa si cubre ≥ 30 % de las impresiones de la base. **Causa común**: con ≥ 6 cuentas, sin contar las que tienen un hecho duro propio.
- **Prueba con base de datos sin encender la descarga**: el trabajador del contenedor corre la imagen anterior y pisaba el histórico simulado. Así, `runFullSync` lo descarga todo en línea con este código.
- **Revisor de código: «bloquear»**, por 1 grave y 5 importantes. Arreglados todos: el `when` de 0088; el interruptor releído en cada cuenta y `state.diagnosis` fusionado con `jsonb_set`; el 13 se pone al día sin rehacer el árbol; la pasada sale enseguida si no hay nada nuevo; hallazgo por id (antes daba 404 pasados 500); estadísticas de la sombra sin el límite de la lista. De los menores: la curva ya no se reintenta y la calibración deja fuera los 2 días inmaduros. Las puntuaciones conservadas tras «Diagnosticar ahora» quedan documentadas. La precedencia del lote era una falsa alarma: el lote no pasa por la precedencia.

## Qué verificar manualmente
- Tras construir la imagen: `http://127.0.0.1:3000/dashboard/ads` debe mostrar la banda «Diagnóstico de caídas en sombra». Después, en `/dashboard/ads/hallazgos`, comprobar las estadísticas, la calibración y el calendario. Abre el de la clínica simulada: competencia con confianza media, cuatro líneas, lo descartado y lo no mirado. Puntúa «acertado», y prueba «no acertado» (debe pedir una frase).
- Admin: «Diagnosticar ahora» y «Encender el hallazgo 13». En simulado no avisa por Telegram, pero sí debe salir en «Por decidir» de Hoy. Al apagarlo, los 13 se cierran.
- En psql: `select a.name, d.as_of, d.status, d.would_alert, d.cause_kind, d.confidence from ads_diagnoses d join ads_accounts a on a.id = d.account_id order by 2 desc, 1;`
- `pnpm db:migrate` al fusionar, para que la 0088 quede registrada.

## Pendientes detectados
- **Examen de 4.8**: 16 de 27 casos automáticos y bien explicados. Los 11 restantes (2, 4, 11, 12, 13, 14, 15, 16, 17, 22, 23) dependen de CRM, llamadas, formularios de Google, subastas o el historial de la web. El aprobado (≥ 25 y ≥ 21) aún no se alcanza.
- **Fórmula del `when` en el brief**: 1797000000000 + NN × 10⁶ queda por debajo de la 0084-0086. Las otras ramas (0087, …) tendrán el mismo problema; lo consolida el coordinador.
- Sin verificar con una cuenta real: `conversion_lag_bucket` y `search_top_impression_share` en v26, y el formato de los enlaces a Google Ads.
- Todos los umbrales y los criterios de «listo para encender» (14 días, 10 puntuados, 70 %) son valores de partida para calibrar en la sombra. La sombra no debería empezar antes de mediados de enero, por Navidad (13.2).
- `tests/ads.test.ts` («procesos de la cola… se apagan») falla igual en `feature/ads-paso4`: es el trabajador del contenedor con la imagen anterior, no esta rama. `tests/ads-terminos.test.ts` falló una vez por la misma carrera y pasó al repetirlo.
- Pruebas: `ads-diagnostico`, `ads-hallazgos`, `ads-auditoria`, `ads-terminos` y `seguridad` pasan (con el código copiado al contenedor), y `tsc --noEmit` pasa sin errores.
