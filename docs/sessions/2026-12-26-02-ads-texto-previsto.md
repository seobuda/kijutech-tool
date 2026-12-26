# «Previsto» pasa a decir con qué se compara el gasto
**Fecha:** 2026-12-26  
**Rama:** fix/ads-texto-previsto  
**Commit:** c02477e2b79b771adcf826dfda5a508b33cd2152

## Qué se construyó
- `lib/ads/format.ts` (`contraQue`): «lo pactado» si hay acuerdo con el cliente; si no, «los presupuestos del mes».
- Lo usan Mes, Resumen, Revisión y Todas las cuentas. Mes y Resumen dicen «Pactado al mes: X» o «Presupuestos del mes: X».
- `tests/ads-v2-mes.test.ts`: solo se dice «pactado» si hay acuerdo.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Se propuso a Enric «Máximo según presupuestos diarios». Se descarta «Máximo»: hay cuentas que acaban por encima (Club Pilates Franquicias, +6 %).
- Primera vuelta (sobre `9885d51f`; Sonnet y Fable, aprobar con cambios): «presupuestos diarios» no decía que la cifra es del mes, que era la duda de Enric; pasa a «presupuestos del mes». La nota de presupuestos propuestos tampoco dice ya «lo pactado» sin acuerdo.

## Qué verificar manualmente
- En una cuenta sin acuerdo, Mes y Resumen ya no dicen «previsto».

## Pendientes detectados
ADS-TEXTO. Base 4cd9f096 (desplegada el 26 dic a la 01:01). Los veredictos y las pruebas del commit exacto quedan en el registro de Brain.
- Google Ads queda a la espera de que Eury lo pruebe. Enric pasa a la renovación y el rediseño del departamento SEO.
- Menor: conviven «pactado» y «acordado» (vista completa, títulos de avisos). Fijar una palabra en el glosario.
- Sin mirar: por qué ImpulseNutricionBarcelona, CentrosDym y CM-Iberica gastan mucho menos que sus presupuestos diarios.
- Decide Enric: juzgar el gasto con el mínimo y máximo pactados en todas las pantallas (hoy solo en Mes).

Mapa Visual: sin pasos nuevos.
