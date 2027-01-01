# Salir en las IA y conseguir enlaces
**Fecha:** 2027-01-02  
**Rama:** feature/marca-i-ia  
**Commit:** 0986dcce

Encargo BRAIN-MARCA, tanda I. Plan y auditoría (Fable 5.2): [PLAN-IA-Y-AUTORIDAD.md](../web/habilidades/PLAN-IA-Y-AUTORIDAD.md). Construye Opus 5.6.

## Qué se construyó
- `lib/seo/panel-ia/rules.ts` y `panel.ts`: preguntas para tiendas (categorías), revistas (temas) y búsquedas reales. Detecta los huecos: ocho respuestas de dos días sin salir y otra web parecida citada en más de la mitad.
- `seo.ai_question_gap` (técnica `respuesta_directa`): si la web ya tiene página, Brain puede ponerle la respuesta arriba. Dos a la vez y tres meses de espera tras arreglarla.
- `projects/[projectId]/ia/ia-panel.tsx`: qué hacer con cada hueco, encargar un artículo y las webs que más citan.
- `lib/seo/enlaces/` (reglas, motor y acciones) y `autoridad/enlaces-panel.tsx`: elegir webs, mirarlas, escribir el mensaje y comprobar si enlazan. Nunca escribe a nadie.
- `lib/seo/salud/origenes.ts`: los avisos de IA y de Autoridad no llegaban a Arreglos. Ahora sí.
- La habilidad `mudar` pasa a probada tras cambiar y deshacer diez direcciones en muynoni.com.
- Guía de la tarea de enlaces, Mapa Visual (`panel-ia`, `enlaces-pedir`), ESTADO y SEGUIMIENTO. La comprobación del mapa pasa.

## Migraciones aplicadas
`0133_enlaces.sql`, aditiva. Crea `seo_link_targets` y su índice. Copia previa local: `backups/backup_pre_enlaces_20270102.sql`.

```sql
-- Webs que pueden enlazar al cliente: qué se les escribe y si ya enlazan (2 ene 2027). Sin nombres ni correos de personas.
CREATE TABLE IF NOT EXISTS "seo_link_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
	"project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
	"domain" varchar(200) NOT NULL,
	"origin" varchar(12) NOT NULL,
	"their_url" text NOT NULL,
	"our_url" text,
	"reason" text,
	"note" text,
	"status" varchar(12) DEFAULT 'mirando' NOT NULL,
	"draft" jsonb,
	"contact_url" text,
	"sent_at" timestamp,
	"reminded_at" timestamp,
	"found_url" text,
	"nofollow" boolean,
	"checked_at" timestamp,
	"created_by" varchar(120),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "seo_link_targets_unique" UNIQUE("project_id","domain"),
	CONSTRAINT "seo_link_targets_origin_check" CHECK ("origin" IN ('mano', 'competencia', 'ia')),
	CONSTRAINT "seo_link_targets_status_check" CHECK ("status" IN ('mirando', 'lista', 'enviada', 'conseguida', 'perdida', 'descartada'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "seo_link_targets_status_idx" ON "seo_link_targets" USING btree ("tenant_id","status","checked_at");
```

## Decisiones técnicas tomadas en auto mode
- Se reutiliza la redacción de `lib/seo/prepara` (Opus, segunda pasada y reglas) en vez de otra propia.
- La dirección, el saludo y la firma los pone el programa, no la IA.
- «Enlazaba y se perdió» solo cubre los enlaces que Brain ya seguía: los datos de DataForSEO traen cuántas webs se pierden, no cuáles.
- Un hueco cuya pregunta pide una recomendación no abre trabajo en la web: se dice que cuenta más aparecer en las webs citadas.

## Qué verificar manualmente
- Posiciones → Asistentes de IA: «Proponer preguntas» en MuyNoni y DecoranWo.
- Autoridad → «Webs que pueden enlazar»: añadir una, leer el mensaje y copiarlo.

## Pendientes detectados
- Un hueco necesita respuestas de dos fechas: el primero no puede salir hasta pasados diez días de activar las preguntas.
- Sin verificar: cuánto cambia lo que citan los asistentes al mejorar la página, y cuántas webs no se dejan leer.
- Responder reseñas desde la ficha de Google: aplazado hasta conectar la ficha del cliente.
