-- Webs que pueden enlazar al cliente: qué se les escribe y si ya enlazan (2 ene 2027). Sin nombres ni correos de personas.
CREATE TABLE IF NOT EXISTS "seo_link_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
	"project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
	"domain" varchar(200) NOT NULL,
	"origin" varchar(12) NOT NULL,
	"their_url" text NOT NULL,
	"our_url" text,
	"reason" text,
	"note" text,
	"status" varchar(12) DEFAULT 'mirando' NOT NULL,
	"draft" jsonb,
	"contact_url" text,
	"sent_at" timestamp,
	"reminded_at" timestamp,
	"found_url" text,
	"nofollow" boolean,
	"checked_at" timestamp,
	"created_by" varchar(120),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "seo_link_targets_unique" UNIQUE("project_id","domain"),
	CONSTRAINT "seo_link_targets_origin_check" CHECK ("origin" IN ('mano', 'competencia', 'ia')),
	CONSTRAINT "seo_link_targets_status_check" CHECK ("status" IN ('mirando', 'lista', 'enviada', 'conseguida', 'perdida', 'descartada'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "seo_link_targets_status_idx" ON "seo_link_targets" USING btree ("tenant_id","status","checked_at");
