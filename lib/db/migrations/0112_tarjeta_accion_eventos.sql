-- Tarjeta de Acción, F1 (13 dic 2026; docs/PLAN-TARJETA-ACCION.md §4.2, D1-D5 aprobadas por Enric). Solo ADITIVA: una
-- tabla nueva de eventos de solo añadir. No guarda estado (lo abierto lo dice siempre la fuente de cada tarjeta).
CREATE TABLE IF NOT EXISTS "ops_card_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "source_key" varchar(40) NOT NULL,
  "item_id" varchar(64) NOT NULL,
  "task_type" varchar(40) NOT NULL,
  "event" varchar(20) NOT NULL,
  "title" varchar(300),
  "client_name" varchar(255),
  "actor_user_id" integer REFERENCES "users"("id") ON DELETE set null,
  "actor_name" varchar(120),
  "reason" varchar(20),
  "note" text,
  "ms_to_decide" integer,
  "level" varchar(2),
  "message" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ops_card_events_event_check" CHECK ("event" IN ('aplicada', 'hecha_humano', 'descartada', 'deshecha', 'explicacion_confusa', 'fallo')),
  CONSTRAINT "ops_card_events_reason_check" CHECK ("reason" IS NULL OR "reason" IN ('ya_hecho', 'no_problema', 'no_encaja', 'dato_mal', 'ahora_no', 'otro')),
  CONSTRAINT "ops_card_events_level_check" CHECK ("level" IS NULL OR "level" IN ('N0', 'N1', 'N2', 'N3'))
);
CREATE INDEX IF NOT EXISTS "ops_card_events_type_idx" ON "ops_card_events" ("tenant_id", "task_type", "created_at");
CREATE INDEX IF NOT EXISTS "ops_card_events_item_idx" ON "ops_card_events" ("tenant_id", "source_key", "item_id");
CREATE INDEX IF NOT EXISTS "ops_card_events_recent_idx" ON "ops_card_events" ("tenant_id", "created_at");
