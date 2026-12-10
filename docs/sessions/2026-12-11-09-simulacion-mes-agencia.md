# Simulación de un mes de agencia (bloque B del plan de la noche del 11 dic)
**Fecha:** 2026-12-11  
**Rama:** test/simulacion-mes-agencia  
**Commit:** 82f97067

## Qué se construyó
- `tests/simulacion-mes-agencia.test.ts` (nuevo): 30 días simulados (14 sep - 13 oct 2026) de la agencia autónoma en una
  cuenta con los 8 interruptores `agencia_*` encendidos y una cuenta de control apagada con los mismos sucesos; invariantes
  cada día y resumen del mes impreso y comprobado. Más una cuenta aparte que mide la ráfaga dentro de la caché del tope.
- `docs/SIMULACION-MES-AGENCIA.md` (nuevo): cómo se simula, escenario día a día, resumen, fallos encontrados, decisiones
  para Enric y lo que no se puede probar.
- `lib/ai/budget.ts`: gancho solo para pruebas `_setBudgetClock` (el gasto del día y del mes se suma con la fecha
  simulada); sin él, igual que antes.
- `lib/operaciones/verify.ts`: `verifyFailuresSince` con `gte()` (antes, `Date` en `sql` crudo → error; las alarmas de la
  agencia nunca se abrían).
- `lib/ai/quality/mechanic.ts`: `clusterFailures` con `gte()` (el mismo fallo; el mecánico no agrupaba suspensos).
- `lib/agentes/learning/corrections.ts`: `recordCorrection` ignora lo decidido por plazo vencido.
- `tests/agencia-fase1/2/3.test.ts`: una prueba por fallo, escrita antes del arreglo (fallaban y ahora pasan).
- `docs/ESTADO.md`: §6.112, línea de cronología y cabecera.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Reloj simulado** con el `Date` falso de Vitest (solo `Date`, sin esperas reales) en un periodo pasado, para que las
  filas fechadas por `now()` de la base queden siempre «después» y se puedan sellar con la hora simulada. Alternativa
  descartada: pasar `now` por parámetro a cada función (muchas usan `new Date()` por dentro; habría que cambiar código de
  producción solo para la prueba).
- **Gancho `_setBudgetClock`** en `budget.ts` en vez de cambiar la firma de `getSpend`: mismo patrón que `_setJudgeCall`,
  sin efecto en producción.
- **Interruptores con filas reales** de `ops_automations` y `wireApp()` en lugar de interceptar el lector, para probar
  el camino de verdad.
- **Telegram con token `SIM:`** (simulador ya existente) para que los avisos a delegados se «entreguen» sin internet.
- **Arreglo de `recordCorrection`**: solo se ignora `how === 'plazo'`; la comprobación fallida (`'sistema'`) sigue
  enseñando, como estaba diseñado.
- **Caché del tope en ráfagas:** no lo he cambiado (cambia el comportamiento del tope); queda como decisión de Enric.

## Qué verificar manualmente
- Nada en el navegador (no cambia ninguna pantalla).
- Con `agencia_alarmas` encendido en una cuenta de pruebas: Operaciones → Salud debe mostrar las alarmas de la agencia
  (antes del arreglo fallaban en silencio; en los logs salía «[salud] alarmas de la agencia: … Received an instance of Date»).
- Leer «Para que decida Enric» en `docs/SIMULACION-MES-AGENCIA.md`.

## Pendientes detectados
- Decisión sobre la ráfaga dentro de la caché del tope (15 de 15 llamadas entraron con tope de 3 $: +50 %).
- Observaciones de gravedad baja (detalle en el documento): coste de `runApprovedStep` fuera de `agt_goal_turns`;
  `paso_objetivo` guardado como `enviar`; `getTrustStats` y `judgeSpentToday` con el reloj real.
- Revisor de código (Sonnet): APROBAR; los 2 hallazgos medios (aserción de que existe la salida de Telegram y limitación
  del bloqueo de `fetch` anotada) y 2 leves (límite en la prueba de ráfaga, `try/finally` en la prueba de la fase 1)
  arreglados; el leve del sellado de fechas, anotado.
- Mapa Visual: sin cambios (no hay piezas nuevas del sistema); la comprobación pasa.
