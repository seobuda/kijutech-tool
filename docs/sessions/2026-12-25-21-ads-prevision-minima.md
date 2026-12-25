# Cartera y Revisión: previsión del mes con 7 días maduros
**Fecha:** 2026-12-25  
**Rama:** fix/ads-prevision-minima  
**Commit:** 6fdf8c09b241c2fa6b2f01f56be142d2d0ed400f

## Qué se construyó
- `lib/ads/mes-v2.ts`: `prontoParaProyectar(hoy)`. Hasta el día 9 no puede haber 7 días maduros.
- `lib/ads/views.ts`: la fila de cada cuenta lleva `paceEarly`; mientras sea cierto, `projection` y `paceRatio` son `null`.
- `lib/ads/cartera-rules.ts`, `lib/ads/resumen-panel-rules.ts` y sus pantallas (Cartera, guion y paso del dinero de Revisión, Resumen): dicen «Aún es pronto» en vez de una cifra.
- Revisión: con días sin descargar tampoco afirma cómo acabará el mes.
- Pruebas: límite del día 9 y 10, con reglas puras y con una cuenta simulada en la base.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- La regla se aplica en el origen, no pantalla a pantalla: así no puede volver a haber dos criterios.
- El aviso «el mes acabará en…» no cambia: empieza el día 5, con margen de ±20 %, y ese día se edita en Ajustes. Subirlo retrasaría avisos de gasto; lo decide Enric.

## Qué verificar manualmente
- Entre el 1 y el 9 de enero, Todas las cuentas y Revisión no dicen cómo acabará el mes. Desde el 10, sí.

## Pendientes detectados
ADS-PREVISION. Base 7144995e. El veredicto de los revisores y las pruebas del commit exacto quedan en el registro de Brain.
- De Enric: responsable en 8 cuentas, cliente de Barandilux y EntrenadorPersonalOriol, conversión principal de Alicante, saldo de DataForSEO. De Eury: validar Ads.
- Sin decidir: ajuste por temporada, festivos autonómicos. `hoyScreenData` calcula 7 días que ninguna pantalla pinta (sin efecto visible).

Mapa Visual: sin pasos nuevos.
