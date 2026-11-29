# Integración del módulo Google Ads (paso 5, revisión, escritura, leads y planificación)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-integracion (desde feature/ads-paso4)  
**Commit:** 7e9c6a5a

## Qué se construyó
No hay código nuevo de producto: se fusionan con `--no-ff`, en este orden, cinco ramas ya terminadas y revisadas.

| Commit de fusión | Rama | Migración |
|---|---|---|
| 3ea2d320 | `feature/ads-paso5` | 0087 `ads_senales` (sin conflictos) |
| a2653213 | `feature/ads-revision` | 0089 `ads_revision` |
| b828861a | `feature/ads-escritura` | 0090 `ads_escritura` |
| e6c4b9b0 | `feature/ads-leads` | 0091 `ads_leads` |
| 7e9c6a5a | `feature/ads-planificacion` | 0092 `ads_planificacion` |

`feature/ads-diagnostico` (0088) **no** se fusiona: aún no ha terminado. Su número queda reservado.

Resolución de conflictos (regla: conservar lo de todas las ramas, sin reordenar lo previo):
- `lib/db/schema.ts`: cada rama añade su bloque de tablas al final; se conserva el de la integración y se añade detrás el
  de la rama entrante, en orden de fusión (paso 5 → 7 → escritura → leads → planificación).
- `lib/db/migrations/meta/_journal.json`: entradas 87, 89, 90, 91 y 92 en orden, con los `when` de la tabla de abajo.
- `lib/ads/queries.ts`: `QueryKey` une `SignalQueryKey`, `WriteQueryKey` y `PlanQueryKey`; los tres constructores
  (`sigq`, `writeq`, `planq`) y `QUERY_SOURCE` las excluye todas.
- `lib/ads/sim.ts`: la cadena `default:` de `rowsFor` prueba `auditRows ?? termRows ?? signalRows ?? writeRows ??
  planSimRows`; acuerdos simulados del paso 7 y estado de escritura, uno detrás de otro. Cada familia devuelve `null` con
  claves ajenas.
- `lib/ads/register.ts`: imports de las cuatro ramas; trabajos `ads.senales` y `ads.planificar`; tarea «ads pausa de
  emergencia», `registerReportSection('ads')`, `registerLeadCapabilities()`, `registerAdsPlanEvals()` y
  `registerAdsAgentTools()`.
- `lib/ads/sync.ts` (`ADS_JOB` y `ACCOUNT_PROCESSES`) y `lib/ads/thresholds.ts` (tipo, valores por defecto y límites): los
  del paso 5 y los del paso 10, con sus comas.
- `lib/ads/process-map.ts` y `scripts/check-architecture-map.js`: los pasos y controles de las cinco ramas.
- `tests/seguridad.test.ts`: un solo import de `lib/ads/actions` (el más completo, el del paso 5) más los de revisión,
  escritura, leads y planificación; todas las acciones de edición en `ACCIONES_EDITOR`.
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/page.tsx`: un solo `Promise.all` (detalle, auditoría, señales,
  permiso y margen) más el guion; secciones en orden: guion 1-3, auditoría, «Después del clic» (paso 5), «Planificación ·
  ¿dónde hay margen? (punto 5 del guion)» (paso 10), «Guion de revisión · 5 a 7» y hallazgos.
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/review-script.tsx`: el punto 5 ya no dice «escenarios en el paso 10»,
  sino que remite a la sección de planificación.
- `app/(dashboard)/dashboard/ads/ajustes/page.tsx`: casos de oro y escrituras en la misma página, un solo `Promise.all`.
- `docs/ads/DISENO-TECNICO-ADS.md`: los apartados «Paso revision», «Paso escritura», «Paso leads» y «Paso planificacion»
  uno tras otro, con su línea en blanco.
- `docs/ESTADO.md`: consolidado (cabecera, §6.77-§6.80, prompts, tablas y diario, panel, seguridad, pendientes, hoja de
  ruta, cronología y mapa de archivos).

**Mapa Visual:** lo traen las ramas; tras la fusión `node scripts/check-architecture-map.js` pasa («22 automatizaciones,
20 tareas del planificador, 7 prompts, 43 tablas, 115 pasos en 16 mapas»).

## Migraciones aplicadas
Antes de tocar la base: `backups/backup_pre_ads_integracion_20261129.sql` (repo principal, 34 MB).

Aplicadas en la base local con `psql -v ON_ERROR_STOP=1`, **dos veces cada una** (las dos pasadas sin error): 0087, 0089,
0090, 0091 y 0092. **No hizo falta cambiar ningún SQL**: todas son ya idempotentes (`CREATE TABLE IF NOT EXISTS`,
`CREATE [UNIQUE] INDEX IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, restricciones dentro de `CREATE TABLE` y el prompt con
`ON CONFLICT ("key") DO NOTHING`). Ninguna es destructiva. El SQL completo está en cada archivo y en el documento de sesión
de su rama.

Diario de Drizzle (`when` estrictamente crecientes; 0084-0086 sin cambios):

| idx | tag | when |
|---|---|---|
| 86 | 0086_ads_terminos | 1797300000000 |
| 87 | 0087_ads_senales | 1797400000000 |
| 88 | (reservado: `feature/ads-diagnostico`) | 1797500000000 |
| 89 | 0089_ads_revision | 1797600000000 |
| 90 | 0090_ads_escritura | 1797700000000 |
| 91 | 0091_ads_leads | 1797800000000 (la rama traía 1797091000000, menor que la 0086: Drizzle la habría saltado) |
| 92 | 0092_ads_planificacion | 1799200000000 |

## Decisiones técnicas tomadas en auto mode
- `when` de la 0091 corregido a 1797800000000 en la fusión de planificación (venía con la fórmula del brief).
- Sección de planificación de la Cuenta renombrada a «Planificación · ¿dónde hay margen? (punto 5 del guion)» para no
  tener dos títulos «5 · …» (el guion de revisión ya tiene el suyo); el punto 5 del guion remite a ella.
- La sección de planificación va entre «Después del clic» y «Guion de revisión · 5 a 7».
- Conteo de tablas de ESTADO rehecho contando `pgTable(` en el esquema: 232 (61 `ads_*`); la cifra anterior (202) se
  quedaba corta.
- Las dos pruebas «dependientes de la hora» que las ramas daban por rotas en `feature/ads-paso4` pasan en la integración:
  `tests/ads-hallazgos.test.ts` ya tiene reloj inyectado desde el paso 5 (e6ef1659), y `tests/ads.test.ts` («procesos de la
  cola…») pasa, muy probablemente porque el paso 5 hizo que `runFullSync` no vuelva a encolar la estructura
  (`noFollowUp`). No se tocaron.

## Qué verificar manualmente
- Reconstruir la imagen (no se hizo: memoria justa del PC) y abrir una cuenta simulada: «Después del clic», «Planificación ·
  ¿dónde hay margen?», guion 5 a 7, «Acuerdo de objetivos», «Mes e informe», «Planificación» y «Aprendizaje».
- Ajustes de Google Ads: casos de oro y «Escrituras» (todo apagado).
- Google Ads → «Leads y medición»: interruptores apagados; `SELECT count(*) FROM ads_lead_links;` = 0.
- IA → Prompts: aparece «Google Ads · Redactor de anuncios anclado»; pasar su examen antes de usarlo de verdad.

Resultados: `tsc --noEmit` limpio; `vitest run` completo: 97 archivos, **1197 pruebas pasan, 1 omitida, 0 fallos**;
`node scripts/check-architecture-map.js` pasa. Revisor de código sobre las resoluciones: sin graves (ver abajo).

## Pendientes detectados
- **`when` de la 0092 (1799200000000) frente a la 0088 (1797500000000)** (importante, del revisor): si esta integración
  se aplica en una base antes que la 0088, Drizzle saltará la 0088. Opciones: integrar `feature/ads-diagnostico` antes de
  desplegar (entonces vale el hueco reservado), o bajar el `when` de la 0092 (p. ej. 1797900000000) antes de aplicarla en
  producción, o dar a la 0088 un `when` mayor que 1799200000000. Se dejó 1799200000000 porque así lo fijaba el encargo.
- Integrar `feature/ads-diagnostico` (0088): resolver los mismos archivos compartidos (esquema al final, journal, mapa,
  register, simulador, consultas, seguridad, diseño) y añadir su §6.8x en ESTADO.
- En la base local, 0087-0092 están aplicadas a mano y no registradas en `__drizzle_migrations`: un `db:migrate` las
  volverá a ejecutar (son idempotentes).
- Menores del revisor: la cadena del simulador depende de que cada familia devuelva `null` con claves ajenas (comprobado
  en las cinco); los dos pases diarios (`lastLearningPass` y el de leads) usan claves distintas de `ads_settings.state`.
- Los pendientes de cada rama siguen en sus documentos de sesión y en ESTADO §16.
