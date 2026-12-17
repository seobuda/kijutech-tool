# ADS-17: integraciones, medición y laboratorio de Ads (documentación y mapas)
**Fecha:** 2026-12-17
**Rama:** codex/ads-departamento-17
**Commit:** sin commit en esta sesión (sin Git); lo registra Codex tras su revisión

Encargo **ADS-17-MAPA**: documentar y llevar al Mapa Visual lo construido en la copia de trabajo por los encargos de
ADS-17 (GHL, HOOK, MODEL, STORE, OPORT, CRM, GA4, TAGS, DATOS18, SUBASTAUI, LAB, GUIA, EXEC, EXECUI y TRANSPORT). Solo se
editaron las rutas asignadas. Sin Git, shell, pruebas, secretos, acceso real ni despliegue. Los cambios ajenos de la rama
se conservaron. Después, **ADS-17-ADSFLOW** reescribió la guía de alta de HighLevel con las mismas restricciones.
Primera parte de ADS-17: [sesión del piloto](2026-12-17-ads-piloto.md).

## Qué se construyó

Esta sesión solo documenta. Archivos editados:

- `lib/ads/process-map.ts`: 12 pasos nuevos `in_progress`: `ads-ghl-formularios`, `ads-ghl-etapas-recepcion`,
  `ads-ghl-etapas-modelo`, `ads-oportunidades`, `ads-cohortes-crm`, `ads-embudo-ga4`, `ads-recorrido-medicion`,
  `ads-datos-desgloses`, `ads-subastas`, `ads-laboratorio`, `ads-guia-manual` y `ads-ensayo-ejecucion`. Incluyen las tres
  tablas de 0115. `ads-leads-pantallas` remite a los nuevos bloques de Leads.
- `lib/core/clients-process-map.ts`: Conexiones (lista paginada de formularios y reparto por consumidor en
  `detail.formRouting`) y Leads (el identificador de clic va a los sumideros, no se guarda).
- `docs/ads/OPTIMIZACION-PPC.md`: estado «En curso»; T04, T11, T12, T15, T19, T26, T30-T32, T36, T39, T42, T48 y T50
  actualizados (T11, T19, T36 y T39 decían «falta»); matriz §4 al día; §4 bis nueva con fuentes, alternativas y límites;
  ayudas de GoHighLevel y GA4 en §6.
- `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`: dónde cae cada pieza nueva (sin rutas nuevas), vistas `?vista=` de
  Leads → cliente, laboratorio en Planificación · `resultados` y entidades nuevas.
- `docs/ESTADO.md`: cabecera y §6.131 (segunda parte, migración 0115).
- `docs/SEGUIMIENTO.md`: fila ADS-17.

Encargo **ADS-17-ADSFLOW** (misma sesión, solo documentación):

- `docs/ads/ALTA-GHL-ADS.md`: reescrita como guía de activación futura. Contrato y cuerpo del endpoint, autorización
  por puertas, deduplicación, límites, permisos `forms.readonly` y `opportunities.readonly` con la documentación oficial,
  búsqueda por `POST` v3 de lectura, varios embudos por cliente, pares de etapas y ejemplos B2B y clase por separado.
  Aclara que los eventos no cambian marcas ni suben conversiones y recomienda HighLevel como fuente única de embudos,
  avisos y subida offline. Su antigua §4 («el webhook aún no existe») queda sustituida.

Piezas de código descritas (de otros encargos, no tocadas): `lib/ads/{ghl,stages,opportunities,cohorts,funnel,trace,
breakdown,lab,guidance,execution,preview,transport}/`, `app/api/ads/ghl/events/route.ts`, las vistas nuevas de cuenta y
Leads, `lib/core/connections.ts`, `lib/core/leads-rules.ts`, `lib/ads/plan.ts` y `plan-rules.ts`.

## Migraciones aplicadas

Ninguna aplicada en esta sesión. En la copia hay una migración aditiva **sin aplicar** por esta sesión, ya registrada en
`_journal.json`: `lib/db/migrations/0115_ads_ghl_stages.sql`.

```sql
-- Etapas de GoHighLevel en Google Ads (ADS-17-STORE, 17 dic 2026). Aditiva: tres tablas nuevas, sin tocar las existentes.
-- Configuración por cliente y embudo, hash del secreto del workflow y eventos mínimos pseudonimizados (sin contacto, sin
-- subcuenta, sin id de oportunidad en claro). Nada cambia la marca de los leads ni sube nada a Google.
CREATE TABLE IF NOT EXISTS "ads_ghl_stage_configs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE CASCADE,
  "pipeline_id" varchar(128) NOT NULL,
  "steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "updated_by" varchar(120),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_ghl_stage_configs_unique" UNIQUE ("tenant_id", "client_id", "pipeline_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ads_ghl_stage_secrets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE CASCADE,
  "secret_hash" varchar(64) NOT NULL,
  "created_by" varchar(120),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "revoked_at" timestamp,
  "revoked_by" varchar(120)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ads_ghl_stage_secrets_active_uq" ON "ads_ghl_stage_secrets" ("tenant_id", "client_id") WHERE "revoked_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ads_ghl_stage_secrets_client_idx" ON "ads_ghl_stage_secrets" ("tenant_id", "client_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ads_ghl_stage_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE CASCADE,
  "config_id" uuid NOT NULL REFERENCES "ads_ghl_stage_configs"("id") ON DELETE CASCADE,
  "stage_id" varchar(128) NOT NULL,
  "status" varchar(10) NOT NULL,
  "opportunity_key" varchar(64) NOT NULL,
  "event_key" varchar(64),
  "content_key" varchar(64) NOT NULL,
  "occurred_at" timestamp NOT NULL,
  "time_source" varchar(8) NOT NULL,
  "auth_kind" varchar(8) NOT NULL,
  "lead_link_id" uuid REFERENCES "ads_lead_links"("id") ON DELETE SET NULL,
  "match" varchar(14) DEFAULT 'sin_envio' NOT NULL,
  "received_at" timestamp DEFAULT now() NOT NULL,
  "expires_at" timestamp NOT NULL,
  CONSTRAINT "ads_ghl_stage_events_content_unique" UNIQUE ("tenant_id", "client_id", "content_key"),
  CONSTRAINT "ads_ghl_stage_events_status_check" CHECK ("status" IN ('open', 'won', 'lost', 'abandoned')),
  CONSTRAINT "ads_ghl_stage_events_time_check" CHECK ("time_source" IN ('exact', 'observed') AND "auth_kind" IN ('signed', 'workflow')),
  CONSTRAINT "ads_ghl_stage_events_match_check" CHECK ("match" IN ('exacto', 'heredado', 'sin_envio', 'no_encontrado', 'ambiguo'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ads_ghl_stage_events_event_uq" ON "ads_ghl_stage_events" ("tenant_id", "client_id", "event_key") WHERE "event_key" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ads_ghl_stage_events_config_idx" ON "ads_ghl_stage_events" ("client_id", "config_id", "occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ads_ghl_stage_events_opp_idx" ON "ads_ghl_stage_events" ("client_id", "opportunity_key", "occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ads_ghl_stage_events_expires_idx" ON "ads_ghl_stage_events" ("expires_at");
```

## Decisiones técnicas tomadas en auto mode

- **Todo `in_progress`.** Ninguna pieza ha pasado la revisión de Codex ni las pruebas en Docker, y algunas no tienen
  pantalla. Marcarlas `built` afirmaría más de lo comprobado.
- **El `file` de cada paso apunta a un archivo que existe.** La recepción de etapas cita `lib/ads/stages/webhook.ts` y no
  el almacén, porque `lib/ads/stages/store.ts` no está en la copia. El comprobador del mapa falla con un archivo
  inexistente.
- **Etapas en dos pasos (recepción y modelo).** Así cada paso lleva sus tablas y su estado de verificación. Las tres
  tablas de 0115 aparecen en el mapa de Ads, que exige todas las `ads_*` del esquema.
- **El hash del secreto, sin algoritmo (ADS-17-MAPA).** Entonces el almacén no estaba en la copia. Ya existe: en
  ADS-17-ADSFLOW, `lib/ads/stages/store.ts` (`hashStageSecret`) fija SHA-256 y la guía lo dice.
- **Sin ruta nueva en la tabla de §2 de arquitectura.** `/api/ads/ghl/events` no es un `page.tsx` y la prueba
  `ads-ux-navegacion` solo cuenta páginas. Se describe aparte.
- **`docs/ads/ALTA-GHL-ADS.md` no se tocó en ADS-17-MAPA** (fuera de sus rutas). La actualizó ADS-17-ADSFLOW.
- **ADSFLOW: sin variables de plantilla de HighLevel.** El cuerpo del workflow se da con marcadores (`<id del embudo>`)
  y no con `{{…}}`, porque los nombres no están comprobados en una subcuenta. Se eligen en el selector de la acción.
- **ADSFLOW: fuente única recomendada = HighLevel.** Embudos, avisos y subida offline ya existen allí. Brain solo sube si
  se elige expresamente, y los eventos de etapa nunca cambian la marca del lead.
- **ADSFLOW: activación con lista de pasos sin marcar ninguno como hecho.** La pantalla de etapas se monta sin acciones
  reales y la migración 0115 no está aplicada. Afirmar que basta con encender el entorno sería falso.

## Qué verificar manualmente

- `node scripts/check-architecture-map.js` (o `pnpm check:map` en el contenedor): las tablas de 0115 están en el mapa
  de Ads y todos los `file:` existen.
- `tests/ads-ux-navegacion.test.ts`: la tabla de rutas de ARQUITECTURA no cambió.
- Que la compilación no falle por el import de `lib/ads/stages/store.ts` en `app/api/ads/ghl/events/route.ts`.
- En el navegador (simulación): Leads → cliente (`seguimiento`, `embudo`, `formularios`), Datos (`campanas` y `horas`), Resumen
  (auditoría → recorrido; Visibilidad → subastas) y Planificación («Manual de técnicas» y «Ensayar un cambio»).
- **Hecho en ADS-17-QA (navegador, simulación):** Leads → cliente a 1440, 1024 y 390 px de ancho sin desbordamiento
  horizontal. «Probar el reparto» con el ejemplo: 14 envíos, 4 aceptados, 6 fuera y 4 duplicados. Embudo demo B2B:
  «Propuesta enviada» → «Negociación», 2 de 5, con el aviso de muestra pequeña. La simulación por horario se muestra.
  Queda la validación final de Codex.
- Que los enlaces de la guía lleven a las rutas de §2. Revisado en `lib/ads/guidance/links.ts`: todas existen y usan las
  vistas de `lib/ads/vistas.ts`.

## Pendientes detectados

**ADS-17-MAPA** (base: copia de trabajo de `codex/ads-departamento-17` sobre `f65e084d`, con cambios sin confirmar).

- **Criterios:**
  - 3 tablas de 0115 en el mapa: hecho, sin ejecutar el comprobador.
  - Etapas nativas, hash y firma, GA4, formularios de GoHighLevel, oportunidades, medición, ensayo simulado y laboratorio
    descritos sin afirmar uso real: hecho.
  - Fuentes de ayuda, alternativas y límites: OPTIMIZACION §4 bis y §6.
  - Entradas antiguas que decían «falta»: T11, T19, T36, T39 y la matriz §4.
  - Rutas de la guía: revisadas.
- **Pruebas:** ninguna ejecutada (a cargo de Codex). **Fallos conocidos:** ninguno propio.
- **Próxima acción:** Codex ejecuta la suite Docker, tipos y `check-architecture-map`, y revisa.

**ADS-17-ADSFLOW** (misma base y rama).

- **Criterios:** contrato y cuerpo, deduplicación, autorización, límites, permisos con la documentación oficial, ejemplos
  B2B y clase separados, varios embudos, pares, sin suponer asistencia, eventos sin efecto en marcas ni subidas y fuente
  única en HighLevel: hecho en la guía. Sin certificar producción.
- **Pruebas:** ninguna ejecutada (solo documentación). **Fallos conocidos:** ninguno propio.
- **Próxima acción:** Codex revisa la guía contra el código y ejecuta la suite Docker.

**ADS-17-QA** (misma base y rama).

- **Cambio:** quitados los espacios finales en `ghl-view.tsx` (botón de descartar cambios) y en la cabecera de esta
  sesión. Sin cambio de comportamiento.
- **Pruebas (pasada inicial):** BD efímera migrada desde cero, con 0115 incluida. Pasan 6 pruebas de integración del
  embudo B2B y 13 de conciliación. Navegador en simulación, descrito en «Qué verificar manualmente».
- **Fallos conocidos:** ninguno en esta pasada.
- **Sin verificar:** la validación final sobre el commit exacto. Tampoco hay datos ni cuentas reales: todo se probó en
  simulación.
- **Próxima acción:** Codex repite la suite Docker y `check-architecture-map` sobre el commit final y revisa.

Detectado en el código de otros encargos (no corregido aquí):

1. Leads → cliente usa vistas exclusivas `?vista=` (ADS-17-UXNAV). `StagesView` lleva sus acciones reales por defecto.
   `reconcile.ts` se llama desde `lib/ads/stages/sync.ts`. El laboratorio está en Planificación · `resultados`.
2. La revisión halló una confirmación compartida entre embudos en la vista de etapas; la corrige un agente de UI en curso.
   El revisor confirma corregidas las carreras de oportunidad y de supresión (candado de `store.ts` y `reconcile.ts`).
3. La guía (`lib/ads/guidance/catalog.ts`, GUIA) está en actualización frente al manual; revisar al cerrar.
4. Que compile `route.ts` con `lib/ads/stages/store.ts`: lo comprueba Codex.
5. Migrar 0115 en local exige el backup obligatorio y una rama propia (CLAUDE.md). En producción, decisión aparte.
6. Sin verificar contra servicios reales:
   - la firma de GoHighLevel byte a byte, los campos de `OpportunityStatusUpdate` y `webhookId`;
   - la paginación de `/forms/` por encima de 50;
   - la cabecera literal `v3` y el nombre del total en la búsqueda de oportunidades;
   - si el workflow puede dar un `eventId` único y el `submissionId`;
   - el coste del webhook según el plan (el nombre `opportunities.readonly` sale de la documentación oficial, no de una
     subcuenta);
   - los campos v26 del ensayo de ejecución;
   - GA4 con una propiedad real.

## Relevo local del 17 de diciembre

Producción y origin/main verificados en f65e084d durante la publicación. El alcance publicado termina en el panel del piloto. Las integraciones están en codex/ads-departamento-17. El selector MODELOS-002 está en 1b472a37. Consultar el modo antes de delegar y revisar el registro Git. No reabrir encargos antiguos al recuperar cuota.

- 917a1465 contiene store, la ruta de eventos, las 54 técnicas, el laboratorio y la selección por ID. Los embudos se importan de cada subcuenta y se eligen por cliente y pipeline. Clase, visita y propuesta son ejemplos. La conciliación pasa por purgeLeadData y syncStageLinks.
- 539f0bc9 pasó el mapa y 231 archivos de Vitest en Docker con dos bases desechables, sin credenciales. 3650 pruebas correctas, dos omitidas y trece pendientes. La migración 0115 se probó solo en bases temporales. 39678db3 pasó TypeScript tras incorporar el selector.
- En el cambio 40b20033 se validaron 152 pruebas dirigidas de seis archivos. Cuatro nuevos escenarios unen reglas reales y diagnóstico con datos sintéticos. Se eliminaron siete ayudas dependientes del ratón. La revisión de navegador anterior a estos retoques fue en simulación. No equivale a una comprobación con cuentas reales.
- No atribuir automáticamente una venta ni inferir etapas intermedias. No activar la recepción de eventos, subir conversiones, publicar ni enviar avisos. Requisitos y límites en [alta GHL](../ads/ALTA-GHL-ADS.md).
- En el cierre anterior quedaban siete casos del examen histórico del diagnóstico. Véase [continuación](2026-12-17-ads-27.md). Contrastar propiedad de dominios, lectura de formularios nativos, redirecciones, calidad después de cambios de concordancia, historial de formularios, doble etiquetado y spam. La existencia de datos parciales o informes independientes no certifica por sí sola el origen de una anomalía. Queda aparte el nombre de la miga intermedia del armazón compartido, fuera del permiso de esa revisión.
- TypeScript sin errores en 40b20033. La suite completa anterior corresponde a 539f0bc9. El relevo no implica aprobación de producción.
