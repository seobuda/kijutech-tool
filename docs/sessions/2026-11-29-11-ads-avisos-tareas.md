# Google Ads · Avisos y tareas (quién recibe qué, por dónde, y tareas con aprobación)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-avisos-tareas  
**Commit:** 88ddcd1e

Petición de Enric: controlar desde Google Ads quién recibe cada aviso (él, Eury…), por qué canal cada persona (Telegram,
correo o los dos) y, si el aviso pide una acción, crear la tarea con su aprobación o sola. Se construye la «Decisión final
(v2)» de `docs/ads/DISENO-AVISOS-TAREAS.md`. **Por defecto nada cambia:** sin tocar la pantalla, todo va al dueño por
Telegram y no se crea ninguna tarea.

## Qué se construyó

Núcleo (aditivo, OK de Enric para esto):
- `lib/core/capabilities.ts`: `TelegramOutbound.notifyMember` y `closeNotice` (opcionales), `teamDirectory()` (nuevo,
  ver decisiones), `teamMail()` y `NewTaskInput.dedupeKey`.

Operaciones (implementación de los contratos; Ads nunca la importa):
- `lib/operaciones/team-bridge.ts` (nuevo): directorio del equipo, aviso a una persona por `ops_notifications`, cierre de
  un aviso decidido (`closeDecidedNotice`) y correo interno con `sendInternalEmail` solo a direcciones del equipo (modo
  pruebas → copia oculta).
- `lib/operaciones/agent-capabilities.ts`: registra lo anterior.
- `lib/operaciones/work-source.ts`: `createTask` con `dedupeKey` (busca el encargo con la misma clave; inserción con
  `ON CONFLICT DO NOTHING` sobre el índice único parcial).
- `lib/operaciones/process-map.ts`: paso nuevo «Equipo, avisos a una persona y correo interno para otros módulos».

Google Ads:
- `lib/ads/avisos-rules.ts` (puro): grupos de tipos, `resolveRecipients` (con la caída al dueño), columnas de personas,
  tramos que faltan, parte por persona, claves con el hash de la causa, `taskDecision`, plazos.
- `lib/ads/avisos-store.ts`: reparto, entregas, propuestas (reclamación atómica, caducidad, enlazar).
- `lib/ads/avisos.ts`: contexto del reparto (equipo por `teamDirectory`, gestor por `taskOptions` con `google_ads`).
- `lib/ads/alerts.ts` (reescrito): interrupciones por persona y canal con tope por persona, agrupado, técnicos, reintentos
  de correo, parte por persona a su hora; «Enviarme una prueba».
- `lib/ads/avisos-tasks.ts` (nuevo): tarea del planificador «ads tareas», aprobar / descartar, botones `x:ads:` del dueño.
- `lib/ads/decisions.ts`: «Encargar» es el único camino que crea la tarea; reclama y cierra la propuesta; pasa lista,
  responsable y `dedupeKey`.
- `lib/ads/avisos-views.ts` y `lib/ads/avisos-actions.ts`: pantalla de reparto, «Tareas por aprobar», filtro «lo mío» y
  las acciones con su guard.
- `lib/ads/register.ts`: registra «ads tareas» y los botones.
- Pantallas: `app/(dashboard)/dashboard/ads/ajustes/avisos/` (Ajustes → Avisos y tareas, admin),
  `app/(dashboard)/dashboard/ads/task-proposals.tsx` y cambios mínimos en `ads/page.tsx` (Hoy) y en `ads/ajustes/` (botón
  y textos). No se tocó `finding-card.tsx` ni `cartera`.
- `lib/inicio/para-ti.ts`: «Google Ads: tareas por aprobar» (`ownerOnly`).
- `lib/ads/process-map.ts` y `scripts/check-architecture-map.js`: paso de avisos actualizado, paso nuevo de tareas y
  comprobación de la tarea «ads tareas».
- `tests/ads-avisos.test.ts` (nuevo) y `tests/seguridad.test.ts` (guards).
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Paso avisos-tareas».

## Migraciones aplicadas

`lib/db/migrations/0093_ads_avisos_tareas.sql` (journal idx 93, when 1799300000000). Aplicada en local dos veces con
psql (idempotente) tras el backup `backups/backup_pre_ads_avisos_20261129.sql`. SQL completo:

```sql
CREATE TABLE IF NOT EXISTS "ads_alert_routes" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "kind" varchar(32) NOT NULL,
  "target" varchar(60) NOT NULL,
  "channels" varchar(20) DEFAULT '' NOT NULL,
  "updated_by" varchar(120),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_alert_routes_pk" PRIMARY KEY ("tenant_id", "kind", "target"),
  CONSTRAINT "ads_alert_routes_target_check" CHECK ("target" IN ('dueno', 'gestor') OR "target" ~ '^p:[0-9a-f-]{36}$'),
  CONSTRAINT "ads_alert_routes_channels_check" CHECK ("channels" IN ('', 'telegram', 'email', 'telegram,email'))
);
CREATE TABLE IF NOT EXISTS "ads_alert_people" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "target" varchar(60) NOT NULL,
  "parte_channels" varchar(20) DEFAULT 'telegram' NOT NULL,
  "updated_by" varchar(120),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_alert_people_pk" PRIMARY KEY ("tenant_id", "target"),
  CONSTRAINT "ads_alert_people_target_check" CHECK ("target" = 'dueno' OR "target" ~ '^p:[0-9a-f-]{36}$'),
  CONSTRAINT "ads_alert_people_channels_check" CHECK ("parte_channels" IN ('', 'telegram', 'email', 'telegram,email'))
);
CREATE TABLE IF NOT EXISTS "ads_alert_deliveries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "finding_id" uuid REFERENCES "ads_findings"("id") ON DELETE CASCADE,
  "target" varchar(60) NOT NULL,
  "channel" varchar(10) NOT NULL,
  "sort" varchar(12) NOT NULL,
  "key" varchar(200) NOT NULL,
  "day" date NOT NULL,
  "status" varchar(10) DEFAULT 'pendiente' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "last_error" text,
  "next_attempt_at" timestamp,
  "fell_back" boolean DEFAULT false NOT NULL,
  "sent_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_alert_deliveries_key_unique" UNIQUE ("tenant_id", "key"),
  CONSTRAINT "ads_alert_deliveries_channel_check" CHECK ("channel" IN ('telegram', 'email')),
  CONSTRAINT "ads_alert_deliveries_sort_check" CHECK ("sort" IN ('interrupcion', 'agrupado', 'parte', 'tecnico', 'prueba')),
  CONSTRAINT "ads_alert_deliveries_status_check" CHECK ("status" IN ('pendiente', 'enviado', 'fallido', 'omitido'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "ads_alert_deliveries_finding_unique" ON "ads_alert_deliveries" ("finding_id", "target", "channel") WHERE "finding_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "ads_alert_deliveries_tenant_idx" ON "ads_alert_deliveries" ("tenant_id", "target", "day");
CREATE INDEX IF NOT EXISTS "ads_alert_deliveries_retry_idx" ON "ads_alert_deliveries" ("tenant_id", "status") WHERE "status" = 'fallido';
CREATE TABLE IF NOT EXISTS "ads_task_rules" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "kind" varchar(32) NOT NULL,
  "mode" varchar(12) DEFAULT 'no' NOT NULL,
  "assignee" varchar(60),
  "due_days" integer,
  "updated_by" varchar(120),
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_task_rules_pk" PRIMARY KEY ("tenant_id", "kind"),
  CONSTRAINT "ads_task_rules_mode_check" CHECK ("mode" IN ('no', 'aprobacion', 'automatica')),
  CONSTRAINT "ads_task_rules_assignee_check" CHECK ("assignee" IS NULL OR "assignee" IN ('gestor', 'dueno') OR "assignee" ~ '^p:[0-9a-f-]{36}$'),
  CONSTRAINT "ads_task_rules_due_check" CHECK ("due_days" IS NULL OR "due_days" BETWEEN 1 AND 60)
);
CREATE TABLE IF NOT EXISTS "ads_task_proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "finding_id" uuid NOT NULL REFERENCES "ads_findings"("id") ON DELETE CASCADE,
  "account_id" uuid REFERENCES "ads_accounts"("id") ON DELETE SET NULL,
  "client_id" uuid,
  "kind" varchar(32) NOT NULL,
  "cause_key" varchar(300) NOT NULL,
  "mode" varchar(12) NOT NULL,
  "status" varchar(12) DEFAULT 'pendiente' NOT NULL,
  "simulated" boolean DEFAULT false NOT NULL,
  "list_id" varchar(50),
  "assignee_id" varchar(50),
  "assignee_name" varchar(255),
  "due_date" date,
  "task_ref" varchar(64),
  "task_url" text,
  "message" text,
  "notice_key" varchar(200),
  "decided_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "decided_by_name" varchar(120),
  "decided_via" varchar(12),
  "decided_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_task_proposals_finding_unique" UNIQUE ("finding_id"),
  CONSTRAINT "ads_task_proposals_mode_check" CHECK ("mode" IN ('aprobacion', 'automatica')),
  CONSTRAINT "ads_task_proposals_status_check" CHECK ("status" IN ('pendiente', 'creando', 'creada', 'anotada', 'enlazada', 'descartada', 'caducada', 'fallida')),
  CONSTRAINT "ads_task_proposals_via_check" CHECK ("decided_via" IS NULL OR "decided_via" IN ('web', 'para_ti', 'telegram', 'automatica', 'encargar', 'sistema'))
);
CREATE INDEX IF NOT EXISTS "ads_task_proposals_status_idx" ON "ads_task_proposals" ("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "ads_task_proposals_cause_idx" ON "ads_task_proposals" ("tenant_id", "cause_key");
ALTER TABLE "ops_requests" ADD COLUMN IF NOT EXISTS "source_key" varchar(200);
CREATE UNIQUE INDEX IF NOT EXISTS "ops_requests_source_key_unique" ON "ops_requests" ("tenant_id", "source_key") WHERE "source_key" IS NOT NULL;
```

## Decisiones técnicas tomadas en auto mode

- **Contrato nuevo `teamDirectory()` en el núcleo** (no estaba en la lista de cambios permitidos). Motivo: la v2 dice
  «persona = ficha de equipo» (usuario, miembro de ClickUp, correo, zona) y Ads no puede leer las tablas de Operaciones.
  Es aditivo, lo implementa Operaciones y lo usa solo Ads. Si Enric prefiere otra forma, se cambia sin tocar los datos.
- **Clave del servicio de Google Ads = `google_ads`** (la de `ops_services`; el diseño decía «ads»).
- **Aviso urgente** (hechos 1-4 y 14) con el tipo urgente que ya existe en la cola (`block_alert`), porque
  `ops_notifications` y `sendOne` no se podían tocar. Efecto lateral: el piloto los cuenta como «inmediatos».
- **Regla dura sin excepción:** dejar todas las casillas de un tipo en «Nada» no lo silencia: va al dueño por Telegram y
  la pantalla lo marca «sin destinatario válido».
- **Columna del dueño aparte** (su ficha no sale como persona) para no duplicar sus avisos; el gestor que resulta ser el
  dueño cuenta como el dueño.
- **Parte por persona:** ventana de 6 horas desde su hora de inicio en sus días; sin fila, por Telegram. El del dueño
  sigue saliendo al empezar el horario de avisos de la cuenta (Madrid).
- **Cuentas simuladas:** nunca tienen cliente, así que nunca tienen propuesta; no hay datos simulados de tareas en Hoy.
- **Aprobar sin lista:** si el cliente no tiene lista habitual, la propuesta exige elegirla en Hoy (Telegram solo ofrece
  «Descartar» y lo explica). Así nunca se llama a la IA de notas.
- **Clave del encargo:** `ads:p:<propuesta>` con propuesta y `ads:f:<hallazgo>:<n>` sin ella; guardada en
  `ops_requests.source_key` (columna nueva en la 0093).
- **Revisor de código** (sin graves; 3 importantes arreglados en 88ddcd1e): aviso perdido si no se podía leer el equipo,
  correo que falla siempre sin caer al dueño, propuesta que podía quedar en «creando» y reintento con clave distinta.
  También arreglados varios menores (agrupado y parte retomables, automática fallida avisa al dueño, correo interno solo a
  miembros con ficha activa).
- Mapa Visual actualizado (Ads: paso de avisos y paso nuevo de tareas; Operaciones: paso del puente de equipo) y
  `node scripts/check-architecture-map.js` pasa (amplía la comprobación con la tarea «ads tareas»).
- Pruebas: `tests/ads*.test.ts`, `tests/seguridad.test.ts` y `tests/arquitectura-guardrails.test.ts` → 13 archivos,
  339 pasan (20 nuevas en `ads-avisos.test.ts`); `tsc --noEmit` sin errores.

## Qué verificar manualmente

- Google Ads → Ajustes → «Avisos y tareas»: que salgan Enric (dueño), «Gestor de la cuenta» y **Eury** como columna, con
  sus tramos (si dice «sin Telegram vinculado» o «sin correo», enlazarlo en Operaciones → Equipo / Telegram). Sin tocar
  nada, cada fila debe estar en «Telegram» solo en la columna del dueño.
- Poner por ejemplo «Página de destino caída» → Eury: Los dos; dueño: Correo. Guardar. La vista previa de la semana debe
  repartir los hallazgos de esa fila entre los dos.
- «Enviarme una prueba» (con tu usuario): debe llegarte un Telegram y un correo (o decir qué te falta).
- Tareas: poner «Cuenta que no puede servir» en «Con aprobación». En el minuto siguiente, si hay un hallazgo abierto de ese
  tipo en una cuenta con cliente, sale en Hoy → «Tareas por aprobar» (y en Para ti). «Crear tarea» la crea en ClickUp en la
  lista habitual del cliente (probar SOLO con un cliente de pruebas o la lista «Pruebas Kiju»).
- Hoy → «Solo lo mío» con el usuario de Eury: solo sus hallazgos.
- En producción, tras desplegar: `docker logs kijutech_app` sin errores de «ads tareas»; con los avisos en sombra no debe
  salir ningún Telegram ni correo de Ads.
- Base de datos: `SELECT target, channel, sort, status, count(*) FROM ads_alert_deliveries GROUP BY 1,2,3,4;` tras
  encender los avisos.

## Pendientes detectados

- **Primer día tras desplegar con avisos encendidos:** el parte y el tope pasan de `ads_settings.state` a
  `ads_alert_deliveries`, así que ese día el dueño podría recibir un segundo parte y saltarse el tope una vez. Mejor
  desplegar fuera del horario de avisos.
- La fecha de entrega de una propuesta se calcula al proponer; si se aprueba días después sin tocarla y ya pasó,
  «Encargar» la corrige a hoy + 7.
- Límites de Resend del plan contratado: sin verificar (envío de correos por aviso).
- Zona horaria y vínculos reales de Eury (ficha, usuario, Telegram, correo): sin verificar; la pantalla lo dice.
- Una propuesta que se quede en «creando» por una caída del proceso no se reintenta: hay que mirarlo en Encargos.
- Descontar los festivos de la agencia en el horario de avisos (pendiente de antes).
- La prueba de idempotencia de `createTask` con `dedupeKey` usa una fuente falsa; la de Operaciones contra ClickUp no
  tiene prueba propia (necesitaría la lista «Pruebas Kiju»).
