-- Direcciones que han cambiado con Brain: la antigua y la nueva son la misma página (1 ene 2027).
CREATE TABLE IF NOT EXISTS "project_page_moves" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
	"project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
	"from_key" text NOT NULL,
	"from_url" text NOT NULL,
	"to_url" text NOT NULL,
	"moved_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "project_page_moves_pk" PRIMARY KEY("project_id","from_key")
);
