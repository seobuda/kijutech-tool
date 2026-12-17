-- Registro de ejercicios del piloto. Sin referencias a cambios reales ni a resultados de campaña.
CREATE TABLE "ads_pilot_exercises" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "operation" integer NOT NULL CHECK ("operation" BETWEEN 1 AND 65),
  "revision" integer NOT NULL,
  "fingerprint" varchar(64) NOT NULL,
  "exercise" jsonb NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "ads_pilot_exercises_revision" UNIQUE ("tenant_id","account_id","user_id","operation","revision")
);
