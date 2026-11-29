-- Google Ads · lote 3A «Cupo y descarga» (29 nov 2026; docs/ads/PLAN-HASTA-CUENTA-REAL.md R1 y R8). Aditiva.
-- Operaciones del día por clase de cupo y tipo de trabajo, y las aplazadas por su techo, para ver en Ajustes qué gasta el
-- cupo y cuánto se aplazó. Las filas antiguas quedan con '{}' (sin desglose).
ALTER TABLE "ads_api_usage" ADD COLUMN IF NOT EXISTS "by_kind" jsonb DEFAULT '{}'::jsonb NOT NULL;
