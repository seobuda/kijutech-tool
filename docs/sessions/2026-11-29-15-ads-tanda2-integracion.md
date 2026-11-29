# Google Ads: tanda 2 de la revisión crítica, con Fable 5.2 de consultor
**Fecha:** 2026-11-29  
**Rama:** feature/ads-fable-tanda2 (desde main bdbf5ccf)  
**Commit:** 95a2e3b4

## Qué se construyó
Sesión de coordinación. Enric pidió hacerlo todo hasta que solo falte conectar una cuenta real, con Fable 5.2 de consultor.
Cada parte tiene su documento de sesión: `2026-11-29-13-ads-horarias.md`, `-13-ads-medicion-puja.md`,
`-13-ads-terminos-d7d8.md` y `-14-ads-tanda2-correcciones-fable.md`.

- **`docs/ads/PLAN-HASTA-CUENTA-REAL.md`:** el plan de Fable. Contiene:
  - la robustez R1-R12 (la §4 que faltaba);
  - la revisión de la tanda 1 y de «Avisos y tareas» (A1-A10, N1-N5);
  - el backlog de 68 puntos en las tandas 3 a 6;
  - la lista del día de la cuenta real;
  - las decisiones de Enric E1-E8.
- **Tanda 2 en tres ramas paralelas:**
  - D3, D4, D6 y D10 (reglas horarias y del mes);
  - D9 y G3 (medición inflada y Smart Bidding);
  - D7 y D8 (léxico y juez de términos, prompt v2 en la 0094).
- **Integración `feature/ads-fable-tanda2`:** un solo conflicto, dos campos nuevos en el tipo de entrada de las reglas
  (`holidays` y `bidding`), unidos.
- **`docs/ads/REVISION-FABLE-TANDA2.md`:** revisión experta de Fable, «desplegar con cambios». Los seis bloqueantes B1-B6 se
  corrigieron en una ronda aparte.
- **Revisor de código:** dos pasadas. La primera, sobre la integración, dejó un punto medio: la tarea automática se decidía
  solo por el tipo, así que se mandó al lote 3B. La segunda, sobre las correcciones, dejó un medio y tres bajos, arreglados
  aquí (95a2e3b4):
  - el ritmo del mes sin historial de cambios sano queda «sin comprobar»;
  - «Posible medición inflada» va con confianza media;
  - el texto de la cola del juez solo sale con el juez real.
- **Documentación:** `docs/ESTADO.md` §6.84, cabecera, §10 (diario de la 0094), §16 y §18. Mapa Visual actualizado por cada
  rama; `node scripts/check-architecture-map.js` pasa.

## Migraciones aplicadas
`0094_ads_juez_terminos_v2.sql`, de solo datos: un `UPDATE` del prompt `ads_juez_terminos` de la v1 a la v2, solo si sigue
en la v1 y con el texto original. Diario: idx 94, `when` 1799400000000. Aplicada en local. El SQL literal está en el archivo
y en `2026-11-29-13-ads-terminos-d7d8.md`.

## Decisiones técnicas tomadas en auto mode
- **Fable de consultor en tres momentos:** el plan, la revisión experta de cada tanda y el visto bueno final.
- **Paralelismo:** la tanda 2 empezó a construirse en paralelo con el plan, porque sus puntos ya estaban especificados. Los
  lotes 3A y 3B se lanzaron desde la integración sin desplegar (`a26820b1`) porque no tocan las reglas que podían cambiar
  con la revisión. El 3C espera.
- **Ajustes de Fable a sus criterios:**
  - el umbral de la inflada baja a 1,5 con segunda señal;
  - la desbocada del día se mide por el exceso, con factor 2,1;
  - la proyección del mes usa el nivel de los últimos 7 días.
- **Se aceptan sin cambiar** 17 de las 23 decisiones de los desarrolladores, entre ellas:
  - el fragmento del juez lo busca el código;
  - R2 nunca con un clic;
  - el calendario es único;
  - la huella con el remate de MurmurHash3.
- **El 29 nov a las 14:00 se alcanzó el límite de uso de 5 horas:** los lotes 3A y 3B se reanudaron desde donde quedaron, sin
  perder trabajo.
- **Pruebas intermitentes:** la batería completa en serie dio dos fallos mientras otro desarrollador usaba la misma base. Las
  dos pruebas pasan solas, y la batería repetida con la base libre pasó entera (1384).

## Qué verificar manualmente
- **IA → Prompts → `ads_juez_terminos`:** pasar el examen de la v2 (unos 2 céntimos). Hasta entonces el juez está apagado.
- **Ajustes de Google Ads (umbrales):** que `terminosJuezGastoMin` no esté guardado a 0,25.
- **Lote de términos de una cuenta simulada:**
  - las R2 no tienen el botón de aplicar con un clic y explican por qué;
  - «presupuesto gratis» no se propone como negativa.
- **Cartera:** una cuenta con el presupuesto recién cambiado muestra «presupuesto recién cambiado» en el ritmo.

## Pendientes detectados
- **Lo que Fable manda a la tanda 3:**
  - festivos nacionales y autonómicos precargados;
  - guardas de la parada (semana de referencia a cero, límite mensual, cambio propio);
  - desbocada del mes por días de servicio;
  - G3 solo con «aprendiendo»;
  - el juez apagado con la medición inflada;
  - D9-2 y D9-3.
- **Calibrar con la repetición de 90 días (lote 3C):** el 2,1, el 1,5, el 70 % del CRM y cuántos lotes caen en «lote
  anómalo».
- **Desbocada del día:** la exposición sigue siendo lo que pasa de 2 × el presupuesto, mientras que la decisión usa el
  exceso sobre 2,1 ×. Es una diferencia solo visual, que el revisor dio por aceptable.
- **Datos que faltan:** guardar hasta qué hora llegó el latido de cada día, porque un latido cortado parece una «tarde baja».
- **Intermitentes en la base compartida:** `ads-hallazgos`, `ads-terminos`, `ads-diagnostico`, `ads` y `ads-compat`. Conviene
  aislar la base de pruebas de la app local.
