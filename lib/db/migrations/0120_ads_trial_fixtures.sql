ALTER TABLE ads_write_confirmations DROP CONSTRAINT ads_write_confirmations_kind_check,
 ADD CONSTRAINT ads_write_confirmations_kind_check CHECK (kind IN ('negativas','deshacer','pausar','reanudar','laboratorio','alta_lab','crear_prueba','retirar_prueba'));
--> statement-breakpoint
ALTER TABLE ads_write_log DROP CONSTRAINT ads_write_log_origin_check, DROP CONSTRAINT ads_write_log_lane_check,
 ADD CONSTRAINT ads_write_log_origin_check CHECK (origin IN ('negativas','deshacer','pausa_emergencia','reanudar','alta_lab','crear_prueba','retirar_prueba')),
 ADD CONSTRAINT ads_write_log_lane_check CHECK (lane IN ('negativas','pausa','lab','ensayo'));
--> statement-breakpoint
CREATE UNIQUE INDEX ads_fixture_once ON ads_write_log(account_id,origin)
 WHERE lane='ensayo' AND status IN ('enviando','incierta','aplicada');
