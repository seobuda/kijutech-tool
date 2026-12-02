-- Google Ads · rediseño E6 (2 dic 2026; docs/ads/REDISENO-ADS.md §9 «Datos nuevos»). Aditiva e idempotente.
-- Hechos diarios por grupo de anuncios, palabra clave y anuncio (solo filas con impresiones; las métricas en columnas, nada de
-- jsonb, porque se ordenan y se suman), una tabla de dimensión con el nombre, el texto, la concordancia y el estado de cada
-- pieza (el id de criterio solo es único dentro de su grupo), y la foto diaria de las cuotas de la ventana de 30 días para lo
-- que no se puede sumar (cuota, parte superior, primera posición, perdida por ranking), como ads_campaign_share.
-- Las cuotas son fracciones (0 a 1); «< 10 %» llega como 0,0999 y «> 90 %» como 0,9001 y se guardan tal cual. null = Google no
-- la da (pocas impresiones).
CREATE TABLE IF NOT EXISTS "ads_daily_ad_group" (
  "id" bigserial PRIMARY KEY,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "campaign_native_id" varchar(24) NOT NULL,
  "ad_group_native_id" varchar(24) NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "cost" numeric(14, 2) DEFAULT '0' NOT NULL,
  "conversions" numeric(12, 2) DEFAULT '0' NOT NULL,
  "conversions_value" numeric(14, 2) DEFAULT '0' NOT NULL,
  "synced_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_daily_ad_group_unique" UNIQUE ("account_id", "ad_group_native_id", "day")
);
CREATE INDEX IF NOT EXISTS "ads_daily_ad_group_account_idx" ON "ads_daily_ad_group" ("account_id", "day");

CREATE TABLE IF NOT EXISTS "ads_daily_keyword" (
  "id" bigserial PRIMARY KEY,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "campaign_native_id" varchar(24) NOT NULL,
  "ad_group_native_id" varchar(24) NOT NULL,
  "criterion_id" varchar(24) NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "cost" numeric(14, 2) DEFAULT '0' NOT NULL,
  "conversions" numeric(12, 2) DEFAULT '0' NOT NULL,
  "conversions_value" numeric(14, 2) DEFAULT '0' NOT NULL,
  "synced_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_daily_keyword_unique" UNIQUE ("account_id", "ad_group_native_id", "criterion_id", "day")
);
CREATE INDEX IF NOT EXISTS "ads_daily_keyword_account_idx" ON "ads_daily_keyword" ("account_id", "day");

CREATE TABLE IF NOT EXISTS "ads_daily_ad" (
  "id" bigserial PRIMARY KEY,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "campaign_native_id" varchar(24) NOT NULL,
  "ad_group_native_id" varchar(24) NOT NULL,
  "ad_id" varchar(24) NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "cost" numeric(14, 2) DEFAULT '0' NOT NULL,
  "conversions" numeric(12, 2) DEFAULT '0' NOT NULL,
  "conversions_value" numeric(14, 2) DEFAULT '0' NOT NULL,
  "synced_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_daily_ad_unique" UNIQUE ("account_id", "ad_group_native_id", "ad_id", "day")
);
CREATE INDEX IF NOT EXISTS "ads_daily_ad_account_idx" ON "ads_daily_ad" ("account_id", "day");

-- Dimensión: una fila por pieza (nivel «grupo», «palabra» o «anuncio»). entity_id = '' para el grupo, el id de criterio para
-- la palabra y el id del anuncio para el anuncio.
CREATE TABLE IF NOT EXISTS "ads_detail_entity" (
  "id" bigserial PRIMARY KEY,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "level" varchar(8) NOT NULL,
  "campaign_native_id" varchar(24) NOT NULL,
  "ad_group_native_id" varchar(24) NOT NULL,
  "entity_id" varchar(24) DEFAULT '' NOT NULL,
  "name" varchar(300),
  "match_type" varchar(12),
  "status" varchar(16),
  "ad_type" varchar(40),
  "ad_strength" varchar(16),
  "final_url" text,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_detail_entity_unique" UNIQUE ("account_id", "level", "ad_group_native_id", "entity_id"),
  CONSTRAINT "ads_detail_entity_level_check" CHECK ("level" IN ('grupo', 'palabra', 'anuncio'))
);
CREATE INDEX IF NOT EXISTS "ads_detail_entity_account_idx" ON "ads_detail_entity" ("account_id", "level");

-- Foto diaria de lo no sumable de la ventana (por grupo y por palabra), tal y como lo da Google para la ventana entera.
CREATE TABLE IF NOT EXISTS "ads_detail_window" (
  "id" bigserial PRIMARY KEY,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "level" varchar(8) NOT NULL,
  "ad_group_native_id" varchar(24) NOT NULL,
  "entity_id" varchar(24) DEFAULT '' NOT NULL,
  "snapshot_day" date NOT NULL,
  "window_days" smallint NOT NULL,
  "window_from" date NOT NULL,
  "window_to" date NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "impression_share" numeric(6, 4),
  "top_share" numeric(6, 4),
  "abs_top_share" numeric(6, 4),
  "rank_lost" numeric(6, 4),
  "synced_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_detail_window_unique" UNIQUE ("account_id", "level", "ad_group_native_id", "entity_id", "window_days", "snapshot_day"),
  CONSTRAINT "ads_detail_window_level_check" CHECK ("level" IN ('grupo', 'palabra')),
  CONSTRAINT "ads_detail_window_days_check" CHECK ("window_days" IN (7, 30))
);
CREATE INDEX IF NOT EXISTS "ads_detail_window_account_idx" ON "ads_detail_window" ("account_id", "snapshot_day");
