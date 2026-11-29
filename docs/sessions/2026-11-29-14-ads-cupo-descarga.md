# Google Ads · lote 3A «Cupo y descarga»
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t3-cupo (sale de `a26820b1`, integración de la tanda 2 sin desplegar)  
**Commit:** 13442f29

## Qué se construyó
Lote 3A del plan `docs/ads/PLAN-HASTA-CUENTA-REAL.md` (R1, R2, R3, R5, R7, R8 y N4), requisito duro para conectar la
primera cuenta real. Detalle en `docs/ads/DISENO-TECNICO-ADS.md`, apartado «Mejora R1 R2 R3 R5 R7 R8 N4».

- `lib/ads/quota.ts` (nuevo, puro): clases de cupo (vigilancia 100 %, diaria 85 %, fondo 60 % del tope propio), tipo de
  trabajo por clave de consulta, consumo estimado por cuenta, previsión del día, ventana tras el reinicio del cupo y pasadas
  de métricas por reloj.
- `lib/ads/quota-view.ts` (nuevo): lo que enseña Ajustes del cupo.
- `lib/ads/store.ts`: `admitUsage` (suma solo si cabe, en una sentencia; R8), `recordDeferred`, `getUsage` con desglose,
  `usageHistory`, `mergeSyncCursor`, `sumDaily`, `spendByChannel`; cuentas reales nuevas sin seguir (R2).
- `lib/ads/client.ts`: `runQuery` con clase, tipo y tope del tipo; `requestSignal` (R3).
- `lib/ads/queries.ts`: variante mínima de `campaign_daily`, `conversion_daily` y `campaign_hourly` (R7).
- `lib/ads/sync.ts`: histórico en dos fases, repaso de conversiones tardías (`syncRepaso`), respaldo mínimo
  (`criticalRows`), métricas por reloj, primera ejecución en la ventana, trabajos `ads.repaso` y `ads.sonda`.
- `lib/ads/compat.ts`: sonda como trabajo, dos cuentas, progreso cada 10 consultas y reanudación; `queueProbeNow`.
- `lib/ads/register.ts`: trabajos `ads.repaso` y `ads.sonda`, pasadas de métricas 06:30/13:00/19:00, auditoría tras el
  histórico en la ventana.
- `lib/ads/settings.ts`, `lib/ads/actions.ts`: tope del histórico antiguo editable; el botón de la sonda la encola.
- `lib/ads/audit.ts`, `lib/ads/plan.ts`: «Repetir»/«Rehacer» en clase «fondo».
- `app/(dashboard)/dashboard/ads/ajustes/ajustes-view.tsx`: sección «Cupo de operaciones de hoy» (por clase y tipo,
  aplazado, previsión, últimos 7 días, respaldo mínimo en uso), campo del histórico antiguo y aviso de coste al seguir una
  cuenta; `page.tsx` le pasa los datos; `compat-view.tsx`: progreso, segunda cuenta, «pasa con datos» frente a «sin filas».
- `lib/db/schema.ts` + `lib/db/migrations/0095_ads_cupo_clases.sql`: columna `ads_api_usage.by_kind`.
- `lib/ads/process-map.ts`: nodos «Cupo por clases» y «Repaso», y métricas, histórico y sonda al día.
- `tests/ads-cupo.test.ts` (nuevo), `tests/ads-compat.test.ts` y `tests/ads.test.ts` adaptados.

## Migraciones aplicadas
`0095_ads_cupo_clases.sql` (aplicada dos veces en local, idempotente; backup previo en
`backups/backup_pre_ads_cupo_20261129.sql`):

```sql
ALTER TABLE "ads_api_usage" ADD COLUMN IF NOT EXISTS "by_kind" jsonb DEFAULT '{}'::jsonb NOT NULL;
```

## Decisiones técnicas tomadas en auto mode
- **Tipo de trabajo deducido de la clave de la consulta** (`kindForQuery`): auditoría, términos, señales, planificación,
  diagnóstico y lecturas de la escritura caen en su clase sin tocar su código; `writes.ts` no se toca y su reserva de
  emergencia sigue intacta (clase vigilancia sobre su tope ampliado).
- **Tope del histórico antiguo en `ads_settings.state`**, no en una columna: la migración se queda en una sola columna.
- **Repaso en el cursor de «métricas»**, no en una fuente nueva: `ads_sync_state.source` tiene un CHECK cerrado y ampliarlo
  es quitar y poner una restricción (línea roja). El repaso no toca la salud de la fuente.
- **Métricas por reloj** en la tarea del planificador (06:30, 13:00, 19:00 de Madrid; solo la última vencida) y la
  programación periódica de `ads.sincronizar` se apaga «por el sistema». La fuente «métricas» se da por atrasada a las 16 h
  (`expectedEveryMinutes` 480) por la noche de 11,5 h.
- **Cuentas reales que vuelven a estar activas no se siguen solas** (antes sí): también costarían cupo sin permiso.
- **Respaldo mínimo: lo que falta queda en null**, no se conserva el valor anterior (honestidad «sin dato»). La marca del
  día evita gastar una operación por pasada en la completa; al día siguiente se vuelve a probar.
- **Sonda con dos cuentas**: la segunda solo repite lo que pasó sin filas (cero operaciones de más si todo tenía datos).
  Sin gasto todavía, una sola cuenta.
- **«Probar conexión», lista de cuentas y lecturas de la escritura = vigilancia**; diagnóstico = diaria.
- **Arreglos del revisor:** con la variante mínima, lo que no trae no pisa lo guardado (`upsert` parcial con `coalesce` y
  `ext` fusionado; un día nuevo sí queda «sin dato»); una consulta de la sonda cortada por el tiempo del trabajo queda «sin
  probar», no «falla», y la reanudación sigue con las mismas dos cuentas; una cuenta recién seguida encola su pasada de
  métricas al momento; el repaso aplazado por cupo se reprograma a la ventana del siguiente reinicio; la marca de la
  versión mínima se pone y se quita por clave (atómica); el histórico no se vuelve a encolar cada hora con su tope gastado.
- **Régimen estimado 67 operaciones por cuenta y día** (el plan daba 73-86 con 5 pasadas de métricas; R1.4 ahorra 10).

## Pruebas
- `tests/ads-cupo.test.ts`: 13 pruebas (primer día con 25 cuentas, corte y reanudación del histórico sin duplicar, sonda
  reanudada, cambio de hora, respaldo mínimo y upsert parcial, repaso y su reprogramación, procesos por reloj y ventana).
- Batería en serie (`tests/ads*.test.ts`, `seguridad`, `arquitectura-guardrails`): 470 pasan y 1 falla, intermitente:
  `ads-diagnostico` («sombra…»), que sola pasa (36/36) y en la tanda anterior también pasó (base compartida). 11 `todo`.
- `tsc --noEmit`: sin errores. `node scripts/check-architecture-map.js`: «Mapa Visual OK» (mapa actualizado).
- Revisor de código: «aprobar con cambios»; 0 graves, 4 importantes y 4 menores. Arreglados los 4 importantes y los
  menores 5, 7 y 8. El 6 queda como está: la fila de `ads_sync_state` que crea la nota de la variante se escribe dentro de
  la misma pasada, que acaba en `markSyncOk` o `markSyncFail`; son unas 25 escrituras por hora.

## Qué verificar manualmente
- Ajustes de Google Ads en modo SIM: la sección «Cupo de operaciones de hoy» se ve, con clases, aplazado y previsión; el
  campo «Operaciones al día para el histórico antiguo» se guarda.
- Sonda: «Pasar la sonda» dice que queda en cola; al recargar tras unos minutos sale la tabla con «pasa con datos» o
  «pasa, sin filas: lectura sin probar» y las dos cuentas.
- Con la conexión real (día de la cuenta real): las cuentas llegan sin seguir; al activar una, el aviso de coste.
- En la base: `SELECT day, operations, by_kind FROM ads_api_usage ORDER BY day DESC LIMIT 3;` cuadra el desglose.
- Salud: la programación de `ads.sincronizar` por cuenta aparece apagada «por el sistema» y las métricas siguen llegando a
  las 06:30, 13:00 y 19:00.

## Pendientes detectados
- R4 (apagado ordenado de la cola) sigue pendiente de Enric: un despliegue a mitad de `ads.sonda` la pierde, pero ahora
  la siguiente sigue desde la última consulta guardada.
- Las cifras de consumo por cuenta son estimaciones: medirlas el día de la cuenta real (paso 6 y 8 de la lista del plan) y
  ajustar `REGIME_PER_ACCOUNT`.
- El simulador responde lo mismo a la variante mínima que a la completa (no quita columnas): la prueba solo comprueba el
  cambio de variante, no que se guarden nulls.
- `health.ts` (lote 3B) podría usar el desglose por clase para avisar cuando la vigilancia se acerque al tope.
