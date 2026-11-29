-- Google Ads · Avisos y tareas (29 nov 2026; docs/ads/DISENO-AVISOS-TAREAS.md, «Decisión final (v2)»). Aditiva: cinco
-- tablas nuevas de Ads y una columna anulable con su índice único parcial en ops_requests (clave de idempotencia de un
-- encargo pedido desde otro módulo, NewTaskInput.dedupeKey). Sin filas: por defecto todo sigue como antes (avisos al dueño
-- por Telegram y ninguna tarea automática). Idempotente (IF NOT EXISTS).

-- Quién recibe cada tipo de aviso y por dónde. Destino: «dueno», «gestor» (responsable del servicio de Google Ads del
-- cliente) o «p:<ficha de equipo>». Canales: «telegram», «email», los dos («telegram,email») o ninguno («»). Un tipo sin
-- filas va al dueño por Telegram.
CREATE TABLE IF NOT EXISTS "ads_alert_routes" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "kind" varchar(32) NOT NULL,
  "target" varchar(60) NOT NULL,
  "channels" varchar(20) DEFAULT '' NOT NULL,
  "updated_by" varchar(120),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_alert_routes_pk" PRIMARY KEY ("tenant_id", "kind", "target"),
  CONSTRAINT "ads_alert_routes_target_check" CHECK ("target" IN ('dueno', 'gestor') OR "target" ~ '^p:[0-9a-f-]{36}$'),
  CONSTRAINT "ads_alert_routes_channels_check" CHECK ("channels" IN ('', 'telegram', 'email', 'telegram,email'))
);

-- Ajustes por persona: el parte de la mañana (recibirlo o no y por dónde). Sin fila: el dueño por Telegram y cada persona
-- por Telegram si tiene algún tipo de aviso.
CREATE TABLE IF NOT EXISTS "ads_alert_people" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "target" varchar(60) NOT NULL,
  "parte_channels" varchar(20) DEFAULT 'telegram' NOT NULL,
  "updated_by" varchar(120),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_alert_people_pk" PRIMARY KEY ("tenant_id", "target"),
  CONSTRAINT "ads_alert_people_target_check" CHECK ("target" = 'dueno' OR "target" ~ '^p:[0-9a-f-]{36}$'),
  CONSTRAINT "ads_alert_people_channels_check" CHECK ("parte_channels" IN ('', 'telegram', 'email', 'telegram,email'))
);

-- Estado de cada entrega por persona y canal (también la vista previa de «qué le llegó a cada uno»). Una fila por
-- hallazgo, destino y canal; el parte, una por persona, día y canal (sin hallazgo). La clave lleva el hash de la causa.
CREATE TABLE IF NOT EXISTS "ads_alert_deliveries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "finding_id" uuid REFERENCES "ads_findings"("id") ON DELETE CASCADE,
  "target" varchar(60) NOT NULL,
  "channel" varchar(10) NOT NULL,
  "sort" varchar(12) NOT NULL,
  "key" varchar(200) NOT NULL,
  "day" date NOT NULL,
  "status" varchar(10) DEFAULT 'pendiente' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "last_error" text,
  "next_attempt_at" timestamp,
  "fell_back" boolean DEFAULT false NOT NULL,
  "sent_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_alert_deliveries_key_unique" UNIQUE ("tenant_id", "key"),
  CONSTRAINT "ads_alert_deliveries_channel_check" CHECK ("channel" IN ('telegram', 'email')),
  CONSTRAINT "ads_alert_deliveries_sort_check" CHECK ("sort" IN ('interrupcion', 'agrupado', 'parte', 'tecnico', 'prueba')),
  CONSTRAINT "ads_alert_deliveries_status_check" CHECK ("status" IN ('pendiente', 'enviado', 'fallido', 'omitido'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "ads_alert_deliveries_finding_unique" ON "ads_alert_deliveries" ("finding_id", "target", "channel") WHERE "finding_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "ads_alert_deliveries_tenant_idx" ON "ads_alert_deliveries" ("tenant_id", "target", "day");
CREATE INDEX IF NOT EXISTS "ads_alert_deliveries_retry_idx" ON "ads_alert_deliveries" ("tenant_id", "status") WHERE "status" = 'fallido';

-- Tarea por tipo de aviso: no / con aprobación / automática (solo hechos 1, 2, 3, 4 y 14), a quién y en cuántos días.
-- Sin fila: no se propone ninguna tarea.
CREATE TABLE IF NOT EXISTS "ads_task_rules" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "kind" varchar(32) NOT NULL,
  "mode" varchar(12) DEFAULT 'no' NOT NULL,
  "assignee" varchar(60),
  "due_days" integer,
  "updated_by" varchar(120),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_task_rules_pk" PRIMARY KEY ("tenant_id", "kind"),
  CONSTRAINT "ads_task_rules_mode_check" CHECK ("mode" IN ('no', 'aprobacion', 'automatica')),
  CONSTRAINT "ads_task_rules_assignee_check" CHECK ("assignee" IS NULL OR "assignee" IN ('gestor', 'dueno') OR "assignee" ~ '^p:[0-9a-f-]{36}$'),
  CONSTRAINT "ads_task_rules_due_check" CHECK ("due_days" IS NULL OR "due_days" BETWEEN 1 AND 60)
);

-- Propuesta de tarea: una por hallazgo (episodio). Se reclama con UPDATE … WHERE status = 'pendiente' RETURNING; aprobar
-- ejecuta «Encargar». Una que se quede en «creando» no se reintenta sola.
CREATE TABLE IF NOT EXISTS "ads_task_proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "finding_id" uuid NOT NULL REFERENCES "ads_findings"("id") ON DELETE CASCADE,
  "account_id" uuid REFERENCES "ads_accounts"("id") ON DELETE SET NULL,
  "client_id" uuid,
  "kind" varchar(32) NOT NULL,
  "cause_key" varchar(300) NOT NULL,
  "mode" varchar(12) NOT NULL,
  "status" varchar(12) DEFAULT 'pendiente' NOT NULL,
  "simulated" boolean DEFAULT false NOT NULL,
  "list_id" varchar(50),
  "assignee_id" varchar(50),
  "assignee_name" varchar(255),
  "due_date" date,
  "task_ref" varchar(64),
  "task_url" text,
  "message" text,
  "notice_key" varchar(200),
  "decided_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "decided_by_name" varchar(120),
  "decided_via" varchar(12),
  "decided_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_task_proposals_finding_unique" UNIQUE ("finding_id"),
  CONSTRAINT "ads_task_proposals_mode_check" CHECK ("mode" IN ('aprobacion', 'automatica')),
  CONSTRAINT "ads_task_proposals_status_check" CHECK ("status" IN ('pendiente', 'creando', 'creada', 'anotada', 'enlazada', 'descartada', 'caducada', 'fallida')),
  CONSTRAINT "ads_task_proposals_via_check" CHECK ("decided_via" IS NULL OR "decided_via" IN ('web', 'para_ti', 'telegram', 'automatica', 'encargar', 'sistema'))
);
CREATE INDEX IF NOT EXISTS "ads_task_proposals_status_idx" ON "ads_task_proposals" ("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "ads_task_proposals_cause_idx" ON "ads_task_proposals" ("tenant_id", "cause_key");

-- Operaciones: clave de idempotencia de un encargo pedido desde otro módulo (Ads: aprobar por tres vías a la vez).
ALTER TABLE "ops_requests" ADD COLUMN IF NOT EXISTS "source_key" varchar(200);
CREATE UNIQUE INDEX IF NOT EXISTS "ops_requests_source_key_unique" ON "ops_requests" ("tenant_id", "source_key") WHERE "source_key" IS NOT NULL;
