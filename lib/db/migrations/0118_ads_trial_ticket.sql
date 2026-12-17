ALTER TABLE "ads_write_confirmations"
  DROP CONSTRAINT "ads_write_confirmations_kind_check",
  ADD CONSTRAINT "ads_write_confirmations_kind_check"
  CHECK ("kind" IN ('negativas', 'deshacer', 'pausar', 'reanudar', 'laboratorio'));
