# Alta de HighLevel para Google Ads: guía práctica

**Encargo:** ADS-17-ADSFLOW · **Fecha:** 2026-12-17 · **Para:** Enric y quien dé de alta un cliente
**Estado:** guía de activación futura. **No activa nada y no certifica producción.** Lo marcado «sin verificar» no se
ha probado contra una subcuenta real. El código citado está en la copia de trabajo de `codex/ads-departamento-17`.

## La idea en una frase

HighLevel ya mueve el contacto por el embudo, avisa al equipo y puede subir la conversión offline a Google. Lo natural es
**dejar esas tres cosas en HighLevel con una fuente única** de subida. Brain no reimplementa el CRM: lee formularios,
embudos y oportunidades, recibe eventos de etapa (si se enciende) y mide. Brain sube solo si se elige expresamente como
fuente y nunca a la vez que HighLevel. Hoy no hay ninguna integración real activada.

**Los eventos de etapa no cambian nada solos.** No alteran la marca del lead (`ads_lead_links.stage`), no suben
conversiones a Google, no escriben en HighLevel y no encienden la subida offline. Solo alimentan informes.

## 1. Lo mínimo para empezar (solo lectura, sin webhook)

| Paso | Dónde | Qué |
|---|---|---|
| 1 | HighLevel | El formulario está en la landing y recibe envíos. |
| 2 | HighLevel → Settings → Business Profile | Copia el **ID de la subcuenta** (Location ID). |
| 3 | HighLevel → Settings → Private Integrations | Token con **`forms.readonly`**. Añade **`opportunities.readonly`** solo si Brain debe leer embudos y oportunidades. Ningún permiso de escritura. |
| 4 | Brain → ficha del cliente → Webs y cuentas → Conexiones | Pega ID y token (solo admin). Se guarda cifrado y se muestra enmascarado. |
| 5 | Brain → Ads → Leads del cliente | Asigna cada formulario a su cuenta (y, si quieres, a una campaña). Pulsa **Simular** antes de guardar. |

Permisos según la documentación oficial (nombres comprobados en ella, no en una subcuenta):

| Llamada | Método y versión | Permiso | Documentación |
|---|---|---|---|
| Envíos de formularios | `GET /forms/submissions`, `Version: 2021-07-28` | `forms.readonly` | [Get Forms Submissions](https://marketplace.gohighlevel.com/docs/2021-07-28/ghl/forms/get-forms-submissions/index.html) |
| Lista de formularios | `GET /forms/` (páginas de 50 con `skip`, tope 500) | `forms.readonly` | misma familia |
| Búsqueda de oportunidades | `POST /opportunities/search`, `Version: v3` | `opportunities.readonly` | [Search Opportunities Advanced](https://marketplace.gohighlevel.com/docs/ghl/opportunities/search-opportunities-advanced) |
| Embudos y etapas | `GET /opportunities/pipelines`, `Version: 2021-07-28` | `opportunities.readonly` | — |

La búsqueda es un **POST de lectura**: el filtro va en el cuerpo y no modifica nada. Brain solo envía
`{ locationId, page, limit }` (lista cerrada en `lib/ads/opportunities/ghl.ts`). Sustituye al `GET /opportunities/search`
antiguo, que paginaba por cursor. Si el token no tiene el permiso, Brain lo explica y no lo pide.

Campos ocultos del formulario que lee el código (`lib/core/leads-rules.ts`), rellenados por el script de la landing:
`gclid`, `gbraid`, `wbraid`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `kj_cid`,
`kj_consent`, `kj_cp` y `kj_ct`. Sin identificador de clic ni `kj_consent` = `granted`, no se sube nada a Google.

## 2. Embudos: uno o varios por cliente, sin suponer etapas

Cada cliente tiene sus embudos y cada embudo sus etapas. Brain no fija ninguno:

- Hasta **10 embudos por cliente** y **30 etapas por embudo**. Cada embudo se configura y se enciende por separado.
- Cada etapa es `step` (intermedia), `qualified` (la que **ese negocio** considera cualificada) o `won` (venta, como
  mucho una).
- **Nunca se supone asistencia.** `qualified` puede ser una visita, una demo o una reunión; lo decide la configuración.
  Una etapa saltada no se da por hecha; una venta sin etapa cualificada observada no cuenta como cualificada.
- Los nombres e IDs se pueden precargar desde «Get Pipelines» (acción admin, opt-in manual, sin guardar nada).

Dos ejemplos sintéticos y **separados** (`lib/ads/stages/model.ts`). No son plantillas para copiar:

| Ejemplo | Etapas | Cualificada | Venta |
|---|---|---|---|
| **B2B** (`stageDemoB2B`) | Lead entrante → Llamada de descubrimiento → Demo realizada → Propuesta enviada → Negociación → Contrato firmado | Demo realizada | Contrato firmado |
| **Clase gratuita** (`stageDemo`) | Reserva de plaza → Confirmó asistencia → Asistió a la clase → Propuesta enviada → Compró el curso | Asistió a la clase | Compró el curso |

En la clase, «Asistió» puede moverla un workflow nativo con disparador *Appointment Status* = `showed`. Es una opción de
ese negocio, no una regla.

**Pares de etapas.** El informe da todas las parejas A→B del orden configurado, contiguas o no. `both` cuenta
oportunidades con un evento en B posterior a uno en A, **ambos con hora exacta** y sin empate. `rate` = `both` / quienes
llegaron a A. Las de orden dudoso (hora observada o misma hora) van aparte, en `uncertain`, y no suman a la tasa.

## 3. Una sola fuente de subida offline (lo recomendado: HighLevel)

| Opción | Cuándo | Riesgo |
|---|---|---|
| **HighLevel sube** (acción [Google AdWords](https://help.gohighlevel.com/support/solutions/articles/155000003368-workflow-action-google-adwords) del workflow) | Lo natural: el embudo, los avisos y la subida viven en HighLevel. Disparador [Pipeline Stage Changed](https://help.gohighlevel.com/support/solutions/articles/155000002493-workflow-trigger-pipeline-stage-changed) filtrado por embudo y etapa. | Brain no ve los rechazos de Google; solo mide. |
| **Brain sube** (cola de subidas de Ads) | Solo si hace falta consentimiento, deduplicación por clic y registro de rechazos en un sitio. | La marca del lead la pone una persona; los eventos de etapa no la cambian. |

Se elige **una** por cliente y acción de conversión y se apunta en la ficha. Si las dos suben la misma conversión,
Google la cuenta dos veces. **Hoy no se activa ninguna**: la subida desde Brain sigue apagada y cualquier subida real es
línea roja (OK de Enric).

## 4. Eventos de etapa: contrato (`POST /api/ads/ghl/events`)

Código: `app/api/ads/ghl/events/route.ts` → `lib/ads/stages/webhook.ts` (lectura y firma) → `lib/ads/stages/store.ts`
(puertas y guardado, tablas de la migración 0115). **Apagada:** sin `ADS_GHL_EVENTS_ENABLED=1` responde 404.

`Content-Type: application/json`, cuerpo ≤ 64 KB. El canal lo decide la cabecera; nunca se prueba uno tras fallar otro.

**a) App del Marketplace (firmado).** Cabecera `X-GHL-Signature`: Ed25519 sobre el cuerpo exacto, con la clave pública
de la [guía de webhooks](https://marketplace.gohighlevel.com/docs/webhook/WebhookIntegrationGuide/). La clave antigua
vale hasta el **21 dic 2026 07:30 UTC**; la RSA (`X-WH-Signature`) no se acepta. Firma presente y mala → 401, aunque haya
Bearer. Eventos: `OpportunityCreate`, `OpportunityStageUpdate`, `OpportunityStatusUpdate`; los demás → 200 ignorado. Se
leen `type`, `locationId`, `id`, `pipelineId`, `pipelineStageId`, `status`, `contactId` y `webhookId` (como id de
evento); el resto se descarta. `dateAdded` es el alta de la oportunidad, no el cambio: la hora es la de recepción
(`observed`).

**b) Workflow del cliente (acción Webhook).** Cabecera `Authorization: Bearer <secreto>`. JSON cerrado (otra clave → 400):

```json
{
  "locationId": "<id de la subcuenta>",
  "pipelineId": "<id del embudo>",
  "stageId": "<id de la etapa>",
  "opportunityId": "<id de la oportunidad>",
  "eventId": "<id único de este cambio>",
  "occurredAt": "2026-12-17T10:15:00Z",
  "status": "open",
  "submissionId": "<opcional: id del envío del formulario>",
  "contactId": "<opcional>"
}
```

`status`: `open`, `won`, `lost` o `abandoned`. `occurredAt`: ISO 8601 con zona, ≤ 5 min en el futuro y ≤ 180 días
atrás (hora `exact`). IDs de 1–128 caracteres `[A-Za-z0-9_.:-]`. **No se documentan aquí las variables de plantilla de
HighLevel** (`{{…}}`) para rellenar cada valor: se eligen en el selector de la acción dentro de la subcuenta y se
comprueban con un envío de prueba. Que el workflow pueda dar un `eventId` único y el `submissionId` está sin verificar.

**Respuestas** (nunca repiten el cuerpo): 200 `{ ok, duplicate?, ignored? }` · 400 inválido · 401 sin autenticación ·
404 apagado · 413 grande · 415 no JSON · 500 fallo interno (HighLevel reintenta). Los registros solo llevan canal y tipo
de error.

### Autorización (puertas del almacén, en orden)

1. La `locationId` está conectada a **un solo** cliente en toda la base. Si no: firmado → ignorado; workflow → 401.
2. Workflow: secreto propio del cliente (32–256 caracteres `[A-Za-z0-9_-]`). Brain guarda solo su hash SHA-256 y lo
   compara en tiempo constante. El valor se muestra **una vez** al crearlo; crear, rotar y revocar es de admin. El
   tenant y el cliente salen de la subcuenta en el servidor, nunca del cuerpo ni de la URL.
3. Cliente autorizado para leads en Ads, embudo configurado y **encendido**, etapa de su lista. Si no → ignorado.
4. Deduplicación (abajo) y enlace con el lead. Lead suprimido → ignorado sin guardar.

Permisos en Brain: ver configuración, informe e impacto y simular = `view`. Guardar o borrar embudos, secreto, borrar
eventos y leer embudos de HighLevel = `admin`.

### Deduplicación

Transacción con candado por cliente y oportunidad. Es duplicado si coincide el `eventId` (el `webhookId` en el
Marketplace), el contenido (embudo, etapa, estado, oportunidad, hora) o si repite la etapa y el estado del evento
anterior de la oportunidad. Firmado sin `webhookId`: una etapa y estado ya vistos en esa oportunidad es duplicado, en
cualquier fecha. Oportunidad, evento y contenido se guardan como HMAC-SHA256 con **cliente y subcuenta** como contexto: ni
la subcuenta, ni el contacto, ni los ids en claro. Si el cliente se reconecta a otra subcuenta, sus eventos nuevos no
heredan enlaces ni anti-reenvío de la anterior. Cambiar `AUTH_SECRET` rompe esa continuidad (sin verificar). La autoría
guardada nunca es un correo. Al navegador solo llegan agregados y nombres de etapa, cuenta, campaña y formulario.

Enlace con el lead: `submissionId` exacto (`exacto`), heredado de un evento anterior único (`heredado`), sin envío
(`sin_envio`), no encontrado (`no_encontrado`) o conflicto (`ambiguo`, sin enlace). Nunca se elige entre dos.

### Límites

| Qué | Límite |
|---|---|
| Embudos por cliente · etapas por embudo | 10 · 30 |
| Informe | hasta 400 días y 50.000 eventos (`truncated` si se pasa) |
| Simulador | hasta 500 eventos, en memoria |
| Búsqueda de oportunidades | páginas de 100, máximo 30 y `page × limit ≤ 10.000` (`truncated`) |
| Embudos leídos de HighLevel | 50 |
| 429 de HighLevel | espera 11 s, hasta 3 reintentos |
| Retención de eventos | la de leads de la cuenta; la purga diaria borra caducados, no autorizados y suprimidos |

## 5. Activación futura: lista en orden

Ninguna integración real está activada. Cada paso respeta su control (CLAUDE.md, «Reglas de autonomía» y
[Despliegue](../DESPLIEGUE.md)).

1. Migración **0115** (aditiva): migrada y verificada **solo en dos bases efímeras**. En producción sigue pendiente, como
   decisión aparte.
2. Pantalla (hecho en la rama, sin publicar): Ads → Leads del cliente tiene un selector de vistas («Leads y calidad»,
   «Embudo del CRM», «Formularios GoHighLevel»). `StagesView` usa las acciones reales de `lib/ads/stages`, con permiso,
   tenant y cliente en el servidor. Los ejemplos van aparte, calculados en el navegador. Incluye leer embudos de HighLevel
   («Get Pipelines», `admin`, a petición), simular, comparar dos etapas cualesquiera e impacto. Abrir la pantalla no
   llama a HighLevel ni crea secretos.
3. Conexión del cliente con `forms.readonly` y, para embudos, `opportunities.readonly`. Cliente autorizado para leads.
4. Configurar el embudo (precarga desde «Get Pipelines»), **Simular** y encenderlo.
5. Elegir canal: workflow (secreto de admin, pegado en la acción) o Marketplace (app registrada). Coste de la acción
   Webhook según plan: sin verificar; no supongas el plan.
6. `ADS_GHL_EVENTS_ENABLED=1` en el servidor: cambio de entorno y despliegue, con OK de Enric (riesgo alto).
7. Prueba de punta a punta solo con «Pruebas Kiju» y datos de Kijutech, nunca con un cliente real.

## 6. Sin conexión: CSV

Si el cliente no da token, exporta de HighLevel un CSV **anonimizado**: `ref` (opaca) y `alta` obligatorias; `etapa`,
`estado` (won/lost), `fecha_etapa`, `fecha_estado`, `envio`, `valor` y `embudo` opcionales. Brain lo lee en memoria
(`lib/ads/opportunities/csv.ts`) y rechaza el archivo si trae columnas personales, o la fila si una celda parece un
correo o un teléfono. Sirve para medir, no para subir: sin `gclid` no hay subida offline.

## 7. Simulación antes de nada

- **Formularios:** Ads → Leads → Simular, con envíos `SIM-…` (`lib/ads/ghl/rules.ts`, `simulateDeliveries`).
- **Etapas:** el simulador usa el ejemplo, el embudo guardado o uno propuesto con eventos sintéticos; no guarda ni llama a
  nadie (`simulateStages`).
- **Recorrido del clic:** traza simulada de la cuenta (`lib/ads/trace/simulate.ts`).

## 8. Límites y lo que no está verificado

- Brain **solo lee** HighLevel: no crea contactos, no mueve etapas, no edita workflows.
- Sin probar contra una subcuenta real: la firma byte a byte; los campos de `OpportunityStatusUpdate` y si `webhookId`
  llega en los tres eventos; la cabecera literal `v3` y el nombre del total (`total` o `meta.total`); la paginación de
  `/forms/` por encima de 50; si Private Integrations ofrece ambos permisos en todos los planes.
- Eventos firmados sin `webhookId`: un reenvío tardío de una etapa antigua puede guardarse otra vez.
- `client_leads` no guarda la subcuenta: el envío exacto se busca en todo el cliente (ids de envío únicos, sin comprobar).
- La conciliación de enlaces (`lib/ads/stages/reconcile.ts`) se invoca desde syncStageLinks durante el mantenimiento de leads. Requiere activación y autorización.
- Ventana de subida offline de Google y comportamiento con `gbraid`/`wbraid`: según la documentación de Google, sin probar.
- Un cambio de etapa en HighLevel exige actualizar el embudo en Brain y el filtro del workflow.
- Con consentimiento `denied` o ausente no se sube nada, venga de donde venga.
