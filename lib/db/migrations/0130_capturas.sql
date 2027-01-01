CREATE TABLE IF NOT EXISTS "web_run_shots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
	"run_id" uuid NOT NULL REFERENCES "web_runs"("id") ON DELETE cascade,
	"item_id" uuid NOT NULL REFERENCES "web_run_items"("id") ON DELETE cascade,
	"attempt" integer DEFAULT 0 NOT NULL,
	"phase" varchar(10) NOT NULL,
	"url" text NOT NULL,
	"status" varchar(12) DEFAULT 'pendiente' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"metrics" jsonb,
	"mime" varchar(20),
	"width" integer,
	"height" integer,
	"size_bytes" integer,
	"data" "bytea",
	"error" varchar(300),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "web_run_shots_unique" UNIQUE("item_id","attempt","phase"),
	CONSTRAINT "web_run_shots_phase_check" CHECK ("phase" IN ('antes','despues')),
	CONSTRAINT "web_run_shots_status_check" CHECK ("status" IN ('pendiente','vista','no_vista','descartada')),
	CONSTRAINT "web_run_shots_mime_check" CHECK ("mime" IS NULL OR "mime" IN ('image/webp','image/png','image/jpeg')),
	CONSTRAINT "web_run_shots_size_check" CHECK ("size_bytes" IS NULL OR "size_bytes" <= 2097152)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_run_shots_run_idx" ON "web_run_shots" ("run_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_run_shots_tenant_idx" ON "web_run_shots" ("tenant_id","created_at");
