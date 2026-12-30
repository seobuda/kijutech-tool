# Tareas en Brain: lista, ficha y checklist
**Fecha:** 2026-12-30  
**Rama:** feature/tareas-brain  
**Commit:** 64bce97f

Encargo TAREAS-BRAIN. Diseño: [ESPECIFICACION-TAREAS](../tareas/ESPECIFICACION-TAREAS.md). Base: `7d7229ee` (producción).

## Qué se construyó
- `components/tareas/`: piezas comunes a cualquier departamento (lista, marco de la ficha, ficha, checklist, explicación, comentarios, filtros, iconos). No importan módulos.
- `lib/seo/tareas/guia.ts` y `guia-fichas.ts`: explicación para quien empieza, por técnica y origen. Títulos naturales. Sin IA.
- `lib/seo/tareas/rules.ts`, `tareas.ts`, `comprobar.ts`, `comprobar-rules.ts`: puntos, marcas, avance, comentarios, tiempo, historial y qué punto se desmarca.
- `lib/seo/tareas-actions.ts`: cinco acciones nuevas, todas con permiso de edición.
- `app/(dashboard)/dashboard/seo/page.tsx`: Mi día y Departamento sobre la misma lista. `seo/historial/page.tsx`: historial. `_ui/lista.tsx`, `_ui/tarea.tsx`, `_ui/respuestas.tsx`, `_ui/comprobacion.tsx`.
- `projects/[projectId]/tareas/page.tsx`: la misma lista y ficha, con su historial. `seo/supervision/page.tsx`: usa la lista común.
- Mapa Visual (`lib/seo/salud/process-map.ts`) actualizado; la comprobación pasa.

## Migraciones aplicadas
`0126_seo_tareas_checklist.sql` (aditiva):

```sql
-- Tareas en Brain (29 dic 2026; docs/tareas/ESPECIFICACION-TAREAS.md §4). ADITIVA: puntos del checklist y cuáles están hechos.
ALTER TABLE seo_tasks ADD COLUMN points jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE seo_tasks ADD COLUMN marks jsonb NOT NULL DEFAULT '{}'::jsonb;
```

## Decisiones técnicas tomadas en auto mode
- **La ficha se abre con `?tarea=id` en la misma página.** «Atrás» funciona y el enlace se comparte.
- **La explicación se calcula al pintar y no se guarda.** Corregir un texto vale para todas las tareas a la vez.
- **El tipo se deduce del origen y la técnica**, sin columna nueva.
- **Puntos por página** solo si la técnica se hace página a página y hay entre 2 y 60. Con más, la tarea se trabaja entera.
- **Comentarios en `seo_task_events`**, sin tabla nueva.
- **Sin índice nuevo**: el volumen actual es bajo. Revisar si el historial pasa de unos miles de tareas.
- **Tipos completos antes de publicar.** El ensayo de compilación se quedó sin memoria: con las pruebas, la comprobación de tipos pasaba de los 3 GB del Dockerfile (la versión en producción ya iba al borde). La imagen comprueba ahora solo la aplicación (`tsconfig.build.json`, 2,55 GB) y `test-commit.sh` y `deploy.sh` comprueban el proyecto entero. No se ha tocado el Dockerfile.
- **La explicación sale abierta**, aunque pase de 60 palabras sobre el pliegue. Excepción escrita en la especificación §6, a confirmar por Enric.
- **T5 fuera** (otros departamentos y crear tareas a mano): lo decide Enric.

## Revisión
Construyó Opus 5.6. Rango `7d7229ee` → `64bce97f`. Lo posterior son solo documentos.

- **`revisor-codigo` (Sonnet 5.6): APROBAR.** Tres vueltas. Primera: un hallazgo medio (el tiempo apuntado desde la lista se perdía en tareas que volvían) y cuatro menores. Todo corregido.
- **`auditor-ux` (Fable 5.2): APROBAR.** Dos vueltas. Primera: cuatro medios y ocho bajos; corregidos los que no son decisión de producto.
- La batería encontró dos acciones que comprobaban el permiso a través de otra. Corregido.
- Mirado en navegador con la cuenta DEMO: 1440, 1024 y 390, claro y oscuro, sin errores de consola ni desbordes.

## Qué verificar manualmente
1. `/dashboard/seo`: abrir una tarea por su título, cambiar entre ventana, al lado y completa.
2. Marcar puntos y ver subir el porcentaje. Pulsar el círculo y probar «Deshacer».
3. «Departamento»: filtrar por cliente y persona. «Historial»: buscar una tarea antigua.
4. Que Jesús lea la explicación de una tarea de enlaces y diga si le basta.

## Pendientes detectados
- **Decide Enric:** si la explicación sigue abierta, y si la entrada «Mi día» de la columna pasa a llamarse «Tareas».
- Al terminar una tarea entra otra en el día y «quedan» puede subir. Ya pasaba. Valorar fijar el total por la mañana.
- Al marcar con el círculo se lee dos veces que Brain está comprobando. En «Al lado» hay cinco tamaños de letra. Menores.
- La receta de `enlazado_interno` recibe también enlaces con texto genérico («haz clic aquí»), que es otro trabajo: pide técnica propia.
- `optimizar_ficha_zona` pide reseñas que mencionen servicio y población: puede chocar con las normas de Google (sin verificar). La explicación no lo recoge.
- Posible duplicado al pulsar dos veces en `createExperimentAction` (`lib/seo/novedades-actions.ts`).
- Medir a las dos semanas, por tipo de tarea, cuántas vuelven y cuántas piden ayuda.
