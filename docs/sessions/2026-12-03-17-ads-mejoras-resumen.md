# Google Ads: mejoras puntuales del Resumen y del chat
**Fecha:** 2026-12-03
**Rama:** feature/ads-rediseno
**Commit:** (el de este cierre)

## Qué se construyó
- `cuentas/[accountId]/campaigns-toggle.tsx` y `estado-view.tsx`: la tabla de campañas del Resumen enseña por defecto solo las activas, con un botón para ver también las que están en pausa.
- `cuentas/[accountId]/watch-panel.tsx` y `resumen-top.tsx`: «Vigilancia de la cuenta» (antes «Reglas», plegado al final) pasa arriba, a la derecha de «En pocas palabras». Lleva un donut, la lista por gravedad y 3 comprobaciones a la vista.
- `expert-ask.tsx`: las respuestas del chat van plegadas; se despliega la que se pulsa.
- `tests/ads-vigilancia.test.ts` (nueva); `tests/ads-ficha.test.ts`, `tests/ads-ux-vistas.test.ts` y `tests/ads.test.ts` ajustadas.
- `docs/ESTADO.md` §6.102. El Mapa Visual no cambia (sin procesos, tablas ni prompts nuevos); la comprobación pasa.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Nombre «Vigilancia de la cuenta»:** Enric pidió otro nombre para «Reglas» y la describió como «un ente de seguridad que monitoriza». Las palabras pasan a «con problema», «sin comprobar» y «bien» (antes «con hallazgo», que no se entendía).
- **El resto de comprobaciones se despliega dentro de la tarjeta, con scroll propio,** para no alargar la página.
- **Rendimiento no oculta lo que está en pausa.** Ahí las filas son las que tuvieron impresiones en el periodo, y ocultarlas descuadraría los totales. Queda como pregunta para Enric.

## Qué verificar manualmente
- Resumen de CentrosDym:
  - arriba, «En pocas palabras» y «Vigilancia de la cuenta» lado a lado, con el donut;
  - en Campañas, solo la activa y el botón «Ver también las 4 en pausa».
- «Pregunta a la IA»: las preguntas anteriores salen plegadas y se abren al pulsarlas.

## Pendientes detectados
- Aplicar «ocultar lo que está en pausa» en Rendimiento, si Enric lo quiere (con los totales de todo o solo de lo visible).
