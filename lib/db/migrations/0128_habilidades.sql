ALTER TABLE "web_sites" ADD COLUMN IF NOT EXISTS "test_site" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "web_runs" ADD COLUMN IF NOT EXISTS "skill_hash" varchar(16);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "web_skill_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"site_id" uuid,
	"run_id" uuid,
	"skill" varchar(60) NOT NULL,
	"skill_version" integer DEFAULT 1 NOT NULL,
	"kind" varchar(16) NOT NULL,
	"url" text,
	"note" text,
	"before" text,
	"proposed" text,
	"by_name" varchar(120) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "web_skill_notes" ADD CONSTRAINT "web_skill_notes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "web_skill_notes" ADD CONSTRAINT "web_skill_notes_site_id_web_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."web_sites"("id") ON DELETE set null; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "web_skill_notes" ADD CONSTRAINT "web_skill_notes_run_id_web_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."web_runs"("id") ON DELETE set null; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_skill_notes_skill_idx" ON "web_skill_notes" USING btree ("tenant_id","skill","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_skill_notes_site_idx" ON "web_skill_notes" USING btree ("site_id","skill","created_at");
