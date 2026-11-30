-- Google Ads · conexión «Conectar con Google» (OAuth) y bloqueo de escrituras sin confirmación humana (30 nov 2026;
-- docs/ads/DISENO-TECNICO-ADS.md «Conexión OAuth y bloqueo de escrituras»). Aditiva: columnas anulables o con valor por
-- defecto y tablas nuevas. No toca ningún CHECK existente: el modo de conexión va en `connection_kind` (con `auth_mode`
-- intacto, que sigue diciendo «real / simulado / nada»). Idempotente (IF NOT EXISTS).

-- 1. Conexión OAuth propia de Ads (cliente propio, refresh token cifrado, correo del id_token).
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "connection_kind" varchar(20);
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_client_id" varchar(200);
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_client_secret_encrypted" text;
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_client_secret_iv" varchar(64);
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_refresh_token_encrypted" text;
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_refresh_token_iv" varchar(64);
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_email" varchar(255);
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_connected_at" timestamp;
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_connected_by" integer REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_status" varchar(20);
ALTER TABLE "ads_settings" ADD COLUMN IF NOT EXISTS "oauth_error" varchar(300);

-- 2. Desde qué MCC (o directamente) se entra a cada cuenta, con las rutas alternativas.
ALTER TABLE "ads_accounts" ADD COLUMN IF NOT EXISTS "login_customer_id" varchar(10);
ALTER TABLE "ads_accounts" ADD COLUMN IF NOT EXISTS "login_routes" jsonb DEFAULT '[]'::jsonb NOT NULL;

-- 3. Lo que ve el correo conectado (la pantalla «Elegir cuentas» sale de aquí; elegir una la pasa a ads_accounts).
CREATE TABLE IF NOT EXISTS "ads_oauth_discovery" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "customer_id" varchar(10) NOT NULL,
  "name" varchar(255),
  "currency" varchar(3),
  "time_zone" varchar(64),
  "status" varchar(20),
  "manager" boolean DEFAULT false NOT NULL,
  "is_test" boolean DEFAULT false NOT NULL,
  "direct" boolean DEFAULT false NOT NULL,
  "parent_names" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "login_customer_id" varchar(10),
  "login_routes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "simulated" boolean DEFAULT false NOT NULL,
  "seen_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_oauth_discovery_pk" PRIMARY KEY ("tenant_id", "customer_id")
);

-- 4. Plan de escritura guardado al «Aplicar» y billete de un solo uso al «Confirmar» (G2): se ejecutan LAS operaciones
-- guardadas, sin recalcular. Solo una persona crea un plan, y solo la misma persona lo confirma.
CREATE TABLE IF NOT EXISTS "ads_write_confirmations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "customer_id" varchar(10) NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" varchar(20) NOT NULL,
  "operations" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "ops_hash" varchar(64) NOT NULL,
  "summary" text NOT NULL,
  "lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "context" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" varchar(12) DEFAULT 'pendiente' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "expires_at" timestamp NOT NULL,
  "consumed_at" timestamp,
  "write_id" uuid,
  CONSTRAINT "ads_write_confirmations_kind_check" CHECK ("kind" IN ('negativas', 'deshacer', 'pausar', 'reanudar')),
  CONSTRAINT "ads_write_confirmations_status_check" CHECK ("status" IN ('pendiente', 'consumida', 'anulada', 'caducada'))
);
CREATE INDEX IF NOT EXISTS "ads_write_confirmations_tenant_idx" ON "ads_write_confirmations" ("tenant_id", "status", "created_at");

-- Quién confirmó cada escritura y con qué billete (columnas nuevas, sin tocar los CHECK de ads_write_log).
ALTER TABLE "ads_write_log" ADD COLUMN IF NOT EXISTS "confirmation_id" uuid;
ALTER TABLE "ads_write_log" ADD COLUMN IF NOT EXISTS "confirmed_by" integer REFERENCES "users"("id") ON DELETE SET NULL;

-- 5. Propuestas de pausa y de reanudación (I3, I4): la tarea del planificador ya no escribe, solo propone; una persona
-- confirma en el panel.
CREATE TABLE IF NOT EXISTS "ads_pause_proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "kind" varchar(10) NOT NULL,
  "campaign_native_id" varchar(24) NOT NULL,
  "campaign_name" varchar(255),
  "emergency_pause_id" uuid,
  "landing_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "reason" varchar(300) NOT NULL,
  "status" varchar(12) DEFAULT 'abierta' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "decided_at" timestamp,
  "decided_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "write_id" uuid,
  "closed_reason" varchar(300),
  CONSTRAINT "ads_pause_proposals_kind_check" CHECK ("kind" IN ('pausar', 'reanudar')),
  CONSTRAINT "ads_pause_proposals_status_check" CHECK ("status" IN ('abierta', 'confirmada', 'descartada', 'caducada'))
);
CREATE INDEX IF NOT EXISTS "ads_pause_proposals_tenant_idx" ON "ads_pause_proposals" ("tenant_id", "status", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "ads_pause_proposals_one_open" ON "ads_pause_proposals" ("account_id", "campaign_native_id", "kind") WHERE "status" = 'abierta';

-- 6. I4: la pausa automática deja de existir. Se apaga su interruptor (si se volviera al código anterior con rollback.sh,
-- `runEmergencyPauses` no pausaría nada nuevo). No borra datos: solo un interruptor.
UPDATE "ads_write_settings" SET "pause_enabled" = false WHERE "pause_enabled" = true;
