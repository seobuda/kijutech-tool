# «Previsto» pasa a decir con qué se compara el gasto
**Fecha:** 2026-12-26  
**Rama:** fix/ads-texto-previsto  
**Commit:** 1a23d978f41dfdc7c886416c3385a8656a43292a

## Qué se construyó
- `lib/ads/format.ts` (`contraQue`): «lo pactado» si hay acuerdo con el cliente; si no, «los presupuestos diarios».
- Lo usan Mes, Resumen, Revisión y Todas las cuentas. Mes dice «Pactado: X» o «Suma de presupuestos diarios: X», las palabras que ya usaba Cartera.
- `tests/ads-v2-mes.test.ts`: solo se dice «pactado» si hay acuerdo.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Se propuso a Enric «Máximo según presupuestos diarios». Se cambia «Máximo» por «Suma de»: hay cuentas que acaban por encima (Club Pilates Franquicias, +6 %).

## Qué verificar manualmente
- En una cuenta sin acuerdo, Mes y Resumen ya no dicen «previsto».

## Pendientes detectados
ADS-TEXTO. Base 4cd9f096 (desplegada el 26 dic a la 01:01). Los veredictos y las pruebas del commit exacto quedan en el registro de Brain.
- Google Ads queda a la espera de que Eury lo pruebe. Enric pasa a la renovación y el rediseño del departamento SEO.
- Sin mirar: por qué ImpulseNutricionBarcelona, CentrosDym y CM-Iberica gastan mucho menos que sus presupuestos diarios.
- Decide Enric: juzgar el gasto con el mínimo y máximo pactados en todas las pantallas (hoy solo en Mes).

Mapa Visual: sin pasos nuevos.
