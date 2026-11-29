# Integración del paso 6 de Google Ads (diagnóstico) en feature/ads-integracion
**Fecha:** 2026-11-29  
**Rama:** feature/ads-integracion  
**Commit:** a0e1cc1f

## Qué se construyó
Se retoma, tras el reinicio del PC, la fusión de `feature/ads-diagnostico` que quedó a medias en la integración.

- Fusión `--no-ff` de `feature/ads-diagnostico` (commit a0e1cc1f). Los conflictos de `finding-rules.ts`, `process-map.ts`,
  `queries.ts`, `register.ts`, `sync.ts`, `thresholds.ts`, `schema.ts`, el journal, `check-architecture-map.js`,
  `tests/seguridad.test.ts` y `DISENO-TECNICO-ADS.md` ya estaban resueltos en el árbol. Se comprobó línea a línea que no se
  perdía nada de ninguna de las dos ramas: las únicas diferencias eran comas al unir listas.
- `lib/ads/sim.ts`: el competidor de la Clínica (escenario del diagnóstico) ya no recorta los clics. Sube el CPC y el gasto lo
  acompaña (×1,5 en Implantes y ×1,35 en el resto), porque sus campañas no están limitadas por presupuesto.
- `tests/ads-diagnostico.test.ts`: en Abogados, la primera causa **que no sea un hecho** tiene que ser la bajada de
  presupuesto de la agencia.
- `docs/ESTADO.md`: §6.81 nueva (paso 6), cabecera, §10 (236 tablas, 65 `ads_*`, diario), §16 y §18.

## Migraciones aplicadas
`0088_ads_diagnostico.sql`, aplicada dos veces en local con `psql` (idempotente; sin DROP, ALTER ni DELETE). Crea
`ads_diagnoses`, `ads_diagnosis_scores`, `ads_diag_events` y `ads_conversion_lag` con sus índices. El SQL completo está en
`docs/sessions/2026-11-29-09-ads-diagnostico.md` y en el propio archivo. En el journal, `when` = 1797500000000, entre la 0087
(1797400000000) y la 0089 (1797600000000).

## Decisiones técnicas tomadas en auto mode
- **Dos pruebas fallaban tras la fusión** (`ads-senales`: faltaba «llamadas a cero» en la Clínica; `ads-diagnostico`: la
  primera causa de Abogados era un hecho). Se diagnosticó con un registro temporal en la regla (solo en la copia del
  contenedor). Con el competidor que recortaba los clics, la probabilidad de un cero de llamadas así subía a 1,0 %, por
  encima del umbral del 0,5 %. Sin competidor salía 0,47 %: el escenario del paso 5 ya iba justo.
- **Se descartó**: mover el competidor a 5 días, suavizar el recorte de clics o alargar el tramo sin llamadas a 14 días. Ninguna
  de las tres lo resolvía, porque cualquier bajada de clics tumba el escenario. Se eligió el modelo realista para una campaña
  no limitada: CPC más caro y los mismos clics. Así se conservan los dos escenarios y no se rebaja ninguna aserción.
- **La prueba de Abogados se adapta y no se recorta**: los hechos de los pasos 5 y 7 (llamadas perdidas, campaña nueva que no
  arranca) van delante por diseño (paso 0 del árbol). Se sigue exigiendo `cambio_propio` como primera causa nueva.
- **Revisor de código**: APROBAR, sin nada grave. Su único aviso menor es que una base local que ya tuviera aplicadas las
  0089-0092 saltaría la 0088. En la local se aplicó a mano y en producción entran todas juntas.

## Qué verificar manualmente
- Tras desplegar, en Google Ads → «Diagnóstico en sombra»: que carga, con el interruptor apagado y las estadísticas.
- En Hoy, la banda «N por puntuar» y el botón «Abrir el hallazgo» de una tarjeta.
- Mapa Visual: los 3 pasos del diagnóstico en el mapa de Google Ads.

## Pendientes detectados
- El escenario «llamadas a cero» de la Clínica simulada va justo de margen estadístico (0,47 % frente a 0,5 %). Cualquier
  cambio futuro del simulador que reste clics a la Clínica lo romperá. Si vuelve a pasar, la opción buena es dar más llamadas
  de base a la Clínica en el simulador.
- Comprobación: `tsc` sin errores, `vitest` 98 archivos y 1233 pruebas en verde, y `node scripts/check-architecture-map.js` OK.
  El Mapa Visual ya traía el diagnóstico desde la rama.
