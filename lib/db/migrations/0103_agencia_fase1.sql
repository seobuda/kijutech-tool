-- Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §3.1 y «Auditoría»). Solo ADITIVA.
-- G1: es la 0103 (la 0102 es de feature/agente-web). Quien fusione en segundo lugar renumera y pone un `when` mayor.
-- M5: el único de las asignaciones es PARCIAL (solo las abiertas), para poder reasignar algo que se reabre.
-- M2: decided_how en ops_agent_actions (dueno, delegado, plazo, ia): la escalera solo cuenta lo del dueño.
-- M6: columna para el motivo pendiente en ops_telegram_pending (el kind es varchar(20) y no cabe un uuid).

CREATE TABLE IF NOT EXISTS "ops_approval_policies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "source_key" varchar(40) NOT NULL,
  "scope_key" varchar(120) DEFAULT '*' NOT NULL,
  "stages" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "default_action" varchar(10) DEFAULT 'escalar' NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "updated_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ops_approval_policies_scope_unique" UNIQUE ("tenant_id", "source_key", "scope_key"),
  CONSTRAINT "ops_approval_policies_default_check" CHECK ("default_action" IN ('escalar', 'descartar', 'hacer', 'esperar'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ops_approval_assignments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "source_key" varchar(40) NOT NULL,
  "item_id" varchar(64) NOT NULL,
  "policy_id" uuid REFERENCES "ops_approval_policies"("id") ON DELETE SET NULL,
  "title" varchar(300) DEFAULT '' NOT NULL,
  "action_class" varchar(10) NOT NULL,
  "stage" integer DEFAULT 0 NOT NULL,
  "assignee_type" varchar(8) NOT NULL,
  "assignee_key" varchar(60),
  "assignee_name" varchar(255),
  "due_at" timestamp,
  "paused_until" timestamp,
  "default_action" varchar(10) NOT NULL,
  "status" varchar(10) DEFAULT 'abierta' NOT NULL,
  "decision" varchar(10),
  "decided_by_name" varchar(255),
  "decided_via" varchar(10),
  "note" text,
  "history" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "notified_at" timestamp,
  "closed_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ops_approval_assignments_class_check" CHECK ("action_class" IN ('leer', 'preparar', 'interno', 'enviar', 'gastar', 'publicar', 'borrar', 'nunca')),
  CONSTRAINT "ops_approval_assignments_type_check" CHECK ("assignee_type" IN ('persona', 'ia', 'dueno')),
  CONSTRAINT "ops_approval_assignments_default_check" CHECK ("default_action" IN ('escalar', 'descartar', 'hacer', 'esperar')),
  CONSTRAINT "ops_approval_assignments_status_check" CHECK ("status" IN ('abierta', 'decidida', 'vencida', 'cerrada', 'error')),
  CONSTRAINT "ops_approval_assignments_decision_check" CHECK ("decision" IS NULL OR "decision" IN ('aprobar', 'rechazar', 'escalar')),
  CONSTRAINT "ops_approval_assignments_via_check" CHECK ("decided_via" IS NULL OR "decided_via" IN ('telegram', 'panel', 'plazo', 'ia', 'fuera'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ops_approval_assignments_open_unique" ON "ops_approval_assignments" ("tenant_id", "source_key", "item_id") WHERE "status" = 'abierta';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ops_approval_assignments_due_idx" ON "ops_approval_assignments" ("tenant_id", "status", "due_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ops_approval_assignments_assignee_idx" ON "ops_approval_assignments" ("tenant_id", "assignee_key", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ops_approval_assignments_item_idx" ON "ops_approval_assignments" ("tenant_id", "source_key", "item_id", "created_at");
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "tool" varchar(64);
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "agent_key" varchar(40);
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "action_class" varchar(10);
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "decision_note" text;
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "decided_how" varchar(10);
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "verify_status" varchar(14);
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "verify_detail" varchar(500);
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "verified_at" timestamp;
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "reverted_at" timestamp;
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD COLUMN IF NOT EXISTS "reverted_by_name" varchar(255);
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD CONSTRAINT "ops_agent_actions_how_check" CHECK ("decided_how" IS NULL OR "decided_how" IN ('dueno', 'delegado', 'plazo', 'ia'));
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD CONSTRAINT "ops_agent_actions_verify_check" CHECK ("verify_status" IS NULL OR "verify_status" IN ('pendiente', 'ok', 'fallo', 'sin_comprobar'));
--> statement-breakpoint
ALTER TABLE "ops_agent_actions" ADD CONSTRAINT "ops_agent_actions_class_check" CHECK ("action_class" IS NULL OR "action_class" IN ('leer', 'preparar', 'interno', 'enviar', 'gastar', 'publicar', 'borrar', 'nunca'));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ops_agent_actions_tool_idx" ON "ops_agent_actions" ("tenant_id", "tool", "agent_key", "created_at");
--> statement-breakpoint
-- Relleno aditivo de lo que ya existe (solo columnas nuevas, solo filas de herramientas de agente).
UPDATE "ops_agent_actions" SET "tool" = left("proposal"->>'tool', 64), "agent_key" = left("proposal"->>'agent', 40) WHERE "kind" = 'agent_tool' AND "tool" IS NULL;
--> statement-breakpoint
ALTER TABLE "ops_telegram_pending" ADD COLUMN IF NOT EXISTS "approval_assignment_id" uuid REFERENCES "ops_approval_assignments"("id") ON DELETE CASCADE;
