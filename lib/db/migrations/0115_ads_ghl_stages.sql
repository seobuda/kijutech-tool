-- Etapas de GoHighLevel en Google Ads (ADS-17-STORE, 17 dic 2026). Aditiva: tres tablas nuevas, sin tocar las existentes.
-- Configuración por cliente y embudo, hash del secreto del workflow y eventos mínimos pseudonimizados (sin contacto, sin
-- subcuenta, sin id de oportunidad en claro). Nada cambia la marca de los leads ni sube nada a Google.
CREATE TABLE IF NOT EXISTS "ads_ghl_stage_configs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE CASCADE,
  "pipeline_id" varchar(128) NOT NULL,
  "steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "updated_by" varchar(120),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_ghl_stage_configs_unique" UNIQUE ("tenant_id", "client_id", "pipeline_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ads_ghl_stage_secrets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE CASCADE,
  "secret_hash" varchar(64) NOT NULL,
  "created_by" varchar(120),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "revoked_at" timestamp,
  "revoked_by" varchar(120)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ads_ghl_stage_secrets_active_uq" ON "ads_ghl_stage_secrets" ("tenant_id", "client_id") WHERE "revoked_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ads_ghl_stage_secrets_client_idx" ON "ads_ghl_stage_secrets" ("tenant_id", "client_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ads_ghl_stage_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE CASCADE,
  "config_id" uuid NOT NULL REFERENCES "ads_ghl_stage_configs"("id") ON DELETE CASCADE,
  "stage_id" varchar(128) NOT NULL,
  "status" varchar(10) NOT NULL,
  "opportunity_key" varchar(64) NOT NULL,
  "event_key" varchar(64),
  "content_key" varchar(64) NOT NULL,
  "occurred_at" timestamp NOT NULL,
  "time_source" varchar(8) NOT NULL,
  "auth_kind" varchar(8) NOT NULL,
  "lead_link_id" uuid REFERENCES "ads_lead_links"("id") ON DELETE SET NULL,
  "match" varchar(14) DEFAULT 'sin_envio' NOT NULL,
  "received_at" timestamp DEFAULT now() NOT NULL,
  "expires_at" timestamp NOT NULL,
  CONSTRAINT "ads_ghl_stage_events_content_unique" UNIQUE ("tenant_id", "client_id", "content_key"),
  CONSTRAINT "ads_ghl_stage_events_status_check" CHECK ("status" IN ('open', 'won', 'lost', 'abandoned')),
  CONSTRAINT "ads_ghl_stage_events_time_check" CHECK ("time_source" IN ('exact', 'observed') AND "auth_kind" IN ('signed', 'workflow')),
  CONSTRAINT "ads_ghl_stage_events_match_check" CHECK ("match" IN ('exacto', 'heredado', 'sin_envio', 'no_encontrado', 'ambiguo'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ads_ghl_stage_events_event_uq" ON "ads_ghl_stage_events" ("tenant_id", "client_id", "event_key") WHERE "event_key" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ads_ghl_stage_events_config_idx" ON "ads_ghl_stage_events" ("client_id", "config_id", "occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ads_ghl_stage_events_opp_idx" ON "ads_ghl_stage_events" ("client_id", "opportunity_key", "occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ads_ghl_stage_events_expires_idx" ON "ads_ghl_stage_events" ("expires_at");
