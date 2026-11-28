-- Google Ads · paso 5: lo que no se ve desde las métricas de campaña (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md §15).
-- Aditiva: siete columnas nuevas (anulables o con valor por defecto) en ads_landing_urls para la prueba activa del
-- formulario SIN envío (MED-16, MED-18) y dos tablas nuevas: cierres del cliente (EST-10) y casos de oro (APR-06).
-- Las llamadas y los formularios de Google se guardan en ads_audit_data (kinds «llamadas» y «formularios_google»), sin
-- tocar su esquema. Los leads del CRM se leen del núcleo (client_leads), sin copiarlos.
ALTER TABLE "ads_landing_urls" ADD COLUMN IF NOT EXISTS "form_status" varchar(20);
ALTER TABLE "ads_landing_urls" ADD COLUMN IF NOT EXISTS "form_fingerprint" varchar(64);
ALTER TABLE "ads_landing_urls" ADD COLUMN IF NOT EXISTS "form_summary" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "ads_landing_urls" ADD COLUMN IF NOT EXISTS "form_checked_at" timestamp;
ALTER TABLE "ads_landing_urls" ADD COLUMN IF NOT EXISTS "form_seen_at" timestamp;
ALTER TABLE "ads_landing_urls" ADD COLUMN IF NOT EXISTS "form_changed_at" timestamp;
ALTER TABLE "ads_landing_urls" ADD COLUMN IF NOT EXISTS "form_failures" integer DEFAULT 0 NOT NULL;

CREATE TABLE IF NOT EXISTS "ads_closures" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "starts_on" date NOT NULL,
  "ends_on" date NOT NULL,
  "reason" varchar(200) NOT NULL,
  "plan" varchar(16) DEFAULT 'pausar' NOT NULL,
  "created_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_closures_plan_check" CHECK ("plan" IN ('pausar', 'solo_formulario', 'seguir')),
  CONSTRAINT "ads_closures_dates_check" CHECK ("ends_on" >= "starts_on")
);
CREATE INDEX IF NOT EXISTS "ads_closures_account_idx" ON "ads_closures" ("account_id", "ends_on");

CREATE TABLE IF NOT EXISTS "ads_golden_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid REFERENCES "ads_accounts"("id") ON DELETE SET NULL,
  "finding_id" uuid REFERENCES "ads_findings"("id") ON DELETE SET NULL,
  "catalog_ref" varchar(40),
  "expected_kind" varchar(32),
  "case_type" varchar(14) NOT NULL,
  "title" varchar(300) NOT NULL,
  "occurred_on" date NOT NULL,
  "outcome" text NOT NULL,
  "snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_golden_cases_type_check" CHECK ("case_type" IN ('acierto', 'falsa_alarma', 'se_escapo'))
);
CREATE INDEX IF NOT EXISTS "ads_golden_cases_tenant_idx" ON "ads_golden_cases" ("tenant_id", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "ads_golden_cases_finding_unique" ON "ads_golden_cases" ("finding_id") WHERE "finding_id" IS NOT NULL;
