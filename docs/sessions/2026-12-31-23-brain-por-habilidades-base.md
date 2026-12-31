# Brain por habilidades: la base
**Fecha:** 2026-12-31  
**Rama:** feature/habilidades-base  
**Commit:** c35e8805

## Qué se construyó
- `lib/web/habilidades/`: una carpeta por área y dentro una por trabajo, con ficha (`SKILL.md`), código y versión. Los nueve trabajos que ya hacía Brain están pasados a esta forma.
- `lib/core/areas-web.ts`: las 20 áreas de una web.
- `lib/web/habilidades/ia.ts`: Opus 5.6 con esfuerzo medio o alto según el trabajo, y una segunda pasada que empieza de cero.
- `lib/web/habilidades/contexto.ts` y `lib/seo/tareas/contexto-brain.ts`: Brain trabaja con la página entera, la ficha del cliente, la estrategia, las búsquedas reales y las páginas vecinas.
- `lib/web/runs/motor.ts`: topes, un turno por web con renovación, tres webs a la vez, aprobación previa en los tres primeros trabajos de una habilidad nueva y registro de lo aprobado, corregido y deshecho.
- `webs/trabajos/[id]`: otras opciones de título, a un clic. `webs/conectar`: trabajos agrupados por área e interruptor «Es una web de pruebas», solo para administradores.
- `scripts/habilidades.js` y `tests/web-habilidades.test.ts`: comprueban que toda habilidad tiene la misma forma.
- `docs/web/habilidades/`: plan, estado, y cómo se hace una habilidad.
- Mapa Visual actualizado; la comprobación pasa.

## Migraciones aplicadas
`0128_habilidades.sql`, aditiva. En local, con copia previa `backups/backup_pre_habilidades_20261231.sql`.
```sql
ALTER TABLE "web_sites" ADD COLUMN IF NOT EXISTS "test_site" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "web_runs" ADD COLUMN IF NOT EXISTS "skill_hash" varchar(16);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "web_skill_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"site_id" uuid,
	"run_id" uuid,
	"skill" varchar(60) NOT NULL,
	"skill_version" integer DEFAULT 1 NOT NULL,
	"kind" varchar(16) NOT NULL,
	"url" text,
	"note" text,
	"before" text,
	"proposed" text,
	"by_name" varchar(120) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "web_skill_notes" ADD CONSTRAINT "web_skill_notes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "web_skill_notes" ADD CONSTRAINT "web_skill_notes_site_id_web_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."web_sites"("id") ON DELETE set null; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "web_skill_notes" ADD CONSTRAINT "web_skill_notes_run_id_web_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."web_runs"("id") ON DELETE set null; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_skill_notes_skill_idx" ON "web_skill_notes" USING btree ("tenant_id","skill","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_skill_notes_site_idx" ON "web_skill_notes" USING btree ("site_id","skill","created_at");
```

## Decisiones técnicas tomadas en auto mode
- **SEO manda el contexto dentro del encargo.** Los módulos no se importan entre sí; si falta un dato, el encargo sale igual.
- **Una habilidad sin probar no trabaja en webs de clientes.** Lo bloquea el servidor, no la pantalla.
- **Las correcciones no cambian solas una habilidad.** Se guardan para mejorarla después con su examen.
- **Topes:** 5 $ por trabajo, 10 $ al día y 90 $ al mes en webs; 12 $ al día para todo Brain. Al llegar, se para la IA y lo demás sigue.

- **Hallazgos de las revisiones, corregidos:** elegir otro título ya no pierde la descripción; los topes de día y mes se cuentan por la fecha de cada llamada; un título elegido no se guarda como error; lo que viene de Google y del rastreo va marcado como dato de fuera; un bucle de redirecciones no se da por arreglado; una llamada cortada por tiempo cuenta lo máximo que pudo gastar.
- **Red de seguridad:** copia previa con cinco páginas o más, u obligada si el cambio se ve en toda la web. Tras cada cambio se comparan diseño, menú, pie, formularios e imágenes con lo que había; si falta algo, se deshace solo.
- **Examen común** (`tests/web-habilidades-examen.test.ts`): pasa por la habilidad entera con la IA real sobre webs inventadas. No corre en la batería ni al desplegar.

## Qué verificar manualmente
- Webs → Conectar una web → MuyNoni: los trabajos por área y el interruptor de pruebas.
- Una tarea de títulos: «Que lo haga Brain» y elegir otra opción.

## Pendientes detectados
- ID: BRAIN-HABILIDADES. Base `4960716d`. Construyó Opus 5.6. Revisiones y batería: ver el registro de control.
- Las habilidades pasadas a la nueva forma no se han repetido todavía en una web real con Opus 5.6.
- Próxima acción: plugin 2.1 y las habilidades nuevas, según `docs/web/habilidades/ESTADO.md`.
