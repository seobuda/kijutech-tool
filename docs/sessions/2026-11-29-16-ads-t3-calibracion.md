# Ads tanda 3 · lote 3C: calibración (repetición de 90 días) y medición (N1, N2, N3, N5, D9-2, D9-3)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t3-calibracion  
**Commit:** e1c44e7c

## Qué se construyó
- `lib/ads/replay.ts` (nuevo, N1): `inputAt` («como si hoy fuera el día X»: solo días anteriores, cambios de los 32 días
  previos, estado de cada campaña reconstruido con el historial, presupuestos cambiados después sin importe, sin dato
  horario ni comprobaciones en vivo), `replayAccount` (recuento por episodios como `applyRuleResults`, por canal y rama ·
  nivel, 3 últimos ejemplos), `ruleVerdict` («lista», «ruidosa», «sin datos», «no se puede repetir»), `accountLoad`,
  `runCalibration` (sin red; guarda en `ads_settings.state.calibration`), `weeklyCalibration`, marcas «era real» /
  «falsa» (`calibrationMarks`, ids cortos, solo de ejemplos guardados, tope 150).
- `lib/ads/calibration-actions.ts` (nuevo): «Repetir 90 días» y marcar ejemplo (admin, guard, `publicError`).
- `app/(dashboard)/dashboard/ads/ajustes/calibracion-view.tsx` (nuevo) y una sección en `ajustes/page.tsx` (`#calibracion`).
- `lib/ads/register.ts`: bloque propio con el trabajo `ads.calibrar` y la tarea `ads calibracion` (lunes).
- `lib/ads/tag-check.ts` (nuevo, N3): huella de etiquetas GTM-/AW-/G- y su historial; `tagLosses` «a fecha de».
- `lib/ads/landing.ts`: guarda la huella en `formSummary.tags` con el mismo HTML; la siembra simulada añade una
  comprobación de hace 8 días.
- `lib/ads/finding-rules.ts` (solo regla 12): N2 `reportingLagDays` y `zeroRunTest(…, lagDays)`; N3 señal
  `etiqueta_desaparecida` en `measurementSignals` y `tagLossFindings` (rama «etiqueta»); N5 `highClicks` y «no comprobado»
  cuando nada se pudo probar; D9-2 `MAS_QUE_CLICS_MIN_CLICKS` = 10; D9-3 título con acción nueva.
- `lib/ads/medicion-rama.ts` (`isTentativeMeasurement`), `revision-rules.ts`, `revision-views.ts`, `revision.ts`:
  borrador al cliente suavizado para sospechas, alarma sin segunda señal y etiqueta (N5 b).
- `lib/ads/sim.ts`: contenedor `GTM-SIM000N` en las páginas simuladas; Fontanería lo pierde (`tagGone`).
- Mapa Visual (`lib/ads/process-map.ts`: `ads-calibracion`, `ads-calibracion-pantalla`, `ads-medicion-retraso-etiqueta`)
  y `scripts/check-architecture-map.js` (bloque de la calibración): **comprobación OK**.
- Pruebas: `tests/ads-calibracion.test.ts` (21), ajustes en `tests/ads-medicion-puja.test.ts` (D9-2 y D9-3) y las dos
  acciones en `tests/seguridad.test.ts`.
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Mejora N1, N2, N3, N5, D9-2 y D9-3».

## Migraciones aplicadas
Ninguna (el resultado va a `ads_settings.state`, como la sonda de compatibilidad; la 0096 no hizo falta).

## Decisiones técnicas tomadas en auto mode
- **Dónde guardar la repetición** (protocolo abreviado; reversible, sin migración). Puntos de vista: arquitecto (tabla
  propia, limpio pero migración y pregunta del arnés), operaciones (que se vea en Ajustes ya), coste/rendimiento (el
  estado se lee cada 30 s). Alternativas: tabla `ads_calibration` (0096), `ads_audit_data` con kind `calibracion` (lo
  listarían la auditoría y sus pantallas), `ads_settings.state` recortado. Elegido: el estado, con títulos de 140, ids de
  16 caracteres, 3 ejemplos por regla y cuenta y marcas con tope de 150. Con 25 cuentas puede rondar 100 KB: si pesa,
  pasar a una tabla (pendiente abajo).
- **N2 sin `ads_conversion_lag`**: esa tabla mide clic → conversión, no lo que tarda en aparecer, y la regla cuenta por
  fecha de conversión; se usa el tipo de acción (2 días en importadas y subidas, supuesto sin medir).
- **N3 en un archivo puro aparte** (`tag-check.ts`) en vez de `form-check.ts`, para que `finding-rules.ts` no arrastre
  `node:crypto` (lo importan textos que corren en el navegador).
- **Recuento por episodios**, no por días: lo que molesta es un aviso nuevo; los días con el aviso abierto se enseñan aparte.
- **Fuentes sanas en la repetición**: se miden las reglas, no las descargas; la cobertura de días sigue mandando.
- Revisor (arreglado): «bien, sin datos para afirmar» cuenta como sin comprobar; «no comprobado» de la 12 solo si
  tampoco se comprobó la inflada; etiqueta con dos fallos separados 12 h; marcas validadas; textos de límites.
- **D9-3**: además de «duplicado», «han subido un N %» (< 1,8 veces) y «multiplicado por N» (≥ 2,5).

## Qué verificar manualmente
- Google Ads → Ajustes → «Calibración» (modo simulado): «Repetir 90 días», recargar, abrir «12. Medición rota»
  (Fontanería y Reformas al final de los 90 días), marcar un ejemplo «Falsa» y ver que se queda tras recargar.
- Que la página avisa «datos simulados» y lista las reglas que no se pueden repetir.
- En simulado, el hallazgo «La página sim2.example/… ya no carga el contenedor de etiquetas GTM-SIM0002» aparece cuando
  la prueba diaria del formulario vuelva a pasar (hacen falta dos comprobaciones sin verlo separadas 12 h; la siembra
  inicial solo deja una ventana de 1 h).
- El día de la cuenta real (punto 16 de la lista): repetir y comprobar < 1 interrupción por cuenta y mes y < 4 avisos
  del parte por semana.

## Pendientes detectados
- Si el estado de `ads_settings` crece (muchas cuentas), mover la calibración a una tabla propia (migración aditiva).
- Límites de la repetición, dichos en pantalla: dato horario (parada por horas, agotado), políticas, página caída, estado
  de la cuenta; historial de cambios solo desde que se conectó; CRM a 130 días y llamadas a 70; la etiqueta usa el gasto
  de 7 días de hoy y solo 45 días de historial; sin las reglas no repetibles, nadie tapa a las demás (cifra de techo).
- Con «más del doble de clics» la regla 12 ahora prueba y puede saltar algo más: mirarlo en la repetición real.
- La 12 dice «no comprobado» (y se reevalúa en cada pasada) mientras los clics sigan hundidos y la ventana de 7 días esté
  incompleta; con la ventana completa queda «bien» con la causa de cero sin comprobar.
- N5 (c) / U5: sigue pendiente de G4. D9-1 (varianza de la suma) y D9-4 (juez con la inflada): mirar con la repetición real.
- `ruleVerdict` suma días de todas las cuentas: con muchas cuentas y pocos días cada una podría dar «lista» con poca prueba.
- La vista no resincroniza las marcas locales tras `router.refresh()` (solo al recargar).
- `ads-terminos` falló una vez en la batería y pasó sola (intermitente conocido).
