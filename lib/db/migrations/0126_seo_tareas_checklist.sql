-- Tareas en Brain (29 dic 2026; docs/tareas/ESPECIFICACION-TAREAS.md §4). ADITIVA: puntos del checklist y cuáles están hechos.
ALTER TABLE seo_tasks ADD COLUMN points jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE seo_tasks ADD COLUMN marks jsonb NOT NULL DEFAULT '{}'::jsonb;
