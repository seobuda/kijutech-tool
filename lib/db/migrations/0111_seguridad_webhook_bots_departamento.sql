-- Tanda 2 (10 dic 2026; docs/AUDITORIA-SEGURIDAD-11DIC.md, M1 llevado a los bots de departamento). Solo ADITIVA: una
-- columna anulable. Cada activación del webhook de un bot de departamento usa un secreto aleatorio nuevo; aquí se guarda
-- solo su huella SHA-256. Nula = bot activado antes de este cambio (se sigue aceptando el secreto antiguo derivado de
-- AUTH_SECRET hasta volver a guardar el bot, para no cortar el webhook al desplegar).
ALTER TABLE "ops_telegram_bots" ADD COLUMN IF NOT EXISTS "webhook_secret_hash" varchar(64);
