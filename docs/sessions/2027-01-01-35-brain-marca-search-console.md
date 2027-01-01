# Por qué cada página sale o no sale en Google
**Fecha:** 2027-01-01  
**Rama:** feature/marca-d-search-console  
**Commit:** 931065ca212f58a8d330675bdbabb0eae1b84638

## Qué se construyó
Encargo BRAIN-MARCA, tanda D, base `ab6d17ae` (en producción). Construye Opus 5.6. Plan y decisión en [PLAN-SEARCH-CONSOLE.md](../web/habilidades/PLAN-SEARCH-CONSOLE.md).

- **Proceso diario nuevo** (`lib/seo/indexacion/`): pregunta a Google por entre 30 y 200 páginas y guarda el motivo y la fecha. Antes se miraban 8 por semana y no se guardaba nada.
- **Cada motivo, su trabajo:** leída y no guardada va a ampliar contenido; aún no leída, a enlaces; con un bloqueo, a revisarla.
- **Calla** si ya hay trabajo abierto en esa página, si se acaba de mejorar, si Google aún no ha vuelto o si está bien así (redirección, duplicada).
- **Salud web** (`salud-panel.tsx`): «En Google: N de M páginas miradas» y la lista de las que no salen, con su motivo.
- `lib/agentes/metrics.ts`: la inspección trae también cómo abrió Google la página, su canonical y los resultados enriquecidos.
- `vigilancia.ts`: los detectores semanales ya no miran la indexación.

Mapa Visual: paso nuevo «Qué páginas están en Google y por qué no las demás». Comprobación pasada.

## Migraciones aplicadas
`0131_gsc_inspecciones.sql`, aditiva. Copia previa en local: `backups/backup_pre_gsc_inspecciones_20270101.sql.gz`.
```sql
CREATE TABLE IF NOT EXISTS "gsc_inspections" (
	"property_id" integer NOT NULL REFERENCES "gsc_properties"("id") ON DELETE cascade,
	"url_hash" varchar(40) NOT NULL,
	"url" text NOT NULL,
	"reason" varchar(20) NOT NULL,
	"verdict" varchar(24),
	"coverage" varchar(200),
	"robots" varchar(40),
	"indexing" varchar(40),
	"fetch_state" varchar(40),
	"google_canonical" text,
	"user_canonical" text,
	"last_crawl" date,
	"rich" jsonb,
	"bad_since" timestamp,
	"checked_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "gsc_inspections_pk" PRIMARY KEY("property_id","url_hash")
);
--> statement-breakpoint
-- Los avisos abiertos de indexación pasan a su nuevo proceso: los detectores semanales ya no los llevan.
UPDATE "findings" SET "source" = 'seo.indexacion:gsc' WHERE "kind" = 'seo.not_indexed' AND "source" = 'seo.detectores:gsc';
```

## Decisiones técnicas tomadas en auto mode
Protocolo de decisión con auditoría de Fable 5.2: seguir con cambios, todos aplicados.
- Las páginas salen del inventario de SEO, que ya sabe cuáles se pueden guardar y cuáles son legales o listados.
- El motivo sale de los campos con valores fijos. El texto de Google no está documentado: solo sirve para callar.
- Se esperan 21 días antes de avisar, salvo en la portada y las 7 páginas con más clics.
- «Google prefiere otra dirección» se enseña, pero aún no abre trabajo: falta decidir cuál manda.

## Qué verificar manualmente
- Salud web de un cliente con Search Console, al día siguiente de publicar: la línea «En Google» y su lista.
- En «Vigilancia automática», el proceso nuevo y su frecuencia.

## Pendientes detectados
- Próxima acción: sitemaps y errores de resultados enriquecidos, que ya se guardan.
- Sin verificar con Google real hasta que corra en producción. Las webs de prueba no tienen Search Console conectado.
- Una web de más de unas 5.000 páginas no da la vuelta en un mes.
