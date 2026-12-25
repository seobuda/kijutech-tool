# La previsión del mes no desaparece de madrugada
**Fecha:** 2026-12-26  
**Rama:** fix/ads-prevision-de-madrugada  
**Commit:** a247e261cc7bb583893e8e1a672304c34f929619

## Qué se construyó
- `lib/ads/cierre-rules.ts` (`diaDelRitmo`): hasta las 07:00 de la cuenta, si ayer aún no está cerrado, el ritmo se calcula como la noche anterior y se dice hasta qué día llega.
- `lib/ads/views.ts`, `lib/ads/revision.ts`, `lib/ads/revision-rules.ts`: Cartera, Resumen, Revisión y Mes usan ese día (`paceHasta`).
- `lib/ads/format.ts` (`conDatosHasta`): la misma coletilla, «con datos hasta el 24 dic», en Resumen, «Resumen completo», Mes, Revisión, guion, ficha de reunión y detalle de Cartera.
- `tests/ads-v2-mes.test.ts`: horarios, día 1 y misma cifra de madrugada que la noche anterior.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- La espera acaba a las 07:00: incluye el cierre (03:10) y el repaso de las 06:30. Después, «Faltan días por descargar» vuelve a significar que algo ha fallado.
- El día 1 no se mantiene nada: ayer es de otro mes y hasta el día 10 no hay previsión.
- El aviso «el mes acabará en…» no cambia: la regla sigue esperando a tener ayer cerrado.
- «Todas las cuentas» da solo el porcentaje, sin repetir la fecha; la cabecera ya dice «Datos hasta el…».
- Primera vuelta (sobre `4a7fd29c`; Sonnet aprobar, Fable aprobar con cambios): el panel de ritmo de Cartera dice la fecha al pie; la tabla de Cartera ya no da importe ni porcentaje si falta un día o el presupuesto acaba de cambiar; en «Resumen completo» la fecha va en su línea.

## Qué verificar manualmente
- Entre las 00:00 y las 03:10, Mes y Resumen de una cuenta dan la misma cifra con su fecha.

## Pendientes detectados
ADS-MADRUGADA. Base 60744d06 (desplegada el 26 dic a las 00:15). Enric pidió el 26 dic prepararlo y publicarlo. Los veredictos y las pruebas del commit exacto quedan en el registro de Brain.
- Precisión sobre [la sesión anterior](2026-12-25-23-ads-mes-misma-prevision.md): Sonnet rechazó `d97afa5e` por una prueba sin presupuesto y aprobó `60744d06`.
- Muy estrecho, sin cambiar: un presupuesto cambiado esa misma madrugada y ya descargado no se tiene en cuenta hasta que se cierra ayer.
- Segunda vuelta (sobre `7087770d`): Sonnet y Fable aprueban. Menores sin cambiar: la tabla de Cartera ordena por un ritmo que puede no verse; la fecha al pie del panel es una sola para todas las filas.
- `tests/ads-hallazgos.test.ts` fallaba entre las 00:00 y las 03:00, también en `60744d06`: esperaba que la medición no se comprobara, y desde el 24 dic sí se comprueba con datos hasta anteayer. Corregida la prueba, no el código.
- `tests/fichas-lote-db.test.ts` («tras cancelar…») falló una vez en la batería y pasó al repetirla en las dos versiones; causa sin confirmar.
- Decide Enric: juzgar el gasto con el mínimo y máximo pactados en todas las pantallas (hoy solo en Mes).

Mapa Visual: sin pasos nuevos.
