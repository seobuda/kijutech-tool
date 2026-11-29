-- Google Ads · lote 5A «Cuota y profesor de subasta» (29 nov 2026; docs/ads/REVISION-FABLE-29NOV.md D5 y G1). Aditiva.
-- La cuota de impresiones de cada campaña tal y como la enseña Google Ads (una fila por campaña y ventana, sin segmentar por
-- día): una foto al día de las ventanas de 7 y 30 días cerrados. Las cuotas son fracciones (0 a 1); Google entrega «< 10 %»
-- como 0,0999 y «> 90 %» como 0,9001, y se guardan tal cual (las traduce lib/ads/share.ts). null = Google no la da.
-- Idempotente (IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS "ads_campaign_share" (
  "id" bigserial PRIMARY KEY,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "campaign_native_id" varchar(24) NOT NULL,
  "snapshot_day" date NOT NULL,
  "window_days" smallint NOT NULL,
  "window_from" date NOT NULL,
  "window_to" date NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "impression_share" numeric(6, 4),
  "budget_lost" numeric(6, 4),
  "rank_lost" numeric(6, 4),
  "top_share" numeric(6, 4),
  "abs_top_share" numeric(6, 4),
  "exact_match_share" numeric(6, 4),
  "click_share" numeric(6, 4),
  "synced_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_campaign_share_unique" UNIQUE ("account_id", "campaign_native_id", "window_days", "snapshot_day"),
  CONSTRAINT "ads_campaign_share_window_check" CHECK ("window_days" IN (7, 30))
);
CREATE INDEX IF NOT EXISTS "ads_campaign_share_account_idx" ON "ads_campaign_share" ("account_id", "snapshot_day");
