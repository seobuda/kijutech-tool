# Optimización PPC · manual práctico de captación en Google Ads

**Documento vivo.** Encargo ADS-17-METODO (17 dic 2026). Técnicas que aplica un gestor sénior de captación de leads en
Google Ads, cruzadas con lo que la herramienta hace de verdad hoy: dónde se ve, qué mirar, cuándo hay evidencia, qué
recomendar al piloto, riesgo, cómo comprobarlo y cómo volver atrás.

## Gobierno de este documento

| | |
|---|---|
| **Es fuente de verdad de** | El método: qué técnica se usa, cuándo hay evidencia y quién la ejecuta |
| **Manda sobre él** | El código (`lib/ads/**`, pantallas de `app/(dashboard)/dashboard/ads/**`) para decir qué existe; Enric para las decisiones; `docs/ads/PRODUCTO-ADS.md` para el «para qué» |
| **No es** | Un permiso. Nada de aquí autoriza escribir en Google Ads, encender escrituras ni automatizar un cambio |
| **Lo actualiza** | Quien cambie una regla o una pantalla de las que cita, en el mismo cambio |
| **Cuándo** | Al construir, retirar o cambiar una técnica; al comprobar algo con una cuenta real |

## 0. Cómo leer este manual

**Estado** (cada técnica lleva uno):

| Estado | Significa |
|---|---|
| **Implementado** | Hay código, pantalla y pruebas en el repositorio. No acredita uso con una cuenta real: eso lo dicen `docs/ESTADO.md` y la sesión correspondiente |
| **Solo diagnóstico** | La herramienta lo detecta, lo calcula o lo argumenta; la acción la hace una persona en Google Ads |
| **Manual** | La herramienta no lo ve; se hace y se mira en Google Ads o en el CRM |
| **Falta** | No existe; aparece en la matriz de botones (§4) como necesidad, sin decidir |
| **En curso** | Código local de ADS-17 en la copia de trabajo, sin revisión de Codex ni pruebas en Docker; algunas piezas aún sin pantalla montada (se dice en cada técnica). No acredita uso real |

**Riesgo** (definición de `docs/ads/INVESTIGACION-GOOGLE-ADS.md` §3, la misma que usa `lib/ads/plan-rules.ts`):
R0 aviso o tarea · R1 cambio pequeño y reversible que no mueve volumen · R2 mueve volumen o varias entidades ·
R3 cambia lo que aprende el algoritmo (objetivo, estrategia, conversión, estructura) · RC decisión del cliente.

**Umbrales.** Las cifras que aparecen son las que usa hoy el código o la investigación, citadas como tales. No son
universales: casi todas son valores de partida editables (Google Ads → Ajustes) y muchas dependen del CPL máximo del
acuerdo de la cuenta. Donde no hay cifra fiable, se dice.

**Reglas de oficio que valen para todas** (investigación §1.1 y §1.3):

- La medición manda: con la medición rota, nada de pujas ni presupuesto hasta arreglarla.
- Diagnosticar antes de tocar: una anomalía abre una investigación, no un cambio.
- La cadencia depende del volumen y del riesgo, no del calendario. Mirar a diario una campaña con 6 leads al mes impide
  reunir evidencia.
- Un cambio cada vez por campaña, de tamaño acotado, y evaluado tras una ventana fijada antes de aplicarlo.
- La herramienta no cambia nada en Google Ads sin que una persona confirme. Las dos escrituras que existen (negativas y
  pausa por página caída) están apagadas por defecto (`writesEnabled`, `negativesEnabled`, `pauseEnabled`) y pasan por
  «Preparar» y «Confirmar» con billete de un solo uso (`lib/ads/write-rules.ts`).
- El ensayo de cambios de ADS-17 (`lib/ads/execution/`, Planificación → «Ensayar un cambio») no es una tercera escritura:
  prepara, valida y simula 14 técnicas (T01, T03, T05, T13, T13 bis, T15, T16, T18, T34-T37, T43, T47) y por defecto
  devuelve pasos manuales. El transporte vivo está bloqueado en el código (`LIVE_TRANSPORT_AUTHORIZED = false`) y ninguna
  forma de operación figura como verificada para la v26.

## 1. Las técnicas

Abreviaturas de pantallas (rutas en `docs/ads/ARQUITECTURA-INFORMACION-ADS.md` §2): **Hoy**, **Hallazgo**, **Cartera**,
**Cuenta · Resumen** (incluye la auditoría y la visibilidad), **Datos**, **Términos**, **Planificación**, **Porqué**,
**Rendimiento**, **Mes**, **Acuerdo**, **Leads**, **Aprendizaje**, **Ajustes**.

### A. Medición (siempre primero)

#### T01 · Limpiar las acciones de conversión principales
- **Estado:** solo diagnóstico. **Dónde:** Cuenta · Resumen → auditoría, control «conversiones» (`ctlConversions`,
  `lib/ads/audit-rules.ts`); saneamiento por tandas en `lib/ads/lead-rules.ts` (MED-01, MED-04) y `lib/ads/lead-measure.ts`.
- **Qué mirar:** dos principales que suben y bajan juntas (doble conteo), conversiones casi iguales a los clics en
  búsqueda sin marca, demasiadas acciones principales.
- **Evidencia:** la serie diaria por acción (Datos → por acción de conversión) muestra el patrón durante semanas, no un día.
- **Recomendar al piloto:** dejar como principal solo lo que es un contacto real; lo demás, secundaria. Avisar al cliente
  antes (el borrador lo prepara `lead-measure.ts`).
- **Riesgo:** R3. **Comprobar:** series en paralelo de la acción vieja y la nueva durante la ventana del plan.
- **Vuelta atrás:** volver a marcar la acción como principal; el periodo afectado puede necesitar T03.

#### T02 · Detectar la medición rota (a cero o inflada)
- **Estado:** implementado (detección). **Dónde:** Hoy → hallazgo 12 «Medición rota», con dos ramas «cero» e «inflada»
  (`lib/ads/medicion-rama.ts`); huella de etiquetas GTM/AW/G en la página (`lib/ads/tag-check.ts`).
- **Qué mirar:** conversiones a cero con clics normales, una etiqueta que llevaba 7 días en la página y deja de verse en
  dos comprobaciones, conversiones que se disparan sin más leads en el CRM.
- **Evidencia:** la fuente está sana (si no, el hallazgo dice «sin comprobar») y el CRM no acompaña el cambio.
- **Límite:** solo se ve el HTML servido; una etiqueta rota dentro del gestor de etiquetas no se ve.
- **Recomendar:** arreglar la etiqueta con quien lleve la web; no tocar pujas mientras tanto. **Riesgo:** R0 (avisar).
- **Comprobar:** conversiones de nuevo en línea con los leads del CRM. **Vuelta atrás:** no aplica (es un aviso).

#### T03 · Excluir de la puja los días sin medir
- **Estado:** solo diagnóstico. **Dónde:** Planificación → «Exclusión de datos» (PUJ-08, `dataExclusion`), con fechas
  calculadas desde el episodio de medición rota menos 1 día de retraso hasta el arreglo.
- **Recomendar:** aplicar cuanto antes en Google Ads → Herramientas → Exclusiones de datos, solo en las campañas
  afectadas; responder «Hecho (aplicado a mano)».
- **Riesgo:** R3. **Comprobar:** conversiones tras el arreglo dentro de la predicción del elemento (28 días).
- **Vuelta atrás:** una exclusión no se deshace; si el periodo estaba mal, se corrige su fecha (texto de la regla).

#### T04 · Prueba de punta a punta y modo de consentimiento
- **Estado:** manual (tareas fijas por cuenta: MED-07 y MED-11 en `lead-rules.ts`). **Dónde:** Leads → guía. En curso
  (ADS-17-TAGS): Cuenta · Resumen → auditoría → «Recorrido de la medición» (`lib/ads/trace/`): estado por etapa (probado a
  mano, detectado por un control o «sin comprobar»), simulador de escenarios que no lee ni envía nada y evidencia a mano
  de Tag Assistant, limpiada de datos personales y solo en pantalla.
- **Qué mirar:** que un contacto de prueba llegue a Google Ads y al CRM con su identificador; banner y modo de
  consentimiento en la web.
- **Límite:** la herramienta nunca envía un formulario de prueba (crea un contacto en el CRM del cliente: línea roja).
- **Riesgo:** RC para el consentimiento (es del cliente); R0 para la prueba. **Comprobar:** el contacto aparece en
  ambos lados. **Vuelta atrás:** borrar el contacto de prueba en el CRM, lo hace el cliente o quien lo gestione.

#### T05 · Sustituir una señal débil (clic en WhatsApp o teléfono como única conversión)
- **Estado:** solo diagnóstico (MED-09, `lead-rules.ts`). **Dónde:** Leads → guía, saneamiento.
- **Recomendar:** construir una señal mejor (formulario enviado, llamada larga, lead cualificado) y meterla primero como
  secundaria; nunca degradar la señal vieja sin sustituto. **Riesgo:** R3.
- **Comprobar:** series en paralelo antes de cambiar la principal. **Vuelta atrás:** devolver la principal a la vieja.

#### T06 · Conservar el identificador de clic hasta el CRM
- **Estado:** implementado como texto para copiar (`lib/ads/lead-capture-script.ts`) y medición de la fuga (MED-05:
  señal si más del 20 % de los leads de anuncios en 30 días llegan sin identificador, con al menos 5 leads).
  La instalación en la web es manual. **Dónde:** Leads → guía y Leads → cliente.
- **Riesgo:** R0 (instalarlo no toca la cuenta). **Comprobar:** baja la proporción de leads sin identificador.
- **Vuelta atrás:** quitar el fragmento de la web.

### B. Retraso de conversión y formularios

#### T07 · No juzgar los días que aún no han madurado
- **Estado:** implementado en el diagnóstico. **Dónde:** Hallazgo (diagnóstico de caídas) y Porqué (sin los 2 días
  inmaduros, `lib/ads/why-dims.ts`); curva F(d) por acción en `lib/ads/diagnosis.ts` (`lagCurve`, `dayMaturity`).
- **Qué mirar:** qué fracción de conversiones está ya registrada a los d días del clic. Google atribuye al día del clic:
  un lead que llega tarde rellena el pasado.
- **Evidencia:** la curva solo se calcula con 30 conversiones o más en la muestra; con menos se supone plana y se dice.
  En formulario y llamada de negocio local la curva suele ser casi plana; importa en lead cualificado y venta.
- **Recomendar:** no bajar pujas ni presupuesto por los dos o tres últimos días. **Riesgo:** R0.
- **Comprobar:** a la semana, el día «malo» se ha rellenado. **Vuelta atrás:** no aplica.

#### T08 · Conocer el retraso del dato horario
- **Estado:** implementado. **Dónde:** Ajustes (retraso del latido: mediana, 9 de cada 10 y máximo de 7 días,
  `lib/ads/hourly-lag.ts`). Las reglas suponen 2 horas (`HOURLY_LAG_HOURS`, `lib/ads/findings.ts`).
- **Qué mirar:** si el percentil 90 medido supera el supuesto, la parada por horas puede saltar por retraso del informe.
- **Límite:** es un techo: una hora sin impresiones de verdad también cuenta como retraso.
- **Recomendar:** si el retraso medido es mayor, pedir que se revise el supuesto antes de fiarse de «sin impresiones
  desde las HH:00». **Riesgo:** R0.

#### T09 · Formulario vivo, sin enviar nada
- **Estado:** implementado. **Dónde:** Hoy → hallazgo 3 (página o formulario caído); comprobación diaria del formulario
  (`lib/ads/form-check.ts`, `lib/ads/landing.ts`): existe el formulario, a dónde envía, su huella de campos y si el nombre
  del destino resuelve (DNS, sin pedirle nada).
- **Evidencia:** caída = dos fallos seguidos con al menos 10 minutos entre ellos; 403/429 = «no comprobable», nunca caída.
- **Recomendar:** avisar a quien lleve la web; si todas las páginas con gasto están caídas, ver T45.
- **Riesgo:** R0. **Comprobar:** la siguiente comprobación sale bien.

#### T10 · El lead no llega al cliente
- **Estado:** implementado con CRM al día. **Dónde:** Hoy → hallazgo 5 (`ruleLeadDelivery`, `lib/ads/signal-rules.ts`).
- **Evidencia:** Google cuenta conversiones y el CRM no recibe leads. Sin CRM al día, «sin comprobar»
  (`lib/ads/lead-freshness.ts`), nunca «bien» ni «roto».
- **Recomendar:** revisar la integración formulario → CRM antes que la campaña. **Riesgo:** R0.

#### T11 · Medir el retraso de cualificación del CRM
- **Estado:** en curso, solo diagnóstico. Antes faltaba; la investigación (§5.4) pide una curva por acción del CRM (lead
  cualificado, venta). **Dónde:** Leads → cliente → cohortes del CRM (`lib/ads/cohorts/`, ADS-17-CRM): por mes del lead,
  cualificados y ventas con su curva de madurez y los meses inmaduros marcados. Necesita leads marcados y el cliente
  autorizado.
- **Fuentes alternativas (ninguna activa con un cliente real):** las marcas de Leads (lo que hay hoy); oportunidades de
  GoHighLevel en solo lectura, un CSV anonimizado o datos simulados (`lib/ads/opportunities/`, apagado por defecto y sin
  pantalla montada); y eventos de etapa de los workflows nativos de GoHighLevel (`lib/ads/stages/`, ruta apagada y sin
  almacén todavía). Ver §4 bis.
- **Límite:** GoHighLevel da la etapa ACTUAL y cuándo entró en ella, no el historial: una etapa anterior solo tiene cota
  («antes de…»). Con menos de 10 eventos de fecha exacta no hay curva.
- **Recomendar:** no evaluar la tasa de cualificación de las últimas semanas como definitiva. **Riesgo:** R0.

### C. Horario (dayparting)

#### T12 · Leer el rendimiento por día de la semana y hora
- **Estado:** implementado en la rama (encargo ADS-17-DATOS; pendiente de la revisión de Codex). **Dónde:** Datos → por
  horas, matriz día × hora con coste, clics, conversiones y CPL, total o media por día visto, y CSV
  (`lib/ads/hour-matrix.ts`). Guarda 60 días por horas (`HOURLY_KEEP_DAYS`).
- **Qué mirar:** franjas con gasto sostenido y sin conversiones; diferencias entre días laborables y fin de semana.
- **Honestidad del dato:** una celda no vista es «sin datos», no 0; el CPL sin conversiones es «sin conversiones».
  La matriz describe, no recomienda.
- **Límite:** la matriz mezcla todas las acciones de conversión (llamada y formulario juntos) y no separa dispositivo.
  En curso (ADS-17-DATOS18): debajo, llamadas y formularios por franja desde un CSV de Google Ads que se abre en el
  navegador (no se sube ni se guarda), contrastado con lo guardado (`lib/ads/breakdown/hour-action.ts`). Ver §4.
- **Evidencia:** pocas conversiones por celda no permiten afirmar nada; agrupar en franjas antes de concluir.

#### T13 · Madrugada con gasto y sin ninguna conversión
- **Estado:** solo diagnóstico. **Dónde:** Planificación → «Horario y dispositivo» (PUJ-07, `hourDevice`). Apagada en
  cuentas de poco volumen salvo que se encienda por cuenta (`LOW_VOLUME_CAPS`).
- **Evidencia (regla actual):** 0-7 h, 90 días, gasto ≥ 2 × CPL máximo, ≥ 20 clics y ninguna conversión
  (`nightTotals`, `nightFlagged` en `lib/ads/hour-opportunities.ts`).
- **Dos salidas (ADS-17-HORAS, en la rama):** si `nightGaps` no encuentra huecos, propuesta R2 de siempre; si falta algo
  (desglose viejo, medición rota, pocas conversiones esperadas con la tasa del resto, muchos clics de los 3 últimos días),
  un «Revisar» R0 sin predicción que lista lo que falta.
- **Recomendar:** quitar el recurso de llamada fuera del horario de la ficha, no la campaña: los formularios nocturnos
  pueden ser leads baratos. Apagar la franja solo si tampoco llegan formularios.
- **Riesgo:** R2 (propuesta) o R0 («Revisar»). **Comprobar:** la propuesta lleva la predicción que fija hoy el código
  (coste entre −10 % y 0 % sin perder conversiones en 28 días); es un valor de partida, no validado con una cuenta real.
- **Vuelta atrás:** la del código: si las conversiones caen más de un 10 % en 28 días, volver a la programación anterior.

#### T13 bis · Franjas de 2 a 6 horas que convierten poco (fuera de la madrugada)
- **Estado:** solo diagnóstico, exploratorio (encargo ADS-17-HORAS; en la rama, pendiente de la revisión de Codex).
  **Dónde:** Planificación → vista «margen», sección «Planificación», dentro de PUJ-07 y con su apagado por volumen
  (`lib/ads/hour-opportunities.ts`, `hourOpportunities`).
- **Qué sale:** un «Revisar» R0 por franja, como mucho 2 por campaña, de tipo evidencia y sin predicción. Nunca propone
  porcentaje de puja, exclusión, ahorro ni probabilidad de azar (`NOT_CLAIMED`): se prueban 120 franjas por campaña y la
  peor siempre parece rara.
- **Evidencia que exige** (`HOUR_RULES`, fijos en el código y no del panel): medición sana en todo el periodo, desglose
  de ≤ 14 días que cuadra con el diario, campaña de Búsqueda sin cambio de estrategia ni límite de presupuesto, mínimos de
  días con gasto, clics y conversiones, y una franja que convierte la mitad o menos de lo esperado, pasa un cribado
  interno de Poisson corregido por las franjas probadas, gasta ≥ 2 CPA del resto y, con desglose por día, se repite en
  ≥ 3 días. Si falta, «Franjas horarias: sin comprobar» o una nota con las campañas no evaluadas y su motivo.
- **Con Smart Bidding:** también se señala, solo para investigar; Google ya ajusta por hora.
- **Recomendar al piloto:** los pasos de `REVIEW_TODO`: validar en otro periodo, comprobar el retardo de conversión, la
  calidad de los leads y el seguimiento a esas horas. Si después hace falta cambiar la programación, se hace a mano (T15).
- **Riesgo:** R0. **Comprobar:** que la señal se repite en otro periodo. **Vuelta atrás:** no aplica (no cambia nada).
- **Límite:** umbrales provisionales; mezcla llamada y formulario. No se da por madura la conversión de los últimos días.

#### T14 · Llamadas fuera de horario o que nadie coge
- **Estado:** implementado (detección). **Dónde:** Hoy → hallazgo 7 (`ruleCalls`, franjas `CALL_BANDS`).
- **Recomendar:** programar el recurso de llamada al horario en que alguien atiende; hablar con el cliente si se pierden
  en horario. **Riesgo:** R1 para la programación del recurso; RC para la atención del cliente.

#### T15 · Programación de anuncios con Smart Bidding
- **Estado:** manual. La herramienta no tiene botón para la programación.
- **Criterio vigente en el código (PUJ-07):** con Smart Bidding los ajustes por hora o dispositivo no sirven salvo el
  −100 % o un objetivo distinto por segmento [comprobar en la ayuda de Google antes de aplicarlo a una cuenta concreta].
- **Recomendar:** programar solo para excluir franjas con evidencia (T13) o por la capacidad de atención del cliente.
  Una franja de T13 bis no basta por sí sola: primero se valida en otro periodo.
  **Riesgo:** R2. **Vuelta atrás:** restaurar la programación anterior (apuntarla antes de cambiarla).
- **En curso (ADS-17-EXEC):** Planificación → «Ensayar un cambio» enseña la programación de antes y de después, los pasos
  para hacerlo a mano y cómo volver (`prepareRevert`). Es un ensayo: no escribe en Google Ads.

### D. Subasta y cuota

#### T16 · Cuota perdida por presupuesto, leída con la estrategia
- **Estado:** solo diagnóstico (argumento o propuesta). **Dónde:** Planificación → «Cuota perdida por presupuesto»
  (CUO-02); la cuota se pondera por impresiones elegibles o se usa la cifra de Google de la ventana (`lib/ads/share.ts`).
- **Evidencia:** la regla actúa con pérdida ≥ 10 % en búsqueda sin marca. La cuota tarda 2-3 días en ser fiable
  (investigación §9.4).
- **Recomendar:** en maximizar conversiones sin objetivo, estar limitada es el diseño; solo importa si el CPL está
  dentro del máximo. Con margen, mover presupuesto dentro del contrato o argumentar al cliente.
- **Riesgo:** R2 (mover) o RC (más inversión). **Vuelta atrás:** devolver el presupuesto a su campaña.

#### T17 · Separar presupuesto, ranking, competencia y mercado
- **Estado:** implementado (lectura). **Dónde:** Cuenta · Resumen → visibilidad (el «profesor de subasta» de
  `lib/ads/share.ts`): tendencia de 8 semanas frente a la propia línea base, marca aparte y cambios propios antes de culpar
  a la competencia.
- **Recomendar:** actuar según la lectura (presupuesto, objetivo exigente, calidad o menos búsquedas), con la confianza
  que da la pantalla. **Riesgo:** depende de la acción (R2 o R3).

#### T18 · Topes de CPC que impiden entrar y CPC anómalo
- **Estado:** solo diagnóstico. **Dónde:** Planificación → «CPC anómalo y topes» (PUJ-10).
- **Evidencia (regla actual):** CPC de 7 días ≥ factor editable × mediana de 12 semanas; tope de cartera por debajo del
  percentil 90 del CPC de los términos que convierten con pérdida por ranking ≥ 15 %.
- **Recomendar:** primero mirar términos e historial de cambios; si es el tope, subirlo en pasos del 10-20 %.
- **Riesgo:** R2. **Vuelta atrás:** si el CPL pasa del máximo en 28 días, volver al tope anterior.

#### T19 · Informe de subastas
- **Estado:** manual en origen: la API no lo devuelve (investigación §9.2). En curso (ADS-17-SUBASTAUI): Cuenta · Resumen
  → Visibilidad → «Competidores en la subasta»; se descarga el CSV en Google Ads → Estadísticas de subastas y se abre ahí.
  Se lee en el navegador (`lib/ads/lab/auctions.ts`), sin servidor, sin red y sin guardar.
- **Límite:** las cifras «< 10 %» se quedan como tal; un CSV es una ventana de fechas, no una serie.
- **Recomendar:** mirarlo al revisar marca (T25) y ante una subida de CPC sin causa propia. **Riesgo:** R0.

#### T20 · Contar con los cambios de Google antes de culpar al mercado
- **Estado:** solo diagnóstico. **Dónde:** Hallazgo → diagnóstico (calendario de Google, `lib/ads/diagnosis-calendar.ts`).
- **Ejemplo:** desde el 17 ago 2026, las campañas con CPA objetivo limitadas por presupuesto pujan hasta el objetivo; la
  investigación (§9.5) recoge subidas de CPC sin competidor nuevo.
- **Recomendar:** comprobar el calendario antes de tocar pujas. **Riesgo:** R0.

### E. Términos, palabras y estructura

#### T21 · Lote semanal de términos con protecciones
- **Estado:** implementado. **Dónde:** Términos, vista «Lote» (`lib/ads/terms.ts`, `lib/ads/term-rules.ts`). Cadencia
  por nivel del cliente (A y B cada 7 días, C cada 14).
- **Protecciones:** marca, lista de protegidos y términos con conversiones no se proponen; ninguna negativa de frase puede
  bloquearlos.
- **Recomendar:** aprobar grupos, copiar y pegar en Google Ads o «Aplicar» con «Preparar» y «Confirmar» si las escrituras
  están encendidas (solo admin las enciende). **Riesgo:** R1 (exacta) o R2 (frase).
- **Comprobar:** cierre automático cuando la negativa aparece en el historial de cambios.
- **Vuelta atrás:** quitar la negativa de la lista `[Kijutech] Negativas · …` o de la campaña.

#### T22 · Un término nuevo se come el gasto del día
- **Estado:** implementado. **Dónde:** Hoy → hallazgo 9.
- **Recomendar:** decidir hoy si es intención mala (negativa) o buena (palabra clave propia). **Riesgo:** R1/R2.

#### T23 · Negativas que bloquean lo que convierte
- **Estado:** implementado. **Dónde:** auditoría, control «negativas_bloquean» (`negativeConflicts`).
- **Límite:** las variantes cercanas que añade Google no se ven; el control lo dice.
- **Recomendar:** quitar o estrechar la negativa. **Riesgo:** R2. **Vuelta atrás:** volver a añadirla.

#### T24 · Búsquedas de lugares fuera de la zona
- **Estado:** implementado (auditoría «lugares_fuera_zona»). Depende de la zona de la ficha con fecha de confirmación:
  con más de 6 meses, baja a «confirmar con el responsable» (NEG-07).
- **Recomendar:** negativas de lugar o lista compartida. **Riesgo:** R1/R2.

#### T25 · Marca separada y con puja sencilla
- **Estado:** solo diagnóstico. **Dónde:** auditoría «marca_generico»; Planificación → «Marca con Smart Bidding»
  (PUJ-11) y «Regla única de marca» (CUO-06).
- **Recomendar:** marca en campaña aparte con cuota objetivo y tope de CPC bajo; informarla aparte como gasto defensivo.
  Mantenerla si hay competidores pujando (T19) o si una prueba midió que apagarla pierde leads totales (T48).
- **Riesgo:** R2. **Vuelta atrás:** si los leads de marca caen más de un 15 % en 28 días, volver a la estrategia anterior.

#### T26 · Estructura ni demasiado partida ni demasiado junta
- **Estado:** solo diagnóstico, parcial. **Dónde:** Planificación → EST-03: campañas pequeñas (menos de 15 conversiones en
  la ventana) que podrían juntarse. La mezcla de servicios de valor distinto queda «sin comprobar» en la revisión: falta
  la economía por servicio del acuerdo. En curso (ADS-17-LAB): rentabilidad por servicio y topes de CPL por servicio en el
  laboratorio (`lib/ads/lab/service-economics.ts`), con acciones pero sin panel montado.
- **Riesgo:** R3 (cambia lo que aprende la puja). **Comprobar:** CPL y volumen 2 ciclos después.

#### T27 · Gasto que Google esconde y términos en tendencia
- **Estado:** solo diagnóstico, apagado en poco volumen (TER-09, TER-10). **Dónde:** Planificación → «¿Dónde se va el
  dinero?». **Recomendar:** si el gasto invisible es alto, revisar concordancias y negativas, no adivinar términos.

### F. Calidad del lead y CRM

#### T28 · Lista semanal: qué contactos eran buenos
- **Estado:** implementado. **Dónde:** Leads → cliente (marcar leads, lista semanal). La lista al cliente es un borrador
  que envía una persona por el canal que ya usa (NEG-05); enviarla sola sería un mensaje a un cliente real.
- **Riesgo:** R0.

#### T29 · Calidad por campaña, franja y zona
- **Estado:** implementado con leads marcados. **Dónde:** Leads (LEAD-01 y 02 calidad por campaña en 90 días; LEAD-03 no
  válidos por franja; LEAD-06 no válidos por fuera de zona, señal > 10 %; LEAD-08 por vía de entrada).
- **Recomendar:** usar la calidad, no solo el CPL, para decidir horario (T13), zona (T37) y campañas.
- **Evidencia:** con pocos marcados la señal es débil; las reglas exigen mínimos (p. ej. 5 no válidos en LEAD-03).

#### T30 · Subir lead cualificado y venta a Google (conversiones offline)
- **Estado:** implementado y apagado por defecto (`lib/ads/lead-upload.ts`, Data Manager API). Solo sube con consulta
  legal hecha, cliente autorizado, sector no sensible, encendido por super_admin, credencial aparte, acción válida y la
  confirmación de que el CRM no sube a la misma acción. Este documento no acredita ninguna subida real.
- **Límites conocidos (investigación §9.3):** no se pueden retirar conversiones; un registro malo puede tumbar el lote.
- **Una sola fuente de subida por cliente y acción:** o la acción nativa «Google AdWords» de un workflow de GoHighLevel,
  o la cola de Brain; nunca las dos (Google la contaría dos veces). Comparativa en `docs/ads/ALTA-GHL-ADS.md` §3. Hoy no
  se activa ninguna: cualquier subida real es línea roja.
- **Riesgo:** R3. **Comprobar:** conciliación fila a fila. **Vuelta atrás:** no hay retirada; se corrige el valor.

#### T31 · Leads totales del negocio como árbitro
- **Estado:** implementado en parte (NEG-06 con leads de formulario de todas las fuentes; el CRM no trae llamadas ni
  WhatsApp). En curso: en las cohortes del CRM, llamadas y WhatsApp por mes se pegan como texto agregado (se valida y no
  se guarda). Con el reparto de formularios de GoHighLevel (ADS-17-GHL), el núcleo sigue guardando todos los envíos y
  solo los asignados entran en Ads, así que el árbitro no pierde los demás. **Recomendar:** si Google sube y los leads
  totales no, sospechar canibalización (T33, T25).

#### T32 · Tasa de cierre vigilada
- **Estado:** implementado si el CRM informa ventas (NEG-04, trimestre frente al anterior). En curso: tasa de cierre de
  las oportunidades de GoHighLevel o del CSV (`closeRateView`, sin pantalla montada). Si cae y la mezcla de términos no
  cambió, la causa es comercial: hablar con el cliente, no tocar la campaña. **Riesgo:** RC.

### G. Performance Max y automatismos de Google

#### T33 · Redes de PMax y canibalización con Búsqueda
- **Estado:** solo diagnóstico. **Dónde:** auditoría «pmax_redes» (sin reparto si más del 90 % es «mixto»,
  `PMAX_MIXED_SHARE`); Planificación → GOO-02 (apagada en poco volumen).
- **Criterio de la investigación (§1.2):** no recomendar PMax de leads hasta que Búsqueda convierta y la conversión venga
  del CRM; una PMax heredada que funciona se audita, no se desmonta por regla. La cifra de 30 leads cualificados al mes es
  criterio de expertos, no mínimo de Google.
- **Riesgo:** R3.

#### T34 · AI Max, textos automáticos, recomendaciones autoaplicadas
- **Estado:** solo diagnóstico. **Dónde:** auditoría «ai_max», «textos_automaticos», «autoaplicadas»,
  «recomendaciones» y «caduca_feb_2027».
- **Recomendar:** apagar autoaplicadas que tocan gasto; AI Max solo como experimento (T49 o T50), nunca por defecto
  (investigación §1.2). **Riesgo:** R2/R3.

#### T35 · Socios de búsqueda y Display dentro de Búsqueda
- **Estado:** solo diagnóstico. **Dónde:** auditoría «socios_busqueda» y «display_en_busqueda»; Planificación → GOO-05.
- **Recomendar:** decidir por coste por lead (mejor cualificado), no por CTR. **Riesgo:** R2.

### H. Dispositivo, zona y página

#### T36 · Dispositivo con lead caro
- **Estado:** solo diagnóstico. **Dónde:** Planificación → PUJ-07 (dispositivo); Porqué → por dispositivo y red. En
  curso (ADS-17-DATOS18): Datos → «Por campaña» → tabla por dispositivo con filtro de red, cobertura, regla de evidencia
  y CSV (`lib/ads/breakdown/device.ts`). Describe; no propone ajuste.
- **Evidencia (regla actual):** ≥ 10 conversiones en el dispositivo y en el resto, intervalos de la tasa sin solaparse y
  CPA > 1,5 × el del resto.
- **Recomendar:** preferir un objetivo de CPA distinto por dispositivo antes que el −100 %. **Riesgo:** R2.
- **Vuelta atrás:** si las conversiones caen más de un 15 % en 28 días, quitar el ajuste.

#### T37 · Presencia frente a interés y zona real
- **Estado:** solo diagnóstico. **Dónde:** auditoría «presencia_interes» (coste de personas fuera de la zona) y
  «zona_real» (frente a la ficha).
- **Recomendar:** presencia física en negocio local, salvo motivo apuntado. **Riesgo:** R2.

#### T38 · Página con gasto y sin resultado, velocidad y sintonía
- **Estado:** solo diagnóstico. **Dónde:** Planificación → LAN-05, LAN-03 (velocidad de las páginas con gasto), LAN-02
  (sintonía término → anuncio → página, apagada en poco volumen) y LAN-01 (nivel de calidad: diagnóstico, no objetivo).
- **Recomendar:** cambios de página con quien lleve la web; medir antes y después. **Riesgo:** R0 para la herramienta;
  el cambio de web es del cliente o de su web (RC).

#### T39 · Embudo después del clic y clics sin sesión
- **Estado:** LAN-07 en curso, solo diagnóstico (ADS-17-GA4; antes faltaba). **Dónde:** Planificación (vista `margen`),
  dentro de la revisión. Por página de destino, clics de Ads frente a sesiones de Búsqueda de pago de GA4 y `form_start`
  y `form_submit` por separado, 90 días (`lib/ads/funnel/`). Usa la propiedad de Analytics de la ficha del cliente y el
  `runReport` de la fuente de métricas del núcleo; si no está, «sin comprobar». Apagado en poco volumen. Sin uso con una
  propiedad real. PRO-10 solo diagnóstico: días con clics de Ads muy por encima de las sesiones de pago (al menos 14 días
  con datos).
- **Límite:** depende de la medición mejorada de GA4 (`form_start`/`form_submit`); un formulario incrustado de un tercero
  puede no lanzarlos. Páginas con menos de 10 sesiones van a «otras».
- **Recomendar:** ante picos de clics sin sesión, revisar tráfico inválido en Google Ads. **Riesgo:** R0.

### I. Anuncios

#### T40 · Anuncio rechazado con gasto
- **Estado:** implementado. **Dónde:** Hoy → hallazgo 2. **Recomendar:** corregir o recurrir hoy. **Riesgo:** R1.

#### T41 · Cobertura mínima, recursos flojos y cumplimiento del sector
- **Estado:** solo diagnóstico (ANU-01, ANU-02 apagada en poco volumen, ANU-04 CTR en caída, ANU-06 sector regulado,
  ANU-07 coherencia con la ficha). Borrador de anuncio solo a petición (ANU-05). Auditoría: «recurso_llamada» y
  «enlaces_sitio» (404/410 definitivo; 5xx con dos fallos).
- **Criterio:** la fuerza del anuncio no es objetivo (investigación §1.1). **Riesgo:** R1.

#### T42 · Tests de anuncios sin autoengaño
- **Estado:** manual y aparcado (ANU-03). En la mayoría de cuentas locales no hay volumen: mejor no testar que testar mal.
- **Si hay volumen (investigación §5.6):** conversiones por impresión, horizonte fijado antes, nunca parar al primer «95 %»
  mirado a diario. El único A/B limpio es un experimento de campaña (T49).
- **En curso (ADS-17-LAB):** el laboratorio diseña y evalúa pruebas de anuncios con horizonte fijado antes
  (`lib/ads/lab/experiments.ts`); sin panel montado.

### J. Puja

#### T43 · Estrategia acorde al volumen y objetivo realista
- **Estado:** solo diagnóstico. **Dónde:** Planificación → PUJ-02 y PUJ-04; estado de Smart Bidding guardado a diario
  («aprendiendo», «limitada», `lib/ads/bidding-status.ts`).
- **Criterio (investigación §1.2):** el objetivo es el CPL que el negocio puede pagar (Acuerdo), no el que pide Google.
- **Riesgo:** R3. **Vuelta atrás:** volver al objetivo anterior, apuntado antes.

#### T44 · Manos quietas tras un cambio
- **Estado:** implementado. **Dónde:** Planificación → PUJ-06: una campaña tocada queda bloqueada hasta una fecha y las
  propuestas R2/R3 sobre ella salen con «esperar al …».
- **Criterio de la investigación:** cambios de ±20 % como mucho, uno cada 10-14 días, evaluar tras 2 ciclos de
  conversión o 2 semanas. Es criterio de practicantes, no regla de Google.

### K. Presupuesto

#### T45 · Página caída con gasto: proponer pausa
- **Estado:** implementado y apagado por defecto (`lib/ads/pause-proposals.ts`). Crea una propuesta y avisa con enlace;
  una persona pulsa «Pausar campaña…», ve el plan y confirma. Igual para reanudar.
- **Coste aceptado:** una página caída de madrugada sigue gastando hasta que alguien confirme. **Riesgo:** R2.

#### T46 · Ritmo de gasto, campaña parada o desbocada, cierre del cliente
- **Estado:** implementado. **Dónde:** Hoy → hallazgos 4, 6 (incluye cierre del cliente sin pausar) y 8.
- **Recomendar:** comprobar el historial antes de corregir; con el cierre apuntado, pausar o dejar solo formulario.

#### T47 · Escenarios, reducción honesta y escalado con semáforo
- **Estado:** solo diagnóstico (argumento RC). **Dónde:** Planificación → PLAN-02, PLAN-03, ESC-03 (semáforo de
  medición, calidad y capacidad), ESC-04, NEG-02 (capacidad del cliente) y PUJ-05 (reparto por retorno marginal).
- **Criterio:** el lead adicional se compara con el CPL máximo, no con el medio; sin curva estimable no se inventa
  escenario. Con la agenda llena, bajar o pausar ese servicio, nunca subir.
- **Recomendar:** subir por tramos del 10-20 % y medir dos semanas (texto de la regla). **Vuelta atrás:** volver al
  presupuesto anterior.

### L. Experimentos y aprendizaje

#### T48 · Prueba por semanas alternas (marca, socios, remarketing)
- **Estado:** manual (la guía está en CUO-06). Encender y apagar por semanas completas, 4-8 semanas, midiendo leads totales
  del CRM, clics orgánicos y llamadas desde la ficha. Con menos de unos 10 leads por semana, «no concluyente».
- **En curso (ADS-17-LAB):** registro de la prueba con calendario alterno, semanas apuntadas y veredicto (comparación de
  Poisson), guardado por cliente en `ads_plan_data` (tipo «lab_experimentos»). El encendido y apagado sigue siendo a mano.
  Acciones listas; panel sin montar.

#### T49 · Experimento dentro de la cuenta
- **Estado:** implementado (`createExperiment`, `lib/ads/plan.ts`): mitad de las campañas al azar con semilla
  reproducible, la otra de control, 2-4 semanas, mínimo 4 campañas. **Dónde:** Planificación → «Probar en la mitad».
  El cierre compara antes y después de tratadas y control; sin cobertura suficiente, «sin veredicto».
- **Límite:** lo aplicado en las tratadas se hace a mano en Google Ads.

#### T50 · Experimentos de campaña de Google
- **Estado:** manual. Útiles para estrategia de puja, AI Max o concordancias en cuentas con volumen. En curso: el
  laboratorio registra el diseño y apunta los resultados; el cuerpo para la API es solo vista previa (`sendable: false`).

#### T51 · Evaluar lo aplicado contra su predicción
- **Estado:** implementado. **Dónde:** Aprendizaje; Planificación (elemento «Aplicado: …»). Las propuestas R2/R3 llevan
  hipótesis, métrica, efecto esperado, ventana y vuelta atrás (APR-01/02).

### M. Gobierno de la cuenta

#### T52 · Cambios ajenos en algo con gasto
- **Estado:** implementado. **Dónde:** Hoy → hallazgo 11; autores clasificados en agencia, cliente, Google y herramienta.
- **Límite:** los cambios hechos con Editor están por comprobar con una cuenta real (investigación §9.2).

#### T53 · Acuerdo de objetivos por cliente
- **Estado:** implementado. **Dónde:** Acuerdo (CPL máximo y presupuesto pactados con versión). Sin acuerdo, muchas
  reglas de dinero quedan «sin comprobar». **Riesgo:** RC.

## 2. Rutinas

Cada rutina se adapta al volumen de la cuenta: una cuenta con pocos leads se revisa menos, no más.

| Cadencia | Qué hacer | Dónde | Técnicas |
|---|---|---|---|
| **Diaria (10-15 min)** | ¿Hay algo roto? Responder lo urgente; no arreglar durante la revisión: crear tarea | Hoy → Hallazgo → «Ver estos datos» | T02, T09, T10, T14, T22, T40, T45, T46, T52 |
| **Diaria, nunca** | No juzgar conversiones de ayer ni términos de un día | — | T07, T08 |
| **Semanal** | Lote de términos; leads de la semana; CPL frente al máximo; estado de la puja | Términos, Leads, Cuenta · Resumen | T21, T23, T24, T28, T29, T43 |
| **Según nivel (A 7, B 14, C 30 días)** | Revisión de cuenta con el guion: auditoría y planificación | Cartera → cuenta → Resumen → Planificación | T01, T13, T13 bis, T16-T18, T25, T33-T38, T41, T44 |
| **Mensual** | Cierre del mes, reparto de presupuesto, autoaplicadas, informe | Mes, Planificación, auditoría | T31, T34, T47, T51 |
| **Trimestral** | Prueba de punta a punta, tasa de cierre, revisión trimestral, estrategia de marca y PMax | Leads → guía, Planificación («Copiar revisión trimestral») | T04, T26, T32, T33, T48 |
| **Por evento** | Web nueva, banner de cookies, cambio de estrategia, cambio de Google, cuenta heredada | Hallazgo y auditoría | T02, T03, T06, T20 |

## 3. Qué recomendar al piloto: orden de decisión

1. ¿La medición está sana? Si no: T02, T03. Nada más.
2. ¿Hay un hecho duro (cuenta, página, rechazo, lead que no llega)? Resolverlo primero.
3. ¿La campaña está en manos quietas (T44)? Esperar.
4. ¿Hay evidencia con el mínimo de la regla? Si no, «no concluyente» y la siguiente comprobación.
5. Elegir el cambio más pequeño que prueba la hipótesis, con predicción y vuelta atrás escritas.
6. Si la decisión es del cliente (RC), preparar el argumento, no un botón.

## 4. Matriz de botones necesarios

Ningún botón nuevo escribe en Google Ads. Los que faltan se proponen como lectura, registro o texto para copiar; cada uno
requiere su decisión (protocolo de `CLAUDE.md`) antes de construirse.

| Técnica | Botón | Dónde | Permiso | Escribe en Google | Estado |
|---|---|---|---|---|---|
| Todas | «Abrir Google Ads» | Hallazgo, cuenta | view | No | Existe |
| Todas con hallazgo | «Ver estos datos» | Hallazgo → Datos | view | No | Existe |
| Revisión | «Hacer la revisión ahora» / «Rehacer…», «Marcar leída», «Marcar revisada» | Planificación, Resumen | edit | No | Existe |
| Propuestas | «Hecho (aplicado a mano)», «Más tarde», «No aplica», «El cliente lo quiere así» | Planificación | edit | No | Existe |
| T49 | «Probar en la mitad» | Planificación | edit | No | Existe (cambio sin confirmar en la rama) |
| T47 | «Copiar revisión trimestral» | Planificación | edit | No | Existe |
| T21 | Aprobar grupos, copiar, «Rehacer el lote» | Términos | edit | No | Existe |
| T21 | «Preparar» → «Confirmar» negativas | Términos | edit, con escrituras encendidas por admin | Sí, con confirmación | Existe, apagado por defecto |
| T45 | «Pausar campaña…» / reanudar | Hallazgo | edit, con escrituras encendidas por admin | Sí, con confirmación | Existe, apagado por defecto |
| T12 | CSV de la matriz por horas | Datos → por horas | view | No | Existe en la rama |
| T12, T13 | Llamadas y formularios por franja (CSV abierto en el navegador) | Datos → por horas | view | No | En curso (sin guardar el CSV) |
| T36 | Tabla por dispositivo con CSV | Datos → por campaña | view | No | En curso |
| T11 | Cohortes del CRM y curva de madurez | Leads → cliente | view | No | En curso |
| T11, T31, T32 | Oportunidades de GoHighLevel, CSV anonimizado o simulación | Leads → cliente | view | No | En curso, apagado y sin pantalla montada |
| T31 | Pegar llamadas y WhatsApp agregados por mes | Leads → cliente | view | No | En curso (se valida, no se guarda) |
| T19 | Abrir el CSV del informe de subastas | Cuenta · Resumen → Visibilidad | view | No | En curso (solo en el navegador) |
| T39 | Embudo por página con GA4 | Planificación | view | No | En curso («sin comprobar» sin la fuente) |
| T04, T06 | Recorrido de la medición y evidencia de Tag Assistant | Cuenta · Resumen → auditoría | view | No | En curso (solo en pantalla) |
| T15 y otras 13 | «Ensayar» un cambio: antes, después y vuelta atrás | Planificación (`margen`, `dinero`) | edit | No (transporte vivo bloqueado) | En curso |
| T48, T50, T42, T26 | Registrar una prueba manual con fechas, métrica y veredicto; rentabilidad por servicio | Laboratorio | view / edit | No (vista previa) | En curso, acciones sin panel montado |
| Todas | «Manual de técnicas» con evidencia de la revisión | Planificación | view | No | En curso |
| Leads | Reparto formulario → cuenta de GoHighLevel | Leads → cliente | admin (guardar), edit (actualizar) | No | En curso |
| T11, T30 | Etapas nativas de GoHighLevel por workflow o Marketplace | — (ruta de recepción) | firma o secreto por cliente | No | En curso, apagado y sin almacén |

## 4 bis. Fuentes preparadas, alternativas y límites (ADS-17)

Nada de esta sección está en uso con un cliente real ni ha pasado la revisión de Codex. Cada fuente es opcional: si no
está, la técnica dice «sin comprobar» y sigue la anterior.

| Dato | Fuente preparada | Alternativas | Límites y lo no verificado |
|---|---|---|---|
| Qué formulario va a qué cuenta | Reparto en Leads → cliente (`lib/ads/ghl/`), sobre la conexión de GoHighLevel del núcleo | Sin reparto: Ads ingiere como antes (todos los formularios, campaña por evidencia) | Paginación de `/forms/` > 50 sin verificar; los asignados que desaparecen siguen valiendo para envíos antiguos |
| Etapas del CRM | Workflows nativos de GoHighLevel → ruta `/api/ads/ghl/events` (firma Ed25519 de Marketplace o secreto por cliente, del que solo se guarda el hash; migración 0115) | Lectura de oportunidades (token, permiso de oportunidades); CSV anonimizado; marcas manuales en Leads; simulación | Ruta apagada (`ADS_GHL_EVENTS_ENABLED`); falta `lib/ads/stages/store.ts`; con Marketplace la hora es la de recepción; firma byte a byte, campos de `OpportunityStatusUpdate` y coste del webhook según plan, sin verificar |
| Embudo por página | GA4 `runReport` de la fuente del núcleo y la propiedad de la ficha | PRO-10 (totales diarios); simulación | Depende de la medición mejorada; sin uso con una propiedad real |
| Subastas | CSV de Google Ads abierto en el navegador | Mirarlo en Google Ads | No se guarda; la API no lo da |
| Llamadas y WhatsApp | Texto agregado pegado en cohortes | — | No se guarda; sin dato por lead |
| Subida offline | Cola de Brain (`lead-upload.ts`, apagada) | Acción «Google AdWords» del workflow de GoHighLevel | Una sola fuente por acción; ninguna activa; subir es línea roja |
| Cambio en Google Ads | Ensayo y pasos manuales | Las dos escrituras del paquete C (apagadas) | Transporte vivo bloqueado; formas de operación v26 sin verificar |

Guía de alta paso a paso: `docs/ads/ALTA-GHL-ADS.md` (su §4 aún dice que el webhook no existe en la copia; está
desactualizado en eso: la recepción y el modelo existen, el almacén no).

## 5. Lo que este manual no afirma

- Que ninguna técnica funcione con una cuenta real conectada: se comprueba en `docs/ESTADO.md` y en las sesiones.
- Umbrales universales: las cifras son las del código o de la investigación, editables y por cuenta. Los datos de las
  pruebas y de la revisión visual son de la simulación, provisionales.
- Porcentajes de mejora: los únicos que aparecen son las predicciones y vueltas atrás que fija hoy el código.
- Nombres exactos de campos de la API marcados «verificar en v26» en el código.
- Lo que está en cambios sin confirmar de esta rama (Planificación, avisos, términos, integraciones con GoHighLevel y GA4,
  medición, ensayo de ejecución y laboratorio de ADS-17) hasta que Codex lo revise.
- Que ninguna subcuenta de GoHighLevel, propiedad de GA4 o cuenta de Google Ads real haya pasado por las piezas «en curso».

## 6. Fuentes

**Internas:** `docs/ads/INVESTIGACION-GOOGLE-ADS.md` (§1 principios y rutinas, §3 catálogo y riesgos, §5 estadística,
§9 restricciones), `docs/ads/investigacion/` (informes en bruto, revisiones R1-R5 y `HUECOS.md`), `docs/ads/PRODUCTO-ADS.md`
y el código citado en cada técnica.

**Ayuda oficial de Google Ads** (verificadas por Codex para este encargo; en esta sesión no se han releído y no se
atribuye a cada enlace un dato concreto):

- https://support.google.com/google-ads/answer/2404244?hl=es
- https://support.google.com/google-ads/faq/10286469?hl=es
- https://support.google.com/google-ads/answer/7103314?hl=es
- https://support.google.com/google-ads/answer/2472708?hl=es
- https://support.google.com/google-ads/answer/1722022?hl=es
- https://support.google.com/google-ads/answer/6318747?hl=es

**Ayuda oficial de GoHighLevel** (citada en `docs/ads/ALTA-GHL-ADS.md` y en `lib/ads/stages/webhook.ts`; no releída en
esta sesión):

- Disparador «Pipeline Stage Changed»: https://help.gohighlevel.com/support/solutions/articles/155000002493-workflow-trigger-pipeline-stage-changed
- Acción «Google AdWords» de un workflow: https://help.gohighlevel.com/support/solutions/articles/155000003368-workflow-action-google-adwords
- Webhooks de Marketplace y firma: https://marketplace.gohighlevel.com/docs/webhook/WebhookIntegrationGuide/

**GA4:** el embudo usa la Data API v1beta (`runReport`) y los eventos de la medición mejorada `form_start` y
`form_submit`; la documentación de Google no se ha releído en esta sesión.

Antes de aplicar una técnica a una cuenta concreta, contrasta con la página oficial vigente lo que dependa del
comportamiento de Google (programación con Smart Bidding, exclusiones de datos, experimentos, cuota de impresiones).
