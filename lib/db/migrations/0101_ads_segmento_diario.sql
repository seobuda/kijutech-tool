-- Google Ads · bloque 3 (3 dic 2026): campaña × dispositivo × red por día, para el «¿por qué?» por dispositivo y red
-- (docs/ads/REDISENO-ADS.md §10.4). Aditiva e idempotente. Solo filas con impresiones; se guardan 400 días, como el detalle.
CREATE TABLE IF NOT EXISTS "ads_daily_segment" (
  "id" bigserial PRIMARY KEY,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "campaign_native_id" varchar(24) NOT NULL,
  "device" varchar(16) NOT NULL,
  "network" varchar(24) NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "cost" numeric(14, 2) DEFAULT '0' NOT NULL,
  "conversions" numeric(12, 2) DEFAULT '0' NOT NULL,
  "conversions_value" numeric(14, 2) DEFAULT '0' NOT NULL,
  "synced_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_daily_segment_unique" UNIQUE ("account_id", "campaign_native_id", "device", "network", "day")
);
CREATE INDEX IF NOT EXISTS "ads_daily_segment_account_idx" ON "ads_daily_segment" ("account_id", "day");
