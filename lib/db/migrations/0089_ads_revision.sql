-- Google Ads · paso 7 (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Paso revision»): guion de revisión, acuerdo de
-- objetivos real (NEG-01), cierre de mes (INF-07), previsión con rango (PLAN-01), informe mensual al cliente (INF-03),
-- pendientes del cliente (7.7) y horas por cuenta (AGE-01/AGE-04). Aditiva: tablas nuevas y una columna con valor por
-- defecto en ads_goals. Nada escribe en Google Ads ni envía nada al cliente (el informe pasa por la aprobación del núcleo).

-- El formulario completo del acuerdo (resultado que compra, economía por servicio, % del margen, cuota de agencia, qué es
-- un lead válido y quién lo marca) y el motivo de cada versión nueva.
ALTER TABLE "ads_goals" ADD COLUMN IF NOT EXISTS "agreement" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "ads_goals" ADD COLUMN IF NOT EXISTS "change_reason" text;

CREATE TABLE IF NOT EXISTS "ads_month_closes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE cascade,
  "month" date NOT NULL,
  "stage" varchar(10) DEFAULT 'previo' NOT NULL,
  "status" varchar(10) DEFAULT 'borrador' NOT NULL,
  "currency" varchar(3),
  "spend" numeric(14, 2) DEFAULT '0' NOT NULL,
  "projection" numeric(14, 2),
  "reference_amount" numeric(14, 2),
  "reference_mode" varchar(12),
  "band_min" numeric(14, 2),
  "band_max" numeric(14, 2),
  "deviation" numeric(8, 4),
  "verdict" varchar(16),
  "conversions" numeric(14, 4) DEFAULT '0' NOT NULL,
  "cpl" numeric(14, 2),
  "target_cpl" numeric(14, 2),
  "target_kind" varchar(12),
  "complete" boolean DEFAULT false NOT NULL,
  "missing_days" integer DEFAULT 0 NOT NULL,
  "invoice_amount" numeric(14, 2),
  "proposal" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "value_log" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "notes" text,
  "closed_by" integer REFERENCES "users"("id") ON DELETE set null,
  "closed_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_month_closes_unique" UNIQUE("account_id", "month"),
  CONSTRAINT "ads_month_closes_stage_check" CHECK ("stage" IN ('previo', 'final')),
  CONSTRAINT "ads_month_closes_status_check" CHECK ("status" IN ('borrador', 'cerrado')),
  CONSTRAINT "ads_month_closes_verdict_check" CHECK ("verdict" IS NULL OR "verdict" IN ('en_banda', 'por_encima', 'por_debajo', 'sin_referencia'))
);
CREATE INDEX IF NOT EXISTS "ads_month_closes_tenant_idx" ON "ads_month_closes" ("tenant_id", "month");

CREATE TABLE IF NOT EXISTS "ads_forecasts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE cascade,
  "month" date NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "spend_planned" numeric(14, 2),
  "p10" numeric(14, 2),
  "p50" numeric(14, 2),
  "p90" numeric(14, 2),
  "method" varchar(40) NOT NULL,
  "inputs" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "note" text,
  "actual" numeric(14, 4),
  "actual_spend" numeric(14, 2),
  "error_pct" numeric(8, 4),
  "in_range" boolean,
  "scored_at" timestamp,
  CONSTRAINT "ads_forecasts_unique" UNIQUE("account_id", "month")
);
CREATE INDEX IF NOT EXISTS "ads_forecasts_tenant_idx" ON "ads_forecasts" ("tenant_id", "month");

CREATE TABLE IF NOT EXISTS "ads_client_reports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE cascade,
  "client_id" uuid REFERENCES "clients"("id") ON DELETE set null,
  "month" date NOT NULL,
  "status" varchar(14) DEFAULT 'borrador' NOT NULL,
  "subject" varchar(300) NOT NULL,
  "body" text NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "edited" boolean DEFAULT false NOT NULL,
  "generated_at" timestamp DEFAULT now() NOT NULL,
  "edited_by" integer REFERENCES "users"("id") ON DELETE set null,
  "edited_at" timestamp,
  "message_id" uuid,
  "sent_to_approval_at" timestamp,
  "sent_by" integer REFERENCES "users"("id") ON DELETE set null,
  CONSTRAINT "ads_client_reports_unique" UNIQUE("account_id", "month"),
  CONSTRAINT "ads_client_reports_status_check" CHECK ("status" IN ('borrador', 'en_aprobacion', 'descartado'))
);
CREATE INDEX IF NOT EXISTS "ads_client_reports_tenant_idx" ON "ads_client_reports" ("tenant_id", "month");

CREATE TABLE IF NOT EXISTS "ads_client_pendings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE cascade,
  "kind" varchar(16) NOT NULL,
  "title" varchar(300) NOT NULL,
  "asked_on" date NOT NULL,
  "asked_to" varchar(120),
  "due_on" date,
  "status" varchar(12) DEFAULT 'abierto' NOT NULL,
  "resolved_at" timestamp,
  "note" text,
  "created_by" integer REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_client_pendings_kind_check" CHECK ("kind" IN ('landing', 'acceso', 'marcar_leads', 'presupuesto', 'textos', 'datos', 'otro')),
  CONSTRAINT "ads_client_pendings_status_check" CHECK ("status" IN ('abierto', 'hecho', 'descartado'))
);
CREATE INDEX IF NOT EXISTS "ads_client_pendings_account_idx" ON "ads_client_pendings" ("account_id", "status");

CREATE TABLE IF NOT EXISTS "ads_time_log" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE cascade,
  "user_id" integer REFERENCES "users"("id") ON DELETE set null,
  "day" date NOT NULL,
  "minutes" integer NOT NULL,
  "kind" varchar(12) NOT NULL,
  "note" varchar(200),
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_time_log_kind_check" CHECK ("kind" IN ('revision', 'informe', 'cierre', 'reunion', 'terminos', 'otro')),
  CONSTRAINT "ads_time_log_minutes_check" CHECK ("minutes" > 0 AND "minutes" <= 600)
);
CREATE INDEX IF NOT EXISTS "ads_time_log_account_idx" ON "ads_time_log" ("account_id", "day");
