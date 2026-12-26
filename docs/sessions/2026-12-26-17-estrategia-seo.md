# Estrategia SEO por cliente
**Fecha:** 2026-12-26  
**Rama:** feature/estrategia-seo  
**Commit:** 1845addb (último de código; base c8ad8a86)

ID del encargo: ESTRATEGIA-SEO. Especificación: [ESTRATEGIA-ESPECIFICACION](../seo/ESTRATEGIA-ESPECIFICACION.md).

## Qué se construyó
Cada cliente de SEO tiene una estrategia por trimestre: Brain la propone con datos, Enric la aprueba, Jesús y Mayi la ejecutan y Brain vigila si funciona. Todo con reglas, sin gasto nuevo de IA.

- **Propuesta** (`lib/seo/estrategia/propuesta.ts`, `propuesta-rules.ts`, `temas.ts`, `playbooks.ts`, `prevision-rules.ts`, `areas-rules.ts`, `caso-rules.ts`): de una a tres apuestas con temas, horas, previsión, riesgos y lo que no se hace.
- **Aprobar, pedir cambios, rechazar y objetivo** (`aprobar.ts`, `objetivo.ts`, `ciclos.ts`, `lib/seo/estrategia-actions.ts`).
- **Seguimiento, avisos, cambio de apuesta, relevo y prórroga** (`seguimiento.ts`, `seguimiento-rules.ts`, `avisos.ts`, `cambio.ts`, `relevo.ts`, `pasada.ts`).
- **Cierre, historial, aprendizaje y resumen para el cliente** (`cierre.ts`, `historial.ts`, `aprendizaje.ts`, `resumen-cliente.ts`).
- **Reseñas** (`lib/seo/resenas`): programa aparte, nunca apuesta. No envía nada.
- **Pantallas** (`app/(dashboard)/dashboard/projects/[projectId]/estrategia`): La estrategia, Seguimiento, Historial, Reseñas y Rumbo del año; cambios en Resumen, Ficha local, Clientes, Supervisión, Mi día y la tarea.
- **Tareas**: a qué apuesta sirven, tiempo real, dudas (`notas.ts`) y lo que debe el cliente (`necesidades.ts`).
- **DEMO** (`lib/seo/demo/estrategias.ts`): un cliente inventado por caso.
- **Arreglo de un fallo que ya está en producción** (`lib/seo/jefe/expediente.ts`): el plan anual fallaba en clientes con Search Console conectado, porque leía una columna que no existe.
- **Mapa Visual, ESTADO, Seguimiento y Pendientes** actualizados; `check-architecture-map` pasa.

## Migraciones aplicadas
`0125_seo_estrategia.sql`, aditiva. Aplicada en las bases de prueba y en `kijutech_db` (copia previa: `backups/backup_pre_estrategia_seo_20261226.sql`). En producción, solo al desplegar.

```sql
-- Estrategia SEO (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md). ADITIVA: tablas nuevas y columnas que admiten nulo.
CREATE TABLE seo_strategy_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind varchar(12) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pendiente',
  starts_on date NOT NULL,
  doc jsonb NOT NULL,
  change jsonb,
  base_cycle_id uuid REFERENCES seo_cycles(id) ON DELETE CASCADE,
  line_id uuid REFERENCES seo_cycle_lines(id) ON DELETE CASCADE,
  objective_id uuid REFERENCES est_objectives(id) ON DELETE SET NULL,
  cycle_id uuid REFERENCES seo_cycles(id) ON DELETE SET NULL,
  decided_by varchar(120),
  decision_reason text,
  decided_at timestamp,
  created_by varchar(120) NOT NULL DEFAULT 'Brain',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_strategy_proposals_kind_check CHECK (kind IN ('inicial','siguiente','cambio')),
  CONSTRAINT seo_strategy_proposals_status_check CHECK (status IN ('pendiente','cambios','aprobada','rechazada','caducada')),
  CONSTRAINT seo_strategy_proposals_change_check CHECK (kind <> 'cambio' OR (change IS NOT NULL AND base_cycle_id IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX seo_strategy_proposals_open ON seo_strategy_proposals (project_id, (kind = 'cambio')) WHERE status IN ('pendiente','cambios');
--> statement-breakpoint
CREATE INDEX seo_strategy_proposals_tenant_idx ON seo_strategy_proposals (tenant_id, status, created_at);
--> statement-breakpoint
CREATE TABLE seo_strategy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cycle_id uuid NOT NULL REFERENCES seo_cycles(id) ON DELETE CASCADE,
  n smallint NOT NULL,
  kind varchar(12) NOT NULL,
  doc jsonb NOT NULL,
  summary varchar(400) NOT NULL,
  reason text,
  by_name varchar(120) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_strategy_versions_unique UNIQUE (cycle_id, n),
  CONSTRAINT seo_strategy_versions_kind_check CHECK (kind IN ('aprobada','cambio','tema','orden','prorroga','cierre','lectura'))
);
--> statement-breakpoint
CREATE INDEX seo_strategy_versions_project_idx ON seo_strategy_versions (project_id, created_at);
--> statement-breakpoint
CREATE TABLE seo_strategy_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cycle_id uuid REFERENCES seo_cycles(id) ON DELETE CASCADE,
  proposal_id uuid REFERENCES seo_strategy_proposals(id) ON DELETE CASCADE,
  bet varchar(40),
  body text NOT NULL,
  by_name varchar(120) NOT NULL,
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  answer text,
  answered_by varchar(120),
  answered_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX seo_strategy_notes_project_idx ON seo_strategy_notes (project_id, created_at);
--> statement-breakpoint
CREATE TABLE seo_client_needs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cycle_id uuid REFERENCES seo_cycles(id) ON DELETE CASCADE,
  need_key varchar(80) NOT NULL,
  bet varchar(40),
  title varchar(200) NOT NULL,
  detail text,
  required boolean NOT NULL DEFAULT true,
  due_on date,
  status varchar(12) NOT NULL DEFAULT 'pendiente',
  note text,
  by_name varchar(120) NOT NULL,
  resolved_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_client_needs_status_check CHECK (status IN ('pendiente','recibido','descartado'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX seo_client_needs_unique ON seo_client_needs (project_id, (coalesce(cycle_id, '00000000-0000-0000-0000-000000000000'::uuid)), need_key);
--> statement-breakpoint
CREATE TABLE seo_strategy_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cycle_id uuid REFERENCES seo_cycles(id) ON DELETE CASCADE,
  line_id uuid REFERENCES seo_cycle_lines(id) ON DELETE CASCADE,
  kind varchar(24) NOT NULL,
  dedupe_key varchar(160) NOT NULL,
  severity varchar(8) NOT NULL DEFAULT 'aviso',
  title varchar(200) NOT NULL,
  detail text NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'abierta',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  resolved_at timestamp,
  CONSTRAINT seo_strategy_alerts_unique UNIQUE (project_id, dedupe_key),
  CONSTRAINT seo_strategy_alerts_kind_check CHECK (kind IN ('datos','ejecucion','resultado','caida','relevo','cliente','resenas')),
  CONSTRAINT seo_strategy_alerts_severity_check CHECK (severity IN ('info','aviso','grave')),
  CONSTRAINT seo_strategy_alerts_status_check CHECK (status IN ('abierta','resuelta'))
);
--> statement-breakpoint
CREATE INDEX seo_strategy_alerts_tenant_idx ON seo_strategy_alerts (tenant_id, status, created_at);
--> statement-breakpoint
CREATE TABLE seo_review_programs (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  status varchar(10) NOT NULL DEFAULT 'activo',
  started_on date NOT NULL,
  baseline_votes integer,
  baseline_rating real,
  baseline_monthly real,
  review_url text,
  kit jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivered_on date,
  last_reminder_on date,
  updated_by varchar(120) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_review_programs_status_check CHECK (status IN ('activo','pausado','terminado'))
);
--> statement-breakpoint
CREATE TABLE seo_review_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  taken_on date NOT NULL,
  votes integer NOT NULL,
  rating real,
  by_name varchar(120) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT seo_review_readings_unique UNIQUE (project_id, taken_on),
  CONSTRAINT seo_review_readings_votes_check CHECK (votes >= 0),
  CONSTRAINT seo_review_readings_rating_check CHECK (rating IS NULL OR rating BETWEEN 1 AND 5)
);
--> statement-breakpoint
ALTER TABLE seo_cycles ADD COLUMN objective_id uuid;
--> statement-breakpoint
ALTER TABLE seo_cycles ADD COLUMN proposal_id uuid;
--> statement-breakpoint
ALTER TABLE seo_cycles ADD COLUMN extended_until date;
--> statement-breakpoint
ALTER TABLE seo_cycle_lines ADD COLUMN carried_from uuid;
--> statement-breakpoint
ALTER TABLE seo_cycle_lines ADD COLUMN closed_at timestamp;
--> statement-breakpoint
ALTER TABLE seo_cycle_lines ADD COLUMN close_reason text;
--> statement-breakpoint
ALTER TABLE seo_cycle_lines ADD COLUMN verdict varchar(16);
--> statement-breakpoint
ALTER TABLE seo_tasks ADD COLUMN cycle_line_id uuid;
--> statement-breakpoint
ALTER TABLE seo_tasks ADD COLUMN actual_minutes integer;
```

## Decisiones técnicas tomadas en auto mode
- **Tercera apuesta con horas sobrantes.** Si las elegidas agotan sus temas y queda un buen rato, entra otra con motivo, hasta tres. Vale también para contratos pequeños. En la DEMO de 12 h al mes se usaban 21,8 de 36 h; ahora, 35,8.
- **Las horas que no se pueden usar se enseñan con su motivo** en vez de rellenarlas.
- **Un solo nombre por apuesta** para el equipo y el cliente.
- **El flujo antiguo de ciclos del Jefe se retira**: una propuesta antigua aprobada y sin crear ya no se crearía.
- **Los encargos de ClickUp de una apuesta retirada se cierran a mano**; Brain dice cuáles.

## Revisión
| Qué | Quién construyó | Quién revisó | Sobre qué | Veredicto |
|---|---|---|---|---|
| Código, por piezas | Opus 5.6 (cinco constructores) | `revisor-codigo`, Sonnet 5.6 | piezas A-E | A, B y E bloqueadas en primera vuelta y corregidas |
| Código, final | Opus 5.6 | `revisor-codigo`, Sonnet 5.6 | c8ad8a86..1845addb | Aprobado. Antes pidió un cambio medio (el objetivo en marcha), cerrado en 1845addb |
| Diseño, primera vuelta | Opus 5.6 | `auditor-ux`, Fable | diff de interfaz | Bloqueado con 27 hallazgos; corregidos |
| Diseño, final | Opus 5.6 | `auditor-ux`, Fable | c8ad8a86..1845addb | Aprobado, sin nada alto ni medio pendiente |

**Pruebas:** batería completa anterior a los últimos retoques, 5.396 bien, 0 fallos y 218 saltadas (Google Ads con base propia y exámenes de IA; ninguna de SEO). Después, 345 de SEO y 109 de los últimos cambios; tipos y Mapa Visual correctos. La batería sobre el commit exacto la pasa `scripts/test-commit.sh`, que deja su marca.

**Mirado en navegador** con clientes inventados (admin y editor; 1440 y 390 px; claro, y oscuro a 390): proponer, guardar objetivo, quitar una apuesta y rehacer, aprobar y aceptar un cambio. Sin desbordes. El editor no puede aprobar ni ve costes.

## Qué verificar manualmente
1. En producción, abrir SEO → CentrosDym → Estrategia, pulsar «Proponer estrategia» y leer la propuesta **sin aprobarla** (no encarga nada).
2. Generar el plan anual en Rumbo del año con un cliente que tenga Search Console.
3. Con Jesús: que ve la propuesta, puede dejar una duda y no puede aprobar.
4. Abrir el QR de reseñas con un móvil.

## Pendientes detectados
- **Próxima acción:** autorización de Enric para publicar el SHA revisado.
- **Sin comprobar:** encargos reales en ClickUp, datos reales, QR con un móvil, foco con teclado y lector de pantalla, contraste con herramienta.
- Si el cliente se queda sin objetivo con una estrategia en marcha, la pantalla no lo avisa (la propuesta sí). Menor.
- Diseño, sin hacer: prosa de la propuesta (234 palabras), escala de letra de los componentes comunes (decide Enric), «Ya está hecha» en dos toques (validar con Jesús), botones de 32-36 px en Rumbo del año.
- Al publicar, mirar si en producción quedan estrategias antiguas o propuestas de ciclo aprobadas sin crear.
- Tres archivos vacíos por borrar con permiso de Enric: `rumbo/aprobar.tsx`, `servicio/ciclo-propuesta.tsx` (dentro del proyecto) y `lib/seo/rumbo/rumbo.ts`. Nadie los usa.
- Pruebas intermitentes ya existentes en main: `ads-avisos-llegan`.
