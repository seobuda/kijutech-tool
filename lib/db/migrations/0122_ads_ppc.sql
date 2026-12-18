ALTER TABLE ads_write_confirmations DROP CONSTRAINT ads_write_confirmations_kind_check,
 ADD CONSTRAINT ads_write_confirmations_kind_check CHECK (kind IN ('negativas','deshacer','pausar','reanudar','laboratorio','alta_lab','crear_prueba','retirar_prueba','ppc'));
--> statement-breakpoint
ALTER TABLE ads_write_log DROP CONSTRAINT ads_write_log_origin_check, DROP CONSTRAINT ads_write_log_lane_check,
 ADD CONSTRAINT ads_write_log_origin_check CHECK (origin IN ('negativas','deshacer','pausa_emergencia','reanudar','alta_lab','crear_prueba','retirar_prueba','ppc')),
 ADD CONSTRAINT ads_write_log_lane_check CHECK (lane IN ('negativas','pausa','lab','ensayo','ppc'));
--> statement-breakpoint
ALTER TABLE ads_write_accounts ADD COLUMN ppc_enabled boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE UNIQUE INDEX ads_ppc_confirmation_once ON ads_write_log(confirmation_id) WHERE origin='ppc';
