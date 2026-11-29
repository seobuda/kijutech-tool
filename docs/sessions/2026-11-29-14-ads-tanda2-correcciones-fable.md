# Ads tanda 2: correcciones de la revisión experta (B1-B6) y del revisor (G3)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-fable-tanda2  
**Commit:** bc322aa3

## Qué se construyó
- `lib/ads/finding-rules.ts`: B1 (`weekdaySpend` con forma y desde el primer día con gasto; `accountBudgetChangeDays`;
  `monthPace` con nivel de 7 días, días tras el cambio y `pending`; `rulePacing` deja la causa `ritmo:` sin comprobar),
  B2 (`inflationSignals` con `obsAll`; tasa 1,5 con señal; alarma sola en media y sin afirmar), B6 (interrupción por el
  exceso), G3 (`BIDDING_BUDGET_MATH`: no rebaja `desbocadadia:`, `desbocadames:` ni `agotado:`).
- `lib/ads/thresholds.ts`: `medicionInfladaRatioSenal` = 1,5; `desbocadaDiaFactor` = 2,1; textos.
- `lib/ads/term-rules.ts`: `judgeOrder`, `fnv1a32`, `mixHash`, `judgeQueue`, `JUDGE_SELECT_MAX` (B3/B4); «gratis» sola
  siempre R2 y cuatro palabras más en `FREE_IS_INTENT` (B5).
- `lib/ads/term-ai.ts`, `lib/ads/terms.ts`: `judgeTerms(…, maxNew, seed)`; la cola va entera; `capped` = sin veredicto.
- `lib/ads/views.ts`, `lib/ads/findings-store.ts` (`budgetChangesByAccount`), `cartera-table.tsx`: Cartera con los
  cambios de presupuesto y «presupuesto recién cambiado».
- `lib/ads/findings.ts`: historial de cambios a 32 días. `lib/ads/diagnosis.ts`: `alarma_sola` no es hecho firme.
- `term-batch.tsx`: «quedan N términos de la cola por juzgar».
- `lib/ads/process-map.ts`: Mapa Visual actualizado (reglas 4, 8, D9, G3 y juez); comprobación OK.
- Pruebas: `tests/ads-horarias.test.ts`, `tests/ads-medicion-puja.test.ts`, `tests/ads-terminos-d7d8.test.ts`,
  `tests/ads-hallazgos.test.ts`.
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Tanda 2: correcciones de la revisión experta».

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Alarma con un cambio de acción como única señal: «Posible medición inflada» con confianza alta.
- Desbocada del día/mes y agotado: se menciona la puja sin rebajar.
- Huella FNV-1a + fmix32 (FNV a secas no mezclaba términos parecidos: la prueba dio un lote 25 de 25).
- Cartera carga 9 días de cambios de presupuesto para coincidir con la regla.
- En simulado el juez «pregunta» los 200 primeros de la cola (igual que antes).

## Qué verificar manualmente
- Cartera: la columna de previsión y la nota «presupuesto recién cambiado».
- Términos de una cuenta simulada: el texto del juez («quedan N…»).
- En el primer lote real: cuántos lotes caen en «lote anómalo» (umbral 1 de cada 10).

## Pendientes detectados
- Lo que Fable manda a la tanda 3 (festivos, guardas de la parada, días de servicio, G3 solo «aprendiendo», juez con la
  inflada, D9-2, D9-3).
- Calibrar 2,1, 1,5 y el 70 % del CRM con la repetición de 90 días.
