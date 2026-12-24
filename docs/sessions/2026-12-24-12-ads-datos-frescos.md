# Ads: datos frescos, cupo Basic, cuenta nueva útil el primer día y avisos urgentes
**Fecha:** 2026-12-24
**Rama:** feature/ads-datos-frescos (une -a, -b y -c)
**Commit:** 269e4e12

Construyen tres agentes Opus 5.6. Fable 5.2 auditó antes el plan desde tres ángulos (datos, PPC, pantallas); decisiones y
alternativas en docs/ads/PLAN-DATOS-FRESCOS-2026-12-24.md («Versión 2»). Los dictámenes finales quedan en el registro de Brain.

## Qué se construyó
- **Cierre de ayer por cuenta** (lib/ads/cierre-rules.ts, cierre.ts): en su huso, cierre + 10 min (03:10 en Madrid), con las horas 22 y 23.
  De 00:00 al cierre no hay aviso y se conserva la última evaluación.
- **Conversiones de ayer desde las 15:00** de la cuenta en reglas y diagnóstico. Gasto, clics y estado, desde el cierre.
- **Estado cada 3 h** (08 a 20; estado-store.ts): cuenta, campañas y anuncios rechazados.
- **Cuenta sin conversiones** (accountSilence): 3 o más días maduros a cero, menos del 1 % de probabilidad en esa cuenta y clics
  normales. Sustituye a los avisos por acción. Con unas 7 al mes o menos se queda en el panel.
- **Gasto desbocado:** más de 2,1 veces el presupuesto y 1,5 veces lo típico; ya no exige conversiones típicas.
- **Cupo:** máximo de Ajustes 13.500 (en producción, 6.500 desde el 24 dic); cortacircuitos tras cupo agotado de Google
  (quota-breaker.ts), que no frena lo que confirma una persona.
- **Cuenta nueva:** 14 meses de campañas con preferencia, 92 días de búsquedas, palabras, grupos y anuncios, 28 días por horas,
  y auditoría sin esperar a la mañana. Avance en avance-descarga.ts.
- **Relleno de fondo** (backfill.ts): búsquedas y palabras hasta 396 días, por tramos, 300 operaciones al día, sin IA ni avisos.
- **Pantallas:** línea de hoy en Mi día, tarjeta «Aún no cuentan», «Poniendo al día la cuenta · n de 5» y «hace un año también bajó».

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Tope 6.500 y no 13.000: no está verificado si Google cuenta por día del Pacífico o por 24 h deslizantes.
- Se descartan la descarga de las 00:15 y las cifras de hoy por cuenta en Mi día. El año anterior solo se anota.
- Gasto desbocado a 2,1 y no 1,5 veces el presupuesto: Google puede gastar hasta el doble en un día.

- Telegram de partida: cuenta que no sirve, campaña parada o desbocada, rechazo con gasto y cuenta sin conversiones; página
  caída, lanzamiento y lead que no llega se quedan en el panel. La avería de la propia herramienta sigue yendo al dueño.
- Una racha sin conversiones es una sola tarea de la cuenta; al desplegar, la fila viva de una acción se conserva como esa tarea.
- Revisión previa sobre f812689e: descarga y cupo APROBAR, diseño APROBAR (Fable), reglas NO APROBAR (Sonnet: el aviso no se
  cerraba en cuentas pequeñas). Corregido todo; la versión final se vuelve a revisar.

## Qué verificar manualmente
- Tras la primera madrugada: Mi día con tareas a las 00:30 y ayer cerrado hacia las 03:15.
- Cupo gastado del día (previsto, unas 3.000) y avance del relleno (3-4 días para las 29 cuentas).
- Antes de encender los avisos: vista previa y saltos de los últimos 90 días. En Equipo y avisos, a Telegram para Eury y Enric
  solo cuenta que no sirve, campaña parada o desbocada, rechazo con gasto y medición rota.

## Pendientes detectados
- **Vuelta atrás con el relleno avanzado:** el `buildBatch` anterior lee todas las búsquedas guardadas (hasta 13 meses), no las de su
  ventana: lotes más pesados y conversiones de por vida más altas (protege de más). Antes de generar un lote con ese código, parar el
  proceso de términos o volver a subir la versión nueva; no hace falta borrar datos.
- Sin comprobar contra Google real: LIMIT, segments.hour por rango y la hora exacta de reinicio del cupo.
- Cuentas con conversiones subidas desde un CRM: sin ese aviso, por no conocerse su retraso.
- Otra tanda: factor de temporada, base de 26 semanas en más reglas y deriva anual.

Mapa Visual actualizado; la comprobación pasa.
