# Revisión crítica del módulo Google Ads (29 nov 2026)

**Qué es:** revisión a fondo del módulo integrado en `feature/ads-integracion` (commit `07ebe85f`, worktree
`.claude/worktrees/agent-a7ffa219e8240d88c`), hecha leyendo el código. Solo analiza y propone: no se ha tocado código.

**Cómo leerla:** cada propuesta lleva prioridad (P0 fallo o riesgo, P1 alto valor, P2, P3), archivos y líneas, el cambio
exacto, el esfuerzo (S menos de medio día, M uno a tres días, L más) y si roza una línea roja de `CLAUDE.md`. Las rutas
son relativas al worktree. Lo marcado **[verificado]** se ha leído en el código; lo marcado **[supuesto]** es conocimiento
de la plataforma o inferencia que no se ha podido comprobar sin cuenta real.

**Qué se leyó y qué no.** Leídos enteros: `thresholds.ts`, `rules.ts`, `queries.ts`, `finding-rules.ts`, `audit-rules.ts`,
`audit-queries.ts`, `term-stats.ts`, `term-rules.ts`, `term-queries.ts`, `signal-rules.ts`, `signal-queries.ts`,
`plan-stats.ts`, la mitad de `plan-queries.ts` y de `write-rules.ts`, y las funciones de `plan-rules.ts` que tocan cuota,
puja, CPC, calidad y curvas (unas 400 de sus 1.500 líneas). No leídos: `revision-rules.ts`, `lead-rules.ts`, `sim.ts` y el
resto de `plan-rules.ts`; lo que se dice de ellos viene de búsquedas puntuales. Las secciones 3 (UX) y 4 (robustez) salen
de dos lecturas independientes del código de pantallas y de infraestructura.

---

## 0. Veredicto en diez líneas

1. La arquitectura de honestidad (cero frente a «sin dato», fuentes sanas antes de afirmar, consultas dudosas aisladas,
   lista blanca de escrituras) está por encima de cualquier herramienta del mercado. Eso es real y hay que conservarlo.
2. El punto más débil es justo el contrario: **por no dar falsas alarmas, las tres alarmas estadísticas más valiosas
   (medición rota, lead que no llega, llamadas a cero) casi nunca saltarán** con los valores de partida (D1).
3. Las alarmas horarias («parada», «desbocada») tienen el defecto opuesto: comparan con muy poca base y avisarán de más (D3, D4).
4. La cuota de impresiones, que es lo que Eury no domina, se agrega con dos fórmulas distintas y ninguna correcta (D5), y
   no existe la pantalla que se la explique (G1).
5. El lote de términos es estadísticamente serio, pero su léxico propone como negativa de frase palabras que en lead gen
   local son intención de compra («presupuesto gratis») y el juez casi no ve la cola larga, que es donde está el gasto inútil (D7, D8).
6. Una sola consulta con un nombre de campo equivocado puede dejar toda la vigilancia en «no comprobado» el primer día con cuenta real (D2).
7. Ningún aviso llega hoy a Eury: van a Enric (`lib/ads/alerts.ts:7-8`). Hasta que eso cambie, la herramienta no le ahorra horas a quien la usa.
8. Frente a Optmyzr, Adalysis y Opteo falta lo básico que ellos sí dan: enlace profundo a la entidad en Google Ads, cifra
   de presupuesto diario recomendada, tablero de cuota y conflictos de negativas existentes.
9. Lo que pondría la herramienta por delante no es más catálogo, sino tres cosas: el «profesor de subasta» (G1), la tasa
   de alertas útiles que recalibra umbrales (G8) y la causa común entre cuentas (G10).
10. Nada de la estadística está calibrado con datos reales. La investigación pedía repetir 90 días de histórico antes de
    enviar nada (5.1, punto 5); ese modo sombra debe ser la puerta de salida, no un pendiente.

---

## 1. Corrección del dominio

### D1 · P0 · Las alarmas de «cero» casi nunca saltan: fórmula y α

**[verificado]** `finding-rules.ts:295-299` (`nbZeroProbability`), `:307-320` (`estimateK`), `:710-713` (medición rota);
`signal-rules.ts:142-144` (latido de leads) y `:317-320` (llamadas a cero); `thresholds.ts:110-112`, `:129-133`.

Dos problemas que se suman:

- **Incoherencia de la fórmula.** `estimateK` calcula la dispersión k con datos **diarios** (una x y una esperanza por
  día), pero `nbZeroProbability(mu, k)` la aplica a la **suma de toda la racha** como si fuera un único sorteo. Si los días
  son binomial negativa con dispersión k, la probabilidad de N días a cero es el producto de los días,
  `Π (k / (k + e_d))^k`, no `(k / (k + Σe_d))^k`. La forma actual equivale a suponer que toda la racha comparte una sola
  «mala suerte», que es el supuesto más pesimista posible.
- **α = 0,001** (`medicionAlfa`, `leadsAlfa`) y 0,005 (`llamadasAlfa`) sobre esa fórmula.

Conversiones esperadas a cero que hacen falta para avisar, con el código actual (`μ > k·(α^(−1/k) − 1)`):

| k | α = 0,001 (medición, leads) | α = 0,005 (llamadas) | Con 1 lead al día | Con 0,5 al día (15 al mes) |
|---|---|---|---|---|
| 2 (valor por defecto) | 61 | 26 | **61 días** | **122 días** |
| 5 | 15 | 9,4 | 15 días | 30 días |
| 10 | 10 | 7 | 10 días | 20 días |
| 50 (tope, casi Poisson) | 7,4 | 5,6 | 8 días | 15 días |

Con el producto por días y k = 2, una cuenta de 1 lead al día avisaría a los 9 días, y una de 0,5, a los 16.

Además, `estimateK` es muy ruidoso con recuentos bajos: con 0,5 conversiones al día y 56 días, el estimador por momentos
oscila entre k ≈ 2,5 y el tope de 50 con datos puramente Poisson **[supuesto: cálculo a mano, no simulado]**. La latencia
real de la alarma será, por tanto, casi aleatoria entre una y ocho semanas. Y la regla exige 30 conversiones en 8 semanas
**por acción** (`finding-rules.ts:693`): una cuenta con 20 formularios y 20 llamadas no se comprueba nunca.

Un experto que vea que la herramienta no avisó tras tres semanas sin una sola conversión, con los clics de siempre, deja
de fiarse de ella. Con Smart Bidding, además, tres semanas sin conversiones significan una puja ciega.

**Cambio:**

1. En `finding-rules.ts`, añadir `nbZeroRunProbability(days: { e: number }[], k)` = producto de `(k / (k + e))^k` por día
   y usarla en `ruleMeasurementBroken` (línea 712), en el latido (`signal-rules.ts:143`) y en llamadas (`:320`). Mantener
   `nbZeroProbability` para una sola ventana.
2. Estimar k sobre **semanas** (8 puntos son pocos: si hay menos de 12 semanas, usar k = 5 por defecto y decirlo) o
   mantenerlo diario pero aplicado día a día. Cambiar `medicionKDefecto` de 2 a 5 hasta calibrar.
3. Dos niveles en vez de uno. **Sospecha** (p < 0,02): va al parte con confianza «media» y solo si hay una segunda señal
   (el CRM sí recibió leads, el formulario cambió, o la prueba del formulario falla; `measurementCrossCheck` ya las
   calcula, `:752-773`). **Alarma** (p < 0,001): como ahora. Añadir `medicionAlfaSospecha: 0.02` a `thresholds.ts`.
4. Prueba **agregada de la cuenta**: antes del bucle por acción (`:675`), la misma prueba con la suma de todas las
   acciones primarias que no son llamada. Si la cuenta entera lleva N días a cero con clics normales, se avisa aunque
   ninguna acción llegue sola a 30 conversiones. Bajar `medicionMinConversiones` a 15 para la prueba agregada.
5. En el latido de leads (`signal-rules.ts:139-142`) la esperanza es la media plana de 8 semanas. Un negocio que no
   recibe leads en fin de semana infla la dispersión y apaga la regla. Usar la media **por día de la semana** como `e`.
6. Antes de encender nada con cuentas reales: repetir 90 días de histórico de cada cuenta y contar cuántas veces habría
   saltado cada nivel (investigación 5.1, punto 5). Guardar el resultado en `ads_settings.state` y enseñarlo en Ajustes.

**Esfuerzo:** M. **Línea roja:** no (reglas puras y un umbral nuevo; sin migración).

### D2 · P0 · Un campo mal nombrado en la consulta de campañas tumba toda la vigilancia

**[verificado]** `queries.ts:117-126`: la consulta `campaigns` pide `campaign.start_date` y `campaign.end_date`. El propio
traductor duda (`:346-348`: «algunas versiones usan start_date_time / end_date_time») y acepta las dos formas **en la
respuesta**, pero la consulta solo pide una. GAQL rechaza la consulta entera si un campo no existe. `campaigns` alimenta
la fuente `estructura` (`:249`), de la que dependen 10 de las 11 reglas (`finding-rules.ts:1011-1018`,
`signal-rules.ts:618-620`). Lo mismo con `campaign.bidding_strategy_system_status` en `campaign_status` (`:219`), que
alimenta `metricas`.

**[supuesto]** Recuerdo que Google sustituyó `start_date`/`end_date` por `start_date_time`/`end_date_time` en una versión
de finales de 2025; no he podido comprobarlo contra la v26.

El paso 3 ya resolvió esto bien para la auditoría (consultas dudosas aisladas, `audit-queries.ts:3-6`). Las consultas
diarias no tienen esa red.

**Cambio:**

1. Sacar de `Q.campaigns` los campos dudosos (`start_date`, `end_date`, los cuatro objetivos de puja anidados) a una
   consulta aparte `campaign_dates` que, si falla, deja `startDate`/`endDate` en null con el error literal. Las reglas ya
   toleran null (`campaignActiveOn`, `finding-rules.ts:237-242`); la de lanzamiento queda «no comprobada».
2. Añadir a `client.ts` una **sonda de compatibilidad**: al conectar la primera cuenta (y tras cada cambio de versión de
   la API), ejecutar cada consulta de `Q`, `AQ`, `TQ`, `SQ`, `PQ` con `LIMIT 1` contra una cuenta y guardar en
   `ads_settings.state.compat` qué consultas pasan y el error de las que no. Enseñarlo en Ajustes como tabla. Cuesta unas
   55 operaciones una vez.
3. Para las que tienen alternativa conocida (`start_date` frente a `start_date_time`), declarar las dos variantes en la
   consulta y que el cliente pruebe la segunda si la primera devuelve `UNRECOGNIZED_FIELD`.

**Esfuerzo:** M. **Línea roja:** no.

### D3 · P1 · «Desbocada» de 3 días afirma algo falso sobre Google y avisará de más

**[verificado]** `finding-rules.ts:507-536`. Salta como **interrupción de gravedad alta** si el gasto de 3 días supera
1,3 × 3 × el presupuesto diario. El texto de la evidencia dice: «Google puede gastar hasta 2 × un día, pero no tres días
seguidos por encima» (`:529`).

Eso no es cierto. Google puede gastar hasta el doble del presupuesto diario cualquier día y varios días seguidos; lo que
limita es el mes (30,4 × el presupuesto diario). Tres días laborables al 140 % tras un fin de semana flojo son el
comportamiento normal. Además, la regla usa el presupuesto **de hoy** (`b.amount`): si alguien lo bajó ayer, los tres días
anteriores parecen desbocados.

**Cambio:**

1. Sustituir la condición por dos hechos que sí son anomalías: (a) un día con gasto > 2 × el presupuesto de ese día (Google
   devuelve el exceso: es raro y merece mirarse); (b) gasto del mes hasta ayer > 30,4 × presupuesto × (días transcurridos ÷
   días del mes) × 1,15.
2. Tomar el presupuesto de cada día del historial de cambios (`ads_change_events` con `CAMPAIGN_BUDGET` y `amountMicros`);
   si hubo un cambio de presupuesto dentro de la ventana, no evaluar y anotarlo en `reason`.
3. Canal `parte`, no `interrupcion`, salvo (a) con gasto ≥ 3 × el suelo.
4. Corregir el texto de la línea 529: «Google puede gastar hasta el doble del presupuesto diario cualquier día; el límite
   es mensual (30,4 × el diario)».

**Esfuerzo:** S. **Línea roja:** no.

### D4 · P1 · «Parada»: base demasiado pequeña, una sola semana de referencia y sin festivos

**[verificado]** `finding-rules.ts:385-417` (cuenta), `:436-478` (campaña); `thresholds.ts:96-98`.

- **Rama horaria.** Salta con 0 impresiones en 3 horas si el mismo tramo sumó ≥ 20 impresiones **en cuatro semanas**
  (`base = Σ × 4 / refs.length`, `:394`, `:442`), es decir, 5 esperadas. Con Poisson, P(0 | 5) = 0,7 %; con las rachas
  reales de una cuenta local, bastante más. Se evalúa cada hora, por campaña, en 25 cuentas: unas 16 comprobaciones al día
  por campaña. Con 60 campañas pequeñas eso son varias interrupciones falsas a la semana **[supuesto: orden de magnitud]**.
- **Presupuesto agotado.** Una campaña limitada por presupuesto deja de servir por la tarde. La regla lo llamará «parada»
  (interrupción alta) cuando es la regla 8 («agotado»).
- **Rama diaria.** Compara ayer con **un solo día**, el de la semana anterior (`:461-464`). Un festivo, un puente o un
  lunes después de un festivo dan −70 % sin que pase nada.
- **Festivos.** No existe ningún calendario en el módulo (búsqueda de «festiv» y «holiday» en `lib/ads`: solo una
  etiqueta de caso de oro en `golden-labels.ts:41` y un pendiente en `process-map.ts:158`). La investigación lo ponía
  como primer filtro del diagnóstico (4.2, paso 1).
- **Retraso horario.** `HOURLY_LAG_HOURS = 2` (`findings.ts:26`). Si alguna vez las impresiones de una hora tardan más
  de 2 horas en aparecer, la última hora mirada sale a cero. Hay que medirlo con la cuenta real (sección 5).

**Cambio:**

1. Reinterpretar `paradaMinImpresiones` como **impresiones esperadas en el tramo de hoy** (no la suma de cuatro semanas)
   y subir el valor de partida a 12. Mejor: alargar el tramo hacia atrás hasta que lo esperado llegue a 12 (la «ventana
   que se alarga» de Opteo que la investigación pedía copiar, 10.2), con un máximo de 8 horas de servicio.
2. Antes de emitir «parada» por horas: si el gasto de hoy de la campaña ≥ 0,9 × su presupuesto diario, no emitirla; dejar
   que la regla 8 emita «agotado».
3. Rama diaria: comparar con la **mediana de los 4 mismos días de la semana** anteriores (los datos ya están en `daily`),
   no con uno solo.
4. Añadir `lib/ads/festivos-es.ts` (datos puros, como `places-es.ts`): festivos nacionales y autonómicos del año en curso
   y el siguiente, por provincia. `gateRule` o cada regla de entrega baja la confianza a «media» y pasa de `interrupcion`
   a `parte` si ayer u hoy es festivo en la provincia de la ficha, y lo dice en la evidencia. Los locales (dos por
   municipio) se apuntan en la ficha o en «cierres».

**Esfuerzo:** M. **Línea roja:** no (el archivo de festivos es datos del módulo; si se quiere compartir con SEO, entonces sí toca núcleo).

### D5 · P1 · La cuota de impresiones se agrega mal, y de dos maneras distintas

**[verificado]** `plan-rules.ts:430-433` y `:668-670` ponderan la cuota perdida diaria **por las impresiones conseguidas**;
`revision-views.ts:73-77` hace la **media simple** de los días. Son la misma cifra («pierde el X % por presupuesto»)
calculada distinto en dos pantallas de la misma cuenta.

Ninguna es correcta. La cuota perdida es una fracción de las impresiones **elegibles**, no de las conseguidas. Los días en
que más se pierde por presupuesto son los días con menos impresiones, así que ponderar por impresiones los infravalora.
`plan-rules.ts:1356-1362` sí calcula las elegibles bien (`impresiones ÷ cuota`) para la descomposición; el resto no lo usa.

Además: (a) en campañas pequeñas Google no da cuota diaria (devuelve vacío o «< 10 %», que la API entrega como 0,0999;
solo `:1357` lo filtra); (b) sumar días nunca reproduce la cifra de 30 días que Eury ve en Google Ads, y esa diferencia
resta credibilidad.

**Cambio:**

1. Añadir una consulta `campaign_share_window` sin `segments.date` (una fila por campaña con la ventana en el `WHERE`),
   para 7 y 30 días: `metrics.search_impression_share`, `search_budget_lost_impression_share`,
   `search_rank_lost_impression_share`, `search_top_impression_share`, `search_absolute_top_impression_share`,
   `search_exact_match_impression_share`, `search_click_share`. Es la cifra que Google enseña. Dos operaciones al día por
   cuenta. Guardarla en una tabla nueva `ads_campaign_share` (cuenta, campaña, día de la foto, ventana, las siete cifras).
2. Un único ayudante `lib/ads/share.ts` con `formatShare(v)` (0,0999 → «menos del 10 %», 0,9001 → «más del 90 %», null →
   «Google no la da para esta campaña») y `windowShare(rows)` para cuando solo hay días (ponderado por elegibles, y null
   si la cobertura no llega al 80 %). Usarlo en `plan-rules.ts`, `revision-views.ts` y `plan-store.ts`.
3. Con esto se construye G1.

**Esfuerzo:** M. **Línea roja:** migración aditiva (tabla nueva): permitida.

### D6 · P1 · «Presupuesto agotado antes de las 14:00» afirma lo que no sabe

**[verificado]** `finding-rules.ts:849-874`. Salta si el gasto acumulado hasta las 14:00 ≥ 98 % del presupuesto diario, y
dice «El resto del día la campaña sale poco o nada».

Google puede seguir sirviendo hasta el doble del presupuesto diario, así que llegar al 98 % a mediodía no prueba que se
pare. Y en una campaña de maximizar conversiones sin objetivo, estar limitada por presupuesto es el diseño (lo dice el
propio código en `plan-rules.ts:437`). Un solo día tampoco es un patrón.

**Cambio:** exigir (a) que ocurra en 3 de los últimos 7 días con latido guardado, y (b) una de dos confirmaciones: cuota
perdida por presupuesto de 7 días ≥ 10 % (de D5) o impresiones de 14:00 a 20:00 por debajo del 40 % de las de las cuatro
semanas de referencia. Si la campaña no tiene objetivo de CPA ni de ROAS, emitirlo como `fyi` con el texto «limitada por
presupuesto por diseño: solo importa si el CPL está dentro del máximo». Cambiar la frase por «Hoy alcanzó su presupuesto a
las HH:00; en los últimos 7 días ha pasado N veces».

**Esfuerzo:** S. **Línea roja:** no.

### D7 · P1 · El léxico de términos propone como negativa de frase palabras que venden

**[verificado]** `term-rules.ts:131-181` (listas), `:196-214` (`intentMatch`), `:391-416` (frases R1 por campaña).

Casos que un consultor de lead gen local vería al primer vistazo:

| Palabra en la lista | Por qué falla | Ejemplo real de búsqueda buena |
|---|---|---|
| `gratis`, `gratuito`, `gratuita` (frase) | «Presupuesto gratis» y «primera consulta gratuita» son de las búsquedas con más intención en servicios locales | «presupuesto gratis reforma baño», «abogado primera consulta gratuita» |
| `casero`, `casera` (frase) | En España «casero» es también el arrendador | «abogado para casero inquilino no paga» |
| `sueldo`, `salario` (frase) | Para un laboralista o una asesoría son el servicio | «reclamar salarios impagados abogado» |
| `master`, `formacion`, `curso` (frase) | Bloquean si el sector no coincide con la expresión regular de formación (`:182`), que no cubre «máster», «FP», «grado», «coaching», «taller» | academia de «talleres de cocina» |
| `segunda mano`, `pdf`, `plantilla`, `youtube` | Correctas en general; dependen de que `services` de la ficha las contenga para salvarse | concesionario de ocasión |

La única red es `conflict()` (`:345-351`): la frase no se propone si bloquea un término **con conversiones** o una palabra
clave activa. En una cuenta pequeña, «presupuesto gratis» puede no haber convertido todavía. Estas propuestas salen con
riesgo R1, el más bajo.

Segundo problema, los **lugares** (`audit-rules.ts:121-131`, `term-rules.ts:200-204`): `placesIn` no distingue un
municipio de una calle. «dentista calle valencia barcelona», «fontanero avenida de andalucía», «clínica plaza de castilla»
o «notaría puerta de toledo» proponen una negativa de frase con una ciudad que el cliente «no atiende». No hay ninguna
excepción para vías (búsqueda de «calle», «avenida», «plaza» en los tres archivos: sin resultados).

Tercero: con atribución basada en datos, Google reparte conversiones fraccionadas (0,08 a un término). El código trata
`conv > 0` como «ha convertido» en cuatro sitios (`term-rules.ts:262`, `:276`, `:373`, `:453`). Un 0,08 hace intocable un
término y bloquea frases y n-gramas útiles.

**Cambio:**

1. En `intentMatch`, antes de `GRATIS`: si el término contiene `presupuesto|consulta|visita|valoracion|diagnostico|
   estudio|revision|desplazamiento|envio|prueba|sesion|clase` a tres palabras o menos de `gratis|gratuit*`, no hay
   coincidencia. Añadir pruebas con los ejemplos de la tabla.
2. Hacer el léxico dependiente del sector de la ficha con un mapa `LEXICON_OFF: Record<sector, string[]>` (legal y
   asesoría: `sueldo`, `salario`, `casero`, `casera`; inmobiliaria: `casero`, `casera`; motor: `segunda mano`). Usar
   `regulatedSector` de `plan-rules.ts:210` como base.
3. Las frases de `GRATIS` y `CURSO` pasan a R2 (no entran en «aplicar con un clic») salvo que el fragmento aparezca en 3
   o más términos distintos y ninguno contenga un servicio de la ficha.
4. En `placesIn` (o en el llamador de términos): descartar un lugar si la palabra anterior es `calle|c|avenida|avda|av|
   plaza|pza|paseo|ronda|carretera|ctra|camino|glorieta|puerta|metro|estacion|barrio|poligono|urbanizacion`. Añadir una
   lista corta de topónimos ambiguos que exigen preposición delante («en», «de») para contar.
5. Sustituir `conv > 0` por `conv >= 0.5` en los cuatro sitios, con una constante `MIN_REAL_CONVERSION`.

**Esfuerzo:** S-M. **Línea roja:** roza el paquete C (negativas con un clic): el cambio **reduce** lo que se puede aplicar, así que no la cruza.

### D8 · P1 · El juez casi no ve la cola larga, que es donde está el gasto inútil

**[verificado]** `term-rules.ts:261-266` (`judgeEligible`): el juez solo recibe términos con gasto de 30 días ≥ 0,25 × el
CPL máximo (`thresholds.ts:122`). Con un CPL máximo de 40 € son 10 € en **un** término. `term-stats.ts:105` exige 2 × CPL
(80 €) para la negativa estadística. Los embeddings solo protegen (`:280`), nunca señalan.

En una cuenta local de 600-1.500 € al mes con concordancia amplia, la mayoría del gasto en términos ajenos está en
términos de 1 a 3 clics **[supuesto: experiencia de oficio; hay que medirlo con la primera cuenta real]**. Ninguno llega
a 10 €. Lo que no esté en el léxico de 40 palabras no se propone nunca. Es exactamente lo que un gestor hace a ojo cada
semana y lo que más horas le quita a Eury.

Otra limitación: la negativa del juez va en **exacta** (`:419-433`). Las negativas no tienen variantes cercanas, así que la
cola vuelve la semana siguiente con otra redacción.

**Cambio:**

1. `judgeEligible`: admitir todo término sin conversiones (≥ 0,5), sin protección, con ≥ 1 clic en la ventana. Ordenar por
   gasto y mantener el tope de 200 por lote (`terminosJuezMaxPorLote`). La caché por huella de contexto ya evita repetir
   (`term-ai.ts:62-65`, `:147`). `terminosJuezGastoMin` pasa a 0 por defecto.
2. Pedir al juez, además del veredicto, el **fragmento culpable** (la palabra o dos palabras que hacen ajeno el término).
   Agrupar por fragmento: si 3 o más términos ajenos comparten fragmento y `conflict()` no lo bloquea, proponer la frase
   (R2) con todos sus términos como evidencia; si no, la exacta como ahora. Esto exige cambiar el prompt y pasar su examen
   (`CLAUDE.md`, «Cambiar un prompt de IA»).
3. Usar los embeddings también en negativo: similitud muy baja con los servicios (por debajo del percentil 10 de la
   cuenta) ordena primero esos términos para el juez. No decide, solo prioriza.
4. Coste **[supuesto]**: 200 términos cortos por lote son unos pocos miles de tokens con el modelo pequeño; 25 cuentas ×
   4 lotes al mes queda muy por debajo del tope de 25 $. Medirlo en el primer lote real y enseñarlo en el lote.

**Esfuerzo:** M. **Línea roja:** no (cambio de prompt con examen; sin dependencias).

### D9 · P1 · Falta la mitad de la medición rota: conversiones infladas

**[verificado]** `ruleMeasurementBroken` solo detecta ceros (`finding-rules.ts:660-740`). `counting_type` se descarga y se
guarda (`queries.ts:155`, `store.ts:331`), pero ninguna regla lo usa (búsqueda de `countingType` en `lib/ads`: solo el
guardado).

El error básico más frecuente en cuentas de leads no es que la etiqueta desaparezca, sino que cuente de más: acción de
lead con recuento «todas» en vez de «una», etiqueta en la página de gracias que se recarga, vista de página marcada como
principal, o dos acciones que cuentan el mismo envío. Smart Bidding optimiza entonces hacia conversiones falsas y el CPL
de la plataforma parece estupendo.

**Cambio:**

1. Control nuevo en `ctlConversions` (`audit-rules.ts:279-311`): acción principal de categoría de lead con
   `countingType === 'MANY_PER_CLICK'` → «mal», con el texto «cuenta cada envío del mismo clic: en leads debe ser una».
2. Rama nueva en `ruleMeasurementBroken`: cola superior. Si las conversiones de 7 días superan lo esperado por clics con
   p < 0,001 (cola superior de la misma distribución) **y** la tasa de conversión es ≥ 2 × la de 8 semanas, hallazgo
   «medición inflada» dentro del tipo `medicion_rota` (no crece la lista de 15), con el cruce del CRM si existe.
3. Evidencia adicional barata: conversiones ÷ clics > 1 en algún día, o `all_conversions` muy por encima de `conversions`
   en una acción principal.

**Esfuerzo:** S-M. **Línea roja:** no.

### D10 · P2 · Ritmo del mes: proyección lineal y banda fija

**[verificado]** `finding-rules.ts:808-818`: `proyección = gastado ÷ días × días del mes`, con banda ±10 % desde el día 5
(`thresholds.ts:106-107`). Un negocio B2B gasta mucho menos en fin de semana; si los cinco primeros días incluyen un fin
de semana, la proyección se va un 15-20 % sin que pase nada.

**Cambio:** proyectar los días que faltan con el gasto medio **por día de la semana** de las 4 últimas semanas. Banda que
se estrecha: ±20 % del día 5 al 10, ±15 % del 11 al 15, ±10 % desde el 16. Y añadir a la evidencia la cifra que Optmyzr da
y aquí falta: «para acabar el mes en X €, el presupuesto diario debería ser Y €» (suma de presupuestos × objetivo
restante ÷ proyección restante). **Esfuerzo:** S.

### D11 · P2 · «Google cambió…» puede acusar a Google sin serlo

**[verificado]** `rules.ts:449`: un cambio sin correo y con cualquier `client_type` se clasifica como `google`. El título
del hallazgo dice entonces «(recomendaciones aplicadas solas)» (`finding-rules.ts:989`). Un cambio desde la interfaz cuyo
correo no llega al gestor de la MCC, o desde Editor, caería ahí **[supuesto: depende de qué devuelva `user_email` en esos
casos]**.

**Cambio:** `google` solo si `client_type` coincide con la expresión de la línea 446; sin correo y sin coincidencia →
`desconocido`, y el hallazgo 11 lo titula «Cambio de autor desconocido». **Esfuerzo:** S.

### D12 · P2 · Escenarios de presupuesto a partir del histórico semanal

**[verificado]** `plan-rules.ts:309-316` ajusta `conversiones = a × gasto^b` con 26 semanas de histórico cuando no hay
simuladores. `fitPowerCurve` descarta las semanas con 0 conversiones (`plan-stats.ts:51`). El propio código avisa de que
es una «estimación débil».

Es más que débil: gasto y conversiones suben y bajan juntos con la demanda, así que la pendiente mide la estacionalidad,
no qué pasa si se sube el presupuesto. Descartar las semanas a cero sesga b hacia arriba en cuentas pequeñas. Enseñar
«+20 % de presupuesto = +N leads» con esa curva es darle a Eury un argumento comercial sin base.

**Cambio:** con fuente `historico`, no enseñar escenarios con cifra de leads. En su lugar, la cota que usa el oficio y que
se puede explicar: «la campaña pierde el X % de las búsquedas por presupuesto (D5); como mucho, +X ÷ (1 − X) de
impresiones; con el CTR y la tasa actuales, entre 0 y N leads más, y normalmente más caros que los actuales». Mantener
la curva solo con simuladores de Google o tras un cambio de presupuesto real ≥ 20 % registrado en el historial (antes y
después con `evaluateOutcome`). **Esfuerzo:** M.

### D13 · P2 · Auditoría: socios de búsqueda y redes de PMax

**[verificado]** `audit-rules.ts:487-494`: los socios quedan «mal» si no tienen ≥ 3 conversiones con buen CPL, aunque
hayan gastado 4 € en un mes. Como política de la agencia puede valer (apagados por defecto), pero el título dice «sin
datos que los avalen» y la exposición será de céntimos en casi todas las cuentas: ruido en la lista de «mal».
`:466` (`DISPLAY_VIDEO`) no incluye las redes que Google separa ahora en PMax (Gmail, Discover, Maps)
**[supuesto: nombres del enum por comprobar]**.

**Cambio:** si el gasto de socios en 30 días < 0,5 × CPL máximo (o < 3 × el suelo), estado «bien» con la línea «gasto
insignificante: nada que decidir». Añadir las redes que falten cuando la primera respuesta real diga cuáles llegan.
**Esfuerzo:** S.

### D14 · P2 · Campos de la API que conviene mirar antes de fiarse

Todos **[supuesto]**; el código ya marca la mayoría como «no verificado». Los que más pesan:

| Dónde | Campo o recurso | Duda |
|---|---|---|
| `audit-queries.ts:31` | `campaign.aca_migration_date_time`, `campaign.broad_match_migration_date_time` | No me constan en la API. Si no existen, el control de AI Max pierde la comparación antes y después y solo dice «activo» |
| `audit-queries.ts:156` | Tipos de automatización de recursos | Solo se miran texto e imagen. Falta la expansión de URL final como automatización propia, que en lead gen local es la más dañina |
| `plan-queries.ts:58-65` | `ad_group_ad_asset_view.performance_label` | Google ha ido retirando las etiquetas «bajo, bueno, mejor» en favor de métricas por recurso. Si llega vacío, ANU-02 debe usar impresiones y conversiones por recurso |
| `signal-queries.ts:20-26` | `call_view` | Solo cubre llamadas por número de desvío de Google. Si el cliente usa su número directo o un proveedor de seguimiento, el hallazgo 7 nunca tendrá datos: decirlo en la ficha de la cuenta |
| `signal-queries.ts:28-34` | `lead_form_submission_data` | Google lo conserva unas semanas y puede no admitir filtro por fecha. Probar |
| `audit-queries.ts:69-75` | `user_location_view.targeting_location` | Semántica: «falso» significa que la persona estaba en un sitio no segmentado. Con segmentación por radio conviene comprobar que no marca como «fuera» lo que está dentro del radio |
| `queries.ts:158-164` | Políticas en `ad_group_ad` | No cubre recursos de PMax ni extensiones rechazadas (un recurso de llamada rechazado deja la cuenta sin llamadas sin que nada avise) |

---

## 2. Huecos frente a la competencia y a la investigación

### G1 · P1 · El «profesor de subasta»: tablero de cuota que explica y recomienda

**[verificado]** Del apartado 3.H del catálogo, en el código solo existe CUO-02 (`plan-rules.ts:425-472`) y la regla de
marca. No hay referencia a CUO-01 (tablero), CUO-03 (pérdida por ranking con su porqué) ni CUO-07 (mercado frente a
competencia) en `lib/ads` ni en las pantallas. Es, literalmente, lo que el encargo dice que Eury no domina.

Optmyzr y Adalysis enseñan la cuota como una tabla de porcentajes. Ponerse por delante es **traducirla**:

- Una frase por campaña: «De cada 100 búsquedas en las que podías salir, saliste en 62. Perdiste 25 porque se acabó el
  presupuesto y 13 porque otro anunciante quedó por delante.» Barra de tres tramos.
- Tendencia de 8 semanas frente a la propia línea base (nunca umbral absoluto: con CPA objetivo perder el 40-70 % por
  ranking es normal, como dice CUO-03).
- El árbol de decisión escrito: pérdida por presupuesto alta + CPL dentro del máximo → argumento de presupuesto; pérdida
  por ranking que **sube** + CPC que sube + parte superior que baja → más competencia (CUO-05); ranking que sube + nivel
  de calidad que baja → anuncio o página; impresiones que bajan con la cuota estable → baja el mercado (CUO-07), no es
  culpa de la cuenta.
- Un «¿qué significa?» desplegable en cada cifra, con el mismo texto en toda la herramienta (ver sección 3, glosario).

**Qué hacer:** tabla y consulta de D5; funciones puras `shareReading(campaign)` en `lib/ads/share.ts` que devuelven la
frase, la lectura y la acción; sección «Visibilidad» en la ficha de cuenta y columna «Sale en» en Cartera. Sin IA.
**Esfuerzo:** M (encima de D5). **Línea roja:** no.

### G2 · P1 · Los avisos no llegan a quien usa la herramienta

**[verificado]** `lib/ads/alerts.ts:7-8` y `:53-56`: todo va por `notifyOwner` a Enric «hasta que exista `notifyMember`
en el núcleo». `process-map.ts:158` lo lista como pendiente junto a los festivos de la agencia.

Mientras Eury tenga que abrir «Hoy» para enterarse de una página caída, la herramienta no mejora a una alerta por correo
de Google. Es la mejora de horas más directa de todo el informe.

**Qué hacer:** `notifyMember` en el núcleo, con el tope diario por persona que ya existe (`alertPlan`,
`finding-rules.ts:1089-1092`). **Esfuerzo:** S-M. **Línea roja:** sí, **núcleo**: aplicar el protocolo de decisión de
`CLAUDE.md` y, según salga, confirmarlo con Enric (ya figura como decisión suya).

### G3 · P1 · Estado de Smart Bidding: se guarda cada día y casi no se usa

**[verificado]** `bidding_strategy_system_status` se descarga (`queries.ts:219`) y se guarda (`store.ts:521-534`). Solo lo
lee «manos quietas» (`plan-rules.ts:567`). El catálogo (PUJ-01) pedía avisar de: más de 21 días aprendiendo, cualquier
«mal configurada» y «limitada por datos».

Es contexto que cambia la lectura de todo lo demás: una caída de leads con la estrategia en aprendizaje no se trata igual.
Adalysis y Optmyzr lo enseñan en su vista de campaña.

**Qué hacer:** (a) chip de estado de puja junto a cada campaña en la ficha y en la evidencia de los hallazgos 4, 8 y 12;
(b) elemento de planificación PUJ-01 con los tres casos del catálogo; (c) «aprendiendo» rebaja la confianza de los
hallazgos estadísticos de esa campaña a «media». **Esfuerzo:** S.

### G4 · P1 · Enlace profundo a la entidad en Google Ads

**[verificado]** El único enlace a Google Ads de todo el módulo es genérico: `term-views.ts:92`
(`https://ads.google.com/aw/keywords/negative`). Cada hallazgo, control de auditoría y propuesta dice «ve a Campaña →
Configuración → Redes» en texto.

Las tres herramientas de referencia abren la campaña, el grupo o el informe concreto. Para alguien que revisa 25 cuentas,
buscar la cuenta en el selector de la MCC y luego la campaña son 30-60 segundos por hallazgo.

**Qué hacer:** función pura `adsDeepLink({ customerId, campaignNativeId?, view })` en `lib/ads/links.ts`, con vistas
`campanas`, `terminos`, `ajustes_campana`, `conversiones`, `historial`, `recursos`, `ubicaciones`, y botón «Abrir en
Google Ads» en `finding-card.tsx`, `audit-section.tsx`, `plan-section.tsx` y el lote. **[supuesto]** Los parámetros de la
URL de Google Ads (`ocid`, `campaignId`, `__c`, `__u`) no están documentados y cambian; hay que sacarlos de una sesión
real y cubrirlos con una prueba, y degradar al enlace de cuenta si faltan. **Esfuerzo:** S-M.

### G5 · P1 · Diagnóstico de causa raíz: la pieza que da nombre al producto no está integrada

**[verificado]** `docs/sessions/2026-11-29-09-ads-integracion.md`: `feature/ads-diagnostico` (0088) no se ha fusionado.
Sin él, la herramienta detecta y lista, pero no explica: «causa raíz automática, una alerta por causa» era la celda que
la tabla comparativa (10.1) ponía por delante de todos. El mismo documento avisa de que el `when` de la 0092 es mayor que
el de la 0088 y Drizzle la saltará si se aplica después (ver R en la sección 4).

**Qué hacer:** integrar la rama antes de desplegar nada, corrigiendo el `when`. Al integrarla, comprobar que usa la cuota
de D5 y los festivos de D4 como entradas del paso 1 («¿es real el cambio?»). **Esfuerzo:** M.

### G6 · P2 · Lo que hacen los demás y aquí no

| Capacidad | Quién la tiene | Aquí | Propuesta | Esf. |
|---|---|---|---|---|
| Conflictos de negativas **existentes** (una negativa ya puesta bloquea una palabra clave activa o un término que convertía) | Adalysis, Optmyzr | Solo se comprueban las negativas **nuevas** (`write-rules.ts:117-128`); las listas actuales se leen para escribir (`write_shared_criteria`) pero no se auditan | Control de auditoría «negativas que bloquean»: cruzar negativas de campaña y de listas con `terms_keywords` y con los términos con conversiones | M |
| Presupuesto diario recomendado para cerrar el mes | Optmyzr | El ritmo avisa, no dice la cifra | D10 | S |
| Enlaces rotos en **todos** los destinos (enlaces de sitio, recursos) | Adalysis, Opteo | Solo URL finales con gasto (`landing_page_view`); el catálogo lo pedía en PRO-06 | Añadir `asset.sitelink_asset` y sus URL finales a la comprobación de páginas | S |
| Prueba de anuncios con significación | Adalysis | ANU-02 y ANU-04 por etiquetas y caída de CTR | Con el volumen de estas cuentas no es prioritario: dejarlo | — |
| Informe de n-gramas navegable | Optmyzr | Los n-gramas solo salen como propuesta si cumplen el umbral (`term-rules.ts:440-476`) | Vista «fragmentos» en la pantalla de términos: tabla de 1 y 2 palabras con gasto, clics, conversiones y términos, ordenable. Es donde un humano ve patrones que la regla no | S-M |
| Ratio de gasto desperdiciado (Lin-Rodnitzky) | Optmyzr | TER-08 del catálogo, sin implementar | Una cifra por cuenta en Cartera; barata con los términos ya guardados | S |
| Curva de madurez de conversiones | — | MED-06 sin implementar; se usan 3 y 4 días fijos (`term-rules.ts:89`, `plan-rules.ts:198`) | Con formularios y llamadas vale el valor fijo. Hacerlo solo cuando entren conversiones offline del CRM | — |

### G7 · P1 · Innovación: tasa de alertas útiles que recalibra sola (APR-07)

**[verificado]** Las ocho respuestas del gestor existen y se guardan (`finding-rules.ts:1096-1156`), pero APR-07 no tiene
ninguna referencia en el código. Nadie cierra el ciclo.

Ninguna herramienta del mercado mide la precisión de sus propias alertas. Aquí los datos ya están:

- Por tipo de hallazgo y por cuenta: % de «hecho» y «lo hago yo» (útil), % de «no es un problema» y «ya lo sabía»
  (ruido), % de «pospuesto», y mediana de horas hasta la respuesta.
- Resumen mensual en «Aprendizaje»: «El hallazgo 8 (ritmo) se descartó el 70 % de las veces; propuesta: banda del 10 al
  15 %». Lo aprueba quien haga de sénior; nunca cambia solo (así lo pide APR-07).
- Con D1 (repetición del histórico) da la otra mitad: lo que **no** se avisó y luego resultó ser un problema (hallazgos
  creados a mano o casos de oro).

**Esfuerzo:** M. **Línea roja:** no. Es la única forma honesta de sostener «la mejor del mundo» con cifras.

### G8 · P2 · Innovación: causa común entre cuentas

**[verificado]** No existe (búsqueda de «causa común» en `lib/ads`: sin resultados). Era la innovación 4 de la
investigación. Con 25 cuentas, cuando Google tiene una incidencia de informes o de entrega, las 25 dan «parada» o
«medición rota» a la vez y Eury recibe 25 avisos.

**Qué hacer:** en `findings.ts`, después de evaluar todas las cuentas: si 3 o más cuentas (o el 20 %) abren el mismo tipo
de hallazgo de entrega o de medición en la misma ventana de 6 horas, crear **un** hallazgo de alcance `agencia`
(«posible incidencia de Google: N cuentas a la vez») y pasar los individuales a evidencia suya, con la precedencia que ya
existe (`applyPrecedence`, `finding-rules.ts:1034-1044`, admite `scope: 'agencia'`). **Esfuerzo:** S-M.

### G9 · P2 · Innovación con línea roja: lead de prueba de extremo a extremo

Las tres alarmas de D1 son débiles por naturaleza en cuentas de 6-15 leads al mes; la investigación lo reconoce (5.1,
segunda conclusión). La prueba del formulario sin envío (`form-check.ts`) ve que el formulario existe, no que el lead
llegue. Lo único que lo demuestra es **enviar un lead de prueba marcado** una vez por semana y comprobar que aparece en
el CRM y que Google cuenta la conversión.

**Línea roja: sí** (paquete D: escribe datos en la web y el CRM del cliente, y genera una conversión falsa que habría que
excluir). No se propone construirlo, sino llevarlo a Enric como decisión: por cliente, con consentimiento, con un nombre y
un correo reservados que el CRM filtre. **Esfuerzo:** M si se aprueba.

### G10 · P2 · Vara de medir externa

La investigación (10.4) proponía cuatro semanas con TrueClicks en paralelo para saber si de verdad se encuentra más y
antes. Sigue siendo la forma más barata de validar el catálogo. **Línea roja: sí** (dar acceso a un tercero a cuentas de
clientes; decisión 24 del paquete C). Alternativa sin línea roja: que Enric o Eury auditen a mano 3 cuentas con la lista
de comprobación de la sección 5 y se compare con lo que dijo la herramienta.

---

## 3. UX para Eury

Sale de una lectura independiente de los 33 archivos de `app/(dashboard)/dashboard/ads/**` (abreviado `ADS/`), de
`lib/ads/views.ts`, los `*-labels.ts` y las cabeceras de las acciones. No se ha abierto la aplicación en el navegador:
tiempos de carga, táctil y contraste quedan sin comprobar. Todo lo de esta sección está **[verificado]** en el código
salvo lo que se marca.

**Lo que está bien y no hay que tocar:** no hay ningún botón visible para un lector que luego falle en el servidor (todo
va tras `canEdit`, `isAdmin` o `isSuper`, y coincide con el `requirePermission` de la acción); todas las acciones
deshabilitan su botón mientras se envían; el aviso de modo simulado está en todas las pantallas salvo las de Leads.

### 3.1 Fallos que producen un dato erróneo (P0)

**U1 · P0 · Los importes con punto de millar se guardan mil veces más pequeños.** Esfuerzo S.
`ADS/cuentas/[accountId]/acuerdo/agreement-form.tsx:17-22` (`toNum`) y `ADS/cuentas/[accountId]/revision-ui.tsx:338`
(factura del cierre de mes). `toNum('1.500')` devuelve 1,5 porque solo cambia la coma por punto. Un ticket medio de
«1.500» deja el CPL máximo mil veces más bajo, y de ese CPL cuelgan Cartera, el lote de términos y las reglas.
**Cambio:** un único `parseEsNumber` que quite los puntos de millar (`/^\d{1,3}(\.\d{3})+(,\d+)?$/`) y luego cambie la
coma por punto, usado en los dos sitios; enseñar bajo el campo el valor interpretado («= 1.500,00 €»).

**U2 · P0 · Guardar el motivo de «campaña separada a propósito» puede borrar el que ya había.** Esfuerzo S.
`ADS/cuentas/[accountId]/planificacion/plan-section.tsx:235` y `:317-343`. El desplegable marca con «✓» las campañas con
motivo, pero el campo arranca vacío y no se rellena al cambiar de campaña; «Guardar» envía `null` y responde «Motivo
quitado.». **Cambio:** al cambiar de campaña, `setReason(v.settings.separation[camp] ?? '')`; «Quitar el motivo» como
botón aparte con confirmación.

**U3 · P0 · Descartar un hallazgo no se puede deshacer y tres respuestas se guardan con un clic.** Esfuerzo M.
`ADS/finding-card.tsx:63-68` y `:130`; no existe ninguna acción de reabrir en `lib/ads/findings*.ts`. «Hecho», «Lo hago
yo» y «Ya lo sabía» se envían al instante; «El cliente lo quiere así» silencia la causa 365 días y «No es un problema»,
90, y los botones solo salen con el hallazgo vivo. Un clic equivocado sobre un urgente lo esconde. **Cambio:** tras
responder, dejar en la tarjeta «Marcado como Hecho · Deshacer»; añadir «Reabrir» en los cerrados de la ficha
(`ADS/cuentas/[accountId]/page.tsx:218-226`) con su acción de servidor y su guard `edit`.

**U4 · P0 · «—» significa dos cosas opuestas y el 0 se pinta igual con y sin datos.** Esfuerzo M.
`lib/ads/views.ts:264`, `:269`, `:272`; `ADS/cartera/cartera-table.tsx:43`, `:119`, `:130`, `:135`, `:142`;
`ADS/cuentas/[accountId]/page.tsx:108-110`; `ADS/page.tsx:280`. `cpl30` es `null` sin conversiones: una cuenta que ha
gastado 800 € sin un lead (el peor caso) se ve igual que una sin datos, y además se ordena al final (`cpl30 ?? -1`).
«Gasto 0 €», «Conv. 0» y «Hallazgos 0» salen también en cuentas no comprobadas. **Cambio:** con gasto y 0 conversiones,
«sin leads · 800 € gastados» en rojo y ordenado como el peor; sin datos, «sin datos»; en filas no comprobadas, «—» con
«no comprobado» visible (no solo en `title`). Es el mismo principio de «cero frente a sin dato» que el motor sí respeta.

**U5 · P0 · El botón «Abrir Google Ads (cuenta 123-456-7890)» no abre esa cuenta.** Esfuerzo S-M.
`lib/ads/term-views.ts:91-92`; `ADS/cuentas/[accountId]/terminos/term-batch.tsx:328-332`. La URL es fija y Google abre la
última cuenta usada. Con 25 cuentas es fácil pegar las negativas de un cliente en otro. **Cambio:** resolver G4; mientras
no esté probado con una sesión real, renombrar a «Abrir Google Ads (comprueba arriba que estás en 123-456-7890)» con el
número copiable al lado.

### 3.2 Lo que más horas ahorra (P1)

| # | Qué pasa | Dónde | Cambio | Esf. |
|---|---|---|---|---|
| U6 | **Hoy abre con datos técnicos antes que lo urgente.** Primero «Cobertura de hoy», «Cupo de la API (hora del Pacífico)» y «Responsable técnico»; después «Urgente» | `ADS/page.tsx:87-111`, `:130-138` | Orden: Urgente → Vencido → Por decidir → Lotes → Esperando. Cobertura en una línea plegable («23 de 25 cuentas comprobadas · evaluado 09:12 · ver cuáles no»). Cupo y responsable técnico, solo admin y al final. Quitar la tabla «Descarga por cuenta» (`:234-288`): duplica Cartera y Ajustes | S |
| U7 | **La ficha de cuenta tiene diez secciones seguidas, numeradas 1-3, 4, «6», 5, 5-7, y los hallazgos abiertos van en octavo lugar** | `ADS/cuentas/[accountId]/page.tsx:106-276`; `review-script.tsx:130` | Subir «Hallazgos abiertos» bajo las cifras; índice fijo con anclas; fusionar los dos «5»; plegar por defecto «Reglas», «Línea de tiempo» y «Datos de la ficha» | M |
| U8 | **Cada hallazgo lleva nueve botones.** Ocho respuestas más «Guardar como caso de oro», con la explicación solo en `title` | `ADS/finding-card.tsx:18-27`, `:134`, `:181` | Tres visibles («Ya está arreglado», «Lo arreglo yo», «Esperando al cliente…») y menú «Más» con el resto y su explicación en texto. «Caso de oro» solo en cerrados | M |
| U9 | **Sin búsqueda ni filtros en ninguna lista de cuentas** | `cartera-table.tsx` (tabla de 1.220 px, `:83`); `ajustes-view.tsx:256-348`; `leads/[clientId]/client-leads.tsx:171-189` (sin paginar) | Buscador por cuenta o cliente y chips «Con urgentes», «Revisión vencida», «Sin comprobar», «Nivel A/B/C»; primera columna fija | M |
| U10 | **Jerga y códigos del catálogo en lo que lee Eury** (tabla de abajo) | varios | Pasada de textos y glosario único | M |
| U11 | **Textos caducados del roadmap en pantalla**: «llegan en el paso 5» (ya construido, es la sección de debajo), «paso 9», «paso 8», «paso 2», «paquete C», y una nota de trabajo «[según la investigación; comprobar en la ayuda de Google]» | `review-script.tsx:60`, `:118`; `plan-section.tsx:242`; `leads/leads-ui.tsx:163`; `ajustes/alertas-view.tsx:78`; `ajustes/escrituras-view.tsx:52`; `signals-section.tsx:128` | Sustituir por un ancla a la sección o quitar | S |
| U12 | **Cartera y ficha no dicen de cuándo son los datos** (el dato existe: `lastCoverage` se pinta en Hoy `:279`) | `cartera/page.tsx:45`; `cuentas/[accountId]/page.tsx:100-104` | Bajo el título: «Datos completos hasta el 28 nov · última descarga hoy 06:30» | S |
| U13 | **Lote de términos: orden invertido, «Aprobar el grupo» sin red y sin «ya las pegué».** «Aplicar» sale antes de aprobar nada; el grupo del juez y los fragmentos R2 se aprueban sin confirmar; el botón va dentro de un `<summary>`; si el historial no recoge la negativa, el lote queda abierto para siempre | `terminos/page.tsx:43-44`; `term-batch.tsx:219-229`, `:335`; `apply-section.tsx:44` | Orden: Propuestas → Lista para pegar y Aplicar → Sin propuesta → Listas → Estado plegado. Confirmación en grupos del juez y R2, con «Deshacer» de 10 s. Botón «Marcar como pegadas a mano» (fecha y usuario). En la confirmación de «Aplicar», desglose campaña por campaña | M |
| U14 | **Tres formas de decir «ya lo he mirado» por cuenta**: «Marcar auditoría leída», «Marcar leída» (planificación) y «Marcar revisada». Cartera sigue diciendo «pendiente · 3 mal» tras revisar la cuenta | `audit-section.tsx:233`; `plan-section.tsx:201-205`; `revision-ui.tsx:93-95` | «Marcar revisada» da por leídas las otras dos (casilla marcada por defecto) | S-M |
| U15 | **En Leads el mensaje sale arriba y el botón está tres pantallas más abajo** | `leads/[clientId]/client-leads.tsx:55` frente a `:208`, `:357`, `:367`; `leads/leads-overview.tsx:35`; `ajustes-view.tsx:350-352` | Mensaje junto al botón pulsado, como en el resto del módulo | S |
| U16 | **No hay navegación propia del módulo.** Sin `layout.tsx` en `ads/`; una sola entrada en `components/app-shell/nav.ts:189`. «Aprendizaje» solo se alcanza desde la Planificación de una cuenta (`planificacion/page.tsx:49`). La ficha no enlaza a los leads ni a la ficha del cliente | — | `layout.tsx` con pestañas Hoy · Cartera · Leads · Aprendizaje · Ajustes (admin). En la cuenta, sub-pestañas Resumen · Términos · Planificación · Mes · Acuerdo | M |
| U17 | **Sin `loading.tsx` ni `error.tsx`.** Todas las páginas son `force-dynamic`; la ficha lanza cinco consultas en paralelo más el guion. **[supuesto]** el clic en una cuenta se queda en blanco mientras tanto | `ADS/**` | Esqueleto en `ads/` y en `cuentas/[accountId]/`; `error.tsx` con «Reintentar» | S |

**Textos de U10** (el actual es literal del código):

| Dónde | Texto actual | Propuesta |
|---|---|---|
| `lib/ads/plan-rules.ts:437`, `:446`, `:459`, `:469` | «pierde 34 % de cuota por presupuesto» | «deja de salir en 1 de cada 3 búsquedas porque se le acaba el presupuesto del día» |
| `planificacion/page.tsx:75` | «Lead adicional», «Curva histórica: b = 0.62» | «Coste de conseguir un lead más», «Estimado con el histórico de la cuenta» |
| `planificacion/page.tsx:79`, `:92` | «Semáforo de escalado (ESC-03)», «Escenarios de presupuesto (PLAN-02)» | Sin códigos |
| `mes/page.tsx:133`, `:153`, `:89` | «Siempre un rango (P10-P90)», «(P50 12)», «Día −5: cuadre previo» | «rango probable (8 de cada 10 veces cae dentro)», «lo más probable 12», «Cinco días antes de fin de mes» |
| `term-batch.tsx:71`, `:162-170` | «R2 (mueve volumen)», «Estadística (5.3)… negativizaría», «Juez (IA pequeña)», «Embeddings: umbral de la cuenta 0.82» | «puede quitar bastantes búsquedas: míralo con calma»; el resto, dentro de «Detalles técnicos del lote» |
| `audit-section.tsx:111`, `:377-383` | «EST-01 · R2», «Tanda 0…4», «Tanda 4 · Pruebas: sin controles en este paso» | Riesgo «bajo, medio, alto»; «Bloque»; quitar la línea de la tanda 4 |
| `plan-section.tsx:118`, `:120`, `:208` | «CUO-02 · R3», «manos quietas hasta el…», «Refrescar textos y sintonía» | Sin códigos; «no tocar hasta el… (cambio grande reciente)»; «Volver a leer anuncios y páginas» |
| `signals-section.tsx:69`, `:117`, `:127`, `:140`; `leads-ui.tsx:41`, `:52`, `:82`, `:98-132` | NEG-03, MED-08, MED-13, EST-12, NEG-06, LEAD-01…08, «canibalización», «No probado como incremental» | Sin códigos; «los formularios de Google pueden estar quitando leads a la web»; «no está demostrado que sean leads que no habrían llegado igual» |
| `finding-card.tsx:104`, `:76`; `ADS/page.tsx:173` | «92 € expuestos al día», insignia «12. Medición rota», «3 más por debajo del corte» | «92 € al día en riesgo»; el nombre sin número; «3 más de menor prioridad» |

La numeración de hallazgos («hallazgo 12», «hallazgos 3, 5, 6, 7 y 14» en `cuentas/[accountId]/page.tsx:171`) obliga a
memorizar un catálogo. Usar siempre el nombre.

### 3.3 P2

| # | Qué pasa | Dónde | Cambio | Esf. |
|---|---|---|---|---|
| U18 | Estados internos en crudo: «Métricas (caida)», «medición ambar, calidad del lead gris» (existe `LIGHT_LABEL` y no se usa), «Estado: pending 3 · sent 2», claves de acción con guiones bajos | ficha `:102`, `:191`; `audit-section.tsx:392`; `planificacion/page.tsx:190`, `:213`; `aprendizaje/page.tsx:63`, `:145`; `client-leads.tsx:231`, `:435`; `escrituras-view.tsx:200` | Pasar todo por las tablas de etiquetas | S |
| U19 | **Vocabulario incoherente.** Lo que pide atención se llama hallazgo, control, propuesta, argumento, evidencia, señal, alarma o interrupción. «Aviso» es a la vez el Telegram interno y el correo al cliente. La falta de dato tiene ocho nombres («no comprobado», «sin comprobar», «sin evaluar», «sin datos», «sin datos para afirmar», «no comprobable», «sin dato», «no comprobada»); Cartera enseña tres en una columna (`cartera-table.tsx:14-20`). «mal» en auditoría es «a mirar» en planificación (`plan-section.tsx:52`). La página de cuenta es «expediente», «cuenta» o «ficha» | todo el módulo | Glosario único en `lib/ads/glossary.ts`: «hallazgo» para lo detectado; «aviso» solo interno y «mensaje al cliente» para lo externo; dos carencias: «sin datos» (no hay) y «no comprobado» (no se pudo mirar) | M |
| U20 | El acuerdo no separa borrador de definitivo: el único guardado es «Guardar como versión nueva», que desde la segunda vez exige motivo; corregir una errata crea versión. Los obligatorios llevan «*» pero no señalan el campo que falta. En simulado «no se guarda» pero el aviso de salida salta | `agreement-form.tsx:90-97`, `:307-310`; `acuerdo/page.tsx:67` | «Guardar borrador» y «Pactar y activar (versión nueva)»; campo en rojo; sin aviso si no se puede guardar | M |
| U21 | El editor del informe no avisa al salir con cambios, y cerrar el mes no tiene vuelta atrás | `revision-ui.tsx:363-419`, `:337` | Aviso al salir; «Reabrir el mes» para admin, o decir «No se puede reabrir» en la confirmación | S |
| U22 | Lista semanal de leads: «Confirmar marcas y cerrar» cierra aunque queden contactos sin marcar; «Descartar» sin confirmar; «Copiar texto» sin «Copiado» | `client-leads.tsx:226`, `:242`, `:248`, `:293-304` | «Guardar marcas» y «Cerrar la lista (quedan 3 sin marcar)» por separado | S-M |
| U23 | Un solo campo «Nota» para cinco acciones, debajo de los botones; «No sensible (con motivo)» exige una nota que aún no se ve | `client-leads.tsx:98` frente a `:60`, `:67`, `:79-84`, `:90` | Pedir el motivo junto al botón pulsado | S |
| U24 | Cierres y pendientes del cliente no se editan (solo «Quitar», «Hecho», «Descartar») y no se puede apuntar un cierre ya empezado (`min={today}`) | `signals-section.tsx:173-220`, `:258`; `revision-ui.tsx:185-207` | «Editar» y permitir inicio pasado | S |
| U25 | Fechas en AAAA-MM-DD, decimales con punto («CPL 23.50 EUR», «0.5 h»), importes sin moneda; unas doce copias locales de `money` y de `Flash` | `signals-section.tsx:182`; ficha `:132`, `:143`; `review-script.tsx:159-161`, `:203-204`; `account-actions.tsx:75`; `mes/page.tsx:107`, `:183`; `aprendizaje/page.tsx:12` | Un módulo común `lib/ads/format.ts` (`money`, `day`, `when`) | S |
| U26 | Explicaciones solo al pasar el ratón: no llegan a táctil ni a teclado | `cartera-table.tsx:105`, `:120`, `:137`, `:151-155`; `finding-card.tsx:84`, `:134`; `plan-section.tsx:271` | Texto visible o desplegable accesible | S |
| U27 | Tablas que se salen en móvil | `planificacion/page.tsx:94-116`; `aprendizaje/page.tsx:51`, `:78`, `:158`; `agreement-form.tsx:152`, `:253` | Contenedor con desplazamiento horizontal | S |
| U28 | En «Leads y medición», la consulta legal, la credencial y «Valores» van antes que la tabla de clientes | `leads-overview.tsx:36-101` | Clientes y saneamiento arriba; lo demás, plegado «Configuración (admin)» | S |
| U29 | Los 55 umbrales en una sola rejilla, con «umbral α» y «k por defecto (dispersión)», sin grupos ni marca de cuáles se han cambiado | `alertas-view.tsx:121-131`; `lib/ads/thresholds.ts:153-207` | Agrupar por familia, plegables, resaltar los modificados, aviso al salir. Ajustes es además una sola página larguísima (`ajustes/page.tsx:41-54`): pestañas, y «Casos de oro» a Aprendizaje | M |
| U30 | Campos que se vacían antes de saber si se guardó | `term-batch.tsx:116-118`, `:378-379`; `escrituras-view.tsx:78-80` | Vaciar solo con respuesta correcta | S |
| U31 | El sector para el benchmark es texto libre: «fontanería» con tilde deja la cuenta fuera de su celda | `plan-section.tsx:286-289` | Desplegable con los sectores existentes y «otro» | S |
| U32 | «Leads del CRM» dice «0 leads» aunque la descarga esté caída | `signals-section.tsx:59-65` | Si no está al día: «Datos del {fecha}: pueden faltar leads» | S |

### 3.4 P3

Orden inicial Z-A en columnas de texto (`cartera-table.tsx:74`); `ReviewForm` es código muerto (`account-actions.tsx:24-57`);
dos estilos de confirmación (`window.confirm` en unos veinte sitios y en línea en los cierres); botón de quitar de 12 px
sin confirmar (`term-batch.tsx:361-363`); «N términos que cubre» corta a 30 sin decirlo (`term-views.ts:76`); estado solo
con «✓ / ✗ / ?» (`client-leads.tsx:123`); las pantallas de Leads no llevan el aviso «SIMULADO»; un lector no puede ver el
acuerdo, solo el CPL (`acuerdo/page.tsx:68-69`); los casos de oro no se editan ni se borran; fallos de copia en silencio
(`guia/copy-box.tsx:17`, `revision-ui.tsx:47-49`); el resumen semanal casa cuentas por prefijo de nombre
(`cartera/week-summary.tsx:13`, `:25`), así que dos cuentas con el mismo prefijo se mezclarían **[supuesto]**.

### 3.5 Juicio por pantalla

- **Hoy.** La idea es buena (bandeja por urgencia, corte de 5 + 3), la jerarquía está al revés y las tarjetas tienen
  demasiados botones y ningún enlace a Google Ads. Es donde más horas se ganan con poco esfuerzo.
- **Cartera.** Buena tabla. Le faltan buscador y filtros, y el «—» esconde justo lo que Eury no debe pasar por alto: gasto sin leads.
- **Ficha de cuenta.** La más completa y la más sobrecargada. El contenido vale; necesita índice, reordenar y plegar.
- **Lote de términos.** El mejor flujo de acción del módulo, con tres fallos serios: el enlace no abre la cuenta que
  promete, no hay «ya las pegué» y la cabecera es un párrafo técnico.
- **Planificación.** La jerga más densa del módulo. Es la que Eury menos entenderá sin glosario, y además borra motivos por accidente (U2).
- **Acuerdo.** Bien concebido; el parseo numérico es peligroso (U1) y falta el borrador.
- **Mes e informe.** Correcto. Aviso al salir, punto de millar y cierre sin vuelta atrás.
- **Leads.** Funcionalmente rica, con la peor respuesta a las acciones. Ordenada para el administrador, no para quien marca leads.
- **Aprendizaje.** Huérfana en la navegación y escrita para un analista.
- **Ajustes.** Solo admin; una página kilométrica con 55 umbrales en plano. Riesgo alto para quien calibre.

<!-- SECCION-ROBUSTEZ -->

## 5. Lo que hay que probar con la cuenta real antes de fiarse

Ordenado por lo que más daño hace si falla. Cada punto dice qué mirar y qué resultado es aceptable.

| # | Qué probar | Cómo | Aceptable |
|---|---|---|---|
| 1 | **Todas las consultas GAQL pasan** (D2) | Sonda con `LIMIT 1` de las ~55 consultas contra una cuenta con Búsqueda y otra con PMax | Las de `Q` (diarias), 100 %. De las aisladas, anotar cuáles fallan y qué control deja sin comprobar |
| 2 | **El control de cobertura cuadra** | `customer_daily` frente a la suma de `campaign_daily` (`rules.ts:369-372`, ±1 %) durante 14 días | Menos de 1 día de 14 marcado incompleto. Si falla más, mirar campañas eliminadas y tipos de campaña que el total incluye y las filas no |
| 3 | **Coste real en operaciones** | Contador del día tras 24 h con 1, 5 y 25 cuentas | Por debajo del 70 % de 2.880 con 25 cuentas, contando latido horario, histórico inicial y reintentos |
| 4 | **Retraso de los datos horarios** | Guardar cada hora la fila de la hora H durante una semana y ver cuándo deja de cambiar | Si más del 1 % de las horas tarda más de 2 h en tener impresiones, subir `HOURLY_LAG_HOURS` (`findings.ts:26`) |
| 5 | **Cuota de impresiones** (D5) | Comparar la cifra de 30 días de la herramienta con la columna de Google Ads en 5 campañas | Diferencia < 2 puntos. Hoy no lo cumplirá |
| 6 | **Modo sombra de las alarmas** (D1, D3, D4) | Repetir 90 días de histórico por cuenta y contar cuántas veces habría saltado cada regla | Interrupciones: menos de 1 por cuenta y mes. Si una cuenta con una caída real conocida no la habría detectado, la regla no está lista |
| 7 | **Clasificación de autores** (D11) | Hacer un cambio desde la interfaz, otro desde Editor, aplicar una recomendación a mano y dejar que Google aplique una sola | Los cuatro clasificados bien. Anotar qué devuelve `user_email` y `client_type` en cada caso |
| 8 | **Lote de términos en una cuenta pequeña** (D7, D8) | Que Eury revise a mano los términos de 30 días de 3 cuentas y se compare con el lote | La herramienta propone ≥ 70 % de lo que Eury negativizaría y **ninguna** frase que bloquee una búsqueda buena |
| 9 | **Negativa con un clic, de punta a punta** | En una cuenta de la agencia o de prueba: aplicar, ver la lista «[Kijutech] …» en Google Ads, deshacer, repetir el clic dos veces seguidas | Una sola lista, una sola negativa, deshacer la quita, el segundo clic no duplica |
| 10 | **Pausa por página caída** | Con una página de prueba que devuelva 503 y otra detrás de un cortafuegos que devuelva 403 al robot | Pausa en la primera tras las comprobaciones previstas; **nunca** en la segunda. Reanuda sola al volver |
| 11 | **Detección de la negativa aplicada a mano** | Añadir en Google Ads una negativa propuesta y esperar al historial | La propuesta se cierra sola (`term-rules.ts:573-592` dice «formato por verificar») |
| 12 | **Llamadas** | Cuenta con número de desvío de Google y cuenta sin él | La primera tiene filas en `call_view`; la segunda dice «la cuenta no mide llamadas», no «bien» |
| 13 | **Zona real** | Cuenta con segmentación por radio | El gasto «fuera de zona» no incluye lo que está dentro del radio |
| 14 | **Acciones de conversión heredadas de la MCC** | Cuenta que use acciones de la cuenta gestora | Aparecen con su `owner_customer` y la medición rota las evalúa |
| 15 | **Cambio de hora y fin de mes** | Ejecutar el ritmo el día 1 y el último día; revisar el domingo del cambio de hora | Sin proyecciones a cero ni días duplicados |
| 16 | **Coste de IA de un mes simulado con datos reales** | Un lote de términos por cuenta y un borrador de anuncio | Proyección mensual < 15 $ para dejar margen sobre los 25 $ |

**Regla de salida propuesta:** dos semanas con todo en modo sombra (se calcula y se guarda, no se avisa ni se escribe),
una revisión de Enric y Eury de lo que habría salido, y solo entonces encender por tipo de hallazgo, empezando por los
de hechos (cuenta suspendida, rechazo, página caída) y dejando para el final los estadísticos.

---

## 6. Recuento y orden de ataque

**Recuento:** 7 P0 (D1, D2, U1-U5), 25 P1 (D3-D9, G1-G5, G7, U6-U17), 24 P2 (D10-D14, G6, G8-G10, U18-U32) y la lista
de P3 de §3.4. La sección 4 (robustez de la infraestructura) **no llegó a escribirse** (solo queda el marcador): hay que
hacer esa lectura aparte antes de dar el informe por completo.

**Lo que cambió al integrar el paso 6 (commit `03ce4869`):** G5 queda **hecha** (el diagnóstico está integrado, en sombra,
§6.81 de ESTADO). G8 (causa común entre cuentas) ya existe dentro del diagnóstico (PRO-09); falta llevarla a los hallazgos
normales. Los festivos de D4 pueden salir de `lib/ads/diagnosis-calendar.ts` y de `ads_diag_events`, que ya existen.

**Orden de ataque propuesto** (todo dentro del módulo Ads, sin migraciones destructivas):

1. **Tanda 1, P0, antes de encender nada con una cuenta real:** D2 (consultas dudosas aisladas y sonda de compatibilidad),
   D1 (probabilidad de racha por días, k por defecto 5, dos niveles y prueba agregada), U1 (importes con punto de millar),
   U2 (motivo de separación que se borra), U5 (enlace que no abre la cuenta), U3 (deshacer y reabrir) y U4 («—» frente a
   «sin leads»).
2. **Tanda 2, P1 de dominio baratos:** D3, D6, D9, G3, D4 (con el calendario del diagnóstico) y D7.
3. **Tanda 3, P1 de UX que ahorran horas:** U6, U11, U12, U17, U8, U7, U13, U14, U15, U16, U9 y U10.
4. **Tanda 4, P1 de más esfuerzo:** D5 con G1 (cuota bien agregada y «profesor de subasta»), D8 (prompt del juez, con su
   examen), G4 (enlace profundo) y G7 (tasa de alertas útiles).
5. **Necesitan a Enric:** G2 (los avisos a Eury tocan el núcleo de avisos: protocolo de decisión) y G9 (lead de prueba
   de extremo a extremo: efecto hacia fuera, línea roja).
6. Después, P2 y P3, y la puerta de salida de §5: dos semanas en sombra con cuenta real antes de encender por tipo de hallazgo.
