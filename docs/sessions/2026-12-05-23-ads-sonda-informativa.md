# Google Ads: la consulta de competidores pasa a informativa y el error de acceso a cifras deja de culpar al proyecto
**Fecha:** 2026-12-05  
**Rama:** feature/ads-rediseno  
**Commit:** 5ec59fe1

Enric pasó la sonda de compatibilidad con la cuenta real (4 dic, 11:35). Resultado, leído en producción (Ajustes →
Avanzado): 75 de 77 consultas pasan; fallan las dos previstas, `campaign_dates:date` (variante antigua de las fechas) y
`detail_auction_insights` (competidores), esta con `authorizationError.METRIC_ACCESS_DENIED`. Enric decidió quedarse con las
señales propias y pidió dos arreglos: que esa consulta no salga en rojo para siempre y corregir el texto engañoso del error.

## Qué se construyó
- `lib/ads/compat-info.ts` (nuevo, puro): consultas informativas de la sonda (hoy solo `detail_auction_insights`),
  `isInformativeProbe` y `countedFailures`.
- `lib/ads/compat.ts`: `summarizeProbe` no cuenta como fallo una informativa rechazada; texto de «a qué afecta» más claro.
- `lib/ads/dia-cero.ts`: la lista «aisladas que fallan» del día cero la deja fuera.
- `app/(dashboard)/dashboard/ads/ajustes/compat-view.tsx`: cuenta los fallos desde los resultados (vale también para una
  sonda guardada antes), pinta la informativa en gris con «de prueba: Google no lo da» y la nombra aparte en el resumen.
- `lib/ads/client.ts`: `METRIC_ACCESS_DENIED` se traduce como «Google no da estas cifras a nuestro token de desarrollador:
  las reserva a quien autoriza caso por caso. No es un fallo de la conexión.» (antes, «el proyecto de Google Cloud no tiene
  permiso para la API de Google Ads»).
- `tests/ads-subastas-sonda.test.ts`: dos pruebas nuevas.
- `docs/ESTADO.md` §6.105 (resultado de la sonda, decisión de Enric, vía futura, estos dos cambios), cabecera y cronología.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Marcarla como informativa en vez de quitarla.** Si Google concede algún día el acceso, la sonda lo dirá sola («pasa»).
  Cuesta 1 operación por pasada de sonda.
- **Se decide por el identificador de la consulta, no por una marca guardada**, para que la sonda ya guardada en producción
  deje de salir en rojo sin tener que pasarla otra vez.
- **El error pasa del código interno `proyecto` a `consulta`.** El revisor comprobó que ningún código reacciona a `proyecto`
  y que `consulta` no dispara reintentos ni variantes para este caso.

**Revisor de código:** aprobado. Aplicado: el texto del error ya no afirma que «el resto de las consultas funcionan» (la
regla es general y esa frase podría tranquilizar de más si un día afectara a otra consulta); puntuación del resumen.
**Mapa Visual:** la comprobación pasa. Batería completa: 144 archivos, 1.992 pruebas bien (antes de los retoques del
revisor; después, las 68 de los cuatro archivos afectados y tipos).

## Qué verificar manualmente
- Google Ads → Ajustes → Avanzado: el resumen de la sonda debe decir «75 de 76 pasan, 1 falla» y, aparte, 1 de prueba que
  Google no da; la fila de `detail_auction_insights` en gris. El texto del error guardado sigue siendo el antiguo hasta que
  se pase otra sonda.

## Pendientes detectados
- Un fallo de red justo en la consulta informativa también saldría en gris como «esperado» (no alimenta nada; la sonda
  repite los fallos sin código al reanudar).
- `METRIC_ACCESS_DENIED` sigue casando con la regla que detecta errores de credenciales por el texto
  (`lib/ads/avisos-rules.ts`), como antes del cambio. Hoy no es alcanzable: esa consulta solo corre en la sonda.
- Competidores por informe programado a una hoja de Google y script: sin verificar en la documentación ni probar; apuntado
  en `docs/ESTADO.md` §6.105 por si se retoma.
