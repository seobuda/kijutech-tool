// Módulo Google Ads · umbrales de partida de las reglas del paso 2 (sin importaciones: lo usan también las pantallas del
// navegador, que no pueden cargar node:crypto). Editables en Ajustes dentro de sus límites; se guardan en ads_settings.state.

export type Thresholds = {
  /**
   * Reglas 1 y 4: impresiones ESPERADAS en el tramo de hoy (media del mismo tramo de las semanas de referencia) para llamar
   * «parada» a un cero. Mejora D4: antes era la suma de 4 semanas (20 = 5 esperadas).
   */
  paradaMinImpresiones: number;
  /** Regla 4: caída de impresiones frente al mismo día de la semana anterior (0,70 = −70 %) y suelo de impresiones. */
  caidaPct: number;
  caidaSueloImpresiones: number;
  /** Regla 4 desbocada: factor sobre lo típico a esta hora y sobre el presupuesto diario (por horas). */
  desbocadaFactorTipico: number;
  desbocadaFactorPresupuesto: number;
  /** Suelo en moneda de la cuenta (por día) para no avisar de céntimos. */
  sueloMoneda: number;
  /** Regla 2: parte del gasto de la cuenta a partir de la cual un rechazo es interrupción. */
  rechazoPctInterrupcion: number;
  /** Regla 6: parte de los leads que aportaba lo pausado y días de pausa antes de avisar. */
  pausadoPct: number;
  pausadoDias: number;
  /** Regla 8: banda del ritmo (0,10 = ±10 %), día del mes desde el que se proyecta y hora del «agotado». */
  ritmoBanda: number;
  ritmoDesdeDia: number;
  agotadoHora: number;
  /** Regla 11: días hacia atrás de cambios ajenos que se miran. */
  cambioDias: number;
  /** Regla 12: conversiones mínimas en 8 semanas, umbral α y k por defecto de la binomial negativa. */
  medicionMinConversiones: number;
  medicionAlfa: number;
  medicionKDefecto: number;
  /** Mejora D1: sospecha de medición rota (solo con una segunda señal) y mínimo de la prueba de la cuenta entera. */
  medicionAlfaSospecha: number;
  medicionMinConversionesCuenta: number;
  /** Mejora D9: medición inflada si la tasa de conversión de 7 días es al menos estas veces la de las 8 semanas previas. */
  medicionInfladaRatio: number;
  /** B2 (tanda 2): la misma tasa cuando hay una segunda señal (recuento «todas», más conversiones que clics, acción cambiada o CRM). */
  medicionInfladaRatioSenal: number;
  /** Paso 3 (auditoría de higiene, diseño §13.2): socios de búsqueda avalados (conversiones y CPL frente a Google). */
  auditSociosMinConv: number;
  auditSociosFactorCpl: number;
  /** Paso 3: coste de personas fuera de la zona segmentada (EST-02) y marca dentro de lo genérico (TER-11). */
  auditZonaFueraPct: number;
  auditMarcaPct: number;
  /** Paso 3: Display y vídeo dentro de PMax (GOO-01) y gasto en páginas que nadie eligió (LAN-06). */
  auditPmaxRedesPct: number;
  auditPaginasPct: number;
  /** Paso 3: CPL después de una migración a AI Max frente al de antes (GOO-03). */
  auditAiMaxFactorCpl: number;
  /** Paso 3: días cubiertos mínimos (de 90) para congelar la línea base. */
  auditLineaBaseMinDias: number;
  /** NEG-07: meses desde la última confirmación de un dato de la ficha para darlo por bueno. */
  fichaMesesFrescura: number;
  /** Paso 4 (lote de términos, diseño §14): gasto mínimo para preguntar al juez (× CPL máximo) y su confianza mínima. */
  terminosJuezGastoMin: number;
  terminosJuezConfianza: number;
  /** Paso 4 (B4 de la tanda 2): como mucho tantas preguntas NUEVAS al juez por cuenta y lote; lo que ya está en caché no cuenta. */
  terminosJuezMaxPorLote: number;
  /** Paso 4: hallazgo 9, parte del gasto del día que se lleva un término nuevo. */
  terminosNuevoPctDia: number;
  /** Paso 4: n-grama sin resultado (TER-03): términos mínimos y gasto mínimo (× CPL máximo). */
  terminosNgramaMinTerminos: number;
  terminosNgramaFactorCpl: number;
  /** Paso 4: suelo de la similitud «alta» de embeddings (el umbral real es relativo a la cuenta). */
  terminosSimSuelo: number;
  /** Paso 5 (diseño §15): latido de leads de todos los canales (MED-17): leads mínimos en 8 semanas y umbral α. */
  leadsMinBase: number;
  leadsAlfa: number;
  /** Paso 5: conciliación Google Ads ↔ CRM (MED-02): umbral de la prueba de recuento. */
  conciliacionAlfa: number;
  /** Paso 5: llamadas a cero (LLA-03): llamadas mínimas en 8 semanas y umbral α. */
  llamadasMinConversiones: number;
  llamadasAlfa: number;
  /** Paso 5: llamadas perdidas (LLA-01): llamadas mínimas en 14 días y parte perdida para avisar. */
  llamadasMinPerdidas: number;
  llamadasPerdidasPct: number;
  /** Paso 5: lanzamiento (EST-11): impresiones mínimas desde el inicio y gasto sin lead (× CPL de referencia). */
  lanzamientoMinImpresiones: number;
  lanzamientoFactorCpa: number;
  /** Paso 5: cierre del cliente (EST-10): días antes del cierre en que se avisa de pausar. */
  cierreAvisoDias: number;
  /** Paso 10 (planificación): leads al mes por debajo de los cuales las capacidades «de volumen» van apagadas (3, regla 2). */
  planLeadsMesMin: number;
  /** Paso 10: CPC de 7 días frente a la mediana semanal de 12 semanas (PUJ-10). */
  planCpcFactor: number;
  /** Paso 10: caída del CTR de 7 días frente al de 30 (ANU-04) y deriva lenta de 4 semanas (PRO-04). */
  planCtrCaidaPct: number;
  planDerivaPct: number;
  /** Paso 10: gasto sin conversión de una palabra (TER-07) o de una página (LAN-05), en múltiplos del CPL máximo. */
  planPalabraFactorCpl: number;
  planLandingFactorCpl: number;
  /** Paso 10: días de «manos quietas» tras un cambio grande (PUJ-06) y tamaño de un cambio grande. */
  planManosQuietasDias: number;
  planCambioGrandePct: number;
  /** Paso 10: parte del gasto de búsqueda en socios o Display para proponer prioridad baja (GOO-05). */
  planRedesPct: number;
  /** Paso 10: capacidad del cliente «llena» (leads de la semana ÷ capacidad; NEG-02, ESC-03). */
  planCapacidadPct: number;
  /** Paso final: días de la ventana de evaluación de una propuesta aplicada (APR-02). */
  evalVentanaDias: number;
  // --- Paso 6 (diagnóstico con el porqué, diseño «Paso diagnostico») ---
  /** Probabilidad máxima (binomial negativa) de ver tan pocos leads si nada hubiera cambiado. La propone la calibración. */
  diagAlfa: number;
  /** z robusto (mediana y MAD del mismo día de la semana) a partir del que una caída de clics es anomalía. */
  diagZ: number;
  /** Mejora D1: k de partida del diagnóstico (su α se calibró con 2; la medición pasó a 5 y esta no cambia). */
  diagKDefecto: number;
  /** Cambio relativo mínimo (0,30 = −30 % de leads o +30 % de CPL) además del estadístico. */
  diagMinCambio: number;
  /** Leads perdidos mínimos en la semana (frente a lo esperado) para hablar. */
  diagMinLeads: number;
  /** Peso de un cambio: parte del gasto que tocan las entidades cambiadas para ser causa candidata (4.2, paso 3). */
  diagPesoCambio: number;
  /** Presupuesto de atención del hallazgo 13: avisos al día en toda la agencia (calibración con 90 días). */
  diagMaxPorDia: number;
  /** PRO-09: parte de las cuentas con anomalía el mismo día para hablar de causa común. */
  diagComunPct: number;
  // --- Mejora D3, D4, D6 y D10 (reglas horarias y diarias de parada, desbocada, agotado y ritmo; revisión del 29 nov) ---
  /** D4: horas de servicio como mucho hacia atrás para que lo esperado llegue a `paradaMinImpresiones` (ventana que se alarga). */
  paradaMaxHoras: number;
  /** D4: si hoy ya gastó esta parte del presupuesto diario, el cero no es «parada» sino presupuesto agotado (regla 8). */
  paradaAgotadoPct: number;
  /** D3: un día con gasto por encima de estas veces el presupuesto de ese día (Google no debería pasar de 2; 2,1 por el margen del informe). */
  desbocadaDiaFactor: number;
  /** D3: gasto del mes hasta ayer frente a 30,4 × presupuesto × parte del mes transcurrida, y día desde el que se mira. */
  desbocadaMesFactor: number;
  desbocadaMesDesdeDia: number;
  /** D10: banda del ritmo del día `ritmoDesdeDia` al 10 y del 11 al 15 (desde el 16, `ritmoBanda`). */
  ritmoBandaInicio: number;
  ritmoBandaMedia: number;
  /** D6: días de los últimos 7 con el presupuesto agotado antes de la hora para avisar. */
  agotadoMinDias: number;
  /** D6: confirmaciones: cuota perdida por presupuesto de 7 días, o impresiones de la tarde frente a las de referencia. */
  agotadoCuotaPerdida: number;
  agotadoTardePct: number;
  // --- Tanda 3 (guardas de «parada» antes de encenderla en una cuenta real; revisión experta de la tanda 2, D4-2) ---
  /** D4-2: parte del límite mensual (30,4 × el diario) gastada a partir de la cual un cero no es «parada». */
  paradaLimiteMesPct: number;
};

export const DEFAULT_THRESHOLDS: Thresholds = {
  // Mejora D4: impresiones esperadas en el tramo de hoy (con 12, P(0) en Poisson es 6 en un millón).
  paradaMinImpresiones: 12,
  caidaPct: 0.7,
  caidaSueloImpresiones: 100,
  desbocadaFactorTipico: 1.5,
  desbocadaFactorPresupuesto: 1.5,
  sueloMoneda: 5,
  rechazoPctInterrupcion: 0.2,
  pausadoPct: 0.1,
  pausadoDias: 3,
  ritmoBanda: 0.1,
  ritmoDesdeDia: 5,
  agotadoHora: 14,
  cambioDias: 7,
  medicionMinConversiones: 30,
  medicionAlfa: 0.001,
  // Mejora D1: 5 hasta calibrar con 90 días de histórico (con 2 y la fórmula antigua, 1 lead al día tardaba 61 días en avisar).
  medicionKDefecto: 5,
  medicionAlfaSospecha: 0.02,
  medicionMinConversionesCuenta: 15,
  medicionInfladaRatio: 2,
  medicionInfladaRatioSenal: 1.5,
  auditSociosMinConv: 3,
  auditSociosFactorCpl: 1.2,
  auditZonaFueraPct: 0.1,
  auditMarcaPct: 0.1,
  auditPmaxRedesPct: 0.33,
  auditPaginasPct: 0.2,
  auditAiMaxFactorCpl: 1.3,
  auditLineaBaseMinDias: 80,
  fichaMesesFrescura: 6,
  // Mejora D8: 0 (antes 0,25 × CPL): la cola larga también va al juez; lo de poco gasto sale R2 (a mano).
  terminosJuezGastoMin: 0,
  terminosJuezConfianza: 0.85,
  terminosJuezMaxPorLote: 200,
  terminosNuevoPctDia: 0.2,
  terminosNgramaMinTerminos: 3,
  terminosNgramaFactorCpl: 3,
  terminosSimSuelo: 0.5,
  leadsMinBase: 20,
  leadsAlfa: 0.001,
  conciliacionAlfa: 0.01,
  llamadasMinConversiones: 15,
  llamadasAlfa: 0.005,
  llamadasMinPerdidas: 10,
  llamadasPerdidasPct: 0.25,
  lanzamientoMinImpresiones: 50,
  lanzamientoFactorCpa: 2,
  cierreAvisoDias: 2,
  planLeadsMesMin: 15,
  planCpcFactor: 2,
  planCtrCaidaPct: 0.3,
  planDerivaPct: 0.25,
  planPalabraFactorCpl: 3,
  planLandingFactorCpl: 3,
  planManosQuietasDias: 14,
  planCambioGrandePct: 0.2,
  planRedesPct: 0.1,
  planCapacidadPct: 0.9,
  evalVentanaDias: 28,
  diagAlfa: 0.01,
  diagZ: 3.5,
  diagKDefecto: 2,
  diagMinCambio: 0.3,
  diagMinLeads: 2,
  diagPesoCambio: 0.2,
  diagMaxPorDia: 1,
  diagComunPct: 0.3,
  // --- Mejora D3, D4, D6 y D10 ---
  paradaMaxHoras: 8,
  paradaAgotadoPct: 0.9,
  // B6: 2,1 y no 2: el gasto de un día que da la API puede quedar un poco por encima del doble (clics que llegan tarde;
  // Google abona el exceso en la factura, no en el informe). Margen del 5 % hasta calibrarlo con una cuenta real.
  desbocadaDiaFactor: 2.1,
  desbocadaMesFactor: 1.15,
  desbocadaMesDesdeDia: 8,
  ritmoBandaInicio: 0.2,
  ritmoBandaMedia: 0.15,
  agotadoMinDias: 3,
  agotadoCuotaPerdida: 0.1,
  agotadoTardePct: 0.4,
  // --- Tanda 3 ---
  // 0,97 y no 1: Google suele repartir antes de cortar en seco [sin comprobar con una cuenta real].
  paradaLimiteMesPct: 0.97
};

/** Límites de cada umbral editable en Ajustes (min, max) y su texto. */
export const THRESHOLD_LIMITS: Record<keyof Thresholds, { min: number; max: number; label: string }> = {
  paradaMinImpresiones: { min: 1, max: 10_000, label: 'Parada: impresiones que se esperaban en el tramo de hoy para llamar «parada» a un cero' },
  caidaPct: { min: 0.3, max: 0.99, label: 'Parada: caída frente a la semana anterior (0,70 = −70 %)' },
  caidaSueloImpresiones: { min: 1, max: 100_000, label: 'Parada: suelo de impresiones de la semana anterior' },
  desbocadaFactorTipico: { min: 1.1, max: 10, label: 'Desbocada: veces lo típico a esta hora' },
  desbocadaFactorPresupuesto: { min: 1, max: 2, label: 'Desbocada hoy: veces el presupuesto diario (nunca menos que el factor de un día)' },
  sueloMoneda: { min: 0, max: 10_000, label: 'Suelo de gasto por día (moneda de la cuenta)' },
  rechazoPctInterrupcion: { min: 0.01, max: 1, label: 'Rechazo: parte del gasto para avisar al momento' },
  pausadoPct: { min: 0.01, max: 1, label: 'Pausado: parte de los leads que aportaba' },
  pausadoDias: { min: 1, max: 30, label: 'Pausado: días de pausa antes de avisar' },
  ritmoBanda: { min: 0.02, max: 1, label: 'Ritmo: banda frente al presupuesto (0,10 = ±10 %)' },
  ritmoDesdeDia: { min: 1, max: 28, label: 'Ritmo: día del mes desde el que se proyecta' },
  agotadoHora: { min: 8, max: 22, label: 'Ritmo: «presupuesto agotado antes de las…» (hora)' },
  cambioDias: { min: 1, max: 29, label: 'Cambio ajeno: días hacia atrás' },
  medicionMinConversiones: { min: 5, max: 1000, label: 'Medición: conversiones mínimas en 8 semanas' },
  medicionAlfa: { min: 0.00001, max: 0.05, label: 'Medición: umbral α (probabilidad de un cero así en una cuenta sana)' },
  medicionKDefecto: { min: 0.5, max: 50, label: 'Medición, leads y llamadas: k por defecto (dispersión) cuando hay pocos datos para estimarla' },
  medicionAlfaSospecha: { min: 0.0001, max: 0.1, label: 'Medición: umbral de sospecha (solo avisa con una segunda señal: CRM, formulario cambiado o prueba del formulario)' },
  medicionMinConversionesCuenta: { min: 5, max: 1000, label: 'Medición: conversiones mínimas en 8 semanas de la cuenta entera (suma de acciones)' },
  medicionInfladaRatio: { min: 1.2, max: 10, label: 'Medición inflada: tasa de conversión de 7 días frente a la de 8 semanas (2 = el doble)' },
  medicionInfladaRatioSenal: { min: 1.2, max: 10, label: 'Medición inflada: tasa de 7 días frente a la de 8 semanas cuando hay una segunda señal' },
  auditSociosMinConv: { min: 1, max: 100, label: 'Auditoría · socios: conversiones mínimas de socios en 30 días para avalarlos' },
  auditSociosFactorCpl: { min: 1, max: 5, label: 'Auditoría · socios: CPL de socios como mucho estas veces el de Google' },
  auditZonaFueraPct: { min: 0.01, max: 1, label: 'Auditoría · zona: parte del gasto fuera de la zona segmentada (0,10 = 10 %)' },
  auditMarcaPct: { min: 0.01, max: 1, label: 'Auditoría · marca: parte del gasto de lo genérico que va a la marca' },
  auditPmaxRedesPct: { min: 0.05, max: 1, label: 'Auditoría · PMax: parte del gasto en Display y vídeo' },
  auditPaginasPct: { min: 0.01, max: 1, label: 'Auditoría · páginas: parte del gasto en páginas que nadie eligió' },
  auditAiMaxFactorCpl: { min: 1, max: 5, label: 'Auditoría · AI Max: CPL después de la migración frente al de antes' },
  auditLineaBaseMinDias: { min: 30, max: 90, label: 'Auditoría · línea base: días cubiertos mínimos de 90' },
  fichaMesesFrescura: { min: 1, max: 24, label: 'Ficha: meses desde la última confirmación de un dato (NEG-07)' },
  terminosJuezGastoMin: { min: 0, max: 5, label: 'Términos · juez: gasto mínimo del término para preguntarle (× CPL máximo)' },
  terminosJuezConfianza: { min: 0.5, max: 0.99, label: 'Términos · juez: confianza mínima para proponer (0,85 = 85 %)' },
  terminosJuezMaxPorLote: { min: 0, max: 1000, label: 'Términos · juez: como mucho tantas preguntas nuevas por cuenta y lote (lo que ya está en la caché no cuenta)' },
  terminosNuevoPctDia: { min: 0.05, max: 1, label: 'Términos · hallazgo 9: parte del gasto del día que se lleva un término nuevo' },
  terminosNgramaMinTerminos: { min: 2, max: 50, label: 'Términos · fragmento sin resultado: términos mínimos' },
  terminosNgramaFactorCpl: { min: 1, max: 20, label: 'Términos · fragmento sin resultado: gasto mínimo (× CPL máximo)' },
  terminosSimSuelo: { min: 0, max: 0.95, label: 'Términos · embeddings: suelo de la similitud «alta» (solo evita el juez)' },
  leadsMinBase: { min: 5, max: 1000, label: 'Leads · latido: leads mínimos de todos los canales en 8 semanas para afirmar' },
  leadsAlfa: { min: 0.00001, max: 0.05, label: 'Leads · latido: umbral α (probabilidad de tantos días sin leads en una web sana)' },
  conciliacionAlfa: { min: 0.0001, max: 0.1, label: 'Leads · conciliación Google Ads ↔ CRM: umbral de la prueba de recuento' },
  llamadasMinConversiones: { min: 5, max: 1000, label: 'Llamadas a cero: llamadas mínimas en 8 semanas para afirmar' },
  llamadasAlfa: { min: 0.00001, max: 0.05, label: 'Llamadas a cero: umbral α' },
  llamadasMinPerdidas: { min: 3, max: 500, label: 'Llamadas perdidas: llamadas mínimas en 14 días para afirmar' },
  llamadasPerdidasPct: { min: 0.05, max: 0.95, label: 'Llamadas perdidas: parte perdida para avisar (0,25 = 25 %)' },
  lanzamientoMinImpresiones: { min: 1, max: 100_000, label: 'Lanzamiento: impresiones mínimas desde el inicio («no arranca»)' },
  lanzamientoFactorCpa: { min: 1, max: 10, label: 'Lanzamiento: gasto sin el primer lead (× CPL de referencia)' },
  cierreAvisoDias: { min: 0, max: 14, label: 'Cierre del cliente: días antes en que se avisa de pausar' },
  planLeadsMesMin: { min: 0, max: 500, label: 'Planificación: leads al mes por debajo de los cuales lo «de volumen» va apagado' },
  planCpcFactor: { min: 1.2, max: 10, label: 'Planificación · CPC anómalo: veces la mediana semanal de 12 semanas' },
  planCtrCaidaPct: { min: 0.05, max: 0.9, label: 'Planificación · anuncios: caída del CTR de 7 días frente a 30 (0,30 = −30 %)' },
  planDerivaPct: { min: 0.05, max: 1, label: 'Planificación · deriva lenta: cambio de 4 semanas frente a la referencia' },
  planPalabraFactorCpl: { min: 1, max: 20, label: 'Planificación · palabras: gasto sin conversión (× CPL máximo)' },
  planLandingFactorCpl: { min: 1, max: 30, label: 'Planificación · páginas: gasto sin conversión en 90 días (× CPL máximo)' },
  planManosQuietasDias: { min: 3, max: 60, label: 'Planificación · manos quietas: días sin tocar tras un cambio grande' },
  planCambioGrandePct: { min: 0.05, max: 1, label: 'Planificación · manos quietas: cambio grande de presupuesto u objetivo (0,20 = ±20 %)' },
  planRedesPct: { min: 0.02, max: 1, label: 'Planificación · redes: parte del gasto de búsqueda en socios o Display' },
  planCapacidadPct: { min: 0.5, max: 1.5, label: 'Planificación · capacidad: leads de la semana ÷ capacidad para darla por llena' },
  evalVentanaDias: { min: 7, max: 90, label: 'Aprendizaje: días de la ventana de evaluación de una propuesta aplicada' },
  diagAlfa: { min: 0.0001, max: 0.1, label: 'Diagnóstico · probabilidad máxima de una caída de leads así por azar (α)' },
  diagZ: { min: 2, max: 10, label: 'Diagnóstico · z robusto de una caída de clics (mediana y MAD del mismo día)' },
  diagKDefecto: { min: 0.5, max: 50, label: 'Diagnóstico · k por defecto (dispersión de los leads) cuando hay pocos datos' },
  diagMinCambio: { min: 0.1, max: 0.9, label: 'Diagnóstico · cambio relativo mínimo (0,30 = −30 % de leads o +30 % de CPL)' },
  diagMinLeads: { min: 1, max: 100, label: 'Diagnóstico · leads perdidos mínimos en la semana' },
  diagPesoCambio: { min: 0.05, max: 1, label: 'Diagnóstico · parte del gasto que debe tocar un cambio para ser causa' },
  diagMaxPorDia: { min: 0.2, max: 20, label: 'Diagnóstico · avisos de caída al día en toda la agencia (presupuesto de atención)' },
  diagComunPct: { min: 0.1, max: 1, label: 'Diagnóstico · parte de las cuentas con anomalía el mismo día para «causa común»' },
  // --- Mejora D3, D4, D6 y D10 ---
  paradaMaxHoras: { min: 3, max: 12, label: 'Parada: horas de servicio como mucho hacia atrás para tener bastantes impresiones esperadas' },
  paradaAgotadoPct: { min: 0.5, max: 1, label: 'Parada: parte del presupuesto de hoy ya gastada a partir de la cual el cero es «presupuesto agotado»' },
  desbocadaDiaFactor: { min: 1.2, max: 5, label: 'Desbocada: un día con gasto por encima de estas veces su presupuesto diario' },
  desbocadaMesFactor: { min: 1.01, max: 2, label: 'Desbocada: gasto del mes frente a lo que permite el presupuesto (1,15 = +15 %)' },
  desbocadaMesDesdeDia: { min: 2, max: 28, label: 'Desbocada: día del mes desde el que se compara el gasto del mes' },
  ritmoBandaInicio: { min: 0.02, max: 1, label: 'Ritmo: banda hasta el día 10 (0,20 = ±20 %)' },
  ritmoBandaMedia: { min: 0.02, max: 1, label: 'Ritmo: banda del día 11 al 15 (0,15 = ±15 %)' },
  agotadoMinDias: { min: 1, max: 7, label: 'Agotado: días de los últimos 7 con el presupuesto agotado antes de la hora' },
  agotadoCuotaPerdida: { min: 0.01, max: 0.9, label: 'Agotado: cuota perdida por presupuesto en 7 días que lo confirma (0,10 = 10 %)' },
  agotadoTardePct: { min: 0.05, max: 1, label: 'Agotado: impresiones de la tarde por debajo de esta parte de las habituales lo confirman' },
  // --- Tanda 3 ---
  paradaLimiteMesPct: { min: 0.5, max: 1.1, label: 'Parada: parte del límite mensual del presupuesto (30,4 × el diario) ya gastada a partir de la cual un cero no es «parada»' }
};

/** Umbrales guardados (parciales y quizá mal formados) → umbrales completos dentro de sus límites. */
export function mergeThresholds(saved: unknown): Thresholds {
  const out = { ...DEFAULT_THRESHOLDS };
  if (!saved || typeof saved !== 'object') return out;
  for (const k of Object.keys(DEFAULT_THRESHOLDS) as (keyof Thresholds)[]) {
    const v = Number((saved as Record<string, unknown>)[k]);
    const lim = THRESHOLD_LIMITS[k];
    if (Number.isFinite(v) && v >= lim.min && v <= lim.max) out[k] = v;
  }
  return out;
}
