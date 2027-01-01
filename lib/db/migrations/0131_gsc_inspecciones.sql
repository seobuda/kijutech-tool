CREATE TABLE IF NOT EXISTS "gsc_inspections" (
	"property_id" integer NOT NULL REFERENCES "gsc_properties"("id") ON DELETE cascade,
	"url_hash" varchar(40) NOT NULL,
	"url" text NOT NULL,
	"reason" varchar(20) NOT NULL,
	"verdict" varchar(24),
	"coverage" varchar(200),
	"robots" varchar(40),
	"indexing" varchar(40),
	"fetch_state" varchar(40),
	"google_canonical" text,
	"user_canonical" text,
	"last_crawl" date,
	"rich" jsonb,
	"bad_since" timestamp,
	"checked_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "gsc_inspections_pk" PRIMARY KEY("property_id","url_hash")
);
--> statement-breakpoint
-- Los avisos abiertos de indexación pasan a su nuevo proceso: los detectores semanales ya no los llevan.
UPDATE "findings" SET "source" = 'seo.indexacion:gsc' WHERE "kind" = 'seo.not_indexed' AND "source" = 'seo.detectores:gsc';
