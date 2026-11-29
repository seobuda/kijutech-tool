# Google Ads: medición inflada (D9) y estado de Smart Bidding en los hallazgos (G3)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t2-medicion-puja (desde bdbf5ccf)  
**Commit:** fca2ff51

## Qué se construyó
- `lib/ads/finding-rules.ts`: `nbUpperTail` (cola superior de la binomial negativa), `inflationTest` (7 días frente a
  8 semanas), `inflationSignals` (segundas señales y confirmación por el CRM), `measurementInflated` (rama «inflada» del
  hallazgo 12, con dos niveles como D1, por acción y de la cuenta entera); `applyBiddingContext` y `currentBidding` (G3),
  aplicados desde `runRule`; `AccountInput.bidding` y `ActionIn.countingType`.
- `lib/ads/bidding-status.ts` (nuevo): tipo de estado de Smart Bidding, texto para el equipo, resumen por campaña y las
  observaciones PUJ-01; el diagnóstico (`lib/ads/diagnosis.ts`, `observe` y `smartBiddingCheck`) usa estas funciones.
- `lib/ads/medicion-rama.ts` (nuevo): `isInflatedMeasurement`, para que el aviso al cliente, el informe
  (`lib/ads/revision.ts`, `revision-rules.ts`, `revision-views.ts`) y el diagnóstico (`lib/ads/diagnostics.ts`) distingan
  la rama inflada de la de cero.
- `lib/ads/audit-rules.ts` y `audit-store.ts`: el control de conversiones marca «mal» una acción principal de lead que cuenta
  «todas».
- `lib/ads/findings-store.ts`: carga el estado de puja por día y el recuento de cada acción.
- `lib/ads/thresholds.ts`: umbral `medicionInfladaRatio` = 2.
- `lib/ads/sim.ts`: escenario «formulario contado 3 veces» en Reformas desde hace 7 días (recuento «todas»).
- `tests/ads-medicion-puja.test.ts` (nuevo, 29 pruebas): valores a mano de la cola, los dos niveles, el CRM, la acción nueva
  que duplica, la inflación que dura, el control de auditoría, los textos, G3 y el modo simulado (salta en Reformas y en
  ninguna otra cuenta).
- `lib/ads/process-map.ts`: dos nodos nuevos (medición inflada y Smart Bidding). `docs/ads/DISENO-TECNICO-ADS.md`:
  apartado «Mejora D9 y G3».

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- La inflación es el mismo hallazgo 12 con su propia causa (`…:inflada`) y `data.branch`; la de cero lleva ahora
  `branch: 'cero'`. Alarma con p < 0,1 % y la tasa al menos el doble; sospecha con p < 2 % y una segunda señal. Si el CRM
  recibió al menos el 70 % de lo que cuenta Google, es una subida real y no se avisa.
- La suma de 7 días se aproxima con una binomial negativa de forma k·μ²/Σe² (igualando la varianza; nunca más agresiva).
- G3 rebaja solo lo estadístico: la desbocada (no la parada), y de la cuenta, la medición, las llamadas y el ritmo si las
  campañas afectadas llevan al menos la mitad de los clics. No toca el lanzamiento (siempre aprende) ni la caída de leads
  (el diagnóstico ya pesa Smart Bidding). En la medición, aprender por cambio de conversiones o estar limitada por datos
  la refuerza en vez de rebajarla.
- El escenario simulado va en Reformas: es la única cuenta cuyos escenarios no dependen de sus conversiones. Allí el CRM
  caído (hallazgo 5) tapa la medición (12) por precedencia; la prueba pura la comprueba directamente.
- Protocolo de decisión resumido en el apartado de diseño; sin auditoría Opus aparte (código puro, reversible, sin
  migración), con el revisor de código.

## Qué verificar manualmente
- Google Ads → Hoy (modo simulado): en Reformas, el hallazgo «El lead no llega» debe citar como relacionado «Medición
  inflada: «Formulario de contacto»…».
- Auditoría de Reformas: el control de conversiones dice «cuenta cada envío del mismo clic: en leads debe ser una».
- Ajustes → umbrales: aparece «Medición inflada: tasa de conversión de 7 días frente a la de 8 semanas».

## Pendientes detectados
- G3 (a) y (b): el chip de estado de puja en la ficha y en Cartera, y el elemento de planificación PUJ-01.
- D9 punto 3: evidencia de `all_conversions` frente a `conversions` (no se usa como regla).
- El «sube de verdad según el CRM» compara con todos los leads de Google del CRM; con una conexión real podrían incluir
  llamadas.
- Umbrales sin calibrar con cuentas reales (doble de tasa, 70 % del CRM, 50 % de los clics, 3 días de frescura).
- `tests/ads-terminos.test.ts` falló una vez en la batería en serie y pasó sola (intermitente ya conocido).

Mapa Visual actualizado; `node scripts/check-architecture-map.js` pasa. Pruebas: 17 archivos (ads*, seguridad,
guardarraíles), 412 pruebas en verde salvo el intermitente de términos (en verde suelto); tsc sin errores.
