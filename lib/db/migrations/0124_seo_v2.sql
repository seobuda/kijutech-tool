-- SEO v2 (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md). ADITIVA: solo tablas nuevas.
CREATE TABLE seo_project_settings (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  seo_assignee_id uuid,
  articles_assignee_id uuid,
  image_provider varchar(20) NOT NULL DEFAULT 'ninguno',
  image_budget_usd numeric(8,2) NOT NULL DEFAULT 0,
  auto_draft boolean NOT NULL DEFAULT false,
  updated_by varchar(120),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_project_settings_budget_check CHECK (image_budget_usd >= 0),
  CONSTRAINT seo_project_settings_provider_check CHECK (image_provider IN ('ninguno','gemini','simulado'))
);
--> statement-breakpoint
CREATE TABLE seo_content_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  url text NOT NULL,
  url_hash varchar(40) NOT NULL,
  title text,
  h1 text,
  page_type varchar(15) NOT NULL DEFAULT 'otra',
  intent varchar(15),
  role varchar(10) NOT NULL DEFAULT 'suelta',
  parent_id uuid REFERENCES seo_content_pages(id) ON DELETE SET NULL,
  topic varchar(200),
  topic_key varchar(80),
  main_query varchar(300),
  service varchar(200),
  clicks integer,
  impressions integer,
  position double precision,
  clicks_prev integer,
  metrics_to date,
  published_on date,
  words integer,
  inlinks integer,
  indexable boolean NOT NULL DEFAULT true,
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  classified_by varchar(10) NOT NULL DEFAULT 'reglas',
  locked text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  seen_at timestamp NOT NULL DEFAULT now(),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_content_pages_unique UNIQUE (project_id, url_hash),
  CONSTRAINT seo_content_pages_type_check CHECK (page_type IN ('transaccional','articulo','otra')),
  CONSTRAINT seo_content_pages_role_check CHECK (role IN ('servicio','pilar','satelite','suelta')),
  CONSTRAINT seo_content_pages_by_check CHECK (classified_by IN ('reglas','ia','persona'))
);
--> statement-breakpoint
CREATE INDEX seo_content_pages_project_idx ON seo_content_pages (project_id, active, page_type);
--> statement-breakpoint
CREATE INDEX seo_content_pages_parent_idx ON seo_content_pages (parent_id);
--> statement-breakpoint
CREATE TABLE seo_content_overlaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  page_a uuid NOT NULL REFERENCES seo_content_pages(id) ON DELETE CASCADE,
  page_b uuid NOT NULL REFERENCES seo_content_pages(id) ON DELETE CASCADE,
  score smallint NOT NULL,
  signals jsonb NOT NULL DEFAULT '{}'::jsonb,
  suggestion varchar(12) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'abierto',
  decision varchar(12),
  decided_by varchar(120),
  decided_at timestamp,
  note text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_content_overlaps_unique UNIQUE (project_id, page_a, page_b),
  CONSTRAINT seo_content_overlaps_order_check CHECK (page_a < page_b),
  CONSTRAINT seo_content_overlaps_suggestion_check CHECK (suggestion IN ('unir','diferenciar','dejar')),
  CONSTRAINT seo_content_overlaps_decision_check CHECK (decision IS NULL OR decision IN ('unir','diferenciar','dejar')),
  CONSTRAINT seo_content_overlaps_status_check CHECK (status IN ('abierto','decidido','resuelto'))
);
--> statement-breakpoint
CREATE TABLE seo_link_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  from_page uuid NOT NULL REFERENCES seo_content_pages(id) ON DELETE CASCADE,
  to_page uuid NOT NULL REFERENCES seo_content_pages(id) ON DELETE CASCADE,
  anchor varchar(200) NOT NULL,
  kind varchar(20) NOT NULL,
  reason text NOT NULL,
  priority smallint NOT NULL DEFAULT 2,
  status varchar(12) NOT NULL DEFAULT 'propuesto',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_link_suggestions_unique UNIQUE (project_id, from_page, to_page),
  CONSTRAINT seo_link_suggestions_kind_check CHECK (kind IN ('a_pilar','a_satelite','a_servicio')),
  CONSTRAINT seo_link_suggestions_status_check CHECK (status IN ('propuesto','hecho','descartado'))
);
--> statement-breakpoint
CREATE TABLE seo_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  brief_id uuid REFERENCES seo_briefs(id) ON DELETE CASCADE,
  kind varchar(12) NOT NULL DEFAULT 'nuevo',
  title varchar(300) NOT NULL,
  keyword varchar(200) NOT NULL,
  dedupe_key varchar(200) NOT NULL,
  topic_key varchar(80),
  intent varchar(15),
  role varchar(10) NOT NULL DEFAULT 'satelite',
  pillar_page_id uuid REFERENCES seo_content_pages(id) ON DELETE SET NULL,
  service_page_id uuid REFERENCES seo_content_pages(id) ON DELETE SET NULL,
  target_page_id uuid REFERENCES seo_content_pages(id) ON DELETE SET NULL,
  merge_page_id uuid REFERENCES seo_content_pages(id) ON DELETE SET NULL,
  why text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  value smallint NOT NULL DEFAULT 0,
  decision varchar(12) NOT NULL DEFAULT 'propuesta',
  assignee_id uuid,
  planned_on date,
  links jsonb NOT NULL DEFAULT '[]'::jsonb,
  final_html text,
  checks jsonb NOT NULL DEFAULT '[]'::jsonb,
  checked_at timestamp,
  decided_by varchar(120),
  decided_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_articles_dedupe_unique UNIQUE (project_id, dedupe_key),
  CONSTRAINT seo_articles_brief_unique UNIQUE (brief_id),
  CONSTRAINT seo_articles_kind_check CHECK (kind IN ('nuevo','actualizar','fusionar')),
  CONSTRAINT seo_articles_decision_check CHECK (decision IN ('propuesta','aprobada','descartada'))
);
--> statement-breakpoint
CREATE INDEX seo_articles_tenant_idx ON seo_articles (tenant_id, decision, planned_on);
--> statement-breakpoint
CREATE TABLE seo_article_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  article_id uuid NOT NULL REFERENCES seo_articles(id) ON DELETE CASCADE,
  slot varchar(12) NOT NULL,
  position smallint NOT NULL DEFAULT 0,
  after_heading varchar(300),
  prompt text NOT NULL,
  alt varchar(200) NOT NULL DEFAULT '',
  status varchar(12) NOT NULL DEFAULT 'pendiente',
  provider varchar(20),
  mime varchar(20),
  width integer,
  height integer,
  size_bytes integer,
  data bytea,
  cost_usd numeric(8,4) NOT NULL DEFAULT 0,
  simulated boolean NOT NULL DEFAULT false,
  wp_media_id integer,
  error text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_article_images_slot_unique UNIQUE (article_id, slot, position),
  CONSTRAINT seo_article_images_slot_check CHECK (slot IN ('portada','interior')),
  CONSTRAINT seo_article_images_status_check CHECK (status IN ('pendiente','generando','lista','fallida')),
  CONSTRAINT seo_article_images_mime_check CHECK (mime IS NULL OR mime IN ('image/webp','image/png','image/jpeg')),
  CONSTRAINT seo_article_images_size_check CHECK (size_bytes IS NULL OR size_bytes <= 5242880)
);
--> statement-breakpoint
CREATE TABLE seo_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  dedupe_key varchar(200) NOT NULL,
  origin varchar(12) NOT NULL,
  origin_ref varchar(80),
  title varchar(300) NOT NULL,
  why text NOT NULL,
  gain text NOT NULL,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  done_when text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  prepared jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence varchar(14) NOT NULL DEFAULT 'probable',
  level varchar(12) NOT NULL DEFAULT 'tu',
  priority smallint NOT NULL DEFAULT 2,
  minutes integer NOT NULL DEFAULT 30,
  assignee_id uuid,
  assigned_by varchar(120),
  status varchar(12) NOT NULL DEFAULT 'pendiente',
  due_on date,
  wait_until date,
  wait_reason varchar(20),
  request_ref varchar(60),
  request_url text,
  verify_on date,
  done_at timestamp,
  returns smallint NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_tasks_dedupe_unique UNIQUE (project_id, dedupe_key),
  CONSTRAINT seo_tasks_origin_check CHECK (origin IN ('plan','hallazgo','solape','enlaces','articulo','novedad','ensayo')),
  CONSTRAINT seo_tasks_confidence_check CHECK (confidence IN ('confirmado','probable','por_comprobar')),
  CONSTRAINT seo_tasks_level_check CHECK (level IN ('tu','revision','responsable')),
  CONSTRAINT seo_tasks_status_check CHECK (status IN ('pendiente','esperando','hecha','verificada','no_problema','cerrada')),
  CONSTRAINT seo_tasks_wait_check CHECK (wait_reason IS NULL OR wait_reason IN ('hoy_no','cliente','atascado'))
);
--> statement-breakpoint
CREATE INDEX seo_tasks_day_idx ON seo_tasks (tenant_id, status, assignee_id, priority);
--> statement-breakpoint
CREATE INDEX seo_tasks_verify_idx ON seo_tasks (tenant_id, status, verify_on);
--> statement-breakpoint
CREATE TABLE seo_task_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES seo_tasks(id) ON DELETE CASCADE,
  kind varchar(20) NOT NULL,
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  by_name varchar(120) NOT NULL,
  note text,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX seo_task_events_task_idx ON seo_task_events (task_id, created_at);
--> statement-breakpoint
CREATE TABLE seo_news_reviews (
  feed_item_id uuid PRIMARY KEY REFERENCES kb_feed_items(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  status varchar(12) NOT NULL DEFAULT 'nueva',
  note text,
  decided_by varchar(120),
  decided_at timestamp,
  CONSTRAINT seo_news_reviews_status_check CHECK (status IN ('nueva','tratada','no_aplica'))
);
--> statement-breakpoint
CREATE TABLE seo_news_impacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  feed_item_id uuid NOT NULL REFERENCES kb_feed_items(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  reason text NOT NULL,
  task_id uuid REFERENCES seo_tasks(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_news_impacts_unique UNIQUE (feed_item_id, project_id)
);
--> statement-breakpoint
CREATE TABLE seo_experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  feed_item_id uuid REFERENCES kb_feed_items(id) ON DELETE SET NULL,
  title varchar(200) NOT NULL,
  hypothesis text NOT NULL,
  change text NOT NULL,
  metric varchar(20) NOT NULL DEFAULT 'clics',
  test_urls text[] NOT NULL DEFAULT '{}',
  control_urls text[] NOT NULL DEFAULT '{}',
  starts_on date,
  ends_on date,
  status varchar(12) NOT NULL DEFAULT 'propuesto',
  result jsonb,
  conclusion text,
  created_by varchar(120),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_experiments_metric_check CHECK (metric IN ('clics','impresiones','posicion')),
  CONSTRAINT seo_experiments_status_check CHECK (status IN ('propuesto','en_marcha','terminado','descartado'))
);
--> statement-breakpoint
CREATE INDEX seo_news_impacts_project_idx ON seo_news_impacts (project_id);
--> statement-breakpoint
CREATE INDEX seo_experiments_project_idx ON seo_experiments (project_id, status);
