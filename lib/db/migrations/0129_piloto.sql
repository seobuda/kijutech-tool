ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_on" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_user_id" integer;--> statement-breakpoint
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_by" varchar(120);--> statement-breakpoint
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_at" timestamp;--> statement-breakpoint
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_note" varchar(300);--> statement-breakpoint
ALTER TABLE "seo_tasks" ADD COLUMN IF NOT EXISTS "exec_tries" jsonb DEFAULT '[]'::jsonb NOT NULL;
