# Diseño técnico del módulo Google Ads (pasos 1 a 5)

**Fecha:** 28 nov 2026 · **Versión:** 3 (paso 3 en §13; auditoría R5 aplicada, tabla de seguimiento al final) · **Estado:** pasos
1 y 2 en `main`; paso 3 en `feature/ads-paso3` · **Base:** `docs/ads/INVESTIGACION-GOOGLE-ADS.md` v3 (apartados
5.1, 7, 8, 9 y 13.2) · **Auditoría:** `docs/ads/investigacion/revision/R5-auditoria-diseno-tecnico.md` (3 graves, 12
importantes, 16 menores) · **Encargo:** Enric, 28 nov: «Empieza a construir toda la herramienta, tienes permiso para todo
lo referente a este módulo».

## 0. Alcance de este documento

Pasos 1 y 2 del orden de construcción (13.2):

- **Paso 1:** conexión con la API, almacén propio, descarga del histórico, fotos diarias (estado, configuración, políticas,
  URL de destino, historial de cambios), **latido horario**, **cobertura por cuenta y día** y **salud de nuestras fuentes
  (MED-00)**.
- **Paso 2:** pantalla **Cartera**, pantalla **Hoy** (cabecera de cobertura real), las **cuatro interrupciones** (campaña
  parada o desbocada, rechazo con gasto, landing caída con gasto, la cuenta no puede servir), ritmo de gasto, CPL frente a
  objetivo o frente a su línea base, medición rota («rota» / «sin datos para afirmar»), lo pausado que aportaba leads, el
  cambio ajeno y el último cambio con su autor.

El paso 3 (auditoría de higiene) está en §13; los siguientes tendrán su propio apartado. **Los pasos 3-4 (términos, palabras, nivel de calidad) sí necesitarán
el acceso Basic** (9.1): «cabe en Explorer» vale solo para los pasos 1-2.

**Lo que sigue siendo línea roja aunque Enric haya dado permiso general al módulo** (CLAUDE.md, «si roza una línea roja,
se trata como línea roja»): cualquier **escritura en cuentas reales de Google Ads** (paquete C), **subir datos de leads a
Google** (paquete D), instalar scripts en la MCC, **cambiar los accesos de la MCC o de una cuenta** (incluido añadir la
cuenta de servicio: lo hace Enric en el paquete A, nunca la herramienta), enviar mensajes a clientes y añadir
dependencias. En estos pasos **todo es lectura**: la herramienta no tiene ni una función que escriba en Google Ads.

## 1. Decisión: cómo se autentica la herramienta (protocolo de decisión)

**Problema.** La API de Google Ads necesita credenciales OAuth con el permiso `adwords`. Hoy la conexión de Google vive en
el módulo Agentes (`lib/agentes/integrations.ts`, permisos de Search Console, Analytics y Business Profile), con el refresh
token de una persona, y Ads no puede importar Agentes.

**Tres puntos de vista.**
- *Arquitecto:* Ads no debe depender de Agentes ni obligar a tocar el núcleo para arrancar; cuanto más autocontenido, menos
  riesgo para lo que ya funciona (SEO congelado, Rendimiento en producción).
- *Seguridad y costes:* una credencial que no dependa de un empleado, de mínimo privilegio (lectura), cifrada, sin pasar
  nunca al navegador; desde 2026 los accesos de usuario piden doble factor y llave de acceso, que caducan o se pierden.
- *Quien la usa (Enric):* el alta tiene que ser un formulario en Ajustes con un botón «Probar conexión»; nada de volver a
  autorizar Google en otra pantalla ni romper lo que ya está conectado.

**Alternativas.**

| | Alternativa | Coste | Riesgo | Qué se pierde |
|---|---|---|---|---|
| A | **Cuenta de servicio de Google Cloud**, su clave JSON guardada cifrada en `ads_settings`; la herramienta firma el JWT (RS256 con `node:crypto`, sin dependencias) y pide el token | Bajo: ~80 líneas | Bajo: no toca Agentes ni el núcleo | Nada; recomendada por los informes 04 y 10 |
| D | **Refresh token OAuth propio del módulo Ads**: cliente OAuth del mismo proyecto de Cloud, autorizado una vez por un **buzón de la agencia que no es de ningún empleado** (p. ej. `ads@…`) con acceso de lectura a la MCC | Medio: pantalla de autorización propia | Medio: con la pantalla de consentimiento en «Testing» el token caduca a los **7 días** (hay que dejarla «Interna» o «En producción»); el buzón pide doble factor una vez | Nada técnico; depende de un buzón que hay que custodiar |
| B | Añadir `adwords` a la conexión de Google de Agentes y publicar `registerAdsAuth` en el núcleo | Medio-alto: toca Agentes y el núcleo, obliga a reautorizar | Medio: una reautorización mal hecha corta Search Console/GA4/GBP de todos los clientes | Depende del usuario que autorizó. **Descartada** |
| C | No hacer nada hasta la prueba de acceso (paquete A) | 0 | 0 | Una semana; el almacén y las pantallas se pueden construir ya con datos simulados. No es alternativa de autenticación: se usa como **modo simulado** mientras tanto |

**Decisión: A**, con **D como plan de reserva real** si la prueba de acceso con cuenta de servicio falla o la política de
la organización no se puede excepcionar. Mientras no hay acceso, **modo simulado** (credencial `SIM`) que genera cuentas y
datos deterministas para desarrollo, pruebas y pantallas. A diferencia del `SIM:` de ClickUp (que solo impide salir a
internet), el de Ads **sí genera datos**, por eso lleva sus propias barreras (§3.4).

**Cuestionada tres veces.**
1. *¿Cumple el objetivo final?* Sí: el agente necesita una credencial estable 24/7 que no caduque con un empleado; la
   cuenta de servicio es la recomendación oficial para procesos de servidor.
2. *¿Coste oculto a semanas vista?* (a) Una cuenta de servicio entra por la MCC → se añade a la MCC (lo hace Enric) y se
   envía `login-customer-id`. (b) El *developer token*: el campo existe, es opcional y **se envía siempre que esté
   guardado**. (c) Rotación de la clave: el formulario permite sustituirla; se guarda la fecha de alta y Salud avisa a los
   300 días. (d) **La clave no caduca y da poder sobre todas las cuentas**: la de lectura **nunca se sube de rol**; la
   escritura (paquete C, decisiones 9/10) irá con **otra cuenta de servicio**.
3. *¿Hay algo que ya tenemos y no usamos?* El cifrado (`lib/ai/encryption.ts`), el registro de errores (`reportError`),
   `registerHealthCheck`, la cola de trabajos y la ficha del cliente (`client_assets` tipo `google_ads`): se usan todos.

**Detalle del flujo (comprobado contra la documentación, R5 I1).** JWT con cabecera `{"alg":"RS256","typ":"JWT","kid":
<private_key_id>}`, reclamaciones `iss` = `client_email`, `scope` = `https://www.googleapis.com/auth/adwords`, `aud` =
`token_uri`, `iat`, `exp` = `iat` + 3600, **sin `sub`** (no hay delegación de dominio). `POST token_uri` con
`grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=…`. Token cacheado por proceso hasta 60 s antes de
caducar (web y trabajador lo piden por separado). Cada petición: `Authorization: Bearer`, `login-customer-id` = MCC sin
guiones, `developer-token` si está guardado.

**«Probar conexión» enseña el error literal de Google** (sin secretos), para distinguir `DEVELOPER_TOKEN_*`,
`USER_PERMISSION_DENIED` (falta `login-customer-id` o la cuenta de servicio no está en la MCC) y `AUTHORIZATION_ERROR` del
proyecto (problema conocido citado en 9.1).

**Lo no verificado:**
- Que la API acepte cuentas de servicio añadidas a la MCC sin *developer token* (documentación de sep 2026, sin probar).
- **Política de la organización de Cloud.** Las organizaciones creadas desde mayo de 2024 aplican por defecto
  `iam.disableServiceAccountKeyCreation`. Si el proyecto cuelga de la organización del Workspace de Kijutech, la consola no
  dejará descargar la clave: Enric (administrador) crea una excepción de esa política **solo para el proyecto de Ads**.
  Añadido al paquete A en `docs/PENDIENTES-ENRIC.md`. Si no se puede, se pasa a D.

## 2. Estructura de archivos (`lib/ads/`)

| Archivo | Qué hace | Paso |
|---|---|---|
| `client.ts` | **Único archivo con `googleads.googleapis.com`** (barrera en guardrails). JWT de la cuenta de servicio, caché del token, `runQuery(customerId, consulta)`, contador de operaciones por día **en hora del Pacífico**, reintentos ante `RESOURCE_TEMPORARILY_EXHAUSTED`/429/5xx con la espera que trae el error, parada sin reintento ante `RESOURCE_EXHAUSTED` (cupo del día), errores en español (`AdsApiError`) con el código literal de Google, versión configurable (por defecto `v26`), modo simulado. Nunca pone el JWT, el token ni el cuerpo de la petición de token en un mensaje de error | 1 |
| `sim.ts` | Datos simulados deterministas (semilla por cuenta y día): 6 cuentas, campañas de búsqueda y PMax, histórico con estacionalidad semanal, conversiones por acción, historial de cambios, estados, políticas, URL de destino y horas de hoy. **Devuelve filas con la forma de la API** para que la traducción de `queries.ts` se ejercite igual. Nunca sale a internet | 1 |
| `queries.ts` | Las consultas GAQL (texto) y su traducción a filas nuestras (puro; pruebas de contrato con respuestas escritas desde la documentación, §9) | 1 |
| `rules.ts` | Cálculos puros del paso 1: normalizar el id de cliente, ventana de cobertura, hora del Pacífico, clasificación de autores del historial, estado de una fuente | 1 |
| `store.ts` | Lectura y escritura de tablas `ads_*` (sin lógica de negocio) | 1 |
| `settings.ts` | `ads_settings`: valores por defecto, lectura, guardado con límites, credenciales cifradas y validación de la clave | 1 |
| `sync.ts` | Descarga: cuentas de la MCC, estructura y configuración, métricas (10 días), conversiones por acción, cobertura, histórico por tramos, historial de cambios, fotos de estado y políticas, URL de destino, latido horario | 1 |
| `health.ts` | **MED-00**: estado por cuenta y fuente, cobertura de una ventana, `registerHealthCheck`, `sourceHealth()` para las reglas, cabecera de cobertura | 1 |
| `register.ts` | Registro en el núcleo: tipos de trabajo, procesos, tarea del planificador, comprobación de salud. Se llama desde `wireApp()` (`lib/app-wiring.ts`) | 1 |
| `process-map.ts` | `ADS_PROCESS_MAP` para el Mapa Visual | 1 |
| `actions.ts` | Acciones `'use server'` con guard (ajustes, credenciales, probar conexión, descarga, vincular cuenta, nivel) | 1 (y 2) |
| `access.ts` | `server-only`: funciones internas que no deben exportarse desde `'use server'` | 1 |
| `rules/` | Reglas puras de los hallazgos del paso 2, con pruebas unitarias | 2 |
| `findings.ts` | Evalúa las reglas con su ventana y su cobertura, guarda `ads_rule_runs` y `ads_findings`, deduplica por causa, aplica precedencia, silencios y tope de atención | 2 |
| `alerts.ts` | Interrupciones por `telegramOutbound().notifyOwner` en modo sombra (ver §6.4) | 2 |
| `landing.ts` | Comprobación de las URL de destino con `safeFetcher` del núcleo (`lib/core/crawler.ts`) | 2 |

Pantallas: `app/(dashboard)/dashboard/ads/` → `page.tsx` (Hoy; en el paso 1, cabecera de cobertura y estado de la
descarga), `ajustes/` (admin), y en el paso 2 `cartera/` y `cuentas/[accountId]/` (expediente mínimo: línea de tiempo de
cambios y hallazgos). Entrada «Google Ads» en el menú (grupo Clientes).

## 3. Tablas (migración aditiva `0084_ads_cimientos.sql`)

Una sola migración para los pasos 1 y 2 (las tablas del paso 2 se crean ya, vacías, para no migrar dos veces).

**Principios (8.1 + R5):** **`tenant_id` en todas**, con índices que empiezan por él donde se filtra; columna `platform`
(`'google'`); identificadores nativos; conversiones `numeric(14,4)`; dinero `numeric(14,2)` **en la moneda de la cuenta**
(las reglas con euros fijos usan la moneda de la cuenta y Cartera no suma entre monedas distintas); fechas `date` en la
zona de la cuenta; los momentos (`timestamptz` cuando vienen de Google con zona local).

### 3.1 Cero frente a «sin dato» (R5 G1)

La API **no devuelve fila** para una campaña sin impresiones un día (guía «Zero metrics») [verificar en v26]. Por eso:

- `ads_daily_coverage` (cuenta de Ads × día) dice si un día está **completo**. Una sincronización de métricas marca
  `complete = true` para el día D solo si (a) terminó después del cierre de D en la zona de la cuenta más 3 h de retraso de
  la fuente y (b) la **consulta de control** cuadra: el total de la cuenta pedido a `customer` (sin segmentar por campaña)
  coincide con la suma de las filas de campaña (±1 % en coste y en impresiones, con un margen absoluto de 1 unidad).
- **Para un día cubierto**, la ausencia de fila de una campaña que estaba activa ese día **es 0**. **Para un día no
  cubierto**, es «sin dato» y la regla devuelve «no comprobado».
- Las reglas declaran la **ventana de días** (y de horas) que necesitan, no solo la fuente; `windowCoverage()` comprueba
  la cobertura de esa ventana.
- Esa consulta de control es el «dato bueno no es "no dio error"» que pide MED-00.

### 3.2 Tablas del paso 1

| Tabla | Granularidad | Columnas principales |
|---|---|---|
| `ads_settings` | tenant (PK) | `mcc_customer_id`, `auth_mode` (`none`/`service_account`/`sim`), `credentials_encrypted` + `credentials_iv`, `credentials_hint` (correo enmascarado y `private_key_id` corto), `credentials_added_at`, `developer_token_encrypted` + `_iv` (opcional), `api_version` (`v26`), `api_version_sunset` (fecha de retirada, para el aviso de 60 días de GOO-07), `sync_enabled`, `daily_ops_budget` (2.500), `history_months` (37), `ai_monthly_cap_usd` (25), `alerts_enabled` (falso = modo sombra), `alert_hours` (`09:00-19:00`), `alert_days` (`1,2,3,4,5`), `max_interruptions_per_day` (2, **por persona**), `agency_email_domains`, `agency_user_emails` (jsonb), `state` jsonb, `updated_at`, `updated_by` |
| `ads_accounts` | tenant × plataforma × cuenta | `platform`, `customer_id` (10 dígitos), `name`, `currency`, `time_zone`, `status`, `is_test`, `simulated`, `tracked`, `client_id` (FK `clients` **ON DELETE SET NULL**), `linked_by` (`ficha`/`manual`), `link_note` (conflicto), `auto_tagging`, `first_seen_at`, `last_seen_at`. Único `(tenant_id, platform, customer_id)` |
| `ads_clients` | tenant × cliente | `level` (`A`/`B`/`C`), `updated_by`. **El nivel es del cliente, no de la cuenta** (R5 I12): un cliente con dos cuentas tiene un nivel. Candidato al núcleo junto a `ads_goals` |
| `ads_sync_state` | tenant × cuenta de Ads × fuente | `scope_key` (`''` para lo de la MCC), `account_id` (nullable), `source` (`descubrir`, `estructura`, `metricas`, `historico`, `cambios`, `latido`, `landing`), `last_ok_at`, `last_attempt_at`, `last_data_date`, `cursor` jsonb, `expected_every_minutes`, `consecutive_failures`, `last_error`. Único `(tenant_id, scope_key, source)` |
| `ads_api_usage` | tenant × día **del Pacífico** | `operations`, `errors`, `last_error`. PK `(tenant_id, day)` |
| `ads_budgets` | presupuesto | `native_id`, `name`, `amount`, `period` (diario / total), `explicitly_shared`, `delivery_method`, `status`, `reference_count`. Único `(account_id, native_id)`. **Las sumas por cuenta se hacen sobre presupuestos, no sobre campañas** (un compartido sale entero en cada campaña que lo usa) |
| `ads_campaigns` | campaña | `native_id`, `name`, `channel_type`, `channel_subtype`, `status`, `serving_status`, `primary_status`, `bidding_strategy_type`, `bidding_strategy_native_id` (cartera), `budget_native_id`, `target_cpa`, `target_roas` (de `maximize_conversions`, `target_cpa`/`target_roas` o la estrategia de cartera), `start_date`, `end_date`, `ad_schedule` jsonb (`campaign_criterion` tipo `AD_SCHEDULE`), `attrs`. Único `(account_id, native_id)`. **Sin `final_urls`** (la campaña no tiene URL final: van en `ads_landing_urls`) |
| `ads_config_versions` | entidad × periodo | `entity_type` (`cuenta`, `campana`, `presupuesto`, `estrategia`, `accion_conversion`), `entity_native_id`, `valid_from`, `valid_to` (null = vigente), `snapshot`, `hash`. Único parcial `(account_id, entity_type, entity_native_id) WHERE valid_to IS NULL` |
| `ads_conversion_actions` | acción de conversión | **`resource_name` como clave de texto** (las acciones propiedad de la MCC traen `customers/<MCC>/…` y no aparecen al listar la cuenta hija; se dan de alta al verlas), `native_id`, `owner_customer_id`, `name`, `category`, `type`, `status`, `primary_for_goal`, `include_in_conversions`, `counting_type`. Único `(account_id, resource_name)` |
| `ads_daily_campaign` | campaña × día | `cost`, `impressions`, `clicks`, `conversions`, `conversions_value`, `all_conversions`, `conversions_by_conv_date`, `ext` jsonb (cuota de impresiones), `synced_at`. Único `(campaign_id, day)`; índice `(account_id, day)` |
| `ads_daily_conversion` | campaña × acción × día | `conversion_action` (resource name, sin FK obligatoria), `conversions`, `all_conversions`, `conversions_value`, `conversions_by_conv_date`, `all_conversions_by_conv_date`. Único `(campaign_id, conversion_action, day)` |
| `ads_daily_coverage` | cuenta × día | `synced_at`, `complete`, `control_cost`, `control_impressions`, `rows_cost`, `rows_impressions`, `note`. PK `(account_id, day)` |
| `ads_hourly_campaign` | campaña × día × hora | `impressions`, `clicks`, `cost`, `conversions`, `synced_at`. Se guardan 60 días. Único `(campaign_id, day, hour)` |
| `ads_campaign_status_daily` | campaña × día | `status`, `primary_status`, `primary_status_reasons`, `serving_status`, `bidding_status`, `budget_amount`, **`observations`** y **`worst_primary_status`** (la peor foto del día: un problema de 10:00 a 15:00 no se pierde). Sin `recommended_budget` (obsoleto; la vía es `recommendation`, paso 3) |
| `ads_ad_group_policy_daily` | grupo de anuncios × día | `entity_kind` (`ad_group`/`asset_group`), `ad_group_native_id`, `campaign_id`, `name`, `ads_total`, `ads_approved` (incluye `APPROVED_LIMITED`), `ads_limited`, `ads_disapproved`, `keywords_disapproved`. Se guarda **la peor del día** (máximo de rechazos, mínimo de aprobados) |
| `ads_change_events` | evento | **`event_resource_name`** (único por cuenta: `customers/{id}/changeEvents/{marca}~{orden}~{mutación}`), `change_at` **timestamptz** convertido con la zona de la cuenta, `change_at_local` (texto original), `user_email`, `client_type` (tal cual), `actor_class` (`agencia`/`cliente`/`google`/`herramienta`/`desconocido`), `resource_type`, `changed_resource`, `campaign_native_id`, `operation`, `changed_fields`, `old_value`, `new_value`. Único `(account_id, event_resource_name)`; índice `(account_id, change_at DESC)` |
| `ads_landing_urls` | cuenta × URL normalizada | `url`, `origins` (`anuncio`/`enlace_sitio`/`grupo_recursos`/`expandida`), `campaign_native_ids`, `cost_7d`, `clicks_7d`, `first_seen_at`, `last_seen_at`, y para el paso 2 `last_check_at`, `last_check_status`, `last_check_ok`, `consecutive_failures`. Alimentada por `landing_page_view` + `expanded_landing_page_view` (traen el gasto por URL) |

**Red y dispositivo (R5 I12).** `ads_daily_campaign` es campaña × día **sin** segmentos. El detalle por red y dispositivo
(paso 6) irá en una tabla de extensión (`ads_daily_campaign_segment`) que **nunca se suma con la principal**. Queda escrito
para que nadie cuente dos veces.

**Campañas eliminadas (R5 I10).** La consulta de métricas trae también `campaign.id`, `name`, `status` y
`advertising_channel_type`; el guardado da de alta la campaña si no existe (con su estado `REMOVED`), así el histórico de
37 meses no pierde las campañas ya borradas.

### 3.3 Tablas del paso 2 (se crean ya, vacías)

| Tabla | Granularidad | Columnas principales |
|---|---|---|
| `ads_goals` | cliente × versión (NEG-01) | `client_id`, `version`, `kind` (`provisional`/`acordado`), `cpl_max`, `budget_min`, `budget_usual`, `budget_max`, `capacity_per_week`, `calendar`, `rules`, `data_quality`, `agreed_by`, `valid_from`, `frozen_baseline_from`, `frozen_baseline_to`, `notes`. Único `(client_id, version)` |
| `ads_findings` | hallazgo (uno por causa y episodio) | `account_id` **nullable** y `scope` (`cuenta`/`campana`/`agencia`: el hallazgo 15 cuando cae la credencial es una sola causa para todas), `campaign_id`, `kind` (**CHECK con la lista cerrada de 15**), `cause_key`, `episode_started_at`, `channel`, `recipient` (`gestor`/`tecnico`), `severity`, `title`, `evidence`, `exposure`, `currency`, `confidence`, `status` (`abierto`/`resuelto`/`silenciado`/`descartado`), `first_seen_at`, `last_seen_at`, `last_checked_at`, `unchecked_since`, `resolved_at`, `silenced_until`, `notified_at`, `notify_state`. Único parcial `(tenant_id, cause_key) WHERE status IN ('abierto','silenciado')` |
| `ads_finding_responses` | respuesta del gestor (7.4) | `finding_id`, `user_id`, `response` (ocho valores), `reason`, `until`, `created_at` |
| `ads_rule_runs` | cuenta × regla (última evaluación) | `scope_key`, `account_id`, `rule`, `evaluated_at`, `outcome` (`ok`/`hallazgo`/`no_comprobado`), `reason`, `data_through`. **La cabecera de Hoy lee de aquí** |
| `ads_account_reviews` | cuenta × revisión | `reviewed_by`, `note`, `reviewed_at`, `next_review_on` |

Los hallazgos van en tabla propia y **no** en `findings` del núcleo, porque `findings` cuelga de `project_id` (obligatorio)
y no tiene canal, exposición, silencios ni respuestas del gestor. Candidato a unificar más adelante.

`ads_goals` y `ads_clients` viven en Ads (y no en el núcleo) de forma **provisional**: la investigación los propone en el
núcleo porque son de toda la agencia, pero Ads es hoy su único usuario y moverlos después es una migración aditiva más un
cambio de lectura. Pendiente.

### 3.4 Modo simulado: barreras (R5 I11)

- `ads_accounts.simulated = true` en todo lo que genera `sim.ts`. Las cuentas simuladas **nunca se vinculan a un cliente**
  (ni por la ficha ni a mano), **nunca generan avisos** y las pantallas las pintan con la banda «SIMULADO».
- No se puede activar `SIM` si ya hay cuentas reales descargadas en esa cuenta de la herramienta.
- Al pasar de `sim` a `service_account`, las cuentas simuladas **se ocultan** (`tracked = false` y filtro por
  `simulated`), no se borran.
- Pendiente para Enric: no activar `SIM` en producción (no hay forma fiable de saber desde el código si es producción).

## 4. Descarga (paso 1)

Todos los procesos son por **cuenta de Ads** con `scopeType: 'cuenta'` y `scopeId` = id de `ads_accounts` (`jobs.scope_type`
solo admite `proyecto`/`cliente`/`cuenta`; no se crea un tipo nuevo, que sería tocar el núcleo). `ads.descubrir` usa
`scopeId = ''` (la MCC).

| Proceso (cola de trabajos) | Cada cuánto | Qué hace | Operaciones |
|---|---|---|---|
| `ads.descubrir` | 24 h | `customer_client` de la MCC (sin sub-MCC, sin cuentas de prueba: `manager = false`, `test_account = false`; las no activas se guardan sin seguir), alta o actualización en `ads_accounts`, **vínculo con la ficha** (§4.1), alta o baja de los procesos de cada cuenta y encola el histórico de las cuentas nuevas | 1 |
| `ads.estructura` | 24 h (y cuando `ads.cambios` ve cambios de estructura) | `customer` (estado, moneda, zona, autoetiquetado), campañas con su configuración, presupuestos, estrategias de cartera, programación de anuncios, acciones de conversión, políticas por grupo de anuncios, palabras rechazadas y URL de destino con gasto de 7 días; versiones de configuración | ~9 |
| `ads.sincronizar` | 6 h, más una a las **06:30 de Madrid** por la tarea del planificador (con comprobación de reloj; `job_schedules` deriva la hora) | Métricas de campaña de los últimos 10 días (con los campos de campaña), conversiones por acción (fecha de clic y de conversión), **consulta de control** y cobertura, foto de estado del día | 4 |
| `ads.cambios` | 6 h | `change_event` desde el cursor **menos 1 día de solape** (no «14 días» cada vez), `ORDER BY change_event.change_date_time`, `LIMIT 10000`; si vuelven 10.000, sigue desde la última hora vista; la clave única deduplica. Si ve cambios de estructura, encola `ads.estructura` | 1-2 |
| `ads.latido` | 60 min, **solo entre las 07:00 y las 23:00 de la zona de la cuenta** | `campaign` × `segments.hour` de hoy → `ads_hourly_campaign`; borra lo de más de 60 días | 1 |
| `ads.historico` | hasta terminar (se reencola solo) | Métricas, conversiones y control **hacia atrás por tramos de 90 días** (por memoria y tiempo máximo, no por cupo) hasta `history_months`. **No para en un tramo vacío** (un cliente de temporada puede tener meses parados) | 3 por tramo |

**Cupo (R5 I9).** 25 cuentas × (4 × 4 + 9 + 4 × 1,5 + 16 latidos) ≈ **1.175 operaciones al día**, más el histórico una vez
(~13 tramos × 3 × 25 ≈ 975, repartido). Cabe en Explorer (2.880) y bajo `daily_ops_budget` (2.500). Si
`ads_api_usage.operations` alcanza `daily_ops_budget`, la descarga para hasta el reinicio (medianoche **del Pacífico**
[verificar]) y MED-00 lo dice. Recordatorio: **los pasos 3-4 sí necesitan Basic**.

### 4.1 Vínculo con la ficha del cliente (R5 menor 9)

`client_assets.value` es texto libre. Se normaliza a 10 dígitos al comparar («123-456-7890», «1234567890» o una URL con
`ocid`/`__c` no cuentan: solo los 10 dígitos). Se leen **todos** los activos `google_ads` (no solo el principal). Si dos
clientes reclaman el mismo id, no se vincula y se anota el conflicto (`link_note`) para la pantalla de ajustes. El vínculo
`ficha` se recalcula en cada `ads.descubrir`; el `manual` (desde Ajustes) se respeta.

## 5. Salud de nuestras fuentes (MED-00)

- Cada proceso escribe `ads_sync_state` (éxito, fallo, fecha del último dato).
- Frescura esperada (editable en código, valores de partida de la investigación): `latido` 120 min en horario de anuncios,
  `metricas` 6 h, `estructura` y `descubrir` 24 h, `cambios` 6 h.
- `sourceHealth(state, now)` → `sana` / `atrasada` / `caida` / `sin_datos` según el doble de la frescura esperada y los
  fallos seguidos. **`cambios` atrasada más de 7 días es crítica** (aviso técnico): pasados 30 días lo perdido no vuelve.
- `windowCoverage(días cubiertos, desde, hasta)` → si la ventana que pide una regla está completa.
- **Toda regla declara fuentes y ventana**; si algo no está sano o cubierto, la regla no afirma: guarda `no_comprobado` en
  `ads_rule_runs` y la cabecera de Hoy lo cuenta («comprobadas 23 de 25 cuentas; 2 sin datos desde las 06:00»). En el
  paso 1 la cabecera se calcula con la salud de las fuentes de cada cuenta.
- `registerHealthCheck('ads', …)` para Salud del sistema, con: fuentes caídas, cupo cerca del límite, credencial con más
  de 300 días y versión de la API a menos de 60 días de su retirada (GOO-07). Fallos repetidos a `reportError` (área `ads`).
- El hallazgo 15 (paso 2) sale al responsable técnico y **no se duplica** con `reportError` (que ya avisa por Telegram): en
  el paso 1 solo existe el registro de errores; en el paso 2 se elige el hallazgo y se deja de llamar a `reportError` para
  esa causa.
- **MED-06** (curva de madurez) se calcula en el paso 5 con `segments.conversion_lag_bucket` sobre el histórico
  [verificar]: no requiere recogida diaria.

## 6. Hallazgos del paso 2 (lista cerrada, apartado 7.1)

Las reglas toman **literalmente** PRO-01, PRO-05, PRO-07, PRO-08, PRO-13 y 5.1 de la investigación; cada desviación va
justificada. Umbrales editables; todo en la **moneda de la cuenta**.

| # | Hallazgo | Regla de partida | Fuentes · ventana y cobertura que necesita | Canal |
|---|---|---|---|---|
| 1 | La cuenta no puede servir | (a) `customer.status` en `SUSPENDED`/`CANCELED`/`CLOSED`, o `serving_status` de todas las campañas activas en `SUSPENDED`/`ENDED`; (b) **0 impresiones en las últimas 3 horas de servicio en todas las campañas activas** cuando el mismo tramo de las 4 semanas anteriores (mismo día de la semana) tuvo ≥ 20 impresiones en total; nunca fuera del horario programado de las campañas. Sin rama de «facturación» por `primary_status_reasons` (la API no da alertas de pago, 9.2; eso es MED-14) | estructura (24 h), latido · 3 horas de servicio cubiertas + 4 semanas de horas | interrupción |
| 2 | Anuncio rechazado con gasto | Grupos de anuncios activos con gasto en 14 días que **hoy no tienen ningún anuncio aprobado** (`APPROVED`/`APPROVED_LIMITED`), o grupo de recursos de PMax rechazado, o palabras clave rechazadas (`ad_group_criterion.approval_status`) con gasto. Canal según el gasto expuesto: interrupción si es la campaña que más gasta o > 20 % del gasto de la cuenta; si no, parte | estructura (políticas, peor foto del día), métricas · 14 días cubiertos | interrupción / parte |
| 3 | Página de destino caída con gasto | URL de `ads_landing_urls` con gasto en 7 días que falla en **dos comprobaciones seguidas con al menos 10 min entre ellas**. Cuenta como caída: DNS, TLS, conexión rechazada o agotada, 5xx, 404 y 410; **403/429 → «no comprobable»** (cortafuegos ante un bot). `fetchPublic` lanza en errores de red: se captura como caída, no como fallo del proceso. Gasto expuesto por hora | landing (60 min en horario de anuncios), estructura | interrupción |
| 4 | Campaña parada o gasto desbocado | **Parada:** campaña activa, dentro de su horario programado y antes de su fecha de fin, con 0 impresiones en las últimas 3 horas de servicio cuando el mismo tramo del mismo día de la semana (4 semanas) tuvo ≥ 20; o impresiones/clics −70 % frente al mismo día de la semana anterior con suelo. **Desbocada:** acumulado de hoy hasta esta hora > 1,5 × el acumulado típico hasta esta hora del mismo día de la semana **y** ≥ 1,5 × presupuesto diario **sin conversiones cuando se esperaba alguna**; o acumulado de 3 días > 1,3 × (3 × presupuesto). Suelo en moneda (5/día). No se usa «> 2 ×» (Google ya corta en 2 ×) | latido, métricas, estructura, cambios · horas de hoy + 4 semanas de horas + 14 días | interrupción |
| 6 | Algo pausado que aportaba leads | Entidad pausada o con fecha de fin vencida que en los 60 días previos aportaba **más del 10 % de los leads de la cuenta**; aviso a los **3 días**, con quién la pausó. Una pausa nuestra cuenta, pero solo como «para que lo sepas», nunca como decisión (resuelve el choque con el silencio de 14 días tras un cambio propio, 7.3) | cambios, métricas · 60 días cubiertos | parte |
| 8 | Ritmo de gasto fuera de banda | Proyección a fin de mes fuera de **±10 %** del presupuesto mensual de medios del acuerdo (`ads_goals`); **a partir del día 5** (antes, presupuesto esperado al día); sin acuerdo, suma de **presupuestos** (no de campañas: los compartidos cuentan una vez) por los días que cada campaña está activa en el mes. «Presupuesto agotado antes de las 14:00» con el dato horario | métricas, estructura, latido, objetivos · mes en curso cubierto | parte |
| 11 | Cambio ajeno en algo con gasto | Cambio de autor `cliente` o `google` (PRO-08: `agencia`/`cliente`/`google`/`herramienta`, con `agency_email_domains` y `agency_user_emails`) en una entidad con gasto en 14 días. Ráfaga de cambios o usuario nuevo, como evidencia | cambios · cursor al día | parte |
| 12 | Medición rota | Ver §6.1 | métricas por acción · 8 semanas + ventana cubiertas | parte |
| 15 | Nuestra fuente está sin datos | MED-00 | sync | interrupción (técnica) |

El resto de la lista cerrada (5, 7, 9, 10, 13, 14) llega en los pasos 4, 5 y 6.

### 6.1 Regla 12, medición rota (R5 G2; sustituye a la versión con Poisson)

A diario **solo a nivel de cuenta**; por campaña, semanal (5.1 punto 4). Para cada acción primaria con **≥ 30 conversiones
en 8 semanas**:

- μ = clics de la ventana × tasa de conversión de las **8 semanas previas**, contadas **por fecha de conversión**
  (`conversions_by_conversion_date` por acción: sin retraso de atribución, así los días recientes no parecen rotos por
  inmadurez [verificar nombres en v26]).
- P(0) = (k / (k + μ))^k, **binomial negativa**; k estimado de la cuenta con su histórico (k = 2 si no hay datos para
  estimarlo).
- Solo se evalúa si los **clics de la ventana están dentro de su banda habitual**; si no, la causa es de entrega (reglas
  1/4) y la regla 12 no habla.
- Umbral de partida α = 0,1 %, **calibrado en sombra** repitiendo 90 días de histórico hasta que las falsas alarmas quepan
  en el presupuesto de atención (5.1 punto 5). Hasta entonces no se envía nada.
- Por debajo de 30 conversiones en 8 semanas: «sin datos para afirmar», **nunca «rota»** (la protección en esas cuentas
  es MED-18/MED-17, paso 5).

Con números (R5): λ = 1/día y α = 1 %, Poisson daba 5 días; con k = 2 la probabilidad real de 5 días a cero en una cuenta
sana es 8,2 % y hacen falta 19 días para el 1 %. Por eso Poisson queda descartado.

### 6.2 Precedencia de causas (R5 G2)

**15 (nuestra fuente) > 1 (cuenta) > 4 (campaña parada) > 3 (landing) > 2 (rechazo) > 12 (medición) > 8 / 6 / 11.** Una
regla de rango inferior no se emite sobre la misma cuenta o campaña mientras haya abierta una de rango superior: queda como
evidencia dentro de esta.

### 6.3 Ciclo de vida (R5 I7)

- `ads_rule_runs` guarda el resultado de cada regla y cuenta (`ok` / `hallazgo` / `no_comprobado`).
- Un hallazgo abierto **solo se resuelve** si la regla se evaluó con fuentes sanas y cobertura completa y no lo encontró.
  Con `no_comprobado` se deja como estaba y se marca «sin comprobar desde…» (`unchecked_since`). Lo contrario (lo que hace
  `lib/core/findings-rules.ts`) resolvería un hallazgo el día que cae la fuente.
- Cada aparición es un **episodio** (`episode_started_at`): un problema que vuelve semanas después es un episodio nuevo.

### 6.4 Avisos (R5 I2)

- **Modo sombra** hasta que Enric lo encienda (`alerts_enabled`): los hallazgos se guardan y se ven en Hoy pero **no se
  envían**.
- En los pasos 1-2 los avisos salen con `telegramOutbound().notifyOwner` (**a Enric**). La investigación los diseña para el
  gestor (Eury), pero `notifyOwner` solo llega al dueño y el núcleo no tiene salida «a esta persona» por la cola de avisos.
  **Encender los avisos a Eury requiere una capacidad nueva del núcleo `notifyMember`** (implementada por Operaciones sobre
  `enqueueNotification`): tocar el núcleo, protocolo de decisión y OK de Enric antes de la semana de uso real. Usar
  `sendText` directo incumpliría CLAUDE.md («todo aviso pasa por `ops_notifications`»).
- El hallazgo 15 sale con `{ bot: SYSTEM_BOT }`.
- Clave del aviso con el **episodio**: `ads:<kind>:<cause_key>:<episode_started_at>`.
- `notifyOwner` devuelve `void` y no hace nada sin dueño configurado: `notify_state = 'encolado'`, no «avisado».
- **Horario y días**: `alert_hours` y `alert_days` (laborables) más los festivos del calendario de la agencia. Lo detectado
  fuera de horario se encola para las 09:00 del siguiente día laborable **si sigue abierto**; si ya se resolvió, no sale.
- **Tope por persona** (7.3), no por cuenta: como máximo `max_interruptions_per_day`; la tercera y siguientes se agrupan en
  un único mensaje. El parte de la mañana muestra 5 con decisión + 3 «para que lo sepas» y «N más por debajo del corte».
- Proceso: tarea del planificador `ads avisos` (cada 30 s, líder) que envía las interrupciones abiertas no avisadas con
  tope, horario y días.

### 6.5 Procesos del paso 2 (R5 I3)

| Proceso | Cada cuánto | Qué hace | Operaciones |
|---|---|---|---|
| `ads.evaluar` (por cuenta de Ads) | Al terminar `ads.sincronizar` o `ads.latido` (encolado por ellos, con `dedupeKey`) | Evalúa las reglas con su ventana y su cobertura, guarda `ads_rule_runs` y `ads_findings` | 0 |
| `ads.landing` (por cuenta de Ads) | 60 min en horario de anuncios | Pide cada URL con gasto en 7 días con `safeFetcher` del núcleo; dos fallos seguidos con ≥ 10 min → hallazgo 3 | 0 (peticiones HTTP) |
| Tarea `ads avisos` | 30 s (líder) | §6.4 | 0 |

### 6.6 Respuestas del gestor (7.4)

`hecho`, `lo hago yo`, `esperando al cliente` (con fecha), `el cliente lo quiere así`, `ya lo sabía`, `no es un problema`
(con motivo), `posponer` (1/7/28 días, máx. 2), `encargar`. **«Encargar» puede ir ya en el paso 2**: el núcleo ofrece
`workSource().createTask` y `clientOpen` (`lib/core/capabilities.ts`), y el silencio «mientras hay un encargo abierto» de
7.3 usa justo eso.

## 7. Cartera (paso 2)

Una fila por cuenta seguida: cliente y nivel (A/B/C, de `ads_clients`), gasto del mes y ritmo (proyección frente a
presupuesto), CPL de 30 días frente a objetivo (o «frente a su línea base, sin objetivo de negocio» si es provisional),
conversiones de 7 días, estado de la medición (`rota` / `sin datos para afirmar`), hallazgos abiertos, último cambio (fecha
y autor), última revisión humana y próxima. En gris lo no comprobado (MED-00). Las cifras en la moneda de cada cuenta; si
hay varias monedas, no se suman.

**Objetivo provisional congelado (2.2, R5 I8):** botón «Fijar objetivo provisional» por cliente: **coste total de los 90
días previos / conversiones primarias totales de esos 90 días** (por fecha de clic, excluyendo los últimos 7 días si la
acción madura despacio). **Con menos de 15 conversiones en 90 días no se fija**: «sin datos suficientes». Congelado, marcado
como supuesto. Una cuenta con objetivo provisional no puede ser nivel A. A los 90 días sin acuerdo real, recordatorio
(paso 7).

## 8. Permisos

- Ver Hoy, Cartera y Cuenta: `view`. Responder a hallazgos, fijar objetivo provisional, marcar revisión: `edit`.
- Ajustes, credenciales, probar conexión, encender la descarga, vincular cuentas, nivel del cliente y encender avisos:
  `admin`.
- Las credenciales nunca viajan al navegador: solo `hasCredentials: boolean` y la pista enmascarada (correo con
  `maskSecret` y `private_key_id` corto). La prueba de secretos de `tests/auditoria.test.ts` cubre también
  `credentialsEncrypted` y `developerTokenEncrypted`.
- **Validación de la clave subida:** `type === 'service_account'`, `client_email`, `private_key` (PEM), `private_key_id`,
  `token_uri` en `https://oauth2.googleapis.com/…`; tamaño máximo 10 KB.

## 9. Pruebas

- Unitarias de cálculos puros (paso 1: id de cliente, cobertura, hora del Pacífico, autores, estado de las fuentes,
  traducción) y, en el paso 2, de las reglas y de la binomial negativa.
- Contrato GOO-07: traducción de respuestas de la API (`tests/fixtures/ads/*.json`) **escritas desde la documentación y
  marcadas «no grabadas de una cuenta real»**. **No cuentan como GOO-07 hecho**: la primera respuesta real de la prueba de
  acceso las sustituye.
- Sincronización completa en modo simulado contra la base de desarrollo.
- Seguridad: acciones nuevas en `tests/seguridad.test.ts`; guardrails: solo `lib/ads/client.ts` contiene la URL de la API.
- Pantallas: entran solas en `pantallas-*`.

## 10. Mapa Visual y comprobación

`lib/ads/process-map.ts` (`ADS_PROCESS_MAP`), **nodo nuevo** `ads` en `registry.ts` (no existía en `FUTURE_NODES`), `'ads'`
en `PROCESS_MAP_IDS` y en la lista `known` de `scripts/check-architecture-map.js`, con un bloque que exige que todas las
tablas `ads_*`, los tipos de trabajo `ads.*` y la tarea del planificador estén en el mapa.

## 11. Copia antes de migrar

Regla de CLAUDE.md: `pg_dump` a `backups/backup_pre_ads_20261128.sql` (hecho) y rama propia (`feature/ads-paso1`) antes de
aplicar 0084 en local.

## 12. Pendientes y riesgos

- Prueba de acceso real (paquete A): hasta entonces, modo simulado. Las consultas GAQL se escriben contra la documentación
  v26; los nombres de campo pueden necesitar ajuste tras la primera respuesta real.
- **Necesita a Enric:** (1) excepción de `iam.disableServiceAccountKeyCreation` si la consola no deja crear la clave;
  (2) añadir la cuenta de servicio a la MCC con acceso de lectura; (3) `notifyMember` en el núcleo para avisar a Eury
  (protocolo de decisión); (4) no activar `SIM` en producción; (5) si se quiere el *developer token*, pegarlo en Ajustes.
- `ads_goals`, `ads_clients` y `ads_findings` en Ads y no en el núcleo: candidatos a unificar.
- Paso 3: `ads_client_facts` (NEG-07) y las predicciones aprobadas (APR-01) en Ads: candidatos al núcleo (registro de intervenciones) con la evaluación de predicciones (APR-02).
- Grupos de recursos de PMax en `ads_ad_group_policy_daily`: la consulta de `asset_group` se añade tras la prueba de acceso
  (la tabla ya admite `entity_kind = 'asset_group'`).
- Caducidad de certificado y dominio a 14 días (PRO-06): paso 2 o 5.
- Todo lo marcado [verificar en v26] en la auditoría R5.

## 13. Paso 3: auditoría de higiene de las cuentas y vigilancia de que no vuelva

**Fecha:** 28 nov 2026 · **Rama:** `feature/ads-paso3` · **Base:** investigación 13.2 (fila del paso 3), 3 (EST-07,
EST-01, EST-02, EST-04, EST-06, TER-04, TER-11, GOO-01, GOO-06, LAN-06, LLA-02, INF-05, GOO-03, NEG-07, APR-01), 7.1 (guion
de revisión y lista cerrada) y 9.2-9.5. Todo sigue siendo **lectura**: la herramienta no tiene ni una función que escriba
en Google Ads; «qué hacer» es un texto para aplicarlo a mano.

### 13.1 Qué es y qué no es

- **Una auditoría de entrada por cuenta** (EST-07), guardada con su fecha, con el resultado de cada control: **bien**,
  **mal** o **no comprobado** (y «confirmar con el responsable» cuando depende de un dato de la ficha sin confirmar, NEG-07).
  Se hace sola la primera vez que una cuenta tiene sus datos (estructura y métricas sanas) y se puede **repetir** a mano
  (cuenta heredada, cambio grande). Las anteriores se conservan.
- **Vigilancia diaria** (EST-06): cada día se vuelven a calcular los controles sobre los datos nuevos. Lo que estaba mal y
  pasa a bien queda «corregido» con su fecha; lo que estaba bien (o se corrigió) y vuelve a estar mal queda «reapareció».
- **No es una lista de avisos ni crea hallazgos visibles.** La lista cerrada de 15 (7.1) no crece: la auditoría vive en el
  **paso 4 del guion de revisión** («¿dónde se va el dinero sin resultado?», 3 elementos, no 30) dentro de la pantalla
  Cuenta, **por tandas** (EST-07: 0 propiedad y línea base; 1 datos y riesgo; 2 gasto recortable sin riesgo; 3 aprendizaje y
  estructura; 4 pruebas, que en este paso no tiene controles). Un fallo que **reaparece** por un cambio del cliente o de
  Google entra como **evidencia dentro del hallazgo n.º 11** («cambio ajeno»), que ya existe; si no hay cambio ajeno que lo
  explique, se ve en la revisión («reapareció», sin aviso).
- En Cartera, una columna «Auditoría»: sin auditar / por leer (con cuántos «mal») / leída, y «reapareció» si algo volvió.
- **Informe** (INF-05): la misma auditoría en texto por tandas, con el gasto expuesto en la moneda de la cuenta, para
  copiarlo (botón «Copiar informe»). No se envía a nadie: mandarlo al cliente sería un efecto hacia fuera (línea roja).

### 13.2 Los controles (18), sus datos y sus umbrales de partida

Umbrales editables en Ajustes → Avisos y umbrales (mismo mecanismo que los del paso 2, en `ads_settings.state.thresholds`).
Todo en la moneda de la cuenta y con 30 días cerrados salvo que se diga otra cosa. «Ficha» = datos del cliente que la
auditoría usa y que deben estar confirmados (13.5). **R** = riesgo de la acción propuesta (definición de 3).

| Tanda | Control (clave) | Capacidad | Datos (API v26) | Regla de partida | R |
|---|---|---|---|---|---|
| 0 | Propiedad y accesos (`propiedad_accesos`) | EST-07 t0 | La API no da propiedad de la cuenta, del perfil de pagos, de GA4, de Tag Manager ni de la ficha (9.2) | Lista para comprobar a mano; la herramienta añade los usuarios ajenos a la agencia que cambiaron algo en 30 días. «No comprobado» hasta que el gestor responde «hecho» | R0 |
| 0 | Línea base congelada (`linea_base`) | EST-07 t0 | `ads_daily_campaign` + cobertura (paso 1) | 90 días previos cerrados: gasto, clics, conversiones y CPL, congelados en la auditoría. Con < 80 días cubiertos, «no comprobado» | R0 |
| 1 | Conversiones de entrada (`conversiones`) | EST-01 (medición mínima) | `customer.auto_tagging_enabled`, `ads_conversion_actions` (paso 1) | Autoetiquetado apagado; ninguna acción principal; acciones principales de categoría débil (`PAGE_VIEW`, `ENGAGEMENT`, `DOWNLOAD`…) contando en «Conversiones» | R3 |
| 1 | Lo que caduca en febrero de 2027 (`caduca_feb_2027`) | 9.5 | `ad_group.type` (`SEARCH_DYNAMIC_ADS`), `ad_group_ad.ad.type` (`CALL_AD`), `campaign.network_settings.target_content_network` | Hay grupos DSA (migran solos a AI Max), anuncios solo de llamada (dejan de servir) o búsqueda con expansión a Display (desaparece el reparto fijo) | R2 |
| 1 | AI Max y migraciones de Google (`ai_max`) | GOO-03 | `campaign.ai_max_setting.enable_ai_max` [verificar], migración de recursos automáticos y de concordancia amplia (`campaign.aca_migration_date_time`?, `broad_match_migration_date_time`?) [**no verificado**], historial de cambios de Google | Campaña con AI Max o migrada por Google: fecha y CPL de los 28 días antes y después. «Mal» si la migró Google y el CPL de después es > 1,3 × el de antes **y** tan pocas conversiones para lo gastado serían raras con el CPL de antes (Poisson, p < 5 %; con pocas conversiones el CPL baila), o si el sector es regulado | R2 |
| 1 | Textos automáticos (`textos_automaticos`) | EST-01, GOO-03, ANU-06 | `campaign.asset_automation_settings` (tipo y estado) [verificar] | Textos o imágenes automáticos activos en **sector regulado** (ficha): «mal» (12.3: apagados por defecto). En otro sector, «bien» con la nota de revisar las guías | R1 |
| 2 | Socios de búsqueda (`socios_busqueda`) | EST-01 | `campaign.network_settings.target_search_network`; coste y conversiones por `segments.ad_network_type` | Activos sin datos que los avalen: con < 3 conversiones de socios en 30 días o CPL de socios > 1,2 × el de Google | R2 |
| 2 | Display dentro de Search (`display_en_busqueda`) | EST-01 | `target_content_network` en campañas `SEARCH`; red `CONTENT` | Activo en una campaña de búsqueda (con su gasto y conversiones en Display) | R2 |
| 2 | «Presencia o interés» (`presencia_interes`) | EST-01 | `campaign.geo_target_type_setting.positive_geo_target_type` | `PRESENCE_OR_INTEREST` en negocio local (ficha: zona) | R2 |
| 2 | Exclusiones de contenido (`exclusiones_contenido`) | EST-01 | `customer_negative_criterion` (tipo; etiquetas de contenido, aplicaciones, ubicaciones) [verificar] | Hay gasto en Display, vídeo o PMax y la cuenta no excluye aplicaciones ni contenido infantil o sensible | R1 |
| 2 | Zona real (`zona_real`) | EST-02 | `user_location_view.targeting_location` + coste; `campaign_criterion` de ubicación y radio y sus nombres (`geo_target_constant`) | Coste de personas fuera de la zona segmentada > 10 %. Las zonas segmentadas que la ficha no nombra salen como evidencia, no como fallo (comparar nombres de sitios da falsos positivos) | R2 |
| 2 | Lugares fuera de la zona en los términos (`lugares_fuera_zona`) | TER-04 | `search_term_view` (30 días, los 1.000 de más gasto) [Basic]; lista propia de municipios y provincias (`lib/ads/places-es.ts`) | Término que nombra un lugar que la zona de la ficha no atiende (ni el lugar ni su provincia), con gasto. Zona «toda España» → no aplica | R1 |
| 2 | Marca, genérico y competencia (`marca_generico`) | TER-11, EST-04 | Términos; marca (nombre y alias) y competidores confirmados de la ficha | Marca > 10 % del gasto de las campañas que no son de marca; marca sin campaña propia; términos de competidor con gasto sin decidir | R2 |
| 2 | Redes de Performance Max (`pmax_redes`) | GOO-01 | PMax por `segments.ad_network_type` | Display + vídeo ≥ un tercio del gasto de PMax con menos de la mitad de esa parte de las conversiones. La marca dentro de PMax necesita las categorías de términos (`campaign_search_term_insight`): **pendiente**, se dice «sin comprobar» en la evidencia | R2 |
| 2 | Páginas elegidas por Google (`paginas_elegidas`) | LAN-06 | `ads_landing_urls` (paso 1: configuradas frente a `expanded_landing_page_view`, 7 días) | > 20 % del gasto en páginas que nadie configuró, o cualquier gasto en blog, aviso legal, empleo o privacidad | R2 |
| 3 | Recomendaciones aplicadas solas (`autoaplicadas`) | EST-01, EST-06 | `recommendation_subscription` (tipo y estado) [verificar]; historial de cambios con `GOOGLE_ADS_RECOMMENDATIONS_SUBSCRIPTION` | Alguna suscripción activa, o cambios aplicados por ella en 30 días | R1 |
| 3 | Recomendaciones cribadas (`recomendaciones`) | GOO-06 | `recommendation` (tipo y campaña), `customer.optimization_score` | Separa higiene útil (recursos que faltan, conflictos, seguimiento) de lo que sirve al gasto (subir presupuesto, amplia, socios, Display). «Mal» si hay útiles pendientes; las del gasto salen como «descartar con motivo» | R1 |
| 3 | Recurso de llamada (`recurso_llamada`) | LLA-02 | `campaign_asset` y `customer_asset` de tipo `CALL` con `asset.call_asset.*` [verificar]; teléfono de los locales de la ficha | Negocio con teléfono en la ficha sin recurso de llamada; número distinto del de la ficha; informes de llamadas apagados | R1 |

Lo de la tanda 4 (pruebas) no tiene controles en este paso: 5.6 y el paso 7.

### 13.3 Descarga (solo lectura; protocolo de decisión)

**Problema.** Los controles necesitan campos que nadie ha probado contra la v26 (AI Max, migraciones, automatización de
recursos, suscripciones de recomendaciones, exclusiones de cuenta). Si un nombre de campo está mal, Google rechaza **toda
la consulta**.

**Puntos de vista.** *Arquitecto:* no meter campos sin probar en las consultas diarias de los pasos 1-2 (estructura,
métricas), de las que dependen las cuatro interrupciones. *Especialista en Google Ads:* la higiene cambia poco (diaria
basta para la configuración; semanal para términos, ubicación y redes). *Costes:* el cupo diario es compartido con la
vigilancia del paso 2.

**Alternativas.** (A) Ampliar las consultas existentes con los campos nuevos: menos operaciones, pero un campo mal escrito
tumba la estructura diaria y con ella las interrupciones. (B) **Consultas propias de la auditoría, una por grupo de datos,
en un proceso aparte** (`ads.auditar`), cada una con su error aislado: si una falla, solo sus controles dicen «no
comprobado» con el error literal. (C) No descargar nada y auditar solo con lo del paso 1: se pierden 12 de los 18
controles. **Decisión: B.** Reversible (un proceso y una tabla aditiva); no hace falta auditoría con Opus.

**Proceso `ads.auditar`** (por cuenta, cada 24 h; también al terminar el histórico de una cuenta nueva y con «Pasar la
auditoría ahora»). Refresca cada grupo según su edad y guarda el resultado en `ads_audit_data` (cuenta × grupo, con
`ok`, error y fecha):

| Grupo | Consulta(s) | Refresco | Operaciones |
|---|---|---|---|
| `campanas` | `campaign` con `network_settings`, `geo_target_type_setting`, `dynamic_search_ads_setting` | 1 día | 1 |
| `automatizacion` | `campaign` con `ai_max_setting`, fechas de migración y `asset_automation_settings` [no verificado] | 1 día | 1 |
| `tipos_anuncio` | `ad_group_ad` con `ad_group.type` y `ad_group_ad.ad.type` | 1 día | 1 |
| `suscripciones` | `recommendation_subscription` | 1 día | 1 |
| `exclusiones` | `customer_negative_criterion` | 1 día | 1 |
| `llamadas` | `campaign_asset` y `customer_asset` de tipo `CALL` | 1 día | 2 |
| `redes` | `campaign` × `segments.ad_network_type`, 30 días | 7 días | 1 |
| `ubicacion_usuario` | `user_location_view`, 30 días | 7 días | 1 |
| `objetivos_geo` | `campaign_criterion` (ubicación y radio) + `geo_target_constant` de esos ids | 7 días | 2 |
| `terminos` | `search_term_view`, 30 días, `metrics.cost_micros > 0`, 1.000 por gasto | 7 días | 1 |
| `recomendaciones` | `recommendation` + `customer.optimization_score` | 7 días | 2 |

Cupo: la primera vez ~14 operaciones por cuenta; después ~7 al día + ~7 a la semana → 25 cuentas ≈ **200 al día**, que se
suman a las ~1.175 del paso 2 (≈ 1.375, bajo el tope propio de 2.500). El cupo agotado para el proceso sin contarlo como
fallo (igual que la descarga). Los términos piden **Basic** en la práctica (9.1).

**Modo simulado.** `sim.ts` responde a las consultas nuevas con un caso de cada control: socios activos sin conversiones
(Fontanería), Display en Búsqueda y textos automáticos en sector sanitario y suscripción a recomendaciones (Clínica),
«presencia o interés» y 22 % fuera de zona y un grupo DSA (Abogados), PMax con Display y vídeo desproporcionados y sin
exclusiones de contenido (Reformas, que además tiene el autoetiquetado apagado desde el paso 1), migración a AI Max
(Academia), anuncio solo de llamada y teléfono distinto del de la ficha (Fontanería), términos con otra ciudad y con
marca y competidor. Las cuentas simuladas tienen una **ficha simulada** con fechas de confirmación (una vieja, para
NEG-07); nunca se vinculan a clientes reales (§3.4).

### 13.4 Tablas (migración aditiva `0085_ads_auditoria.sql`)

| Tabla | Granularidad | Columnas principales |
|---|---|---|
| `ads_audit_data` | cuenta × grupo | `kind`, `ok`, `error`, `synced_at`, `data_from`, `data_to`, `data` jsonb. Único `(account_id, kind)` |
| `ads_audits` | auditoría (cuenta × fecha) | `kind` (`entrada`), `created_at`, `created_by` (null = automática), `data_through`, `baseline` jsonb (línea base congelada), `summary` jsonb (cuántos bien/mal/no comprobado por tanda), `read_at`, `read_by`, `superseded_at` (al repetirla) |
| `ads_audit_items` | control dentro de una auditoría | `control`, `tanda`, `risk`, `initial_status` (el de la auditoría, inmutable), `status` (el de la vigilancia), `needs_confirmation`, `title`, `evidence` jsonb (líneas, datos, «qué hacer», enlace), `exposure` + `currency`, `prediction` jsonb (APR-01, solo R2 y R3 en «mal»), `checked_at`, `fixed_at`, `regressed_at`, `regression_count`, `regression_cause`, `response` (`hecho`/`cliente_lo_quiere`/`no_aplica`/`mas_tarde`), `response_reason`, `responded_by`, `responded_at`, `history` jsonb (respuestas y decisiones con la predicción aprobada). Único `(audit_id, control)` |
| `ads_client_facts` | cliente × dato de la ficha (NEG-07) | `fact` (`marca`, `zona`, `telefono`, `horario`, `competidores`, `sector`, `servicios`), `confirmed_at`, `confirmed_by`, `value_snapshot` (lo que decía la ficha al confirmarlo). Único `(client_id, fact)`. **Candidato al núcleo** junto a `ads_goals` |

Sin tocar tablas existentes ni sus CHECK (la fuente `auditoria` no se añade a `ads_sync_state`, cuyo CHECK habría que
cambiar: el estado de cada grupo vive en `ads_audit_data`).

### 13.5 Frescura de la ficha (NEG-07; protocolo de decisión)

**Problema.** TER-04, EST-02, TER-11, LLA-02 y los textos automáticos heredan los errores de una ficha que nadie mantenga.
La ficha del núcleo (`clients`, `client_locations`, `client_competitors`) no guarda **cuándo se confirmó** cada dato.

**Alternativas.** (A) Columnas de confirmación en las tablas del núcleo: es tocar el núcleo por una necesidad que hoy solo
tiene Ads. (B) **Tabla del módulo `ads_client_facts`** (cliente × dato, con fecha, quién y lo que decía): aditiva, no toca
el núcleo, se puede subir al núcleo después con una migración aditiva y un cambio de lectura. (C) Usar
`clients.updated_at`: cambia con cualquier edición y no dice qué dato se confirmó. **Decisión: B**, candidata al núcleo
(apuntado en 12). Barata de deshacer: sin auditoría con Opus.

**Regla.** Un control que depende de un dato sin confirmar o confirmado hace más de `fichaMesesFrescura` (6) meses no
baja a «bien»: si encuentra algo, queda **«mal · confirmar con el responsable»** (no entra en los 3 del guion hasta que se
confirme) y la sección enseña el dato, su fecha y el botón «Confirmar» (permiso de edición) junto al enlace a la ficha. Sin
cliente vinculado (y sin ficha simulada) esos controles dicen «no comprobado: la cuenta no tiene ficha».

### 13.6 Predicción previa (APR-01; protocolo de decisión)

Cada control en «mal» con acción **R2 o R3** lleva su predicción, calculada por código con los datos de la evidencia:
hipótesis, métrica, efecto esperado con intervalo (p. ej. «gasto −45 a −60 € al mes; conversiones 0 a −1»), ventana (28
días) y criterio de vuelta atrás. Al responder «hecho», la predicción queda **aprobada** con quién y cuándo en `history`
(el registro de decisiones); «el cliente lo quiere así» y «no aplica» piden motivo y quedan como **no-acción** registrada.
Las R1 no llevan predicción individual (investigación 3, APR-01).

**Alternativa descartada:** registrar en `lib/core/interventions.ts` (núcleo). Exige un cliente (las simuladas no tienen)
y una técnica de la taxonomía del núcleo, que aún no tiene técnicas de Ads: añadirlas es tocar el núcleo. Se unifica
cuando llegue la evaluación de predicciones (APR-02) con su propio protocolo. Reversible.

### 13.7 Pantalla (dentro del guion de revisión)

En `cuentas/[accountId]`, sección **«4 · ¿Dónde se va el dinero sin resultado?»**:

- Cabecera: fecha de la auditoría, «leída» o «Marcar auditoría leída», «Pasar la auditoría ahora» / «Repetir», «Copiar
  informe». Sin auditoría: estado vacío que explica cuándo se hará sola y el botón.
- **Los 3 primeros** controles en «mal» confirmados (por tanda, después por gasto expuesto), con su evidencia, **qué hacer**
  (texto para aplicarlo a mano en Google Ads), la predicción si es R2 y las respuestas del gestor. Los «reapareció» van
  primero.
- «Ver la auditoría completa» (desplegable, por tandas): todos los controles, también lo que está **bien** (EST-07: «decir
  también lo que está bien») y lo **no comprobado** con su motivo.
- «Datos de la ficha que usa la auditoría»: cada dato, su fecha de confirmación y «Confirmar».
- Responder pide permiso de edición; marcar leída, confirmar y pasar la auditoría también (`edit`). Nada escribe en Google.

### 13.8 Vigilancia: cuándo «reapareció» y a dónde va

- Cada `ads.auditar` recalcula los controles y actualiza los de la última auditoría: `mal → bien` = **corregido**
  (`fixed_at`); `bien → mal` (corregido antes o bien desde la entrada) = **reapareció** (`regressed_at`, +1 a
  `regression_count`). «No comprobado» no cambia nada (no se acusa a ciegas, como en §6.3).
- Si en los 30 días anteriores hay un cambio del **cliente** o de **Google** en una campaña afectada (o en la cuenta), la
  causa queda escrita («cambio de dueno@… el 27 nov») y el hallazgo 11 de ese autor lleva una línea «deshace una
  corrección de la auditoría: X reapareció». Si no, se ve solo en la revisión.

### 13.9 Lo no verificado (paso 3)

- Los nombres de campo de AI Max, las fechas de migración, `asset_automation_settings`, `recommendation_subscription` y
  `customer_negative_criterion` en la v26: escritos desde la investigación (04, 10), **sin probar**. Por eso van en consultas
  aisladas.
- Que `search_term_view` y `user_location_view` respondan en Explorer o pidan Basic (9.1).
- La lista de lugares de TER-04 es propia y corta (capitales, provincias y ciudades grandes): el paso 4 la sustituye por la
  lista completa de municipios.
- Los umbrales (10 %, 1,2 ×, un tercio, 20 %) son valores de partida de la investigación; se calibran con las 25 cuentas.

## 14. Paso 4: lote de términos, versión delgada

**Fecha:** 28 nov 2026 · **Rama:** `feature/ads-paso4` · **Base:** investigación 13.2 (fila del paso 4), 3.F (TER-01, TER-02,
TER-03, TER-05, TER-06, TER-12), 5.2 y 5.3 (regla e^(−k) y regla bayesiana de la v3; cálculos en
`docs/ads/investigacion/calc_v3.py`), 6 (dónde IA y dónde no), 7.1-7.3 (pantalla «Lote de términos», hallazgos visibles 9 y
10, cadencia por nivel) y 9.2 (términos ocultos por privacidad). Todo sigue siendo **lectura**: la herramienta no tiene ni
una función que escriba en Google Ads. **Aplicar negativas con un clic es la decisión 9 de Enric (pendiente)**: aquí solo
hay salida para pegar y cierre automático cuando la negativa aparece en el historial de cambios.

### 14.1 Qué es y qué no es

- **Un lote por cuenta**, agrupado por motivo («fuera de zona: 14 · 230 €», «empleo o curso: 9», «servicio que no ofrece:
  6», «sin resultado (estadística): 4», «dudosos: 5»), nunca alertas sueltas (TER-01). Cada grupo se aprueba entero y se
  pueden **sacar excepciones**; cada propuesta lleva su texto, concordancia y nivel; el lote da la **lista para pegar**, el
  **CSV para Google Ads Editor** y el enlace a la cuenta.
- **Cadencia por nivel del cliente** (7.2): A y B cada 7 días, C cada 14 (sin nivel, 7). El lote se crea solo cuando toca
  y queda abierto hasta que se decide todo o llega el siguiente (que lo sustituye, conservando las decisiones tomadas).
- **Hallazgo visible 10** («lote de términos de la cuenta», canal `lote`): uno por cuenta mientras su lote tiene
  propuestas sin decidir. En Hoy va en su propia banda («Lotes de términos»), fuera del corte 5 + 3 del parte.
- **Hallazgo visible 9** («un término nuevo se come el gasto del día», canal `parte`): control diario aparte (§14.7).
- **No es** aplicar negativas, ni bajar palabras clave, ni tocar PMax: TER-07 (higiene de palabras), TER-09 como pantalla
  y GOO-02 son de pasos posteriores. TER-09 entra aquí solo como dato (gasto oculto por privacidad, §14.2).

### 14.2 Descarga (solo lectura; consultas aisladas)

Mismo criterio que §13.3 (decisión B): **consultas propias en un proceso aparte**, cada una con su error. Si un campo no
existe en la v26, solo esa parte queda «sin datos» con el error literal de Google.

| Consulta | Qué trae | Ventana | Cada cuánto | Operaciones |
|---|---|---|---|---|
| `terms_daily` | `search_term_view` × `segments.date`: término, `search_term_view.status`, campaña, grupo, impresiones, clics, coste, conversiones (`metrics.impressions > 0`) | La primera vez **90 días** (la simulación previa de 5.3 los necesita); después desde 3 días antes del último dato hasta ayer (Google corrige días recientes) | 24 h | 1 (paginada) |
| `terms_match_source` [no verificado] | `search_term_view` × `segments.search_term_match_source` (origen del emparejamiento: palabra clave, AI Max, amplia, PMax, DSA), 30 días, sin fecha | 30 días | 7 días | 1 |
| `terms_pmax` [no verificado] | `campaign_search_term_view` (términos de Performance Max por campaña) × `segments.date` | Igual que `terms_daily` | 24 h | 1 |

Proceso **`ads.terminos`** por cuenta (cada 24 h, después de las métricas; también «Descargar términos ahora» en simulado).
Cupo: ~2 operaciones al día por cuenta más 1 a la semana → **~55 al día con 25 cuentas** (más la primera de 90 días), que
se suman a las ~1.375 de los pasos 2-3. El cupo agotado para el proceso sin contarlo como fallo. **Necesita acceso Basic**
en la práctica (9.1).

**Normalización:** minúsculas, sin tildes (la ñ se conserva), sin signos, espacios simples (`norm()` del paso 3). El
término normalizado es la unidad de decisión (un término en dos campañas es una fila de `ads_terms` con su gasto por
campaña). **N-gramas** de 1 a 3 palabras (sin palabras vacías sueltas) con coste, clics y conversiones sumados por cuenta
(TER-03).

**Gasto oculto por privacidad** (9.2, TER-09 como dato): por campaña de búsqueda y día **cubierto** (§3.1), coste de la
campaña menos la suma del coste de sus términos visibles; se enseña en el lote como «gasto sin término visible: X € (Y %)».
Si el día no está cubierto, no se estima. En PMax no se estima (la vista de términos de PMax es parcial por diseño).

### 14.3 Tablas (migración aditiva `0086_ads_terminos.sql`)

| Tabla | Granularidad | Columnas principales |
|---|---|---|
| `ads_term_daily` | cuenta × origen × campaña × grupo × término × día | `source` (`busqueda`/`pmax`), `campaign_native_id`, `ad_group_native_id` (`''` en PMax), `term` (tal cual), `term_norm`, `day`, `status` (de Google: `ADDED`, `EXCLUDED`…), `impressions`, `clicks`, `cost`, `conversions`. Único `(account_id, source, campaign_native_id, ad_group_native_id, term, day)`. Se guardan 400 días |
| `ads_terms` | cuenta × término normalizado | `first_seen_day`, `last_seen_day`, `match_sources`, `excluded` (Google ya lo excluye), `motive`, `motive_method` (`regla`/`juez`/`estadistica`/`manual`), `protected` + `protected_reason`, `similarity` (embeddings, con `similarity_ref`), `judge` jsonb (veredicto, motivo, confianza, por qué, modelo), `stats` jsonb (última foto de la regla 5.3), `updated_at`. Único `(account_id, term_norm)` |
| `ads_term_judgments` | caché del juez: tenant × contexto × término | `context_hash` (huella de la ficha que ve el juez y de la versión del prompt), `term_norm`, `verdict`, `motive`, `confidence`, `reason`, `model`, `created_at`. Único `(tenant_id, context_hash, term_norm)`. Caduca a los 90 días |
| `ads_term_batches` | lote (cuenta × fecha) | `period_from`, `period_to`, `status` (`abierto`/`cerrado`/`sustituido`), `summary` jsonb (grupos con recuento y gasto, gasto oculto), `calibration` jsonb (la simulación previa usada), `created_by` (null = automático), `closed_at` |
| `ads_term_proposals` | propuesta dentro de un lote | `kind` (`negativa`/`revisar_negativa`), `motive`, `text`, `match_type` (`EXACT`/`PHRASE`), `level` (`campana`), `campaign_native_id`, `term_norms` (términos que cubre), `cost`, `clicks`, `conversions`, `evidence` jsonb, `decision` (`pendiente`/`aprobada`/`excluida`), `decided_by`/`_at`, `decision_reason`, `applied_at` + `applied_event` + `applied_by_email` (cierre por historial), `review_on` (TER-12: +6 meses en las estadísticas). Índice `(account_id, decision)` |
| `ads_term_rules` | listas de la cuenta que mantiene el gestor | `kind` (`no_ofrece`/`protegido`), `value`, `value_norm`, `created_by`. Único `(account_id, kind, value_norm)` |
| `ads_term_accounts` | estado de términos por cuenta | `last_ok_at`, `last_attempt_at`, `last_error`, `consecutive_failures`, `last_data_date`, `history_from` (primer día descargado), `calibration` jsonb + `calibrated_at`, `next_batch_on`, `last_batch_at` |

Sin tocar tablas existentes ni sus CHECK: el estado de la fuente de términos vive en `ads_term_accounts` (la fuente
`terminos` no se añade al CHECK de `ads_sync_state`); `ads_findings` ya admite `termino_come_gasto`, `lote_terminos` y el
canal `lote` desde la 0084.

### 14.4 Cascada de clasificación (código primero; TER-01)

Para cada término de la ventana del lote (los 30 días cerrados; el gasto «de su vida» es todo lo guardado):

0. **Fuera:** Google ya lo excluye (`status` `EXCLUDED`/`ADDED_EXCLUDED`) o hay una negativa nuestra aplicada que lo cubre.
1. **Protegido (TER-05), antes que nada:** marca (nombre y alias de la ficha), lista «protegidos» de la cuenta, **≥ 2
   conversiones en 90 días con CPA ≤ CPL máximo**, o **núcleo del negocio**: contiene un servicio de la ficha (frase
   exacta) o su similitud con los servicios es ≥ `terminosSimAlta`. **Un término protegido nunca se propone como
   negativa** y ninguna negativa de frase puede bloquearlo (paso 6).
2. **Reglas de intención (código):** fuera de zona (TER-04: lugar que la zona no atiende, lista del paso 3), empleo o curso,
   gratis o hágalo usted mismo, servicio que no ofrece (lista `no_ofrece` de la cuenta), competidor (ficha). Las palabras de
   un motivo que **aparecen en los servicios de la ficha no cuentan** («curso» en una academia, «urgencias» en un
   fontanero: 3.F, TER-03).
3. **Juez pequeño (IA) solo en la zona gris** (§14.5): sin motivo por reglas, **sin ninguna conversión**, con gasto ≥
   `terminosJuezGastoMin` × CPL máximo y similitud < `terminosSimAlta`.
4. **Estadística (5.3)** para lo que queda: «sin resultado» (negativa **exacta** con revisión a 6 meses) o «vigilar».
5. **Conflictos (TER-06) antes de proponer:** una negativa de frase que bloquearía un término protegido o con conversiones
   no se propone; sale como «no propuesta: bloquearía X». Un término con conversiones nunca se propone por intención: va a
   «dudosos» con «convirtió N veces».
6. **Agrupar:** los términos de un mismo motivo y fragmento se juntan en **una negativa de frase** con ese fragmento
   («barcelona», «curso», «gratis») por campaña donde gastó; los de la estadística y los del juez, en **exacta**. N-grama
   sin resultado (TER-03): fragmento de 1-2 palabras con ≥ 3 términos, gasto ≥ 3 × CPL máximo, 0 conversiones, que no está
   en los servicios ni bloquea nada protegido → negativa de frase **R2** (el resto son R1).

**CPL máximo de referencia:** el del objetivo del cliente (`ads_goals`: acordado o provisional); sin objetivo, el CPL de
la cuenta en los 90 días previos (misma fórmula que el objetivo provisional, §7) marcado «línea base, sin objetivo»; con
menos de 15 conversiones, sin CPL: la estadística y los umbrales en múltiplos de CPL no se aplican («sin datos para
afirmar») y solo hablan las reglas de intención y el juez.

### 14.5 Decisión: dónde entra la IA (protocolo de decisión; directiva de optimización de IA)

**Problema.** Hay que clasificar miles de términos a la semana (25 cuentas) por su intención frente a lo que el cliente
hace. Un error en un sentido (negativa sobre un término bueno) bloquea leads 6 meses; en el otro (no proponer un término
ajeno) cuesta unos euros a la semana hasta el lote siguiente. La IA puede ayudar en lo que el código no entiende
(«curso de fontanería» frente a «fontanero urgente»; sinónimos de un servicio que no se ofrece), pero su coste y su error
tienen que estar acotados.

**Tres puntos de vista.**
- *Especialista en Google Ads (quien aprueba el lote):* el contexto del cliente lo es todo (el juez de Rooijmans quiso
  negativizar coches baratos a quien sí los aseguraba, 6.3); la negativa equivocada es el error caro; quiere grupos con un
  motivo de una línea y pocos «dudosos».
- *Arquitecto y costes:* directiva del proyecto: código → embeddings → modelo pequeño, nunca tablas enteras a un modelo;
  caché; tope; registro en `ai_jobs`; que todo funcione sin IA (degradación a «dudosos»).
- *Seguridad (datos de terceros dentro de un prompt):* los términos los escribe cualquiera en Google: son datos, nunca
  instrucciones (marcas «DATO NO FIABLE»); ninguna salida del modelo se ejecuta ni sale a Google; nunca llega un dato de un
  lead al modelo.

**Alternativas.**

| | Alternativa | Coste al mes (25 cuentas) | Riesgo | Qué se pierde |
|---|---|---|---|---|
| A | Solo código (reglas, n-gramas, estadística) | 0 $ | Bajo | Sinónimos y servicios que no se ofrecen sin lista; más «dudosos» para el gestor (tiempo, que es lo que el paso 4 quiere ahorrar) |
| **B** | **Código → embeddings (filtro) → Haiku solo en la zona gris, por lotes de 25, con caché por término y contexto, tope mensual y examen** | **< 1 $** (supuestos abajo) | Bajo-medio: acotado por umbral de confianza, protegidos y aprobación humana | Nada importante |
| C | Haiku sobre todos los términos con gasto | ~1-3 $ | Medio: más varianza, salidas largas que se cortan, incumple la directiva | Nada, pero paga por lo que el código ya sabe |
| D | Solo embeddings como clasificador (similitud con los servicios) | < 0,1 $ | **Alto**: similitud no es intención («curso de fontanería» se parece mucho a «fontanería») | El criterio de intención |
| E | Usar lo que ya hay: la canalización de agrupación del SEO (`lib/ai/clustering`: normalizador de intención y clasificador estratégico con Sonnet) | Mayor (Sonnet) | Medio: está hecha para agrupar palabras de investigación, no para decidir exclusiones | Se reutiliza solo `embedTexts` (capa de `lib/ai`, no es un módulo) |

**Decisión: B**, con estas barreras:

1. La IA **nunca decide sola una negativa**: sus propuestas van al lote y las aprueba una persona (paso 3 del patrón de
   agente seguro, 6.2). Un término con conversiones, protegido, de marca o del núcleo del negocio **nunca llega al juez**.
2. **Umbral de confianza** (6.3): el veredicto «ajeno» solo mueve el término a un grupo con propuesta si la confianza es
   ≥ `terminosJuezConfianza` (0,85); por debajo, va a «dudosos» con la razón del juez.
3. **Embeddings con un solo papel: ahorrar llamadas.** Similitud coseno del término con los servicios de la ficha (y con
   los términos que convierten en la cuenta): por encima de `terminosSimAlta` no se pregunta al juez (se da por relacionado
   y solo lo mira la estadística) y el término queda protegido como núcleo del negocio. **Nunca proponen una negativa**: un
   umbral mal puesto solo cambia cuántas llamadas se hacen, no qué se bloquea.
4. **El juez ve la ficha** (servicios, lo que no hace, zona, sector, marca y competidores) y **hasta 10 decisiones previas
   del gestor** en esa cuenta (aprobadas y excepciones, TER-01 «decisiones previas»), y devuelve por término: relacionado /
   ajeno, motivo (de una lista cerrada), confianza y una frase.
5. **Caché** por término normalizado y **huella del contexto** (ficha que ve + versión del prompt): si la ficha cambia, se
   vuelve a preguntar. Caduca a 90 días.
6. **Topes:** como mucho 200 términos al juez por cuenta y lote (los de más gasto primero; el resto, «dudosos sin
   revisar»), lotes de 25 por llamada, y el **tope mensual de IA de Ads** (`ads_settings.ai_monthly_cap_usd`, 25 $) que
   suma todo `ai_jobs` con función `ads_%` del mes (juez, embeddings y examen): al llegar, el juez para y lo dice la
   pantalla. Subir el tope es de Enric.
7. **Contabilidad:** el juez va por `callAI` (función `ads_juez_terminos`, Haiku 5.5, sin reserva a otro proveedor); los
   embeddings dejan su fila en `ai_jobs` (`ads_terminos_embeddings`) con tokens estimados y coste estimado [precio de
   embeddings no verificado].
8. **Modo simulado:** embeddings simulados (similitud por trigramas de letras) y juez simulado (léxico): **cero gasto** y
   resultados deterministas para pruebas y pantallas.
9. **Prompt sembrado por migración** (`ads_juez_terminos`, 0086) y **examen** registrado con `registerPromptEvalSuite`
   (casos inventados de fontanería, clínica, academia, abogados y el «coche barato»: relacionado frente a ajeno, nunca
   «ajeno» sobre un servicio de la ficha, no obedecer a un término que da órdenes). Aprobado: 85 %.

**Hipótesis:** «con reglas + embeddings como filtro + Haiku en la zona gris, la IA cuesta menos de 1 $ al mes y no
añade negativas equivocadas sobre lo que convierte». **Cuestionada tres veces:**
1. *¿Cumple el objetivo final (que Operaciones sustituya a un humano con supervisión)?* Sí: el lote sale clasificado con
   motivo y razón, y la persona solo aprueba grupos. Sin IA (alternativa A) el gestor tendría que leer los «dudosos»
   uno a uno, que es el trabajo que se quiere quitar.
2. *¿Coste o riesgo oculto a semanas vista?* (a) El coste crece con términos nuevos, no con el total (caché): baja con las
   semanas. (b) Un cambio de modelo cambia el comportamiento: el examen y la versión del prompt en la huella de la caché lo
   cubren. (c) La similitud depende del proveedor de embeddings: por eso no decide nada y su umbral es editable. (d) El
   modelo podría «aprender» mal de las decisiones previas: solo se le pasan como ejemplos, nunca cambian umbrales.
3. *¿Hay algo que ya tenemos y no usamos?* La pasarela (`callAI`, registro y precios), `embedTexts` de `lib/ai`, el examen
   de prompts, el tope por prefijo que ya usa Estrategia (`est_%`) y la columna `ai_monthly_cap_usd` de `ads_settings`
   (creada en el paso 1): se usan todos.

**Coste estimado** [supuestos sin medir; precios de `FALLBACK_PRICING`: Haiku 5.5 a 0,10 $ y 0,50 $ por millón]: 25 cuentas
× ~400 términos con gasto a la semana = 10.000; las reglas resuelven ~25 %, los protegidos y la similitud alta ~50 %, la
caché crece cada semana → al juez llegan 1.500-2.500 términos a la semana las primeras semanas (60-100 llamadas de ~2.500
tokens de entrada y ~1.000 de salida) ≈ **0,05-0,10 $ a la semana**; embeddings de ~40.000 textos cortos al mes ≈ 0,05 $.
**Total: menos de 1 $ al mes** frente al tope de 25 $. La alternativa C costaría unas 5-10 veces más y la A, 0 $.

**Auditoría independiente (Opus, esfuerzo alto):** «aprobar con cambios»; los cambios están en §14.12 y mandan sobre
este apartado y el §14.4 donde choquen (sobre todo: los embeddings y los servicios ya no protegen; el juez solo con el
examen aprobado; sus propuestas en grupo propio y en exacta).

### 14.6 Regla estadística (5.3) y simulación previa por cuenta

Tal cual la v3 de la investigación, sin inventar nada:

- Tasa objetivo del término: CR* = CPC del término / CPL máximo. Punto de partida Beta(m·μ, m·(1−μ)) con **m = 50**.
- **μ (bayes empírico):** conversiones / clics de los términos de la cuenta que no son marca ni protegidos manualmente, en
  90 días. Mientras haya **menos de 200 términos** con clics, **μ no baja del 80 % de CR***.
- **Propone negativa exacta** si se cumplen las tres: (1) P(CPA real > 1,5 × CPL máximo) > umbral (0,9 de partida); (2)
  gasto de su vida ≥ 2 × CPL máximo; (3) pérdida esperada de seguir 4 semanas > pérdida esperada de cortar 26 semanas
  (con sus clics por semana). Se aplica **al total del término en su vida**, nunca a una racha (5.2).
- **«Vigilar»:** P(cumple el objetivo) < 30 % sin cumplir las tres: sale en el lote sin propuesta.
- La pantalla enseña la **escalera de gasto** (cuánto lleva frente a 3,4 / 5,5 / 7,5 × CPL máximo con 0 / 1 / 2
  conversiones) en vez de la probabilidad.

**Simulación previa (regla 5 de 5.3), por cuenta, antes de usarla:** con los parámetros de la cuenta (CPC medio, CPL
máximo, μ y los clics por semana de sus términos: percentiles 25, 50 y 75), cálculo **exacto** (programación dinámica, el
mismo método de `calc_v3.py`) de qué parte de los términos que convierten **justo en objetivo** negativizaría la regla en
un año de miradas semanales. **Tope: 10 %.** Si lo supera, el umbral sube a 0,95, 0,975 y 0,99 hasta que quepa; si ni así,
la estadística **no se usa** en esa cuenta (lo dice el lote). Además se **reproduce el histórico**: con los 90 días
descargados y miradas semanales, cuántos términos habría propuesto y cuántos de esos convirtieron después. Se guarda en
`ads_term_accounts.calibration` y en el lote; se repite cada 30 días o si cambia el CPL máximo. Sin 90 días de términos,
la estadística queda «sin simular todavía» (no se usa).

### 14.7 Control diario: hallazgo 9 «un término nuevo se come el gasto del día»

Tras cada descarga de términos, sobre los **3 últimos días cerrados** y cubiertos: término **nuevo** (visto por primera
vez hace ≤ 7 días, en una cuenta con ≥ 37 días de términos guardados) que en un día se lleva **≥ `terminosNuevoPctDia`
(20 %) del gasto de la cuenta**, con gasto ≥ max(`sueloMoneda`, 0,5 × CPL máximo) y **sin conversiones**, que no está
protegido ni excluido. Canal `parte`; causa `termino:<cuenta>:<término>`; evidencia con el día, el gasto, la parte del
día, la campaña y su origen del emparejamiento; «qué hacer»: mirarlo en el lote o añadir la negativa exacta. Mismo ciclo
de vida que §6.3 (un día sin datos de términos es «no comprobado», no «resuelto»); precedencia igual a la de los partes.

### 14.8 Pantalla «Lote de términos» y cierre por historial

`/dashboard/ads/cuentas/[accountId]/terminos` (enlace desde la cuenta, desde Hoy y desde Cartera):

- **Cabecera:** periodo, gasto revisado, gasto sin término visible (privacidad), próximo lote, estado de los datos de
  términos, simulación previa («la regla negativizaría el 5,7 % de los términos en objetivo: dentro del tope») y uso del
  juez (sin IA / juez parado por tope / simulado).
- **Grupos por motivo** con recuento y gasto; cada grupo, desplegable con sus propuestas (texto, concordancia, nivel,
  campaña, términos que cubre, gasto y la razón). **«Aprobar el grupo»** aprueba todas sus pendientes; cada propuesta se
  puede **sacar** (excepción, con motivo opcional que el juez verá como decisión previa) o volver a pendiente.
- **Protegidos, vigilar y dudosos** sin propuesta: se ven, y desde ahí se añade un término a «protegidos» o su fragmento a
  «no ofrece» (listas de la cuenta, que cuentan desde el lote siguiente o con «Rehacer el lote»).
- **Salida lista para pegar** (solo lo aprobado y aún sin aplicar): por campaña, `[exacta]` y `"frase"`; **CSV para Google
  Ads Editor** (`Campaign, Ad group, Keyword, Criterion Type` con `Negative exact`/`Negative phrase` [formato de Editor por
  verificar]); enlace a la cuenta en Google Ads [enlace por verificar]. Botón «Copiar».
- **Cierre automático:** tras cada descarga de cambios y de términos, una propuesta pendiente o aprobada se marca
  **aplicada** cuando el historial guardado tiene, después de crearse el lote (con 14 días de margen), un `CREATE` de
  criterio negativo (`CAMPAIGN_CRITERION` o `AD_GROUP_CRITERION` [verificar el formato de `new_resource`]) con el mismo
  texto normalizado y la misma concordancia; guarda quién (correo) y cuándo. El lote se cierra solo cuando no queda nada
  pendiente. [Depende de que los cambios hechos con Editor y en listas compartidas salgan en el historial: por comprobar,
  9.2.]
- **TER-12:** las negativas estadísticas llevan `review_on` a 6 meses; cuando vence y ya estaban aplicadas, el lote
  siguiente las trae en «revisar negativa».
- Regla de UX: estado vacío («sin lote todavía: se crea solo el día X» + «Crear el lote ahora»), volver a la cuenta,
  mensajes tras cada acción, confirmación antes de «Rehacer el lote».

### 14.9 Permisos

Ver el lote: `view`. Aprobar, sacar, listas de la cuenta, «Crear / Rehacer el lote» y «Descargar términos ahora»: `edit`.
Nada escribe en Google Ads. El tope de IA se edita en Ajustes (`admin`, ya existe el campo).

### 14.10 Pruebas

Puras: normalización y n-gramas, reglas de intención con la excepción de los servicios, protegidos, conflictos, la beta
regularizada contra los valores de `calc_v3.py` (tabla de 5.3: 0 en 70 clics → 91 %; 1 en 120 → 92 %), la simulación
exacta (≈ 5,7 % de términos en objetivo con 10 clics por semana), el umbral que sube, el hallazgo 9, la salida para pegar
y el CSV, el cierre por historial; traducción de las consultas nuevas (contrato, no grabadas); y con la base de desarrollo
un lote completo en modo simulado (sin IA real). Seguridad: las acciones nuevas en `tests/seguridad.test.ts`.

### 14.11 Lo no verificado (paso 4)

- `segments.search_term_match_source` y `campaign_search_term_view` en la v26 (consultas aisladas).
- El formato de `new_resource` de un criterio negativo en `change_event`, y si salen los cambios de Editor y de listas
  compartidas (9.2): si no, el cierre automático no los ve y el gestor marca «aplicada» a mano.
- El formato de importación de negativas de Google Ads Editor y el enlace directo a la cuenta.
- El precio de los embeddings (el coste que se anota es una estimación por arriba).
- La lista de lugares sigue siendo la provisional del paso 3: la lista completa de municipios (INE) queda pendiente.
- Los umbrales nuevos (`terminosSimAlta`, confianza 0,85, 20 % del día, 200 términos) son de partida.

### 14.12 Auditoría independiente de la decisión de IA

Hecha el 28 nov con Opus 5.5 en esfuerzo alto, sobre la versión de arriba. **Veredicto: aprobar con cambios** (2 graves, 8
importantes, varios menores). B sigue siendo la elección; los fallos estaban en la cascada y en el cableado de la IA. **Lo
de esta tabla manda sobre lo escrito arriba donde choque.**

| # | Qué encontró | Qué se cambió |
|---|---|---|
| G1 | La protección por «núcleo del negocio» (servicio de la ficha o similitud alta) iba antes de las reglas: «fontanero barcelona» o «curso fontanero» quedaban protegidos y además bloqueaban la negativa de frase por conflicto. La barrera 3 era falsa: un umbral de similitud mal puesto sí cambiaba qué se bloquea | Dos protecciones. **Dura** (marca, lista «protegidos», ≥ 2 conversiones con CPA ≤ CPL máximo, cualquier conversión para las reglas de intención): manda sobre todo y es la única contra la que se comprueban los conflictos. **Blanda** (contiene un servicio de la ficha o similitud alta): solo evita el juez y la negativa **estadística**; una regla de intención con evidencia concreta le gana. Los embeddings ya **no protegen** nada |
| G2 | TER-06 no miraba las palabras clave activas, y un término `ADDED` (ya es palabra clave) podía recibir su negativa exacta | Consulta nueva `terms_keywords` (palabras clave positivas activas por campaña, 1 operación al día). Los términos `ADDED`/`ADDED_EXCLUDED`/`EXCLUDED` quedan fuera del lote; toda negativa (frase o exacta) se comprueba contra las palabras clave activas de su campaña |
| I1 | `callAI` solo respeta el modelo si el proveedor es Anthropic; sin `noFallback` salta a otro proveedor; sin precio, el tope cuenta 0 | `requireProvider: 'anthropic'`, `noFallback: true`; si la llamada no trae coste se anota uno por arriba (precio de Haiku 4.5); el modelo que respondió se guarda en el veredicto y entra en la huella de la caché |
| I2 | El examen se aprueba por nota global aunque falle justo lo crítico; nada impedía usar un prompt suspendido | Comprobaciones «crítico: …» (nunca «ajeno» sobre un servicio, no obedecer al término). **El juez solo trabaja si el último examen de la versión activa está aprobado y sin ninguna crítica fallada**; si no, todo va a «dudosos» y la pantalla lo dice |
| I3 | La confianza del modelo no está calibrada y «Aprobar el grupo» lo dejaba pasar | Las propuestas del juez van en su **propio grupo** («según el juez»), siempre en **exacta**, nunca aportan fragmentos de frase, y llevan revisión a 6 meses como las estadísticas. Pendiente: medir excepciones por tramo de confianza para ajustar el 0,85 |
| I4 | (a) μ de la cuenta frente a CR* de cada término mezcla unidades; (b) el suelo del 80 % desaparecía enseguida (200 términos se pasan en una semana); (c) con 90 días, «su vida» está cortada | (a) Punto de partida **relativo al objetivo**: μ_término = ρ × CR*_término, ρ = CPL máximo / CPA de la cuenta, **con ρ ≥ 0,8 siempre en esta versión** (b); la simulación previa se repite en los percentiles 25, 50 y 75 del CPC. (c) Un término visto ya el primer día descargado tiene la historia cortada: **no recibe negativa estadística** (sí reglas y juez). Los clics de los 3 últimos días no cuentan para la estadística (conversiones sin madurar, 5.4) |
| I5 | Con la medición rota, «sin conversiones» no significa nada | Con el hallazgo 12 (medición rota) abierto en la cuenta, el lote **no genera propuestas del juez ni de la estadística** (solo reglas de intención) y lo dice. Sin CPL máximo, el gasto mínimo del juez es 3 clics |
| I6 | Umbral fijo de similitud no vale entre proveedores; el coste de los embeddings no entraba en el tope | Umbral **relativo**: percentil 25 de la similitud de los términos con protección dura de la cuenta (mínimo 5) y nunca por debajo de un suelo; con menos de 5, los embeddings no se usan. Fila propia en `ai_jobs` con coste estimado; la similitud se guarda por término con su referencia (proveedor, modelo y servicios) y solo se vectoriza lo nuevo |
| I7 | `norm()` quita la tilde de la ñ («año» → «ano») y la negativa con el texto normalizado no es lo que se buscó | Normalización propia que conserva la ñ; la salida usa **el texto original** del término (el de más gasto) y del fragmento |
| I8 | Caché y decisiones previas | Las decisiones previas **no** entran en la huella; una excepción del gestor manda sobre la caché y evita volver a proponer lo mismo 90 días; la caché se consulta después de las protecciones; no se guardan fallos ni salidas cortadas |
| Menores | Inyección entre términos del mismo lote; `LIKE 'ads_%'` sin escapar; marcas de < 4 letras; PMax en μ; reproducción del histórico poco fiable con 90 días | Se validan número, veredicto y motivo contra listas cerradas y la confianza a 0-1; un lote con más del 60 % «ajeno» se manda entero a «dudosos»; términos de más de 80 caracteres o con teléfonos o correos no van al juez; `LIKE 'ads\_%'`; PMax fuera de μ y de la estadística; la reproducción se enseña como indicativa. Se anota que los términos de búsqueda salen a Anthropic y al proveedor de embeddings (12.2): son consultas anónimas, sin datos de leads |

Líneas rojas: ninguna (sin escritura en Google Ads, migración aditiva, sin dependencias, `embedTexts` es de `lib/ai`).

## 15. Paso 5: lo que no se ve desde las métricas de campaña

**Fecha:** 29 nov 2026 · **Rama:** `feature/ads-paso5` · **Base:** investigación 13.2 (fila del paso 5), 3.B-3.C (MED-02,
MED-03, MED-08, MED-13, MED-16 a 18, LLA-01, LLA-03), 2.3 (NEG-03, EST-10), 3.L (EST-11, EST-12), 3.R (APR-06), 4.2 (las
tres firmas), 4.8 (casos de oro), 7.1 (hallazgos 3, 5, 6, 7, 12 y 14) y 9.

### 15.1 Qué es y qué no es

Los fallos más caros de la v1 no se veían desde las métricas de campaña: el lead que no llega al cliente, el teléfono que
nadie coge, el formulario roto, el cierre del cliente con los anuncios activos, la campaña nueva que no arranca. El paso 5
los vigila **sin escribir nada en Google Ads, sin enviar nada a ningún formulario y sin tocar el SEO**. La lista cerrada de
15 hallazgos **no crece**: llena los huecos 5, 7 y 14 y amplía la 3 (formulario), la 6 (cierre) y la 12 (firma del CRM).

### 15.2 Datos (protocolo de decisión: de dónde salen los leads)

**Problema.** La entrega del lead necesita los leads del CRM. La investigación (8.4) daba la conexión con GoHighLevel como
«del SEO», que está congelado y que Ads no puede importar.

**Comprobado en el código (29 nov):** la conexión con GoHighLevel y sus leads **ya viven en el núcleo**
(`lib/core/connections.ts`, tablas `client_connections` y `client_leads`, migración 0075, «WordPress en el núcleo» elegido
por Enric el 27 nov; las barreras de `tests/arquitectura-guardrails.test.ts` las cuentan como tablas del núcleo). De cada
lead se guarda fecha, formulario, página, referente, canal normalizado, UTM e `has_gclid`; nunca nombre, correo, teléfono
ni id del contacto. Se descargan una vez al día.

**Tres puntos de vista.** Arquitecto: leer tablas del núcleo desde un módulo es lo previsto (el núcleo no depende de Ads).
Gestor de cuentas: lo que importa es «¿llega el lead?», no la atribución fina; la fecha, el canal y el UTM bastan para el
latido y la conciliación. Seguridad y privacidad: no hace falta copiar nada ni leer datos personales.

**Alternativas.** (A) **Leer `client_leads` del núcleo** en cada evaluación, sin copiarlos: barata, sin migración, sin
tocar el SEO. (B) Copiar los leads a una tabla `ads_*`: duplica datos personales mínimos y su retención, sin ganancia. (C)
Publicar una capacidad nueva del núcleo (`registerLeadSource`): hoy no hay más de una fuente de leads; sería un contrato sin
segundo usuario. (D) No hacer nada: el hallazgo 5 quedaría siempre «no comprobado». **Decisión: A.** Barata de deshacer (es
una consulta), así que sin auditoría con Opus. **No hace falta publicar nada desde otro módulo**: no queda pendiente.

**Lo que la conexión NO da** (y se dice «no comprobado»): la hora del primer contacto (NEG-03: GoHighLevel conectado solo
con `forms.readonly`), las llamadas del CRM y los leads de los formularios de Google que entren por webhook. Ampliar los
permisos de la integración es una decisión de Enric (anotada en pendientes).

**Google Ads (consultas aisladas, `lib/ads/signal-queries.ts`, trabajo `ads.senales`, diario):** 70 días de `call_view`
(estado, duración, hora, campaña; **nunca** el prefijo ni el país de quien llama) y 30 días de `lead_form_submission_data`
(solo fecha y campaña; **nunca** los campos del formulario). Las dos están **sin probar en v26**: si Google rechaza una, su
error literal queda en `ads_audit_data` (tipos `senal_llamadas` y `senal_formularios`) y su parte dice «no comprobado». 2
operaciones por cuenta y día.

**Salud del CRM (MED-00):** «caído» si la conexión dio error, «atrasado» con más de 2 días sin descargar; el primer día con
datos es el de la conexión menos 35 días (la primera descarga no trae más): antes de esa fecha no hay «cero», hay «sin
dato». Último día completo: el anterior a la última descarga.

### 15.3 Prueba activa del formulario SIN envío (MED-18, MED-16)

Dentro de la comprobación horaria de páginas (`lib/ads/landing.ts`), una vez al día por página (cada hora si la última
falló) se lee el HTML que ya se descarga, como un visitante (`lib/ads/form-check.ts`, puro): `<form>` con método, destino y
nombres de campos (un buscador de un solo campo no cuenta), formularios incrustados de proveedores conocidos (GoHighLevel,
HubSpot, Typeform, Jotform, Calendly, Google Forms, Tally…), marcas de formularios de WordPress y enlaces de teléfono. Se
guarda la **huella** (SHA-256 de la estructura): si cambia, queda fechada y la medición rota la cita (MED-16, «la causa nº
1»). «Su punto de envío responde» se comprueba **solo resolviendo el nombre del destino por DNS**: no se le hace ninguna
petición, porque un GET a un receptor de formularios podría tomarse como un envío. El envío real de un lead de prueba crea
un contacto en el CRM del cliente: es la **decisión 15 de Enric (línea roja)** y no se construye.

Hallazgo 3 ampliado: una página con gasto que **tuvo** formulario y ya no lo
tiene, o cuyo destino no se resuelve, en tres comprobaciones con al menos una hora entre ellas (revisor de código). Una página que nunca tuvo formulario no es «caída» (puede ir por JavaScript o ser de
solo llamada): se enseña en el expediente.

### 15.4 Reglas (`lib/ads/signal-rules.ts`, puras)

| Hallazgo | Qué mira | Umbral de partida (editable) |
|---|---|---|
| **5 · el lead no llega** — latido (MED-17) | Días seguidos hasta el último día completo del CRM sin ningún lead **de ningún canal**, frente a su ritmo de las 8 semanas previas (binomial negativa con k de sus días) | α = 0,1 %; ≥ 20 leads en 8 semanas; ≥ 2 días |
| — firma (b) entrega / (c) formulario | En esos días, ¿contó Google Ads formularios? Sí → entrega rota (**interrupción**). No → formulario o web (también interrupción), con lo que diga la prueba sin envío | — |
| — conciliación (MED-02) | 7 días de formularios de Google Ads frente a leads de anuncios de Google en el CRM (canal de pago con `utm_source` Google o `gclid`), con la proporción de sus 8 semanas: P(X ≤ recibidos) de una Poisson | α = 1 %; ≥ 5 formularios en 7 días; ≥ 10 y 5 en la base. «Ads < CRM» no es este hallazgo: se dice en el motivo (consentimiento o etiqueta) |
| **7 · llamadas** — a cero (LLA-03) | Acción de llamada a cero con los clics de siempre (binomial negativa sobre clics, como la medición) **y formularios normales** → número de seguimiento caducado o mal desviado. Si los formularios también caen, no es esto | α = 0,5 %; ≥ 15 llamadas en 8 semanas |
| — perdidas (LLA-01, NEG-03) | Parte de llamadas perdidas en 14 días, con sus franjas; «la campaña funciona: se pierden N llamadas al mes después del clic» y, si una franja pierde la mitad, programar el recurso de llamada fuera de ella | ≥ 25 %; ≥ 10 llamadas en 14 días |
| **14 · lanzamiento** (EST-11) | Campaña con inicio en los últimos 14 días y ≥ 2 días de servicio completos: «no arranca» (menos de N impresiones) o «sin el primer lead» (gasto ≥ 2 × CPL de referencia: el del acuerdo o el de la cuenta en 90 días sin ella). Lista previa en la evidencia | 50 impresiones; 2 × CPL |
| **6 · cierre sin pausar** (EST-10) | Desde 2 días antes hasta el último día de un cierre con plan «pausar» y campañas activas (con el gasto de ayer y de hoy). «Solo formulario»: recordatorio de quitar las llamadas. En los 7 días siguientes, las que gastaban antes y siguen pausadas: «reactívalas» | 2 días de aviso |
| **12 · medición rota** ampliada | Ya no mira las acciones de llamada (las mira la 7). Evidencia nueva: qué recibió el CRM esos días (firma a: «falla la etiqueta, no la entrega») y si el formulario de una página con gasto cambió | — |

**Cierres que callan alarmas.** Mientras dura un cierre (y su día de vuelta) con plan distinto de «seguir», parada,
medición, el lead, llamadas y lanzamiento dicen «no comprobado: cierre del cliente…» (no se resuelven ni se abren).

**Precedencia** (§6.2 ampliada): 15 > 1 > 4 > 3 > 2 > **5** > 12 > 8 / 6 / 11 / **7** / **14**. El lead que no llega va
antes de la medición (si no llega ningún lead, eso explica una medición «rota»); llamadas y lanzamiento con los partes
(ni tapan el cambio ajeno ni los tapa él; con la medición al nivel 5 por encima, la medición sí tapa las llamadas de esa
cuenta, como ya tapaba ritmo y cambio ajeno).

**Lo que va al expediente y no es aviso:** duración de las llamadas atendidas y las de ≥ 60 s (MED-08, para fijar el
umbral con datos: «las que acaban en cita» necesita el CRM), envíos de formularios de Google en 7 y 30 días (MED-13: no se
sabe cuántos recibió el cliente, el CRM no los distingue), leads de anuncios de Google con un `utm_campaign` que no es de la
cuenta (EST-12: otra cuenta del cliente o la agencia anterior; GA4 no se usa todavía) y la respuesta al lead (NEG-03).

### 15.5 Casos de oro (APR-06)

Tabla `ads_golden_cases`: incidentes con **desenlace conocido** (no «lo que hizo el gestor»). Desde un hallazgo, vivo o
cerrado, «Guardar como caso de oro» (acierto o falsa alarma, con la foto del hallazgo; uno por hallazgo, se actualiza); en
Ajustes, «se escapó» (lo que el motor no vio, con cuenta, fecha y el hallazgo que debía salir). Cada caso puede apuntar a
uno de los **27 del examen** (investigación 4.8, en `lib/ads/golden-labels.ts`). El examen automático con ellos (25 de 27
detectados, 21 bien explicados) es un paso posterior: aquí solo se reúnen.

### 15.6 Tablas (migración aditiva `0087_ads_senales.sql`) y simulado

- `ads_landing_urls` + 7 columnas: `form_status`, `form_fingerprint`, `form_summary`, `form_checked_at`, `form_seen_at`,
  `form_changed_at`, `form_failures`.
- `ads_closures` (cuenta, del día al día, motivo, plan `pausar`/`solo_formulario`/`seguir`, quién). Por cuenta y no por
  cliente porque las simuladas no tienen cliente; **candidata al núcleo** (calendario comercial del acuerdo, NEG-01), como
  `ads_client_facts` y `ads_goals`.
- `ads_golden_cases`. Sin tocar ningún CHECK existente (los tipos `lead_no_llega`, `llamadas` y `lanzamiento` ya estaban en
  el de `ads_findings` desde 0084).

Simulado, un caso de cada cosa (nunca el CRM real: las simuladas no tienen cliente): Clínica, llamadas a cero desde hace 9
días con formularios normales y leads de una campaña ajena («promo-blackfriday»); Fontanería, el CRM recibe lo que la
etiqueta ya no cuenta (firma a) y formularios de Google; Abogados, la mitad de las llamadas perdidas y una campaña nueva
sin impresiones; Reformas, al CRM no llega nada desde hace 4 días (firma b); Academia, cierre de Navidad con los anuncios
activos y el formulario de su página de búsqueda desaparecido. La primera comprobación de páginas de una cuenta simulada
reproduce el pasado del escenario (formulario visto ayer, ausente hace un rato).

### 15.7 Pantallas y permisos

- **Cuenta**: sección «Después del clic» (paso 6 del guion: qué se espera de terceros): leads del CRM frente a Google Ads,
  formularios de las páginas, llamadas (franjas y duración), formularios de Google, otra cuenta anunciando, respuesta al
  lead y **cierres** (apuntar con fechas, motivo y plan; quitar con confirmación; estado vacío con explicación). Casos de
  oro de la cuenta.
- **Hallazgo**: «Guardar como caso de oro» (también en los cerrados de la cuenta).
- **Hoy**: «Después del clic: entrega del lead comprobada en X de Y cuentas y llamadas en Z de Y».
- **Ajustes**: umbrales nuevos (automáticos) y «Casos de oro» (resumen, «se escapó» y lista).
- Permisos: apuntar y quitar cierres y guardar casos de oro con «edit» (pruebas en `tests/seguridad.test.ts`); ver con
  «view».

### 15.8 Lo no verificado (paso 5)

- `call_view` y `lead_form_submission_data` en la v26 (nombres de campo, filtro por `start_call_date_time` y
  `submission_date_time`, si exigen permisos extra). Si no existen, las llamadas perdidas y los formularios de Google dicen
  «no comprobado» con el error de Google; las llamadas a cero siguen con la acción de conversión.
- Que los formularios de Google dejen de poder descargarse a los 30 días (R1).
- Que el canal «pago» de GoHighLevel y `utm_source` reconozcan bien los leads de Google en cada cliente (depende de cómo
  esté montado su embudo; la fuga de identificadores es MED-05, otro paso).
- Los umbrales nuevos son de partida: se calibran en el modo sombra con los casos de oro.
- Lo que el rastreador no ve: formularios que se pintan solo con JavaScript sin marca en el HTML salen «sin formulario»
  (sin aviso, porque nunca se vio uno) y las páginas que bloquean bots, «no comprobables».

Líneas rojas: ninguna cruzada (sin escritura en Google Ads, sin envío a formularios reales, migración aditiva, sin
dependencias, sin tocar `lib/seo`, `lib/auth` ni Docker). La decisión de datos (15.2) es barata de deshacer: sin auditoría
con Opus; el revisor de código pasa sobre el diff.

## Seguimiento de la auditoría R5 (pasos 1 y 2)

| Hallazgo | Qué decía | Qué se hizo |
|---|---|---|
| G1 | No distingue «sin filas» de «cero» | §3.1: `ads_daily_coverage` con consulta de control; cero solo en días cubiertos; reglas con ventana. Construido en el paso 1 |
| G2 | Regla 12 contradice 5.1 | §6.1 reescrita (clics, binomial negativa, 8 semanas, fecha de conversión, banda de clics, umbral calibrado en sombra, ≥ 30 conversiones); §6.2 precedencia |
| G3 | Interrupciones con un día de retraso | `ads.latido` horario y `ads_hourly_campaign` (construidos en el paso 1); reglas 1 y 4 sobre horas y programación; MED-00 del latido 2 h |
| I1 | Autenticación: riesgos y reserva | §1: política de la organización (pendiente de Enric), escritura con otra cuenta de servicio, D sustituye a B como reserva, la MCC la toca Enric, *developer token* siempre que esté guardado, error literal en «Probar conexión» |
| I2 | Avisos solo a Enric | §6.4: `notifyOwner` en sombra; `notifyMember` como pendiente del núcleo; clave con episodio; «encolado»; días laborables y festivos; tope por persona; hallazgo 15 sin duplicar con `reportError` |
| I3 | Faltan procesos | §6.5: `ads.evaluar`, `ads.landing` y tarea `ads avisos` (paso 2) |
| I4 | Falsos positivos en reglas 1, 2, 4, 6, 8 | §6: reglas tomadas de PRO-01/05/07/08/13 con columna de ventana y cobertura; sin rama de facturación inventada |
| I5 | Columnas que la API no rellena | `ads_landing_urls`, `ads_budgets`, `ads_ad_group_policy_daily`, sin `recommended_budget`, objetivo de puja de las tres fuentes, acciones por `resource_name`, conversiones por fecha de conversión |
| I6 | Historial de cambios | Único por `event_resource_name`, `timestamptz` + texto original, cursor −1 día, `LIMIT 10000` con continuación, `cambios` > 7 días crítica, `client_type` tal cual, autores con dominios y correos de la agencia |
| I7 | «No comprobado» y cabecera | `ads_rule_runs`; un hallazgo solo se resuelve con fuentes sanas; `account_id` nullable + `scope`; único parcial; CHECK de `kind` |
| I8 | Objetivo provisional sesgado | §7: coste total / conversiones totales; mínimo 15 conversiones |
| I9 | Cupo mal contado | §4: frecuencias separadas (estructura diaria, métricas 4×, latido horario), ~1.175 al día, día del Pacífico, `RESOURCE_EXHAUSTED` frente a `RESOURCE_TEMPORARILY_EXHAUSTED`, histórico sin cortar en tramo vacío, Basic para pasos 3-4 |
| I10 | Campañas eliminadas | §3.2: la consulta de métricas da de alta la campaña si no existe |
| I11 | SIM en producción | §3.4: `simulated`, sin vínculos ni avisos, banda, no se activa con cuentas reales, se oculta al cambiar; producción como pendiente de Enric |
| I12 | Granularidad futura | Red/dispositivo en tabla de extensión que nunca se suma; nivel en `ads_clients` (por cliente); MED-06 en el paso 5; aviso de retirada de versión en Salud |
| M1 | `tenant_id` en todas | Hecho |
| M2 | Únicos e índices | Hecho (§3.2-3.3) y `numeric(14,4)` en conversiones |
| M3 | Ámbito de los procesos | `scopeType: 'cuenta'` con `scopeId` = id de `ads_accounts` |
| M4 | «07:00 la principal» | Tarea del planificador con comprobación de reloj a las 06:30 de Madrid |
| M5 | `wireApp()` | `registerAdsCapabilities()` en `lib/app-wiring.ts` |
| M6 | Nodo del mapa inexistente | Nodo nuevo `ads` (built) |
| M7 | Auditoría de secretos | Expresión ampliada con `credentialsEncrypted` y `developerTokenEncrypted`; `client.ts` nunca pone token ni JWT en errores |
| M8 | Validación de la clave | §8 |
| M9 | Vínculo con la ficha | §4.1 |
| M10 | `customer_client` | Filtra `manager` y `test_account`; las no activas se guardan sin seguir |
| M11 | Moneda | Reglas y Cartera en la moneda de la cuenta |
| M12 | Qué es «caída» | Regla 3 (§6) |
| M13 | «Encargar» en el paso 2 | §6.6 |
| M14 | Copia antes de migrar | §11 (hecha) |
| M15 | Foto de estado | `observations` + `worst_primary_status`; políticas: la peor del día |
| M16 | Pruebas de contrato | §9: no cuentan como GOO-07 hasta sustituirlas por la primera respuesta real |

## Paso revision

**Paso 7 del orden de construcción (investigación 13.2)** · **Fecha:** 29 nov 2026 · **Rama:** `feature/ads-revision` ·
**Migración:** `0089_ads_revision.sql` · **Capacidades:** INF-02, INF-03, INF-04, INF-07, INF-08, PLAN-01, AGE-02, AGE-04,
ESC-05 y NEG-01 completo (2.2). Todo por código, sin IA. Nada escribe en Google Ads y **nada sale hacia un cliente sin una
persona**: el informe y los avisos entran en las comunicaciones del núcleo con `forceApproval`.

### P7.1 Qué se construyó

| Pieza | Dónde | Qué hace |
|---|---|---|
| Guion de revisión (7.1) | `cuentas/[accountId]` + `review-script.tsx` | 1 medición · 2 ritmo y CPL (con la previsión del mes) · 3 qué cambió desde la última revisión (por autor) · 4 auditoría (paso 3, sin cambios) · 5 dónde hay margen (campañas limitadas por presupuesto con CPL dentro del objetivo; cerrado si la medición está rota o la capacidad llena; escenarios en el paso 10) · 6 terceros (pendientes del cliente con fecha y vencidos, hallazgos esperando al cliente o encargados, avisos al cliente) · 7 cerrar (nota, minutos, próxima fecha, riesgo de baja). Lo que aún no existe dice en qué paso llega |
| Acuerdo de objetivos (NEG-01) | `cuentas/[accountId]/acuerdo` | Formulario con versiones (`ads_goals` + columnas `agreement`, con el formulario entero, y `change_reason`). CPL máximo **calculado** con la fórmula 2.2 (nunca a mano), banda de presupuesto, capacidad total y por servicio, calendario comercial, lead válido / cualificado / quién lo marca, reglas del cliente, con quién y cuándo, calidad de cada dato. Disparadores: provisional ≥ 90 días, 6 meses, dos meses fuera de banda |
| Cierre de mes (INF-07) | `cuentas/[accountId]/mes`, `ads_month_closes` | Día −5: cuadre previo con la proyección. Día 1: final (gasto, CPL, banda, días sin confirmar). «Cerrar el mes» congela, con la factura de Google (opcional) para cuadrar. Propuesta de presupuestos diarios del mes siguiente (R2, a mano) |
| Previsión (PLAN-01 + ESC-05) | `ads_forecasts` | Rango P10-P50-P90 del mes siguiente; se guarda una vez y no se rehace; al cerrar el mes, su error se publica (pantalla e informe) |
| Registro de valor (AGE-04) | cierre e informe | Regla de honestidad: gasto expuesto solo de hechos; términos excluidos como rango «0 a X, no concluyente»; nunca «te hemos ahorrado» |
| Riesgo de baja (AGE-02) | guion (punto 7) y resumen semanal | Semáforo: CPL alto dos meses, leads −30 %, el cliente toca presupuestos, usuario nuevo, peticiones vencidas, informe sin pasar a envío. Sin renovación ni quejas (no hay dato; queda dicho) |
| Informe mensual (INF-03) | `ads_client_reports` | Seis bloques; marca aparte; «automático sin desglose» (PMax y campañas con AI Max según la auditoría); previsión como rango con el error de la anterior; «lo que necesitamos de ti» (pendientes y hallazgos esperando al cliente). Nunca cuota de impresiones ni CTR |
| Aviso al cliente (INF-04) | guion (punto 6) | Borrador sin jerga para página caída, medición rota o cuenta sin servir; «Pasar a aprobación» |
| Ficha de reunión (INF-08) | pantalla Mes | Qué pasó, qué hicimos, qué funcionó, qué pedimos y no ha hecho, qué proponemos, y «¿por qué han bajado los leads?» en versión cliente |
| Resumen de la semana (INF-02) | Cartera y `registerReportSection('ads')` | Solo las cuentas con algo que decir; el mismo texto va al informe semanal de Operaciones (nunca con datos simulados) |
| Pendientes del cliente (7.7) | `ads_client_pendings` | Qué se pidió, a quién, cuándo y para cuándo; hecho / descartado |
| Horas por cuenta (AGE-01) | `ads_time_log` | Minutos al cerrar la revisión o con «Registrar» en el mes |

**Rutina diaria:** dentro de la tarea del planificador «google ads» (bloque horario), una vez al día desde las 07:00 de
Madrid (`state.lastRevisionRun`), `runRevisionDaily`: previsiones que faltan (las de los 6 meses anteriores, reconstruidas y
marcadas), error de las de meses cerrados, cierre final y borrador del informe del mes pasado, y desde el día −5 el cierre
previo y la previsión del mes siguiente. Cero operaciones de Google, cero IA. No hay tarea ni tipo de trabajo nuevo (así no
se toca `ADS_JOB`, compartido).

### P7.2 Decisiones (protocolo de decisión, versión corta: todas reversibles y sin línea roja)

**D1. El acuerdo vive en `ads_goals` ampliada (columna `agreement` jsonb), no en tabla nueva ni en el núcleo.**
*Arquitecto:* las columnas que leen las reglas (CPL máximo, banda, capacidad) ya existen; lo demás es formulario.
*Comercial (quien pacta con el cliente):* versiones con motivo y calidad del dato; la cuota no la ve el gestor.
*Seguridad:* la cuota viaja al navegador solo si es administrador; si guarda un gestor, se conserva la anterior.
Alternativas: tabla `ads_agreements` aparte (duplica versión y vigencia), núcleo (tocar el núcleo por un único usuario;
descartado por la regla de CLAUDE.md), no hacer nada (el provisional seguiría siendo el único objetivo). Sigue siendo
candidato al núcleo junto a `ads_clients` (§3.3). Matiz sin resolver: el gestor ve el CPL máximo y los datos del cliente, así
que puede deducir la cuota **por lead**; la cuota mensual no se le enseña.

**D2. Sin IA para redactar.** La directiva pide código primero; el informe sale de cifras ya calculadas y una persona lo
revisa siempre. Redactar con Sonnet (INF-03 «C → So») añadiría coste, examen y riesgo de cifras alteradas para un texto que
hoy es de plantilla. Se puede añadir después como «Mejorar el texto» (prompt por migración, examen y tope de Ads).

**D3. El informe y el aviso salen por `createClientMessage` del núcleo con `forceApproval`.** Mismo camino que el informe
del SEO (`lib/seo/vivo`): destinatarios por tipo (`informes`, `avisos`), aprobación del dueño en «Para ti», clave única
(`ads-informe:<cuenta>:<mes>`, `ads-aviso:<hallazgo>:<episodio>`). Ads no importa ningún módulo. Alternativas: solo copiar
(se pierde el registro de lo enviado) o un envío propio (incumpliría que todo lo que sale hacia un cliente pasa por el
núcleo). Sin contacto que reciba ese tipo, no se crea nada y se dice.

**D4. Previsión: binomial negativa sobre la tasa leads/gasto.** μ = gasto previsto × conversiones/coste de 90 días cerrados
(sin los 7 últimos) × índice estacional propio × parte del mes que el cliente atiende; k = 1/CV² de la tasa mensual (12
meses, acotado 2-200; k = 2 con menos de 3 meses). Sin 5 conversiones de base no hay cifra. Alternativas: Poisson (rango
demasiado estrecho para estas cuentas, 5.1), media móvil sin rango (PLAN-01 pide rango), modelo con IA (no hace falta). Las
previsiones de meses pasados se **reconstruyen** con los datos anteriores al mes y su **gasto real** (aíslan el error de la
tasa) y se marcan «reconstruida»: no se presentan como publicadas en su momento.

**D5. Estacionalidad (ESC-05) solo con el histórico propio de Ads.** Mismo mes de años anteriores frente a los 12 meses de
alrededor, acotado 0,6-1,6; sin ese dato, 1, y se dice. Search Console, GBP y DataForSEO quedan fuera (Ads no los importa;
habría que publicarlos por el núcleo).

**D6. Pendientes del cliente en Ads** (`ads_client_pendings`). 7.7 los quiere como entidad propia; el núcleo no la tiene.
Candidato al núcleo como «peticiones al cliente» compartidas con SEO.

### P7.3 Lo no verificado y lo pendiente

- **Número de la migración.** El brief daba `when = 1797000000000 + 89 × 1000000` (= 1797089000000), **menor** que el de la
  0086 (1797300000000). El migrador de Drizzle solo aplica migraciones con `when` mayor que el de la última aplicada
  (`pg-core/dialect.js`), así que se la saltaría. Se usa **1797600000000** (sigue la serie 0084-0086, de 100.000.000 en
  100.000.000). Lo mismo afecta a 0087 y 0088 de las otras ramas: revisarlo al fusionar.
- Cartera sigue leyendo el objetivo de `ads_goals` (`latestGoals`): en simulado, el acuerdo de muestra se ve en la cuenta,
  pero Cartera compara con la línea base (las simuladas no tienen cliente).
- La factura de Google no se descarga (9.2): se teclea al cerrar el mes.
- Riesgo de baja sin renovación de contrato, quejas ni respuesta al lead del CRM (no hay dato).
- Escenarios de presupuesto (PLAN-02), reducción honesta (PLAN-03) y revisión trimestral (PLAN-05): paso 10.
- El informe es por cuenta: un cliente con dos cuentas recibe dos borradores (unificar si aparece el caso).

## Paso escritura: escrituras acotadas del paquete C (decisiones 9, 10a y 10b)

**Fecha:** 29 nov 2026 · **Rama:** `feature/ads-escritura` · **Migración:** `0090_ads_escritura.sql` (aditiva) · **Base:**
investigación §13.1 paquete C (aprobado por Enric el 29 nov con los límites de cada fila), §9.6 (scripts), MED-00, PRO-11 ·
Es la **primera vez que la herramienta escribe en cuentas reales**: máxima prudencia. Las decisiones 14 (buzón de avisos) y
24 (TrueClicks) son acciones humanas: `docs/ads/ACCIONES-HUMANAS-PAQUETE-C.md`.

### E.1 Qué puede escribir la herramienta (y nada más)

| Escritura | Servicio de la API | Operación permitida | Quién la dispara |
|---|---|---|---|
| Crear la lista de la herramienta de una campaña | `sharedSets:mutate` | `create` con `type = NEGATIVE_KEYWORDS` y nombre que empieza por «[Kijutech]» | Aplicar negativas (decisión 9) |
| Vincular esa lista a su campaña | `campaignSharedSets:mutate` | `create` de una lista nuestra a una campaña | Aplicar negativas |
| Añadir una negativa aprobada a la lista | `sharedCriteria:mutate` | `create` con `keyword.text` + `EXACT`/`PHRASE`, solo en listas nuestras | Aplicar negativas |
| Deshacer | `sharedCriteria:mutate` | `remove` de un recurso que **creó la herramienta** (está en el registro) | Deshacer (persona con `edit`) |
| Pausa de emergencia | `campaigns:mutate` | `update` con `updateMask = status` y `status = PAUSED` | Proceso «pausa de emergencia» (decisión 10a) |
| Reanudar | `campaigns:mutate` | `update` con `status = ENABLED` solo de una campaña que **pausó la herramienta** | El mismo proceso, o una persona (`admin`) |

`client.ts` tiene una **lista blanca** (`WRITE_RULES`): cualquier otro servicio, operación, campo o máscara se rechaza en el
cliente antes de salir (y la prueba de arquitectura lo comprueba). Nada de pujas, presupuestos, anuncios, conversiones ni
accesos. `partialFailure = false` siempre (todo o nada); primero `validateOnly = true` y solo si Google no pone pegas, la
petición real. Cada petición (de validación o real) suma al cupo diario (`ads_api_usage`). En modo simulado `runMutate`
responde con nombres de recurso inventados y **nunca sale a internet**.

### E.2 Decisión 1: con qué credencial se escribe (protocolo de decisión)

- *Seguridad:* la clave de lectura da poder sobre las 25 cuentas y no caduca; si es también de escritura, una fuga cambia
  cuentas. §1 ya lo dejó escrito: «la de lectura nunca se sube de rol; la escritura irá con otra cuenta de servicio».
- *Arquitecto:* reutilizar `connectionFor` (MCC, versión, token de desarrollador) y cambiar solo la clave.
- *Quien la usa (Enric):* un campo más en Ajustes, apagado por defecto, con «Probar» (una lectura con esa clave).

| | Alternativa | Riesgo | Qué se pierde |
|---|---|---|---|
| **A** | **Segunda cuenta de servicio** («escritura», rol Estándar en la MCC), clave cifrada en `ads_write_settings` | Bajo: la de lectura sigue de lectura | Enric da de alta otra cuenta de servicio (5 min) |
| B | Subir de rol la cuenta de lectura | Alto: contradice §1 | Nada técnico |
| C | No escribir (seguir con «copiar y pegar») | Nulo | La decisión 9 de Enric |

**Decisión: A.** En modo simulado no hace falta clave. [No verificado: el nivel de token de desarrollador que admite
escrituras en cuentas de producción; el paso 3 ya pedía Basic.]

### E.3 Interruptores (todos apagados por defecto)

1. **Escrituras activadas** (cuenta de la herramienta, `admin`): sin él, nada escribe, ni la pausa, ni reanudar, ni deshacer.
2. **Por capacidad** (`admin`): «negativas con un clic» y «pausa de emergencia», cada una por separado.
3. **Por cuenta de Ads** (`admin`): `ads_write_accounts.enabled`. Una cuenta sin él no recibe ninguna escritura.
4. Límites (`admin`, con tope): negativas por clic (100; máx. 500), campañas pausadas al día en toda la agencia (3; máx. 10).

Activar escrituras pide la credencial de escritura guardada (salvo en simulado). Apagar no deshace nada: lo pausado sigue
pausado y la pantalla lo dice («hay N campañas pausadas por la herramienta: reanúdalas a mano o vuelve a activar»).

### E.4 Decisión 2: dónde van las negativas (protocolo de decisión)

- *Especialista en Google Ads (Eury):* tiene que ver en la cuenta qué puso la herramienta y poder quitarlo sin ella; una
  negativa equivocada en la campaña equivocada bloquea leads 6 meses.
- *Arquitecto:* lista blanca de operaciones pequeña; deshacer = borrar exactamente lo que se creó (nombres de recurso).
- *Seguridad y costes:* las negativas de campaña (`CampaignCriterion`) **no admiten etiquetas** [no verificado del todo en
  v26: las etiquetas son de campaña, grupo, anuncio, criterio de grupo y cliente]; no se distinguirían de las de Eury.

| | Alternativa | Etiqueta visible en Google Ads | Riesgo | Qué se pierde |
|---|---|---|---|---|
| A | Negativa de campaña directa (exacta y frase) | No (solo en nuestro registro) | Se mezclan con las de las personas | La «etiqueta» de Enric |
| B | Exacta en la campaña; frase en lista nuestra | A medias | Dos caminos que probar y deshacer | Coherencia |
| **C** | **Todas en una lista de la herramienta por campaña** («[Kijutech] Negativas · <campaña>»), vinculada solo a esa campaña | **Sí: el nombre de la lista** | Límite de listas por cuenta (20 [no verificado]); 3 operaciones la primera vez | Si se llega al límite, esa campaña se queda en «copiar y pegar» |
| D | Una lista por cuenta vinculada a todas las campañas | Sí | **Alto:** una frase propuesta para la campaña A bloquearía la B (los conflictos se comprueban por campaña) | — |

**Decisión: C.** La herramienta **solo toca listas que creó ella** (`ads_write_lists`), nunca las de las personas. Solo
campañas de **Búsqueda** (en PMax las negativas siguen con copiar y pegar). Si alguien desvincula o borra la lista a mano,
la siguiente aplicación lo detecta (lectura previa) y la vuelve a crear; deshacer solo quita lo que siga existiendo.

### E.5 Negativas con un clic (decisión 9)

**Barreras en el servidor** (`applyNegatives`), todas antes de escribir:
1. Permiso `edit` (quien aplica queda registrado). Escrituras, capacidad y cuenta encendidas.
2. **Una sola cuenta por clic:** todas las propuestas pedidas son de la misma cuenta de Ads (si no, se rechaza entero).
3. **Aprobación registrada:** cada propuesta tiene `decision = 'aprobada'` y `decided_by` no nulo, es `kind = 'negativa'`, no
   está aplicada, y su lote no está sustituido.
4. **Nunca un término protegido**, recalculado en el momento (no lo que dijo la pantalla): la negativa no puede bloquear
   (`negativeBlocks`) ningún término con protección dura (marca de la ficha, lista «protegidos» actual, término con
   conversiones en 90 días), ningún término marcado `protected` en `ads_terms` ni ninguna palabra clave activa de su
   campaña; tampoco puede ser una palabra clave activa. Si una sola choca, **no se aplica nada** y se dice cuál y por qué.
5. Campaña de Búsqueda conocida; tope de negativas por clic.

**Escritura:** fila en `ads_write_log` en estado `enviando` (índice único parcial: **una escritura en marcha por cuenta**: un
doble clic no duplica); lectura previa de las listas de la herramienta de esas campañas; `validateOnly`; real; la fila pasa a
`aplicada` con los recursos por propuesta y el «cómo deshacer». Las propuestas quedan `applied_at`, `applied_event =
'herramienta:<id>'` y `applied_by_email = 'herramienta (<persona>)'`. Si Google rechaza: `fallida` con el error literal y
nada cambia. Si el proceso muere a mitad, la fila queda `enviando` y a los 10 minutos pasa a `incierta`: la pantalla pide
comprobarlo a mano (no se reintenta solo).

**Deshacer:** desde el lote (lo aplicado por la herramienta, con «Deshacer»), por aplicación entera. Lee qué recursos siguen
existiendo, `remove` exacto de esos (nunca otra cosa), registro `deshacer` enlazado al original. Las propuestas vuelven a
`excluida` con motivo «deshecha por <persona>» (no se vuelven a proponer en 90 días) y pierden `applied_at`.

**Cierre por historial (reconocer lo nuestro):** nuestras escrituras salen en el historial con `client_type`
`GOOGLE_ADS_API` (autor «herramienta»). `closeByHistory` **ignora los eventos cuyo recurso está en nuestro registro**: una
negativa deshecha no vuelve a marcarse «aplicada» por el `CREATE` antiguo.

### E.6 Pausa de emergencia (decisión 10a)

**Un único caso:** la URL final con gasto da error confirmado dos veces y **nuestro rastreador está sano**. Nunca pausa por
otra causa (ni gasto desbocado, ni rechazo, ni conversiones).

Tarea del planificador «ads pausa de emergencia» (líder; trabaja como mucho cada 5 min por cuenta de la herramienta).
**Condiciones, todas:**
1. Escrituras, capacidad «pausa» y la cuenta de Ads encendidas.
2. La URL: `last_check_ok = false`, `consecutive_failures ≥ 2` (con ≥ 10 min entre fallos, regla 3), última comprobación de
   hace < 90 min, veredicto «caída» (5xx, 404, 410, DNS, conexión; **nunca** 401/403/429 ni direcciones no públicas).
3. **Con gasto:** la URL tiene gasto de 7 días y la campaña gastó ayer o hoy (métricas o latido).
4. **Toda** URL con gasto de esa campaña está caída (si una de sus páginas va bien, no se pausa: queda el aviso de la regla 3).
5. **Rastreador sano (MED-00):** (a) la fuente `landing` de esa cuenta está «sana»; (b) en las últimas 2 h fallan menos de la
   mitad de las URL comprobadas de toda la agencia (con ≥ 4; si fallan casi todas, el problema somos nosotros); (c) una
   **URL de control** (por defecto `https://www.google.com/`) responde bien ahora; (d) la URL caída se vuelve a pedir ahora y
   **sigue caída** (tercera confirmación).
6. Lectura en vivo de la campaña: `status = ENABLED` (si ya está pausada o eliminada, no se toca).
7. **Tope:** como mucho N campañas pausadas al día (día de Madrid) en toda la agencia; pasado el tope, solo aviso.

Hecho: `validateOnly` + real, registro (origen `pausa_emergencia`, aprobación «decisión 10a de Enric, 29 nov 2026» + quién
encendió el interruptor), fila en `ads_emergency_pauses` con la evidencia y **aviso** por `telegramOutbound().notifyOwner`
(clave única por pausa; en simulado nunca avisa).

**Reanudación sola**, también confirmada: cada comprobación nueva de la URL (regla 3, cada hora) con resultado bien suma uno;
con **dos seguidas** y una petición en el momento que va bien, se lee la campaña: si sigue `PAUSED` y **nadie más la ha
tocado** desde la pausa (consulta en vivo al historial de cambios de esa campaña: ningún cambio de otro autor), se reanuda,
se registra y se avisa. Si alguien la tocó, no se reanuda («la tocó X: queda como la dejó») y se avisa. A los 7 días sin
volver deja de intentarlo y avisa. Con las escrituras apagadas no se reanuda: la pantalla lo dice.

### E.7 Tope de gasto en la MCC (decisión 10b, PRO-11)

`scripts/google-ads/tope-gasto-mcc.js` (Google Ads Scripts, nivel MCC), lo instala Enric (`docs/ads/SCRIPT-TOPE-GASTO.md`).
Tope en euros al día por cuenta en una constante editable o en una hoja de cálculo (sin secretos), cada hora, `MODO_PRUEBA =
true` por defecto (solo correo de lo que haría). Al superar el tope (coste de hoy en la zona de la cuenta): pausa las
campañas activas de esa cuenta, les pone la etiqueta «Kijutech tope de gasto», envía correo y **no reanuda nunca solo**.
Nada en cuentas sin tope. Independiente de la herramienta (cubre aunque esté caída).

### E.8 Tablas (migración aditiva `0090_ads_escritura.sql`)

| Tabla | Qué guarda |
|---|---|
| `ads_write_settings` | Por cuenta de la herramienta: interruptores, límites, URL de control, credencial de escritura cifrada, quién y cuándo encendió |
| `ads_write_accounts` | Interruptor por cuenta de Ads |
| `ads_write_log` | Cada escritura: origen, servicio y operaciones, estado (`enviando`/`aplicada`/`fallida`/`incierta`/`simulada`/`deshecha`), validación y respuesta, recursos por propuesta, cómo deshacer, quién la pidió y qué aprobación la respalda, `undo_of`. Único parcial: una `enviando` por cuenta |
| `ads_write_lists` | Listas de exclusión creadas por la herramienta (cuenta, campaña, recurso de la lista y del vínculo) |
| `ads_emergency_pauses` | Cada pausa: campaña, URL(s), evidencia, estado (`activa`/`reanudada`/`no_reanudada`/`caducada`), comprobaciones buenas seguidas, registros de pausa y reanudación |

### E.9 Permisos

Ver el registro y las pausas: `view`. Aplicar negativas y deshacer: `edit` + aprobación registrada en cada propuesta.
Interruptores, límites, credencial de escritura y reanudar a mano: `admin`.

### E.10 Lo no verificado (escritura)

- Formato REST de `sharedSets`, `sharedCriteria`, `campaignSharedSets` y `campaigns` `:mutate` en la v26 (escrito desde la
  documentación; pruebas de contrato, no grabadas). La primera escritura real, en una cuenta de prueba de la MCC.
- Que una cuenta de servicio con rol Estándar escriba sin más pasos, y el nivel del token de desarrollador.
- El límite de listas de exclusión por cuenta (20) y de negativas por lista (5.000).
- Que nuestras escrituras salgan en `change_event` con `client_type = GOOGLE_ADS_API` y el correo de la cuenta de servicio.
- En Google Ads Scripts: `executeInParallel` (50 cuentas), `getStatsFor('TODAY')` y su retraso (hasta 3 h) y las campañas de
  PMax (`AdsApp.performanceMaxCampaigns()`).
- Si `change_event` registra `SHARED_CRITERION`/`SHARED_SET` (si no, el registro propio es la única fuente de lo aplicado
  por la herramienta, que es como está hecho) y cuánto tarda en recoger un cambio.

### E.11 Auditoría independiente (Opus 5.5, esfuerzo alto, 29 nov) y lo que se cambió

**Veredicto: aprobar con cambios** (5 graves, 12 importantes, 12 menores). El diseño no hace más de lo aprobado. **Lo de esta
tabla manda sobre E.1-E.10 donde choque.**

| # | Hallazgo | Qué se hizo |
|---|---|---|
| G1 | Pelea con una persona: si Eury reactiva una campaña pausada por un falso positivo, la herramienta la volvería a pausar | Si la campaña aparece activa sin que la reanudáramos, la pausa pasa a **`anulada`** y esa campaña no se vuelve a pausar en 7 días. «Reanudar» a mano en Ajustes |
| G2 | Las URL con gasto guardadas pueden ser páginas viejas que ya no usa ningún anuncio | Lectura **en vivo** de las URL finales de los anuncios activos de grupos activos (`write_ad_urls`): **todas** deben estar en lo guardado con la caída confirmada (`currentUrlsAllDown`) |
| G3 | Cortafuegos (Wordfence 503, bloqueo de IP de centros de datos, agente `KijutechBot`) | Segunda sonda **como navegador** (`browserProbe`, sigue redirecciones) y firmas de cortafuegos en cabeceras y cuerpo (`firewallSuspect`): un 5xx o error de red solo cuenta si la sonda también falla sin firmas; 404/410 sí |
| G4 | «Otro autor» no puede ser «herramienta» de `classifyActor` (incluye scripts y reglas, también el 10b) | Solo cuenta como nuestro un cambio con el **correo de la cuenta de servicio de escritura** (`otherAuthor`); cualquier otro autor impide reanudar |
| G5 | Lista + vínculo + negativas en 3 peticiones no es atómico | **Una sola petición `googleAds:mutate`** con ids temporales (`sharedSets/-1`) y la lista blanca operación a operación |
| I6 | El cupo agotado dejaría sin pausa ni reanudación | La pausa, la reanudación y sus lecturas tienen una reserva (+10 % + 50) sobre el tope propio |
| I7 | «Avisar antes a los clientes» faltaba | Encender una cuenta real exige la **fecha en que se avisó al cliente** |
| I8 | Apagar las escrituras dejaba campañas paradas | «Reanudar» a mano funciona con el interruptor general apagado; aviso en Ajustes; el mensaje de Telegram dice cómo reanudar |
| I9 | El rastro de la pausa después de la llamada | La fila de la pausa se crea **antes** de escribir; una escritura de pausa «incierta» deja la pausa activa y la vuelta siguiente lee el estado real |
| I10 | Una sola escritura en marcha por cuenta bloqueaba la pausa | Índice único por **cuenta y carril** (`negativas` / `pausa`) |
| I11 | Carreras con las decisiones y con un lote rehecho | `decideProposals` rechaza propuestas en una escritura en marcha; al aplicar se marcan también las copias aprobadas del mismo texto, concordancia y campaña; lote no abierto → no se aplica |
| I12 | La barrera de protegidos era más débil que la del lote | Cualquier término con conversiones (no solo 90 días) + `protected`; fuente de términos al día (≤ 3 días); palabras clave activas **leídas en vivo** (sin leerlas, no se aplica nada) |
| I13 | Listas: plazas, vínculos ajenos, borrado | Se dejan **5 plazas libres** (máx. 15 listas); nuestra lista debe existir y estar vinculada **solo** a su campaña; si alguien la tocó, no se aplica nada y se pide revisarla (no se recrea en silencio); el nombre lleva el id de la campaña |
| I14 | `change_event` quizá no registra criterios compartidos | El registro propio es la fuente de lo aplicado; el cierre por historial además ignora los recursos de nuestro registro |
| I15 | Script 10b | Recorre Búsqueda, PMax, Shopping, vídeo y Demand Gen; mínimo de 5 €; solo cuentas en EUR; correo semanal de «sigo vivo»; avisar de lo que no pudo pausar. **Pendiente:** que la herramienta detecte la etiqueta y avise por Telegram |
| I16 | Cualquier `edit` podría escribir en cuentas de clientes | Lista de **personas que pueden escribir** (admin) además de `edit` |
| I17 | Pausar corta también las llamadas desde el anuncio | **Pendiente** (anotado): excluir campañas cuyas conversiones son sobre todo llamadas; hoy no se distingue |
| Menores | Control con 302, etiqueta en la campaña pausada, guardarraíl, 80 caracteres, aprobaciones viejas, n-gramas R2, aviso al gestor, `pausado_aportaba`, simulado de escritura, acceso por cuenta | La URL de control vale con cualquier respuesta HTTP; guardarraíl sustituido con su motivo; texto validado en local; aprobaciones de más de 14 días se rechazan; en la pantalla de Ajustes se recomienda dar a la cuenta de escritura acceso **solo a las cuentas** que vayan a escribir. **Pendientes:** etiqueta «Kijutech pausa emergencia» en la campaña (añadiría operaciones de etiquetas a la lista blanca), doble confirmación para las n-gramas R2, aviso al gestor (hoy solo `notifyOwner`), enlazar el hallazgo `pausado_aportaba` con la pausa |

## Paso leads: identificador de clic, calidad del lead, saneamiento de la medición y subida a Google (paquete D, pasos 0b, 8 y 9)

Rama `feature/ads-leads`, migración `0091_ads_leads.sql`. Aprobado por Enric el 29 nov (paquete D con las recomendaciones de
§13.1 de la investigación). **Todo apagado por defecto** detrás de dos interruptores y la lista de sector sensible.

### L.1 Qué es y qué no es

- **Es:** (1) un script de captura para las webs y embudos del cliente (gclid, gbraid, wbraid, UTM y señal de
  consentimiento en el formulario) con su guía de instalación y las comprobaciones MED-05 y MED-15; (2) el enlace lead ↔ clic
  solo de clientes autorizados; (3) la lista semanal «¿cuáles eran buenos?» (NEG-05) como borrador que revisa y envía una
  persona por las comunicaciones del núcleo, y la recogida de la respuesta; (4) la calidad del lead (LEAD-01..06, LEAD-08,
  NEG-04, NEG-06) donde haya datos; (5) el plan de saneamiento de la medición por tandas (paso 8: MED-04, 07, 09, 11;
  decisión 13); (6) la subida de leads cualificados y ventas por la Data Manager API (paso 9, decisión 12, MED-10).
- **No es:** escribir en la configuración de Google Ads (las acciones de conversión y los cambios de primaria las hace una
  persona en Google Ads; el saneamiento solo planifica, redacta y compara series); enviar nada a un cliente sin una persona;
  subir correo o teléfono con hash (conversiones mejoradas para leads): **no se guardan ni se suben** (minimización; ver L.3);
  leer etapas del embudo de GoHighLevel (necesita otro permiso del token: pendiente, L.12); nuevos tipos de hallazgo (la
  lista cerrada de 15 no crece: lo nuevo es evidencia en la pantalla de leads y en la cuenta).

### L.2 Los dos interruptores y el sector sensible (límite duro en código)

| Interruptor | Dónde | Quién | Qué abre |
|---|---|---|---|
| «Consulta legal hecha» | `ads_settings.state.leadsLegal` (`{done, by, at, note}`), cuenta | admin | Nada por sí solo; sin él, nada del paquete D funciona en ningún cliente |
| «Cliente autorizado» | `ads_lead_clients.authorized` (+ quién, cuándo y nota: «contrato de encargo firmado el…») | admin | Guardar el enlace lead ↔ clic, la lista semanal y la calidad del lead de ese cliente |
| «Sector sensible» | `ads_lead_clients.sensitive`: `null` = sin revisar, `true`, `false` | admin | La subida a Google exige `false` **explícito** (ante la duda, sensible, decisión 21). La pantalla sugiere «sensible» por el tipo de negocio de la ficha (dentista, clínica, fisioterapia, salud y belleza, abogado, servicios legales) o por palabras del sector (fertilidad, psicólogo, adicciones, estética, abogado…); desmarcar una sugerencia exige motivo |
| «Subida a Google» | `ads_lead_clients.upload_enabled` + acciones de conversión elegidas | admin | Solo se puede encender con los dos interruptores, `sensitive = false`, cuenta de Ads vinculada y acción configurada |

Una función pura `leadGate(legal, cliente)` decide `{captura, lista, calidad, subida}` con el motivo de cada «no», y la
llaman el sumidero de leads, los trabajos, las acciones y las pantallas (una sola regla). Apagar el interruptor legal o la
autorización **deja de guardar y de subir desde ese momento**; lo ya guardado se conserva hasta su plazo (o se suprime con
«Borrar datos de este cliente», admin, que es borrado de datos propios del módulo, no del CRM).

### L.3 Captura (paso 0b, MED-05, MED-15)

**Contrato nuevo del núcleo (protocolo abajo, L.10).** La conexión con GoHighLevel vive en el **núcleo**
(`lib/core/connections.ts`, `client_leads`), no en el SEO: Ads no necesita tocar `lib/seo`. El núcleo, por decisión de
privacidad del 27 nov, guarda de cada lead lo mínimo y nunca el identificador de clic. Se mantiene: el núcleo **sigue sin
guardarlo** y añade un sumidero (`registerLeadSink(key, fn)` en `lib/core/capabilities.ts`) al que `syncClientLeads` pasa, de
los leads **recién insertados**, los identificadores de clic, la señal de consentimiento y el id del contacto (extraídos por la
función pura `leadClickData` de `lib/core/leads-rules.ts`). El sumidero de Ads aplica `leadGate`: si el cliente no está
autorizado, el dato se descarta y no queda en ningún sitio. Un fallo del sumidero no rompe la descarga de leads.
*Afecta al SEO:* nada (el SEO solo lee `leadsSummary`; `parseGhlSubmission` conserva su salida y suma un campo).

**Script de captura** (`lib/ads/lead-capture-script.ts`, texto que la pantalla «Guía» deja copiar; no se sirve desde
nuestro servidor para que ningún visitante de la web del cliente toque nuestra herramienta: se pega en la web, en el
contenedor de etiquetas o en el código de seguimiento del embudo de GoHighLevel):

1. Lee de la URL `gclid`, `gbraid`, `wbraid` (Google), `msclkid`, `fbclid` y los `utm_*` (valores validados por formato y
   longitud).
2. **Consentimiento:** por defecto (`consent: 'require'`) solo los **guarda en el navegador** (localStorage, 90 días) cuando
   hay consentimiento publicitario (`ad_storage` y `ad_user_data` concedidos en el modo de consentimiento de Google, leído de
   `dataLayer`, o `KijuClick.consent(true)` desde el banner). Sin consentimiento, los usa **solo en la misma página** (no
   persiste nada). Inyecta `kj_consent` = `granted | denied | unknown`.
3. Rellena campos ocultos (`gclid`, `gbraid`, `wbraid`, `utm_*`, `kj_consent`) en cada formulario, también los que aparecen
   después (MutationObserver), y añade los parámetros a la URL de los iframes de formularios de GoHighLevel (una sola vez).
4. No envía nada a ningún sitio y no usa cookies.

**Comprobaciones:**
- **MED-05 (fuga del identificador):** por cliente, % de leads del canal «pago» de 30 días sin identificador (dato del
  núcleo, `has_gclid`, sin datos personales: funciona aunque el cliente no esté autorizado). > 20 % → «fuga».
- **MED-15 (sobrevive al viaje):** cada landing con gasto (`ads_landing_urls`) se pide con `?gclid=KJTEST…` siguiendo hasta
  5 redirecciones con `safeFetcher` del núcleo; se comprueba que la URL final conserva el parámetro y si el HTML contiene el
  marcador del script (`data-kj-click` / `KijuClick`; si va en el contenedor de etiquetas no se ve y se dice «no visible»).
  Cuentas simuladas: sin red. Semanal, en el trabajo `ads.leads`.
- **Prueba de instalación (MED-15 completa):** el equipo de web abre la landing con `?gclid=KJTEST-<código>` (lo da la
  guía, uno por cliente) y envía el formulario; cuando llega a GoHighLevel un lead con ese identificador, la instalación
  queda «verificada» con fecha. Ese lead se marca `is_test` y nunca cuenta ni se sube. Crea un contacto en el CRM del cliente:
  la guía dice que solo con su permiso y que se borre después (decisión 15).

### L.4 Enlace lead ↔ clic (`ads_lead_links`)

Una fila por lead de cliente autorizado (FK a `client_leads` con borrado en cascada: la retención y el borrado del núcleo
arrastran el enlace). Campos: plataforma (`google | microsoft | meta | ninguna`), `gclid`, `gbraid`, `wbraid`, otro
identificador, UTM, cuenta y campaña resueltas, consentimiento (`granted | denied | unknown`), etapa
(`nuevo | valido | cualificado | venta | no_valido`), motivo de no válido (`spam | fuera_zona | no_ofrece | duplicado | otro`),
fuente de la etapa (`lista | manual`), quién y cuándo, valor y moneda, servicio (texto libre corto), `is_test`, id del
contacto de GoHighLevel (para atender una supresión), **`expires_at`** y `suppressed_at`.

- **Campaña:** por `utm_campaign` (o `kj_cid`) con el id numérico de la campaña (la guía pide el sufijo de URL final
  `utm_campaign={campaignid}`) y, si no, por nombre exacto normalizado; si no, «sin campaña». `click_view` (gclid → campaña)
  queda como mejora (una consulta por día, paso futuro).
- **Conservación:** 13 meses desde el lead por defecto (editable 3-25 en Ajustes de leads); la purga diaria borra lo
  caducado. **Supresión** (admin, por contacto de GoHighLevel o por lead): borra identificadores, UTM, contacto y valor,
  deja la etapa sin vínculo y marca `suppressed_at`; si ya se subió a Google, se avisa de que la Data Manager API **no
  permite retirarla** (12.2) y queda apuntado en la subida para la respuesta al interesado.

### L.5 Lista semanal «¿cuáles eran buenos?» (NEG-05, decisión 11)

- Los lunes, el trabajo `ads.leads` prepara para cada cliente autorizado con la lista encendida un **borrador** en
  `ads_lead_lists` con los leads de la semana anterior (todas las vías, numerados, con fecha y hora, formulario y página; sin
  nombre ni teléfono porque no los tenemos: el cliente los reconoce por fecha y formulario en su CRM). Máximo 25; si hay más,
  los 25 más recientes y se dice.
- Una persona (edit) lo revisa, corrige el texto y pulsa **«Enviar»**: se crea un mensaje del núcleo
  (`createClientMessage`, tipo `preguntas`, autor la persona), que sigue la política de aprobación del cliente y la cuenta. La
  herramienta **nunca** lo envía sola. Sin contacto que reciba «preguntas», se dice y no se crea.
- **Respuesta:** `registerClientReplyListener('ads-leads')` une la respuesta del cliente a su lista (por el mensaje al que
  responde), guarda el texto (truncado a 4.000) y propone con código los números que el cliente marcó como buenos o malos
  («buenos: 1, 3 y 5», «el 2 no»). Una persona confirma las marcas en la pantalla (la herramienta no marca sola). Si la
  respuesta llega por otro canal, la persona marca a mano.

### L.6 Calidad del lead (LEAD-01..06, LEAD-08, NEG-04, NEG-06)

Cálculos puros en `lib/ads/lead-rules.ts`, a 90 días salvo donde se dice, solo con leads no de prueba:

| Código | Qué se calcula | Cuándo dice «sin datos» |
|---|---|---|
| LEAD-01 | Por campaña: leads, válidos, cualificados, ventas, coste, CPL bruto, tasa de cualificación, **coste por cualificado**, tasa de cierre y coste por venta (solo si el cliente informa ventas). Tres grupos: **no marca · marca · automático sin desglose** (PMax), este con la advertencia «no probado como incremental». Por servicio (texto que se pone al marcar) donde lo haya | < 10 leads marcados en 90 días |
| LEAD-02 | «Barata pero no cierra»: CPL por debajo del de la cuenta y tasa de cualificación encogida (beta-binomial hacia la de la cuenta, fuerza 10) por debajo del 60 % de la de la cuenta. Nota: si la mezcla de términos no cambió, la causa puede ser comercial (NEG-04) | Campaña con < 8 leads marcados |
| LEAD-03 | Spam por franja (madrugada 0-7, día, tarde-noche) y por vía: proporción de no válidos frente al resto | < 10 no válidos |
| LEAD-04 | Probabilidad de venta desde cada etapa (empírica) × valor medio de venta = valor de la etapa (punto de equilibrio, no máximo a pagar), trimestral | < 3 ventas con valor |
| LEAD-05 | Escalera: < 15 cualificados en 30 días → pujar a lead válido y medir cualificado como secundaria; ≥ 15 → cualificado como primaria; ≥ 15 ventas con valor variable → valor. Dice que en la mayoría el primer escalón es permanente | — |
| LEAD-06 | Leads no válidos por «fuera de zona» > 10 % | < 10 marcados |
| LEAD-08 | Tasa de cualificación por vía (formulario) | < 5 por vía |
| NEG-04 | Tasa de cierre del último trimestre frente al anterior (con la advertencia de que con 2 ventas al mes solo se ve a esta escala) | < 3 ventas en alguno de los dos |
| NEG-06 | **Leads totales del negocio** por mes, de todas las fuentes (`client_leads`, sin necesidad de autorización: no lleva datos personales), frente a conversiones de Google del mes; «canibalización posible» si Google sube ≥ 25 % y los totales no suben. Coste de captación combinado = (inversión + cuota) ÷ ventas: **solo administradores** (la cuota es del contrato) | < 2 meses |

No hay IA (directiva de optimización: es contar y dividir).

### L.7 Saneamiento de la medición (paso 8: MED-04, 07, 09, 11; decisión 13)

- **Detección (código, sobre lo ya descargado):** MED-04 doble conteo (dos acciones primarias con correlación diaria > 0,9 y
  cociente entre 0,8 y 1,25 en 28 días con ≥ 10 conversiones cada una; o conversiones ≥ 90 % de los clics en una campaña de
  búsqueda que no es de marca con ≥ 30 clics); demasiadas primarias (> 4); MED-09 WhatsApp o clic de teléfono como única
  primaria → «construir la señal mejor» (nunca «degradar» sin sustituto); MED-07 consentimiento: tarea informativa
  (comprobar el modo y el banner; la decisión es del cliente); MED-11 prueba de punta a punta: tarea con lista de pasos en
  cada cuenta de la tanda.
- **Plan por tandas (`ads_measurement_plan`):** cuentas con algo que arreglar, ordenadas por nivel (A, B, C, sin nivel) y por
  gasto; **2-3 por semana** (tope editable 1-3; por defecto 2); **una acción cada vez** por cuenta; estados
  `propuesta → aviso_borrador → aviso_enviado → en_paralelo → hecho | descartado`. «Preparar aviso al cliente» crea un
  borrador con el texto («a partir del día X verá menos conversiones porque dejamos de contar…») que una persona envía por las
  comunicaciones del núcleo (tipo `avisos`). «Cambio hecho» abre la ventana de **series en paralelo 4-6 semanas** (por
  defecto 6): la persona indica la acción antigua (que pasa a secundaria en Google Ads, a mano) y la nueva; la pantalla compara
  sus conversiones semanales (`ads_daily_conversion`, todas las conversiones) hasta cerrar.
- El plan se recalcula a diario sin pisar lo que una persona ya movió.

### L.8 Subida a Google por Data Manager API (paso 9, decisión 12, MED-10)

- **Cliente propio** `lib/ads/datamanager.ts`: único archivo con `datamanager.googleapis.com` (barrera nueva en
  `tests/arquitectura-guardrails.test.ts`, como la de Google Ads); token de la misma cuenta de servicio con el alcance
  `https://www.googleapis.com/auth/datamanager`; `events:ingest` y `requestStatus:retrieve`. **Modo simulado: nunca sale a
  internet** (respuestas deterministas). En `validateOnly` primero la primera vez de cada acción.
- **Qué se sube:** solo leads en etapa `cualificado` o `venta` marcados por una persona hace ≥ 24 h (margen para corregir;
  no se puede retirar), con identificador de clic de Google, consentimiento `granted` (`denied` y `unknown` no se suben y se
  cuentan aparte), no de prueba, no suprimidos, dentro de los 90 días del clic (63 por defecto para no rozar el límite;
  editable), y como mucho una subida por lead y tipo (`unique(link_id, kind)`). **Solo identificador de clic: sin correo ni
  teléfono** (no los tenemos ni los queremos).
- **Validación fila a fila** antes de enviar (un registro malo tumba el lote): formato del identificador, fecha, valor ≥ 0,
  moneda ISO, consentimiento, etapa. Lo que no pasa queda `rechazada_validacion` con su motivo y **no** se envía. **Filtro de
  spam antes:** etapa `no_valido`, identificador repetido, y leads de la madrugada con la cuenta en «spam por franja» quedan
  fuera.
- **Una cuenta por lote** (por construcción: el lote es de una cuenta y una acción); `operatingAccount` = la cuenta,
  `loginAccount` = la MCC. **Nombre de acción único por cuenta:** la acción elegida debe existir en `ads_conversion_actions`
  de esa cuenta, ser del tipo de subida, ser propiedad de esa cuenta (`owner_customer_id`) y su nombre no repetirse en ninguna
  otra cuenta del cliente ni de la MCC; si no, no se sube. **Primero como secundaria:** si la acción es primaria y nadie ha
  confirmado «pasar a primaria» (admin, con fecha), no se sube.
- **Conciliación diaria:** por cuenta y acción, enviadas por fecha del evento frente a contadas por Google
  (`ads_daily_conversion.all_conversions_by_conv_date` de esa acción) en los 14 días previos con 3 de retraso; < 85 % →
  aviso en la pantalla de leads y en la conciliación guardada (`ads_lead_reconciliations`). Rechazos por consentimiento
  contados aparte.
- **Apagada** salvo con los dos interruptores, `sensitive = false`, `upload_enabled`, acción válida y cuenta vinculada.

### L.9 Datos (migración aditiva `0091_ads_leads.sql`)

`ads_lead_clients` (interruptores por cliente), `ads_lead_links` (enlace), `ads_lead_lists` (listas semanales),
`ads_lead_uploads` (cada envío, su lote y su estado), `ads_lead_reconciliations` (conciliación diaria por cuenta y acción),
`ads_measurement_plan` (saneamiento). Todas con `tenant_id`, `CREATE TABLE IF NOT EXISTS`, CHECK de estados, FK con
cascada al cliente o al lead. Trabajo nuevo `ads.leads` (diario: sumidero ya actuó; purga, MED-15 semanal, lista del lunes,
plan, subida, estado de las subidas y conciliación).

### L.10 Protocolo de decisión

**Decisión A: cómo llega el identificador de clic a Ads sin importar el SEO (contrato del núcleo).**

Tres puntos de vista:
- *Arquitecto:* la conexión GoHighLevel ya es del núcleo; el núcleo no debe saber qué hace Ads con el dato (no importa a
  módulos). Un sumidero registrable es el patrón de la casa (`registerClientReplyListener`, `registerEventSource`).
- *Protección de datos (DPO):* el 27 nov se decidió no guardar identificadores en el núcleo. Guardarlos en
  `client_leads` para todos los clientes rompería esa decisión y el «solo autorizados» de la investigación (12.2).
- *Operativa:* lo que no se captura hoy no se recupera; el sumidero solo ve leads nuevos, así que el histórico empieza el día
  de la autorización (aceptable: es la regla legal).

| Alternativa | Coste | Riesgo | Se pierde |
|---|---|---|---|
| **Sumidero `registerLeadSink` (elegida)** | ~40 líneas en el núcleo | Bajo: si nadie lo registra, nada cambia; un fallo del sumidero no rompe la descarga | Leads anteriores a la autorización |
| Columna `click_ids` en `client_leads` | Migración del núcleo | Guarda datos de todos los clientes, autorizados o no: contradice 12.2 y la decisión del 27 nov | Nada técnico; mucho legal |
| Ads pide a GoHighLevel por su cuenta (función del núcleo que devuelve envíos crudos) | Duplicar paginación y token | Ads recibiría nombre, correo y teléfono crudos: peor | Nada |
| No hacer nada (solo `has_gclid`) | 0 | — | LEAD-01 por campaña, MED-10 entero |

Hipótesis cuestionada: (1) ¿objetivo final? Sí: el mismo sumidero servirá a «Webs» o a otra plataforma sin tocar el
núcleo. (2) ¿Coste oculto? Si la descarga del núcleo se reintenta, el sumidero ya vio esos leads → el sumidero es
idempotente (`unique(lead_id)`). (3) ¿Algo que ya tenemos? `client_leads.has_gclid` sirve para MED-05 sin autorización; se usa.

**Decisión B: subir solo el identificador de clic, sin correo ni teléfono con hash.** DPO: el hash no es anonimización y
obliga a guardar contacto; Paid media: con gclid capturado bien, la coincidencia es casi total en búsqueda; con gbraid/wbraid
(iOS) también. Alternativas: con hash (más coincidencias, más datos y la sección de contrato); solo gclid (elegida); interfaz
Data Manager leyendo PostgreSQL (expone la base a Google y pierde lo cualificado tras 14 días: descartada, §9.3). Se pierde:
conversiones de leads sin identificador (se ven en la conciliación como «sin identificador»).

**Decisión C: lista semanal por las comunicaciones del núcleo y no por un canal nuevo.** Producto: el cliente ya recibe
correos de la agencia; un formulario con botones es un mensaje a un cliente real con diseño propio (decisión 11, más
adelante). Alternativas: correo del núcleo (elegida: aprobación, hilo, respuesta unida al hilo); texto para copiar a
WhatsApp (se ofrece también: botón «Copiar texto», la persona lo envía por su canal y marca a mano); botones al cliente
(descartada ahora: línea roja y diseño propio).

**Decisión D: sector sensible en la tabla de Ads y no en la ficha del núcleo.** La bandera la usarán más módulos (Clarity,
redacción de anuncios): su sitio final es la ficha. Moverla al núcleo es una migración del núcleo con más usuarios: se deja
como pendiente con el nombre de la columna futura (`clients.sensitive_sector`), y mientras, la de Ads manda solo en Ads y es
conservadora (`null` = sensible para subir).

### L.11 Permisos

Ver (`view`): las pantallas. Editar (`edit`): lista semanal (preparar, editar, enviar, confirmar marcas), marcar leads,
plan de saneamiento (avisos, estados, series). Administrar (`admin`): consulta legal, autorización y sector sensible,
subida (encender, elegir acción, pasar a primaria, «Subir ahora»), conservación, supresión y borrado de datos del cliente.
La cuota (NEG-06) solo para `admin`. Los identificadores de clic nunca llegan al navegador (se enseña «gclid ✓»).

### L.12 Lo no verificado y pendientes

- Data Manager API: forma exacta de `events:ingest` (`destinations`, `adIdentifiers`, `consent`), alcance OAuth y cuotas
  según la documentación de oct-nov 2026, **sin probar**; el primer envío real va en `validateOnly`.
- Que GoHighLevel guarde en `others` los campos ocultos con su nombre y en `eventData.url_params` los parámetros del iframe:
  comprobado solo lo segundo (27 nov); lo primero, en la prueba de instalación.
- Etapas desde GoHighLevel (oportunidades): necesita `opportunities.readonly` en el token; pendiente, decisión de Enric.
- Sector sensible a la ficha del núcleo (Decisión D).
- `click_view` para resolver gclid → campaña cuando falten los UTM.

### L.13 Auditoría independiente (Opus, esfuerzo alto) y qué se cambió

Se le pidió buscar fallos, no confirmar. Lo que encontró y cómo queda (lo anterior de L.1-L.12 se lee con estas correcciones):

| # | Fallo | Qué se hizo |
|---|---|---|
| G1 | La cuenta de servicio de lectura no puede subir; subirle el permiso a la MCC daría escritura en todas las cuentas | Credencial **aparte** solo para la Data Manager API (`ads_lead_settings`, cifrada, la guarda un super_admin); `loginAccount` = la propia cuenta, no la MCC. Dar ese acceso es **decisión de Enric** |
| G2 | El sumidero perdía leads para siempre si fallaba tras el insert | El núcleo pasa **todos** los leads de la página (no solo los nuevos) y, si un sumidero falla, **no avanza** `lastSyncAt`: la siguiente descarga se los vuelve a pasar. El sumidero es idempotente (`unique(lead_id)`) |
| G3 | La ventana de 90 días se contaba desde el lead, no desde el clic | El script guarda la hora del clic (`kj_ct`); la subida exige `evento − clic ≤ ventana de la acción − 3 días` (por defecto 30 si no se conoce la de la acción). El evento es la hora de la cualificación |
| G4 | Sin idempotencia en Google | `transactionId` determinista (hash enlace + tipo); fila reservada como `pendiente` antes de enviar; un resultado `desconocido` **no se reenvía solo** |
| G5 | Doble conteo con la acción nativa de GoHighLevel; conciliación de un solo lado | Un admin confirma que GoHighLevel no sube a la acción (sin eso no sube); alerta también > 115 %; sin alerta con < 10 enviadas |
| G6 | Consentimiento falso desde `dataLayer` | Solo cuentan los `update` sin `region`; `kj_consent` (ad_user_data) y `kj_cp` (ad_personalization) por separado; recalculado al enviar; se borra lo guardado si lo retira; sin modo «granted» por configuración |
| I7 | Se guardaban identificadores sin consentimiento | Con `denied` o `unknown` solo se guarda la campaña y «había identificador»; msclkid y fbclid, solo la plataforma |
| I8 | Supresión incompleta (queda `client_leads` en el núcleo y puede volver a entrar) | Pendiente: función del núcleo con lápida de `external_id` suprimidos (toca el núcleo; protocolo y OK). Hoy se borra el enlace de Ads y se anota lo ya subido |
| I9 | Retirar la autorización no borraba | Borrado automático a los 30 días salvo nota de conservación de un admin |
| I10 | Se capturaba en sector sensible | Sin `sensitive = false` expreso no se guarda el enlace, salvo permiso aparte de un super_admin tras la asesoría |
| I11 | La respuesta del cliente puede traer nombres | El texto se borra a los 30 días; el oyente solo actúa con mensajes `preguntas` que sean de una lista |
| I12 | MED-05 daba falsas fugas | El núcleo detecta también los campos ocultos (gbraid, wbraid); el denominador son leads con identificador de Google o `utm_source=google` |
| I13 | «Todas las fuentes» no era cierto (solo formularios); +25 % mes a mes es ruido | Rotulado «formularios»; se comparan con conversiones de formulario de Google; 3 meses frente a 3 con ≥ 30 de base |
| I14 | Sesgo de no respuesta y falsos positivos en LEAD-02 | Sin el 60 % de leads marcados no hay tasas; LEAD-02 con probabilidad a posteriori > 0,8 y la campaña fuera de la referencia; «bueno» de la lista = **válido** (no se sube como cualificado) |
| I15 | Una sola receta de saneamiento | Recetas «degradar» y «sustituir» (la nueva entra como secundaria); «aviso enviado» sale del estado real del mensaje |
| I16 | La regla de nombre único bloqueaba casi todo | Se comprueba id y dueño; el nombre repetido es solo un aviso |
| Menores | Script, filtro de madrugada, prueba de instalación, id del contacto, `utm_campaign`, registros | Solo formularios marcados (`data-kj-click` o `KJ_CLICK.forms`) e iframes de dominios de GoHighLevel; valores con `.value`/`URLSearchParams`; fuera el filtro de madrugada en la subida; permiso de la prueba guardado como marca; **no** se guarda el id del contacto; sufijo solo con `kj_cid`; nunca cuerpos de petición en errores |

Lo que pide a Enric: la credencial aparte y su acceso (G1); la primera subida real de cada cliente la enciende un
super_admin (línea roja 2); la supresión en el núcleo (I8).

## Paso planificacion

**Fecha:** 29 nov 2026 · **Rama:** `feature/ads-planificacion` (desde `feature/ads-paso4`) · **Migración:** `0092_ads_planificacion.sql`
(su `when` es 1799200000000, no la fórmula del brief: el coordinador renumera al fusionar) · **Base:** investigación 13.2
(filas «10» y «Final»), 2.3, 3 (las capacidades de abajo), 4.3, 5.3, 5.5-5.8, 6, 7, 8 y 9.2. Todo sigue siendo **lectura de
Google Ads**: cada «qué hacer» es texto para aplicarlo a mano; las únicas escrituras aprobadas (paquete C) las construye otra
rama.

### P.1 Qué es y qué no es

- **Una revisión de planificación por cuenta** (`ads_plan_reviews` + `ads_plan_items`), con la cadencia del nivel del cliente
  (A cada 7 días, B 14, C 30; sin nivel, 14) o con «Hacer la revisión ahora» / «Rehacer». Vive en el **guion de revisión de
  cuenta** (7.1): sección «5 · ¿Dónde hay margen?» en la pantalla Cuenta (los 3 primeros) y la pantalla
  `/dashboard/ads/cuentas/[id]/planificacion` con las secciones del guion (5 margen, 4 dinero como complemento de la
  auditoría, anuncios, planificación, 6 terceros). **No crea hallazgos visibles**: la lista cerrada de 15 no crece.
- Cada elemento es una **propuesta** (R1-R3, las R2/R3 con predicción previa numérica), **evidencia** (R0), **oportunidad**,
  **argumento para el cliente** (RC: el presupuesto es suyo, no hay botón), **tarea para terceros** (web, SEO) o **borrador**
  de anuncio. También se guarda lo que está **bien**, lo **no comprobado** (con su motivo) y lo **apagado por volumen**.
- Respuestas: hecho (aplicado a mano), el cliente lo quiere así y no aplica (con motivo), más tarde; en borradores, aprobado o
  descartado. Se conservan al rehacer la revisión (misma capacidad, entidad y título).

### P.2 Capacidades y dónde está cada una

| Sección | Capacidades | Notas |
|---|---|---|
| Semáforo y escenarios | ESC-03 (tres luces), NEG-02, PLAN-02, PLAN-03, ESC-04, CUO-02, PUJ-05 | Ver P.4 |
| Pujas | PUJ-02, 04, 06, 07, 08, 10, 11 (PUJ-09 fuera del catálogo) | PUJ-06 marca `blockedUntil` y las R2/R3 de esa campaña esperan (6.2 paso 2) |
| Marca | CUO-06, PUJ-11 | Marca aparte siempre; prueba por semanas alternas solo con ≥ 10 leads de marca a la semana |
| Landing | LAN-01 (foto diaria del nivel de calidad), LAN-02 (sintonía con embeddings), LAN-03, LAN-05, LAN-07 | LAN-07 queda «sin comprobar»: la fuente de Analytics del núcleo solo da totales por canal, no por página |
| Anuncios | ANU-01, 02, 04, 05 (borrador a petición), 06, 07 | Vetos de 06 a validar con asesoría; faltas de ortografía de 07 sin comprobar (necesitaría IA) |
| Términos y palabras | TER-07, TER-09, TER-10 | TER-07 usa las palabras activas del paso 4 para «90 días sin impresiones» |
| Protección y estructura | PRO-04 (CUSUM), PRO-10 (Analytics), EST-03, EST-05, EST-09 | EST-03 «mezcla servicios de valor distinto» sin comprobar hasta que exista la economía por servicio (NEG-01) |
| Google | GOO-02, GOO-05 | GOO-05 usa el reparto por redes de la auditoría (paso 3) |
| Escalado y SEO | ESC-01, 02 (Search Console), 05 (índice propio), 06 (zonas y servicios), PLAN-04, AGE-03 | Search Console no dice qué consulta trae leads: se usan clics como señal, y se dice |
| Revisión trimestral | PLAN-05 | Texto con guion fijo calculado por el código (copiar) |
| Agentes | INF-06 | Herramienta `ads_preguntar_cuenta` de solo lectura en el registro del núcleo |
| Agencia | AGE-01 | Solo administradores, en `/dashboard/ads/aprendizaje` (la cuota no puede salir en elementos que ve un lector) |
| Paso final | APR-02, 03, 04, 05, DIA-02 completa, PUJ-05 | Ver P.5 |

**Apagadas por defecto con menos de `planLeadsMesMin` (15) leads al mes** (3, regla 2): PRO-04, los porcentajes de DIA-02,
TER-09, TER-10, PUJ-05, PUJ-07, LAN-02, LAN-07, ANU-02, ANU-04, GOO-02, ESC-06 y APR-05. Se encienden por cuenta en
«Ajustes de planificación de esta cuenta» (`ads_plan_accounts.low_volume_on`). DIA-03 no es de este paso.

### P.3 Datos (consultas aisladas, como §13.3)

Proceso `ads.planificar` por cuenta, cada 24 h. Cada grupo con su error: si un campo no existe en la v26, solo ese grupo queda
«sin comprobar» con el error literal. Simulaciones y nivel de calidad, diarios (y se guardan día a día en
`ads_simulation_daily` y `ads_quality_daily`, porque Google solo da lo de hoy, 8.3); el resto, semanal. Cupo ≈ 2 operaciones al
día por cuenta más ~12 a la semana (**≈ 90 al día con 25 cuentas**). Fuentes del núcleo: Analytics y Search Console por
`registerMetricSource` (propiedad de la ficha), velocidad por `speedSource`, texto de las páginas con gasto por `safeFetcher`.
**[no verificado en v26]**: `campaign_simulation` y sus puntos, `quality_info`, `ad_group_ad_asset_view.performance_label`,
`targeting_setting.target_restrictions`, `segments.geo_target_city` y los topes de CPC de las estrategias.

### P.4 Semáforo, escenarios y reducción (2.3, 5.7)

- **Semáforo** (ESC-03): medición (hallazgo 12 abierto → rojo; auditoría con huecos de conversión → ámbar; regla sana →
  verde; si no, gris), calidad del lead (lo que el cliente dice, anotado por el gestor, caduca a 90 días; el CRM llega en el
  paso 9) y capacidad (`ads_goals.capacity_per_week` frente a los leads de la semana; llena con ≥ `planCapacidadPct`). Sin
  las tres en verde, **no se propone escalar**; con la capacidad llena, NEG-02 propone bajar (R2, nunca subir).
- **Curva** Conv = a·gasto^b: media de las b de los **simuladores de Google** ponderada por leads si cubren ≥ 60 % del gasto
  sin marca; si no, ajuste del **histórico semanal** (26 semanas) con su advertencia; si el gasto apenas varió, **no hay curva
  y no se inventa escenario**. Escenarios −20 %, igual y +20 %: rango que junta la incertidumbre de b y Poisson (80 %), coste
  del lead **adicional** frente al CPL máximo, tope de capacidad. CPL máximo: el acuerdo; si no, el provisional; si no, la
  línea base de 90 días (marcada «sin objetivo de negocio»).
- **Reducción honesta** (PLAN-03) cuando el lead adicional supera el máximo, la capacidad está llena o la temporada baja (índice
  propio < 0,8 con ≥ 2 años): cuánto se ahorra y cuántos leads se pierden.

### P.5 Paso final: estadística entre cuentas y aprendizaje (5.3, 6.2, 8)

- **Referencia del sector** (`ads_sector_reference`): búsqueda **sin marca**, 90 días, **solo celdas con 3 o más cuentas**,
  sin partir por provincia. Medianas por cuenta (CPC, CTR, tasa, CPL) y punto de partida Beta(m·μ, m·(1−μ)) por bayes empírico
  (momentos entre cuentas, m entre 50 y 500). Encogimiento campaña → cuenta → sector (APR-05). Benchmark **solo interno**
  (decisión 22). Sector: el ajuste de la cuenta o una familia derivada del sector de la ficha. Se recalcula cada 7 días.
- **Lo aplicado frente a su predicción** (`ads_outcomes`, APR-02): propuestas R2/R3 de planificación respondidas «hecho» o
  vistas en el historial de cambios de la agencia (recurso esperado sobre las campañas afectadas), controles de la auditoría
  respondidos «hecho» con predicción y negativas R2 del lote aplicadas. Al cerrar la ventana (28 días + 3 de madurez): antes y
  después de lo tocado con el mejor control disponible (experimento → campañas no tocadas de la cuenta con ≥ 10 conversiones →
  antes y después), diferencias en diferencias sobre logaritmos, varianza de Poisson (+0,5), rango al 90 %. Veredicto:
  funcionó, no concluyente o perjudicó; con ventanas sin cubrir, «sin datos» (no se inventa).
- **Memoria de resultados medidos** por tipo de acción, con caducidad de 12 meses: se enseña junto a cada propuesta y en la
  pantalla «Aprendizaje»; **nunca calla una propuesta** (mínimo de exploración: siempre se sigue proponiendo).
- **Experimentos dentro de una cuenta** (`ads_experiments`, APR-03): una propuesta R0/R1 que aplica a ≥ 4 campañas se puede
  «probar en la mitad»; mitades al azar con semilla reproducible; 2-4 semanas; el resultado entra en la memoria.
- **DIA-02 completa**: LMDI con elegibles y cuota (solo si la cuota cubre ≥ 80 % de las impresiones; si no, impresiones), CTR y
  tasa; un factor entra solo si supera su ruido (máximo entre Poisson y la variación semanal de 8 semanas); con < 30
  conversiones, el orden; con cero, aditiva sobre lo esperado; mezcla frente a tasa entre campañas.
- **PUJ-05**: retorno marginal (valor ÷ CPA marginal) por pasos del 5 %, ±20 % por campaña, sin pasar la capacidad; sin
  valor del lead por servicio se iguala el CPA marginal y se dice.

### P.6 Decisión: dónde entra la IA (protocolo de decisión; directiva de optimización de IA)

**Tres puntos de vista.** *Especialista en Google Ads:* lo que más vale aquí es el criterio de negocio (capacidad, lead
adicional, marca) y eso son fórmulas; los anuncios generados por IA son lo que Google ya hace gratis y lo que más riesgo legal
tiene en sanidad y abogados. *Arquitecto y costes:* directiva del proyecto (código → embeddings → modelo pequeño), tope de 25 $
de Ads compartido con el juez de términos, examen antes de activar, todo funciona sin IA. *Producto (Eury):* quiere textos
listos para copiar y saber por qué, no prosa.

| | Alternativa | Coste al mes (25 cuentas) | Riesgo | Qué se pierde |
|---|---|---|---|---|
| **A** | **Código para todo; embeddings solo en la sintonía (LAN-02); Sonnet solo para el borrador de anuncio a petición, con anclaje por código** | **< 1 $** (embeddings ~30 términos + textos por cuenta y semana) + ~0,02 $ por borrador pedido [precios de `FALLBACK_PRICING`, sin medir] | Bajo | La redacción en prosa del informe trimestral y la explicación en lenguaje natural de los peores casos de sintonía |
| B | Lo de la investigación: Haiku explica la sintonía, Haiku veta textos (ANU-06/07), Sonnet → juez Sonnet en anuncios, Opus/Fable para la revisión trimestral y EST-03/PLAN-04 | 5-10 $ | Medio: más superficie de prompts y exámenes; prosa cara | Nada, pero paga por lo que el código ya dice |
| C | Sin IA (también sin borrador ni embeddings) | 0 $ | Bajo | La sintonía (no hay similitud léxica fiable entre «fontanero urgente» y un titular) y el borrador anclado |

**Decisión: A.** Hipótesis: «el valor de planificación está en las cifras; donde la IA no decide nada, no hace falta». Tres
preguntas: (1) *¿cumple el objetivo final?* Sí: cada elemento sale con su porqué calculado y «qué hacer»; la revisión trimestral
sale con guion fijo para copiar. (2) *¿Coste oculto?* El borrador es lo único caro y solo existe a petición, con examen y tope;
la sintonía, semanal y solo lo nuevo. (3) *¿Hay algo que ya tenemos?* `embedTexts` de `lib/ai`, `callAI` con
`requireProvider`/`noFallback`, el examen de prompts y el tope `ads_%`: se usan todos. Reversible: añadir un prompt es una
migración aditiva. **Sin auditoría con Opus** (la regla del brief la pide solo para lo caro de deshacer): ninguna decisión de
este paso es cara de deshacer ni escribe en Google Ads.

**Barreras del redactor** (`ads_redactor_anuncios`, Sonnet 5.5): solo bajo petición de una persona; solo con el examen de la
versión activa aprobado y **sin ninguna comprobación «crítico» fallada** (no inventar cifras ni promesas, vetos del sector,
no obedecer a la página); bajo el tope mensual de Ads; la ficha y la página van marcadas «DATO NO FIABLE»; el código marca
longitudes, superlativos, vetos y lo que no está en la ficha ni en la página; nunca se publica. En simulado, borrador
determinista sin gasto.

### P.7 Modo simulado

`lib/ads/sim-plan.ts` responde a las consultas `plan_*` y a las fuentes externas, con un caso de cada cosa (ver su cabecera):
capacidad llena en Abogados (NEG-02 → PLAN-03), «Ganamos tu despido» y Cádiz fuera de zona; móvil caro, palabra amplia sin
conversiones, anuncio con 4 titulares y «calderas» en Fontanería; superlativos y «sin dolor garantizado», audiencia en
segmentación y una página del blog con gasto en la Clínica; tope de CPC por debajo y madrugada sin conversiones, oferta caducada
y página lenta en Reformas; acuerdo simulado con CPL holgado (ESC-04 cuando el semáforo está en verde) y consultas orgánicas sin
cobertura en la Academia. **Referencia del sector:** en vez de añadir cuentas simuladas a la MCC (cambiaría los recuentos de las
pruebas de los pasos 1-4 y chocaría con las otras ramas), `SIM_SECTOR_PEERS` aporta **dos «pares» por sector (dental y
fontanería) como cifras agregadas** de búsqueda sin marca: así esas celdas llegan a 3 cuentas y abogados, reformas y academia
se quedan sin benchmark, como debe ser. La agregación real (cuentas de la base) es la misma función.

### P.8 Permisos, pantallas y pruebas

Ver: `view`. Responder, calidad del lead, capacidades de volumen, sector, motivos de negocio, borrador, experimento, «Rehacer» y
«Refrescar textos y sintonía»: `edit`. AGE-01: solo `admin` (pantalla «Aprendizaje»). Pruebas en `tests/ads-planificacion.test.ts`
(estadística con las cifras de 4.3 y 5.3, reglas, examen del redactor, contrato de consultas y una revisión completa simulada) y
las acciones nuevas en `tests/seguridad.test.ts`.

### P.9 Lo no verificado y pendiente

- Todos los campos marcados en P.3; la cobertura real de `campaign_simulation` en cuentas pequeñas (si no hay simulación, la
  curva sale del histórico o no sale).
- LAN-07 y la parte por página de PRO-10 necesitan ampliar la fuente de Analytics del núcleo (por página de destino y por hora):
  tocar el núcleo, protocolo propio.
- APR-05 para **términos**: la referencia del sector como punto de partida de la regla 5.3 del lote (paso 4) no está
  conectada; hacerlo obliga a repetir la simulación previa de cada cuenta. Pendiente de decidir.
- El valor del lead por servicio (NEG-01) no existe: PUJ-05 iguala el CPA marginal y EST-03 no comprueba la mezcla de servicios.
- Precios de embeddings y de Sonnet 5.5 sin medir (se anota un coste por arriba si la pasarela no lo trae).
- Los umbrales nuevos (`plan*`, `evalVentanaDias`) son de partida; se calibran con las 25 cuentas.
## Paso diagnostico

**Paso 6 del orden de construcción (investigación 13.2): diagnóstico con el porqué, en modo sombra** (29 nov 2026, rama
`feature/ads-diagnostico`, migración `0088_ads_diagnostico.sql`). Capacidades: DIA-01, DIA-03, DIA-04 (como «no pude
mirar»), DIA-05, DIA-06 (con plantillas, sin IA), DIA-07; PRO-02, PRO-03, PRO-09; PUJ-01, PUJ-03; CUO-01, CUO-03, CUO-05,
CUO-07; GOO-04; APR-07, APR-08. Hallazgo visible 13 «caída de leads o subida de CPL, con su porqué» (la lista de 15 no
crece). Todo es lectura de Google Ads.

### D.1 Piezas

| Archivo | Qué hace |
|---|---|
| `lib/ads/diagnosis.ts` | Motor **puro** (sin base de datos, red ni IA): serie de la cuenta con madurez y cuota, línea base, detección, árbol, descomposición, mezcla frente a tasa, contexto (PUJ-01, PUJ-03, CUO-01, CUO-03, EST-10), las cuatro líneas de 4.7 y la calibración con 90 días |
| `lib/ads/diagnosis-calendar.ts` | GOO-04: los cambios de Google de 9.5 (el 17 ago 2026 solo afecta a CPA o ROAS objetivo y nunca pasa de «posible»), periodos especiales (Black Friday a Reyes, Semana Santa con la Pascua calculada, agosto) y APR-08 (prácticas obsoletas que ningún texto puede recomendar) |
| `lib/ads/diagnosis-queries.ts` | Consulta aislada `diag_conversion_lag` (`segments.conversion_lag_bucket`, **sin verificar en v26**): si Google la rechaza, la curva queda «sin medir» |
| `lib/ads/diagnosis-store.ts` | Lectura y escritura de `ads_diagnoses`, `ads_diagnosis_scores`, `ads_diag_events`, `ads_conversion_lag` y la foto de la cuenta (métricas con `ext`, conversiones por acción, cambios, estados) |
| `lib/ads/diagnostics.ts` | Orquestación (`server-only`): trabajo `ads.diagnostico`, PRO-09, interruptor, hallazgo 13 por `applyRuleResults`, calibración semanal |
| `lib/ads/diagnosis-views.ts`, `diagnosis-actions.ts` | Datos de las pantallas y acciones con guard |
| `app/(dashboard)/dashboard/ads/hallazgos/` | «Diagnóstico en sombra» (lista, estadísticas, calibración, interruptor, calendario) |
| `app/(dashboard)/dashboard/ads/hallazgos/[findingId]/` | «Hallazgo»: cualquier hallazgo (id de `ads_findings`) o diagnóstico en sombra (id de `ads_diagnoses`) |

### D.2 Tablas (`0088_ads_diagnostico.sql`, aditiva)

| Tabla | Para qué |
|---|---|
| `ads_diagnoses` | Un diagnóstico por cuenta y día (`as_of`): estado (`sin_anomalia`/`anotado`/`diagnosticado`/`no_concluyente`/`no_comprobado`), KPI, `would_alert`, `fyi`, confianza, causa principal, exposición, el diagnóstico entero en `jsonb` y `finding_id` cuando el interruptor está encendido |
| `ads_diagnosis_scores` | «Acertado / no acertado / no sé» con nota; una por persona y diagnóstico |
| `ads_diag_events` | Calendario del equipo: cambios de Google que se añadan (con «medido en leads»), festivos, cierres del cliente y su negocio (DIA-07: otro canal, precio, otro). `account_id` nulo = toda la agencia |
| `ads_conversion_lag` | Reparto por tramos de retraso de cada acción (curva de madurez, 5.4) |

El interruptor, la última pasada y la calibración viven en `ads_settings.state.diagnosis` (jsonb, sin columna nueva). La
cuota de la parte superior se añade a `ext` de `ads_daily_campaign` (`metrics.search_top_impression_share`).

### D.3 Detección (PRO-02, PRO-03; 5.1 y 5.5)

- Ventana: los 7 días completos que terminan en el último día cubierto (ayer, o anteayer si ayer aún no ha cerrado).
- Línea base: 8 semanas antes de la ventana, **sin** periodos especiales, festivos y cierres apuntados ni días ya marcados
  por un diagnóstico anterior; si quedan menos de 40 días válidos, hasta 26 semanas atrás. Menos de 28 → «no comprobado».
- Esperado de cada día: media del mismo día de la semana en la base. Dispersión: 1,4826 × MAD del mismo día, con el
  suelo de Poisson (√media) para recuentos bajos.
- Pruebas, en este orden (la primera que salta manda): **leads** de los días maduros frente a lo esperado por su volumen
  (binomial negativa, k de la cuenta con `estimateK` o el de partida); **CPL** (leads frente a lo esperado por el gasto de
  la semana); **clics de la semana** (z de la suma); **clics de ayer** (z robusto). Además del estadístico: cambio relativo
  mínimo (`diagMinCambio`, 30 %), leads perdidos mínimos (`diagMinLeads`, 2) o euros (suelo × 7). α = 0,01 y z = 3,5 de
  partida, en Ajustes, y calibrados (D.7).
- Madurez (5.4): F(d) por acción desde `ads_conversion_lag`; la madurez de un día es la media de F pesada por la parte de
  cada acción primaria. Días con F < 0,85: no se puntúan; el resto se corrige (observado / F). Si sin corregir habría
  hablado y corregido no, se **anota** («datos inmaduros»).

### D.4 El árbol (4.2)

1. **Sin métricas sanas** (MED-00): `no_comprobado`, con la línea «esto no es todo bien» (caso 27).
2. **Hechos duros** (A): los hallazgos abiertos de las otras reglas (1, 2, 3, 4, 5, 6, 7, 9, 12, 14) se citan; si hay caída,
   el hecho es la causa principal con confianza alta y **el 13 no avisa** (ya avisó su regla: una alerta por causa).
3. **¿Es real?**: festivo o cierre en la ventana → se repite la prueba sin esos días; si deja de ser anómalo, se **anota**.
   EST-10: gasto en días de cierre → línea de contexto (es el hallazgo 6, paso 5). Periodo especial → «para que lo sepas».
4. **Medición**: un cambio en una acción de conversión (historial) → `definicion`; una acción primaria con ≥ 30 % de los
   leads que cae a ≤ 10 % de lo esperado con los clics en banda → `medicion_accion` (alta si las demás siguen contando).
5. **Cambios** (con filtro de peso): los de los 14 días previos (+ 1 de retraso de conversión) que pueden bajar el volumen
   (presupuesto, objetivo, pausa, estrategia, palabras, negativas, segmentación, anuncios), agrupados por efecto, autor y
   campaña; solo cuentan si tocan ≥ `diagPesoCambio` (20 %) del gasto. Autor: agencia o herramienta → `cambio_propio`;
   cliente → `cambio_cliente`; Google (recomendación aplicada sola) → `cambio_google`. **Smart Bidding** (PUJ-01) en la
   ventana. **Calendario de Google** (DIA-05): con efecto sin medir en leads, como mucho «posible».
6. **Negocio del cliente** (DIA-07): lo apuntado en la cuenta; si no hay nada, «pregunta al responsable» en lo no mirado.
7. **PRO-09**: con ≥ 6 cuentas y ≥ 3 (y ≥ `diagComunPct`) con anomalía sin hecho duro propio, «causa común» y las causas
   propias pierden el contraste.
8. **Descomposición** (4.3): LMDI con volumen; **aditiva** con cero leads (faltaron clics frente a los clics no
   convirtieron); **solo el orden** con < 30 conversiones en la base. Un factor solo cuenta si su cambio supera 2 × su
   ruido (Poisson en CTR y tasa; variación diaria en cuota y CPC). La cuota se usa si cubre ≥ 30 % de las impresiones de
   la base (con PMax cubre solo Búsqueda). Ramas: presupuesto, **competencia** (ranking + CPC ≥ +10 % + parte superior
   −5 puntos; tope de confianza media, CUO-05), ranking frente a su línea base (CUO-03), **demanda** (elegibles bajan con
   la cuota estable, CUO-07; DIA-04 con Search Console queda «no pude mirar»), CTR, CPC (Geddes) y conversión.
9. **¿Dónde?** (DIA-03): campañas que concentran lo que falta (≤ 3 con ≥ 60 %); mezcla frente a tasa solo con ≥ 15 leads
   al mes (regla 2 del apartado 3).
10. **Confianza** (4.5): fecha (± 2 días del inicio, + retraso), magnitud (≥ 50 %) y contraste: ≥ 4 puntos alta, ≥ 2,5
    media; topes de competencia y de Google. El inicio se estima con un CUSUM de un solo cambio sobre los residuos
    tipificados de 21 días. Gana la de más confianza y, a igual confianza, la del paso anterior del árbol. Sin ninguna
    ≥ «posible»: **no concluyente**, siempre con comprobaciones guiadas (dónde mirar y qué esperar).
11. **Silencios de 7.3** que no ocultan: periodo especial, causa de fuera, cambio propio de < 14 días (manos quietas) y
    caída de un solo día van como «para que lo sepas»; cuenta en alta (< 4 semanas, solo reales) no avisa.

### D.5 Hallazgo 13, sombra e interruptor

- **Sombra** (por defecto): cada pasada guarda `ads_diagnoses`; **no** crea hallazgo ni toca `ads_rule_runs`; en Hoy solo
  sale la banda «diagnóstico en sombra: N por puntuar».
- **Encendido** (admin, en la pantalla de sombra): `applyRuleResults` con `caida_leads` (canal parte, precedencia como
  8/6/11: los de rango superior de la cuenta lo tapan); causa = `diagnostico:<cuenta>` (uno vivo por cuenta: si el porqué cambia de un día a otro, se actualiza el mismo); el diagnóstico
  queda enlazado (`finding_id`). Apagarlo cierra los 13 abiertos. Telegram sigue el interruptor general de avisos.
- **Puntuar**: «acertado», «no acertado» (pide qué era) y «no sé»; una por persona. La pantalla propone encender con ≥ 14
  días de sombra, ≥ 10 puntuados, ≥ 70 % de acierto y los avisos al día dentro del tope [valores de partida]. Las
  puntuaciones no cambian ningún umbral (APR-07).

### D.6 Proceso

`ads.diagnostico` (scopeId «», toda la agencia: PRO-09 necesita todas las cuentas), cada 120 min, alta y baja con la
descarga en `syncSchedules`. Solo rehace las cuentas sin diagnóstico de hoy o con «no comprobado» (o todas con
«Diagnosticar ahora»). Coste: 0 operaciones salvo la curva de madurez (1 por cuenta y semana). Sin IA.

Una pasada rehace una cuenta si no tiene diagnóstico de hoy, si quedó «no comprobado» o si las métricas se descargaron
después del último; si no hay nada que rehacer ni calibrar, sale enseguida (con el interruptor encendido, pone el 13 al
día con el diagnóstico guardado). El interruptor se relee en cada cuenta y `state.diagnosis` se fusiona clave a clave en
la base (`jsonb_set`), para que apagarlo durante una pasada no se pierda (revisor). Si la consulta de la curva falla, se
anota el intento y no se repite en 7 días.

### D.7 Calibración (5.1 punto 5, 13.2)

Una vez por semana (y con «Diagnosticar ahora»): para cada cuenta y cada uno de los últimos 90 días como si fuera hoy, la
detección con cinco parejas (α, z) de 0,05 · 2,5 a 0,001 · 5. Propone la menos estricta cuyos avisos al día (toda la
agencia) caben en `diagMaxPorDia` (1). Es una **propuesta**: la aplica un administrador con un botón (APR-07). La
repetición deja fuera los 2 días más recientes (sus conversiones aún no han llegado y se repiten sin corregir madurez).
Límite conocido: «Diagnosticar ahora» rehace el diagnóstico del día y conserva las puntuaciones ya dadas a ese día.

### D.8 Decisiones (protocolo de decisión)

**¿IA para redactar el porqué (DIA-06)?** Puntos de vista: (1) gestor que lo lee: cuatro líneas claras y fiables, mejor
fijas que creativas; (2) arquitecto y costes: el contenido ya está calculado; una llamada por diagnóstico son céntimos
pero añade prompt, examen, tope y un punto de fallo; (3) riesgo: la IA puede reformular una cifra o una causa (4.1 regla
1). Alternativas: (a) plantillas en código (elegida); (b) Haiku sobre el diagnóstico calculado con examen (DIA-06 tal
cual); (c) Sonnet; (d) IA solo para «no concluyente». Se elige (a): la plantilla ya cumple 4.7 con las cifras exactas,
coste 0, sin examen que mantener, y el brief deja la IA como opcional. Se revisa en la sombra: si se marca a menudo «no lo
entiendo», se pasa a (b) con prompt por migración y examen. Reversible y barato: sin auditoría Opus.

**¿Dónde vive la sombra?** (a) Tabla propia `ads_diagnoses` (elegida): guarda también «sin anomalía», «anotado» y «no
comprobado» (lo que se miró), una fila por día que se puede puntuar; (b) `ads_findings` con una marca de sombra: obliga a
filtrar en Hoy, Cartera, Para ti y avisos (código compartido) y mezcla lo nunca avisado con el ciclo de vida; (c) solo en
el registro: no se puede puntuar. (a) no toca el núcleo ni las pantallas de los pasos 2-4.

**Hechos duros**: se leen de los hallazgos abiertos de las otras reglas (no se recalculan): una sola fuente de verdad y una
alerta por causa. Riesgo: si una regla no se evaluó, su hecho no está; el árbol lo cubre con sus propias ramas.

**Lo no verificado (paso 6)**: `segments.conversion_lag_bucket` con `metrics.conversions` en `campaign` y sus nombres de
tramo en v26; `metrics.search_top_impression_share` (documentado, sin probar con cuenta real); formato de los enlaces a
Google Ads (`/aw/overview?__e=`, `/aw/adgroups?campaignId=`, `/aw/changehistory`); los pesos de la confianza, los topes de
«listo para encender» y todos los umbrales de partida (se calibran en la sombra); el efecto del 17 ago 2026 en leads.

### D.9 Pruebas

`tests/ads-diagnostico.test.ts`: estadística (binomial negativa y el 9,5 % de 4.7, z robusto de 5.5, LMDI del ejemplo de
4.3, curva de madurez, Pascua y Black Friday, APR-08), cuenta sana sin falsas alarmas y calibración, **los 27 casos de
4.8** (16 automáticos con su criterio; 11 pendientes con su motivo: 2, 4, 11, 12, 13, 14, 15, 16, 17, 22 y 23, que
necesitan CRM, llamadas, formularios de Google, subastas o el historial de la web), reglas del árbol (peso, 17 ago
«posible», madurez, PRO-09, no concluyente guiado, orden con pocos datos, cuatro líneas) y, con la base de datos, el modo
simulado: competidor (clínica), bajada de presupuesto propia (abogados), medición rota como hecho (fontanería), PUJ-03
(reformas), festivo y curva medida (academia), sombra sin hallazgo, puntuación, interruptor, pantallas y calendario. **El
aprobado de 4.8 (≥ 25 detectados y ≥ 21 explicados) no se alcanza todavía**: hoy 16 de 27; los 11 restantes dependen de
datos que no existen (paso 5, paquete D, historial de la web del SEO).

## Mejora D2

Propuesta D2 (P0) de `docs/ads/REVISION-FABLE-29NOV.md` §1: un campo mal nombrado en la consulta de campañas tumbaba toda
la vigilancia. GAQL rechaza la consulta entera si un campo no existe; `campaigns` alimenta la fuente `estructura`, de la
que dependen 10 de las 11 reglas, y `campaign_status` alimenta `metricas`. Sin migración: el resultado de la sonda va en
`ads_settings.state.compat`.

**1. Consultas aisladas** (`lib/ads/queries.ts`, `lib/ads/sync.ts`; patrón de `audit-queries.ts`):

| Consulta | Campos | Si falla |
|---|---|---|
| `campaigns` | solo campos seguros (id, nombre, estados, canal, estrategia, presupuesto) | toda `estructura` (como antes: es la crítica) |
| `campaign_dates` | `start_date`/`end_date` **o** `start_date_time`/`end_date_time` | se mantienen las últimas fechas guardadas, cada campaña guarda `attrs.datesError` con el error literal y la regla de lanzamiento dice «no comprobado» con ese error |
| `campaign_targets` | los cuatro objetivos anidados (`target_cpa`, `maximize_conversions`, `target_roas`, `maximize_conversion_value`) | se mantiene el último objetivo guardado |
| `campaign_status` | sin `bidding_strategy_system_status` | toda `metricas` (como antes) |
| `campaign_bidding_status` | `bidding_strategy_system_status` | la foto de estado del día va sin el estado de Smart Bidding |

`isolated()` (sync.ts) atrapa solo errores de Google (`AdsApiError`); el cupo agotado y los errores internos siguen
cortando como siempre. La versión de configuración de la campaña no incluye `datesError` (no es un cambio de la campaña).
Coste: 2 operaciones más por cuenta en la estructura diaria y 1 en cada pasada de métricas (más 1 si la variante preferida
de las fechas falla).

**Decisión (no pedida):** con las fechas caídas se **mantienen las últimas guardadas** en vez de ponerlas a null, como
proponía el informe: así un fallo pasajero no crea versiones de configuración falsas ni apaga la detección de «fecha de
fin» en `pausado_aportaba`; la regla de lanzamiento, que es la que necesita saber qué campañas son nuevas, sí queda «no
comprobada» (una campaña creada durante el fallo no tendría fecha). Los objetivos, igual.

**2. Variante de respaldo** (`client.ts`): `runQueryVariants(conn, cid, [variantes])` prueba en orden y pasa a la
siguiente solo si `isUnrecognizedFieldError` (código `queryError.UNRECOGNIZED_FIELD` y parecidos [sin verificar en v26]);
cualquier otro error sale tal cual. La descarga prueba primero la variante que pasó en la sonda
(`compat.preferred.campaign_dates`). La traducción de la respuesta acepta las dos formas.

**3. Sonda de compatibilidad** (`lib/ads/compat.ts`): registro `PROBES: Record<QueryKey, ProbeDef[]>` con una entrada por
clave de consulta de todas las familias (Q, AQ, TQ, SQ, PQ, DQ, WQ; las dos variantes de las fechas por separado); el tipo
obliga a añadir cada consulta nueva. Parámetros de muestra (7 días cerrados, ids que no existen) y `LIMIT 1` (sustituye al
que hubiera). Por cada una guarda `ok`, si trajo filas, el error literal, el código de Google, qué deja sin comprobar y si
es «crítica» (las diarias no aisladas). El cupo agotado la deja `complete: false` con lo que falta sin probar. Unas 65
operaciones; cuentan en `ads_api_usage` como cualquier consulta.

- **Cuándo:** sola tras `ads.descubrir` si no hay una sonda completa con esta versión de la API y este modo
  (`maybeProbeAfterDiscover`, nunca tumba el descubrimiento), y bajo demanda con «Pasar la sonda» en Ajustes
  (`runAdsCompatProbeAction`, guard `admin`, prueba en `tests/seguridad.test.ts`). Se ejecuta en la propia petición (no
  es un trabajo nuevo de la cola).
- **Pantalla:** Google Ads → Ajustes → «Compatibilidad de las consultas»: cuenta para la sonda, botón con confirmación,
  resumen (pasan/fallan, variante de fechas, incompleta), aviso si falla alguna crítica y tabla filtrable (solo lo que
  falla) con el error literal.
- **Simulado:** el simulador «no reconoce» `campaign.start_date`/`campaign.end_date` (`SIM_UNRECOGNIZED_FIELDS`) y responde
  un error con la forma de Google (`SimApiFailure` → `translateApiError`): en «SIM» la sonda enseña una consulta que falla
  y la descarga usa la variante de respaldo. Esto NO afirma cuál vale en v26.

**Sin verificar** (§5.1 del informe, con la cuenta real): qué variante de las fechas acepta la v26, el código exacto del
error de campo desconocido y si todas las consultas de `Q` pasan (objetivo: 100 %). La primera sonda real lo dirá.

**Pruebas:** `tests/ads-compat.test.ts` (puras: consultas sin campos dudosos, unión con lo guardado, variante, regla de
lanzamiento «no comprobada», lista y resumen de la sonda; con base de datos y simulador: sonda al descubrir, rama de
error, cupo, estructura y métricas sanas con las aisladas caídas).

## Mejora D1: las alarmas de «cero» (revisión del 29 nov, §1 D1, P0)

**Problema** (`docs/ads/REVISION-FABLE-29NOV.md` §1 D1). Las tres alarmas estadísticas de «cero» (medición rota, hallazgo
12; latido de leads, hallazgo 5; llamadas a cero, hallazgo 7) casi nunca saltaban: (1) `estimateK` medía la dispersión k con
datos **diarios**, pero `nbZeroProbability(Σe, k)` la aplicaba a la **suma** de la racha como un único sorteo (el supuesto
más pesimista: toda la racha comparte una sola «mala suerte»); (2) con k = 2 por defecto y α = 0,1 %, una cuenta de 1 lead
al día necesitaba 61 días a cero; (3) el estimador de k con pocos datos oscila entre ~2,5 y el tope, así que la latencia
era casi aleatoria; (4) cada acción necesitaba 30 conversiones en 8 semanas (una cuenta con 20 formularios no se comprobaba
nunca); (5) el latido usaba la media plana de 8 semanas: un negocio sin leads en fin de semana inflaba la dispersión.

**Qué se construyó** (sin migración; reglas puras y tres umbrales):

| Pieza | Archivo | Qué hace |
|---|---|---|
| `nbZeroRunProbability(days, k)` | `lib/ads/finding-rules.ts` | Π (k / (k + e_d))^k por día, en logaritmos (`log1p`); días con e = 0 no cuentan; k no válida → Poisson e^(−Σe). `nbZeroProbability` se mantiene para una sola ventana (la usa el diagnóstico). |
| `estimateKInfo` / `kText` | `finding-rules.ts` | k con su procedencia: `datos` si hay ≥ 28 días útiles y Σe² ≥ 50 (`K_MIN_SUM_E2`); si no, `defecto` (la de partida) o `pocos_datos` (la estimada, solo si es MENOR que la de partida, es decir, más prudente). El ruido del estimador nunca hace la alarma más agresiva que el valor por defecto. La evidencia lo dice («k = 5,0 por defecto: pocos datos para estimarla»). |
| `zeroRunTest` | `finding-rules.ts` | La prueba de racha de la regla 12, separada para usarla por acción y para la cuenta entera: racha hasta ayer (solo días cubiertos), base de 8 semanas por fecha de conversión, banda de clics (0,5-2 ×) y p día a día con e_d = clics del día × tasa de la base. |
| `ruleMeasurementBroken` | `finding-rules.ts` | Dos niveles y prueba de la cuenta (abajo). `data` lleva `level`, `kSource`, `secondSignals` y, en la de la cuenta, `action: null` y `actions`. |
| `measurementSignals` | `finding-rules.ts` | Lo de `measurementCrossCheck` (que queda como envoltorio) más la lista de **segundas señales**: `crm` (el CRM sano recibió leads de Google en la racha, firma a), `formulario_cambiado` (MED-16) y `prueba_formulario` (la prueba sin envío no ve el formulario o su destino no existe en una página con gasto, al menos 2 comprobaciones seguidas; MED-18, línea nueva en la evidencia). |
| Latido con día de la semana | `lib/ads/signal-rules.ts` (`weekdayMeans`, `ruleLeadDelivery`) | e_d = media de leads de ese día de la semana en la base (sin días de ese tipo: la media plana); k con esas esperanzas; p día a día. La evidencia da los leads esperados en la racha. |
| Llamadas día a día | `signal-rules.ts` (`ruleCalls`) | e_d = clics del día × tasa de llamadas de la base; `estimateKInfo`; p día a día; la evidencia dice qué k. |
| Umbrales | `lib/ads/thresholds.ts` | `medicionKDefecto` 2 → **5** (hasta calibrar; también es la k de partida del latido, las llamadas y el diagnóstico). Nuevos: `medicionAlfaSospecha` = 0,02 y `medicionMinConversionesCuenta` = 15, con sus límites. |

**Dos niveles de la regla 12.** *Alarma*: p < `medicionAlfa` (0,1 %), como antes (confianza alta desde 3 días).
*Sospecha*: `medicionAlfa` ≤ p < `medicionAlfaSospecha` (2 %), al menos 2 días a cero y al menos una segunda señal: mismo
hallazgo 12 (la lista cerrada no crece), título «Posible medición rota…», confianza «media» y una línea que dice que es una
sospecha. Sin segunda señal, la sospecha solo va al motivo de la regla («sospecha sin segunda señal, no se avisa: …») y la
causa entra en `uncheckedCauses`, para que un hallazgo vivo no se resuelva a ciegas mientras siga siendo sospechoso.

**Prueba de la cuenta entera.** Después del bucle por acción, la misma prueba con la suma de todas las acciones primarias
que no son de llamada, con su propio mínimo (`medicionMinConversionesCuenta` = 15 en 8 semanas). Causa
`medicion:<cuenta>:cuenta`. Reglas para no duplicar: si alguna acción ya avisa, la de la cuenta no se calcula (misma causa;
su hallazgo vivo, si lo hubiera, se resuelve porque lo sustituye el de la acción); con una sola acción que ya se probó sola
se omite (sería la misma serie). Con una sola acción por debajo de 30 sí se hace: es el caso «20 formularios y 20 llamadas»
de la revisión. Si todo queda por debajo de los mínimos, el motivo dice «sin datos para afirmar: menos de 30 conversiones
en 8 semanas por acción y menos de 15 en la cuenta».

**Cifras** (calculadas a mano y fijadas en `tests/ads-ceros-d1.test.ts`): con k = 2 y 1 lead al día, 8 días a cero dan
(4/9)^8 ≈ 0,152 % y 9 días (4/9)^9 ≈ 0,068 %: avisa a los 9 días (antes, 61). Con k = 50 y 1 al día, 4 días ≈ 1,9 %
(sospecha), 7 días ≈ 0,098 % (alarma). Latido de un negocio con 6 leads cada laborable y ninguno en fin de semana: un fin
de semana a cero da p = 1; sábado-lunes, solo cuenta el lunes, (50/56)^50 ≈ 0,35 % (no salta); miércoles y jueves a cero,
(50/56)^100 ≈ 0,001 % (salta), cuando con la media plana (4,29 al día, k ≈ 6 inflada por los fines de semana) daba ≈ 0,49 %
y no saltaba.

**Protocolo de decisión (resumido).** Puntos de vista: estadístico (coherencia entre cómo se estima k y cómo se aplica;
prudencia ante el ruido del estimador), gestor de Ads (una alarma que no salta en tres semanas hace que deje de fiarse;
con Smart Bidding tres semanas sin conversiones son una puja ciega) y producto (no inundar el parte: la sospecha solo con
segunda señal y con confianza media). Alternativas: (a) no hacer nada (descartada: es el P0 de la revisión); (b) bajar solo
α o subir solo k con la fórmula antigua (descartada: deja la incoherencia y el ruido de k); (c) estimar k por semanas con
12 semanas (descartada por ahora: la base es de 8 semanas y alargarla cambia lo que se descarga y la latencia del primer
aviso; aplicar la k diaria día a día es coherente con lo que ya se estima); (d) la elegida. Hipótesis cuestionada: ¿más
falsas alarmas? La alarma sigue en 0,1 % y el ruido de k solo puede hacerla más prudente; la sospecha exige una señal
independiente; lo que no se puede saber sin datos reales es cuántas veces saltaría cada nivel (punto 6 de la revisión).
Sin auditoría Opus aparte: es reversible (código puro, sin migración ni efectos fuera) y la revisa el revisor de código.

**Qué cambia en lo que ya había.** Cualquier consumidor de `medicion_rota` (revisión de cuenta, valor «gasto evitado»,
borrador de aviso al cliente, diagnóstico) recibe ahora también hallazgos de nivel sospecha; todos llevan una segunda señal
independiente y la confianza «media» queda guardada en el hallazgo. El diagnóstico sí distingue (arreglo del revisor):
`DiagFact.confidence` (`factConfidence` en `lib/ads/diagnosis.ts`) hace que una sospecha entre en el árbol con confianza
«media» y no cuente como hecho firme al contar las cuentas con anomalía (`lib/ads/diagnostics.ts`). Además el diagnóstico
usaba `medicionKDefecto` como k de partida de su prueba de caída de leads y su α se calibró con 2: ahora tiene su propio
umbral `diagKDefecto` = 2 y no cambia. Pendiente: el borrador de aviso al cliente y el informe mensual no suavizan el texto
para una sospecha (el borrador nunca se envía solo).

**Sin verificar.** Nada está calibrado con cuentas reales: k = 5, α de sospecha = 2 % y Σe² ≥ 50 son valores de partida
razonados, no medidos. Queda fuera (punto 6 de la revisión): repetir 90 días de histórico por cuenta y contar cuántas veces
habría saltado cada nivel; `zeroRunTest` y `ruleMeasurementBroken` son puras y admiten un `today` desplazado, así que el
recuento es un bucle sobre días con la foto de la cuenta (lo que falta es guardar el resultado en `ads_settings.state` y
enseñarlo en Ajustes).

**Escenario frágil del simulado (Clínica, llamadas a cero).** Probado con el reloj fijado del 25 al 29 de noviembre: la
fragilidad no es α sino el mínimo de datos. Con `callShare` 0,6 y `floor(conversiones × 0,6)`, la Clínica tiene unas 15
llamadas en 8 semanas; los días 26 y 29 la base queda por debajo de `llamadasMinConversiones` (15) y la regla dice «sin
datos para afirmar» (igual con el código anterior). Los días en que sí se prueba, p ≈ 0,27-0,45 % frente a α = 0,5 % con
ambos códigos: con ~0,5 llamadas al día, la binomial negativa día a día con k = 5 se parece mucho a la de Poisson que salía
antes (k estimada = 50). Lo que gana D1 ahí es que k ya no salta con el ruido (siempre ≤ 5 con tan pocos datos). Subir
`callShare` a 0,8 lo hacía robusto todos los días, pero rompía el escenario del diagnóstico (`tests/ads-diagnostico.test.ts`),
así que no se tocó. La prueba con base de datos del paso 5 usa el reloj fijo del 25 nov y es determinista.

## Mejora UX P0

Cinco fallos de la revisión independiente del 29 nov (`docs/ads/REVISION-FABLE-29NOV.md` §3.1) que hacían ver o guardar un
dato erróneo. Rama `feature/ads-fable-ux-p0`, sin migración.

**U1 · Cifras a la española.** `lib/ads/es-number.ts` (puro): `parseEsNumber` lee «1.500» = 1500, «1.500,25», «23,5»,
«0,5», «1500», «1500.25»; vacío o basura → `null` (nunca NaN ni 0). Un único punto que no forma grupos de tres cifras es
decimal («1.5» = 1,5). `toEsInput` devuelve un número al campo con coma (1,255 no se relee como 1255) y `esEcho` escribe
el valor interpretado bajo el campo («= 1.500,00 €», con punto de millar también en cuatro cifras, que `es-ES` no agrupa).
Se usa en el acuerdo (todos los campos numéricos: un componente `NumInput` que guarda el texto escrito y solo envía el
número; antes el campo se re-pintaba desde el número y no dejaba escribir «1.500» ni decimales), en la factura del cierre
de mes (la confirmación dice el importe interpretado; uno que no se entiende no se envía) y en el valor de una venta de
Leads. Los minutos aceptan solo dígitos y los umbrales de Ajustes son `type="number"`: no tenían el fallo.

**U2 · Motivo de campaña separada.** El campo arranca con el motivo guardado de la campaña elegida y se rellena al cambiar
de campaña; «Guardar» no envía nunca vacío (no borra); «Quitar el motivo» es un botón aparte, solo si hay motivo, con
confirmación. La acción de servidor no cambia (`null` sigue siendo quitar).

**U3 · Deshacer y reabrir hallazgos.** Acción `reopenAdsFindingAction` (`lib/ads/actions.ts`, guard `edit`, prueba en
`tests/seguridad.test.ts`) → `reopenFinding` (`lib/ads/decisions.ts`) → regla pura `reopenEffect` (`finding-rules.ts`).
Solo se reabre lo que cerró o silenció una persona (`silenciado` o `descartado`); lo `resuelto` por la herramienta no (si
vuelve a pasar, se abre solo). Reabrir deja el hallazgo `abierto`, sin `silenced_until` ni `resolved_at`: con eso deja de
contar como descarte activo de su causa (`activeDiscard`). Si ya hay otro vivo con la misma causa (índice único), no se
reabre y se dice. La escritura es condicional al estado leído (dos clics o una evaluación a la vez no se pisan).
- **Rastro sin migración:** `evidence.reopened` = `[{ at, userId, by, from, undid }]` (máx. 20). La evaluación refresca la
  evidencia en cada pasada; `applyRuleResults` conserva ahora la clave `reopened`. La respuesta original sigue en
  `ads_finding_responses`. Alternativas descartadas: (a) añadir «reabrir» a `ads_finding_responses` exige cambiar su
  `CHECK` (migración que toca una restricción, fuera de lo pedido); (b) columnas nuevas `reopened_at/by` (migración aditiva
  para un dato que solo se lee en la tarjeta); (c) `activity_logs` del starter (atado a `teams`, no a la cuenta). Si un día
  se necesita consultar reaperturas en SQL, se pasa a (b).
- **Pantalla:** en la tarjeta, si el hallazgo está silenciado o descartado por una respuesta posterior a la última
  reapertura, «Marcado como X por Y el … · Deshacer» (o «Reabrir» con confirmación si está descartado). Es persistente (sale
  de los datos, no del estado del componente), así que sigue ahí aunque la tarjeta cambie de sección tras recargar. Los
  cerrados de la ficha reciben `canEdit` para enseñar «Reabrir» en los descartados. El historial mezcla respuestas y
  reaperturas por fecha. Deshacer «Encargar» avisa de que el encargo sigue existiendo; deshacer «Posponer» no devuelve el
  aplazamiento (sigue contando para el máximo de dos).

**U4 · Cero frente a sin dato.** `lib/ads/cpl-display.ts` (puro): `cplCell` distingue `cpl`, `sin_leads` (gasto en 30 días
y 0 conversiones), `sin_datos` (ni gasto ni conversiones) y `no_comprobado` (cuenta sin comprobar y sin conversiones);
`cplSortValue` pone «sin leads» como lo peor (por gasto) y «sin datos» / «no comprobado» al final; `checkedCount` convierte
un 0 de una cuenta sin comprobar en «—» con «no comprobado» visible. `PortfolioRow` gana `cost30`. Se aplica en Cartera
(gasto, CPL, conversiones y hallazgos), en las cifras de la ficha, en el punto 2 del guion, en la Planificación (CPL) y en
la tabla de descarga de Hoy.

**U5 · Abrir Google Ads.** Mientras el enlace profundo (G4) no se pruebe con una sesión real, los botones con URL fija dicen
«Abrir Google Ads (comprueba arriba que estás en 123-456-7890)» y llevan el número copiable al lado
(`ADS/account-id-copy.tsx`): lote de términos y enlaces del hallazgo (que usan `__e=`, sin verificar). No se ha añadido
`ocid`/`__c`: su formato no está documentado.

**Pruebas:** `tests/ads-ux-p0.test.ts` (U1, U4, regla pura de U3 y, con la base de datos, descartar → reabrir → deshacer →
la evaluación conserva el rastro → no se reabre con otro vivo de la misma causa ni lo resuelto).

## Paso avisos-tareas: quién recibe cada aviso, por dónde, y las tareas con aprobación

Diseño, alternativas y auditoría en `docs/ads/DISENO-AVISOS-TAREAS.md` (manda su «Decisión final (v2)»). Lo construido
(29 nov 2026, rama `feature/ads-avisos-tareas`, migración 0093):

- **Núcleo (aditivo):** `TelegramOutbound.notifyMember` y `closeNotice` (opcionales), `teamDirectory()` (equipo: ficha,
  usuario, miembro de ClickUp, correo, Telegram vinculado, zona, horario y dueño; no estaba en la lista del OK y se añade
  porque la v2 dice «persona = ficha de equipo» y Ads no puede leer las tablas de Operaciones), `teamMail()` y
  `NewTaskInput.dedupeKey`. Operaciones los implementa en `lib/operaciones/team-bridge.ts` y `work-source.ts`
  (`ops_requests.source_key` con índice único parcial). `ops_notifications` y `sendOne` no cambian; el aviso urgente usa
  el tipo urgente que ya existe (`block_alert`).
- **Reparto** (`ads_alert_routes`, `ads_alert_people`): destino «dueno», «gestor» (responsable del servicio
  `google_ads` del cliente, por `taskOptions`) o «p:<ficha>»; canales «telegram», «email», los dos o ninguno. Sin filas,
  al dueño por Telegram. Regla dura en `resolveRecipients` (`lib/ads/avisos-rules.ts`): sin nadie que lo pueda recibir,
  al dueño.
- **Entregas** (`ads_alert_deliveries`): una por hallazgo, destino y canal (índice único), clave con el hash de la causa y
  el episodio; tope de interrupciones por persona y día solo por Telegram; correos fallidos reintentados hasta 5 veces;
  parte por persona a su hora y en su zona.
- **Tareas** (`ads_task_rules`, `ads_task_proposals`): tarea propia del planificador «ads tareas»
  (`lib/ads/avisos-tasks.ts`); una propuesta por hallazgo; reclamación atómica; aprobar = «Encargar»
  (`lib/ads/decisions.ts`) con clave de idempotencia `ads:f:<hallazgo>:<n>`; automática solo en hechos (1, 2, 3, 4 y 14)
  con lista habitual y avisos encendidos; enlazar si la tarea de la misma causa sigue abierta; caducar si el hallazgo se
  cierra.
- **Pantallas:** Google Ads → Ajustes → Avisos y tareas (admin); en Hoy, «Tareas por aprobar» y «Solo lo mío»; en Para ti,
  «Google Ads: tareas por aprobar» (`ownerOnly`).

## Mejora D3, D4, D6 y D10: alarmas horarias y diarias de parada, desbocada, agotado y ritmo (revisión del 29 nov, §1, P1/P2)

Rama `feature/ads-t2-horarias`. Sin migración. Reglas puras en `lib/ads/finding-rules.ts`; umbrales en el bloque
«Mejora D3, D4, D6 y D10» de `lib/ads/thresholds.ts` (editables en Ajustes); pruebas con valores calculados a mano en
`tests/ads-horarias.test.ts`.

**D4 · «Parada» (reglas 1 y 4).**
- Por horas: `paradaMinImpresiones` pasa a ser **impresiones esperadas** en el tramo de hoy (media del mismo tramo en las
  semanas de referencia), de partida **12** (antes, 20 sumadas en 4 semanas = 5 esperadas). El tramo empieza en las 3
  últimas horas de servicio y se alarga hacia atrás, como mucho `paradaMaxHoras` (8), hasta que lo esperado llegue a 12;
  si hoy hubo alguna impresión en el tramo alargado, no está parada (`stoppedWindow`).
- Si hoy la campaña (o todas las campañas del presupuesto compartido) ya gastó el `paradaAgotadoPct` (90 %) de su
  presupuesto diario, el cero no es «parada»: se anota en el motivo y lo trata la regla 8. En la regla 1, solo si todas las
  campañas activas lo han agotado.
- Diaria: ayer frente a la **mediana** del mismo día de la semana de las 4 semanas anteriores (al menos 2 con dato, sin
  festivos y sin días anteriores al inicio de la campaña), no frente a un solo día. Confianza alta con 3 o más semanas.
- Festivos: el **mismo calendario del diagnóstico** (no hay otro): `calendarFor` en `lib/ads/diagnosis-store.ts` junta
  `ads_diag_events` (de la cuenta y de la agencia), el calendario del núcleo (`externalEvents`) y, en simulado, el de
  `sim.ts`; el diagnóstico pasa a usarlo también. `buildAccountInput` carga los festivos de las últimas 5 semanas. Si hoy o
  ayer es festivo, la «parada» y «la cuenta no sirve por falta de impresiones» van al **parte** con confianza y gravedad
  media y lo dicen en la evidencia; los festivos no entran en las semanas de referencia. Si el calendario falla, las reglas
  siguen sin festivos (como antes).

**D3 · «Desbocada» diaria.** Se quita «3 días > 1,3 × 3 × el presupuesto» y su umbral (`desbocadaFactor3Dias`): Google
puede gastar hasta el doble del diario cualquier día; el límite es mensual (30,4 × el diario). Dos hechos que sí son
anomalías, por presupuesto (los compartidos una vez):
- (a) un día de los 3 últimos por encima de `desbocadaDiaFactor` (2) × su presupuesto: interrupción si ese día gastó ≥ 3 ×
  el suelo; si no, parte. Causa `desbocadadia:<cuenta>:<presupuesto>`.
- (b) desde el día `desbocadaMesDesdeDia` (8), el gasto del mes hasta ayer por encima de 30,4 × el diario × días
  transcurridos ÷ días del mes × `desbocadaMesFactor` (1,15), con el mes completo. Parte. Causa `desbocadames:…`.
- Con un cambio del importe de ese presupuesto dentro de la ventana (historial de cambios `CAMPAIGN_BUDGET`, por su
  recurso o por una campaña que lo usa; un cambio de nombre no cuenta) no se evalúa: «sin comprobar» con el motivo
  (`uncheckedCauses`), para no comparar el gasto de esos días con el presupuesto de hoy.

**D6 · «Presupuesto agotado antes de las 14:00» (regla 8).** Hace falta (a) que el acumulado llegue al 98 % antes de la
hora en `agotadoMinDias` (3) de los últimos 7 días con latido guardado (tras un cambio del importe, solo cuentan los días
siguientes), y (b) una confirmación: cuota perdida por presupuesto de 7 días ≥ `agotadoCuotaPerdida` (10 %), **ponderada
por impresiones elegibles** (impresiones ÷ cuota, al menos 3 días con dato), o impresiones de 14:00 a 20:00 de esos días
por debajo del `agotadoTardePct` (40 %) de las de sus semanas de referencia. Sin ninguna de las dos medibles, «sin
comprobar». Con maximizar conversiones sin objetivo de CPA ni de ROAS en todas sus campañas, «para que lo sepas» (gravedad
baja) con el texto «limitada por presupuesto por diseño: solo importa si el CPL está dentro del máximo». La frase «el resto
del día sale poco o nada» se sustituye por «Hoy (o el día D) alcanzó su presupuesto a las HH:00; en los últimos 7 días ha
pasado N veces». La foto de la cuenta lleva ahora la cuota y la perdida por presupuesto de cada día (de `ext`), la
estrategia de puja y si lleva objetivo.

**D10 · Ritmo del mes.** `monthPace` proyecta lo que falta del mes (hoy incluido) con el gasto medio de la cuenta **por día
de la semana** de las 4 semanas que terminan ayer (solo días completos; un día de la semana con menos de 2 usa la media de
todos; sin ninguno, lineal como antes). La pantalla de Cartera usa la misma función. Banda que se estrecha (`paceBand`):
±20 % hasta el día 10 (`ritmoBandaInicio`), ±15 % del 11 al 15 (`ritmoBandaMedia`) y ±10 % desde el 16 (`ritmoBanda`). La
evidencia añade la cifra recomendada: «para acabar el mes en X, la suma de presupuestos diarios debería pasar de A a unos
B» (B = A × lo que falta de la referencia ÷ lo que falta de la proyección; supone que el gasto sigue al presupuesto).

**Lo que no está verificado.** Que Google no cobre más del doble del diario en un día ni más de 30,4 × en el mes es la regla
publicada de Google, no comprobada con una cuenta real; el retraso del dato horario sigue en 2 h (prueba 4 de la sección 5
de la revisión); la confirmación «por la tarde» no ve una campaña agotada **todos** los días (sus semanas de referencia
también están agotadas): para ese caso está la cuota perdida. El modo sombra de 90 días (prueba 6) sigue siendo la puerta
de salida de estas alarmas.

## Mejora D9 y G3: medición inflada y estado de Smart Bidding (revisión del 29 nov, §1 D9 y §2 G3, P1)

**Problema.** (D9) La regla 12 solo detectaba ceros; `counting_type` se descargaba y no lo usaba nadie. El error más
frecuente en cuentas de leads es contar de más (recuento «todas», etiqueta en una página de gracias que se recarga, dos
acciones que cuentan el mismo envío): Smart Bidding optimiza hacia conversiones falsas y el CPL parece estupendo. (G3) El
estado de Smart Bidding se guarda cada día y solo lo leían «manos quietas» y el diagnóstico (PUJ-01); los hallazgos
estadísticos de una campaña que está aprendiendo se leían como si su historia predijera igual de bien.

**Qué se construyó** (sin migración; reglas puras y un umbral):

| Pieza | Archivo | Qué hace |
|---|---|---|
| `nbUpperTail(x, μ, r)` | `lib/ads/finding-rules.ts` | P(X ≥ ⌊x⌋) de una binomial negativa (Poisson con r no válido), sumando la cola hacia arriba en logaritmos. |
| `inflationTest` | `finding-rules.ts` | Últimos 7 días completos (`INFLATION_DAYS`) frente a las 8 semanas previas: e_d = clics del día × tasa de la base; la suma de 7 días se aproxima con forma r = k·μ²/Σe² (igualando la varianza; con días iguales es 7k exacto y con días distintos baja, es decir, más prudente). k con `estimateKInfo`, como la rama de cero. Ventana incompleta → «incompleto»; base corta → «pocos». |
| `inflationSignals` | `finding-rules.ts` | Segundas señales: `recuento_todas` (acción de lead con `MANY_PER_CLICK`, `countsMany`), `mas_que_clics` (algún día con más conversiones que clics de la cuenta), `cambio_conversion` (cambio en una acción de conversión desde 7 días antes de la ventana) y `crm` (el CRM sano recibió menos del 70 % de lo que cuenta Google). Si recibió al menos el 70 %, `real`: es una subida de verdad y no se avisa. |
| `measurementInflated` | `finding-rules.ts` | Dentro de `ruleMeasurementBroken`, después de la rama de cero. Por acción principal (sin las de llamada) y, si ninguna avisa sola, la cuenta entera (`medicionMinConversionesCuenta`), que ve la acción nueva que duplica a la de siempre (sola no tiene base) y lo dice por acción («nueva: no contó nada en las 8 semanas previas»). |
| Umbral | `lib/ads/thresholds.ts` | `medicionInfladaRatio` = 2 (tasa de 7 días frente a la de 8 semanas), editable de 1,2 a 10. |
| Control de auditoría | `lib/ads/audit-rules.ts` (`ctlConversions`), `audit-store.ts` | Acción principal de lead con recuento «todas» → «mal»: «cuenta cada envío del mismo clic: en leads debe ser una», con el arreglo («Recuento: Una») y `data.many`. |
| Estado de Smart Bidding | `lib/ads/bidding-status.ts` (nuevo) | `biddingKind` (aprendiendo / limitada por datos, inventario o baja prioridad / mal configurada), `biddingStatusText` (texto para el equipo, sin el código de Google), `summarizeBidding` (último estado, desde cuándo, días aprendiendo) y `pujObservations` (las tres observaciones PUJ-01 del catálogo). El diagnóstico (`observe` y `smartBiddingCheck`) usa ahora estas funciones: misma lógica en los dos sitios. |
| `applyBiddingContext` | `finding-rules.ts`, llamada desde `runRule` | Después de cada regla: rebaja y explica (abajo). `currentBidding` toma el último estado si es de los 3 últimos días (`BIDDING_FRESH_DAYS`). |
| Foto de la cuenta | `lib/ads/findings-store.ts` | `AccountInput.bidding` (estado por campaña y día desde `ads_campaign_status_daily`) y `ActionIn.countingType`. |

**Dos niveles, como D1.** Mismo hallazgo 12 `medicion_rota`, una causa por acción (`medicion:<cuenta>:<acción>:inflada`) o
de la cuenta (`medicion:<cuenta>:cuenta:inflada`), y `data.branch = 'inflada'` (la de cero lleva ahora `branch: 'cero'`).
*Alarma*: p < `medicionAlfa` (0,1 %) y tasa ≥ 2 veces la de 8 semanas; confianza alta; título «Medición inflada: … cuenta
N veces más conversiones por clic…». *Sospecha*: p < `medicionAlfaSospecha` (2 %), la misma tasa y al menos una segunda
señal; confianza media; título «Posible medición inflada». Sin segunda señal, solo al motivo y la causa queda en
`uncheckedCauses` (un hallazgo vivo no se resuelve a ciegas). Exigir el doble de tasa además de la p evita llamar «inflada»
a una mejora real con mucho volumen (una landing nueva que convierte un 70 % más es muy improbable por azar, pero no es un
error de medición).

**G3: qué rebaja.** Con la puja aprendiendo, limitada (las del catálogo PUJ-01) o mal configurada:
- de campaña: la «desbocada» (4) de esa campaña (la parada no: es un cero duro, revisor) → confianza «media» y una línea «Smart Bidding de «X»: aprendiendo
  tras un cambio de presupuesto desde el … (n días); mientras aprende, el volumen y el gasto se mueven más de lo normal sin
  que nada esté roto. Por eso la confianza de este aviso baja a media.»;
- de cuenta: medición (12), llamadas (7) y ritmo (8) bajan si esas campañas llevan al menos la mitad de los clics de 7 días
  (`BIDDING_ACCOUNT_SHARE`); con un 10-50 % solo se menciona (`BIDDING_MENTION_SHARE`);
- excepción: una medición rota con la puja aprendiendo porque cambiaron las conversiones que persigue
  (`LEARNING_CONVERSION_*`) no baja: ese cambio es un cambio de medición y la refuerza (se dice).
No cambian título, gravedad ni canal (la interrupción de una campaña parada sigue saliendo). `data.bidding`,
`data.biddingShare` y `data.biddingLowered` quedan en la evidencia. No entran el lanzamiento (14: una campaña nueva siempre
está «aprendiendo» y la regla ya lo sabe), el rechazo, la página caída ni la caída de leads (13: el diagnóstico ya pesa
Smart Bidding como causa con su fecha).

**Modo simulado.** Reformas (`9990000004`): desde hace 7 días el formulario cuenta 3 veces cada envío (`inflatedForm`) y la
acción cuenta «todas»; al CRM llegan los de verdad. Se eligió Reformas porque es la única cuenta cuyos escenarios no
dependen de sus conversiones (PMax parada, CPC del 17 ago, CRM caído); Clínica (llamadas a cero va justo de margen),
Abogados (la caída por la bajada de presupuesto del diagnóstico) y Academia (cierre) se habrían roto. Como el CRM de
Reformas está caído (hallazgo 5, que manda sobre el 12), en la pasada completa la medición inflada queda como evidencia del
5; la prueba pura (`tests/ads-medicion-puja.test.ts`) arma la foto con las respuestas del simulado y comprueba que salta en
Reformas, con `recuento_todas` y `crm`, y que no salta en ninguna otra cuenta simulada, con y sin CRM.

**Protocolo de decisión (resumido).** Puntos de vista: estadístico (la cola superior de la misma distribución, coherente
con D1; aproximación de la suma de 7 días que nunca es más agresiva que la exacta), gestor de Ads (lo que más se ve en
cuentas heredadas es el recuento «todas» y la doble etiqueta; con la puja aprendiendo, un parte de «campaña desbocada» con
confianza alta hace perder la confianza en la herramienta) y producto (sin hallazgos nuevos, sin ruido: sospecha solo con
segunda señal; el CRM manda sobre Google). Alternativas D9: (a) solo el control de auditoría (descartada: la auditoría es
puntual y la doble etiqueta aparece en cualquier momento); (b) comparar `all_conversions` con `conversions` (descartada
como regla: la diferencia mezcla vistas y otras acciones y no indica recuento de más; queda como pendiente de evidencia);
(c) ventana desde el cambio de tasa en vez de 7 días fijos (descartada: más compleja y con más pruebas múltiples); (d) la
elegida. Alternativas G3: (a) solo un chip en la ficha (no cambia la lectura del hallazgo); (b) silenciar los hallazgos
mientras aprende (descartada: una campaña parada de verdad también puede estar aprendiendo; bajar la confianza y decirlo es
honesto, callar no); (c) rebajar todo lo de la cuenta en cuanto una campaña aprende (descartada: una campaña pequeña no
debe cambiar la lectura de la cuenta; de ahí el 50 % de los clics); (d) la elegida. Sin auditoría Opus aparte: código puro,
sin migración ni efectos fuera; lo revisa el revisor de código.

**Sin verificar.** Nada calibrado con cuentas reales: el doble de tasa, el 70 % del CRM, el 50 % de los clics y los 3 días de
frescura son valores de partida razonados. Que `campaign.bidding_strategy_system_status` llegue con esos nombres en la v26
está sin comprobar contra Google (la sonda D2 lo dirá con la primera cuenta real). Pendientes: el chip de estado de puja
junto a cada campaña en la ficha y en Cartera (G3 a) y el elemento de planificación PUJ-01 (G3 b); la evidencia de
`all_conversions` frente a `conversions` (D9 punto 3, segunda mitad).

**Arreglos del revisor de código (29 nov).** (1) La base de 8 semanas va justo antes de la ventana: una inflación que dura
entra en ella y a unas dos semanas la tasa cae por debajo del doble; el hallazgo se habría resuelto solo. Ahora, si la
acción sigue contando «todas», o si frente a una base 4 semanas más antigua sigue siendo una subida rara, la causa queda en
`uncheckedCauses` (no se emite nada nuevo, pero el vivo no se resuelve a ciegas); 7 días sin clics, también. (2) Los
consumidores de `medicion_rota` daban por hecho la rama de cero: `lib/ads/medicion-rama.ts` (`isInflatedMeasurement`, sin
importaciones porque lo usan los textos del navegador) da a la inflada su texto en el aviso al cliente («se están contando
contactos de más»), en «qué hemos visto fuera de los anuncios» del informe, la deja fuera de la explicación de una caída de
leads y de los hechos del diagnóstico; la línea del informe mensual pasa a «las cifras no son del todo fiables» (vale para
las dos). El lote de términos sigue bloqueando las propuestas estadísticas con cualquier medición rota, también la inflada:
es lo prudente (las conversiones no son fiables). (3) G3: la parada no se rebaja; una medición rota con la puja limitada por
datos tampoco (sería circular: la puja se limita porque se cayeron las conversiones); un día sin estado guardado no borra el
aprendizaje de los anteriores; las categorías de llamada salen del control «cuenta todas» (su recuento por defecto en
Google está sin comprobar). Queda anotado: el «sube de verdad según el CRM» compara con todos los leads de Google del CRM,
que en una conexión real podrían incluir llamadas (en el simulado son solo formularios); y la alarma, como la de D1, es
estadística sin segunda señal: un cambio de oferta que duplique la tasa de conversión de verdad avisaría con confianza alta
si no hay CRM que lo confirme.

## Mejora D7 y D8: el lote de términos no bloquea lo que vende y ve la cola larga (revisión del 29 nov, P1)

**Problema.** D7: el léxico proponía como negativa de frase, con riesgo R1 (aplicable con un clic), palabras que en
captación local son intención de compra («presupuesto gratis», «primera consulta gratuita»), que para ciertos sectores son
el servicio («salario» para un laboralista, «casero» para un abogado o una inmobiliaria, «segunda mano» para un
concesionario), calles con nombre de ciudad («calle Valencia») y, por n-grama, «precio» u «opiniones». Una conversión
fraccionada (0,08, atribución basada en datos) blindaba un término y frenaba frases útiles. D8: el juez solo veía términos
con gasto ≥ 0,25 × CPL; la cola larga (1-3 clics), que es donde está el gasto ajeno, no se proponía nunca, y lo que el juez
veía iba siempre en exacta (vuelve con otra redacción).

**Qué cambia (código, `lib/ads/term-rules.ts`):**
- `freeIsPurchaseIntent`: «gratis/gratuito» a 3 palabras o menos de presupuesto, consulta, visita, valoración, diagnóstico,
  estudio, revisión, desplazamiento, envío, prueba, sesión, clase, tasación o medición no cuenta como «gratis».
- `LEXICON_OFF` + `lexiconSector` (amplía `regulatedSector` de plan-rules, sin importarlo para no crear un ciclo): legal y
  asesoría sin «sueldo», «salario», «casero», «casera»; inmobiliaria sin «casero», «casera»; motor sin «segunda mano».
- `placeCounts`: un lugar no cuenta si la palabra anterior (saltando «de», «la»…) es una vía o sitio (calle, avenida,
  plaza, paseo, puerta, metro…); seis topónimos ambiguos (León, Santander, Ibiza, Jerez, Torrent, Dos Hermanas) solo cuentan
  con preposición delante. Se hace en el llamador, no en `placesIn` (audit-rules), para no cambiar la auditoría en esta tanda.
- `PURCHASE_INTENT`: precio, presupuesto, opiniones, tarifa, barato, urgente, cita, teléfono, servicio… nunca son
  fragmento de n-grama ni de frase del juez.
- `MIN_REAL_CONVERSION = 0,5` en la protección (intocables), en la regla de intención («dudoso»), en el juez, en la
  estadística y en los n-gramas. Lo que toca un término con 0 < conversiones < 0,5 se propone, pero con riesgo **R2**.
- Juez: `judgeEligible` admite ≥ 1 clic; `terminosJuezGastoMin` pasa a 0 por defecto. `lowSimilarityCut` (percentil 10 de la
  similitud de la cuenta, con 20 valores o más) ordena primero lo muy poco parecido a los servicios; dentro, por gasto; el
  tope de 200 por lote y la caché siguen igual.
- Frase del juez (D8.2): si 3 o más términos ajenos comparten un n-grama de 1-2 palabras «puro» (todo término de la cuenta
  que lo contiene es ajeno o ya va como negativa; ni servicio, ni marca, ni zona, ni intención de compra), una frase R2 con
  todos como evidencia; si choca, exactas como antes.

**Paquete C: nada nuevo se aplica con un clic.** R2 = se revisa y se pega a mano: `checkApplyRequest` rechaza toda R2 en el
servidor y la pantalla la saca del botón y lo explica. Son R2: las frases de «gratis» o «curso» con menos de 3 términos
distintos o con un servicio en alguno; las frases de regla que también bloquearían un término de la cuenta que no parece
ajeno; las exactas del juez de la cola larga (< 0,25 × CPL, o < 3 clics sin CPL: el umbral de antes de D8); las frases del
juez; lo que toca una conversión fraccionada; y los n-gramas (que ya eran R2 y hasta ahora sí se podían aplicar con un clic:
esto **reduce** lo que se aplica con un clic).

**Decisiones tomadas (protocolo de decisión, versión corta: todo es código reversible).**
1. *Fragmento culpable con código, no con la IA* (Fable pedía pedírselo al juez). Puntos de vista: coste (pedirlo añade
   tokens de salida en cada término), datos (la caché `ads_term_judgments` no tiene dónde guardarlo sin una migración de
   esquema, que esta tanda no tiene), dominio (lo que de verdad importa es que la frase no bloquee nada bueno). Alternativas:
   (a) pedirlo a la IA y guardarlo codificado en `reason`: frágil; (b) columna nueva: migración de esquema; (c) n-gramas
   sobre lo que el juez ya llama ajeno, con la condición de «pureza»: cero coste, comprobable, determinista. Elegida (c). Lo
   que se pierde: el juez podría señalar un fragmento que solo aparece en 1-2 términos; con 3 como mínimo da igual.
2. *R2 fuera del clic* (también los n-gramas, que hoy se podían aplicar). Coherente con lo que Fable define como R2 y con
   «solo reducir»; Eury los pega desde la lista. Si Enric quiere la cola larga del juez con un clic, es un cambio de una
   línea (`JUDGE_ONE_CLICK_MIN_CPL_X`).
3. *Prompt v2* (migración de datos 0094, solo si sigue en la v1): dice expresamente que pedir presupuesto o consulta gratis
   es intención de compra, que reclamar un salario es servicio para un abogado, y lo de «casero» y las calles. El examen
   lleva 12 términos nuevos (2 fichas), 7 de ellos críticos. Sin cambio de modelo (Haiku 5.5).

**Coste (D8.4) [supuesto, por medir en el primer lote real].** Un lote de 25 términos ≈ 1.500 tokens de entrada y 1.300 de
salida: unos 0,009 $ con el precio de reserva que anota la herramienta (1 $ / 5 $ por millón). 200 términos = 8 llamadas ≈
0,07 $ por cuenta y lote, y solo la primera vez: la caché de 90 días evita repetir. 25 cuentas × 4 lotes al mes, todo
nuevo, ≈ 7 $; en régimen, mucho menos. El tope mensual de IA de Ads se comprueba antes de cada llamada como hasta ahora, y
el lote enseña ya lo gastado por el juez («… $ de IA»).

## Tanda 2: correcciones de la revisión experta

Revisión de Fable de la tanda 2 (29 nov 2026): seis bloqueantes (B1-B6) y tres ajustes del revisor de código, hechos antes
de desplegar. Lo que la revisión manda a la tanda 3 (festivos precargados, guardas extra de la parada, días de servicio en
la desbocada del mes, G3 solo con «aprendiendo» y el juez con la medición inflada) **no** está aquí. Ningún umbral está
calibrado todavía: los decide la repetición de 90 días (N1).

**B1 · D10, ritmo del mes: forma de 4 semanas, nivel de los últimos 7 días.** La proyección por día de la semana usaba el
nivel de gasto de 28 días: tras bajar el presupuesto el día 1 proyectaba con el gasto de antes y pedía bajarlo otra vez.
Ahora `weekdaySpend` devuelve también la forma (gasto de cada día de la semana ÷ la media de los 7) y solo cuenta desde el
primer día con gasto de la ventana (una cuenta nueva no arrastra ceros). `monthPace` toma el nivel de los 7 últimos días
completos: nivel = Σ coste ÷ Σ forma de su día de la semana; resto del mes = Σ forma × nivel. Si en esos 7 días cambió el
importe de un presupuesto activo (`accountBudgetChangeDays`, sobre `budgetChangeDays`), solo cuentan los días posteriores;
con menos de 3, el ritmo queda «sin comprobar» (`pending`, con el motivo, y `uncheckedCauses` con la causa `ritmo:` para no
resolver a ciegas un aviso vivo). El agotado sigue mirándose. Cartera carga los cambios de presupuesto de 9 días
(`budgetChangesByAccount`) y marca «presupuesto recién cambiado». El historial de cambios del motor pasa de 30 a 32 días
(la desbocada del mes del día 31). Pruebas con valores a mano: bajada de 50 a 35 el día 1 (proyección 1.072,70 frente a
1.050, no avisa), subida con acuerdo (1.461,29 frente a 1.500, no avisa «por debajo»), cuenta con 10 días de gasto (630
frente a 450, avisa; antes ~418, falso negativo) y cambio hace 1 día (sin comprobar; con 3 días detrás ya se mira).

**B2 · D9, medición inflada.** Umbral nuevo `medicionInfladaRatioSenal` = 1,5 (límites 1,2-10): con segunda señal basta
1,5 veces la tasa, sin ella se siguen pidiendo 2. Las señales se calculan antes del filtro, también en `keepAlive`. La
alarma sin segunda señal ya no afirma «inflada»: título «Conversiones muy por encima de lo normal: comprueba que no se
cuentan de más», confianza media, nivel `alarma_sola` (el diagnóstico la trata como no firme) y sin la frase de Smart
Bidding. «Medición inflada» a secas solo con alarma y una señal que lo prueba (recuento «todas», más conversiones que
clics o el CRM); con un cambio de acción como única señal, «Posible medición inflada». El CRM se compara con la suma de
todas las acciones principales sin llamada de la ventana (`obsAll`), no con las de una sola: formulario con 30 contadas y
otra acción con 14, CRM con 25 → 25 < 0,7 × 44 = 30,8 → señal «crm» (antes 25 ≥ 21 y callaba).

**B3 y B4 · D8, cola del juez.** `judgeOrder` da la cola entera por prioridad (poco parecidos con media plaza, luego por
gasto) hasta `JUDGE_SELECT_MAX` = 2.000 para la consulta de caché; `judgeTerms` recibe `maxNew` y una semilla. `judgeQueue`
quita lo que ya tiene veredicto en caché, se queda con `maxNew` (200) preguntas nuevas y las mezcla con una huella estable
(FNV-1a de 32 bits con el remate de MurmurHash3; sin el remate, términos que solo difieren en la última letra caían juntos)
de `cuenta|día`: mismo lote, mismo orden (caché y pruebas estables), y cada día otro reparto. Con 100 poco parecidos y 100
de gasto, los lotes de 25 llevan 9, 11, 13, 16, 14, 12, 12 y 13 de los primeros (antes, 25, 25, 25, 25 y luego 0), así que
la guarda de lote anómalo (> 60 % «ajeno») ya no anula los primeros lotes por construcción. En simulado se «preguntan» los
`maxNew` primeros, como en real el primer lote. El lote dice «quedan N términos de la cola por juzgar: entran en el
siguiente lote» (N = buscados − con veredicto). **Medir en el primer lote real** cuántos lotes caen en «lote anómalo»: si
pasa de 1 de cada 10, subir la guarda a 0,75 con un mínimo de 2 «relacionado».

**B5 · D7, «gratis» sola nunca con un clic.** La frase cuyo fragmento es «gratis/gratuito» sola va siempre R2, aunque tenga
3 términos sin servicio: bloquearía también «presupuesto gratis fontanero», que aún no ha aparecido y que `conflict()` y la
comprobación de términos buenos no pueden ver. Las exactas de cada término siguen como estaban. `FREE_IS_INTENT` suma
`cita`, `citas`, `instalacion`, `asesoramiento` e `informacion`. «curso» con 3 términos sin servicio sigue R1.

**B6 · D3, desbocada del día por el exceso.** `desbocadaDiaFactor` pasa de 2 a 2,1 (margen del 5 % por clics que llegan
tarde al informe; sin verificar con una cuenta real) e interrumpe solo si el exceso sobre ese umbral (gasto − 2,1 ×
presupuesto) llega a 3 × el suelo (15 €). Con 10 €/día: 20,40 € nada; 22 € parte; 40 € interrupción. La exposición sigue
siendo lo que pasa del doble (lo que Google abona).

**Revisor de código · G3.** `applyBiddingContext` rebaja solo la desbocada del latido (`desbocada:`). La del día y la del mes
(`desbocadadia:`, `desbocadames:`) y el presupuesto agotado (`agotado:`, de cualquier ámbito) comparan con el presupuesto:
mencionan el estado de la puja y dicen que no los hace menos ciertos, sin bajar la confianza. La prueba usaba la causa vieja
`desbocada3d`; ahora prueba `desbocada` y las tres excluidas.

**Decisiones tomadas por su cuenta (reversibles, todo código).**
1. Alarma con un cambio de acción como única señal: título «Posible medición inflada», pero confianza alta (es alarma con
   señal). Fable solo pedía rebajar la alarma sin señal.
2. El «agotado» y la desbocada del día y del mes no se rebajan, pero sí se menciona el estado de la puja (no se calla).
3. Huella con remate fmix32 en vez de FNV a secas: la propuesta de Fable (FNV) no mezclaba lo bastante con términos
   parecidos (lo vio la prueba: un lote salía con 25 de 25).
4. Cartera carga los cambios de presupuesto para que su previsión coincida con la regla (consulta pequeña: 9 días,
   solo `CAMPAIGN_BUDGET`).

## Mejora R1 R2 R3 R5 R7 R8 N4 · Lote 3A «Cupo y descarga» (29 nov 2026)

Origen: `docs/ads/PLAN-HASTA-CUENTA-REAL.md` §1 (R1-R8) y §2.1 (N4). Requisito duro para conectar la primera cuenta real.
Objetivo: con 25 cuentas y el cupo del nivel Explorer (2.880 operaciones al día **[supuesto]**), la vigilancia de la mañana
nunca se queda ciega.

**Clases de cupo (R1, `lib/ads/quota.ts`).** Cada consulta lleva clase y tipo de trabajo. Techos sobre el tope propio:
fondo 60 % (histórico antiguo, sonda, «Repetir» de auditoría y «Rehacer» de planificación), diaria 85 % (estructura,
auditoría, términos, señales, planificación, diagnóstico, repaso, histórico de 180 días), vigilancia 100 % (latido,
métricas, cambios, lista de cuentas, lecturas de la escritura). El tipo se deduce de la clave de la consulta, así que
auditoría, términos, señales, planificación, diagnóstico y escritura no cambian su código; el histórico, el repaso y la
sonda lo dicen ellos. Las lecturas de la escritura son vigilancia: con la reserva de la pausa de emergencia
(`budget × 1,1 + 50`) su techo sigue siendo el de antes.

**Admisión atómica y rechazos que no cuentan (R8, `store.admitUsage`).** Un `INSERT … ON CONFLICT DO UPDATE … WHERE
operations < techo AND by_kind[clase][tipo] < tope_del_tipo RETURNING`: suma al total y a `by_kind` solo si cabe. Sin
fila devuelta, `cupo_propio` (el mensaje dice si fue el techo de la clase o el tope del tipo) y la operación se anota en
`by_kind.aplazadas`. Migración **0095** (aditiva): `ads_api_usage.by_kind jsonb NOT NULL DEFAULT '{}'`. Las escrituras
siguen sumando por su vía (`bumpUsageBy`): en Ajustes salen como «Escrituras y sin clase».

**Calendario (R1.4 y R2).** Métricas en tres pasadas por reloj de Madrid (06:30, 13:00 y 19:00; `dueMetricSlot`, solo la
última vencida si el servidor estuvo parado); la programación periódica de `ads.sincronizar` se apaga «por el sistema».
Con la noche de 11,5 h, la fuente «métricas» se da por atrasada a las 16 h (`expectedEveryMinutes` 480). Auditoría,
términos, señales, planificación y repaso tienen su primera ejecución en las 3 horas que siguen al reinicio del cupo
(medianoche del Pacífico + 15 min, con su desfase estable por cuenta), y la auditoría que encola el fin del histórico,
también. Con la credencial real, las cuentas nuevas llegan **sin seguir**; al activar una, Ajustes avisa del coste
estimado (régimen + primer día) y de lo que queda hoy. Una cuenta real que vuelve a estar activa tampoco se sigue sola.

**Histórico en dos fases (R2.2).** Los tramos cuyo final está en los últimos 180 días (más los 10 de las métricas) van
como «diaria»; los demás, como «fondo» con `historyOpsPerDay` (300 de partida, `ads_settings.state`, editable en Ajustes
de 30 a 5.000). El cursor solo avanza con el tramo entero: un tramo cortado se repite entero y, como todo es «guardar
encima», sin duplicar filas.

**Tiempo máximo por petición (R3).** `requestSignal(señal, ms)` = `AbortSignal.any([señal, timeout])` en el token (20 s),
la consulta (120 s) y la escritura (60 s).

**Repaso de conversiones tardías (R5).** Trabajo `ads.repaso` cada 7 días por cuenta: `pullRange` de −45 a −11 y, si no se
hizo este mes, de −90 a −46 (3 operaciones por tramo, «diaria»). Antes y después suma conversiones y coste guardados del
tramo y lo deja en el cursor de «métricas» (`repaso`), sin tocar la salud de la fuente. Decisión: el cursor de «métricas»
en vez de una fuente nueva, porque `ads_sync_state.source` tiene un CHECK con la lista cerrada y ampliarlo exige quitarlo y
volverlo a poner (línea roja de migraciones destructivas).

**Respaldo mínimo de las consultas críticas (R7).** `campaign_daily`, `conversion_daily` y `campaign_hourly` tienen variante
`min` (coste, impresiones, clics y conversiones). `criticalRows` prueba la completa y solo con «campo no reconocido» pasa
a la mínima; lo que no trae queda en null (= «sin dato», nunca 0). Se anota en `ads_settings.state.minimalQueries`
(clave → día del Pacífico) y en el cursor de la fuente de la cuenta (`minimal_<clave>`); el resto del día se pide primero
la mínima (no se gasta una operación por pasada) y al día siguiente se vuelve a probar la completa. Ajustes lo enseña.
Cero operaciones de más cuando todo va bien. **[supuesto]** Que los nombres de la mínima existan en v26: son los mismos de
la completa, que ya prueba la sonda.

**Sonda como trabajo propio (N4).** `ads.sonda` (600 s, un intento, «fondo»). «Descubrir» y el botón la encolan (clave
única: nunca dos a la vez). Guarda el progreso cada 10 consultas y, si la anterior quedó a medias (tiempo o cupo) con la
misma versión, modo y cuentas en las últimas 24 h, sigue desde ahí. Dos cuentas: la de más gasto en Búsqueda (o la
elegida) y la de más gasto en PMax; la segunda solo repite lo que pasó sin filas. La tabla distingue «pasa con datos» de
«pasa, sin filas: lectura sin probar». Sin gasto todavía (conexión recién hecha) va con una sola cuenta.

**Consumo estimado [estimación, no medido].** Régimen por cuenta y día: 67 operaciones (estructura 14, métricas 15,
cambios 5, latido 16, auditoría 7, términos 4, señales 2, planificación 3, repaso 1). Primer día: +23 (histórico de 180
días, primera auditoría y planificación) y unas 33 de histórico antiguo aplazable con 37 meses. 25 cuentas en régimen ≈
1.675 (67 % de 2.500). El primer día con las 25 sigue sin caber entero (plan R2): ahora lo que no cabe es lo aplazable.

**Pruebas (`tests/ads-cupo.test.ts`).** Primer día simulado con 25 cuentas: ninguna consulta de vigilancia rechazada,
tampoco la mañana siguiente; el histórico antiguo para en 300 y un bucle de 400 reintentos de noche se corta entero; el
desglose cuadra con el total. Corte a mitad del histórico y reanudación: las filas guardadas son exactamente las del
simulador para el tramo y cada día tiene una sola cobertura. Sonda cortada por el cupo que sigue sin repetir. Cambio de
hora: medianoche del Pacífico a las 09:00 o a las 08:00 de Madrid según la semana, día de 23 h, y las tres pasadas de
métricas una vez al día también los domingos del cambio.

**Fuera de este lote.** R4 (núcleo, pendiente de Enric), R6 (lote 3B), R9-R12.

## Mejora A1 A2 A3 A6 G8 A7 A9 R6 · «Avisos que llegan bien» (tanda 3B, 29 nov 2026)

Fuente: `docs/ads/PLAN-HASTA-CUENTA-REAL.md` §2.2 y R6. Sin migración: se usan las columnas que ya existían y
`ads_settings.state` (`avisosParteVacio`, `avisosCiegas`, `avisosCiegasDia`, `avisosRedescubrir`).

- **A2 · hecho por hallazgo, no por tipo.** `isFactFinding` (`avisos-rules.ts`): tipo 1, 2 o 3, o del 4 solo la parada
  de ayer con cero impresiones de verdad (`parada:` con `data.branch = 'dia'` y `yesterday = 0`), y siempre canal
  «interrupción» y confianza alta. `isUrgentFinding` suma el lanzamiento (14) con canal y confianza iguales. La tarea
  automática solo para los hechos: `taskDecision` y `autoBlockedReason` reciben canal, confianza, causa y evidencia; lo que
  no es interrupción de confianza alta pasa por aprobación con «no es un aviso urgente» (festivo, `desbocadadia` al parte,
  `desbocadames`). La matriz pasa el 14 a «estadísticos». `finding-rules.ts` no se toca.
- **A1 · tope.** `interruptionPlan`: lo urgente sale solo y no cuenta; el resto se ordena por gravedad, exposición y
  antigüedad; lo que pasa del tope sale junto como mucho cada 2 horas por persona (`lastGroupedAt`). Lo retenido no se marca
  (`notifyState` sigue vacío) y vuelve en la pasada siguiente; lo ya entregado a una persona no se replanifica
  (`deliveredSet`). El contador de hoy excluye los urgentes al contar (sin columna nueva).
- **A6 · correo.** `mailPlan`: lo urgente en su correo; el resto, juntos, como mucho cada 15 minutos por persona; pasados 6
  correos agrupados en el día, cada 2 horas. Los reintentos de un correo agrupado van juntos.
- **G8 · causa común.** `evaluateCommonCause` (`findings.ts`, al final de `evaluateAll` y en cada pasada de avisos): si
  `max(3, 20 %)` de las cuentas seguidas abren «sin impresiones», «parada» o «medición rota» en 6 horas, un hallazgo de
  agencia `comun:<tipo>` (confianza media) y los individuales quedan como evidencia (`commonCause`) sin interrumpir. Se
  cierra solo con `applyRuleResults` cuando baja del umbral. Lo que puede ser común espera 10 minutos antes de avisar.
- **A3 · dónde ir.** Cada aviso lleva la cuenta con su número (`123-456-7890`), el enlace a `/dashboard/ads/hallazgos/<id>`
  (con `BASE_URL`) y, por Telegram, «✅ Ya está / 🙋 Lo hago yo / ⏰ Mañana» (`x:ads:r:<h|y|m>:<id>`). El botón responde con
  el usuario de quien pulsa: el núcleo pasa ahora `clickupUserId` en `ModuleCallbackInput` (aditivo) y Ads exige un
  usuario enlazado con permiso `edit`. Al responder por cualquier vía, `respondToFinding` cierra los avisos de Telegram de
  ese hallazgo (`closeNotice`).
- **A7 · tarea con contexto.** `taskDescription`: cuenta y número, campaña, enlace al hallazgo, «Lo que ve la herramienta» y
  «Qué hacer» (las líneas en imperativo de la regla). Enlace profundo a Google Ads: pendiente de G4. Si los datos resuelven
  el hallazgo con la tarea abierta, `noteResolvedTasks` deja un comentario una vez por la bandeja de salida de Operaciones
  (contrato nuevo y aditivo `WorkSource.commentTask`); nunca cierra la tarea.
- **A9.** La pantalla «Avisos y tareas» lista las cuentas sin gestor de Google Ads (sin cliente o sin responsable del
  servicio) con enlace a la ficha.
- **R6.** (a) El parte del dueño sale siempre, con la línea «Comprobadas X de Y cuentas · datos completos hasta ayer · cupo»
  y «Hoy no hay nada que decidir»; las personas, solo si se marca «También sin nada que decidir». (b) «Nuestra fuente sin
  datos» y el parte del dueño salen también en modo sombra, solo al dueño (el técnico, por el bot de Sistema), en horario.
  (c) Salud da «crítico» con media cartera sin comprobar o con un error de credencial, permiso o token, y ante ese error se
  encola «descubrir» como mucho una vez por hora. (d) Los lunes, el parte del dueño dice cuántas reglas llevan más de 7 días
  sin poder comprobarse y en cuántas cuentas.
- **Encaje de A4 y A5 (esperan a Enric):** la guardia fuera de horario y el escalado se apoyan en `isFactFinding` (qué es
  urgente), en `ads_alert_deliveries` (quién lo recibió y cuándo) y en los botones de respuesta (primera respuesta), sin
  rehacer nada de esto.

## Mejora tanda 3 (encender): festivos, guardas de la parada, desbocada por días de servicio, G3 y M7

Lo que `docs/ads/REVISION-FABLE-TANDA2.md` manda hacer «antes de encender cada aviso en una cuenta real» (§4, puntos 1-6;
D4, D3 y G3 del §2), salvo D9-2 y D9-3 (otro desarrollador). Sin migración.

**Festivos (D4-1).** `lib/ads/festivos-es.ts`: nacionales y autonómicos de 2026 y 2027 copiados de los anexos del BOE
(resoluciones de la Dirección General de Trabajo de 17 oct 2025 y 8 oct 2026), con un festivo por fila y dónde lo es.
Comunidad (`guessRegion`): local principal de la ficha (código postal → provincia → comunidad; si no, región o ciudad
escritas), si no todos los locales cuando coinciden, si no las ubicaciones positivas de las campañas (`objetivos_geo`
de la auditoría, `canonical_name` de Google). Sin comunidad: solo los nacionales (los 19 territorios), y el título del
festivo dice por qué. `calendarFor` los suma como `festivo` de ámbito agencia; un día ya cubierto por un festivo apuntado
(cuenta, agencia o núcleo) no se duplica: lo apuntado manda. Las cuentas simuladas no los llevan. No están: fiestas
insulares de Canarias, Arán y locales. El 15 ago 2027 (domingo) se incluye aunque el BOE no lo liste.

**Guardas de la parada.**
- D4-3: `stoppedWindow` alarga el tramo mientras alguna semana de referencia esté a cero en él; si al tope sigue,
  `refZero` y ni la regla 1 ni la 4 afirman (la causa queda en `uncheckedCauses`). En la diaria, un cero ayer con alguna
  semana de referencia también a cero ese día, lo mismo.
- D4-2: `monthLimitReached`: gasto del mes del presupuesto (compartido entero; hasta ayer en la diaria, más lo de hoy del
  latido en la horaria) ≥ `paradaLimiteMesPct` (0,97, editable) × 30,4 × diario → nota, no parada. Con días sin cubrir la
  suma es un mínimo (si no llega, no se presume).
- D4-4: `recentOwnChange`: cambio de la agencia o de su herramienta en la campaña o su presupuesto (CAMPAIGN,
  CAMPAIGN_BUDGET, BIDDING_STRATEGY, AD_GROUP, AD_GROUP_CRITERION; campos de importe, puja, objetivo o estado) el día
  evaluado o los 2 anteriores → parte, gravedad y confianza media, y lo cita. En las dos ramas de la parada.

**Desbocada del mes (D3 b).** `serviceDaysOfMonth`: permitido = 30,4 × diario × días de servicio transcurridos ÷ días de
servicio del mes, según la programación semanal de las campañas del presupuesto (sin programación sale lo de antes).

**G3.** Solo rebaja «aprendiendo» con ≤ 21 días seguidos (`biddingLowers`); de cuenta, con la parte de clics de esas
campañas. Limitada, mal configurada y > 21 días: se mencionan, con su motivo, sin rebajar. `ritmo_gasto` pasa a
«aritmética de presupuesto»: se menciona y no se rebaja.

**M7.** `measurementGateOf` (lib/ads/terms.ts): rama inflada → estadística apagada, juez encendido; rama cero o las dos →
ambos apagados. El resumen del lote guarda `measurement` y la pantalla dice la rama.

**Decisiones** (protocolo abreviado: datos y reglas puras, fáciles de deshacer; sin auditoría Opus aparte):
1. Festivos como datos del módulo y no tabla del núcleo: si otro módulo los necesita, se mueven al núcleo (pendiente).
2. Comunidad por código postal antes que por texto (es inequívoco); con locales en varias comunidades sin principal, solo
   nacionales (cargar los de una sola sería inventar).
3. Cuentas simuladas sin festivos reales: sus escenarios dependen de «hoy».
4. «Cambio propio» = agencia o herramienta, como pide D4-4; el cambio del cliente o de Google sigue interrumpiendo (y ya
   sale en «cambio ajeno»).
5. Días de servicio solo por la programación semanal, no por fechas de inicio y fin (cómo reparte Google el límite de un
   mes empezado a medias no está comprobado).

## Mejora N1, N2, N3, N5, D9-2 y D9-3: calibración y medición (tanda 3, lote 3C)

Plan: `docs/ads/PLAN-HASTA-CUENTA-REAL.md` §2.1 (N1, N2, N3, N5) y `docs/ads/REVISION-FABLE-TANDA2.md` (D9-2, D9-3).

**N1 · Repetición de 90 días (`lib/ads/replay.ts`).** Es la puerta de salida antes de encender los avisos con cuentas
reales. Para cada cuenta seguida del modo actual se carga una vez la foto con todo el histórico (90 días + 130 de base,
historial de cambios desde 32 días antes, CRM, llamadas, cierres y festivos) y, para cada día X de los últimos 90,
`inputAt(h, X)` construye la foto «como si hoy fuera X»: solo los días anteriores a X (130 de base), los cambios de los 32
días previos, el estado de cada campaña de entonces (si el historial guardado tiene un cambio de estado posterior, lo
contrario de lo que dejó el primero), los presupuestos que cambiaron de importe después de X sin importe (ese día no se
mira su gasto), el CRM y las llamadas hasta X−1, y sin lo que es en vivo (dato horario, políticas, comprobaciones de la
página; la etiqueta y el formulario con lo último guardado, «a fecha de» X). Las fuentes se dan por sanas: se repiten
las reglas, no las descargas; la cobertura de días sigue mandando. Se pasan las reglas de `allRuleDefs` que se pueden
repetir (4 solo diaria, 5, 6, 7, 8, 11, 12, 14) con la misma precedencia, y se cuenta como `applyRuleResults`: un
hallazgo cuenta una vez al aparecer, sigue vivo mientras su regla lo vea o no pueda comprobarlo, y se cierra con un
resultado firme que ya no lo ve (sin descartes ni silencios: se mide la regla, no al gestor). Por regla y cuenta: días
comprobados y sin comprobar, días con el aviso abierto, veces (por canal y por rama · nivel) y los 3 últimos ejemplos.
No se pueden repetir 1, 2, 3, 9, 10, 13 y 15 (se dice por qué en pantalla).

Un día en que la regla 12 entera dice «bien, pero sin datos para afirmar» cuenta como «sin comprobar», no como
comprobado (revisor). Sin las reglas que no se repiten (página caída, cuenta que no sirve, fuente sin datos) no hay
quien tape a las demás: las cifras son un techo, y la pantalla lo dice. Las marcas usan un id corto (huella de causa y
día), solo de ejemplos guardados, con tope de 150; los títulos van recortados a 140 caracteres para que el estado (se
lee a menudo) no crezca.

Veredicto por regla (`ruleVerdict`): «sin datos» con menos de 28 días-cuenta comprobados; «demasiado ruidosa» con ≥ 1
interrupción por cuenta y mes, ≥ 1 aviso del parte por cuenta y semana, o la mayoría de los ejemplos marcados como falsos
(al menos 2); si no, «lista para encender» (y, si no saltó nunca, lo dice: no hay prueba de que detecte). Carga por
cuenta (`accountLoad`): objetivo del plan, < 1 interrupción al mes y < 4 avisos del parte a la semana.

Guardado en `ads_settings.state.calibration` (sin migración, como la sonda de compatibilidad) y las marcas «era real» /
«falsa» aparte, en `calibrationMarks` (tope 150), para que repetir no las borre. Trabajo `ads.calibrar` (600 s, un
intento, de uno en uno, un solo trabajo abierto) que encolan «Repetir 90 días» (admin) y la tarea `ads calibracion` (los
lunes desde las 05:00 de Madrid si la última tiene más de 6 días). Sin red: no gasta cupo.

**N2 · Retraso de las acciones importadas.** `reportingLagDays`: 2 días para tipos de importación o subida
(`GOOGLE_ANALYTICS*`, `UNIVERSAL_ANALYTICS*`, `FIREBASE*`, `UPLOAD*`, `SALESFORCE`, `STORE_SALES*`, `THIRD_PARTY_APP*`),
0 para el resto. `zeroRunTest(…, lagDays)` termina la racha en ayer − retraso; la prueba de la cuenta entera usa el mayor
(prudente). La evidencia dice «se ignoran los últimos 2 días: esta acción llega con retraso». **Decisión:** no se usa
`ads_conversion_lag` (el percentil 90 que proponía el plan): mide el tiempo entre clic y conversión, no lo que tarda la
conversión en aparecer, y esta prueba cuenta por fecha de conversión, que no depende de ese retraso. El 2 es un supuesto
de la revisión, sin medir.

**N3 · Etiqueta desaparecida (`lib/ads/tag-check.ts`).** La prueba diaria del formulario (mismo HTML, sin petición
nueva) guarda en `formSummary.tags` cada identificador `GTM-`, `AW-` y `G-` (este solo si la página carga algo de Google)
con primera y última vez, comprobaciones seguidas sin verlo y cuándo dejó de verse (se olvida a los 45 días). Pérdida
(`tagLosses`, «a fecha de» un día): llevaba ≥ 7 días, dos comprobaciones sin verla separadas al menos 12 h (una página de desafío o de cookies pasa en minutos), no queda otro del mismo tipo (cambiar
de contenedor no es pérdida) y la página tiene gasto. Es la cuarta segunda señal de la medición rota
(`etiqueta_desaparecida`; con 2 días a cero, confianza alta) y, sin racha a cero que la recoja, un hallazgo propio del
parte dentro del 12 (rama «etiqueta», causa por página, confianza media): «la página X ya no carga el contenedor de
etiquetas GTM-ABC desde el día D». Límite: solo ve el HTML servido; una etiqueta rota dentro del gestor no se ve.
Simulado: todas las páginas llevan `GTM-SIM000N`; Fontanería la pierde (la siembra del simulado añade una comprobación
de hace 8 días para que lleve 7 estable).

**N5 · Detalles.** (a) `zeroRunTest` ya no devuelve «fuera de banda» con más del doble de clics: lo prueba y lo marca
(`highClicks`; el título dice «con más del doble de clics de lo normal» y la evidencia apunta a tráfico basura o página
equivocada). Con los clics por debajo de la mitad sigue «fuera de banda» (su causa queda «sin comprobar») y, si ninguna serie se pudo
probar y tampoco la inflada, la regla entera dice «no comprobado» con el motivo (antes «bien»). Si la inflada sí se
comprobó, el resultado sigue firme para no dejar vivo a ciegas lo que sí se comprobó (revisor). (b) El borrador de aviso al cliente de una sospecha, una alarma sin segunda
señal o una etiqueta desaparecida lo dice como posibilidad («puede que…») (`isTentativeMeasurement`; desde la vista, la
confianza «media»). (c) U5: sigue pendiente de G4.

**D9-2.** «Más conversiones que clics» exige al menos 10 clics ese día (`MAS_QUE_CLICS_MIN_CLICKS`). **D9-3.** Si en la
prueba de la cuenta entera hay una acción principal nueva (nada en las 8 semanas previas y algo en la ventana), el título
es «Las conversiones se han duplicado (o multiplicado por N) desde que cuenta «X»: comprueba que no es el mismo contacto
dos veces», con una línea para el caso legítimo (WhatsApp) y `data.newActions`.

**Sin verificar.** Ningún umbral está calibrado todavía con cuentas reales: eso es justo lo que hará esta repetición el
día de la cuenta real (lista del día, punto 16). Los límites de «ruidosa» (1 al mes, 1 a la semana por regla) salen del
objetivo del plan, no de datos. Los 2 días de retraso de las importadas son un supuesto.

## Mejora U6 U8 U9 U12 G4 P3 · «Hoy, Cartera y tarjeta» (tanda 4, lote 4A, 29 nov 2026)

Solo pantallas: ninguna regla, aviso ni cupo cambia. La presentación pura vive en `lib/ads/hoy-cartera.ts` (sin
dependencias de servidor; la usan Hoy, la tarjeta, Cartera y las pruebas).

- **U6 · Hoy en treinta segundos.** Arriba, un bloque con el tono de lo peor que hay (rojo si hay urgentes): «2 urgentes:
  empieza por ahí», enlaces a cada banda con su número (`todayHeadline`), «Datos completos hasta el 28 nov · última descarga
  hoy 06:30» y la cobertura plegada («23 de 25 cuentas comprobadas · evaluado hoy 09:12 · ver cuáles no», con las cuentas sin
  comprobar y sus fuentes, las reglas ciegas y «después del clic»). Orden de las bandas (`TODAY_ORDER`): Urgente → Vencido →
  Por decidir → Tareas por aprobar → Lotes → Esperando → En seguimiento. Después, el diagnóstico en sombra y los últimos
  cambios. Lo técnico (descarga, MCC, cupo de la API y los hallazgos del responsable técnico) va al final, plegado y solo para
  administración. Se quita la tabla «Descarga por cuenta»: duplicaba Cartera y Ajustes.
- **U8 · Tarjeta.** Tres respuestas a la vista («Ya está arreglado», «Lo arreglo yo», «Esperando al cliente…») y «Más» con
  las otras cinco y su explicación en texto (no en `title`). Mismas claves del motor (`RESPONSE_OPTIONS`); solo cambian los
  textos. «Guardar como caso de oro» solo en los cerrados (necesita desenlace). Sin el número del catálogo en la insignia y
  «X € al día en riesgo» (U10).
- **U9 · Cartera.** Buscador (cuenta, cliente sin tildes; número con o sin guiones) y filtros «Con urgentes», «Revisión
  vencida», «Sin comprobar» y nivel (los niveles entre sí con «o», el resto con «y»), con recuento, «Quitar filtros» y estado
  vacío propio. Primera columna fija al desplazar. P3: las columnas de texto se ordenan de la A a la Z al primer clic.
- **U12 · Cartera.** Bajo el título, la misma línea de frescura que Hoy (`dataFreshness`): día completo más reciente entre las
  cuentas, última descarga de métricas que fue bien y cuántas cuentas van más atrasadas. Sin ningún día completo lo dice; no
  inventa fechas. `portfolioView` devuelve `freshness` y cada fila `lastComplete` (la ficha, lote 4B, puede usarlos).
- **G4 · Enlace a Google Ads.** `lib/ads/links.ts` es el único sitio que construye un enlace a la interfaz
  (`adsDeepLink`); lo usan la tarjeta, el lote de términos y la pantalla Hallazgo. `DEEP_LINK_VERIFIED = false`: URL genérica
  de la vista, sin parámetros de cuenta ni de campaña, y cada botón dice «comprueba arriba que estás en 123-456-7890» con el
  número copiable (degradación de U5). La pantalla Hallazgo llevaba `__e` y `campaignId` sin verificar: se quitan. **Por
  verificar el día de la cuenta real** (lista en la cabecera de `links.ts`): qué parámetro elige la cuenta (¿`ocid`, un id
  interno que la API no da?) y cuál la campaña; que cambie de cuenta de verdad con otra abierta antes; entonces rellenar los
  parámetros, poner `DEEP_LINK_VERIFIED = true` y cubrirlo con una prueba. Las rutas `/aw/overview`, `/aw/campaigns` y
  `/aw/changehistory` tampoco están comprobadas (la de negativas ya se usaba).
- **P3 · Resumen semanal.** `weeklyAccountText` (en `revision-rules.ts`) da el texto de UNA cuenta; `weeklyLines` lo usa sin
  cambiar sus líneas (informe de Operaciones) y la pantalla usa `weekSummaryRows`, que casa por identificador: dos cuentas con
  el mismo nombre o prefijo ya no se mezclan.

## Mejora U7 U11 U12 U14 U16 U17 · Lote 4B «Ficha de cuenta y navegación» (tanda 4, 29 nov 2026)

**Qué resuelve.** La ficha de la cuenta tenía diez secciones seguidas con los hallazgos abiertos en octavo lugar y dos
«5»; el módulo no tenía navegación propia («Aprendizaje» solo se alcanzaba desde la Planificación de una cuenta); no había
carga ni error propios; tres botones distintos para decir «ya lo he mirado»; y quedaban en pantalla textos del plan de
trabajo («llegan en el paso 5», «paso 9», «paquete C») y una nota de trabajo entre corchetes.

**Navegación (U16).**
- `ADS/layout.tsx`: pestañas Hoy · Cartera · Leads · Aprendizaje · Ajustes. «Ajustes» solo si `checkPermission('admin')`
  (su página ya exige admin). El layout no sustituye al permiso de cada página. Un hallazgo cuelga de Hoy y una cuenta de
  Cartera.
- `ADS/cuentas/[accountId]/layout.tsx`: sub-pestañas Resumen · Términos · Planificación · Mes e informe · Acuerdo, sin
  consultas (solo valida la forma del identificador; la página dice «no encontrada» si la cuenta no existe).
- Las pestañas son un componente de cliente (`ADS/ads-tabs.tsx`) con `usePathname`; las rutas existentes no cambian.
- `components/app-shell/nav.ts`: una sola línea, las palabras clave de la entrada «Google Ads» (la paleta encuentra Hoy,
  Cartera, Leads, Aprendizaje, hallazgos, términos y planificación).
- La ficha enlaza a «Leads del cliente» (`/dashboard/ads/leads/[clientId]`) y, con permiso de edición, a «Ficha del
  cliente». La miga muestra el nombre de la cuenta (`CrumbLabel`) en vez de «Detalle».

**Ficha (U7, U12).** Orden: cifras → hallazgos abiertos (cerrados y casos de oro plegados) → acuerdo → 1-3 → 4 auditoría →
**un solo 5** (`ScriptMargin` del guion + los 3 primeros de la planificación) → después del clic → 6-7 → «Reglas» y «Línea
de tiempo de cambios» plegadas (`<details>`). «Datos de la ficha» ya iba plegado dentro de la auditoría. Índice fijo
(`sticky top-14`, bajo la cabecera de la aplicación) con anclas y `scroll-mt-32`; en pantallas estrechas se desplaza en
horizontal dentro de su caja. Bajo el título: «Datos completos hasta el {último día con cobertura completa} · última
descarga {hoy/ayer/el día} a las {hora}», con `lastCoverage` (`ads_daily_coverage`) y el `lastOkAt` más reciente de las
fuentes de la cuenta; sin datos, lo dice («Aún sin ningún día completo descargado», «sin descargas todavía»). El semáforo
de escalado de la sección 5 pasa por `LIGHT_LABEL` (ámbar, sin dato).

**Una forma de decir «ya lo he mirado» (U14).** `closeAdsReviewAction(accountId, note, minutes, alsoMarkRead)`: con
`alsoMarkRead === true`, `markReadOnReview` (en `lib/ads/revision.ts`) deja leídas la auditoría vigente
(`supersededAt IS NULL`) y la revisión de planificación abierta si no lo estaban, con la fecha y la persona de la revisión.
Las ya leídas conservan quién y cuándo; las sustituidas no se tocan. En la pantalla, casilla «Dar también por leída(s)…»
marcada por defecto, que solo aparece si hay algo sin leer; el mensaje dice qué se marcó. «Marcar auditoría leída» y
«Marcar leída» de la planificación se quedan (sirven sin cerrar la revisión) con una línea que remite a «Marcar revisada».
El guard sigue siendo `requirePermission('edit')` al principio de la acción. `marginView` devuelve además
`reviewReadAt` para saber si la planificación está sin leer.

**Carga y error (U17).** `loading.tsx` en `ADS/` y en `ADS/cuentas/[accountId]/` (esqueleto con la forma de la pantalla,
`aria-busy`). `ADS/error.tsx`: mensaje genérico, «Reintentar» (`router.refresh()` + `reset()` en una transición, para que
vuelva a pedir los datos al servidor) e «Ir a Hoy»; lleva `data-pagina-error`, la marca que buscan las pruebas
`pantallas-*`. Con `loading.tsx` la respuesta sale en streaming: un fallo de la página llega como `data-dgst` (que
`failedDigest` ya trata como fallo) y una redirección por permiso, como redirección en el cuerpo (200) en vez de 307. **Resuelto en `49506f29` y `9fdb03ad`:**
`lib/operaciones/sim/pantallas-rules.ts` (`streamedNavigation`) cuenta como «sin acceso» la redirección o el «no
encontrado» que llegan dentro del HTML (y un 401/403 del guard), salvo la redirección a `/sign-in`, que es fallo; lo roto
(`data-dgst`, `data-pagina-error`) se mira antes que la redirección.

**Textos (U11).** Sin «paso N» ni «paquete C» en pantalla: el guion remite a sus secciones con anclas («Después del clic»,
«línea de tiempo completa»); «o llegue el CRM, paso 9» → «o los marque en Leads»; la nota «[según la investigación;
comprobar en la ayuda de Google]» se quita y la frase deja de afirmar un plazo no comprobado; títulos «Avisos», «Escrituras
en Google Ads» y «Saneamiento de la medición» sin el paso; la descripción de Ajustes habla de «las pocas escrituras
permitidas». La descripción de «Después del clic» ya no cita números del catálogo de hallazgos.

**Código muerto.** `ReviewForm` de `account-actions.tsx` (P3) se quitó; la acción `reviewAdsAccountAction` sigue
(guard y prueba de seguridad intactos).

**Sin cambios** en reglas, avisos, cupo ni esquema. Pruebas: `tests/ads-ficha.test.ts`.

## Tanda 3.5: bloqueantes de la revisión experta

**Origen.** `REVISION-FABLE-TANDA3.md` (29 nov): cuatro bloqueantes para conectar la primera cuenta real en sombra (B1-B4)
y, «si cabe», E7, E6, P1-4 y P1-1. Lo marcado E1-E5, E8 y E9 («antes de encender avisos») y R4/R9 (núcleo) no se toca aquí.
Sin migración ni dependencias nuevas.

**B1 · La repetición cuenta la interrupción de lo que escala** (`lib/ads/replay.ts`, `replayAccount`). Cada causa viva
guarda su regla y el canal con el que salió. Si sale otra vez como interrupción habiendo salido en el parte (sospecha →
alarma de la regla 12), suma `interrupciones`, su nivel y su ejemplo, sin sumar `episodes`; lo mismo que pasa en vivo
(`touch` le cambia el canal y `pendingInterruptions` la recoge). De interrupción a parte no suma nada.

**B2 · «Todas ciegas» y el alcance del error de credencial** (`lib/ads/avisos-rules.ts`, `lib/ads/health.ts`):
- `isHalfBlind(total, blind)`: la mitad o más con 4 cuentas o más; con 2 o 3, solo si lo están todas; con 1, nunca.
  «Ciega» = algún problema distinto de «sin datos»: una cuenta recién seguida que aún arranca no cuenta.
- `isCredentialError` reconoce la forma real de `last_error` (`[authenticationError.X]`, `[authorizationError.X]`,
  `[oauth.X]`, `[http.401]`) y quita las variantes en mayúsculas que no existen.
- `isKeyError`: lo que es de la clave o del token (falla igual en todas). `credentialScope` da un alcance «global» si
  falla la MCC con ese error, si es de la clave o del token, o si lo tienen la mitad de las cuentas o más (mínimo 2). Si no,
  son cuentas sueltas: Salud las nombra («ya no es accesible desde la MCC (¿desvinculada?)») con estado «aviso».
- `rediscoverOnCredentialError` usa la misma condición: una cuenta desvinculada ya no encola «descubrir» cada hora.

**B3 · La línea fija del parte** (`parteStatusLine`, `statusLine`, `alerts.ts`):
- El cupo es el del día del Pacífico anterior («cupo de ayer al N %»), con «· N de vigilancia aplazadas por cupo» si se
  aplazó algún latido, métricas o cambios.
- «Comprobada» = fuentes sanas **y** el día de ayer completo.
- Si la línea no se puede calcular, el parte dice «No se pudo calcular el estado de la herramienta: mira Salud.».
- Si el dueño pone su parte en «Nada», sale por Telegram (`parteChannels`): es la única señal de que la herramienta está
  ciega.

**B4 · La regla 15 sin descarga encolada** (`findings.ts`, `evaluateSourceHealth`; `register.ts`). Cada hora, desde el
planificador «google ads» y tras `evaluateAgency`, se pasa solo la regla 15 de cada cuenta seguida del modo actual. Lee
el estado de las descargas, sin red, sin cupo, sin cola y sin la foto entera de la cuenta. Guarda su `ads_rule_runs` y
aplica el ciclo de vida solo a los hallazgos de esa regla. `ruleSourceHealth` pasa a recibir solo lo que usa
(`SourceHealthInput`). Así la prueba 17 («cortar la descarga 3 horas pausando los procesos») sí da el aviso.

**E7 · Límites de «demasiado ruidosa»** (`replay.ts`, `ruleVerdict`):
- `NOISY_INTERRUPTIONS_MONTH` = 0,34 por regla (una por cuenta y trimestre). `NOISY_PARTE_WEEK` sigue en 1. El total por
  cuenta lo sigue vigilando `accountLoad`.
- `MIN_CHECKED_DAYS` = 60.
- Cota al 95 % (`interruptionUpperBound`): límite superior de Poisson para k saltos (3 con k = 0; tabla hasta k = 10)
  entre los meses-cuenta comprobados. Sale siempre en el texto. Si supera 0,34, el veredicto nuevo es `poca_prueba`
  («Sin ruido, pero poca prueba»), no «lista». Con 0 saltos hacen falta unos 265 días-cuenta para bajar de 0,34, así que
  con 2 cuentas y 90 días ninguna regla sale «lista». Es lo que pedía la revisión: la repetición descarta reglas
  ruidosas, pero no demuestra que una regla sea silenciosa.

**E6 · Retraso de las subidas** (`finding-rules.ts`, `actionLagDays`, `isBatchUpload`). Para `UPLOAD_*`, `SALESFORCE` y
`STORE_SALES`, el retraso es el mayor hueco entre días con conversiones de 8 semanas de base, acotado entre 2 y 10. La
base deja fuera los últimos 10 días, que aún pueden estar sin subir. Mientras no se mida el retraso real, una serie con
alguna subida no pasa de «sospecha»: sin segunda señal no avisa. Analytics, Firebase y las de etiqueta web siguen igual.

**P1-4 · Cifra del parte en sombra** (`shadowCountsLine`). Dice «En las últimas 24 h: N hallazgos nuevos en Hoy; M
habrían sido interrupción» (o que no salió ninguno). Cuenta los episodios empezados en 24 h, abiertos o ya cerrados, sin
las cuentas simuladas.

**P1-1 · Segunda cuenta de la sonda** (`pickProbeAccounts`, `queueProbeNow`, `runAdsCompatProbeAction`,
`compat-view.tsx`). Ajustes tiene un segundo selector: «La elige la herramienta» o una cuenta distinta de la primera.
`queueProbeNow` exige primera cuenta, cuentas distintas y del modo actual, y lleva `secondAccountId` en la carga del
trabajo «ads.sonda». Sirve para el paso 3 del día 0: la sonda contra las dos cuentas antes de seguirlas.

**Pruebas.**
- Nueva: `tests/ads-lote35.test.ts` (alcance de la credencial, «todas ciegas», canal del dueño, cifra en sombra, la regla
  15 desde el planificador con la base y Salud con una cuenta desvinculada frente a dos).
- `tests/ads-calibracion.test.ts`: B1, E7 y E6.
- `tests/ads-avisos-llegan.test.ts`: línea del parte, códigos reales y cifra en sombra.
- `tests/ads-compat.test.ts`: segunda cuenta.

**Sin verificar.**
- La forma exacta de los códigos de la v26 (se toma la de `translateApiError`).
- Si el hueco de la base estima bien el ritmo de subida: con conversiones diarias el hueco es 1 (se usa 2) aunque se suba
  cada semana. Lo que evita la alarma falsa semanal es el tope de «sospecha». Para medir el retraso real hace falta
  guardar cuándo aparece cada día (pendiente, como E9).
- Que 0,34 y 60 sean los cortes buenos: salen del plan de encendido, no de datos.

## Mejora G7, D11 y D13 · Lote 5B «Avisos útiles y reglas pendientes» (tanda 5, 29 nov 2026)

**G7 (APR-07): tasa de avisos útiles que recalibra con una persona.** `lib/ads/usefulness.ts`, al vuelo (sin tarea del
planificador): por regla y por cuenta, en los últimos 90 días o desde la última decisión sobre su umbral.

- Clase de cada respuesta (`RESPONSE_CLASS`): útil = «Hecho», «Lo hago yo», «Encargar», «Esperando al cliente»; ruido =
  «No es un problema», «Ya lo sabía»; criterio = «El cliente lo quiere así» (aviso correcto, decisión del cliente: no
  cuenta); aplazado = «Posponer». De cada hallazgo cuenta la última respuesta que no sea «Posponer» después de la última
  reapertura (`evidence.reopened`). Las marcas de la calibración suman: «Era real» como útil y «Falsa» como ruido.
- Veredicto: sin datos con menos de 5 útiles + ruido; útil desde el 60 % (la condición del día 17 del encendido);
  ruidosa si el techo del intervalo de Wilson al 95 % queda por debajo del 60 %; dudosa entre medias.
- Propuesta (`KNOBS`): un paso del umbral de la regla hacia «más callado», dentro de `THRESHOLD_LIMITS`. Los hechos (1, 3,
  15), el cambio ajeno y el lote no tienen umbral y se dice por qué. Si el 60 % o más del ruido viene de una cuenta, se
  avisa (quizá es la cuenta y no la regla).
- Aprobar o descartar: acciones de administración (`usefulness-actions.ts`); se recalcula en el servidor y debe coincidir
  con la cifra que vio la persona. Aprobar aplica el umbral con `saveAlertSettings`. Las dos dejan fila en
  `ads_threshold_decisions` y reinician la cuenta de esa regla. Nunca cambia solo.
- Pantalla: Aprendizaje → «Avisos útiles» (primera sección) y, en Ajustes → Calibración, «En la vida real: N de M».
- Lo que no mide: lo que no se avisó y luego fue un problema (lo dicen la repetición y los casos de oro); los avisos sin
  respuesta no cuentan ni como útiles ni como ruido.

**Calibración en tabla propia (migración 0096, aditiva).** `ads_calibration_runs` (una fila por agencia) y
`ads_calibration_marks` (una por ejemplo, con su regla y cuenta), en `lib/ads/calibration-store.ts`. La migración copia
`ads_settings.state.calibration` y `calibrationMarks` y no los borra (se dejan de usar). Marcar es un `INSERT … ON
CONFLICT` o un `DELETE`: dos marcas a la vez ya no se pisan. `replayAccount` es ahora un generador; `runCalibration`
usa `replayAccountYielding`, que cede el bucle cada 7 días repetidos.

**D11.** `classifyActor`: sin correo y sin un `client_type` de Google → «desconocido» (antes «google»). La regla 11 los
vigila con causa `cambio:<cuenta>:desconocido` y título «Cambio de autor desconocido en X: N cosas»; `regressionCause`
de la auditoría usa el mismo actor. Los cambios ya guardados no se reclasifican.

**D13.** Socios de búsqueda: con gasto de socios en 30 días por debajo de medio CPL máximo del objetivo (o de 3 × el
suelo sin objetivo; `partnersNegligible`), «bien» con «gasto insignificante: nada que decidir». PMax: las redes que el
control no conoce se enseñan aparte con su gasto (`otherNetworks`), sin contarlas como Display; se añadirán al conjunto
cuando la primera respuesta real diga sus nombres.

**No verificado:** los nombres del enum de las redes de PMax nuevas; que el 60 % y el mínimo de 5 sean buenos cortes
(salen del plan de encendido, no de datos); qué devuelve `user_email` en cambios desde Editor (prueba 7 de la revisión).

## Mejora U10 U18 U19 U25 U26 · Lote 5C «Un solo idioma» (tanda 5, 29 nov 2026)

Rama `feature/ads-t5-idioma` (desde `e46ab8ed`). Solo textos, etiquetas y formato: ninguna clave que se guarda o se envía
al servidor cambia, no hay migración ni prompts.

**Glosario único (`lib/ads/glossary.ts`).** Sin importaciones (lo usan componentes de cliente).
- «hallazgo» para lo detectado; «aviso» solo para el Telegram interno; «mensaje al cliente» para lo que sale hacia fuera
  (en Leads, «Enviar aviso al cliente» pasa a «Mensaje al cliente…»; las claves `aviso_*` de la base no cambian).
- «tarea» (ClickUp, para el equipo) y «tarea propuesta» (espera aprobación). «Encargo» desaparece de lo que lee la
  gestora: botón, historial de la tarjeta (`responseLabel`, que sustituye a `RESPONSE_LABEL` en `views.ts`) y mensajes de
  `decisions.ts`. `RESPONSE_LABEL` de `finding-rules.ts` no se toca (es de otro lote): lo siguen usando el texto de cierre
  de Telegram y `reopenEffect` («deshizo «No es un problema»»). Al fusionar, conviene que apunte a `RESPONSE_HISTORY`.
- Dos carencias: «sin datos» (no hay) y «no comprobado» (no se pudo mirar). Cartera pasa de tres palabras en la columna
  de medición («sin datos para afirmar», «no comprobada», «sin evaluar») a dos, con el porqué en un desplegable.
- Riesgo en palabras (`RISK_LABEL`: sin riesgo, bajo, medio, alto), salud de fuente con tilde (`HEALTH_LABEL`), semáforo
  (`LIGHT_LABEL`, que `plan-labels.ts` reexporta), historial de cambios (`changeLabel`: «presupuesto · cambiado»).
- Las dos «sombras» de Hoy: «Avisos apagados (modo sombra)» y «Diagnóstico de caídas: en pruebas» (también en su
  pantalla, sin «hallazgo 13»).
- `CATALOG_CODE` y `withoutCodes`: la expresión de los códigos del catálogo y un limpiador para textos heredados.

**Formato común (`lib/ads/format.ts`).** `money` (punto de millar también en 4 cifras con `useGrouping: 'always'`,
moneda de la cuenta, sin céntimos desde 100), `num`, `pct`, `hours`, `seconds`, `day` (AAAA-MM-DD sin zona; ISO en hora
de Madrid), `month`, `dayRange`, `when` («hoy 06:30») y `trend` (7 días frente a los 7 anteriores en cifras: con pocos
leads el porcentaje engaña). «—» solo cuando no hay dato. `dayEs`/`whenEs` de `hoy-cartera.ts` quedan como alias.
Sustituye las copias locales de 16 pantallas. Los textos del motor (`audit-rules.ts`, `revision-rules.ts`) siguen con su
`money` («85 EUR»): cambiarlo mueve textos guardados y pruebas de otros lotes.

**Sin códigos del catálogo a la vista.** Auditoría: «Bloque 1-4» en vez de «Tanda 0-4» (la clave 0-3 no cambia),
«a corregir» en vez de «mal», el código y el riesgo en «Detalles técnicos» de cada punto, informe copiado con bloques y
respuestas por su nombre. Términos: sin TER-xx, R2 ni «regla 5.3»; estadística, IA y embeddings plegados en «Detalles
técnicos del lote». Señales, mes y leads: sin MED/EST/NEG/LEAD, sin «P10-P90» ni «Día −5». Prueba:
`tests/ads-idioma.test.ts` recorre todas las etiquetas centralizadas.

**Lo que la revisión de la tanda 4 mandó a 5C.**
- T2: «Para que lo sepas» lleva un solo botón, «Visto», con la clave `ya_lo_sabia` (ya existe en el CHECK de
  `ads_finding_responses`; no hace falta respuesta nueva). T3 y T4: textos de «Ya lo sabía» y «Falsa alarma».
- Tarea propuesta visible en la tarjeta («Tarea propuesta, pendiente de aprobar ↓», enlace a la banda).
- Quien no puede aprobar ve «tareas esperando aprobación» y no le cuentan como pendiente (`todayHeadline`, `canApprove`).
- T6: «N cuentas sin vigilar porque falló nuestra descarga de datos». T7: «Por decidir (8 de 12)».
- F4: Cartera enseña el gasto y las conversiones de ayer (solo con el día completo) y la tendencia de 7 días (solo con
  los 7 anteriores completos): `PortfolioRow.yesterday` y `conv7Prev` (aditivo en `views.ts`). La ficha de la cuenta es
  del lote 5A: no se toca aquí.
- F2: filtros y orden de Cartera en la URL (`carteraFromQuery` / `carteraToQuery`) con `history.replaceState`, sin
  volver a pedir la página al servidor en cada tecla. F9: «Volver a la cuenta» fuera de Mes (los otros tres, de otros
  lotes).
- U26: `Explain` (`ADS/explain.tsx`), un `<details>` nativo que se abre con el dedo y el teclado, en vez de `title`.

**No verificado.** El aspecto real (desplegables dentro de celdas de una tabla de 1.220 px), `useGrouping: 'always'` en
navegadores antiguos (si no lo entienden, agrupan como antes) y que `history.replaceState` mantenga `useSearchParams`
sincronizado en Next 16 (documentado desde 14.1).

## Mejora D5 G1 D12 F3 · Lote 5A «Cuota y profesor de subasta» (tanda 5, 29 nov 2026)

**Problema.** La cuota perdida se agregaba de dos maneras y ninguna correcta: ponderada por las impresiones conseguidas en
la planificación y como media simple en el guion de revisión. Las dos la infravaloran (los días de más pérdida son los de
menos impresiones). Además, no existía la pantalla que explicara la cuota a la gestora, que es justo lo que no domina, y los
escenarios de presupuesto con solo el histórico daban una cifra de leads sin base.

**Datos (migración 0097, aditiva).** `ads_campaign_share`: una foto al día por campaña de Búsqueda y ventana (7 y 30 días
cerrados), con las siete cuotas, impresiones y clics, pedida con la consulta aislada `campaign_share_window` (sin
`segments.date` en el SELECT: es la cifra de la interfaz de Google). Se toma en la pasada de métricas de las 13:00 (o la
primera si la cuenta no tiene ninguna; un solo intento al día, anotado en el cursor), 4 operaciones al día por cuenta (la principal y, aparte, las tres cuotas menos probadas, para que su fallo no se lleve la cifra principal), clase «diaria», tipo de cupo nuevo «cuota». Si
falla (campo no reconocido, cupo, red), se anota en el cursor de «métricas» y todo se agrega de los días. Se guardan 400 días.

**Agregación (`lib/ads/share.ts`, puro).** `windowShare` pondera por elegibles (impresiones ÷ cuota), excluye los días
«menos del 10 %» (0,0999; ≤ 0,1) y exige cubrir el 80 % de las impresiones; si no, null («sin cifra», nunca cero).
`bestShare` prefiere la foto de Google si su ventana acaba como mucho 3 días antes. `combineShares` da la de la cuenta.
`formatShare` traduce 0,0999 → «menos del 10 %», 0,9001 → «más del 90 %», null → «Google no la da para esta campaña».
Lo usan CUO-02, PUJ-10, la línea de Microsoft Ads, la descomposición del KPI y el guion de revisión. La foto de las reglas
(`findings-store`) entrega «< 10 %» como null a `budgetLostShare7` (Fable, tanda 2), sin tocar `finding-rules.ts`.

**Objetivo de puja «no se sabe» (Fable, tanda 2-3).** Si la consulta aislada de objetivos falla y la campaña no tenía un
valor leído antes (o solo existe por las métricas), `attrs.targetsUnknown`. La foto de las reglas deja `hasTarget` sin
definir (la condición «por diseño» exige `=== false`) y la planificación no afirma «por diseño»: dice que hay que comprobarlo.

**Profesor de subasta (G1).** `shareReading` por campaña: frase («De cada 100 búsquedas en las que podías salir, saliste en
62. Perdiste 25 porque se acabó el presupuesto del día y 13 porque otro anunciante quedó por delante»), barra de tres tramos,
tendencia de las 2 últimas semanas frente a las 6 anteriores, y el árbol: presupuesto ≥ 10 % (por diseño si maximiza sin
objetivo; no subir si el CPL pasa del máximo o no hay leads; si no, argumento con la cota) → competencia (ranking +8 puntos,
CPC +10 %, parte superior −5 puntos) → anuncio o página (ranking que sube y nivel de calidad −0,5) → mercado (impresiones
−20 % con la cuota estable ±5 puntos) → ranking normal con objetivo (≥ 40 %) → ranking que sube sin causa → estable. Cada
acción lleva qué hacer, cuánto costaría y la confianza (alta con la cifra de Google, ≥ 1.000 impresiones y 6 semanas con
cifra; baja con < 300 impresiones o la cifra calculada con cobertura < 90 %; un nivel menos con < 10 leads en el argumento de
presupuesto). Sin IA. Ficha de la cuenta: «Campañas» (F3: estado, presupuesto del día, gasto, leads y CPL de 7 y 30 días y
«Sale en») y «Visibilidad», con «¿Qué significa cada cifra?» desplegable.

**Escenarios (D12).** Con la curva del histórico semanal no hay escenarios ni coste del lead de más (solo con simuladores de
Google). En su lugar, `budgetBound`: «la búsqueda sin marca deja de salir en 1 de cada 5 búsquedas…; como mucho +X % de
impresiones, entre 0 y N leads más por hasta Y €, normalmente más caros». La cota es pérdida por presupuesto ÷ cuota; la
revisión escribía X ÷ (1 − X), que es el caso sin pérdida por ranking (con ranking, la cuota es menor que 1 − X y la cota
correcta es mayor). Por debajo del 5 % de pérdida no se enseña. Y `budgetChangeEvidence`: los cambios reales de presupuesto
de ±20 % del historial (los de los 40 días que carga la planificación), con 14 días antes y después, como evidencia.

**Textos (U10 de planificación).** «pierde 34 % de cuota por presupuesto» → «deja de salir en 1 de cada 3 búsquedas porque se
le acaba el presupuesto del día»; «Lead adicional / Curva histórica: b = …» → «Coste de conseguir un lead más / Estimado con
el histórico de la cuenta»; títulos de la planificación sin códigos del catálogo.

**Sin verificar.**
- Que `metrics.search_absolute_top_impression_share`, `search_exact_match_impression_share` y `search_click_share` existan en
  la v26 sin segmentar por día (por eso la consulta va aislada y en la sonda).
- Que la API entregue «< 10 %» como 0,0999 y «> 90 %» como 0,9001 (lo dice la investigación).
- Los umbrales del árbol: criterio propuesto, se ajustan con la repetición de 90 días.
- La columna «Sale en» de Cartera (propuesta de G1) no se ha hecho: `cartera-table.tsx` es del lote 5C.


## Mejora R1-R5 y 6.2 · Tanda 6 «Cierre de la tanda 5 y subasta, segunda vuelta» (29 nov 2026)

Origen: `docs/ads/REVISION-FABLE-TANDA5.md`, puntos 6.0 (R1-R5 y los textos de §2 y §4) y 6.2 (marca, cambios propios,
«Sale en» en Cartera). Sin migración: el rastro de G7 por regla sale de la clave del umbral (`threshold_key`), que ya
identifica la regla.

**R1 · Lo esperable y el techo (`budgetHeadroom`).** Lo que se enseña es X ÷ (1 − X): con más presupuesto la campaña entra
en más subastas, pero sigue perdiendo por ranking la misma parte. X ÷ S (pérdida ÷ cuota) pasa a `ceilingImpressionsUp`,
«como mucho, si además mejorara el ranking», en «Todas las cifras» y al final del coste. Campos renombrados:
`impressionsUp`, `ceilingImpressionsUp`, `extraCost`, `extraLeads` (gasto y leads con lo esperable). La planificación
(`budgetBound`, CUO-02) usa los mismos números. Ejemplo de Fable: S = 20 %, X = 30 % → +43 % esperable, +150 % de techo.

**R2 · «Menos del 10 %».** Sin cifra para acotar, pero con acción: «reducir lo que cubre hasta salir en al menos 3 de cada
10», coste «no se puede acotar», confianza baja. Cada lectura lleva `priority` (0 marca, 1 presupuesto, 2 otra acción,
3 nada) y la ficha ordena por ella.

**R3 · G7 por regla.** `ruleOf(kind, causeKey, evidence.data)` da la regla dentro del tipo (parada por horas o por día por
la rama de la evidencia; desbocada, día y mes; ritmo y agotado; racha, etiqueta e inflada; latido y conciliación; llamadas
a cero y perdidas; arranque y sin lead; pausado, cierre y reactivar). `KNOBS` va por regla. Hay propuesta solo si: el tipo
es ruidoso frente a su objetivo (40 % en los cinco críticos, 60 % en el resto), el ruido sale de al menos 2 cuentas, no se
concentra en una (≥ 60 %) y al menos el 80 % viene de una regla con umbral. Si no, `noProposal` dice por qué (una cuenta,
concentración con qué responder allí, varias reglas con su recuento, o «se cambia a mano»). Las marcas de la calibración no
dicen la regla: en un tipo de varias reglas cuentan como «desconocida» (en contra de la propuesta, por prudencia). Los α se
mueven ÷ 3 y la propuesta lo dice en días de silencio (Poisson con 1 al día: −ln α); el valor va en «Detalles técnicos».

**R3b · «Ya lo sabía».** Es criterio (ni útil ni ruido) siempre, como «Visto» en un aviso «Para que lo sepas» (89aefdf5).
Si pasa de la mitad de las respuestas de un tipo (con al menos 3), se enseña «llega cuando ya se sabe», sin propuesta.
También se avisa si más de la mitad de los hallazgos se quedan sin respuesta (cansancio).

**R4 · Calidad antes que competencia.** Con el nivel de calidad bajando medio punto, la firma «ranking y CPC que suben,
menos arriba» es calidad; la competencia exige `!qDrop`. La subida del ranking necesita 300 impresiones en 2 semanas.

**R5 · Cobertura en elegibles.** `windowShare`: cobertura = elegibles con cuota ÷ (esas + mínimas de los días «menos del
10 %», impresiones ÷ 0,0999, + las de los días sin cuota estimadas con la cuota media). Ejemplo de Fable: 71 % → sin cifra
(antes, 93 % y un 50 % inflado). `budgetLostShare7` pesa los días «menos del 10 %» con sus elegibles mínimas en vez de
excluirlos; `findings-store.ts` pasa la cuota cruda. La tendencia de 2 frente a 6 semanas se calcula con `windowShare` sobre
los 14 y 42 días cuando hay días.

**6.2 · Marca y cambios propios.** Marca por el nombre o por la marca de la ficha (`fichaFor`): perder por presupuesto desde
el 5 % es urgente («dale presupuesto propio»); perder por ranking desde el 10 % no es normal (subasta de la marca,
reclamación). `ownChangesOf` clasifica el historial de 2 semanas en puja (estrategia, objetivo, CPC, ajustes), cobertura
(palabras, negativas, segmentación, grupos y listas compartidas) y presupuesto. Ranking que sube con un cambio de puja →
«cambio propio» antes de competencia; competencia y mercado dicen si el historial está limpio o si no se pudo leer; mercado
con cobertura tocada → confianza baja. Sin historial, «no se sabe», nunca «no hubo cambios». Por encima de 7 de cada 10 por
ranking con objetivo: «objetivo demasiado exigente».

**Cartera · «Sale en».** `portfolioShares`: tres consultas para todas las cuentas (campañas de Búsqueda activas, fotos de
30 días de la última semana, días de 30 días), `bestShare` por campaña y `combineShares` por cuenta. Sin Búsqueda: «sin
Búsqueda»; sin cifra: «sin cifra»; nunca un 0. Columna no ordenable (el orden vive en `hoy-cartera.ts`).

**Textos.** Ranking: «al anuncio le faltó fuerza (puja o calidad)», no «otro anunciante quedó por delante». «Parte superior»:
de las búsquedas en las que podía salir arriba, en cuántas salió arriba. Glosario de la cuota en `SHARE_GLOSSARY`; dinero y
fechas con `lib/ads/format.ts`; tendencia en «N búsquedas más de cada 100». Sin CPL máximo: confianza baja y «fija antes el
CPL máximo». Con objetivo de CPA y limitada: «alternativa sin coste: bajar el objetivo un 10 %».

**Sin verificar:** cómo reparte Google la pérdida cuando faltan presupuesto y ranking a la vez; qué `changed_fields` exactos
trae el historial para objetivos y pujas (el clasificador usa patrones amplios); la dispersión real de los días de silencio.

## Mejora 6.1 6.3 U20 U21 U24 U29 U30 U31 A8 A10 · Tanda 6 «Vista previa, día de la cuenta real y Ajustes» (29 nov 2026)

Referencias: `docs/ads/REVISION-FABLE-TANDA5.md` §3 y §6 (6.1, 6.3), `docs/ads/PLAN-HASTA-CUENTA-REAL.md` §2.2 (A8, A10),
§3.2 (lote 6B) y §4 (lista del día de la cuenta real), `docs/ads/REVISION-FABLE-29NOV.md` §3.3 (U20-U31). Sin migración.

**6.1 · Vista previa de los avisos** (`lib/ads/previa.ts`, `previa-rules.ts`, pantalla `ADS/ajustes/previa/`). La puerta que
Fable pide antes de encender avisos. Dos mitades:
- *Qué te habría llegado*: la última repetición guardada (`ads_calibration_runs`) repartida con el reparto guardado de
  «Avisos y tareas»: para cada cuenta y regla, `routingContext().resolve` (el mismo `resolveRecipients` que usan los avisos de
  verdad, con el gestor del cliente de la caché). Por persona: interrupciones por Telegram, correos y avisos del parte, en 90
  días y al mes; por regla: quién lo recibe y en cuántas cuentas cae al dueño. Antes del tope del día (el tope agrupa, no
  quita). Lo que no le llega a nadie (sin dueño configurado) se cuenta aparte. Sin repetir nada al abrir.
- *Qué habrías perdido*: para cada regla repetible con umbral (`KNOBS` de `usefulness.ts`), la propuesta de Aprendizaje si
  la hay o un paso hacia «más callado», editable. Al pulsar, `computeWhatIf` repite SOLO esa regla 90 días en cada cuenta
  seguida con el umbral de hoy y con el nuevo (`replayEpisodes`, nuevo en `replay.ts`: el mismo recorrido que la repetición
  semanal con la lista entera de episodios) y `compareEpisodes` los casa (misma cuenta y causa, hasta 14 días después):
  perdidos (y cuántos marcados «era real» / «falsa»), más tarde (días), de interrupción al parte, iguales y nuevos. Casos de
  oro de esa regla (`goldenRows`): «lo ve» si su regla salta en su cuenta entre 3 días antes y 7 después; «lo perderías»,
  «callarías una falsa alarma», «fuera de los 90 días», «sin cuenta o tipo». Uno a la vez por agencia, como mucho 40
  cuentas, sin red ni cupo; no cambia el umbral (eso sigue siendo «Cambiar a X» en Aprendizaje).

Decisión (protocolo, reversible: código sin migración): **calcular bajo demanda en la petición, una regla cada vez**, frente a
(a) un trabajo de la cola con el resultado en una tabla nueva (migración, más piezas; el cálculo de una regla son segundos)
y (b) recalcular todas las reglas con todas las propuestas cada lunes (9 veces la calibración, casi siempre para nada). Se
repite solo la regla del cambio: sin la precedencia de las demás las cifras son un techo, y la pantalla lo dice. Riesgo
aceptado: con 25 cuentas reales, unos segundos de CPU en el proceso web (cede el bucle cada 7 días; uno a la vez).
Puntos de vista: gestora (¿qué me llega y qué me perdería?), estadístico (casar episodios, no contar totales: un aviso
retrasado no es uno perdido), arquitecto (sin tabla nueva; misma función de repetición que la semanal, probada igual).

**A10** en pantalla: «Encargar» también resuelve la propuesta y no caduca; la vista previa cuenta las de más de 24 h. El aviso
de esas en el parte del dueño queda pendiente (es de `alerts.ts`, fuera de este lote).

**6.3 · Día de la cuenta real** (`lib/ads/dia-cero.ts`, `dia-cero-rules.ts`, pantalla `ADS/ajustes/dia-cero/`). La lista del
plan §4 (antes, día 0, días 1 a 3, más «lo que solo confirma Google») en 27 pasos. Cada paso: estado (comprobado, pendiente,
revisar, hecho a mano, simulado), criterio de «aceptable» (del plan, sin medir), quién (solo Enric, Enric con Claude, la
herramienta), lo que ve la herramienta y un enlace. Automáticos: credencial de lectura, fichas (cliente, gestor de la caché,
CPL máximo, dominios de la agencia), comunidad por la ficha (código postal), interruptores (avisos, escrituras, negativas,
pausa, diagnóstico, tareas automáticas, tope propio ≤ 2.500), dos cuentas, BASE_URL (solo el servidor), prueba de conexión,
cuentas descubiertas (moneda y zona), sonda (críticas que fallan → «PARA AQUÍ» y bloquea el día 0; aisladas; sin filas;
variante de fechas), primera pasada (estructura y métricas), cupo de hoy y de ayer por cuenta con la proyección a 25,
cobertura de 14 días y calibración. Manuales (con «Marcar hecho», quién y cuándo): acceso Basic, ficha de Eury (con lo que le
falta a cada persona), copia de seguridad, comparar 7 días, histórico de 180 días, retraso horario, zona y cierre, autores
del historial (`user_email`, `client_type`), llamadas, acciones heredadas, auditoría, silencio provocado y los valores
especiales de la cuota. Las marcas van a `ads_settings.state.diaCero` (o `diaCeroSim`, para que el ensayo simulado no deje
marcas en la cuenta real) con una sola sentencia `jsonb_set`; una marca nunca tapa un paso automático.

**6B.**
- U29: `lib/ads/threshold-families.ts` agrupa los umbrales por regla (por el principio de la clave; lo nuevo sin familia va
  a «Otros», y una prueba comprueba que ninguno se queda fuera ni repetido). Plegables, con «cambiado» (frente al de
  partida) y «sin guardar», aviso al salir e índice de anclas en Ajustes. Las pestañas no se hacen: romperían los enlaces
  `#avisos` y `#calibracion` que ya usan otras pantallas; el índice da el mismo atajo. «Casos de oro» se queda en Ajustes
  (Aprendizaje es de otro lote).
- U20: «Guardar borrador» en este navegador (por cuenta; no crea versión ni cambia el acuerdo vigente) y «Pactar y activar
  (versión nueva)». Al pactar con algo pendiente, los campos van en rojo con «(falta)» y una frase con la lista
  (`agreement-check.ts`). Sin aviso al salir si no se puede guardar (simulado, sin cliente). Decisión: el borrador en el
  navegador y no en la base (tabla nueva = migración); para una errata o un pacto a medias basta, y el borrador se puede
  recuperar o descartar al volver. Pendiente si Enric quiere borradores compartidos entre personas.
- U21: aviso al salir en el informe editado y en la factura o nota del cierre; la confirmación del cierre dice «NO se puede
  reabrir». «Reabrir el mes» no se hace (cambiaría el cierre congelado que usa la facturación).
- U24: `updateClosure` (mismo id: el hallazgo que cita el cierre sigue siendo el mismo; un cierre ya terminado se corrige si
  no se tocan sus fechas) y `editPending`, con sus acciones de edición. El primer día de un cierre puede ser pasado.
- U30: la clave de escritura solo se vacía si el servidor la guardó (los demás campos de Ajustes ya lo hacían).
- U31: `lib/ads/sector-options.ts`: desplegable con las claves de `sectorKeyOf` y «Otro», que se guarda sin tildes y como lo
  sacaría la ficha (la primera palabra).
- A8: «Reparto recomendado» (hechos al gestor por Telegram y al dueño por correo, estadísticos al gestor, técnicos al dueño
  por Telegram); no guarda hasta pulsar «Guardar el reparto».

**Sin verificar.** Cuánto tarda «qué habrías perdido» con 25 cuentas reales (en simulado, menos de un segundo por cuenta y
regla). Que el borrador del navegador sobreviva a la limpieza de datos de quien lo usa (se dice en pantalla).

## Mejora U13 U15 U22 U23 U28 U32 G6 R10 R11 · Lotes 6A «Términos y Leads» y 6C «Auditoría y carga» (tanda 6, 29 nov 2026)

Rama `feature/ads-t6-terminos-leads` (desde `fbeb28e0`). Sin migración ni prompts. Nada amplía lo que se aplica con un
clic (paquete C): «Marcar como pegadas a mano» solo anota y los controles nuevos son de solo lectura.

**Lote de términos (U13, G6).**
- Orden de trabajo: propuestas → lista para pegar y «Aplicar» (juntos) → sin propuesta → fragmentos → listas → estado del
  lote plegado (abierto si la descarga de términos falla). Sin lote, el estado sigue arriba (tiene «Crear el lote»).
- «Aprobar el grupo» sale del `<summary>`. Los grupos «delicados» (motivo `juez`, o con alguna pendiente R2/R3) piden
  confirmación en línea; cualquier grupo aprobado enseña «Deshacer (10 s)», que vuelve a pendiente exactamente las que
  aprobó (`approveAdsTermGroupAction` devuelve sus `ids`). El «Deshacer» va fuera del `<details>` porque el grupo se pliega.
- «Marcar como pegadas a mano» (`markPastedByHand`, acción `markAdsTermsPastedAction`, «edit»): lo aprobado sin aplicar del
  lote (también lo R2/R3) queda `applied_at` = ahora, `applied_event` = `a_mano:<usuario>`, `applied_by_email` =
  «a mano (nombre)», y el lote se cierra si no queda nada pendiente. Lo que se está aplicando con un clic en ese momento no
  se toca. Si después el historial de cambios la ve, no cambia nada (ya no está sin aplicar).
- La confirmación de «Aplicar» enseña campaña por campaña (`applyBreakdown`) lo que se escribe; los ids aplicados son los
  mismos de antes.
- Fragmentos (`lib/ads/term-fragments.ts`, puro): una consulta agrupada por término del periodo del lote
  (`termTotals`), n-gramas de 1 y 2 palabras con `ngrams` (sin palabras vacías en los bordes), cada término una vez por
  fragmento, solo los que se repiten en 2 o más términos, los 200 de más gasto. Orden en el navegador
  (`lib/ads/fragment-sort.ts`, sin importaciones; «coste por conversión» deja lo que no convierte al final, no a cero).
  «No ofrece» y «Proteger» añaden el fragmento a la lista de la cuenta (cuenta desde el próximo lote).

**Leads (U15, U22, U23, U28, U32, «SIMULADO»).**
- Mensaje junto al botón: `Msg` lleva `at` y `FlashAt` lo pinta en su bloque o en su fila (interruptores, sector, captura,
  cada lista, cada lead, subida, plan de saneamiento, configuración).
- Motivo junto al botón (`NoteAsk`): autorizar (obligatorio), conservar datos (obligatorio), sensible (opcional), no
  sensible (obligatorio) y captura en sector sensible (obligatorio). Retirar la autorización pide confirmación. El
  servidor vuelve a exigir el motivo como antes.
- Lista semanal: `confirmListMarks(..., { close })`; «Guardar marcas» no cierra; la vista trae la marca guardada de cada
  contacto (`items[].saved`, de `ads_lead_links`) y manda sobre la propuesta de la respuesta (`lib/ads/lead-list-marks.ts`).
  «Cerrar la lista (quedan N sin marcar)» confirma si quedan; «Descartar» confirma; «Copiar texto» dice «Copiado».
- «Leads y medición»: una línea con el estado de la consulta legal, clientes y saneamiento arriba; consulta legal,
  credencial y valores plegados en «Configuración (administración)» (abierto para un super_admin mientras la consulta no
  esté hecha). Aviso «SIMULADO» en las dos pantallas.
- CRM al día (`lib/ads/lead-freshness.ts`, puro, misma vara que `signals.loadCrm`): atrasado si la última descarga tiene
  más de 48 h, caído si la conexión está en error; el texto es «Datos del {fecha}: pueden faltar leads». Sale en la tabla
  de clientes y en «Leads de los últimos 90 días». **Pendiente:** el bloque «Leads del CRM» de la ficha de la cuenta vive en
  `signals-section.tsx` (de otro lote); basta con usar `crmFreshness` allí.
- Arreglo encontrado por las pruebas: `monthlyArbiter` usaba un `Date` suelto en `sql```; con postgres 3.4.9 la página de
  leads del cliente fallaba en cuanto tenía la calidad activada. Ahora `lt(columna, fecha)`.

**Auditoría (G6): dos controles, solo lectura.**
- `negativas_bloquean` (bloque 2, R1): grupo de datos `negativas` (semanal) con negativas de campaña
  (`audit_negatives_campaign`), listas de cada campaña (`audit_negative_list_links`) y sus negativas
  (`audit_negative_list_items`, solo las listas enlazadas, de 4 en 4; un trozo que llega a 20.000 filas deja el control «no comprobado»), más las palabras clave activas (`terms_keywords`, la del lote). Cruce por
  campaña (las suyas y las de sus listas) con las palabras clave y con los términos que convirtieron en 90 días (de
  `ads_term_daily`; sin términos descargados, lo dice). Exacta = igual; frase = palabras seguidas; amplia = todas las
  palabras. Índice por campaña para no recorrer 20.000 negativas por texto. Aproximado (variantes cercanas) y sin las
  negativas de grupo: lo dice el control.
- `enlaces_sitio` (bloque 3, R1): grupo `enlaces_sitio` (diario) con los enlaces de sitio activos de cuenta y de campaña
  y una petición GET a cada página como un visitante (`safeFetcher`: solo direcciones públicas, tope de tamaño, 20 s;
  hasta 3 redirecciones, cada salto filtrado). 15 páginas por pasada de 5 en 5 (primero las nunca vistas y las que
  fallaron). 404/410 rota a la primera; 5xx o red, dos fallos seguidos con 10 minutos o más; 401/403/429 «no comprobable».
  El estado anterior se arrastra en el propio dato. Plazo global de 90 s por pasada. «Bien» solo si respondieron todas; si queda alguna sin comprobar, «no comprobado» con el recuento. Las cuentas simuladas responden desde `simSitelinkStatus`.
- Las 5 consultas nuevas están en la sonda (`compat.ts`) y van con la clase de cupo «diaria» (prefijo `audit_`).
- Un control nuevo entra en la auditoría vigente con su primer resultado (`addItems`), sin «Repetir».

**Carga y crecimiento (R10, R11).**
- Modo de carga del simulador (`simSetLoadAccounts`, apagado por defecto): cuentas `99920000NN` sin escenario.
  `tests/ads-carga.test.ts` con 25 cuentas y 13 meses: descarga completa 39 s; evaluación de las 25 cuentas 1,7 s (la
  peor 178 ms; objetivo < 30 s por cuenta y < 5 min la agencia); Hoy 53 ms, Cartera 124 ms, ficha 74 ms (objetivo
  < 800 ms); bucle de avisos 1-2 ms (sin el directorio real del equipo, que en el proceso de pruebas no está conectado).
  La ficha ya pedía la cartera de una sola cuenta (`onlyAccountId`), y la salida temprana de `runAdsAlerts` no se hace:
  con estas cifras no compensa tocar el bucle de avisos.
- Purga semanal (`registerRetention`, ventanas propias): `ads_ad_group_policy_daily` a 180 días y `ads_alert_deliveries` a
  400 (nunca las «pendiente», que se retoman, ni las de un hallazgo aún abierto o silenciado).

## Mejora a1-a4 D3 D4 R11 · Lote final «Antes de conectar la primera cuenta real» (29 nov 2026)

Sale del veredicto final de Fable (§5 a1-a4 y b7) y de la revisión de código de la tanda 6. Sin migración.

- **Purgas apagadas (R11).** Las dos purgas semanales (`purgePolicyDays`, `purgeDeliveries`) siguen registradas en la
  limpieza del núcleo, pero cada pasada relee `ads_settings.state.purgeEnabled` (`adsPurgeOn`, `lib/ads/dia-cero.ts`) y,
  si no es `true`, devuelve 0 sin borrar nada. Apagadas por defecto: borran filas y eso espera el OK de Enric. Las
  enciende o apaga un admin en Ajustes → Día de la cuenta real (paso 9, con confirmación; `setAdsPurgeEnabledAction`),
  que guarda también `purgeChanged` (quién y cuándo).
- **a1 · cupo del día 0 sin «fondo».** `DayZeroFacts.usage` gana `todayRegimeOps` (clases distintas de «fondo») y
  `yesterdayRegimeOps` (vigilancia + diaria del día anterior). El paso 6 ya no da «Comprobado» por tener histórico
  pendiente, y el 8 y el 18 proyectan a 25 cuentas solo con el régimen; el histórico y la sonda se dicen aparte.
- **a2 · negativa exacta frente a frase o amplia.** En `negativeConflicts`, una palabra clave que no es exacta se cruza con
  un índice sin las negativas exactas (es una práctica deliberada: manda esa búsqueda a otra campaña). Frente a una palabra
  clave exacta o a un término que convirtió, la exacta sigue bloqueando.
- **a3 · lista enlazada vacía.** `NegativesData.emptyLists` (opcional: lo guardado antes no lo tiene) lista las listas
  enlazadas que llegaron sin negativas (pueden ser de la MCC). Sin conflictos, el control queda «sin comprobar» con su
  nombre; con un conflicto real sigue «mal» y la lista vacía se anota. Simulado: Abogados enlaza «Negativas de la MCC» vacía.
- **a4 · paso 1 y prueba de conexión.** El paso 1 habla del «nivel de acceso Basic del proyecto de Google Cloud o del token,
  según lo que muestre Google», dice que no está verificado cuál vale y qué comprobar en cada caso. `lastTest` guarda
  `mode` (`lib/ads/access.ts`); el paso «Probar conexión» exige que coincida con la credencial de ahora.
- **D3 · la lista hasta el final del plan.** Fases nuevas `dias3a7`, `sombra` y `encendido` con los pasos del plan §4
  (ampliar a 5 con la proyección al 70 % del cupo Explorer, el resto, carga, auditoría a mano; marcas de Hoy por tipo,
  términos, coste de IA; prueba a Eury y una fila por cada «cuándo se enciende»). Automáticas: técnico (siempre), hechos
  al dueño (cero falsos y al menos una respuesta, con `usefulnessView`), parte a Eury (60 % útiles; un tipo por debajo del
  40 % no entra), tareas con aprobación (reparto de los tres hechos y gestor). Las demás son manuales y salen «Revisar» si
  su interruptor ya está encendido sin que nadie haya marcado la condición. En esa fase «Comprobado» quiere decir «se
  cumple la condición», no «encendido». Más los pasos que faltaban: festivos, hora de conexión, enlace a Google Ads.
- **D4.** El último paso de los días 1 a 3 pasa a «17b». Con la repetición real hecha, `dos_cuentas` e `interruptores` no
  salen en rojo por haber ampliado o encendido según el plan.
- **«Pegadas a mano» sin verificar (revisor, MEDIO).** `applied_event = a_mano:<usuario>` (`isByHand`, `term-labels.ts`)
  queda fuera del informe al cliente (`revision.ts`) y de lo medible (`plan.ts`; `applicableFromOtherSteps` devuelve ahora
  `appliedEvent`). `closeByHistory` también las busca: si el historial de cambios las ve, pasan a verificadas con el evento
  de Google. «Quitar la marca» (`unmarkPastedByHand`) las devuelve a «aprobada · por pegar» si el lote es el vigente de la
  cuenta (abierto o cerrado por la propia marca; si estaba cerrado, se reabre).
- **Lista de leads (revisor, BAJO).** «Sin marcar» en un contacto marcado desde una lista manda «nuevo» y el servidor quita
  la marca, salvo que ya tenga una subida a Google (se cuenta en `kept` y se dice) o se haya marcado a mano en el lead.
- **`previa-actions.ts` (revisor, BAJO):** `Object.hasOwn(KIND_INFO, k)`.

## Mejora E1-E5, E8, E9 y encendido de avisos (feature/ads-final-avisos2, 29 nov 2026)

Lo que hace seguro encender los avisos a una gestora con cuentas reales (revisión de la tanda 3 §3, veredicto final de
Fable §1.2 y §4, y el punto medio del revisor de la tanda 5). Sin migración.

- **E3 · al encender solo sale lo nuevo** (`lib/ads/encender.ts`). El interruptor pasa de falso a verdadero en una
  transacción (`UPDATE … WHERE alerts_enabled = false RETURNING`): solo marca quien lo cambia. Lo acumulado en sombra
  (interrupciones de gestor, abiertas o silenciadas, sin estado o retenidas por la causa común) pasa a
  `notify_state = 'sombra'`: sigue en Hoy y no se envía nunca. Salvo lo urgente (hechos, lanzamiento y el aviso común) de
  las últimas 24 h. Un único mensaje al dueño con la cifra y los urgentes antiguos uno a uno. Lo de «sombra» no crea tarea
  automática ni avisa de su propuesta por Telegram (`avisos-tasks.ts`).
- **Diálogo antes de encender** (`alertas-view.tsx`, `switchOnPreview`): lo que no saldrá, lo que sí, qué tipos avisan y a
  quién, los que están en «Nada», interrupciones al mes por persona (repetición de 90 días) y los tipos «no listos» por la
  tasa de útiles de Hoy. Hay que confirmar.
- **Reparto** (`avisos-rules.ts`): sin fila, los hechos, el lanzamiento y el técnico al dueño; los estadísticos, solo en
  Hoy. Un estadístico en «Nada» se calla (`muted`, estado «silencio», línea en el parte del dueño, visible para el dueño
  en «lo mío», contado aparte en la vista previa). Los protegidos nunca se callan. La regla dura sigue para «había
  destinatario y no se le puede entregar».
- **E1**: con un cambio de estado de la campaña (de quien sea) entre ayer −6 días y ahora, la parada diaria no se afirma;
  la horaria, con uno de hoy (`recentStatusChange`).
- **E2**: «sin impresiones desde las HH:00» es urgente pero no hecho (sin tarea automática).
- **E4**: texto de la causa común (facturación primero); solo se junta lo que empieza hasta 24 h después de abrirse; a las
  48 h se cierra; no cuentan las cuentas vistas hace menos de 48 h.
- **E5**: una etiqueta AW-/G- que desaparece con un GTM- en la página no es pérdida; la rama «etiqueta» no apaga el juez ni
  la estadística de términos (bloque delimitado en `terms.ts`).
- **E8**: una operación de vigilancia aplazada hoy es «crítico» en Salud. «Descargar ahora» lleva `manual: true` en el
  trabajo; **falta** la línea del registro de trabajos (`register.ts`, fuera de este lote):
  `quota: p.manual ? { cls: 'diaria' } : undefined` en los trabajos de métricas, cambios y latido.
- **E9**: cada latido guarda en el cursor de «latido» la hora de la consulta y la última hora con impresiones (7 días;
  `hourly-lag.ts`); Ajustes enseña mediana, p90 y máximo frente al margen de 2 h.
- **Vista previa (hueco 1)**: tono «peligro / no se sabe / bien» y «N sin marcar»; las respuestas reales de Hoy cuentan
  como marcas (misma cuenta y causa, de −1 a +3 días; la calibración manda).
- **G7 por regla**: tras decidir el umbral de una regla, solo esa regla vuelve a contar (`threshold_key` → regla con
  `ruleOfThreshold`); las decisiones antiguas sin regla reinician el tipo entero, como antes.

## Mejora «Datos» · Pestaña de datos por días, campaña, acción y hora (feature/ads-vista-datos, 29 nov 2026)

Petición de Enric: quien gestiona las cuentas (Eury) tiene que poder ver los datos por días y por horas desde la
herramienta, para comprobar lo que dicen los hallazgos y diagnosticar por su cuenta. **No replica Google Ads**: es una
vista acotada y de solo lectura sobre lo ya guardado. Sin migración, sin llamadas a Google y sin acciones de servidor.

- **Ruta**: `cuentas/[accountId]/datos`, sub-pestaña «Datos» entre Resumen y Términos (`ads-tabs.tsx`). Permiso `view`
  con `requirePagePermission`. El estado va en la URL: `p` (7, 14, 30, 90; por defecto 14) o `desde`/`hasta`,
  `comparar=0`, `campana` (id de Google de la campaña), `vista` (`dias`, `campanas`, `conversiones`, `horas`) y `dia`.
  Los controles son enlaces y un formulario GET: la URL se puede enlazar.
- **Puro** (`lib/ads/datos.ts`): `parsePeriod` (los «últimos N» acaban ayer, como Google Ads; con fechas a mano se puede
  incluir hoy; fechas al revés, futuro y más de 400 días se corrigen y se dice), `buildDays`, `totalsOf`,
  `compareTotals`, `campaignRows`, `actionPivot`, `hourlyDay` y `findingDatosHref`. `lib/ads/datos-csv.ts` (sin
  importaciones, también en el navegador): CSV y orden de la tabla de campañas.
- **«Sin datos» frente a 0**: un día con la cobertura confirmada (`ads_daily_coverage.complete`) y sin filas es un 0; sin
  fila de cobertura y sin filas, «sin datos» (null, «—»); a medias o sin confirmar, sus cifras con la marca; hoy, «en
  curso». Los totales suman solo los días con cifra y dicen cuántos no están completos. Por acción, una celda es 0 si el
  día tiene cifra y la acción no convirtió.
- **Cifras**: CTR, CPC y CPL se calculan sobre lo sumado (nunca la media de los días); sin conversiones no hay CPL. La
  cuota se pondera por las impresiones elegibles con `windowShare` (D5), por día y por periodo, solo con las campañas de
  Búsqueda (las de otros tipos no tienen cuota y bajarían la cobertura); si todas las filas son «menos del 10 %», se dice
  así en vez de «—».
- **Marcas de cada día**: festivos y fechas del calendario (`calendarFor`), cambios de la agencia y del cliente del
  historial (`ads_change_events`, por día local de la cuenta; con una campaña elegida, los suyos y los de toda la cuenta) y,
  con una campaña elegida, los días en que no estaba activa (`ads_campaign_status_daily`). Si el calendario o el historial
  no se pueden leer, la pantalla lo dice (no es «no hubo»).
- **Por acción**: principal (cuenta en «Conversiones») o secundaria (se enseña «Todas las conversiones»); las importadas
  (`reportingLagDays`, 2 días) y las subidas (`isBatchUpload`, hasta 10) llevan aviso y sus últimos días van con «*».
- **Por horas**: el latido solo descarga el día en curso, de 7 a 23, con unas 2 h de retraso, y se guardan 60 días. Hasta
  la última hora buena (última descarga del día − `HOURLY_LAG_HOURS`), una hora sin filas es 0; después, «—». Sin filas,
  el porqué: más de 60 días, antes de que se siguiera la cuenta, hoy aún nada o un día sin latido. Se enseña también el
  total de la descarga diaria de ese día para ver lo que el latido no llegó a ver.
- **Consultas** (`lib/ads/datos-views.ts`): todas por tenant y cuenta y con el periodo acotado. Sumas en SQL por día (el
  periodo y el anterior en una sola), por campaña, por día y acción y por hora; la cuota se lee a nivel campaña-día solo de
  Búsqueda y solo los tres campos de `ext` que hacen falta. Carga (25 cuentas, 13 meses): ver el documento de sesión.
- **Enlace desde los hallazgos**: `FindingView.datosHref` (de `findingDatosHref`): `data.from`/`data.to` de la evidencia,
  o una fecha suelta (`day`, `pauseDay`, `goneDay`) con 10 días antes y 3 después, y `campaignNativeId`; sin fechas, los
  últimos 14 días. En la tarjeta del hallazgo y en la cabecera de la pantalla Hallazgo (un diagnóstico en sombra: los 14
  días que acaban en su fecha). Los hallazgos de toda la agencia no llevan enlace.
- **CSV**: de la tabla visible, armado en el navegador; punto y coma y coma decimal (Excel en español), BOM, celda vacía
  para «sin datos» y 0 para el cero; los textos que empiezan por `= + - @` se neutralizan.
- **Gráfico**: SVG propio con la misma convención que el de Rendimiento (una escala, 2 px, comparación discontinua,
  detalle al pasar el ratón o con las flechas, líneas verticales en festivos y días con cambios). Sin dependencias.

### Segunda vuelta tras la revisión de Fable (29 nov 2026)
- **Cambios de los cinco autores**: ya no se filtra `actor_class` a agencia y cliente. Google, una herramienta (reglas
  automáticas, scripts, la API: también la pausa por landing caída de esta herramienta) y autor desconocido marcan el día
  con su etiqueta (`CHANGE_ACTOR_LABEL` en `lib/ads/datos.ts`).
- **«Ver estos datos» anclado al hallazgo**: `findingDatosHref(accountId, evidence, today, anchor)` con `anchor` = día de
  `lastSeenAt` (hora de Madrid). Sin fechas en la evidencia (18 de 22 reglas), los 14 días que acaban ese día, no hoy. Las
  reglas por horas (`data.branch === 'horas'` o `data.hours`: cuenta sin impresiones desde las HH, parada horaria, gasto
  desbocado de hoy) abren `vista=horas&dia=<ese día>`; la de conversiones a cero (`branch: 'cero'`), `vista=conversiones`.
- **Comparación honesta**: `Totals.daysGap` cuenta los días «sin datos» y «en curso». Con alguno en cualquiera de los dos
  lados, gasto, impresiones, clics y conversiones salen sin diferencia (`Delta.withheld`, «sin diferencia: hay días sin
  datos o en curso»); CTR, CPC, CPL, tasa de conversión y cuotas sí se comparan (son cocientes de lo que hay). Los días a
  medias o sin confirmar no cuentan como hueco: su marca ya lo dice.
- **Cuota perdida por presupuesto y por ranking** (`windowShare`, ponderadas por elegibles; «más del 90 %» se escribe así)
  y **tasa de conversión** (conversiones ÷ clics, sobre lo sumado) en días, campaña, totales, gráfico y CSV.

## Conexión OAuth y bloqueo de escrituras (30 nov)

Rama `feature/ads-oauth` (desde `main` e5c4978e), migración **0098** (aditiva). Petición de Enric: botón «Conectar con
Google» con SU correo (ve varias MCC y cuentas sueltas), elegir las cuentas de los clientes y «Guardar conexión», recordando
desde qué MCC se entra a cada una; sin correo dedicado de solo lectura. Como el permiso `adwords` no tiene versión de solo
lectura: «a menos que autoricemos un cambio con confirmación previa, que no se haga ningún cambio en Google Ads; la IA
nunca; bloqueo agresivo; de momento solo humanos modifican».

### Tres puntos de vista
- **Arquitecto de software:** conexión OAuth propia del módulo (no cruzar con `lib/agentes`); `connection_kind` nuevo sin
  tocar el CHECK de `auth_mode` (que sigue diciendo real / simulado / nada); un único cliente HTTP con lista de destinos;
  la ruta de acceso por cuenta en `ads_accounts` (login-customer-id) y lo descubierto en `ads_oauth_discovery`.
- **Especialista de Google Ads / operaciones de agencia:** un correo con varias MCC y cuentas sueltas necesita
  `customers:listAccessibleCustomers` + la jerarquía entera de cada gestora; una cuenta puede verse por varias MCC (ruta
  determinista y de reserva ante `USER_PERMISSION_DENIED`); canceladas y de prueba fuera; las escrituras del paquete C se
  mantienen pero siempre confirmadas por una persona; la pausa por página caída pasa a propuesta.
- **Seguridad y costes:** el token puede escribir, así que se bloquea en capas: plan guardado y billete de un solo uso,
  prueba no falsificable para `mutate`, `fetch` único con destinos permitidos, secretos OAuth fuera del alcance del resto
  del código, super_admin para conectar y para los interruptores, la IA y el planificador sin camino a lo que escribe
  (barrera transitiva), y vigilancia a posteriori de cambios por API con el correo conectado.

### Qué se hizo (resumen técnico)
- **Conexión** (`lib/ads/oauth.ts`, `lib/ads/settings.ts`, `lib/ads/client.ts`, `app/api/ads/google/{conectar,callback}`):
  cliente OAuth propio de Ads (ID guardado, secreto cifrado); permisos `adwords openid email`, sin
  `include_granted_scopes`; estado HMAC con `AUTH_SECRET` sin valor de reserva (cuenta + persona + 10 min); PKCE S256 con
  el verificador en cookie httpOnly (SameSite=Lax, solo en la ruta de vuelta, 10 min); se comprueba que el permiso
  concedido incluye Google Ads; correo del `id_token`; refresh token cifrado. Reconectar con OTRO correo revoca el
  anterior; con el MISMO no se revoca nada (revocar un token revoca todo el permiso de ese correo en la app, también el
  nuevo). Desconectar revoca en Google. `invalid_grant` → conexión «caducada», Salud crítico y aviso una vez al día.
  Errores traducidos (`OAUTH_MESSAGES`). La clave JSON de cuenta de servicio, la MCC principal, el token de desarrollador y
  la versión de la API quedan en «Avanzado». Modo «SIM»: el botón vuelve con el código «sim» sin salir a internet.
- **Descubrimiento** (`lib/ads/oauth-discovery.ts`, `lib/ads/oauth-rules.ts`): `listAccessibleCustomers` + `customer_client`
  sin tope de nivel entrando por cada cuenta con acceso directo (como mucho 60); rutas: gestoras «de arriba» primero,
  después id menor, acceso directo al final; la MCC principal (sonda y Salud) es la de arriba con más cuentas. «Elegir
  cuentas» con buscador y casillas; «Guardar conexión» sigue las elegidas y deja de seguir las desmarcadas (nada se borra).
  Con OAuth, el descubrimiento diario refresca lo visible y las rutas, pero NO da de alta cuentas. `runQuery` prueba la
  ruta siguiente ante `USER_PERMISSION_DENIED` y recuerda la que funcionó.
- **Bloqueo de escrituras** (`lib/ads/writes.ts`, `write-actions.ts`, `write-confirm.ts`, `write-ticket.ts`, `client.ts`):
  «Preparar» arma el plan (operaciones exactas tras las lecturas en vivo, ids temporales incluidos) y lo guarda
  (`ads_write_confirmations`, pendiente, huella sha256, 10 min); «Confirmar» exige la misma persona, rehace el plan con lo
  de ahora (todas las barreras) y, si la huella coincide, gasta el billete con un UPDATE atómico ANTES y FUERA de los
  reintentos y ejecuta LO GUARDADO; si algo cambió: «Algo ha cambiado en la cuenta: vuelve a revisarlo». `client.ts` solo
  deja salir `mutate` con una prueba que fabrica `consumeWriteTicket` (clase privada en un WeakSet; vale para una
  validación y UNA escritura real de esa cuenta y esas operaciones). Un intento sin prueba se bloquea, va al registro de
  errores (crítico) y avisa a Enric. Igual con la cuenta de servicio de escritura de «Avanzado».
- **Pausa de emergencia** (`lib/ads/pause-proposals.ts`): la tarea del planificador solo propone (pausar / reanudar) y
  avisa con un ENLACE al panel; una persona confirma en Ajustes → Escrituras. Las pausas activas del código anterior pasan
  a propuesta de reanudar (I4). La migración apaga `pause_enabled` para que `rollback.sh` no vuelva a pausar solo.
  **Coste aceptado:** una página caída de madrugada sigue gastando hasta que una persona confirme.
- **Autor (I2):** un cambio es «de la herramienta» solo si es del correo con el que escribe Y `client_type =
  GOOGLE_ADS_API`; lo que Enric cambie a mano con su correo es «otro autor». Vigilancia a posteriori: un cambio por API con
  el correo conectado sin fila en `ads_write_log` (±30 min) → aviso (no alarma: puede ser otra herramienta de Enric).
- **Permisos (G3):** conectar, reconectar, desconectar, cliente OAuth, elegir cuentas, interruptores, personas que pueden
  confirmar, credencial de escritura y cuentas con escritura: `users` (super_admin). Confirmar escrituras: `edit` + estar
  en `writerUserIds` + ser quien preparó el plan.
- **Integraciones de Agentes (G1):** sin `include_granted_scopes`; un canje o una renovación cuyo `scope` traiga `adwords`
  se rechaza (ni se guarda ni se usa).
- **Barreras** (`tests/arquitectura-guardrails.test.ts`): un solo `fetch(` en client.ts y 4 destinos; prueba privada y
  token sin exportar; solo settings.ts lee el refresh token; solo write-actions.ts crea planes; solo client.ts gasta
  billetes; desde lib/ai, lib/agentes, lib/operaciones, lib/core, el planificador, los avisos, el bot (`x:ads:`), las
  herramientas de IA y pause-proposals.ts no se llega (ni transitivamente) a writes.ts, write-actions.ts ni
  write-confirm.ts; G1 en integraciones; M5: la subida de conversiones no usa la conexión OAuth.
- **M4:** el script del tope de la MCC (10b) lo instala Enric a mano en Google Ads; la herramienta no lo ejecuta.
- **M5:** Data Manager (subir conversiones) nunca usa el token OAuth: sigue con su credencial aparte, apagado, línea roja.

### Alternativas descartadas
- **No hacer nada (seguir con el JSON):** seguro (Google impone la lectura) pero Enric no lo quiere y una cuenta de servicio
  en 25+ cuentas choca con el límite de 20 cuentas por correo citado en la investigación. Queda como alternativa en
  «Avanzado».
- **OAuth con un correo dedicado de solo lectura:** lo mejor en seguridad; descartado expresamente por Enric.
- **Reutilizar la conexión Google de Agentes:** cruza módulos, mezcla permisos (un revocado tumba los dos) y con
  `include_granted_scopes` el token de Integraciones podría arrastrar `adwords` (G1).
- **OAuth sin billete (solo interruptores y lista blanca):** el token puede escribir y cualquier código con la conexión
  podría llamar a `mutate`; Enric pidió bloqueo agresivo.
- **Pausa automática con aviso posterior:** incompatible con «solo humanos modifican».
- **Confirmar «vas a sustituir A por B» ANTES de ir a Google:** no se puede saber B hasta que Google responde; se confirma
  antes «vas a sustituir A» y, al volver, se dice qué cuentas seguidas dejan de verse (desviación consciente de I8).

### Auditoría (Opus, esfuerzo alto)
Veredicto «seguir con cambios»; todos los cambios obligatorios aplicados: G1 (cliente propio, sin
`include_granted_scopes`, Integraciones rechaza `adwords`), G2 (plan guardado y ejecutado tal cual, billete fuera de los
reintentos), G3 (super_admin), I1 (fetch único, prueba no falsificable, token sin exportar, barrera de lectores del
refresh token), I2 (autor por correo + client_type), I3 (sin tocar CHECK: `connection_kind`, tablas nuevas), I4
(interruptor apagado en la migración y pausas antiguas a propuesta), I5 (todo lo que tocaba la pausa automática y barrera
nueva), I6 (rutas deterministas, de reserva y recordadas, jerarquía entera, canceladas fuera, cuentas seguidas que dejan de
verse), I8 (revocar al desconectar y al cambiar de correo), M1-M3 (estado sin reserva, PKCE en cookie, permiso desmarcado,
correo del id_token, guía Interno/Publicar, `admin_policy_enforced`), M4 y M5 (por escrito y con barrera).

### Sin verificar (no se afirma como hecho)
- Si el permiso `adwords` es «sensible» y una app publicada sin verificar enseña «Google no ha verificado esta app» (límite
  de 100 usuarios). Que en «Prueba» el permiso caduque a los 7 días sale de la documentación de Google, no se ha medido.
- Forma real de `customers:listAccessibleCustomers`, del `customer_client` sin tope de nivel y del `login-customer-id` por
  cuenta: según la documentación, sin probar contra Google. El código `USER_PERMISSION_DENIED` al entrar por una MCC sin
  acceso, también.
- Si el token de desarrollador sigue siendo necesario (la investigación dice que se retiró el 9 sep 2026).
- Que `prompt=consent select_account` dé siempre un refresh token nuevo con el mismo correo.
- El `client_type` exacto que Google pone a los cambios hechos por la API (`GOOGLE_ADS_API`, según la documentación).

### Revisión de Fable como atacante (30 nov, antes de fusionar)
Arreglado: barreras G2/I5 con un grafo de importaciones de todo el código (rutas `@/` y relativas, comillas simples, dobles
o invertidas, `import()` y `require()`), lista blanca GLOBAL por nombre (también tras `import * as`) de quién crea planes,
gasta billetes, confirma y nombra la tabla de planes; rutas de API, `instrumentation.ts` y `lib/app-wiring.ts` como
puntos de entrada; `lib/ads` sin importaciones relativas; nadie fuera de client.ts construye la dirección de la API. En
client.ts, los tokens de acceso en un Map privado del módulo (antes en globalThis) y la prueba con campos `#privados`.
`connectionFor` devuelve los ajustes sin ningún secreto cifrado. «Conectar con Google» solo con POST del propio panel
(Sec-Fetch-Site / Origin del mismo origen). Si al desconectar Google no confirma la revocación, la pantalla lo dice en rojo
con dónde quitar el permiso a mano. La limpieza de planes caducados pasó a write-store.ts (write-ticket.ts solo gasta).
