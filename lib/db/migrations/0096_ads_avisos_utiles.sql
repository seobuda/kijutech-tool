-- Google Ads · tanda 5, lote 5B «Avisos útiles y reglas pendientes» (29 nov 2026; docs/ads/PLAN-HASTA-CUENTA-REAL.md §3.2,
-- G7 de docs/ads/REVISION-FABLE-29NOV.md). Aditiva: tres tablas nuevas de Ads y la copia de lo que había en
-- ads_settings.state (calibration y calibrationMarks), que se deja donde estaba (se deja de usar, no se borra).
-- Idempotente (IF NOT EXISTS y ON CONFLICT DO NOTHING).

-- La última repetición de 90 días (antes en ads_settings.state.calibration), con todas las cuentas. Una fila por
-- agencia: la fila de ajustes ya no carga con ella (se lee cada 30 s) y cada repetición la sustituye entera.
CREATE TABLE IF NOT EXISTS "ads_calibration_runs" (
  "tenant_id" uuid PRIMARY KEY NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "at" timestamp NOT NULL,
  "by" varchar(120) NOT NULL,
  "mode" varchar(4) NOT NULL,
  "days" integer NOT NULL,
  "accounts" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_calibration_runs_mode_check" CHECK ("mode" IN ('sim', 'real'))
);

-- Marcas «era real» / «falsa» de los ejemplos de la repetición (antes en ads_settings.state.calibrationMarks). Una fila
-- por ejemplo: marcar o quitar la marca es una sola sentencia (atómico; antes se reescribía el objeto entero). Tipo de
-- aviso y cuenta se guardan al marcar (las copiadas de antes no los tienen: se sacan de la repetición guardada).
CREATE TABLE IF NOT EXISTS "ads_calibration_marks" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "example_id" varchar(16) NOT NULL,
  "mark" varchar(6) NOT NULL,
  "kind" varchar(32),
  "account_id" uuid REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "marked_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "marked_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_calibration_marks_pk" PRIMARY KEY ("tenant_id", "example_id"),
  CONSTRAINT "ads_calibration_marks_mark_check" CHECK ("mark" IN ('real', 'falsa'))
);

-- Propuestas de umbral de la tasa de avisos útiles (G7, APR-07) que una persona aprobó o descartó. Nunca se cambia un
-- umbral solo: esta tabla es el rastro de quién lo decidió, con qué cifras y de qué valor a qué valor. La tasa de cada
-- aviso vuelve a contar desde la última decisión.
CREATE TABLE IF NOT EXISTS "ads_threshold_decisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "kind" varchar(32) NOT NULL,
  "threshold_key" varchar(40) NOT NULL,
  "from_value" numeric(14, 6) NOT NULL,
  "to_value" numeric(14, 6) NOT NULL,
  "decision" varchar(12) NOT NULL,
  "useful" integer NOT NULL,
  "noise" integer NOT NULL,
  "note" text,
  "decided_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "decided_by_name" varchar(120),
  "decided_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_threshold_decisions_decision_check" CHECK ("decision" IN ('aprobada', 'descartada'))
);
CREATE INDEX IF NOT EXISTS "ads_threshold_decisions_kind_idx" ON "ads_threshold_decisions" ("tenant_id", "kind", "decided_at");

-- Copia de la repetición guardada en los ajustes (si la hay y tiene la forma esperada).
INSERT INTO "ads_calibration_runs" ("tenant_id", "at", "by", "mode", "days", "accounts")
SELECT
  s."tenant_id",
  ((s."state"->'calibration'->>'at')::timestamptz AT TIME ZONE 'UTC'),
  left(coalesce(s."state"->'calibration'->>'by', 'semanal'), 120),
  CASE WHEN s."state"->'calibration'->>'mode' = 'real' THEN 'real' ELSE 'sim' END,
  CASE WHEN s."state"->'calibration'->>'days' ~ '^\d{1,4}$' THEN (s."state"->'calibration'->>'days')::integer ELSE 90 END,
  s."state"->'calibration'->'accounts'
FROM "ads_settings" s
WHERE jsonb_typeof(s."state"->'calibration') = 'object'
  AND jsonb_typeof(s."state"->'calibration'->'accounts') = 'array'
  AND s."state"->'calibration'->>'at' ~ '^\d{4}-\d{2}-\d{2}T'
ON CONFLICT ("tenant_id") DO NOTHING;

-- Copia de las marcas (solo las válidas). El estado no guardaba cuándo se marcó cada una: quedan con la fecha de la
-- migración (entran en la ventana de la tasa de avisos útiles como si fueran de hoy).
INSERT INTO "ads_calibration_marks" ("tenant_id", "example_id", "mark")
SELECT s."tenant_id", m.key, m.value
FROM "ads_settings" s
CROSS JOIN LATERAL jsonb_each_text(CASE WHEN jsonb_typeof(s."state"->'calibrationMarks') = 'object' THEN s."state"->'calibrationMarks' ELSE '{}'::jsonb END) AS m(key, value)
WHERE m.value IN ('real', 'falsa') AND m.key ~ '^[A-Za-z0-9_-]{16}$'
ON CONFLICT ("tenant_id", "example_id") DO NOTHING;
