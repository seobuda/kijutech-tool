# Ads · lote de términos: D7 (no bloquear lo que vende) y D8 (el juez ve la cola larga)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t2-terminos (desde bdbf5ccf)  
**Commit:** 5e597c88

## Qué se construyó
- `lib/ads/term-rules.ts`: D7: `freeIsPurchaseIntent` («presupuesto/consulta/valoración… gratis» no es «gratis»),
  `LEXICON_OFF` + `lexiconSector` (abogado y asesoría, inmobiliaria, motor), `placeCounts` (calles y topónimos ambiguos),
  `PURCHASE_INTENT` (nunca fragmento), `MIN_REAL_CONVERSION = 0,5` en los cuatro sitios más la estadística; R2 para «gratis» y
  «curso» sin evidencia, para frases que bloquearían un término no ajeno y para lo que toca una conversión fraccionada.
  D8: `judgeEligible` con ≥ 1 clic, `judgeTail` (exacta de la cola larga en R2), `lowSimilarityCut`, frase del juez por
  fragmento común «puro» (sección 1b de `buildProposals`, siempre R2).
- `lib/ads/terms.ts`: orden de lo que va al juez (poco parecidos primero, con media plaza del tope como mucho; el resto por
  gasto) y coste del juez en el resumen del lote.
- `lib/ads/term-ai.ts`: `ensureCost` devuelve el coste; `JudgeRun.costUsd` ya se rellena.
- `lib/ads/term-evals.ts`: dos fichas nuevas en el examen (reformas y abogado laboralista), 12 términos, 7 críticos con los
  ejemplos de D7. Total: 6 fichas, 30 términos.
- `lib/ads/thresholds.ts`: `terminosJuezGastoMin` por defecto 0.
- `lib/ads/write-rules.ts`: `checkApplyRequest` rechaza toda propuesta que no sea R0/R1.
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/`: el botón «Aplicar» solo lleva R1 y avisa de las que se pegan
  a mano; etiqueta R2 «revisar con calma: se pega a mano»; coste del juez en el estado del lote.
- `lib/ads/sim.ts`: escenarios D7/D8 (primera consulta gratuita y salario en el laboralista; presupuesto gratis, calle Madrid
  y tres «leroy merlin» en reformas).
- `lib/db/migrations/0094_ads_juez_terminos_v2.sql` + journal: prompt del juez v2.
- `tests/ads-terminos-d7d8.test.ts` (nuevo, 14 pruebas) y `tests/ads-terminos.test.ts` (expectativas del modo simulado).
- `lib/ads/process-map.ts` (Mapa Visual actualizado; `check-architecture-map.js` pasa) y `docs/ads/DISENO-TECNICO-ADS.md`
  (apartado «Mejora D7 y D8»).

## Migraciones aplicadas
`0094_ads_juez_terminos_v2.sql` (solo datos; aplicada en la base local: `UPDATE 1`, versión 2). Cambia el prompt
`ads_juez_terminos` de la v1 a la v2 con tres `replace()` y solo si sigue en la v1 original (versión 1 y los dos textos
antiguos presentes). SQL completo en el archivo; añade: «Pedir presupuesto, una primera consulta, una visita, una valoración
o un diagnóstico "gratis" o "gratuito" es intención de compra: relacionado», amplía el motivo «gratis» (plantillas; nunca
por pedir presupuesto o consulta gratis), «para un abogado o una asesoría, reclamar un sueldo, un salario o una
indemnización es su servicio», y la regla 8 (casero como arrendador; calles con nombre de ciudad).

## Decisiones técnicas tomadas en auto mode
1. **Fragmento culpable con código, no con la IA** (Fable pedía pedírselo al juez): cero coste, determinista, y la caché del
   juez no tiene columna para guardarlo sin migración de esquema. Alternativas y motivos en el diseño técnico.
2. **R2 nunca se aplica con un clic**, también los n-gramas que antes sí se podían aplicar: es lo que Fable define como R2 y
   cumple «solo reducir». Eury los pega desde la lista.
3. **La cola larga del juez sale R2** (umbral de antes, 0,25 × CPL): así lo que se aplica con un clic no crece. Pasarla a R1
   es una línea (`JUDGE_ONE_CLICK_MIN_CPL_X`), si Enric lo quiere.
4. **Frases de regla que también bloquearían un término de la cuenta que no parece ajeno → R2** (no estaba en D7; caso
   «madrid» frente a «reformas calle madrid valencia»).
5. **Calles en el llamador** (`placeCounts` en term-rules), no en `placesIn`: no cambia la auditoría en esta tanda.
6. **Lista de topónimos ambiguos corta** (León, Santander, Ibiza, Jerez, Torrent, Dos Hermanas): cada uno deja pasar «X sin
   preposición», que también puede ser una búsqueda fuera de zona.
7. Revisor (arreglado): si el gestor saca la frase del juez, vuelven las exactas; un término con gasto de verdad conserva su
   exacta R1 aunque esté en la frase; los poco parecidos tienen como mucho media plaza del tope del juez; listas
   `FREE_IS_INTENT` y `lexiconSector` acotadas (sin «clase», «sesión»; «despacho de abogados», «asesoría laboral/fiscal»,
   «coches de ocasión»).

## Qué verificar manualmente
- **Tras desplegar con `--migrate`: pasar el examen del juez v2** en IA → Prompts → `ads_juez_terminos` (unos 2 céntimos).
  Hasta entonces el juez queda **apagado** (el examen aprobado era de la v1) y la caché se recalcula (la huella incluye la
  versión del prompt).
- Comprobar en producción que `ads_settings.state.thresholds.terminosJuezGastoMin` no está guardado a 0,25 (si alguien guardó
  los umbrales, D8 no surte efecto hasta ponerlo a 0 en Ajustes). En local no está guardado.
- Lote de Reformas (simulado): frase «leroy merlin» R2 del juez; «madrid» R2; ninguna propuesta para «presupuesto gratis
  reforma baño». Laboralista: nada para «primera consulta gratuita» ni «salario impagado».
- Botón «Aplicar en Google Ads»: no cuenta las R2 aprobadas y explica que se pegan a mano.
- Primer lote real: coste del juez («… $ de IA» en el estado del lote) frente a la estimación (≈ 0,07 $ por cuenta y lote
  la primera vez).

## Pendientes detectados
- `placesIn` de la auditoría (`lugares_fuera_zona`) sigue sin la excepción de calles.
- `pure()` da por buenos los términos sin gasto en la ventana (riesgo bajo: los que convirtieron los frena `conflict()`).
- La prueba 8 de la puerta de salida de Fable (Eury revisa a mano 30 días de 3 cuentas) sigue pendiente de cuenta real.
- Pruebas: 17 archivos (`ads*`, seguridad, arquitectura), 397 correctas + 11 por hacer; tras los arreglos del revisor, 70
  correctas en los 4 archivos afectados; `tsc` limpio. Revisor: «aprobar con cambios», los tres importantes resueltos o
  anotados.
