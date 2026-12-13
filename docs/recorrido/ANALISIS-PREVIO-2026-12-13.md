# Recorrido del usuario: análisis previo del repositorio (13 dic 2026)

Respuesta a las preguntas abiertas del brief de Enric «Recorrido del usuario en las webs de los clientes» (piloto
RF Serveis). Lo preparó un subagente Fable en solo lectura. Es un análisis, **no hay nada construido**. Se retoma cuando
termine el bloque SEO.

## 1. Stack y dónde encaja la ingesta
- **Stack:** Next 16 (App Router), React 19, Drizzle, Postgres 16 con pgvector, servidor en Frankfurt (UE). Caddy sirve
  un solo host.
- **Ruta de ingesta:** sería nueva (`app/api/<módulo>/eventos/route.ts`). `proxy.ts` deja `/api` fuera del control de
  sesión, así que cada ruta se protege sola.
- **Rutas públicas que ya existen:**
  - correo entrante: HMAC con marca de tiempo;
  - Resend: firma svix;
  - Telegram: secreto en cabecera;
  - cuestionario: token con hash y caducidad.
- **Lo que hoy no existe:**
  - Ninguna ruta acepta peticiones de navegadores de terceros: no hay CORS ni validación de `Origin`.
  - No hay limitador de ritmo común.
  - En el navegador no sirve un HMAC. Hace falta una clave pública por web, una lista blanca de orígenes, un tope de
    tamaño y un límite por IP.
- **Se revierte una decisión previa:** `lib/ads/lead-capture-script.ts` dice «ningún visitante de la web del cliente llega
  a nuestra herramienta». Conviene un subdominio aparte para la ingesta.
- **Modelo para la tabla de eventos:** `gsc_daily`, que está particionada por mes (migración 0060).

## 2. Conectores que ya existen

| Fuente | Tablas | Granularidad | Estado |
|---|---|---|---|
| Search Console | `gsc_*` (núcleo) | día × consulta × URL × dispositivo; 24 meses | proceso `gsc.sync` cada 6 h |
| GA4 | `perf_daily` (`lib/rendimiento`) | día × métrica × canal o fuente, **sin URL** | copia diaria |
| Google Ads | `ads_daily_*`, `ads_landing_urls` | día (y hora) × campaña × acción; sin clics sueltos | en producción |
| Leads con clic | `ads_lead_links` (gclid, gbraid, wbraid, consentimiento y campaña), `ads_lead_reconciliations` | lead | ya concilia enviado frente a contado |
| GoHighLevel | `client_leads` (núcleo) | envío de formulario | en producción sin conectar (falta el contrato del art. 28) |
| Clarity | sin tabla (`clarityInsights`, `lib/agentes/integrations.ts`) | resumen de 1-3 días con caché; **un token por cuenta, no por cliente** | herramienta `clarity_resumen` |
| PageSpeed / CrUX | `seo_speed_checks` | URL × medición | SEO Salud |

## 3. Agente SEO
- **Jefe SEO** (`lib/agentes/store.ts`).
- **Herramientas que tiene:** `seo_plan_maestro`, `seo_expediente_estrategico`, `seo_pronostico`,
  `seo_proponer_cambio_plan`, `seo_proyecto` y `buscar_conocimiento`.
- **Herramientas que no tiene asignadas:** `gsc_rendimiento`, `ga4_informe` ni `clarity_resumen`.
- Para darle una herramienta de lectura nueva basta con `registerTools` y añadirla a su lista.

## 4. Script propio o GTM
Script propio que amplíe `KijuClick` v1.1 (`lib/ads/lead-capture-script.ts`), porque ya lee gclid y UTM y respeta el
consentimiento. Donde el cliente ya tenga GTM, se carga desde GTM.

## 5. Plugin de WordPress
- Existe `integrations/wordpress-connector/kijutech-connector`, pero está apagado y en modo simulado.
- Solo tiene rutas REST, sin `wp_head`, así que hoy no inyecta scripts.
- Podría distribuir el script con un gancho nuevo, pero no hace falta para el piloto.

## 6. Teléfono y WhatsApp
- Hoy **no se registran**. La integración de GHL solo lee formularios (`forms.readonly`).
- **Campos que se guardan:** `external_id`, `form_id`, `form_name`, `page_url`, `referrer`, `channel`, `utm`,
  `has_gclid` y `submitted_at`. Nunca nombre, correo ni teléfono.
- Para la «unión probable» haría falta ampliar los permisos a contactos o conversaciones: decisión de Enric.

## 7. Dónde viviría
- **Módulo nuevo con prefijo propio** (por ejemplo `rec_`).
- No puede ir dentro de `seo`, porque necesita datos de Ads y de Rendimiento, y entre módulos solo se comparte a través
  del núcleo.
- Tampoco en el núcleo, porque añadir tablas allí necesita el OK de Enric.
- En `tests/arquitectura-guardrails.test.ts` hay que añadirlo a `MODULES` y `TABLE_PREFIXES`.
- La barrera I5 impide que una ruta de `app/api/` llegue a los archivos de escritura de Ads.

## Plan corto propuesto
- **Reutilizar:** `KijuClick`, `client_leads`, `ads_lead_links`, `gsc_daily` por URL, `perf_daily`, la cola de
  trabajos y `registerProcess`, `registerTools` y el patrón de conciliación de Ads.
- **Crear, en este orden:**
  1. Módulo y prefijo, con su interruptor apagado.
  2. Tablas de sitios (clave pública y orígenes) y de eventos, particionada por mes.
  3. Ingesta con CORS, validación de origen y límite de ritmo.
  4. Script v2 con `visit_id` y campo oculto en el formulario.
  5. Validación cruzada diaria contra GSC, GA4 y Ads.
  6. Herramienta de lectura para el Jefe SEO.
- **Para después:**
  - Clarity por cliente: hoy el token es por cuenta.
  - Teléfono y WhatsApp: no hay dato.
  - Plugin de WordPress.
- **Bloqueante antes de un cliente real:** el contrato de encargado del tratamiento (`docs/PENDIENTES-ENRIC.md`).

## Preguntas para Enric
- **Pregunta 5 del brief:** ¿quién mantiene los configuradores de RF Serveis y puede añadir eventos al `dataLayer`?
- **Clarity:** ¿un proyecto y un token por web del cliente? Hoy es uno por cuenta.
- **GoHighLevel:** ¿ampliar los permisos a contactos o conversaciones para la unión probable de llamadas y WhatsApp?
