-- Google Ads · escrituras acotadas del paquete C (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Paso escritura»).
-- Aditiva: cinco tablas nuevas. Todo apagado por defecto: sin «escrituras activadas» (admin) la herramienta no escribe nada.
CREATE TABLE IF NOT EXISTS "ads_write_settings" (
  "tenant_id" uuid PRIMARY KEY NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "writes_enabled" boolean DEFAULT false NOT NULL,
  "negatives_enabled" boolean DEFAULT false NOT NULL,
  "pause_enabled" boolean DEFAULT false NOT NULL,
  "max_negatives_per_click" integer DEFAULT 100 NOT NULL,
  "max_pauses_per_day" integer DEFAULT 3 NOT NULL,
  "control_url" varchar(300) DEFAULT 'https://www.google.com/' NOT NULL,
  "writer_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "write_credentials_encrypted" text,
  "write_credentials_iv" varchar(64),
  "write_credentials_hint" varchar(200),
  "write_credentials_email" varchar(255),
  "write_credentials_added_at" timestamp,
  "enabled_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "enabled_at" timestamp,
  "updated_by" varchar(120),
  "updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "ads_write_accounts" (
  "account_id" uuid PRIMARY KEY NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "enabled" boolean DEFAULT false NOT NULL,
  "client_notified_on" date,
  "updated_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "ads_write_accounts_tenant_idx" ON "ads_write_accounts" ("tenant_id");

CREATE TABLE IF NOT EXISTS "ads_write_log" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "origin" varchar(20) NOT NULL,
  "lane" varchar(10) NOT NULL,
  "status" varchar(12) DEFAULT 'enviando' NOT NULL,
  "simulated" boolean DEFAULT false NOT NULL,
  "summary" varchar(300) NOT NULL,
  "requests" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "responses" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "resources" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "undo" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "proposal_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "operations" integer DEFAULT 0 NOT NULL,
  "error" text,
  "requested_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "approval" varchar(300) NOT NULL,
  "undo_of" uuid,
  "undone_at" timestamp,
  "undone_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "finished_at" timestamp,
  CONSTRAINT "ads_write_log_origin_check" CHECK ("origin" IN ('negativas', 'deshacer', 'pausa_emergencia', 'reanudar')),
  CONSTRAINT "ads_write_log_lane_check" CHECK ("lane" IN ('negativas', 'pausa')),
  CONSTRAINT "ads_write_log_status_check" CHECK ("status" IN ('enviando', 'aplicada', 'fallida', 'incierta', 'simulada'))
);
CREATE INDEX IF NOT EXISTS "ads_write_log_account_idx" ON "ads_write_log" ("tenant_id", "account_id", "created_at");
-- Una escritura en marcha por cuenta y carril (negativas / pausa): un doble clic o dos procesos a la vez no duplican nada,
-- y unas negativas en marcha no bloquean una pausa de emergencia.
CREATE UNIQUE INDEX IF NOT EXISTS "ads_write_log_one_inflight" ON "ads_write_log" ("account_id", "lane") WHERE "status" = 'enviando';

CREATE TABLE IF NOT EXISTS "ads_write_lists" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "campaign_native_id" varchar(24) NOT NULL,
  "name" varchar(255) NOT NULL,
  "shared_set_resource" varchar(300) NOT NULL,
  "campaign_link_resource" varchar(300),
  "created_write_id" uuid,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_write_lists_unique" UNIQUE ("account_id", "campaign_native_id")
);

CREATE TABLE IF NOT EXISTS "ads_emergency_pauses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "campaign_native_id" varchar(24) NOT NULL,
  "campaign_name" varchar(255),
  "landing_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" varchar(14) DEFAULT 'activa' NOT NULL,
  "ok_checks" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "paused_at" timestamp DEFAULT now() NOT NULL,
  "pause_write_id" uuid,
  "resumed_at" timestamp,
  "resume_write_id" uuid,
  "closed_reason" varchar(300),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_emergency_pauses_status_check" CHECK ("status" IN ('activa', 'reanudada', 'no_reanudada', 'anulada', 'caducada'))
);
CREATE INDEX IF NOT EXISTS "ads_emergency_pauses_tenant_idx" ON "ads_emergency_pauses" ("tenant_id", "status", "paused_at");
-- Una pausa activa por campaña.
CREATE UNIQUE INDEX IF NOT EXISTS "ads_emergency_pauses_one_active" ON "ads_emergency_pauses" ("account_id", "campaign_native_id") WHERE "status" = 'activa';
