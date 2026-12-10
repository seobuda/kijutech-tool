-- Seguridad, noche del 11 dic 2026 (docs/AUDITORIA-SEGURIDAD-11DIC.md, M1). Solo ADITIVA: una columna anulable.
-- El webhook de Telegram pasa a usar un secreto aleatorio nuevo en cada activación; aquí se guarda solo su huella
-- SHA-256. Nula = webhook activado antes del arreglo (se sigue aceptando el secreto antiguo hasta reactivarlo).
-- `when` 1799980000000: la 0106 (fase 4 de la agencia) se construye a la vez en otra rama.
ALTER TABLE "ops_telegram_config" ADD COLUMN IF NOT EXISTS "webhook_secret_hash" varchar(64);
