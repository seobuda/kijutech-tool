-- Cabina del piloto (M1 del modelo operativo, 13 dic 2026; docs/M1-CABINA-PILOTO.md). Solo ADITIVA: cuatro tablas nuevas.
CREATE TABLE IF NOT EXISTS "ops_card_challenges" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "source_key" varchar(40) NOT NULL,
  "item_id" varchar(64) NOT NULL,
  "card_hash" varchar(64) NOT NULL,
  "about" varchar(10) NOT NULL,
  "options" jsonb NOT NULL,
  "answer" integer NOT NULL,
  "trap" boolean DEFAULT false NOT NULL,
  "expires_at" timestamp NOT NULL,
  "used_at" timestamp,
  "ok" boolean,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ops_card_challenges_about_check" CHECK ("about" IN ('resultado', 'porque'))
);
CREATE INDEX IF NOT EXISTS "ops_card_challenges_item_idx" ON "ops_card_challenges" ("tenant_id", "user_id", "source_key", "item_id");

CREATE TABLE IF NOT EXISTS "ops_card_traps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "source_key" varchar(40) NOT NULL,
  "item_id" varchar(64) NOT NULL,
  "task_type" varchar(40) NOT NULL,
  "family" varchar(20) NOT NULL,
  "field" varchar(20) NOT NULL,
  "original" text NOT NULL,
  "seeded" text NOT NULL,
  "status" varchar(12) DEFAULT 'activa' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "resolved_at" timestamp,
  CONSTRAINT "ops_card_traps_status_check" CHECK ("status" IN ('activa', 'detectada', 'aprobada', 'caducada')),
  CONSTRAINT "ops_card_traps_field_check" CHECK ("field" IN ('expected', 'context'))
);
CREATE INDEX IF NOT EXISTS "ops_card_traps_user_idx" ON "ops_card_traps" ("tenant_id", "user_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "ops_card_traps_active_unique" ON "ops_card_traps" ("tenant_id", "user_id") WHERE "status" = 'activa';

CREATE TABLE IF NOT EXISTS "ops_card_verifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "source_key" varchar(40) NOT NULL,
  "item_id" varchar(64) NOT NULL,
  "task_type" varchar(40) NOT NULL,
  "family" varchar(20) NOT NULL,
  "title" varchar(300) NOT NULL,
  "client_name" varchar(255),
  "href" varchar(500),
  "checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "executed_by" integer REFERENCES "users"("id") ON DELETE set null,
  "executed_at" timestamp DEFAULT now() NOT NULL,
  "due_at" timestamp NOT NULL,
  "reminded_at" timestamp,
  "status" varchar(12) DEFAULT 'pendiente' NOT NULL,
  "fix_mode" varchar(4),
  "category" varchar(30),
  "note" text,
  "minutes" integer,
  "opened_links" integer DEFAULT 0 NOT NULL,
  "verified_by" integer REFERENCES "users"("id") ON DELETE set null,
  "verified_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ops_card_verifications_status_check" CHECK ("status" IN ('pendiente', 'todo_bien', 'algo_mal', 'deshecha', 'no_puedo', 'caducada')),
  CONSTRAINT "ops_card_verifications_fix_check" CHECK ("fix_mode" IS NULL OR "fix_mode" IN ('ia', 'yo'))
);
CREATE INDEX IF NOT EXISTS "ops_card_verifications_status_idx" ON "ops_card_verifications" ("tenant_id", "status", "due_at");
CREATE INDEX IF NOT EXISTS "ops_card_verifications_type_idx" ON "ops_card_verifications" ("tenant_id", "task_type", "created_at");

CREATE TABLE IF NOT EXISTS "ops_pilot_calibration" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "user_id" integer REFERENCES "users"("id") ON DELETE set null,
  "family" varchar(20) NOT NULL,
  "task_type" varchar(40) NOT NULL,
  "kind" varchar(10) NOT NULL,
  "ok" boolean NOT NULL,
  "source_key" varchar(40),
  "item_id" varchar(64),
  "detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ops_pilot_calibration_kind_check" CHECK ("kind" IN ('pregunta', 'trampa', 'muestra'))
);
CREATE INDEX IF NOT EXISTS "ops_pilot_calibration_user_idx" ON "ops_pilot_calibration" ("tenant_id", "user_id", "family", "created_at");
