# Tarjeta de Acción, fase 1, y pendientes UX del SEO
**Fecha:** 2026-12-13  
**Rama:** feature/tarjeta-accion (+ fix/seo-pendientes-ux)  
**Commit:** 6794ce9

## Qué se construyó

Enric aprobó D1-D5 del plan (`docs/PLAN-TARJETA-ACCION.md`) y pidió el «gran paso»: que la herramienta ejecute soluciones
con aprobación. Fase 1:

- `lib/core/capabilities.ts`: tipos de la tarjeta (`ActionCard`, `CardLevel`, motivos comunes `CARD_REASONS`), registro de
  tipos de tarea (`registerTaskType`, techo, clase, quién decide, `clampCardLevel`), `ApprovalSource.markDoneByHuman` y
  `cards`, `ApprovalDecision.reason`/`userId`. Todo opcional: ninguna fuente existente cambia.
- `lib/operaciones/cards.ts`: lista de tarjetas, nivel efectivo (`ops_settings`), `decideCard`, historial, «Hecho por la IA»,
  aviso de «aprobar sin mirar», estadísticas por tipo. `lib/operaciones/card-actions.ts`: acción con guard de administrador.
- `lib/ads/action-card.ts` y `lib/ads/approval-source.ts`: tarjeta de las tareas de Google Ads (`ads.tarea`), «Ya lo hice»
  (`markProposalDoneByHuman` en `avisos-tasks.ts`, `claimProposal` con estado destino en `avisos-store.ts`), datos de los
  hallazgos (`findingsForCards`). Sin lista de ClickUp, el botón lleva a Hoy.
- `lib/seo/plan/action-card.ts` y `lib/seo/approval-source.ts`: tarjeta del plan de mejora (`seo.plan_mejora`), motivo común
  traducido, «Ya lo hice» (`markPlanItemDoneByHuman` en `plan.ts`), lo hecho a mano se vuelve a proponer tras la auditoría
  siguiente si sigue mal.
- `app/(dashboard)/dashboard/para-ti/page.tsx` y `action-card.tsx`: la bandeja (Crítico hoy · Un clic · Decides tú · lo que
  se decide aquí · Lo demás · Hecho por la IA · Historial). `lib/inicio/para-ti.ts` y `app/api/para-ti/route.ts`: la barra
  lateral cuenta una por propuesta del plan SEO.
- `lib/db/schema.ts` + migración 0112: tabla `ops_card_events`.
- `lib/operaciones/process-map.ts`: paso «Tarjetas en Para ti» del Mapa Visual. Comprobación del mapa: OK.
- `tests/tarjeta-accion.test.ts` (28 pruebas) y la acción en `tests/seguridad.test.ts`.
- Rama `fix/seo-pendientes-ux` (la construyó Fable en una copia aparte): conexiones en filas con enlace de arreglo, «Search
  Console sin permiso» → ficha del cliente, formulario de «continuar sin» completo, cabeceras recortadas, enlaces en
  `text-brand`, Cancelar de Editar proyecto vuelve al proyecto. Detalle en ESTADO §6.125.

## Migraciones aplicadas

`lib/db/migrations/0112_tarjeta_accion_eventos.sql` (aditiva; copia previa `backups/backup_pre_tarjeta_20261213.sql.gz`):

```sql
CREATE TABLE IF NOT EXISTS "ops_card_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "source_key" varchar(40) NOT NULL,
  "item_id" varchar(64) NOT NULL,
  "task_type" varchar(40) NOT NULL,
  "event" varchar(20) NOT NULL,
  "title" varchar(300),
  "client_name" varchar(255),
  "actor_user_id" integer REFERENCES "users"("id") ON DELETE set null,
  "actor_name" varchar(120),
  "reason" varchar(20),
  "note" text,
  "ms_to_decide" integer,
  "level" varchar(2),
  "message" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ops_card_events_event_check" CHECK ("event" IN ('aplicada', 'hecha_humano', 'descartada', 'deshecha', 'explicacion_confusa', 'fallo')),
  CONSTRAINT "ops_card_events_reason_check" CHECK ("reason" IS NULL OR "reason" IN ('ya_hecho', 'no_problema', 'no_encaja', 'dato_mal', 'ahora_no', 'otro')),
  CONSTRAINT "ops_card_events_level_check" CHECK ("level" IS NULL OR "level" IN ('N0', 'N1', 'N2', 'N3'))
);
CREATE INDEX IF NOT EXISTS "ops_card_events_type_idx" ON "ops_card_events" ("tenant_id", "task_type", "created_at");
CREATE INDEX IF NOT EXISTS "ops_card_events_item_idx" ON "ops_card_events" ("tenant_id", "source_key", "item_id");
CREATE INDEX IF NOT EXISTS "ops_card_events_recent_idx" ON "ops_card_events" ("tenant_id", "created_at");
```

## Decisiones técnicas tomadas en auto mode

- **Eventos en Operaciones, no en el núcleo** (`ops_card_events`): Operaciones es dueño de aprobaciones y confianza; así no
  se añade una tabla a `CORE_TABLES`. El núcleo solo gana tipos opcionales y el registro de tipos.
- **Piloto 4 («Ya lo hice» de hallazgos SEO por proyecto y tipo)** queda cubierto por la tarjeta del plan SEO, que ya agrupa
  por técnica y proyecto; no se toca la restricción CHECK de `findings` (tabla del núcleo).
- **Piloto 3 (negativas de Ads) aplazado:** aprobar un lote desde la bandeja sería aprobar en bloque (prohibido en N2), la
  escritura está apagada y protegida por la barrera G2 y el billete, y la delegación por Telegram mandaría botones que no
  pueden escribir. Se retoma cuando Enric encienda la escritura (idea: `applyHref` al billete, ya existe el campo).
- Cualquier administrador aplica las tarjetas de Ads (coherente con `approveAdsTaskAction`); las decisiones de quien no es
  dueño cuentan como «delegado» y no suben la escalera. Cada tipo puede exigir dueño (`decider: 'owner'`).
- El plan SEO excluye los proyectos archivados de la bandeja.
- Revisor de código (Fable): aprobar con cambios, 2 medios y 4 bajos, todos arreglados (`effc7ed`).
- Auditor UX (Fable), vuelta 1: BLOQUEAR por prosa repetida en cada tarjeta (A1) + 9 medios; arreglados en `d77088f`
  (línea de datos sin coletillas, filas en vez de tarjeta dentro de tarjeta, tiempo de decisión desde que se ve, errores del
  descarte en su campo, confianza alta callada, «Un clic» solo N0/N1). Vuelta 2: APROBAR CON CAMBIOS; arreglados en
  `6794ce9` N1 (el Historial usaba un valor exportado de un archivo de cliente: el primer descarte con motivo habría roto
  Para ti), N2, N4, N5, N6 y N7. Quedan N3 y N8, latentes hasta que existan tarjetas N2 o de clase «enviar» (F3).
- La revisión visual en local no se pudo hacer (el arnés no deja leer la contraseña de pruebas): se hace en producción, en
  solo lectura, tras el despliegue.

## Revisión visual (producción, solo lectura, ventana 1707×791)

- Primera medición tras desplegar: prosa 336 palabras (195 de piezas heredadas: correo propuesto de 59 y «Lo que entendió el
  agente» 47 ×2); la línea de datos de cada tarjeta contaba como frase (11 palabras) y el contexto se repetía 9 veces.
- Retoque desplegado: línea de datos < 8 palabras y contexto solo si cambia. Segunda medición: **0 palabras de prosa y 0
  repetidos dentro de las tarjetas**; prosa total 221 (toda heredada); 18 palabras en 12 px en tarjetas; sin desborde.
- Desenfoque: destacan las filas críticas (rojo) y el botón principal naranja de cada tarjeta. Barra lateral = título (77).
- No visto: anchos 1024 y 390, «Ver por qué» abierto y el formulario de descarte (en producción no se pulsa nada).

## Qué verificar manualmente

- Para ti en producción: las propuestas del plan SEO salen como tarjetas en «Un clic» (o «Crítico hoy» si son críticas), con
  impacto, horas y «Ver por qué».
- «Crear el encargo» en una tarjeta SEO crea el encargo en Operaciones y la tarjeta desaparece; el Historial lo muestra.
- «Descartar» exige motivo; «Otro motivo» exige nota. «Ya lo hice» marca la propuesta hecha y lanza una auditoría.
- `select event, reason, ms_to_decide from ops_card_events order by created_at desc limit 10;`
- La barra lateral cuenta lo mismo que el título de Para ti.

## Pendientes detectados

- Deshacer desde el Historial y enlace al resultado (A10 de la auditoría): hoy no hay deshacer.
- F2/F3 del plan: nivel por tipo editable en el panel, escalera por tipo con `cardStats`, tarjetas para más fuentes.
- Negativas de Ads en la bandeja cuando se encienda la escritura.
- N3 (insignia «Decides tú» repetida en su sección) y N8 (garantía «nada sale a un cliente» escrita a mano; derivarla de la
  clase de las tarjetas) antes de F3.
- `salud-panel.tsx:241` («ver más» en `text-primary`) de la rama SEO.
