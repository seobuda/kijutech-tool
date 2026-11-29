# Google Ads, paso 7: guion de revisión, acuerdo de objetivos, cierre de mes, previsión e informe al cliente
**Fecha:** 2026-11-29  
**Rama:** feature/ads-revision  
**Commit:** 5f3b8415

## Qué se construyó
- `lib/db/migrations/0089_ads_revision.sql` + `lib/db/schema.ts` (bloque «paso 7» al final de Ads y dos columnas en `ads_goals`): `ads_month_closes`, `ads_forecasts`, `ads_client_reports`, `ads_client_pendings`, `ads_time_log`; `ads_goals.agreement` y `change_reason`.
- `lib/ads/revision-rules.ts` (puro, sin importaciones; también lo usa el navegador): fórmula del CPL máximo (2.2), validación y disparadores del acuerdo, cierre de mes y banda, propuesta de presupuestos diarios con cierres del calendario, agregados mensuales, índice estacional propio (ESC-05), binomial negativa y previsión con rango (PLAN-01), error publicado, margen (punto 5), riesgo de baja (AGE-02), registro de valor con regla de honestidad (AGE-04), textos del informe (INF-03), aviso (INF-04), ficha de reunión (INF-08) y resumen semanal (INF-02).
- `lib/ads/revision.ts`: acuerdo (guardar versión, cuota solo admin), datos por cuenta, cierre, previsión (también reconstruidas de 6 meses, marcadas), reparto marca / sin marca / automático, registro de valor, lo que se pide al cliente, rutina diaria `runRevisionDaily`, cerrar el mes, borrador e informe/aviso a aprobación (núcleo, `forceApproval`, clave por intento; si lo rechazan vuelve a borrador), pendientes, minutos, riesgo de baja, resumen semanal y su apartado del informe de Operaciones.
- `lib/ads/revision-store.ts`, `lib/ads/revision-views.ts`, `lib/ads/revision-actions.ts` (10 acciones con `edit`).
- `lib/ads/sim.ts`: acuerdos de muestra (`SIM_AGREEMENTS`) para las cuentas simuladas.
- `lib/ads/register.ts`: rutina diaria dentro de la tarea «google ads» (desde las 07:00 de Madrid) y `registerReportSection('ads')`.
- Pantallas: Cuenta con «Acuerdo de objetivos» y el guion de 7 puntos (`review-script.tsx`, `revision-ui.tsx`); `cuentas/[accountId]/acuerdo` (formulario con CPL en vivo y versiones); `cuentas/[accountId]/mes` (cierre, propuesta de presupuestos, previsión y su error, registro de valor, minutos, de dónde vienen los leads, informe editable, ficha de reunión); Cartera con «Resumen de la semana» (`week-summary.tsx`).
- `lib/ads/process-map.ts` (4 pasos nuevos) y `scripts/check-architecture-map.js` (piezas del paso 7, apartado semanal y rutina). **Mapa Visual actualizado; la comprobación pasa.**
- `tests/ads-revision.test.ts` (19 pruebas) y `tests/seguridad.test.ts` (10 acciones nuevas).
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Paso revision» (qué se construyó, decisiones D1-D6, lo no verificado).

## Migraciones aplicadas
`0089_ads_revision.sql` (aditiva; copia previa en `backups/backup_pre_ads_revision_20261129.sql` del repo principal). Aplicada en local con `psql` (no con `db:migrate`, por el brief). Entrada del diario con `when = 1797600000000` (ver «Pendientes»). SQL completo:

```sql
ALTER TABLE "ads_goals" ADD COLUMN IF NOT EXISTS "agreement" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "ads_goals" ADD COLUMN IF NOT EXISTS "change_reason" text;
CREATE TABLE IF NOT EXISTS "ads_month_closes" (id uuid PK, tenant_id → tenants CASCADE, account_id → ads_accounts CASCADE, month date, stage varchar(10) DEFAULT 'previo', status varchar(10) DEFAULT 'borrador', currency varchar(3), spend numeric(14,2) DEFAULT 0, projection numeric(14,2), reference_amount numeric(14,2), reference_mode varchar(12), band_min numeric(14,2), band_max numeric(14,2), deviation numeric(8,4), verdict varchar(16), conversions numeric(14,4) DEFAULT 0, cpl numeric(14,2), target_cpl numeric(14,2), target_kind varchar(12), complete bool DEFAULT false, missing_days int DEFAULT 0, invoice_amount numeric(14,2), proposal jsonb DEFAULT '{}', value_log jsonb DEFAULT '{}', notes text, closed_by int → users SET NULL, closed_at, created_at, updated_at, UNIQUE (account_id, month), CHECK stage IN ('previo','final'), CHECK status IN ('borrador','cerrado'), CHECK verdict IS NULL OR IN ('en_banda','por_encima','por_debajo','sin_referencia'));
CREATE INDEX "ads_month_closes_tenant_idx" (tenant_id, month);
CREATE TABLE IF NOT EXISTS "ads_forecasts" (id uuid PK, tenant_id, account_id, month date, created_at, spend_planned numeric(14,2), p10/p50/p90 numeric(14,2), method varchar(40), inputs jsonb DEFAULT '{}', note text, actual numeric(14,4), actual_spend numeric(14,2), error_pct numeric(8,4), in_range bool, scored_at, UNIQUE (account_id, month));
CREATE INDEX "ads_forecasts_tenant_idx" (tenant_id, month);
CREATE TABLE IF NOT EXISTS "ads_client_reports" (id uuid PK, tenant_id, account_id, client_id → clients SET NULL, month date, status varchar(14) DEFAULT 'borrador', subject varchar(300), body text, data jsonb DEFAULT '{}', edited bool DEFAULT false, generated_at, edited_by int → users, edited_at, message_id uuid, sent_to_approval_at, sent_by int → users, UNIQUE (account_id, month), CHECK status IN ('borrador','en_aprobacion','descartado'));
CREATE INDEX "ads_client_reports_tenant_idx" (tenant_id, month);
CREATE TABLE IF NOT EXISTS "ads_client_pendings" (id uuid PK, tenant_id, account_id, kind varchar(16), title varchar(300), asked_on date, asked_to varchar(120), due_on date, status varchar(12) DEFAULT 'abierto', resolved_at, note text, created_by int → users, created_at, CHECK kind IN ('landing','acceso','marcar_leads','presupuesto','textos','datos','otro'), CHECK status IN ('abierto','hecho','descartado'));
CREATE INDEX "ads_client_pendings_account_idx" (account_id, status);
CREATE TABLE IF NOT EXISTS "ads_time_log" (id uuid PK, tenant_id, account_id, user_id int → users SET NULL, day date, minutes int, kind varchar(12), note varchar(200), created_at, CHECK kind IN ('revision','informe','cierre','reunion','terminos','otro'), CHECK minutes > 0 AND minutes <= 600);
CREATE INDEX "ads_time_log_account_idx" (account_id, day);
```
(El archivo `.sql` tiene las sentencias completas con todos los tipos y valores por defecto.)

## Decisiones técnicas tomadas en auto mode
- **Sin IA** para redactar el informe, el aviso ni la ficha (directiva: código primero; una persona revisa siempre). Se puede añadir «Mejorar el texto» más adelante.
- Acuerdo en `ads_goals` ampliada (columna jsonb), no tabla nueva ni núcleo. Candidato al núcleo con `ads_clients`.
- Informe y aviso por `createClientMessage` con `forceApproval`, como el informe SEO; clave por intento para poder reenviar tras un rechazo.
- Previsión con binomial negativa sobre la tasa leads/gasto; las de meses pasados se reconstruyen con el gasto real y se marcan.
- Rutina diaria colgada del bloque horario de la tarea «google ads», sin tipo de trabajo nuevo (para no tocar `ADS_JOB`, compartido).
- `revision-rules.ts` sin importaciones (lo usa el navegador; `rules.ts` importa `node:crypto`).
- **Número de migración:** el `when` del brief (1797089000000) es menor que el de la 0086 y Drizzle se la saltaría; uso 1797600000000.
- Revisor de código: «aprobar con cambios», sin graves. Arreglados los 4 importantes (cuota deducible por el gestor, informe bloqueado tras un rechazo, cerrar un mes con días sin confirmar, consultas pesadas en Cartera) y 3 menores (límites de mes en Madrid, marcar la rutina al terminar, factura con miles).

## Qué verificar manualmente
- Reconstruir la imagen y abrir una cuenta simulada (Clínica): bloque «Acuerdo de objetivos» y el guion de 7 puntos; anotar un pendiente del cliente, marcarlo hecho; «Marcar revisada» con minutos.
- «Acuerdo de objetivos»: el CPL cambia en vivo; con usuario editor no se ve la cuota; en simulado no deja guardar.
- «Mes e informe» del mes pasado: cierre, propuesta de presupuestos, previsiones (reconstruidas) con su error, informe de seis bloques; «Guardar borrador» y «Recalcular ahora» (no pisa lo editado); «Cerrar el mes».
- Cartera: «Resumen de la semana».
- En una cuenta real con cliente y un contacto con «informes»: «Pasar a aprobación» crea el mensaje en «Para ti» y no sale solo; rechazarlo devuelve el informe a borrador.

## Pendientes detectados
- **Coordinador:** revisar el `when` de 0087/0088 de las otras ramas (misma fórmula del brief).
- Cartera sigue comparando las simuladas con su línea base (el acuerdo de muestra solo se ve en la cuenta).
- Tras cerrar el mes, la pantalla enseña lo recalculado en vivo y no lo congelado (menor del revisor, sin arreglar).
- Errores de la rutina diaria por cuenta solo a `console.error` (no al registro de errores).
- Sin prueba automática del rechazo → borrador (necesita un contacto y aprobar/rechazar en el núcleo).
- El gestor puede deducir la cuota **por lead** (ve CPL máximo y la economía); la cuota mensual ya no.
- `tests/ads.test.ts` («procesos de la cola…») y `tests/ads-hallazgos.test.ts` («las reglas diarias solo se repiten…») fallan también en `feature/ads-paso4`: no son de este paso.
- Escenarios (PLAN-02/03/05) en el paso 10; informe por cuenta (un cliente con dos cuentas recibe dos).
