# Revisión Fable · tanda 5 «La subasta explicada y la herramienta que aprende»

**Fecha:** 2026-11-29 · **Rama:** `feature/ads-fable-tanda5` · **Commit revisado:** `89aefdf5` (diff `e46ab8ed...HEAD`)

Solo lectura: no se ha editado nada. Durante la revisión la rama avanzó de `37b5e37d` a `89aefdf5` («Visto» en un aviso
informativo ya no cuenta como ruido); los números de línea son los de `89aefdf5`.

Cómo se ha revisado: leyendo el código y los tres documentos de sesión. **No se han ejecutado las pruebas ni la
aplicación.** Lo que depende de cómo responde Google de verdad va marcado **[sin verificar]**.

## Veredicto

**Aprobada con un cambio antes de desplegar (B1) y cinco arreglos cortos antes de la cuenta real (R1-R5).**

- D5 está bien resuelto en lo principal: se pondera por elegibles y se prefiere la cifra de Google. Le queda un sesgo en
  la cobertura (R5).
- El profesor de subasta dice lo que diría un experto en presupuesto y mercado. Falla en tres puntos: la cota (R1), el
  caso «menos del 10 %» (R2) y el orden competencia/calidad (R4).
- G7 mide bien y es prudente con el azar. Puede proponer el umbral equivocado (R3) y cuenta «Ya lo sabía» como ruido sin
  motivo (R3b).
- 5C cumple: Eury lo entiende. Quedan restos en Aprendizaje, Hallazgos y la propia sección de Visibilidad.

---

## 1. D5 · la agregación de la cuota

**Correcto:**

- `lib/ads/share.ts:124-126` y `:144`: cuota = impresiones ÷ suma de elegibles (impresiones ÷ cuota del día). Es la
  fórmula buena.
- `share.ts:127-138`: las pérdidas y la parte superior se ponderan por elegibles. Bien.
- `share.ts:170-174` (`bestShare`): la cifra de Google manda si su ventana acaba como mucho 3 días antes; una foto sin
  cuota no tapa los días. Bien.
- `share.ts:140-142`: sin impresiones o sin cobertura devuelve `null`, nunca cero. `formatShare` (`:43-48`) lo escribe
  como «Google no la da». Bien.
- `revision-views.ts` y `plan-rules.ts` usan ya el mismo ayudante: se acabaron las dos fórmulas.

**Fallo · la cobertura del 80 % mide lo que no debe (R5).** `share.ts:141` calcula la cobertura con impresiones
conseguidas. Los días «menos del 10 %» son justo los de pocas impresiones y muchas elegibles, así que casi nunca bajan la
cobertura del 80 % y la cifra sale inflada. Es el mismo sesgo que D5 venía a quitar.

Ejemplo: 20 días al 50 % (100 impresiones cada uno) y 10 días al 8 % (16 impresiones cada uno). Cobertura por
impresiones: 2.000 ÷ 2.160 = 93 %, así que da cifra: 50 %. La cuota real es 2.160 ÷ 6.000 = 36 %.

Cambio exacto en `windowShare` (`share.ts:119-142`):

- Para un día con cuota «menos del 10 %» (`r.is` válido y ≤ 0,1), acumular sus elegibles mínimas:
  `eligFloor += r.impressions / 0.0999`.
- Sustituir `const coverage = impUsed / impAll` por la cobertura en elegibles:
  `coverage = elig / (elig + eligFloor + eligNull)`, donde `eligNull` son los días sin cuota estimados con la cuota media
  (`impNull × elig ÷ impUsed`).
- Con el ejemplo: 4.000 ÷ (4.000 + 1.602) = 71 % → sin cifra. Correcto.
- Mejora opcional: en vez de `null`, devolver la cuota como techo («como mucho el 39 %») usando las elegibles mínimas.

El mismo sesgo está en `lib/ads/finding-rules.ts:1850-1865` (`budgetLostShare7`): `findings-store.ts` pasa «menos del
10 %» como `null`, el día se excluye y la pérdida de 7 días sale más baja justo en la campaña más limitada. Cambio:
conservar el valor crudo y pesar ese día con `impresiones ÷ 0,0999` (peso mínimo: la pérdida resultante es un suelo, que
es lo que la regla necesita para confirmar).

**Menores:**

- `share.ts:24-28`: en Google, el suelo 0,0999 es de las cuotas (cuota, parte superior, arriba del todo, clics) y el
  techo 0,9001 es de las pérdidas **[sin verificar con una respuesta real]**. `isShareCeil(w.is)` (`:196`, `:210`) y
  `isShareFloor(w.budgetLost)` (`:196`) no se darán nunca. No rompe nada; simplificar tras la sonda del día 0.
- `share.ts:198-201` (`shareBar`): con `budgetLost` a `null` pinta 0 de presupuesto y manda todo al ranking. Cambio:
  si `w.budgetLost === null`, `approx: true` y la frase sin reparto («no sabemos cuánto es por presupuesto»).
- `share.ts:245-253` (`shareTrend`): las medias de 2 y 6 semanas se ponderan por impresiones conseguidas. Es el sesgo de
  D5 en pequeño. Cambio: calcularlas con `windowShare` sobre los 14 y los 42 días.
- `share.ts:177-188` (`combineShares`): las campañas con «menos del 10 %» no entran en la cifra de la cuenta y nadie lo
  dice. Cambio en `share-views.ts:147`: añadir a la frase «(N de M campañas de Búsqueda)».

## 2. El profesor de subasta

**La cota (R1).** `share.ts:288` usa perdido por presupuesto ÷ cuota (X ÷ S). Mi revisión decía X ÷ (1 − X). Las dos son
ciertas, pero responden a preguntas distintas:

| Fórmula | Qué supone | Con S = 20 %, X = 30 %, ranking 50 % |
|---|---|---|
| X ÷ S | Se ganan todas las búsquedas recuperadas | +150 % |
| X ÷ (1 − X) | Las recuperadas se ganan como las de ahora | +43 % |

Con más presupuesto la campaña entra en más subastas, pero sigue perdiendo por ranking la misma parte. X ÷ S solo se
alcanza si además mejora el ranking. Los desarrolladores tienen razón en que X ÷ S es el techo matemático; no la tienen en
que sea «la cota del oficio». Enseñar +150 % cuando lo esperable es +43 % es el argumento comercial inflado que D12
quería evitar. Sin pérdida por ranking las dos coinciden. Cómo reparte Google los casos en que faltan las dos cosas:
**[sin verificar]**.

Cambio exacto:

- `share.ts:288`: `const up = w.budgetLost / (1 - w.budgetLost)` (con `budgetLost < 1`).
- `share.ts:270` y `:279-282`: el comentario pasa a «si las búsquedas recuperadas se ganan como las de ahora».
- `share.ts:421` y `plan-rules.ts` (`budgetBound`, texto «Como mucho, +N % de impresiones»): mismo número nuevo.
- Opcional: guardar X ÷ S como `ceilingImpressionsUp` y enseñarlo solo en «Todas las cifras»
  (`visibility-section.tsx:125`) como «techo teórico».
- `tests/ads-cuota.test.ts`: actualizar las cifras esperadas.

**«Menos del 10 %» se queda sin acción (R2).** `share.ts:286-287`: con cuota «menos del 10 %», `budgetHeadroom` devuelve
`null` y la lectura «presupuesto» sale con `action: null` (`:418-425`). Además `share-views.ts:145` ordena primero las
que tienen acción: la campaña más ahogada queda la última y sin recomendación.

Cambio: en `share.ts:418`, si `head === null` y `isShareFloor(w.is)`, devolver una acción sin cifra:

- qué: «El presupuesto es muy pequeño para todo lo que cubre la campaña. Antes de pedir más, reducir lo que cubre (menos
  palabras, menos zona u horario) hasta que salga en al menos 3 de cada 10»;
- coste: «No se puede acotar: Google solo dice "menos del 10 %"»;
- confianza: baja.

**Diagnósticos, uno a uno:**

- **Presupuesto** (`share.ts:398-428`): las tres variantes (por diseño, lead caro, argumento) son correctas. «No subir si
  el CPL ya pasa del máximo» es exactamente el criterio. Falta la palanca gratis: con objetivo de CPA y limitada por
  presupuesto, apretar el objetivo consigue leads más baratos con el mismo dinero. Cambio en `:420`: si
  `x.hasTarget === true`, añadir «Alternativa sin coste: bajar el objetivo de CPA un 10 %».
- **Presupuesto sin CPL máximo** (`share.ts:417`): dice «es un argumento para pedir más presupuesto» sin tener con qué
  comparar. Cambio: si `x.cplMax === null`, `confidence: 'baja'` y el texto pasa a «antes de pedirlo, fija el CPL máximo
  en el acuerdo».
- **Competencia antes que calidad (R4)** (`share.ts:431` y `:437-439`): ranking que sube, clic más caro y menos veces
  arriba es también la firma de una bajada de calidad. Hoy gana «competencia» y recomienda pagar más. Cambio: mover el
  cálculo de `qDrop` (`:437`) encima de `:431` y añadir `&& !qDrop` a la condición de competencia.
- **Competencia, causa propia:** la misma firma sale si la agencia bajó el objetivo o las pujas. Cambio en `:435`
  (`what`): empezar por «Comprueba antes que no se cambió el objetivo ni las pujas en estas 2 semanas». A la tanda 6:
  leerlo del historial de cambios.
- **Mercado** (`share.ts:440-441`): la lógica es buena, pero las elegibles también bajan si se pausan palabras o se añaden
  negativas. «Baja la demanda, no la cuenta» con confianza alta es demasiado. Cambio: `confidence: lower(conf)` y añadir
  al texto «si no se pausaron palabras ni se añadieron negativas en esas semanas».
- **Ranking normal con objetivo** (`share.ts:442-443`): correcto hasta 7 de cada 10. Hoy también dice «normal» con 9 de
  cada 10. Cambio: `rl <= 0.7` en la condición y, por encima, una lectura nueva «El objetivo es demasiado exigente: la
  campaña casi no entra».
- **Umbrales fijos** (`share.ts:333-347`): 10 % de presupuesto, +8 puntos de ranking, +10 % de CPC, −5 puntos arriba,
  −20 % de impresiones. Son razonables como criterio de partida y está bien que no estén en el panel. Con pocas
  impresiones, +8 puntos en 2 semanas es azar: exigir al menos 300 impresiones en las 2 semanas para `rankUp` (`:430`).
- **Campañas de marca:** el árbol las trata igual. En marca, perder por presupuesto es urgente y perder 4 de cada 10 por
  ranking no es normal. A la tanda 6.

**Textos:**

- `share.ts:74`, `:213` y `visibility-section.tsx:28`, `:54`: «otro anunciante quedó por delante». La pérdida por ranking
  también ocurre sin competidor (puja o calidad insuficientes). Cambio: «el anuncio no tuvo fuerza suficiente (puja o
  calidad)»; en la barra, «Por ranking».
- `visibility-section.tsx:29`: «Parte superior: de las veces que salió, cuántas lo hizo arriba». La consulta trae
  `search_top_impression_share` (`queries.ts:241`, `:313`), que es otra cosa: de las búsquedas en las que podía salir
  arriba, en cuántas salió arriba. Cambiar el texto a esa definición.

## 3. G7 · avisos útiles

**Clases de respuesta:**

- «Crear tarea» y «Esperando al cliente» como útiles: **de acuerdo.** El aviso era real y había algo que hacer.
- «El cliente lo quiere así» neutral: **de acuerdo.**
- «Visto» en un aviso informativo como neutral (`usefulness.ts:55`): **de acuerdo**, ya arreglado en `89aefdf5`.
- **«Ya lo sabía» como ruido (`usefulness.ts:40`): en desacuerdo (R3b).** Su propio texto de ayuda dice «No hace falta
  hacer nada ahora. Se guarda y no vuelve a salir en 7 días» (`hoy-cartera.ts:148`): es un acuse, no «este aviso sobraba».
  Y subir un umbral no cura un aviso redundante. Cambio: `ya_lo_sabia: 'criterio'` siempre; si en una regla pasa de la
  mitad de las respuestas, enseñar «Llega cuando ya se sabe: mira si llega tarde o avisa de cambios propios», sin
  propuesta.
- Sin respuesta: bien que no cuente, pero es la señal más clara de cansancio. Ya se enseña; a la tanda 6, avisar si una
  regla pasa del 50 % sin respuesta.

**Cortes:**

- Wilson al 95 %: **correcto** y prudente. En la práctica «ruidosa» exige 0 de 5, 1 de 6-7 o 2 de 8-10.
- Mínimo de 5: justo. 0 de 5 pueden ser una persona, una cuenta y una mala semana. Cambio en `usefulness.ts:227`:
  proponer solo si además el ruido viene de 2 cuentas o más.
- 60 % para todas: **no para las críticas.** En `medicion_rota`, `lead_no_llega`, `llamadas`,
  `campana_parada_desbocada` y `rechazo_con_gasto`, un aviso perdido cuesta mucho más que uno de sobra. Cambio: objetivo
  por regla (`USEFUL_TARGET` → 0,4 en esas cinco, 0,6 en el resto).
- Paso de α ÷ 10 (`usefulness.ts:107-109`): demasiado grande. Con un modelo de Poisson, pasar de 0,01 a 0,001 alarga un
  50 % los días de silencio antes de avisar (el modelo real, con dispersión, algo más). Cambio: `v / 3` (un 24 % más) y
  que el texto lo diga en días («tardaría unos N días más en una cuenta de 1 lead al día»).

**La propuesta puede mover el umbral equivocado (R3).** `usefulness.ts:103-113` da un umbral por tipo de hallazgo, pero
un tipo agrupa varias reglas con umbrales distintos:

- `campana_parada_desbocada`: parada, desbocada, gasto del día y del mes (`finding-rules.ts:735`, `:801`, `:869`,
  `:926`). La propuesta siempre mueve `caidaPct`.
- `ritmo_gasto`: ritmo y presupuesto agotado (`finding-rules.ts:1910`, `:2009`). Siempre mueve `ritmoBanda`.
- `medicion_rota`: racha a cero, etiqueta e inflada (`:1355`, `:1469`, `:1575`). Siempre mueve `medicionAlfa`.

Si el ruido viene de «desbocada», se propone callar «parada». Cambio: en `loadFacts` (`usefulness.ts:256-279`) leer
también `causeKey` y guardar su prefijo en el hecho; en `:227`, proponer solo si al menos el 80 % del ruido es de la
sub-regla que gobierna ese umbral; si no, `noProposal`: «El ruido viene de "desbocada": su umbral se cambia a mano en
Ajustes».

**¿Un paso para toda la agencia?** Sí, como primera versión: por cuenta nunca habría 5 respuestas. Dos condiciones:

- Cuando el ruido se concentra en una cuenta (`usefulness.ts:226`), hoy se avisa pero se propone igual. Cambio: con
  concentración, no hay propuesta; el texto pasa a «responde "El cliente lo quiere así" o "Falsa alarma" en esa cuenta».
- Antes de aprobar hay que ver qué se pierde. Falta la mitad que protege: repetir los 90 días con el umbral nuevo y
  enseñar «con este umbral habrías perdido M de los N avisos útiles». `replay.ts` ya sabe hacerlo. Es lo más valioso de
  la tanda 6.

**Bloqueante B1 · en modo simulado, aprobar mueve los umbrales reales.** `usefulness.ts:313` calcula la tasa con las
cuentas simuladas y `:377` guarda el umbral en los ajustes de la agencia, que son los mismos que usará la cuenta real.
El documento de sesión pide probar justo eso («Cambiar a X»). Cambio en `decideThresholdProposal` (`usefulness.ts:~357`):
si `view.simulated` y `decision === 'aprobada'`, lanzar `UsefulnessError('En modo simulado la propuesta se ve, pero no
cambia el umbral: las respuestas son de prueba.')`; en `usefulness-view.tsx:138`, ocultar «Cambiar a X» con
`view.simulated`.

**Menores:**

- Las marcas de la calibración entran en la tasa: bien. Un mismo episodio puede contar dos veces (respuesta y marca).
  A la tanda 6: deduplicar por regla, cuenta y día.
- Solo se propone callar. A la larga los umbrales solo suben. La otra dirección depende de los casos de oro (pendiente).

## 4. 5C · glosario y textos

Eury lo entiende: «hallazgo», «aviso», «tarea propuesta», «sin datos» frente a «no comprobado», «Falsa alarma» y «Crear
tarea» son las palabras correctas. El formato español y la tendencia en cifras absolutas están bien resueltos.

Queda:

| Dónde | Qué | Cambio |
|---|---|---|
| `aprendizaje/usefulness-view.tsx:56-57` | Nombres antiguos: «Hecho», «Lo hago yo», «Encargar», «No es un problema» | Usar `RESPONSE_HISTORY` del glosario; quitar «Ya lo sabía» del ruido (R3b) |
| `aprendizaje/usefulness-view.tsx:121` y `usefulness.ts:137` | «Medición: umbral α… de 0,01 a 0,001» | Frase llana: «Esperar más días de silencio antes de avisar» + el valor en «Detalles técnicos» |
| `hallazgos/page.tsx:71` | «(APR-07)» a la vista | Quitar |
| `hallazgos/page.tsx:164` | «(GOO-04)» y «(DIA-07)» | Quitar |
| `aprendizaje/page.tsx:172` | «(AGE-01…)» y «(13.2)» | Quitar |
| `visibility-section.tsx:10-19` | Copias locales de `money` y `day` («1500 €») | Usar `lib/ads/format.ts` |
| `visibility-section.tsx:25-31` | Glosario local | Pasar los cinco términos a `GLOSSARY` |
| `visibility-section.tsx:125` | «Cota:» | «Como mucho:» |
| `share.ts:369-370` | «+8 puntos» | «8 búsquedas más de cada 100» |
| `finding-rules.ts:2377-2386` | Copia de los textos de respuesta | Apuntar a `RESPONSE_HISTORY` |

«Cupo», «sonda» y «latido» solo salen en Ajustes (administración): aceptable.

## 5. Decisiones que dejaron para revisar

| Decisión | Opinión |
|---|---|
| Cota = pérdida ÷ cuota | Cambiar a X ÷ (1 − X) (R1) |
| Foto de Google a las 13:00, un intento al día | De acuerdo. Si la cuota de ayer llega incompleta **[sin verificar]**, pasar la ventana a anteayer |
| Dos consultas (principal y extra) | De acuerdo |
| «Por diseño» solo con maximizar conversiones | De acuerdo |
| CPL máximo: última revisión y, si no, el acuerdo | De acuerdo; decir en pantalla de dónde sale |
| Umbrales del árbol fijos en código | De acuerdo hasta la repetición de 90 días |
| Cortes 5, 60 % y Wilson | Wilson sí; 60 % por regla; exigir 2 cuentas (§3) |
| Marcas de calibración en la tasa | De acuerdo; deduplicar después |
| Un umbral por regla | No: por sub-regla (R3) |
| Propuesta global | De acuerdo, sin propuesta si hay concentración |
| Reinicio tras decidir | De acuerdo |
| «Visto» con la clave `ya_lo_sabia` | Vale con la marca `fyi`; mejor aún si «Ya lo sabía» es neutral siempre (R3b) |
| D11 «autor desconocido» | De acuerdo: es más honesto que «Google» |
| D13 socios insignificantes (medio CPL máximo) | De acuerdo |
| Orden de migraciones 0096 → 0097 | Comprobado en `_journal.json`: 0096 va antes. Desplegar las dos juntas |

## 6. Qué bloquea y qué va a la tanda 6

**Bloquea desplegar (1):**

- **B1** · En modo simulado, aprobar una propuesta mueve los umbrales reales (`usefulness.ts:313`, `:377`).

**Antes de la cuenta real (primer lote de la tanda 6, «6.0 · cierre de la tanda 5»):**

- **R1** · Cota X ÷ (1 − X) (`share.ts:288`).
- **R2** · Acción para «menos del 10 %» (`share.ts:418`).
- **R3** · Propuesta por sub-regla (`usefulness.ts:103-113`, `:227`) y **R3b** «Ya lo sabía» neutral (`:40`).
- **R4** · Calidad antes que competencia (`share.ts:431-439`).
- **R5** · Cobertura en elegibles (`share.ts:141`; `finding-rules.ts:1850-1865`).
- Los cambios de texto de §2 y §4, el objetivo por regla y el paso de α ÷ 3.

No bloquean el despliegue porque hoy todo es simulado y los avisos están apagados: nadie decide con esas cifras todavía.

**Tanda 6 propuesta:**

1. **6.0 · Cierre de la tanda 5:** la lista de arriba. Corto.
2. **6.1 · «Qué habrías perdido»:** vista previa de cada propuesta de umbral con la repetición de 90 días. Y la otra
   mitad de G7: casos de oro para lo que no se avisó.
3. **6.2 · Subasta, segunda vuelta:** marca aparte, cambios propios antes de culpar a la competencia, presupuestos
   compartidos, «Sale en» en Cartera.
4. **6A, 6B y 6C del plan** (Términos y Leads; Ajustes, acuerdo y mes; Auditoría y carga), sin cambios.
5. **6.3 · Ensayo del día 0:** la sonda contra una cuenta real y la lista de comprobación del plan (§4), con lo que solo
   Google puede confirmar: 0,0999 y 0,9001, los tres campos de `campaign_share_extra`, qué devuelve `user_email`.

## 7. Veredicto final · «la mejor herramienta» para el día de la cuenta real

Aviso: aquí solo se ha revisado el diff de la tanda 5. Lo de las tandas 1-4 sale de mis revisiones anteriores y de los
documentos de sesión, no de una auditoría nueva.

Con las tandas 1-5 la herramienta hace algo que no hace ninguna de las que conozco para una agencia pequeña: explica la
subasta en el idioma de la gestora, con acción, coste y confianza; dice «no lo sé» en vez de inventar un cero; y mide su
propio ruido con una persona que aprueba. **Para leer cuentas reales en sombra, está lista tras B1.**

Para merecer «la mejor» el día en que Eury decida con ella, le falta:

1. **R1-R5.** Son los cinco puntos en que hoy puede dar un consejo peor que el de un experto.
2. **Que los avisos le lleguen a Eury.** A4, A5 y su ficha siguen esperando a Enric. Sin eso, no le ahorra horas.
3. **La otra mitad de G7.** Hoy solo sabe callarse; no sabe qué se le escapó.
4. **Lo que solo confirma Google:** el token, los valores especiales de la cuota y los campos nuevos. Nada de la cuota
   está probado contra una respuesta real.
5. **Fuera del código:** la copia de seguridad externa y el lead de prueba de extremo a extremo (decisiones de Enric).

Mi recomendación: desplegar la tanda 5 con B1, hacer 6.0 y 6.1 durante las dos semanas de sombra, y no encender avisos
hasta que R3 y la vista previa «qué habrías perdido» estén hechas.
