CREATE TABLE ads_review_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES ads_accounts(id) ON DELETE CASCADE,
 kind varchar(12) NOT NULL CHECK (kind IN ('plan','hallazgo','vinculo')),
 source_id uuid NOT NULL,
 title text NOT NULL,
 note text NOT NULL CHECK (length(trim(note)) BETWEEN 12 AND 300),
 requested_by integer REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamp NOT NULL DEFAULT now(),
 outcome text CHECK (length(trim(outcome)) BETWEEN 12 AND 300),
 resolved_by integer REFERENCES users(id) ON DELETE SET NULL,
 resolved_at timestamp,
 CHECK ((resolved_at IS NULL) = (outcome IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX ads_review_open ON ads_review_requests(tenant_id,kind,source_id) WHERE resolved_at IS NULL;
--> statement-breakpoint
CREATE INDEX ads_review_inbox ON ads_review_requests(tenant_id,resolved_at,created_at);
