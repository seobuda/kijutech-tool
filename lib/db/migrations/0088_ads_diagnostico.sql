-- Google Ads · paso 6: diagnóstico con el porqué, en modo sombra (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Paso
-- diagnostico»). Aditiva: cuatro tablas nuevas. Todo es lectura de Google Ads: nada de esto escribe en ninguna cuenta.

-- Un diagnóstico por cuenta y día (lo que habría avisado en sombra, o lo que avisó con el interruptor encendido).
CREATE TABLE IF NOT EXISTS "ads_diagnoses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "as_of" date NOT NULL,
  "status" varchar(20) NOT NULL,
  "kpi" varchar(12),
  "would_alert" boolean DEFAULT false NOT NULL,
  "fyi" boolean DEFAULT false NOT NULL,
  "confidence" varchar(10),
  "cause_kind" varchar(40),
  "title" varchar(300) NOT NULL,
  "exposure" numeric(14, 2),
  "currency" varchar(3),
  "diagnosis" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "finding_id" uuid REFERENCES "ads_findings"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_diagnoses_unique" UNIQUE ("account_id", "as_of"),
  CONSTRAINT "ads_diagnoses_status_check" CHECK ("status" IN ('sin_anomalia', 'anotado', 'diagnosticado', 'no_concluyente', 'no_comprobado'))
);
CREATE INDEX IF NOT EXISTS "ads_diagnoses_tenant_idx" ON "ads_diagnoses" ("tenant_id", "as_of");

-- Puntuación de Enric y Eury en la pantalla Hallazgo: una por persona y diagnóstico.
CREATE TABLE IF NOT EXISTS "ads_diagnosis_scores" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "diagnosis_id" uuid NOT NULL REFERENCES "ads_diagnoses"("id") ON DELETE CASCADE,
  "user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "score" varchar(12) NOT NULL,
  "note" varchar(500),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_diagnosis_scores_unique" UNIQUE ("diagnosis_id", "user_id"),
  CONSTRAINT "ads_diagnosis_scores_check" CHECK ("score" IN ('acertado', 'no_acertado', 'no_se'))
);
CREATE INDEX IF NOT EXISTS "ads_diagnosis_scores_tenant_idx" ON "ads_diagnosis_scores" ("tenant_id", "created_at");

-- Calendario que consulta el diagnóstico: cambios de la plataforma añadidos por el equipo (GOO-04; los de la
-- investigación 9.5 van en el código), festivos y cierres del cliente, y lo que cambió en su negocio (DIA-07).
-- account_id NULL = toda la agencia.
CREATE TABLE IF NOT EXISTS "ads_diag_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "kind" varchar(12) NOT NULL,
  "day" date NOT NULL,
  "end_day" date,
  "title" varchar(300) NOT NULL,
  "measured_for_leads" boolean DEFAULT false NOT NULL,
  "created_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_diag_events_kind_check" CHECK ("kind" IN ('plataforma', 'festivo', 'cierre', 'marketing', 'precio', 'otro'))
);
CREATE INDEX IF NOT EXISTS "ads_diag_events_tenant_idx" ON "ads_diag_events" ("tenant_id", "day");

-- Curva de madurez de las conversiones por cuenta y acción (5.4, MED-06): reparto por días entre el clic y la conversión.
CREATE TABLE IF NOT EXISTS "ads_conversion_lag" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "conversion_action" varchar(200) NOT NULL,
  "buckets" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "total" numeric(14, 4) DEFAULT '0' NOT NULL,
  "computed_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_conversion_lag_pk" PRIMARY KEY ("account_id", "conversion_action")
);
CREATE INDEX IF NOT EXISTS "ads_conversion_lag_tenant_idx" ON "ads_conversion_lag" ("tenant_id");
