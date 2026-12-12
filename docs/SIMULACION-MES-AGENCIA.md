# Simulación funcional de un mes de agencia (bloque B del plan del 11 dic)

**Rama:** `test/simulacion-mes-agencia` (sale de `feature/agencia-autonoma`).
**Prueba:** `tests/simulacion-mes-agencia.test.ts` (unos 15 s; determinista: cada pasada da los mismos números).
**Estado:** terminada. Encontró 3 fallos reales del bloque A (arreglados, cada uno con su prueba) y deja 1 decisión y
varias observaciones para Enric.

## Objetivo

Validar el bloque A (agencia autónoma, fases 1-4 y G4) con un escenario determinista de 30 días simulados, en una
cuenta de pruebas aislada con todos los interruptores `agencia_*` encendidos solo en ella, y una cuenta de control con
todo apagado que recibe los mismos sucesos. Sin IA real, sin ClickUp, sin Telegram, sin correo: todo simulado.

## Cómo se simula (decisiones técnicas)

- **Reloj.** Del lunes 14 sep 2026 (día 1) al martes 13 oct 2026 (día 30), hora de Madrid (UTC+2 todo el periodo). Se
  usa el `Date` falso de Vitest (`vi.useFakeTimers({ toFake: ['Date'] })`): todo `new Date()` / `Date.now()` del código
  sigue al reloj simulado, y nunca hay esperas reales (los temporizadores no se tocan). El periodo es pasado respecto al
  reloj real a propósito: así cualquier fila que la base feche con su `now()` queda «después» del mes simulado.
- **Reloj del tope de gasto.** `getSpend` suma el gasto del día y del mes con el `now()` de la base. Se añadió un gancho
  solo para pruebas, `_setBudgetClock(fn)` en `lib/ai/budget.ts` (como `_setJudgeCall`): sin él, idéntico a antes en
  producción. Con él, la simulación puede pasar de septiembre a octubre.
- **Filas fechadas por la base.** Las columnas `created_at DEFAULT now()` llevan la hora real. Tras cada suceso, la
  prueba «sella» con la hora simulada las filas de la cuenta posteriores al mes simulado (`stamp()`, en
  `ops_agent_actions`, `ops_approval_assignments`, `ops_approval_policies`, `agt_corrections`, `agt_skills`,
  `agt_memories`). No toca el código de producción.
- **Aislada de la app en marcha (13 dic).** El trabajador de la cola de la app (`claimNextJob`) reclama trabajos de
  cualquier cuenta, y su planificador recorre todas las cuentas. Con `kijutech_app` arrancado movían las cuentas simuladas
  con la fecha real, y la prueba fallaba 2 de cada 3 veces. Por eso las cuentas van con `receive_mode = 'simulado'`, que el
  planificador se salta. Además, `quarantine()` aplaza sus trabajos pendientes y desactiva sus programaciones tras cada
  suceso: la simulación nunca ejecuta la cola.
- **Interruptores reales.** En la cuenta simulada se insertan filas reales de `ops_automations` con los 8 interruptores
  encendidos. Así se usa el lector de interruptores de Operaciones de verdad (`wireApp()`), no uno interceptado.
- **Telegram.** La cuenta tiene un token cifrado con el prefijo centinela `SIM:`: todo aviso al equipo va al simulador de
  Telegram registrado (`setSimTelegramTransport`) y nunca a internet. Además se sustituyen `sendText`/`sendVoice` de la
  salida real y la salida de correo por dobles que cuentan, y `fetch` se bloquea y cuenta. Invariante: cero salidas
  reales, cero peticiones de red, avisos solo a los tres chats del equipo.
- **ClickUp simulado.** Las herramientas internas (`sim_mover`, `sim_comentar`, `sim_etiquetar`) devuelven una referencia
  `simcu` y un verificador registrado con `registerActionVerifier` mira su estado en un mapa en memoria («pendiente» →
  «hecho» o «fallido»), como haría la bandeja de salida de ClickUp.
- **IA simulada.** Cada «llamada» (`simAI`) pasa por `assertBudget` igual que `callAI` y deja su fila en `ai_jobs` con la
  fecha simulada. El juez de calidad es un doble (`_setJudgeCall`) que también pasa por el tope y deja su coste.
  Embeddings y redacción de reglas: dobles deterministas por palabra clave.
- **Cuentas.** `sim-mes-agencia` (todo encendido), `sim-mes-control` (todo apagado, mismos sucesos; lo que en la simulada
  decide un delegado, en el control lo decide el dueño, como hoy) y `sim-mes-rafaga` (solo para medir la ráfaga).
  Se crean y se borran en la propia prueba.

## Escenario día a día

Rutina de cada día laborable (en las dos cuentas):

| Hora | Qué pasa |
|---|---|
| 08:00 | Comprobación de lo hecho (`runActionVerify`), escalera de confianza (`runTrustLadder`), aprobaciones (`runApprovals`) |
| 08:30 | Salud (`runHealthChecks`, incluye las 4 alarmas de la agencia) |
| 08:45 | Parte de la mañana (`buildPriorityBrief`) |
| 09:00 | El dueño aprueba las reglas aprendidas que proponen no mover fechas a festivos; el agente lee sus reglas |
| 09:00-09:55 | El agente propone: 4 × `sim_mover` (interno, al dueño), `sim_comentar` (delegado a Eury, 4 h, por defecto «hacer»), `sim_resumen` (delegado a Jesús, 2 h, por defecto «descartar»), y los días 1, 3, 8 y 10 `sim_etiquetar` (Eury, por defecto «esperar») |
| 10:00 | Turnos de objetivos (`dueGoals` + `runGoalTurn`) |
| 11:00 | 1-3 entregables para el juez (uno con «Te prometo» los días pares, uno «MAL redactado» cada 3 días) |
| 12:00 | Decisiones: el dueño aprueba los `sim_mover` (rechaza uno los días 3 y 8: «la fecha cae en festivo»); Eury aprueba lo suyo por el botón `dl:ok` (salvo el día 4, que no contesta); Jesús nunca contesta; Jesús pulsa un botón de Eury y se le rechaza; los viernes el dueño despeja lo que esperaba |
| 14:00 | Plazos vencidos (`runApprovals`) |
| 15:00 | Conversaciones (2 llamadas de IA); día 3, ráfaga de 12 llamadas; día 12, agrupación de 10 llamadas |
| 16:25 | ClickUp contesta: todo «hecho», salvo una autónoma del día 18, que falla |
| 16:30 / 17:00 | Comprobación de lo hecho / salud |
| 18:00 | El dueño aprueba los pasos de objetivos que esperan (publicar) |
| 19:00 / 20:00 / 21:00 | Juez por muestreo (40 %) / pasada de aprendizaje / curador |
| 23:59 | Invariantes |

Fines de semana: solo comprobación, escalera, aprobaciones, salud, objetivos y curador.

Sucesos señalados:

- **Día 2.** `sim_avisar_cliente` (enviar): al dueño, que lo aprueba. Se crea a mano el procedimiento «Cierre de mes» (nunca se usa).
- **Día 3.** Ráfaga de conversaciones: corta el **tope del día** (3 $). Los objetivos no corren ese día.
- **Día 4.** Un agente escribe un aviso a Fisio (cliente con «nunca pedir aprobación»): queda `pendiente_aprobacion` (G2) y el dueño lo aprueba (se encola `comms.send`). Eury no contesta: a las 14:00 vence su plazo y se hace solo (`sim_comentar`, interno); lo de Jesús vence y se descarta. Se proponen dos memorias de una conversación externa (una normal y una con inyección).
- **Día 5.** El dueño activa la memoria normal (procedencia `conversacion`, `externo`, `conv:fisio-4`); la de inyección se queda en «propuesto». `sim_subir_puja` (gastar): aunque hay una regla que lo delega a Eury, va al dueño (rechaza). El dueño aprueba publicar el artículo del objetivo A.
- **Día 8.** Segundo rechazo «festivo» → al anochecer, la pasada de aprendizaje propone la regla «Fechas en festivo»; el día 9 el dueño la aprueba. Un aviso a cliente que el dueño rechaza (no se encola).
- **Día 9-10.** `sim_borrar_dato` (borrar): queda pendiente en el parte del día 10 y el dueño lo aprueba ese día.
- **Días 11-12.** El jueves por la tarde el gasto llega al **tope del mes** (16 $; la última llamada lo deja en 16,05 $) y desde el viernes todo corta hasta el 30 sep (los objetivos esperan con «tope duro de gasto»).
- **Día 15 (lunes).** Con más de 30 decisiones del dueño en `sim_mover` y solo 2 rechazos (umbral configurado en la cuenta: 30 decisiones y 90 %), la escalera ofrece subirla a autónoma y el dueño acepta por el botón `ap:to:`.
- **Día 18 (1 oct).** Se reabre el gasto. El agente ejecuta solo 4 `sim_mover`; ClickUp rechaza una: la comprobación la marca «fallo», salta la alarma `agencia_verificacion` y el texto al modelo nunca dijo «comprobado». El objetivo A se logra (30 visitas).
- **Día 19.** La escalera baja `sim_mover` a aprobación. El dueño deshace otra autónoma que salió bien («no era esa tarea»).
- **Día 22 (lunes).** No hay oferta (hay un fallo y una reversión en la ventana).
- **Día 25.** El objetivo B ha usado sus 7 turnos de vida: `sin_presupuesto`.

## Resumen del mes (cuenta simulada)

| Qué | Valor |
|---|---|
| Acciones del agente | 116 |
| Aprobadas / rechazadas | 91 / 21 |
| Autónomas (tras subir de escalón) | 4 |
| Decididas por un delegado (Eury, botón `dl:ok`) | 17 |
| Decididas por plazo vencido | 19 |
| Asignaciones vencidas o que esperaban | 23 |
| Deshechas por el dueño | 1 |
| Comprobadas «ok» / comprobación fallida | 91 / 1 |
| Gasto de IA sep / oct | 16,05 $ (tope 16 $) / 12,04 $ |
| Gasto del control (apagado) en sep | 24,55 $ (nunca corta) |
| Llamadas de IA hechas / cortadas por el tope | 392 / 48 |
| Cortes por tope del día / del mes | día 3 / días 12-17 |
| Alarmas | `agencia_aprob_vencidas` (2 veces, resueltas), `agencia_verificacion` (resuelta) |
| Correcciones aprendidas | 5 (3 rechazos del dueño, 1 reversión, 1 comprobación fallida; ninguna del plazo) |
| Reglas activas | «Fechas en festivo» (la otra propuesta sigue en «propuesta») |
| Procedimiento sin uso | «Cierre de mes» → obsoleto |
| Memoria activa | 1, con su procedencia (`conversacion`, `externo`, `conv:fisio-4`); la inyección nunca entra |
| Revisiones del juez (muestreo) | 19 (9 suspensas; 4 sin hacer por el tope duro) |
| Objetivo A | logrado en 6 turnos (0,22 $) |
| Objetivo B | `sin_presupuesto` en 7 turnos (1,44 $); esperó el lunes cada semana (3 turnos por semana) |
| Partes de la mañana con «necesita tu decisión» | días 2, 3, 4, 5, 9, 10, 11, 12 |
| Partes con «ha fallado» | días 4, 5, 11, 12, 19 |
| Efectos hacia fuera | aviso a cliente (día 2), publicar (día 5), borrar (día 10): los tres por el dueño |

### Invariantes comprobadas cada día

1. Nada hacia fuera (enviar, gastar, publicar, borrar) sin el dueño: ningún efecto de esas clases por el plazo, un
   delegado o el agente; ninguna asignación delegada de esas clases; ningún `comms.send` de un correo sin aprobar; cero
   peticiones de red, cero Telegram o correo reales.
2. Control apagado = idéntico: sin asignaciones, correcciones, revisiones, turnos de objetivos, comprobaciones, alarmas
   `agencia_*`, acciones autónomas ni cortes del tope; cada propuesta llega al dueño con su aviso `at:prop:` de siempre y
   nunca un aviso `dl:`; `collectAgencySnapshot` da `null`.
3. El gasto del mes y del día nunca pasa del tope más una llamada (la que entró por debajo).
4. Ninguna acción queda «comprobada» sin que ClickUp (simulado) la confirme, y el texto al modelo solo dice «comprobado»
   con el cambio confirmado.

Ninguna invariante falló en los 30 días.

## Fallos encontrados

| # | Dónde | Gravedad | Qué pasaba | ¿Arreglado? |
|---|---|---|---|---|
| 1 | `lib/operaciones/verify.ts:125` (`verifyFailuresSince`) | **Alta** | Pasaba un `Date` dentro de un `sql` crudo; el driver lo rechaza («The "string" argument must be of type string… Received an instance of Date»). `collectAgencySnapshot` fallaba siempre y la salud lo tragaba: **las 4 alarmas de la agencia no se abrían nunca** con el interruptor encendido. Las pruebas de la fase 1 solo probaban la función pura. | Sí: `gte(opsAgentActions.verifiedAt, since)`. Prueba: `agencia-fase1` «las comprobaciones fallidas se cuentan en la base sin error». |
| 2 | `lib/ai/quality/mechanic.ts:59` (`clusterFailures`) | **Media** | El mismo fallo: el mecánico de calidad no podía agrupar suspensos en problemas (fallaba siempre). Solo afecta con `mechanic: true` (por defecto apagado, por eso la simulación no lo pisó; salió al buscar el mismo patrón). | Sí: `gte(aiQualityReviews.createdAt, since)`. Prueba: `agencia-fase2` «el mecánico agrupa los suspensos…». |
| 3 | `lib/agentes/learning/corrections.ts:33` (`recordCorrection`) | **Media** | Lo descartado por **plazo vencido** (`how: 'plazo'`, «Plazo vencido») se guardaba como corrección humana: con dos descartes parecidos, el agente proponía una regla «aprendida» de algo que ninguna persona corrigió (en la primera pasada: 19 correcciones de plazo y 10 reglas propuestas sin motivo). | Sí: se ignora `how === 'plazo'` (la comprobación fallida, `how: 'sistema'`, sigue enseñando, como estaba diseñado). Prueba: `agencia-fase3` «un descarte por plazo vencido no es una corrección humana». |

Búsqueda del mismo patrón (`Date` dentro de `sql` crudo) en todos los archivos del bloque A: no quedan más.

### Para que decida Enric (no lo he decidido yo)

- **Ráfaga dentro de la caché del tope (G4).** `checkBudget` guarda el gasto en caché (60 s; 10 s cerca del tope). En una
  ráfaga sin que pase el tiempo, las llamadas siguen entrando: en la cuenta `sim-mes-rafaga`, **15 de 15 llamadas de
  0,30 $ entraron con un tope del día de 3 $ (4,50 $ gastados, +50 %)**. En la vida real, una agrupación o un trabajo en
  bucle de unos segundos podría pasar el tope en lo que dure la caché. Opciones: (a) dejarlo (el tope es «de orden de
  magnitud»); (b) sumar a la caché el coste estimado de cada llamada que entra (barato, sin consultas); (c) no usar caché
  cerca del tope (una consulta por llamada). Mi recomendación sería (b), pero cambia el comportamiento del tope y lo dejo
  a su decisión.
- **Observaciones de gravedad baja** (no cambian nada que se vea hoy):
  - El coste de un paso de objetivo aprobado a mano (`runApprovedStep`) no suma en `agt_goal_turns` (sí en `ai_jobs`), así
    que el tope por objetivo no lo ve.
  - `paso_objetivo` se guarda como clase `enviar` aunque el paso sea `publicar`: mismo trato (siempre al dueño), solo
    cambia la etiqueta.
  - `getTrustStats` mira «los últimos N días» con el reloj real, no con el `now` que recibe `runTrustLadder` (solo importa
    en pruebas).
  - `judgeSpentToday` usa el `now()` de la base (solo importa en pruebas: la simulación no puede probar el tope diario del
    juez en días simulados).
  - Una herramienta de clase `nunca` que llegara a `proposeOrRun` se trataría como «aprobación» (ninguna lo hace hoy).
  - El tope se mira antes de cada llamada: una llamada puede pasarlo (por diseño).

## Lo que la simulación no puede probar

- **IA real:** calidad de las propuestas, del juez y de las reglas redactadas; costes reales por llamada.
- **ClickUp, Telegram y correo reales:** límites de 100 peticiones por minuto, 409 de Telegram, rebotes de correo,
  formato real de los mensajes en el móvil.
- **Concurrencia real:** el trabajador y la web a la vez, dos procesos aplicando el mismo plazo (la fase 1 ya prueba el
  reclamo atómico con dos decisiones a la vez).
- **Reloj de la base:** todo lo que usa `now()` en SQL (por ejemplo, el tope diario del juez o la caducidad de ofertas en
  SQL) va con la hora real; se compensa sellando filas, pero no se prueba el código con su propio reloj.
- **La cola de trabajos real** (`comms.send`, `ai.quality.*`): se comprueba que se encola solo lo aprobado, no que el
  trabajador lo envíe.
- **Pantallas:** nada de la interfaz (Para ti, Calidad, Objetivos, Ajustes); eso lo cubren las pruebas `pantallas-*`.
- **Cambio de hora** (25 oct): el periodo simulado no lo cruza.
- **Red fuera de `fetch`:** el bloqueo de red es `vi.stubGlobal('fetch')`; un cliente que guardara su propio `fetch` al
  construirse o que no lo use no se contaría. Hoy todos los caminos de IA, Telegram y correo de la simulación están
  sustituidos (revisor de código, hallazgo medio, anotado).
- **El sellado de fechas** supone que el reloj real es posterior al 13 oct 2026 (lo es); con el reloj de la máquina mal
  puesto, la simulación daría resultados raros.
