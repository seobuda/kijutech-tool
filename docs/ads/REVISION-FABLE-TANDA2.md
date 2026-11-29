# Google Ads · Revisión de la tanda 2 (D3, D4, D6, D10, D9, G3, D7, D8) · 29 nov 2026

**Qué es:** revisión de experto en Google Ads y captación local de lo construido en `feature/ads-fable-tanda2`
(`git diff bdbf5ccf...HEAD`, worktree `.claude/worktrees/ads-tanda2`). No es revisión de estilo. Solo lectura: no se ha
tocado código ni ejecutado nada.

**Convención:** **[verificado]** = leído en el código de la rama; **[supuesto]** = conocimiento de la plataforma o
estimación sin comprobar con una cuenta real. Rutas relativas al worktree. Esfuerzo S = menos de medio día.

**Qué se leyó:** los tres apartados nuevos de `docs/ads/DISENO-TECNICO-ADS.md` (2039-2240), los tres documentos de sesión,
`lib/ads/finding-rules.ts` (reglas 1, 4, 8 y 12, `applyBiddingContext`), `bidding-status.ts`, `medicion-rama.ts`, los diff
de `term-rules.ts`, `terms.ts`, `term-ai.ts`, `term-evals.ts`, `thresholds.ts`, `write-rules.ts`, `audit-rules.ts`,
`findings-store.ts`, `diagnosis-store.ts` y la migración `0094`. **No leídos:** las pruebas (`tests/ads-*.test.ts`, solo
contadas), `sim.ts`, las pantallas de términos, `process-map.ts`, `revision*.ts`, `diagnosis.ts`. `term-stats.ts` no tiene
cambios en la rama.

---

## 0. Veredicto

**Desplegar con cambios.** La tanda resuelve lo que pedía la revisión y en dos puntos lo mejora (fragmento del juez con
código y condición de «pureza»; R2 fuera del clic también para los n-gramas). Nada de lo construido puede dañar a un
cliente hoy: no hay cuenta real, los avisos y las escrituras están apagados y la confianza de un hallazgo no decide ningún
envío **[verificado]** (`confidence` solo se guarda y se pinta: `findings.ts:135`, `views.ts:84`).

Hay **seis correcciones pequeñas (todas S, medio día en total)** que conviene hacer antes de desplegar, porque en esos seis
puntos el cambio no resuelve su problema o lo empeora respecto a `main`. Tres de ellas corrigen criterios que di yo en la
revisión y que, vistos construidos, eran flojos: lo digo en cada una.

| # | Punto | Qué falla | Dónde |
|---|---|---|---|
| B1 | D10 | La proyección por día de la semana usa el **nivel** de gasto de 28 días: tras un cambio de presupuesto a principios de mes (lo más habitual) avisa en falso, y recomienda bajarlo otra vez. Es peor que la lineal de `main` | `finding-rules.ts:1428-1472` |
| B2 | D9 | La doble etiqueta da una tasa de **exactamente** 2 veces: con el umbral en 2, se detecta la mitad de las veces | `finding-rules.ts:1263` |
| B3 | D8 | Los lotes de «poco parecidos» salen casi todos «ajeno» y la guarda de lote anómalo (> 60 %) los anula; no se guardan en caché y se pagan en cada lote | `terms.ts:301-303`, `term-ai.ts:123` |
| B4 | D8 | El tope de 200 cuenta también lo que ya está en caché: se eligen siempre los mismos 200 y el resto de la cola no entra nunca | `terms.ts:303`, `term-ai.ts:149` |
| B5 | D7 | La frase «gratis» sola puede seguir saliendo R1 (un clic) y una negativa bloquea el futuro: «presupuesto gratis» que aún no ha aparecido | `term-rules.ts:516-521` |
| B6 | D3 | La desbocada del día interrumpe por el gasto total (≥ 15 €), no por el exceso: 20,40 € con 10 €/día es interrupción alta con 0,40 € en juego | `finding-rules.ts:754`, `:760` |

Lo demás va a la tanda 3 (apartado 4), separado en «antes de encender cada aviso en una cuenta real» y «sin prisa».

---

## 1. Bloqueantes: archivo, línea y cambio exacto

### B1 · D10 · La proyección toma la forma **y el nivel** de las 4 últimas semanas

**[verificado]** `weekdaySpend` (`finding-rules.ts:1428-1446`) hace la media del gasto por día de la semana de los 28 días
que terminan ayer, y `monthPace` (`:1464-1468`) suma esas medias para los días que faltan. No mira cambios de presupuesto
ni cuándo empezó la cuenta a gastar.

Tres casos reales:

1. **Presupuesto bajado el día 1** (de 50 a 35 €/día, lo que Eury hace cada mes). El día 6 lo gastado va a 35 €/día, pero
   lo que falta se proyecta a ~50 €/día: el mes «acabará» un 35 % por encima de la referencia y salta. La línea
   recomendada (`recommendedDailyBudget`, `:1496-1503`) dice que hay que bajar de 35 a unos 25 €. Durante unas tres
   semanas. La proyección lineal de `main` aquí acertaba (solo usa el gasto de este mes).
2. **Presupuesto subido el día 1** con acuerdo: proyecta de menos y avisa «por debajo de lo acordado».
3. **Cuenta o campaña que empezó hace 10 días**: los días anteriores están cubiertos y a 0 €, entran en la media
   (`counts[w] >= 2`), la proyección sale baja y **no** se avisa de un ritmo que sí se pasa. Falso negativo nuevo.

**Cambio.** La forma (reparto entre días de la semana) sale de las 4 semanas; el nivel, de lo último.

- `weekdaySpend` (`:1445`): devolver además `shape: number[]` = `byWeekday[w] ÷ media de los 7 valores` (si la media es 0,
  `null`). Contar solo días desde el primer día con gasto > 0 de la ventana.
- `monthPace` (`:1461-1472`):
  ```ts
  // días de nivel: los 7 últimos días completos; si hubo un cambio de importe de presupuesto en ellos, solo los posteriores
  const levelDays = ultimos7Completos.filter((d) => !lastChange || d > lastChange);
  if (lastChange && levelDays.length < 3) → { ..., complete: false, reason: 'cambio de presupuesto el D: el ritmo se recalcula con 3 días completos' }
  const level = suma(coste de levelDays) / suma(shape[weekdayOf(d)] de levelDays);
  rest = suma(shape[weekdayOf(día)] × level) para los días que faltan;
  ```
  Con 7 días de nivel el denominador es 7 y el nivel es la media de la última semana. `monthPace` necesita `changes` y
  `changeDayOf` (reutilizar `budgetChangeDays`, `:414`, con todos los presupuestos activos); `rulePacing` ya los tiene
  (`:1538`). Actualizar la llamada de Cartera (`lib/ads/views.ts:238`).
- En `rulePacing` (`:1544`), cuando sea por el cambio: `uncheckedCauses: ['ritmo:<cuenta>:<mes>']` para no resolver a
  ciegas un aviso vivo, y el motivo en `reason`.
- Texto de la evidencia (`:1565`): «Lo que falta del mes se proyecta con el gasto medio de los últimos 7 días, repartido
  según cada día de la semana de las 4 últimas semanas».
- Pruebas nuevas en `tests/ads-horarias.test.ts`: bajada del 30 % el día 1 y evaluación el día 6 (no avisa); subida con
  acuerdo (no avisa «por debajo»); cuenta con 10 días de gasto (proyecta con su nivel real); cambio hace 1 día (sin
  comprobar).

**Nota.** El historial de cambios se carga a 30 días (`findings.ts:54`): suficiente para esto. Para la desbocada del mes
(`:790`) el día 31 se queda una hora corto; pasar a 32 días en esa misma línea.

### B2 · D9 · El umbral de «el doble» deja fuera justo la doble etiqueta

**[verificado]** `finding-rules.ts:1263`: sin `z.ratio >= medicionInfladaRatio` (2) no se mira nada más, tampoco las
segundas señales. Fue mi número en la revisión (§D9, punto 2). Estaba mal puesto: dos acciones que cuentan el mismo envío
dan una tasa esperada de **2,0** veces; con el ruido de 7 días cae por debajo la mitad de las veces. El recuento «todas»
suele inflar bastante menos del doble **[supuesto: 1,1-1,5 veces según cuánta gente recarga]**; ese caso lo cubre el
control de auditoría, que sí está bien (`audit-rules.ts:284`, `:299-302`).

**Cambio.**

- `thresholds.ts`: umbral nuevo `medicionInfladaRatioSenal: 1.5` (límites 1,2-10, texto «Medición inflada: tasa de 7 días
  frente a la de 8 semanas cuando hay una segunda señal»).
- `measurementInflated.judge` (`:1262-1278`): calcular `sig = inflationSignals(...)` **antes** del filtro y usar
  `const minRatio = sig.second.length ? a.t.medicionInfladaRatioSenal : a.t.medicionInfladaRatio;` en la línea 1263. La
  alarma sin segunda señal sigue pidiendo 2.
- `keepAlive` (`:1259`): mismo criterio.
- Prueba: acción nueva que duplica a la de siempre con tasa 1,9 veces y `cambio_conversion` → sospecha; la misma tasa sin
  señal → nada.

En el mismo sitio, y también S:

- **La alarma sola no debe afirmar «inflada»** (`:1299`, `:1310`). Sin segunda señal, una subida real (ola de calor en
  climatización, oferta, landing nueva) es bastante más probable que un fallo de medición; los desarrolladores lo dejaron
  anotado. Con `alarm && !sig.second.length`: título «Conversiones muy por encima de lo normal: comprueba que no se cuentan
  de más», `confidence: 'media'`, y quitar de esa variante la frase «Smart Bidding puja hacia conversiones que no existen».
  «Medición inflada» a secas, solo con `recuento_todas`, `mas_que_clics` o `crm`.
- **El CRM confirma «subida de verdad» demasiado fácil en la prueba por acción** (`:1104`): compara los leads de Google del
  CRM con las conversiones de **una** acción. Con el formulario inflado (30 contadas, 10 reales) y otra acción con 15, el
  CRM tiene 25 ≥ 0,7 × 30 y la regla calla. Cambio: `inflationSignals` recibe `obsAll` (suma de todas las acciones
  principales sin llamada en la ventana) y compara `google >= obsAll * 0.7`. En la prueba de la cuenta entera no cambia
  nada.

### B3 · D8 · La guarda de lote anómalo anula los lotes que D8 pone primero

**[verificado]** `terms.ts:301-303` pone delante hasta 100 términos por debajo del percentil 10 de similitud;
`judgeTerms` los parte en lotes de 25 por orden (`term-ai.ts`, bucle sobre `todo`); `parseJudgeResponse`
(`term-ai.ts:121-123`) convierte **todo** el lote en «dudoso» si más del 60 % sale «ajeno», y esos no se guardan en caché
(`:170`). Antes de D8 los lotes eran términos de gasto alto, mezclados. Ahora los cuatro primeros lotes son, por
construcción, lo menos parecido a los servicios: en una cuenta con concordancia amplia saldrán casi todos «ajeno»
**[supuesto]**, se anularán, y se volverán a pedir y a pagar en cada lote.

**Cambio.** La prioridad decide **quién entra**, no **con quién va**. En `terms.ts`, después de la línea 303:

```ts
// La guarda de lote anómalo (>60 % «ajeno») necesita lotes mezclados: se reparten con un orden estable que no depende del gasto.
const mixed = [...toJudge].sort((x, y) => hashOf(x.termNorm) - hashOf(y.termNorm));
```

y pasar `mixed` a `judgeTerms` (`:315`). `hashOf` = cualquier huella estable (FNV de 32 bits). La guarda se queda como
está: es la defensa contra la inyección. Prueba: 100 poco parecidos + 100 de gasto → ningún lote de 25 lleva más de ~15
de los primeros.

**Medir en el primer lote real:** cuántos lotes caen en «lote anómalo». Si pasa de 1 de cada 10, el 60 % es bajo para la
cola larga y hay que subirlo a 0,75 con un mínimo de 2 «relacionado» por lote.

### B4 · D8 · El tope del lote cuenta lo que ya está juzgado

**[verificado]** `terms.ts:303`: `toJudge` son los 200 primeros de `wanted`, estén o no en caché; `term-ai.ts:149` saca de
ahí lo que falta por preguntar. Con D8, `wanted` es todo término con un clic o más: en 30 días de concordancia amplia,
entre 500 y 2.000 **[supuesto]**. Los 200 de más gasto se juzgan el primer lote y quedan en caché 90 días; en el segundo
lote se vuelven a elegir los mismos 200 y se preguntan 0 nuevos. La cola larga, que era el objetivo, no entra.

**Cambio.** El tope limita las preguntas **nuevas**, no la selección.

- `term-ai.ts`, `judgeTerms`: parámetro `maxNew: number`; línea 149:
  `const todo = terms.filter((t) => !run.verdicts.has(t.termNorm)).slice(0, maxNew);`
- `terms.ts:303`: pasar el `wanted` ordenado entero (primero `lowFirst`, luego por gasto), sin el `slice`, con un máximo
  de seguridad (`.slice(0, 2000)`) para la consulta de caché, y `maxNew = t.terminosJuezMaxPorLote`. El orden mezclado de
  B3 se aplica a los que se van a preguntar, no a la selección.
- `summarize` (`terms.ts:459`): `capped` = los que quedan sin veredicto. Texto en el lote: «quedan N términos de la cola
  por juzgar: entran en el siguiente lote».

Coste **[supuesto]**: 0,07 $ por cuenta y lote como mucho (los mismos 200); la cola de una cuenta se termina en 3-8 lotes.

### B5 · D7 · «gratis» sola nunca con un clic

**[verificado]** `term-rules.ts:516-521`: la frase de «gratis» sale R1 si hay 3 términos distintos y ninguno contiene un
servicio. Lo propuse yo así (§D7, punto 3). El fallo: `conflict()` (`:437-443`) y la comprobación `good` (`:520`) solo ven
los términos que **ya** han aparecido. Tres búsquedas como «curso fontanería gratis», «desatascador gratis» y «programa
gratis» en una cuenta nueva dan una frase «gratis» con un clic, y esa negativa bloquea para siempre «presupuesto gratis
fontanero», que todavía no había salido. Es la única vía del módulo que escribe en una cuenta de cliente: aquí, prudencia.

**Cambio** (`:516`):

```ts
// La palabra sola bloquea también «presupuesto gratis» o «consulta gratuita» que aún no han aparecido: nunca con un clic.
const freeAlone = FREE_WORD.test(g.frag);
const softWord = g.motive === 'gratis' || CURSO_WORDS.has(g.frag);
...
push(freeAlone || (softWord && !solid) ? toR2(draft, ...) : good ? ... : draft);
```

Las exactas de cada término («curso fontanería gratis») siguen en R1. Prueba: 3 términos «… gratis» sin servicio → R2.

Con esto, la lista `FREE_IS_INTENT` (`:187`) deja de ser crítica. Aun así añadir `cita`, `instalacion`, `asesoramiento` e
`informacion` (S, mismo commit): «instalación gratis aire acondicionado» y «primera cita gratis» son compra.

### B6 · D3 · La interrupción del día desbocado mira el gasto, no el exceso

**[verificado]** `finding-rules.ts:754`: `cost > 2 × presupuesto`; `:760`: `urgent = worst.cost >= 3 * sueloMoneda`, y
`sueloMoneda` es 5 (`thresholds.ts`). Toda campaña de 8 €/día o más que pase del doble por un céntimo es **interrupción
alta**, y además `campana_parada_desbocada` es «hecho» urgente (`avisos-rules.ts:36`, punto A2 del plan). La exposición
que calcula la propia regla (`:776`) puede ser de céntimos. La frase de mi revisión («salvo (a) con gasto ≥ 3 × el
suelo») era ambigua y se leyó al pie de la letra.

**[supuesto]** El gasto de un día que enseña la API puede quedar ligeramente por encima de 2,0 veces el presupuesto (clics
que llegan tarde; Google abona el exceso en la factura, no en el informe). Medirlo con la primera cuenta real.

**Cambio.**

- `:760`: `const urgent = worst.cost - a.t.desbocadaDiaFactor * b.amount >= 3 * a.t.sueloMoneda;`
- `thresholds.ts`, valor de partida de `desbocadaDiaFactor`: **2,1** (margen del 5 %), con el comentario de por qué.
- Prueba: 20,40 € con 10 €/día → nada (2,04 < 2,1); 22 € → parte; 40 € → interrupción.

---

## 2. Punto por punto: ¿resuelve el problema? ¿umbrales correctos?

### D4 · «Parada» · Resuelto, con tres huecos para la tanda 3

Bien: impresiones esperadas, ventana que se alarga, presupuesto gastado, mediana de 4 semanas, mínimo de 2 semanas de
referencia y festivos fuera de la referencia. La lógica de `stoppedWindow` (`:369-381`) es correcta.

| # | Hallazgo | Dónde | Cambio | Cuándo |
|---|---|---|---|---|
| D4-1 | **El calendario no trae festivos.** La rebaja por festivo solo funciona si alguien lo apuntó a mano. Conectar una cuenta en diciembre (6, 8, 25 de diciembre; 1 y 6 de enero) con el calendario vacío es la peor fecha posible | `findings.ts:72`; `diagnosis-store.ts:124-133` | Acepto la fuente única (`calendarFor`), que es mejor que mi archivo aparte. Falta la carga: `lib/ads/festivos-es.ts` con nacionales y autonómicos de 2026 y 2027 por comunidad, que `calendarFor` añade según la provincia de la ficha. Datos del módulo, sin migración | Tanda 3, **antes de encender «parada»** |
| D4-2 | **Límite mensual alcanzado.** Una campaña que ya gastó 30,4 × su presupuesto deja de servir hasta fin de mes. En meses de 31 días con presupuesto limitado puede pasar el 30 o el 31 **[supuesto: Google suele repartir antes de cortar en seco]**. Saldría «parada» en interrupción | `:584`, `:637-639`, `:665` | Antes de emitir (por horas y por día): si el gasto del mes del presupuesto ≥ 0,97 × 30,4 × importe, nota «alcanzó el límite mensual» y no es parada | Tanda 3 |
| D4-3 | **Poisson es optimista.** P(0 con 12 esperadas) = 6 por millón solo si las impresiones no van a rachas. Con la variación real entre semanas (Smart Bidding, demanda) puede ser del 0,5-2 % **[supuesto]**; a 60 campañas, varias falsas al mes | `:369-381` | Guarda sin distribución: si **alguna** semana de referencia tuvo 0 impresiones en ese mismo tramo, seguir alargando (como si lo esperado no llegara). Y la repetición de 90 días (N1) decide el 12 | Tanda 3 (3C) |
| D4-4 | La rama diaria (−70 % frente a la mediana) no mira si el propio equipo bajó el presupuesto o las pujas ese día | `:660-665` | Con un cambio de presupuesto, puja o estado de esa campaña en los 2 días anteriores: al parte, confianza media, y citarlo | Tanda 3 |

`paradaMinImpresiones` = 12, `paradaMaxHoras` = 8 y `paradaAgotadoPct` = 0,9: correctos como valores de partida.

### D3 · «Desbocada» · Resuelto el texto falso; dos criterios a afinar

- **(a) un día por encima del doble.** Criterio correcto. Cambios: B6. Excepción a anotar **[supuesto]**: las campañas que
  pagan por conversión pueden pasar del doble sin ser un error; son raras en estas cuentas.
- **(b) el mes con × 1,15 desde el día 8.** Acepto el día 8 (mejor que mi día 2). Falso positivo nuevo, estrecho pero
  seguro: una campaña que **solo sirve de lunes a viernes** y agota presupuesto gasta más por día de servicio para llegar
  a su media. Con el mes empezando en lunes, a los 12 días lleva 10 de 12 en laborable: 7 × 10 ÷ (12 × 5) = **1,167**
  veces lo «permitido» → salta, sin que pase nada. Febrero y marzo de 2027 empiezan en lunes.
  **Cambio** (`:804`): la parte del mes transcurrida se cuenta en **días de servicio** del presupuesto
  (`servesOnDay` de alguna de sus campañas): `allowed = 30,4 × importe × díasDeServicioTranscurridos ÷ díasDeServicioDelMes`.
  Va al parte y con avisos apagados: **tanda 3**.
- **Cambio de presupuesto → «sin comprobar».** Aceptado: es la vía prudente que pedí. Consecuencia a saber: un cambio el
  día 2 deja (b) ciego todo el mes; lo cubre el ritmo (regla 8) una vez hecho B1.

### D6 · «Agotado» · Resuelto y prudente

3 de 7 días más confirmación: correcto, y el «sin comprobar» cuando no hay ni cuota ni horas es lo honrado.

- **Lo que hay que saber [supuesto]:** con la entrega estándar (la única desde 2019 en Búsqueda) Google reparte el
  presupuesto a lo largo del día; una campaña limitada sale en menos subastas todo el día en vez de pararse a las 14:00.
  Esta regla saltará poco. Es un falso negativo aceptado: la señal buena de «limitada por presupuesto» es la cuota perdida,
  que llega con D5 y G1 (tanda 5). No tocar ahora.
- `budgetLostShare7` (`:1517`): excluir los días con `is <= 0.1` (Google entrega «< 10 %» como 0,0999 y las elegibles
  salen infladas). Una condición. Tanda 3 o con D5.
- «Por diseño» (`:1648`): `hasTarget` es siempre `true` o `false` (`findings-store.ts`, mapa de campañas). Si la consulta
  aislada de objetivos falla y no hay valor anterior, una campaña con CPA objetivo pasaría por «sin objetivo» y el aviso
  bajaría a «para que lo sepas» **[supuesto: no he leído `mergeCampaignExtras`]**. Cambio: `hasTarget: null` cuando no se
  sabe; la condición ya exige `=== false`. Tanda 3.

### D10 · Ritmo · No resuelto tal como está: B1

La banda que se estrecha y la cifra recomendada están bien. El fallo es el nivel de la proyección (B1).

### D9 · Medición inflada · Bien armada; el umbral y el tono, a corregir

La cola superior, la forma de la suma de 7 días (`r = k·μ²/Σe²`, correcta y prudente) y el arreglo del revisor para no
resolver a ciegas están bien. Cambios: B2 (umbral con señal, tono de la alarma sola, CRM contra la suma).

| # | Hallazgo | Dónde | Cambio | Cuándo |
|---|---|---|---|---|
| D9-1 | La varianza de la suma supone días independientes; los días de una semana comparten causa (campaña, clima). La p sale algo pequeña | `:1055` | Nada ahora: el filtro de tasa lo compensa. Mirarlo en la repetición de 90 días | Tanda 3 |
| D9-2 | `mas_que_clics` compara conversiones por fecha de conversión con clics del mismo día. En un domingo con 3 clics, 4 conversiones de clics anteriores lo disparan | `:1087` | Exigir `k >= 10` clics ese día | Tanda 3 |
| D9-3 | Acción principal **nueva y legítima** (se añade WhatsApp): la prueba de la cuenta la llama «inflada» | `:1288`, `:1299` | Si alguna acción es «nueva»: título «Las conversiones se han duplicado desde que cuenta «X»: comprueba que no es el mismo contacto dos veces» | Tanda 3 |
| D9-4 | El lote de términos apaga **juez y estadística** con cualquier medición rota, también la inflada | `terms.ts:194-196`; `term-rules.ts:338` | Ver decisión M7 (apartado 3) | Tanda 3 |

### G3 · Estado de Smart Bidding · Hecho; hoy es solo texto

**[verificado]** La confianza no decide canal, urgencia ni tarea. La rebaja es, de momento, una etiqueta y una línea de
evidencia: riesgo nulo. Tres ajustes de criterio para la tanda 3 (S, `finding-rules.ts:1841-1842`, `:1887`):

1. **Quitar `ritmo_gasto` de la rebaja.** El ritmo es aritmética de gasto contra presupuesto; que la puja aprenda no lo
   hace menos cierto. Solo mencionar.
2. **Rebajar solo con «aprendiendo»**, que es lo que pedí (§G3 c). «Limitada» puede ser crónica en cuentas de 15 leads al
   mes (`LIMITED_BY_DATA`, `LIMITED_BY_INVENTORY`) y dejaría todo en «media» para siempre; «mal configurada» con gasto
   desbocado es **más** grave, no menos. Para esas dos: mencionar sin rebajar.
3. Con más de 21 días aprendiendo, tampoco rebajar: eso ya es el problema (PUJ-01).

El 50 % de los clics: aceptado. Nombres del estado en la v26: **[supuesto]**, lo dirá la sonda.

### D7 · Léxico · Resuelto

`freeIsPurchaseIntent`, `LEXICON_OFF`, `placeCounts`, `PURCHASE_INTENT` y `MIN_REAL_CONVERSION` hacen lo pedido, y bajar a
R2 lo que toca una conversión fraccionada es mejor que lo que propuse. Único cambio: B5. La migración `0094` y el examen
(12 términos, 7 críticos) están bien planteados; el texto del prompt no afirma nada falso.

### D8 · Cola larga · La idea está; tal como está apenas surte efecto: B3 y B4

La frase por fragmento «puro» con código es mejor que pedir el fragmento al juez: determinista, sin coste y comprobable.
Además de B3 y B4:

- **Exactas sueltas de la cola (ruido).** Una exacta para un término de 1 clic y 0,80 € casi nunca vuelve a aparecer; con
  B4 arreglado serán decenas de R2 «para pegar a mano» por lote. Cambio (`term-rules.ts:587`): la exacta del juez de cola
  larga solo se propone con 2 clics o más, o gasto ≥ 0,1 × CPL; el resto, a una lista plegada «ajenos de cola larga sin
  patrón (N términos, X €)». El valor de D8 está en la frase. **Tanda 6A**, tras ver el primer lote real.
- `pure()` da por buenos los términos fuera de la ventana (`:538-541`): aceptado mientras la frase sea R2.

---

## 3. Decisiones que dejaron para revisar

### Alarmas horarias y diarias

| # | Decisión | Veredicto |
|---|---|---|
| H1 | Festivos del calendario del diagnóstico, sin precarga | **Acepto la fuente, cambio la carga**: precargar nacionales y autonómicos (D4-1) antes de encender «parada» |
| H2 | Desbocada del mes desde el día 8 | **Acepto.** Añadir días de servicio (D3 b) |
| H3 | Desbocada del día: interrupción con gasto ≥ 3 × el suelo | **Cambio**: por exceso, y factor 2,1 (B6) |
| H4 | Con cambio de presupuesto, «sin comprobar» | **Acepto** |
| H5 | Agotado: cuota diaria ponderada por elegibles; sin datos, «sin comprobar» | **Acepto.** Excluir «< 10 %» |
| H6 | Parada diaria: con menos de 2 semanas no se afirma | **Acepto** |
| H7 | Causas renombradas (`desbocada3d:` → `desbocadadia:` / `desbocadames:`) | **Acepto** |
| H8 | Latido cortado a mediodía puede parecer «tarde baja» | **Acepto como pendiente**: guardar la última hora del latido de cada día (tanda 3) |

### Medición inflada y Smart Bidding

| # | Decisión | Veredicto |
|---|---|---|
| M1 | Mismo hallazgo 12 con `branch` y causa propia | **Acepto** |
| M2 | Alarma con p < 0,1 % y el doble; sospecha con p < 2 % y señal | **Cambio**: 1,5 con señal; la alarma sola, sin afirmar y en «media» (B2) |
| M3 | CRM ≥ 70 % = subida de verdad | **Acepto el 70 %; cambio la base**: contra la suma de acciones (B2) |
| M4 | Suma de 7 días con forma `k·μ²/Σe²` | **Acepto** |
| M5 | G3 rebaja desbocada, medición, llamadas y ritmo con el 50 % de los clics | **Cambio parcial**: sin ritmo, y solo «aprendiendo» (tanda 3; hoy es solo texto) |
| M6 | Escenario simulado en Reformas, tapado por el CRM caído | **Acepto** |
| M7 | El lote de términos bloquea juez y estadística también con la inflada | **Cambio**: con la inflada, la estadística sigue apagada (la tasa de la cuenta está inflada y cortaría antes de tiempo) pero el **juez sigue encendido**: contar de más nunca crea un falso «sin conversiones», solo protege de más. Separar `measurementBroken` en dos (`terms.ts:194-196` con `isInflatedMeasurement`; `term-rules.ts:338`). Tanda 3 |
| M8 | Sin auditoría Opus aparte | **Acepto**: reglas puras, sin migración; esta revisión hace de auditoría |

### Términos

| # | Decisión | Veredicto |
|---|---|---|
| T1 | Fragmento culpable con código, no con la IA | **Acepto.** Mejor que lo que pedí |
| T2 | R2 nunca con un clic, también los n-gramas | **Acepto** |
| T3 | Cola larga del juez en R2 | **Acepto.** No pasar a R1; y además no proponer las sueltas de 1 clic (tanda 6A) |
| T4 | Frase que bloquearía un término no ajeno → R2 | **Acepto** |
| T5 | Calles en el llamador, no en `placesIn` | **Acepto.** La auditoría, en 6C |
| T6 | Lista corta de topónimos ambiguos | **Acepto** |
| T7 | `FREE_IS_INTENT` sin «clase» ni «sesión» | **Acepto**, con B5 y cuatro palabras más |

---

## 4. Qué pasa a la tanda 3 (y después)

**Antes de encender cada aviso en una cuenta real (lote 3C, que ya toca `finding-rules.ts`):**

1. Festivos nacionales y autonómicos precargados (D4-1). Requisito de «parada».
2. Guarda «alguna semana de referencia también estuvo a cero» (D4-3) y límite mensual alcanzado (D4-2).
3. Desbocada del mes por días de servicio (D3 b).
4. Parada diaria con cambio propio reciente (D4-4).
5. G3: sin ritmo y solo «aprendiendo».
6. M7: el juez sigue con la medición inflada.
7. D9-2 y D9-3; `hasTarget` desconocido; cuota «< 10 %».
8. Lo que ya estaba: A2 (parada y desbocada no son «hecho» hasta calibrar) y N1 (repetición de 90 días), que es quien
   decide el 12, el 2,1, el 1,15 y el 3 de 7. **Ningún umbral de esta tanda está calibrado.**

**Sin prisa:** exactas sueltas de la cola (6A); `placesIn` de la auditoría (6C); chip de estado de puja y PUJ-01 en
planificación (G3 a y b, tanda 4B/5); `all_conversions` como evidencia; última hora del latido por día.

**Pasos del despliegue de esta tanda:**

1. Hacer B1-B6 en la rama, con sus pruebas, y pasar el revisor de código sobre ese diff.
2. `bash scripts/deploy.sh --migrate` (la `0094` es de datos y solo actúa si el prompt sigue en la v1).
3. Pasar el examen del juez v2 desde IA → Prompts: hasta entonces el juez queda apagado.
4. Comprobar que `terminosJuezGastoMin` no está guardado a 0,25 en producción.

---

## 5. Lo que no está verificado

- Que el gasto diario de la API pueda pasar de 2,0 veces el presupuesto por poco, y cuánto (B6).
- Que una campaña deje de servir en seco al llegar a 30,4 × su presupuesto (D4-2).
- La proporción de «ajeno» en los lotes de poco parecidos (B3) y el número de términos con un clic por cuenta (B4).
- Cuánto infla de verdad el recuento «todas» (B2).
- Los nombres de `bidding_strategy_system_status` en la v26.
- Qué deja `mergeCampaignExtras` cuando falla la consulta de objetivos (D6).
- No he ejecutado las pruebas ni abierto la aplicación; las cuentas de este documento están hechas a mano.
