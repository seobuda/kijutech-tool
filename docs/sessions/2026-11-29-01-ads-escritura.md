# Google Ads · escrituras acotadas del paquete C (decisiones 9, 10a y 10b; 14 y 24 documentadas)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-escritura (desde feature/ads-paso4)  
**Commit:** 33fb5c15

Revisor de código: «aprobar con cambios»; arreglados los 2 importantes (reanudar siempre aunque se apaguen los
interruptores; pausa ya aplicada con fallo de guardado sigue activa) y 4 menores (gemelas al deshacer, selección repetida,
datos mínimos al navegador). Pruebas: `tests/ads-escritura.test.ts` 13/13, términos, guardarraíles, seguridad y auditoría
en verde; `tsc` limpio; comprobación del mapa OK.

## Qué se construyó
Primera vez que la herramienta escribe en cuentas reales de Google Ads. Todo **apagado por defecto** (interruptor general,
por capacidad y por cuenta) y con una credencial de escritura propia (la de lectura nunca se sube de rol).

- `lib/ads/write-rules.ts` (nuevo, puro): lista blanca de escrituras (`checkMutateOperations`), barreras de las negativas
  (`negativeConflicts`, `checkApplyRequest`), pausa (`pausePlan`, `currentUrlsAllDown`, `probeVerdict`/`firewallSuspect`,
  `trackerHealthy`) y reanudación (`nextOkChecks`, `otherAuthor`, `resumeVerdict`).
- `lib/ads/client.ts`: `runMutate` = la única vía de escritura (una petición `googleAds:mutate`, `validateOnly` primero,
  `partialFailure` falso, cupo por operación, sin reintento cuando no se sabe si se aplicó). `parseMutateResponse`.
- `lib/ads/writes.ts` (nuevo): ajustes y credencial de escritura, interruptor por cuenta (con fecha de «cliente avisado»),
  `applyNegatives` / `undoNegatives` (decisión 9), `runEmergencyPauses` / reanudación / `resumePauseManually` (10a), vistas.
- `lib/ads/write-store.ts`, `lib/ads/write-queries.ts` (nuevos): tablas y lecturas en vivo (campañas, historial de la
  campaña, listas, vínculos, negativas, URL finales vigentes).
- `lib/ads/write-actions.ts` (nuevo, `'use server'`): 7 acciones con guard (`edit` para aplicar/deshacer; `admin` el resto).
- `lib/ads/sim.ts`: estado simulado de escritura en memoria y respuestas `write_*` (nunca sale a internet).
- `lib/ads/terms.ts` / `term-store.ts`: `decideProposals` no toca propuestas en una escritura en marcha; `closeByHistory`
  ignora los recursos del registro de la herramienta; `maybeCloseBatch` exportada.
- `lib/ads/register.ts`: tarea del planificador «ads pausa de emergencia» (cada 5 min, líder).
- `lib/ads/queries.ts`: tipo `WriteQueryKey` y constructor `writeq`.
- Pantallas: `ajustes/escrituras-view.tsx` (interruptores, límites, credencial, personas, cuentas, pausas con «Reanudar»,
  registro) y `cuentas/[accountId]/terminos/apply-section.tsx` («Aplicar en Google Ads» y «Deshacer»).
- `scripts/google-ads/tope-gasto-mcc.js` (decisión 10b, en MODO_PRUEBA) y `docs/ads/SCRIPT-TOPE-GASTO.md`.
- `docs/ads/ACCIONES-HUMANAS-PAQUETE-C.md` (decisiones 14 y 24).
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Paso escritura» (E.1-E.11).
- Mapa Visual (`lib/ads/process-map.ts`: 4 nodos de la calle «Escribir») y `scripts/check-architecture-map.js` (piezas,
  script y tarea). La comprobación pasa.
- Pruebas: `tests/ads-escritura.test.ts` (13), `tests/seguridad.test.ts` (7 acciones nuevas), guardarraíl de Ads
  sustituido con su motivo (`tests/arquitectura-guardrails.test.ts`), auditoría de secretos ampliada (`tests/auditoria.test.ts`).

## Migraciones aplicadas
`lib/db/migrations/0090_ads_escritura.sql` (aplicada en la base local tras `backups/backup_pre_ads_escritura_20261129.sql`).
Aditiva: `ads_write_settings`, `ads_write_accounts`, `ads_write_log` (único parcial por cuenta y carril en «enviando»),
`ads_write_lists`, `ads_emergency_pauses` (única activa por campaña). SQL completo en el archivo.

**Ojo con el `when` del journal:** la fórmula del brief (1797000000000 + NN × 1 000 000) da 1797090000000, **menor** que el
de la 0086 (1797300000000); el migrador de Drizzle salta toda migración con `when` menor que la última aplicada. Se usó
**1797700000000** (paso de 1e8 como 0084-0086: NN → 1797000000000 + (NN − 83) × 1e8). Las ramas paralelas deben
revisarlo al fusionar.

## Decisiones técnicas tomadas en auto mode
Protocolo de decisión completo, con auditoría Opus 5.5 en esfuerzo alto **antes de programar** («aprobar con cambios»:
5 graves, 12 importantes; todo en E.11):
- **Credencial:** segunda cuenta de servicio de escritura (la de lectura nunca se sube de rol), cifrada; no admite la misma
  que la de lectura.
- **Dónde van las negativas:** todas en una lista «[Kijutech] Negativas · <campaña> (<id>)» por campaña, vinculada solo a
  ella (la «etiqueta» de Enric es el nombre de la lista: las negativas de campaña no admiten etiquetas). Solo Búsqueda.
  Máx. 15 listas por cuenta (5 plazas libres). Si alguien tocó nuestra lista, no se aplica nada.
- **Atomicidad:** una sola petición `googleAds:mutate` con ids temporales; «enviando» > 10 min → «incierta» (no se reintenta).
- **Pausa:** todas las URL con gasto y todas las vigentes (en vivo) caídas y confirmadas, otra petición en el momento, sonda
  como navegador sin firmas de cortafuegos, gasto ayer u hoy, rastreador sano, campaña ENABLED, tope diario. Rastro antes
  de escribir. Si una persona la reactiva → «anulada», 7 días sin volver a pausarla.
- **Permisos:** aplicar = `edit` + lista de personas que pueden escribir (admin) + aprobación ≤ 14 días; reanudar a mano y
  todo lo demás, `admin`. Reanudar a mano funciona con el interruptor general apagado.

## Qué verificar manualmente
- Ajustes de Google Ads → «Escrituras»: todo apagado; con «SIM», encender escrituras, negativas, una cuenta y tu usuario.
- Lote de términos de «SIM · Fontanería Rápida»: aprobar una negativa → «Aplicar en Google Ads» → aparece «simulada» con
  «Deshacer»; deshacer → la propuesta queda «sacada».
- Proteger un término y comprobar que la aplicación se rechaza con el motivo.
- Que ninguna pantalla enseña la clave de escritura (solo la pista enmascarada).

## Pendientes detectados
- **Para Enric (líneas rojas de efectos reales):** crear la cuenta de servicio de escritura (rol Estándar, mejor solo en las
  cuentas que vayan a escribir), avisar a cada cliente y apuntar la fecha, hacer la **primera escritura real en una cuenta
  de prueba de la MCC**, instalar el script 10b en MODO_PRUEBA una semana, y las acciones 14 y 24.
- Pruebas de contrato del formato REST de `googleAds:mutate` y de `shared_set`/`campaign_shared_set`/`shared_criterion`
  sin verificar contra Google (v26).
- Excluir de la pausa las campañas cuyas conversiones son sobre todo llamadas (auditoría I17).
- Etiqueta «Kijutech pausa emergencia» en la campaña pausada; que la herramienta detecte la etiqueta del script 10b y avise
  por Telegram; aviso al gestor además de `notifyOwner`; enlazar `pausado_aportaba` con la pausa; doble confirmación para
  n-gramas R2.
- `tests/ads.test.ts` («procesos de la cola por cuenta») y `tests/ads-hallazgos.test.ts` («reglas diarias…») fallan
  también en `feature/ads-paso4` sin estos cambios (ajeno a esta rama; probablemente la hora o la base compartida).
