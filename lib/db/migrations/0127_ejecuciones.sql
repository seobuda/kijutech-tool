-- Brain ejecuta trabajos en las webs (30 dic 2026; docs/web/DISENO-EJECUCIONES.md §4). ADITIVA: tablas y columnas nuevas.
CREATE TABLE web_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES web_sites(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  client_id uuid REFERENCES clients(id) ON DELETE SET NULL,
  recipe varchar(60) NOT NULL,
  recipe_version integer NOT NULL DEFAULT 1,
  origin_kind varchar(24) NOT NULL,
  origin_ref varchar(80),
  title varchar(300) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'preparando',
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_by varchar(120) NOT NULL,
  requested_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
  approved_by varchar(120),
  approved_by_user_id integer REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamp,
  plan_hash varchar(64),
  run_at timestamp,
  revert_at timestamp,
  drift_at timestamp,
  lease_token varchar(40),
  lease_until timestamp,
  failures integer NOT NULL DEFAULT 0,
  cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  error text,
  reviewed_by varchar(120),
  reviewed_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX web_runs_site_idx ON web_runs (site_id, status);
--> statement-breakpoint
CREATE INDEX web_runs_tenant_idx ON web_runs (tenant_id, status, updated_at);
--> statement-breakpoint
CREATE UNIQUE INDEX web_runs_origin_open_unique ON web_runs (tenant_id, origin_kind, origin_ref) WHERE origin_ref IS NOT NULL AND status IN ('programada','preparando','lista','aplicando','pausada','por_revisar','deshaciendo');
--> statement-breakpoint
CREATE TABLE web_run_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES web_runs(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  target_key varchar(300) NOT NULL,
  url text,
  label varchar(300) NOT NULL DEFAULT '',
  status varchar(24) NOT NULL DEFAULT 'pendiente',
  doubtful boolean NOT NULL DEFAULT false,
  reason text,
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  changes jsonb NOT NULL DEFAULT '[]'::jsonb,
  verify jsonb,
  variants jsonb,
  chosen_variant varchar(40),
  attempts integer NOT NULL DEFAULT 0,
  decided_by varchar(120),
  decided_at timestamp,
  note text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT web_run_items_target_unique UNIQUE (run_id, target_key)
);
--> statement-breakpoint
CREATE INDEX web_run_items_run_idx ON web_run_items (run_id, status, position);
--> statement-breakpoint
ALTER TABLE web_sites ADD COLUMN project_id uuid REFERENCES projects(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE web_sites ADD COLUMN exec_enabled boolean NOT NULL DEFAULT true;
--> statement-breakpoint
ALTER TABLE web_sites ADD COLUMN recipes_off jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE web_sites ADD COLUMN env jsonb NOT NULL DEFAULT '{}'::jsonb;
--> statement-breakpoint
ALTER TABLE web_sites ADD COLUMN checked_at timestamp;
--> statement-breakpoint
ALTER TABLE seo_tasks ADD COLUMN exec_ref uuid;
--> statement-breakpoint
ALTER TABLE seo_tasks ADD COLUMN exec_state varchar(24);
--> statement-breakpoint
INSERT INTO roles (name) VALUES ('responsable_seo') ON CONFLICT DO NOTHING;
