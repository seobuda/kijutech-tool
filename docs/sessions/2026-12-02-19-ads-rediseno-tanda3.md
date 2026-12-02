# Rediseño de Google Ads, tanda 3: grupos, palabras clave y anuncios, y la pestaña Rendimiento
**Fecha:** 2026-12-02  
**Rama:** feature/ads-rediseno  
**Commit:** c9520b41

## Qué se construyó
- `lib/db/migrations/0099_ads_detalle_diario.sql`, `lib/db/schema.ts` y `meta/_journal.json`: cinco tablas nuevas.
  - `ads_daily_ad_group`, `ads_daily_keyword` y `ads_daily_ad`: hechos diarios.
  - `ads_detail_entity`: la dimensión de cada pieza.
  - `ads_detail_window`: la foto de 30 días de lo no sumable.
- `lib/ads/detail-queries.ts`: las cinco consultas GAQL (aisladas, familia de sonda RQ) y sus traductores.
- `lib/ads/detail-store.ts`: guarda los hechos sustituyendo el tramo entero en una transacción. La dimensión se actualiza por upsert. La foto se guarda 90 días y los hechos, 400.
- `lib/ads/sync.ts`: `snapshotDetail` y `detailRange`, llamados dentro de `syncMetrics`. Se ejecutan una vez al día, a mediodía, con el tramo de cada nivel y aislados de todo.
- `lib/ads/quota.ts` (tipo «detalle», clase diaria), `lib/ads/compat.ts` (sonda) y `ajustes/compat-view.tsx` (etiqueta de la familia).
- `lib/ads/sim-plan.ts`: el simulado de las cinco consultas, que cuadra con la campaña.
- `lib/ads/process-map.ts`: paso `ads-detalle-diario` del Mapa Visual.
- `lib/ads/perf-rules.ts` (pura) y `lib/ads/perf-views.ts`: la mesa de trabajo por campaña, grupo, palabra clave y anuncio.
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/rendimiento/page.tsx`: la pestaña Rendimiento.
- `ads-tabs.tsx`, `account-crumb.tsx`, `components/app-shell/nav.ts` (`ADS_SEGMENT_LABELS`) y `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`: la sub-pestaña, las migas y la tabla de rutas.
- Pruebas:
  - nuevas: `tests/ads-detalle.test.ts` y `tests/ads-rendimiento.test.ts`;
  - ajustadas: `tests/ads-compat.test.ts` y `tests/ads-ux-navegacion.test.ts`.
- `docs/ESTADO.md` §6.97, la cabecera y la cronología.

## Migraciones aplicadas
`0099_ads_detalle_diario.sql` (aditiva e idempotente). En local se aplicó con `drizzle-kit migrate` tras un `pg_dump` en `backups/backup_pre_ads_detalle_20261202.sql`; en producción, con `deploy.sh --migrate`.

```sql
CREATE TABLE IF NOT EXISTS "ads_daily_ad_group" (
  "id" bigserial PRIMARY KEY,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "account_id" uuid NOT NULL REFERENCES "ads_accounts"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "campaign_native_id" varchar(24) NOT NULL,
  "ad_group_native_id" varchar(24) NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "cost" numeric(14, 2) DEFAULT '0' NOT NULL,
  "conversions" numeric(12, 2) DEFAULT '0' NOT NULL,
  "conversions_value" numeric(14, 2) DEFAULT '0' NOT NULL,
  "synced_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "ads_daily_ad_group_unique" UNIQUE ("account_id", "ad_group_native_id", "day")
);
CREATE INDEX IF NOT EXISTS "ads_daily_ad_group_account_idx" ON "ads_daily_ad_group" ("account_id", "day");
-- ads_daily_keyword: igual, con "criterion_id" varchar(24) y UNIQUE ("account_id", "ad_group_native_id", "criterion_id", "day").
-- ads_daily_ad: igual, con "ad_id" varchar(24) y UNIQUE ("account_id", "ad_group_native_id", "ad_id", "day").
-- ads_detail_entity: level ('grupo' | 'palabra' | 'anuncio'), campaign_native_id, ad_group_native_id, entity_id (''), name,
--   match_type, status, ad_type, ad_strength, final_url, updated_at; UNIQUE ("account_id", "level", "ad_group_native_id", "entity_id").
-- ads_detail_window: level ('grupo' | 'palabra'), ad_group_native_id, entity_id, snapshot_day, window_days (7 | 30), window_from,
--   window_to, impressions, clicks, impression_share, top_share, abs_top_share, rank_lost (numeric(6,4)), synced_at;
--   UNIQUE ("account_id", "level", "ad_group_native_id", "entity_id", "window_days", "snapshot_day").
```
El SQL completo y literal está en el archivo de la migración.

## Decisiones técnicas tomadas en auto mode
- **Modelo de datos según la guía §9** (auditado por Fable): hechos diarios tipados, solo filas con impresiones, métricas en columnas y no en jsonb, dimensión aparte, y foto de ventana para lo no sumable, como `ads_campaign_share`. No hizo falta otra auditoría Opus: la decisión de diseño ya estaba tomada y auditada. La revisión fue de código.
- **Descarga dentro de la pasada de métricas, una vez al día a mediodía, como la foto de la cuota.** No es vigilancia, así que su clase de cupo es «diaria». Cuesta 5 operaciones al día por cuenta.
- **Al volver a pedir un tramo se sustituye entero** (borrar e insertar en una transacción). Así una pieza que deja de tener impresiones no se queda con la cifra vieja.
- **Arreglos del revisor de la E6:**
  - aislamiento de cualquier error, no solo los de Google;
  - el último día bueno por nivel, para rellenar huecos;
  - la foto se guarda 90 días;
  - la primera carga también a mediodía.
- **«Rendimiento» es una sub-pestaña nueva y no absorbe todavía Datos y Términos** (la guía §9 lo pide). Se deja para una etapa propia, porque mover pantallas que Eury ya usa sin probar la nueva sería romper lo que funciona.
- **Arreglos del revisor de la E7:** aviso de desde qué día hay datos de cada nivel (el periodo de 90 días no suma en silencio solo los descargados), «sin descargar» por nivel con su error, nivel de calidad de la última foto de cada palabra con su fecha, y tenant en todas las consultas.
- **Migas:** «rendimiento» ya era «Rendimiento web» en otro módulo. Se añade un nombre propio solo bajo `/dashboard/ads/`, en vez de renombrar la ruta.
- **Las columnas «(30 d)» se enseñan con cualquier periodo**, con su etiqueta y la fecha de la foto. Sumar cuotas por días no da la cifra de Google.

## Qué verificar manualmente
- Tras la pasada de mediodía siguiente al despliegue, abrir CentrosDym → Rendimiento:
  - en Campañas, Grupos, Palabras clave y Anuncios, que las cifras cuadren con Google Ads en los 30 días;
  - el nivel de calidad y la concordancia de las palabras;
  - la eficacia de los anuncios.
- Antes de esa pasada, Grupos, Palabras y Anuncios deben decir «sin descargar».
- En Ajustes → compatibilidad, pasar la sonda y ver la familia «Grupos, palabras y anuncios» (5 consultas).
- Ordenar por coste y por CPL, y descargar el CSV.

## Pendientes detectados
- Las consultas «detail_*» están sin verificar con la v26 en la cuenta real. Van aisladas: si alguna falla, la pestaña lo dirá con «sin descargar» y el error quedará en el cursor de métricas.
- La pantalla aún no enseña el error de descarga de un nivel concreto (está en el cursor).
- Falta el «¿por qué?» por palabra, dispositivo y red, y que Datos y Términos entren en Rendimiento.
- Falta la carga de 90 días bajo petición, como tarea de fondo.
