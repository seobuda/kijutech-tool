# Google Ads · lote final: lo que hace seguro encender los avisos
**Fecha:** 2026-11-29  
**Rama:** feature/ads-final-avisos2 (sale de `0800bcfd`, la integración de la tanda 6 sin desplegar)  
**Commit:** 168a6cf8

## Qué se construyó
- `lib/ads/encender.ts` (nuevo): `switchAlertsOn`. En una transacción pasa `alerts_enabled` de falso a verdadero; solo marca quien de verdad lo cambia. Lo acumulado en sombra pasa a `notify_state = 'sombra'` y el dueño recibe un único mensaje. También `switchOnPreview`, el resumen que se confirma antes de encender.
- `lib/ads/settings.ts`: encender va por `switchAlertsOn` (import dinámico); apagar, como antes.
- `lib/ads/avisos-rules.ts`:
  - `switchOnBacklog` y `switchOnLines` (E3).
  - `PROTECTED_KINDS`, `routesFor` con el nuevo valor por defecto, `isMutedKind` y `Resolution.muted`.
  - E2: `isHourlyNoImpressions`, `isFactFinding`, `isUrgentFinding` y `autoBlockedReason`.
  - E4: `commonCauseGroups` con final de ventana, cierre a las 48 h y cuentas nuevas fuera.
- `lib/ads/alerts.ts`: un tipo en «Nada» no cae al dueño. Su estado es «silencio» y el parte del dueño lo cuenta.
- `lib/ads/avisos-tasks.ts`: lo de «sombra» no crea tareas automáticas ni avisa por Telegram de su propuesta.
- `lib/ads/avisos-views.ts`: aviso «En "Nada": solo en Hoy». En el filtro «lo mío», el dueño ve lo callado.
- `lib/ads/finding-rules.ts`: `recentStatusChange` (E1) en la parada diaria (de ayer −6 días a ahora) y en la horaria (hoy).
- `lib/ads/findings.ts`: texto de la causa común (facturación primero) y las cuentas con su `firstSeenAt` (E4).
- `lib/ads/tag-check.ts` (E5): un AW- o G- que desaparece con un GTM- en la página no es una pérdida.
- `lib/ads/terms.ts`, bloque delimitado E5: la rama «etiqueta» no apaga el juez ni la estadística.
- `lib/ads/health.ts` (E8): una operación de vigilancia aplazada hoy es «crítico» en Salud.
- `lib/ads/sync.ts`: «Descargar ahora» marca `manual` en el trabajo (E8; falta la línea del registro). El latido guarda muestras del retraso (E9).
- `lib/ads/hourly-lag.ts` (nuevo, E9): reglas puras del retraso del dato horario.
- `lib/ads/quota-view.ts` y `ajustes-view.tsx` (E9): Ajustes enseña el retraso medido.
- `lib/ads/previa-rules.ts`:
  - `WhatIfSummary.tone` y `lostUnknown` (hueco 1).
  - `marksWithAnswers`.
  - `previewDeliveries.muted`.
- `lib/ads/previa.ts`: «qué habrías perdido» usa también las respuestas reales de Hoy.
- `previa-view.tsx`: icono ámbar con «no se sabe» y la línea de lo callado.
- `lib/ads/usefulness.ts`:
  - `ruleOfThreshold`;
  - `decidedAtByRule`: el reinicio de G7 va por regla (punto medio del revisor);
  - `loadAnswerFacts`;
  - `ruleSince`.
- `usefulness-view.tsx`: dice desde cuándo cuenta cada regla.
- `lib/ads/actions.ts`: `previewAdsAlertsSwitchOnAction` (admin).
- `alertas-view.tsx`: el interruptor abre el resumen y hay que confirmar.
- `lib/ads/process-map.ts`: nodo nuevo `ads-encender` y textos de `ads-avisos` actualizados.
- Documentación:
  - `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Mejora E1-E5, E8, E9 y encendido de avisos».
  - `docs/ads/DISENO-AVISOS-TAREAS.md`: nota sobre la regla dura.
- Pruebas:
  - Nuevo: `tests/ads-final-avisos.test.ts` (22 pruebas, una de ellas con la base para la transacción del interruptor).
  - Ajustados: `ads-avisos`, `ads-t3-encender` (D4-4, porque ahora un cambio de estado no se afirma), `ads-previa` (texto) y `ads-avisos-llegan` (cuentas con más de 48 h).
  - `seguridad`: la acción nueva.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **E3: qué sale al encender.** El encargo dice «solo lo nuevo»; Fable decía «marcar lo de más de 24 h».
  - Decisión: todo lo acumulado pasa a «sombra», salvo lo urgente (hechos, lanzamiento y el aviso común) de las últimas 24 h.
  - Los urgentes más antiguos se nombran uno a uno en el mensaje al dueño, con su enlace.
  - Alternativas descartadas:
    - Marcarlo todo: una página caída hace 2 h no avisaría.
    - Solo lo de más de 24 h: lo estadístico de las últimas 24 h saldría de golpe.
    - No hacer nada.
- **Reparto («Nada» y tipos sin fila).** Se aplicó el protocolo de decisión, con auditoría Opus en esfuerzo alto.
  - Decisión:
    - Sin fila, los hechos, el lanzamiento y el técnico van al dueño; los estadísticos se quedan en Hoy.
    - Un estadístico con todas sus casillas en «Nada» se calla.
    - Los protegidos nunca se callan.
    - La regla dura sigue para «había destinatario y no se le puede entregar».
    - Lo callado se decide con las filas, no con «nadie lo recibe», para que un directorio caído siga cayendo al dueño.
  - Alternativas:
    - Dejarlo como estaba y avisar en pantalla: era la de reserva.
    - Mandar los estadísticos solo al parte: el modelo no tiene un canal «solo parte».
  - Lo que se cambió por la auditoría:
    - La transacción con candado del interruptor.
    - La excepción incluye el aviso común (`comun:`).
    - Los miembros retenidos por el común y los silenciados también pasan a «sombra».
    - Las tareas tratan «sombra» como modo sombra.
    - Los urgentes antiguos se nombran en el mensaje.
    - Los protegidos no se pueden callar.
    - Lo callado tiene su estado («silencio») y se ve en la vista previa, en el parte y en «lo mío».
    - El filtro trata la agencia como `simulated IS NOT TRUE`.
    - La clave del mensaje lleva la hora del cambio.
  - Lo que la auditoría dejó abierto, **a revisar por Enric**: si producción ya guardó el reparto, los tipos que alguien dejó todo en «Nada» pasan a callarse, y los que quedaron guardados «al dueño» siguen yendo al dueño. El diálogo de encender lo enseña antes de nada, pero no se ha mirado `ads_alert_routes` en producción (no hay acceso).
- **E1.** Un cambio de la campaña sin lista de campos también cuenta como posible cambio de estado: prefiere no afirmar. Dos pruebas de D4-4 usaban un cambio de *estado* para probar «cambio propio → al parte»; ahora usan uno de puja.
- **E8.** `register.ts` está fuera de este lote (purgas del otro desarrollador). Se hizo lo que no lo toca: el crítico en Salud y el `manual` en el trabajo. Falta una línea, que se describe en Pendientes.
- **E9.** El retraso se guarda en el cursor de «latido» (jsonb, sin migración). Es un techo: una hora sin impresiones de verdad también cuenta.
- **G7 por regla.** Para el recuento de las marcas de la calibración de un aviso de varias reglas, se toma la decisión más reciente del aviso, por prudencia: la marca no dice de qué regla es.

## Qué verificar manualmente
- Ajustes → Avisos: pulsar el interruptor (con una cuenta real conectada) y comprobar:
  - que sale el resumen (acumulado, tipos que avisan, en «Nada», «no listos»);
  - que «Cancelar» no cambia nada;
  - que «Encender los avisos» enciende y llega un único mensaje al dueño.
- Hoy: lo acumulado sigue ahí. En la base: `select notify_state, count(*) from ads_findings group by 1` muestra «sombra».
- Avisos y tareas: un estadístico sin tocar sale en «Nada» con el aviso «solo en Hoy»; un hecho en «Nada» dice que va al dueño.
- Ajustes → cupo: la línea del retraso del dato horario (al principio, «aún sin lecturas»).
- Vista previa → «Ver qué habrías perdido»: con avisos sin marcar, icono ámbar y «no apruebes el cambio solo con esto».
- Aprendizaje: tras aprobar un umbral de «parada (horas)», solo esa regla dice que cuenta desde la decisión.

## Pendientes detectados
- **E8, línea del registro de trabajos** (`lib/ads/register.ts`, trabajos de métricas, cambios y latido): pasar `quota: p.manual ? { cls: 'diaria' } : undefined` a `syncMetrics` / `syncChanges` / `syncHourly`. Hasta entonces, «Descargar ahora» sigue gastando de la reserva de vigilancia (ahora al menos sale como crítico en Salud). Es necesario antes de pasar de 7 cuentas.
- **Producción:** antes de encender, mirar `ads_alert_routes` (qué tipos tienen filas y cuáles están en «Nada»).
- **Revisor (importante 2):** el primer parte tras encender lista lo abierto de canal «parte» (con el corte 5 + 3 de siempre); no se marca «sombra». Se deja así porque es el resumen diario con su tope, no una interrupción.
- **Revisor (menores):** el resumen del diálogo es una foto del momento (la cifra real se marca en la transacción); lo «silencio» no vuelve a salir aunque luego se le dé destinatario; `recentStatusChange` con cambios sin campos puede callar paradas reales (conviene mirarlo en la vista previa con datos reales).
- Del veredicto de Fable no entran en este lote: la tabla «¿Se puede encender?» completa en la vista previa (el diálogo da un «listo / no listo» por tipo con las respuestas de Hoy) y las fases D3 del día 0 (archivos del otro desarrollador).
- Mapa Visual actualizado y `node scripts/check-architecture-map.js` OK. `docs/ESTADO.md` no se toca: lo consolida el coordinador.
