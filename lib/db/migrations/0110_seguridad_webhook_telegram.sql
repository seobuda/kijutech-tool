-- Seguridad, noche del 11 dic 2026 (docs/AUDITORIA-SEGURIDAD-11DIC.md, M1). Solo ADITIVA: una columna anulable.
-- El webhook de Telegram pasa a usar un secreto aleatorio nuevo en cada activación; aquí se guarda solo su huella
-- SHA-256. Nula = webhook activado antes del arreglo (se sigue aceptando el secreto antiguo hasta reactivarlo).
-- Era la 0107 (`when` 1799980000000); al fusionar en feature/agencia-autonoma pasó a 0110 (`when` 1800010000000), detrás de la 0109.
ALTER TABLE "ops_telegram_config" ADD COLUMN IF NOT EXISTS "webhook_secret_hash" varchar(64);
