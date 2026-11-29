# Ads tanda 2: alarmas horarias y diarias (D3, D4, D6 y D10)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t2-horarias  
**Commit:** eee6a953

## Qué se construyó
- `lib/ads/finding-rules.ts`: reglas 1, 4 y 8 reescritas según la revisión del 29 nov (§1 D3, D4, D6 y D10):
  - «parada» por horas con impresiones **esperadas** (≥ 12) y un tramo que se alarga de 3 a 8 horas de servicio
    (`stoppedWindow`); no es parada si hoy ya se gastó el 90 % del presupuesto (`budgetSpentToday`);
  - «parada» diaria frente a la **mediana** de 4 semanas (`median`), sin festivos ni días anteriores al inicio;
  - festivos (`holidayOn`, `softenForHoliday`): hoy o ayer festivo → parte, confianza y gravedad media, con el festivo en la
    evidencia; los festivos no entran en las semanas de referencia;
  - «desbocada» diaria: un día > 2 × su presupuesto (`desbocadadia:`) o el mes > 30,4 × el diario × 1,15 (`desbocadames:`,
    desde el día 8); con un cambio del importe en la ventana, «sin comprobar» (`budgetChangeDays`); texto sobre Google
    corregido;
  - «agotado antes de las 14:00»: 3 de 7 días con latido (`exhaustedAt`) y confirmación por cuota perdida ponderada por
    elegibles (`budgetLostShare7`) o por la tarde; maximizar conversiones sin objetivo → «para que lo sepas»;
  - ritmo: proyección por día de la semana (`weekdaySpend`, `monthPace`), banda que se estrecha (`paceBand`) y presupuesto
    diario recomendado (`recommendedDailyBudget`).
- `lib/ads/thresholds.ts`: bloque «Mejora D3, D4, D6 y D10» con 10 umbrales nuevos; `paradaMinImpresiones` pasa a «esperadas»
  (20 → 12); se quita `desbocadaFactor3Dias`.
- `lib/ads/diagnosis-store.ts`: `calendarFor`, el calendario del diagnóstico compartido (ads_diag_events, núcleo, simulado).
- `lib/ads/diagnostics.ts`: usa `calendarFor` (mismo resultado que antes).
- `lib/ads/findings.ts` y `lib/ads/findings-store.ts`: la foto de la cuenta lleva festivos, cuota y perdida por presupuesto
  de cada día, estrategia de puja con objetivo y el recurso de cada cambio.
- `lib/ads/process-map.ts`: nodo «Reglas de los hallazgos» actualizado (Mapa Visual). `node scripts/check-architecture-map.js`: OK.
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Mejora D3, D4, D6 y D10».
- `tests/ads-horarias.test.ts` (nuevo, 30 pruebas con valores calculados a mano) y ajustes en `tests/ads-hallazgos.test.ts`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Festivos (D4):** el informe proponía un `festivos-es.ts` por provincia; el encargo pedía reutilizar el calendario del
  diagnóstico. Se usa ese calendario (ads_diag_events + núcleo + simulado) mediante una única función `calendarFor`; no hay
  festivos nacionales precargados: solo los que el equipo o el núcleo apunten.
- **Desbocada del mes (D3 b):** se mira desde el día 8 (`desbocadaMesDesdeDia`), no desde el día 2: con pocos días, un lunes
  fuerte tras empezar el mes basta para pasar del 115 % sin que pase nada.
- **Desbocada del día (D3 a):** interrupción si ese día gastó ≥ 3 × el suelo (lectura literal del informe).
- **Cambios de presupuesto:** en vez de reconstruir el presupuesto de cada día (el historial solo guarda el valor nuevo de
  forma fiable), se aplica la vía prudente del informe: con un cambio del importe en la ventana, «sin comprobar»; en el
  agotado, solo cuentan los días posteriores al cambio.
- **Agotado (D6):** la confirmación por cuota usa las cuotas diarias que ya se guardan, ponderadas por elegibles (lo que D5
  hará con la tabla nueva); si no hay ni cuota ni horas de referencia, «sin comprobar» en vez de callar o afirmar.
- **Parada diaria:** con menos de 2 semanas de referencia no se afirma (antes bastaba una).
- Causas de la desbocada diaria renombradas (`desbocada3d:` → `desbocadadia:` / `desbocadames:`): los hallazgos vivos con la
  clave antigua se resolverán en la siguiente evaluación (la condición antigua ya no existe).

- **Revisor de código** (sin graves): arreglados los tres importantes que procedían (sin historial de cambios sano,
  desbocada y agotado dicen «sin comprobar»; agotado con días sin latido no se resuelve a ciegas; el aviso del mes no se
  resuelve mientras manda el del día) y el menor del ritmo del día 1 en Cartera. El tercero (un latido cortado a
  mediodía parece «tarde baja») no se puede arreglar con lo que se guarda: un día agotado tampoco tiene filas por la
  tarde. Queda como pendiente.
- Pruebas: 32 nuevas en `tests/ads-horarias.test.ts`; batería Ads + seguridad + guardarraíles 17 archivos, 414-415 en
  verde; `ads-terminos` falló una vez y pasó sola dos veces (intermitente conocida). tsc sin errores. Mapa Visual OK.

## Qué verificar manualmente
- Ajustes → Avisos: los umbrales nuevos se ven con sus textos y límites; «Parada: impresiones que se esperaban…» con 12.
- En simulado, la Academia (festivo simulado ayer): si sale «parada», debe ir al parte con confianza media y el festivo en la
  evidencia.
- Cartera: la columna del ritmo usa la nueva proyección (puede cambiar ligeramente en cuentas con fin de semana flojo).

## Pendientes detectados
- Festivos nacionales y autonómicos: hoy hay que apuntarlos en el calendario del diagnóstico; precargarlos por provincia
  sería otro paso (y si se comparte con SEO, toca núcleo).
- Calibrar con el modo sombra de 90 días (prueba 6 de la revisión) y medir el retraso real del dato horario (prueba 4).
- Guardar hasta qué hora llegó el latido de cada día (hoy solo el último): sin eso, un día con el latido cortado a mediodía
  puede confirmar «agotado» por la tarde (solo si además falla la vía de la cuota).
- El calendario se lee en cada evaluación por cuenta (2 consultas más); con muchas cuentas, una caché corta por cuenta.
- La confirmación «por la tarde» no detecta una campaña agotada todos los días; para eso está la cuota perdida (D5 la
  mejorará con la cifra de 7 y 30 días de Google).
