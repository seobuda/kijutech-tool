-- Módulo Web · agente de Desarrollo web (11 dic 2026; docs/web/DISENO-AGENTE-WEB.md). Aditiva e idempotente: cuatro tablas
-- nuevas con el prefijo del módulo. Todo apagado y en modo simulado de serie.
CREATE TABLE IF NOT EXISTS "web_settings" (
  "tenant_id" uuid PRIMARY KEY NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "enabled" boolean DEFAULT false NOT NULL,
  "mode" varchar(12) DEFAULT 'simulado' NOT NULL,
  "github_owner" varchar(100) DEFAULT 'seobuda' NOT NULL,
  "template_repo" varchar(200) DEFAULT 'seobuda/kijutech-web' NOT NULL,
  "cloudflare_account_id" varchar(64),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "web_settings_mode_check" CHECK ("mode" IN ('simulado', 'real'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "web_credentials" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "provider" varchar(20) NOT NULL,
  "secret" text NOT NULL,
  "hint" varchar(20) DEFAULT '' NOT NULL,
  "status" varchar(20) DEFAULT 'sin_probar' NOT NULL,
  "last_error" text,
  "last_ok_at" timestamp,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "web_credentials_provider_unique" UNIQUE ("tenant_id", "provider"),
  CONSTRAINT "web_credentials_provider_check" CHECK ("provider" IN ('github', 'cloudflare')),
  CONSTRAINT "web_credentials_status_check" CHECK ("status" IN ('sin_probar', 'conectada', 'error'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "web_sites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "client_id" uuid REFERENCES "clients"("id") ON DELETE SET NULL,
  "name" varchar(160) NOT NULL,
  "kind" varchar(12) NOT NULL,
  "ownership" varchar(10) DEFAULT 'cliente' NOT NULL,
  "domain" varchar(253) NOT NULL,
  "status" varchar(16) DEFAULT 'borrador' NOT NULL,
  "repo" varchar(200),
  "worker_name" varchar(63),
  "connector_key_id" varchar(40),
  "connector_secret" text,
  "brief" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "provision" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "notes" text,
  "last_error" text,
  "created_by" varchar(120),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "web_sites_domain_unique" UNIQUE ("tenant_id", "domain"),
  CONSTRAINT "web_sites_kind_check" CHECK ("kind" IN ('astro', 'wordpress')),
  CONSTRAINT "web_sites_ownership_check" CHECK ("ownership" IN ('propia', 'cliente')),
  CONSTRAINT "web_sites_status_check" CHECK ("status" IN ('borrador', 'creando', 'desplegando', 'activa', 'error', 'pausada'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "web_operations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "site_id" uuid NOT NULL REFERENCES "web_sites"("id") ON DELETE CASCADE,
  "kind" varchar(24) NOT NULL,
  "status" varchar(12) NOT NULL,
  "summary" text DEFAULT '' NOT NULL,
  "detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "by" varchar(120) DEFAULT '' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "web_operations_status_check" CHECK ("status" IN ('ok', 'error', 'aviso', 'simulado'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_operations_site_idx" ON "web_operations" ("site_id", "created_at");
