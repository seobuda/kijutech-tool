ALTER TABLE "ads_write_confirmations" DROP CONSTRAINT "ads_write_confirmations_kind_check",
  ADD CONSTRAINT "ads_write_confirmations_kind_check" CHECK ("kind" IN ('negativas','deshacer','pausar','reanudar','laboratorio','alta_lab'));
--> statement-breakpoint
ALTER TABLE "ads_write_log" DROP CONSTRAINT "ads_write_log_origin_check", DROP CONSTRAINT "ads_write_log_lane_check",
  ADD CONSTRAINT "ads_write_log_origin_check" CHECK ("origin" IN ('negativas','deshacer','pausa_emergencia','reanudar','alta_lab')),
  ADD CONSTRAINT "ads_write_log_lane_check" CHECK ("lane" IN ('negativas','pausa','lab'));
--> statement-breakpoint
CREATE UNIQUE INDEX "ads_trial_once" ON "ads_write_log" ("account_id") WHERE "lane"='lab' AND "status" IN ('enviando','incierta','aplicada');
