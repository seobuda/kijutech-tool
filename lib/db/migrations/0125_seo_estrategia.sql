-- Estrategia SEO (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md). ADITIVA: tablas nuevas y columnas que admiten nulo.
CREATE TABLE seo_strategy_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind varchar(12) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pendiente',
  starts_on date NOT NULL,
  doc jsonb NOT NULL,
  change jsonb,
  base_cycle_id uuid REFERENCES seo_cycles(id) ON DELETE CASCADE,
  line_id uuid REFERENCES seo_cycle_lines(id) ON DELETE CASCADE,
  objective_id uuid REFERENCES est_objectives(id) ON DELETE SET NULL,
  cycle_id uuid REFERENCES seo_cycles(id) ON DELETE SET NULL,
  decided_by varchar(120),
  decision_reason text,
  decided_at timestamp,
  created_by varchar(120) NOT NULL DEFAULT 'Brain',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_strategy_proposals_kind_check CHECK (kind IN ('inicial','siguiente','cambio')),
  CONSTRAINT seo_strategy_proposals_status_check CHECK (status IN ('pendiente','cambios','aprobada','rechazada','caducada')),
  CONSTRAINT seo_strategy_proposals_change_check CHECK (kind <> 'cambio' OR (change IS NOT NULL AND base_cycle_id IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX seo_strategy_proposals_open ON seo_strategy_proposals (project_id, (kind = 'cambio')) WHERE status IN ('pendiente','cambios');
--> statement-breakpoint
CREATE INDEX seo_strategy_proposals_tenant_idx ON seo_strategy_proposals (tenant_id, status, created_at);
--> statement-breakpoint
CREATE TABLE seo_strategy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cycle_id uuid NOT NULL REFERENCES seo_cycles(id) ON DELETE CASCADE,
  n smallint NOT NULL,
  kind varchar(12) NOT NULL,
  doc jsonb NOT NULL,
  summary varchar(400) NOT NULL,
  reason text,
  by_name varchar(120) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_strategy_versions_unique UNIQUE (cycle_id, n),
  CONSTRAINT seo_strategy_versions_kind_check CHECK (kind IN ('aprobada','cambio','tema','orden','prorroga','cierre','lectura'))
);
--> statement-breakpoint
CREATE INDEX seo_strategy_versions_project_idx ON seo_strategy_versions (project_id, created_at);
--> statement-breakpoint
CREATE TABLE seo_strategy_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cycle_id uuid REFERENCES seo_cycles(id) ON DELETE CASCADE,
  proposal_id uuid REFERENCES seo_strategy_proposals(id) ON DELETE CASCADE,
  bet varchar(40),
  body text NOT NULL,
  by_name varchar(120) NOT NULL,
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  answer text,
  answered_by varchar(120),
  answered_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX seo_strategy_notes_project_idx ON seo_strategy_notes (project_id, created_at);
--> statement-breakpoint
CREATE TABLE seo_client_needs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cycle_id uuid REFERENCES seo_cycles(id) ON DELETE CASCADE,
  need_key varchar(80) NOT NULL,
  bet varchar(40),
  title varchar(200) NOT NULL,
  detail text,
  required boolean NOT NULL DEFAULT true,
  due_on date,
  status varchar(12) NOT NULL DEFAULT 'pendiente',
  note text,
  by_name varchar(120) NOT NULL,
  resolved_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_client_needs_status_check CHECK (status IN ('pendiente','recibido','descartado'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX seo_client_needs_unique ON seo_client_needs (project_id, (coalesce(cycle_id, '00000000-0000-0000-0000-000000000000'::uuid)), need_key);
--> statement-breakpoint
CREATE TABLE seo_strategy_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cycle_id uuid REFERENCES seo_cycles(id) ON DELETE CASCADE,
  line_id uuid REFERENCES seo_cycle_lines(id) ON DELETE CASCADE,
  kind varchar(24) NOT NULL,
  dedupe_key varchar(160) NOT NULL,
  severity varchar(8) NOT NULL DEFAULT 'aviso',
  title varchar(200) NOT NULL,
  detail text NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'abierta',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  resolved_at timestamp,
  CONSTRAINT seo_strategy_alerts_unique UNIQUE (project_id, dedupe_key),
  CONSTRAINT seo_strategy_alerts_kind_check CHECK (kind IN ('datos','ejecucion','resultado','caida','relevo','cliente','resenas')),
  CONSTRAINT seo_strategy_alerts_severity_check CHECK (severity IN ('info','aviso','grave')),
  CONSTRAINT seo_strategy_alerts_status_check CHECK (status IN ('abierta','resuelta'))
);
--> statement-breakpoint
CREATE INDEX seo_strategy_alerts_tenant_idx ON seo_strategy_alerts (tenant_id, status, created_at);
--> statement-breakpoint
CREATE TABLE seo_review_programs (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  status varchar(10) NOT NULL DEFAULT 'activo',
  started_on date NOT NULL,
  baseline_votes integer,
  baseline_rating real,
  baseline_monthly real,
  review_url text,
  kit jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivered_on date,
  last_reminder_on date,
  updated_by varchar(120) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_review_programs_status_check CHECK (status IN ('activo','pausado','terminado'))
);
--> statement-breakpoint
CREATE TABLE seo_review_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  taken_on date NOT NULL,
  votes integer NOT NULL,
  rating real,
  by_name varchar(120) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_review_readings_unique UNIQUE (project_id, taken_on),
  CONSTRAINT seo_review_readings_votes_check CHECK (votes >= 0),
  CONSTRAINT seo_review_readings_rating_check CHECK (rating IS NULL OR rating BETWEEN 1 AND 5)
);
--> statement-breakpoint
ALTER TABLE seo_cycles ADD COLUMN objective_id uuid;
--> statement-breakpoint
ALTER TABLE seo_cycles ADD COLUMN proposal_id uuid;
--> statement-breakpoint
ALTER TABLE seo_cycles ADD COLUMN extended_until date;
--> statement-breakpoint
ALTER TABLE seo_cycle_lines ADD COLUMN carried_from uuid;
--> statement-breakpoint
ALTER TABLE seo_cycle_lines ADD COLUMN closed_at timestamp;
--> statement-breakpoint
ALTER TABLE seo_cycle_lines ADD COLUMN close_reason text;
--> statement-breakpoint
ALTER TABLE seo_cycle_lines ADD COLUMN verdict varchar(16);
--> statement-breakpoint
ALTER TABLE seo_tasks ADD COLUMN cycle_line_id uuid;
--> statement-breakpoint
ALTER TABLE seo_tasks ADD COLUMN actual_minutes integer;
