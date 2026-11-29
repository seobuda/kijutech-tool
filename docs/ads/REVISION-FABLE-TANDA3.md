# Google Ads · Revisión de la tanda 3 «Que no falle ni calle» (3A, 3B, 3C, 3D) · 29 nov 2026

**Qué es:** revisión de experto de la tanda 3 integrada en `feature/ads-fable-tanda3` (`git diff 8c1b4001...HEAD`, 64
archivos). Continúa `PLAN-HASTA-CUENTA-REAL.md` y `REVISION-FABLE-TANDA2.md`. Solo lectura: no se ha tocado código.

**Convención:** **[verificado]** = leído en el código de la rama; **[supuesto]** = conocimiento de la plataforma o
inferencia sin comprobar. Rutas relativas al worktree `ads-tanda3`. Esfuerzo S (menos de medio día), M (uno a tres días).

**Qué se leyó.** Enteros: los cuatro documentos de sesión, los cuatro apartados nuevos del diseño técnico,
`lib/ads/quota.ts`, `register.ts`, `health.ts`, `alerts.ts`, `replay.ts`, `tag-check.ts`. A trozos: `sync.ts` (todo salvo
las primeras 20 líneas), `client.ts`, `store.ts` (cupo y cuentas), `compat.ts` (sonda), `avisos-rules.ts` (lo añadido),
`findings.ts` (causa común), `finding-rules.ts` (reglas 1, 4, 15 y N2), `terms.ts` (M7), `festivos-es.ts` (solo diciembre
a abril). **No leídos:** las pantallas, `avisos-tasks.ts`, `decisions.ts`, `landing.ts`, `revision*.ts`, las pruebas (salvo
una) y `festivos-es.ts` entero. **No he ejecutado las pruebas ni abierto la aplicación.**

---

## 0. Veredicto

1. **La tanda hace lo que pedía el plan.** Los tres riesgos graves del plan están cerrados en lo estructural: el cupo
   tiene clases y reserva para la mañana, la herramienta ya no calla (parte fijo del dueño, técnico en sombra) y existe la
   repetición de 90 días. No hay que rehacer nada.
2. **Listo para conectar la primera cuenta real (2 cuentas, en sombra): sí, con cambios.** Cuatro bloqueantes pequeños
   (B1-B4, medio día en total). Ninguno es de arquitectura: tres son del tipo «calla o tranquiliza de más» y uno hace que
   la calibración cuente interrupciones de menos.
3. **Nada de lo encontrado puede dañar una cuenta ni molestar a nadie en sombra**: avisos, escrituras y tareas siguen
   apagados y el cupo de 2 cuentas (unas 300-400 operaciones el primer día) queda lejos de 2.500.
4. **Antes de encender avisos (día 5 en adelante) hay nueve cambios más** (E1-E9). Dos afectan a lo que hoy se clasifica
   como «hecho» y saldría urgente con tarea automática.
5. Los criterios numéricos por los que se pregunta: acepto 60/85/100, las tres pasadas, las 300 operaciones y el umbral
   de causa común; cambio los límites de «ruidosa» y el retraso de N2 para las subidas (§2).

---

## 1. Bloqueantes para conectar (B1-B4)

### B1 · 3C · La repetición no cuenta la interrupción de un hallazgo que empieza en el parte y escala

**[verificado]** `lib/ads/replay.ts:178` y `:201`: `alive` guarda solo el tipo, y `if (alive.has(d.causeKey)) continue;`
salta todo hallazgo ya vivo. En la regla 12 la sospecha (parte) y la alarma (interrupción) comparten causa
(`finding-rules.ts:1337`, `:1348`: `medicion:<cuenta>:<acción>` con `level` distinto). En la vida real un hallazgo que
pasa de parte a interrupción sí interrumpe: `touch` (`findings.ts:131-146`) le cambia el canal sin tocar
`notify_state`, y `pendingInterruptions` (`findings-store.ts:203`) lo recoge porque sigue vacío.

**Daño:** el camino más habitual de la medición rota (sospecha el día 2, alarma el día 5) se cuenta como «1 del parte, 0
interrupciones». La cifra «interrupciones por cuenta y mes» sale por debajo de la real justo en las reglas que escalan
(12, 5 y 7), y el veredicto «lista para encender» es optimista. Es la cifra del punto 16 de la lista del día.

**Cambio exacto** (`replay.ts`, S):
- `:178` → `const alive = new Map<string, { kind: FindingKind; channel: Channel }>();`
- `:201` → si ya está vivo y `alive.get(d.causeKey).channel === 'parte' && d.channel === 'interrupcion'`: sumar
  `t.interrupciones++`, `t.levels[levelOf(d)]++`, guardar el ejemplo y actualizar el canal; **sin** sumar `episodes`.
- Ajustar las dos lecturas de `alive` de más abajo (`for (const [cause, kind] of [...alive])`).
- Prueba: sospecha el día 1 y alarma el día 4 de la misma causa → `episodes` 1, `parte` 1, `interrupciones` 1.

### B2 · 3B · Con 2 cuentas, «todas ciegas» no es crítico; y el error de credencial se reconoce mal

**[verificado]** `lib/ads/health.ts:106`: `halfBlind = s.total >= 4 && …`. La guarda del revisor (una sola cuenta sin
comprobar no es media cartera) deja fuera el caso de la fase que empieza: **2 de 2 cuentas sin comprobar es «aviso»
silencioso**, salvo que caiga la MCC.

**[verificado]** `lib/ads/avisos-rules.ts:394`: `isCredentialError` busca `AUTHENTICATION_ERROR` y
`AUTHORIZATION_ERROR` en mayúsculas. Lo que se guarda en `last_error` es el mensaje con `[clave.valor]` de la respuesta
JSON (`client.ts:47`, `:118`), y las claves vienen en minúscula inicial: `authenticationError.OAUTH_TOKEN_REVOKED`,
`authenticationError.NOT_ADS_USER`, `authenticationError.CUSTOMER_NOT_FOUND`. **[supuesto]** Esa es la forma de la API
REST; la prueba (`tests/ads-avisos-llegan.test.ts:156-157`) solo cubre `UNAUTHENTICATED` e `invalid_grant`. Esas familias
no se reconocen: R6c no salta.

**[verificado]** `health.ts:138-141`: cualquier fuente de cualquier cuenta con `PERMISSION_DENIED` da «crítico» con el
texto «afecta a todas las cuentas». `USER_PERMISSION_DENIED` en **una** cuenta es lo que pasa cuando un cliente se
desvincula de la MCC: rutina en una agencia, no una clave caída. Además `rediscoverOnCredentialError` (`:151`) encola
«descubrir» cada hora mientras esa cuenta siga seguida.

**Cambio exacto** (S):
- `health.ts:106` → `const blind = s.accounts.filter((a) => a.problems.some((p) => p.health !== 'sin_datos')).length;`
  `const halfBlind = blind >= Math.ceil(s.total / 2) && (s.total >= 4 || (s.total >= 2 && blind === s.total));`
  (lo de `sin_datos` evita el crítico mientras una cuenta recién seguida arranca).
- `avisos-rules.ts:394` → añadir `authenticationError\.|oauth\.` a la expresión y quitar las dos variantes en mayúsculas
  que no existen. Probar con `[authenticationError.NOT_ADS_USER]`.
- `health.ts:138-141` → credencial «global» solo si falla la fuente de la MCC con ese error, o si lo tienen la mitad o
  más de las cuentas (mínimo 2). Una sola cuenta con permiso denegado: detalle «la cuenta X ya no es accesible desde la
  MCC (¿desvinculada?)», estado «aviso».
- `health.ts:151` → la misma condición antes de encolar «descubrir».

### B3 · 3B · La línea fija del parte dice «cupo al 0 %» siempre y «comprobadas» aunque falle la pasada de las 06:30

**[verificado]** `health.ts:61` y `:190`: el cupo de la línea es el de `pacificDay(now)`. El parte del dueño sale al
empezar el horario de avisos, las 09:00 de Madrid (`alerts.ts:369`), que es justo cuando empieza el día del Pacífico. La
línea dirá «cupo al 0 %» o «al 1 %» todos los días. La cifra útil es la del día de cupo que acaba de cerrar.

**[verificado]** `sync.ts:487` y `rules.ts:204`: «métricas» se da por atrasada a las 16 h. Si la pasada de las 06:30 se
aplaza por cupo o no se encola, a las 09:00 la fuente tiene 14 h y sigue «sana»: la línea dice «Comprobadas 25 de 25».
La segunda parte («datos completos hasta ayer en 0 de 25») sí lo delata, pero la primera tranquiliza en falso.

**[verificado]** `alerts.ts:404`: si `parteStatusLine` falla, el parte sale **sin** línea de estado y sin decirlo.
`alerts.ts:371-373`: si el dueño pone su parte en «Nada» (`avisos-rules.ts:9`), no sale ningún parte y R6a queda anulado
en silencio.

**Cambio exacto** (S):
- `health.ts:190` → cupo de ayer: `getUsage(tenantId, pacificDay(new Date(now.getTime() - 3 * 3_600_000)))` y texto
  «cupo de ayer al N %»; si `by_kind.aplazadas` tiene `latido`, `metricas` o `cambios`, añadir «· N de vigilancia
  aplazadas por cupo».
- `health.ts:185-190` → `checked` = cuentas con fuentes sanas **y** el día de ayer completo.
- `alerts.ts:404` → `.catch(() => 'No se pudo calcular el estado de la herramienta: mira Salud.')`.
- `alerts.ts:372` → para `target === 'dueno'`, si los dos canales están apagados, Telegram.

### B4 · 3B · La regla 15 solo se evalúa cuando termina una descarga: si no se encola nada, no salta

**[verificado]** `register.ts:59-65`: `ads.evaluar` se encola en el `finally` de métricas, latido, señales y páginas.
`register.ts:172`: cada hora solo se evalúa la MCC (`evaluateAgency`, `findings.ts:248`). Si los procesos de una cuenta
quedan pausados o dejan de encolarse, nadie evalúa esa cuenta: «nuestra fuente sin datos» no se abre y el aviso técnico
de R6b no llega. Lo ve Salud (como «aviso» silencioso hasta B2) y el parte del día siguiente.

Es además la forma natural de hacer la prueba 17 de la lista («cortar la descarga 3 horas a propósito»): pausando los
procesos, la prueba no daría el aviso.

**Cambio exacto** (`register.ts:172`, S): tras `evaluateAgency`, para cada cuenta seguida del modo actual, encolar
`ads.evaluar` con la clave que ya usa (`${ADS_JOB.evaluar}:${accountId}`, sin red ni cupo). Mejor: una función
`evaluateSourceHealth(tenantId)` en `findings.ts` que pase solo la regla 15 de cada cuenta **dentro del planificador**,
para que no dependa de que el trabajador esté vivo.

---

## 2. Lote por lote

### 3A · Cupo y descarga

| Punto | Veredicto | Nota |
|---|---|---|
| R1 clases, tipo por clave, `by_kind` | **Resuelto** | `admitUsage` atómico en una sentencia (`store.ts:75-95`) |
| R1.4 tres pasadas | **Resuelto** | `quota.ts:269-289`, `register.ts:186-194` |
| R2 cuentas sin seguir, dos fases, ventana | **Resuelto** | `store.ts:150-172`, `sync.ts:473-474`, `quota.ts:252-266` |
| R3 tiempo por petición | **Resuelto** | `client.ts:78-81` en token, consulta y escritura |
| R5 repaso | **Resuelto** | `sync.ts:501-533`; mide cuánto cambió, como pedí |
| R7 respaldo mínimo | **Resuelto** | `sync.ts:127-145`; null y no 0 |
| R8 rechazos que no cuentan | **Resuelto** | Mismo `admitUsage` |
| N4 sonda como trabajo | **Resuelto a medias** | Falta poder elegir la segunda cuenta (P1-1) |

**Los techos 60 %, 85 % y 100 %: acepto.** Con 25 cuentas y el régimen estimado de 67 (vigilancia 36, diaria 31):
- Reserva de la mañana = 15 % de 2.500 = 375. De 06:30 a 09:00 hacen falta unas 25 × (5 de métricas + 1 o 2 de cambios +
  2 latidos) ≈ 215. Cabe con margen.
- El 60 % de fondo hace que lo aplazable solo corra en la primera parte del día de cupo (desde las 09:00), cuando el
  total es bajo. Es lo que se quería.
- Consecuencia a saber: con 25 cuentas el total pasa del 60 % hacia las 20:00. Un «Repetir» de auditoría a esa hora se
  aplaza al día siguiente. El mensaje lo dice (`quota.ts:124`). Correcto.

**Las tres pasadas (06:30, 13:00, 19:00): acepto.** **[supuesto]** Los datos de ayer están casi completos a las 06:30 y
las conversiones tardías las recoge la de las 13:00 y el repaso. El hueco de la noche (11,5 h) no importa: nadie mira.

**Histórico en dos fases con 300 al día: acepto el 300.** 37 meses son 33 operaciones de histórico antiguo por cuenta;
25 cuentas, 825: tres días. Un ajuste:

- **P2 · `quota.ts:117`: `RECENT_HISTORY_DAYS` de 180 a 270.** La repetición necesita 90 días más 130 de base = 220
  (`replay.ts:107`, `:298`). Con 180 (dos tramos, 190 días), los días 190-220 van por «fondo». El trabajo del histórico
  agota los 11 tramos de una cuenta antes de pasar a la siguiente (`register.ts:118-122`), así que con 25 cuentas las 9
  primeras se llevan las 300 y las otras 16 esperan uno o dos días a su tercer tramo. Con 270 cuesta 3 operaciones más
  por cuenta (75 en total) y la repetición sale completa el primer día. Actualizar `FIRST_DAY_EXTRA` (`:170`) a 9.

**Lo que falta en R1:**

- **P1-2 · «Descargar ahora» gasta de la clase vigilancia.** **[verificado]** `actions.ts:130` → `sync.ts:305-312`:
  encola estructura, métricas, cambios y latido de todas las cuentas sin clase; métricas, cambios y latido caen en
  «vigilancia» (`quota.ts:65-67`), que no tiene techo propio. Con 25 cuentas son 525 operaciones por pulsación, 175 de
  vigilancia. Tres pulsaciones por la tarde se comen la reserva de la mañana. Lo que pide una persona no debe gastar de
  la reserva (es el criterio que ya se aplicó a «Repetir»).
  **Cambio:** `enqueueAccountSyncs(…, tag)` con `payload: { accountId, manual: tag === 'ahora' }` y, en los trabajos de
  `register.ts:66`, `:73` y `:103`, `quota: p.manual ? { cls: 'diaria' } : undefined`. S. Antes de pasar de 7 cuentas.
- **P1-3 · Una operación de vigilancia aplazada debe ser «crítico» en Salud.** **[verificado]** `health.ts:125` solo
  mira el total (80 % aviso, 100 % crítico). El fallo que R1 existe para evitar es otro: que se aplace un latido o unas
  métricas. Ya se guarda (`by_kind.aplazadas`). **Cambio:** si `aplazadas.latido + aplazadas.metricas +
  aplazadas.cambios > 0` hoy, comprobación `ads-cupo` en «crítico» con el número. S. Los desarrolladores lo dejaron como
  pendiente; lo subo a P1.
- **P1-1 · La sonda no se puede pasar contra las dos cuentas elegidas antes de seguirlas.** **[verificado]**
  `compat.ts:296-311`: la segunda cuenta sale solo del gasto guardado (`spendByChannel`); la pantalla tiene un único
  selector (`compat-view.tsx:26`, `:51`). El día 0 no hay gasto guardado: la sonda automática de «descubrir»
  (`compat.ts:318-324`) corre contra la primera cuenta activa por orden alfabético (`usable[0]`), gasta 65 operaciones,
  queda «completa» y casi todo saldrá «pasa, sin filas». El paso 3 de la lista (sonda contra las dos cuentas **antes** de
  seguirlas) no se puede hacer tal como está escrito.
  No bloquea: la validez de los campos la comprueba Google con cualquier cuenta, así que «críticas al 100 %» sí se sabe.
  **Cambio:** segundo selector en `compat-view.tsx` y `payload.secondAccountId` hasta `pickProbeAccounts`. Sin eso, el
  día 0 se sigue este orden: seguir las dos, esperar la primera pasada y **repetir** la sonda.

**Decisiones del documento de sesión de 3A:**

| Decisión | Veredicto |
|---|---|
| Tipo de trabajo por la clave de la consulta | **Acepto.** Una clave desconocida cae en «estructura» (diaria): prudente |
| Tope del histórico en `ads_settings.state` | **Acepto** |
| Repaso en el cursor de «métricas» | **Acepto.** Ampliar el CHECK era línea roja |
| Métricas por reloj y 16 h de margen | **Acepto**, con B3 (a las 09:00 una pasada fallida aún parece sana) |
| Cuentas reales reactivadas no se siguen solas | **Acepto** |
| Respaldo mínimo: lo que falta queda en null | **Acepto** |
| Sonda con dos cuentas; la segunda solo repite lo sin filas | **Acepto**, con P1-1 |
| «Probar conexión», lista y lecturas de la escritura = vigilancia | **Acepto** |
| Régimen de 67 por cuenta | **Acepto como estimación.** Corrige mi cifra del paso 8: lo aceptable pasa de 75-90 a **60-75**; más de 90, revisar |
| Menor 6 del revisor sin arreglar | **Acepto** |

### 3B · Avisos que llegan bien

| Punto | Veredicto | Nota |
|---|---|---|
| A1 tope | **Resuelto** | `avisos-rules.ts` `interruptionPlan`; lo retenido no se marca y vuelve |
| A2 hecho por hallazgo | **Resuelto a medias** | Dos huecos: E1 y E2 |
| A3 enlace, número, botones | **Resuelto** | Depende de `BASE_URL` en producción (lo comprueba Enric) |
| A6 correo agrupado y G8 | **Resuelto**, con E4 | |
| A7 tarea con contexto y comentario | **Resuelto** (no he leído `decisions.ts` ni `avisos-tasks.ts`) | |
| A9 cuentas sin gestor | **Resuelto** (no he leído la vista) | |
| R6 a-d | **Resuelto**, con B2, B3 y B4 | |

**La causa común (3 cuentas o el 20 %): acepto el umbral.** Con 2 cuentas no puede saltar (hacen falta 3), con 7-14 son
3 y con 25 son 5. Cuatro cambios, todos **E4** (antes de encender; en sombra no hace daño):

1. **El texto tranquiliza de más.** `findings.ts:339-343`: «lo normal es una incidencia de Google… espera antes de tocar
   las cuentas». Cuando muchas cuentas de una agencia dejan de servir a la vez, la primera causa a descartar es la
   **facturación compartida** (perfil de pagos o tarjeta de la agencia), después un proveedor común (plantilla web,
   formulario, centralita) y después Google. **[supuesto]** por experiencia de agencia. **Cambio:** título «N cuentas
   con «X» a la vez: causa común probable»; líneas: «1) Si pagáis vosotros varias de estas cuentas, mira primero la
   facturación. 2) Mira el panel de estado de Google Ads. 3) Si comparten web, formulario o centralita, pruébalo.»
2. **Un común abierto se traga todo lo posterior sin límite.** `avisos-rules.ts:381`: la ventana empieza 6 h antes de
   abrirse el común y no tiene final. Mientras queden 5 cuentas con «medición rota» abierta (pueden estarlo semanas),
   cualquier medición rota nueva de cualquier cuenta queda retenida como «comun» y no avisa. **Cambio:** tope superior
   `f.episodeStartedAt <= openSince + 24 h` y, si el común lleva más de 48 h abierto, se cierra y suelta a los miembros.
3. **El «cero de verdad» también se retiene.** `commonCauseEligible` (`avisos-rules.ts:353-358`) incluye toda «parada».
   Con el cambio 2 basta.
4. **Al conectar cuentas por tandas, todas abren sus hallazgos viejos a la vez** (el episodio empieza en su primera
   evaluación). Los días 3-7 puede salir un «común» falso. **Cambio:** no contar hallazgos de cuentas con menos de 48 h
   desde `firstSeenAt`.

**Decisiones del documento de sesión de 3B:**

| Decisión | Veredicto |
|---|---|
| A2: solo el cero de verdad del 4 es hecho | **Acepto**, con E1 y E2 |
| Lanzamiento urgente sin tarea automática | **Acepto** |
| Urgencia sin columna nueva (se recalcula al contar) | **Acepto** |
| G8: umbral, tipos, confianza media, el común no cuenta para el tope | **Acepto**, con E4 |
| Botones con `clickupUserId` en el contrato del núcleo | **Acepto**: aditivo y opcional |
| A7 por `WorkSource.commentTask` y la bandeja de salida | **Acepto** |
| Parte del dueño en sombra solo con el estado | **Cambio (P1-4)**: añadir «Ayer: N hallazgos nuevos en Hoy; M habrían sido interrupción». Es lo que dispara los diez minutos diarios de marcar útil o ruido; sin cifra, el parte en sombra no invita a abrir la herramienta. `alerts.ts:410`, S |
| Técnico en sombra respeta el horario | **Acepto** para la sombra; se revisa con A4 |
| G4 sin hacer | **Acepto**: necesita una sesión real |
| Escenarios de `sim.ts` sin ampliar | **Acepto** |
| Menor pendiente (`applyRuleResults(null, …)`) | **Acepto** |

### 3C · Calibración y medición

| Punto | Veredicto | Nota |
|---|---|---|
| N1 repetición | **Resuelto**, con B1 | La reconstrucción del estado y de los presupuestos está bien pensada |
| N2 retraso | **Resuelto para Analytics; corto para las subidas** | E6 |
| N3 etiqueta | **Resuelto**, con E5 | |
| N5 a y b | **Resuelto** | (c) sigue pendiente de G4 |
| D9-2, D9-3 | **Resuelto** | |

**Los límites de «demasiado ruidosa»: cambio (E7).** `replay.ts:235-239`:

- **`NOISY_INTERRUPTIONS_MONTH = 1` por regla es el presupuesto de toda la cuenta.** Ocho reglas a 0,9 cada una salen
  todas «listas» con 7 interrupciones por cuenta y mes. **Cambio:** 0,34 (una por cuenta y trimestre, que es la
  condición de la semana 4 de la tabla de encendido). El total por cuenta sigue en `accountLoad` (< 1 al mes).
- `NOISY_PARTE_WEEK = 1` por regla: **acepto**; el total de 4 lo vigila `accountLoad`.
- **`MIN_CHECKED_DAYS = 28` sumando cuentas es poco para decir «lista».** Con cero saltos en N días-cuenta, lo más que se
  puede afirmar al 95 % es «menos de 3 ÷ N por día». Con 2 cuentas y 90 días (180 días-cuenta): menos de 0,5 al mes.
  **Cambio:** «sin datos» por debajo de 60; y en `:274` añadir siempre la cota: «con estos datos, como mucho
  `dec(3 / (checked / 30))` al mes». Con la cota por encima de 0,34, el texto dice «sin ruido, pero poca prueba», no
  «lista». La repetición sirve para descartar reglas ruidosas; con 2 cuentas no demuestra que una regla sea silenciosa.
- «Mayoría de ejemplos falsos (al menos 2)»: **acepto**.

**Los 2 días de N2: acepto para Analytics y Firebase, cambio para las subidas (E6).** **[supuesto]** Una importación de
Analytics tarda hasta un día; 2 es prudente. Una acción `UPLOAD_*` o `SALESFORCE` no tiene retraso fijo: depende de cada
cuánto sube alguien el archivo o el CRM. Con una subida semanal, los últimos 7 días están siempre a cero y la prueba día
a día (`finding-rules.ts:1109-1119`) dará una probabilidad ínfima: alarma falsa cada semana. **Cambio**
(`finding-rules.ts:1096-1099`): para `UPLOAD|SALESFORCE|STORE_SALES`, retraso = el mayor hueco entre días con
conversiones de las 8 semanas de base (acotado entre 2 y 10) y nivel máximo «sospecha» hasta medirlo. Acepto la decisión
de no usar `ads_conversion_lag`: mide otra cosa.

**Decisiones del documento de sesión de 3C:**

| Decisión | Veredicto |
|---|---|
| Guardar la repetición en `ads_settings.state` | **Acepto hasta 7 cuentas; cambio antes de 25.** La fila de ajustes se lee cada 30 s (`alerts.ts:110`) y cada `patchSettingsState` la reescribe entera. Tabla propia (migración aditiva) en la tanda 4 |
| N2 sin `ads_conversion_lag` | **Acepto** |
| N3 en `tag-check.ts` puro | **Acepto** |
| Recuento por episodios | **Acepto**, con B1 |
| Fuentes sanas en la repetición | **Acepto**: se dice en pantalla que es un techo |
| D9-3 con «han subido un N %» y «multiplicado por N» | **Acepto** |
| «Más del doble de clics» ahora prueba | **Acepto**; mirarlo en la repetición real |

### 3D · Antes de encender

| Punto | Veredicto | Nota |
|---|---|---|
| D4-1 festivos | **Resuelto** | No he cotejado las fechas con el BOE: que Enric mire las de su comunidad |
| D4-2 límite mensual | **Resuelto** | El 0,97 sigue sin calibrar |
| D4-3 semana de referencia a cero | **Resuelto**, también en la diaria | |
| D4-4 cambio propio | **Resuelto a medias** | E1 |
| D3 b días de servicio | **Resuelto** | `finding-rules.ts:948-960` |
| G3 | **Resuelto** (no he leído `biddingLowers`) | |
| M7 | **Resuelto como pedí**, con E5 | |
| `hasTarget` desconocido, cuota «< 10 %», última hora del latido | **Sin hacer** | Pasan a 5A con D5 y G1; no bloquean |

**Decisiones del documento de sesión de 3D:**

| # | Decisión | Veredicto |
|---|---|---|
| 1 | M7: con la inflada, juez encendido y estadística apagada | **Acepto.** Es mi criterio y el encargo estaba mal |
| 2 | Festivos en el módulo, sin tabla del núcleo | **Acepto** |
| 3 | Cuentas simuladas sin festivos reales | **Acepto** |
| 4 | Comunidad: el código postal manda; varias sin principal, solo nacionales | **Acepto** |
| 5 | Domingos festivos nacionales incluidos | **Acepto.** Buen criterio: ese día la búsqueda cambia |
| 6 | D4-3 también en la rama diaria | **Acepto** |
| 7 | «Cambio propio» = agencia o herramienta | **Acepto**, con E1 |
| 8 | Días de servicio solo por la programación semanal | **Acepto** |
| 9 | Con el límite mensual alcanzado, «sin comprobar» | **Acepto** |
| — | Sin auditoría Opus aparte | **Acepto**: esta revisión hace de auditoría |

---

## 3. Antes de encender avisos (E1-E9)

No bloquean la conexión en sombra. Sí bloquean el día 5 («hechos al dueño») o el paso que se indica.

| # | Qué pasa | Dónde | Cambio exacto | Bloquea | Esf. |
|---|---|---|---|---|---|
| **E1** | **El «cero de verdad» mira el estado de hoy, no el de ayer.** `campaignActiveOn` usa `c.status` actual. Una campaña pausada hace 4-6 días y reactivada hoy: activa hoy, 0 impresiones ayer, referencias de hace 7-28 días con impresiones, y el cambio propio queda fuera de la ventana (`recentOwnChange` mira ayer y los 2 anteriores, no hoy). Sale «no tuvo ni una impresión ayer» como **hecho urgente con tarea automática**. Lo mismo si la pausó y reactivó el cliente (no es cambio propio) | `finding-rules.ts:279-284`, `:747`, `:780`, `:418-434` | En la rama diaria, antes de emitir: si hay **cualquier** cambio de estado de esa campaña (de quien sea) desde ayer −6 días hasta ahora, nota «estuvo pausada o se reactivó: no se afirma» y `unchecked`. La repetición ya reconstruye el estado (`replay.ts:86-93`); la regla en vivo, no | Día 5 | S |
| **E2** | **«La cuenta no tiene impresiones desde las HH:00» es un hecho.** Se deduce del dato horario con la misma estadística que la parada por horas, sale con confianza alta y tipo 1, y `isFactFinding` solo parte el tipo 4. Un retraso del informe horario de Google lo dispara, y con menos de 3 cuentas afectadas la causa común no lo recoge. Además la regla 1 no se puede repetir: nunca se calibrará | `finding-rules.ts:649-677`; `avisos-rules.ts:76-80` | En `isFactFinding`: `if (f.kind === 'cuenta_no_sirve' && f.causeKey.endsWith(':sin_impresiones')) return false;`. En `isUrgentFinding`, ese caso sigue urgente (como el lanzamiento): urgente sí, tarea automática no | Día 5 | S |
| **E3** | **Al encender, sale de golpe todo lo acumulado en sombra.** En sombra los hallazgos de gestor no se marcan (`alerts.ts:165`); `pendingInterruptions` devuelve todo lo abierto con `notify_state` vacío; `saveAlertSettings` solo cambia el interruptor. Los hechos no tienen tope: cada uno, su mensaje urgente, aunque lleve 12 días abierto | `findings-store.ts:197-203`; `settings.ts:202-204` | Al pasar `alertsEnabled` de falso a verdadero: marcar `notify_state = 'sombra'` en las interrupciones abiertas con más de 24 h y mandar al dueño un único mensaje «N avisos abiertos de antes de encender: están en Hoy» | Día 5 | S |
| **E4** | Causa común: texto, ventana sin final, cuentas recién conectadas | §2, 3B | Los cuatro cambios de §2 | Día 5 | S |
| **E5** | **Pasar las etiquetas al gestor de etiquetas se lee como «etiqueta desaparecida».** La pérdida se compara solo con otra del mismo prefijo. Mover `AW-` o `G-` del HTML a un contenedor (lo más habitual al ordenar una web) hace desaparecer el identificador mientras aparece `GTM-`. Y una «etiqueta» sola apaga el juez de términos hasta 45 días (cuenta como rama «cero») | `tag-check.ts:103`; `terms.ts:206-210` | `tag-check.ts:103` → `if (present.has(prefixOf(id)) \|\| (!id.startsWith('GTM-') && present.has('GTM-'))) continue;`. `terms.ts:206` → no contar la rama «etiqueta» (confianza media, sin racha a cero) para `judgeOff` ni `statOff` | Día 17 (parte) | S |
| **E6** | Retraso de las subidas (N2) | §2, 3C | El de §2 | Semana 4 | S-M |
| **E7** | Límites de «ruidosa» y cota con pocos datos | §2, 3C | Los de §2 | Punto 16 de la lista: conviene hacerlo con B1 | S |
| **E8** | «Descargar ahora» en la clase vigilancia (P1-2) y vigilancia aplazada = crítico (P1-3) | §2, 3A | Los de §2 | Pasar de 7 cuentas | S |
| **E9** | **No se mide el retraso del dato horario.** El paso 10 de la lista pide guardar cada hora hasta qué hora hay datos; no existe (H8 de la tanda 2 sigue pendiente). `HOURLY_LAG_HOURS` = 2 es un supuesto y de él dependen la parada por horas y E2 | `findings.ts:30`, `:66` | En `syncHourly` (`sync.ts:600-604`): guardar en el cursor de «latido» la última hora con impresiones y la hora de la consulta (lista de 7 días). Enseñarlo en Ajustes | Semana 4 (parada por horas) | S |

---

## 4. ¿Listo para conectar? Repaso de la lista del día (§4 del plan)

**Veredicto: sí, con B1-B4.** Orden: B1-B4 (y, si da tiempo, P1-1 y E7) → revisor de código → `deploy.sh --migrate`
(la `0095` es aditiva) → conectar.

### Antes

| # | Punto | Estado |
|---|---|---|
| 1 | Acceso Basic (E1) | **Solo Enric.** Con 2-7 cuentas no hace falta |
| 2 | Cuenta de servicio de lectura en la MCC | **Solo Enric** |
| 3 | Fichas: id de Google Ads, responsable, CPL, dominios de la agencia | **Solo Enric.** La lista «cuentas sin gestor» ya existe (A9). Añadir: **código postal del local** en la ficha (de ahí salen los festivos) |
| 4 | Ficha de Eury, zona y horario | **Solo Enric** (E4) |
| 5 | Interruptores apagados, tope en 2.500 | Código listo. **Enric comprueba en producción** que avisos, escrituras y pausa están apagados y que `BASE_URL` es la dirección pública (sin ella los avisos no llevan enlace, `avisos-rules.ts` `findingUrl`) |
| 6 | Copia de seguridad | **Solo Enric** (E6) |
| 7 | Elegir las dos cuentas | **Solo Enric** |

### Día 0

| Paso | Estado del código |
|---|---|
| 1 Probar conexión | Listo |
| 2 Descubrir: llegan sin seguir | Listo (`store.ts:169`) |
| 3 Sonda contra las dos cuentas | **Parcial (P1-1).** Sin el cambio: sonda automática (campos), seguir las dos, esperar la primera pasada y repetir la sonda |
| 4 Seguir y primera pasada | Listo: la cuenta recién seguida encola sus métricas al momento (`sync.ts:284-288`) |
| 5 Comparar 7 días con Google Ads | Manual |
| 6 Uso por tipo de trabajo | Listo (Ajustes → cupo) |
| 7 Histórico de 180 días en menos de una hora | Listo. Para la repetición hacen falta 220: con 2 cuentas baja igual el primer día (P2 de §2) |

**Nuevo en el día 0: conectar entre las 09:30 y las 10:30 de Madrid.** **[verificado]** `quota.ts:255-266`: auditoría,
términos, señales y planificación tienen su primera ejecución en la ventana 09:15-12:15. Si se conecta a las 16:00, no
corren hasta la mañana siguiente y la sesión de dos horas no ve la auditoría de entrada ni el lote de términos.

### Días 1 a 3

| # | Estado |
|---|---|
| 8 Coste en operaciones | Listo. **Cifra corregida: 60-75 por cuenta**; más de 90, revisar |
| 9 Cobertura | Listo |
| 10 Retraso del dato horario | **Falta código (E9).** No bloquea la conexión |
| 11-15 | Manuales o ya existentes |
| 16 Repetición de 90 días | Listo **con B1**; mejor con E7 |
| 17 Parte sin nada y técnico en sombra | Listo **con B3 y B4** |

### Días 3 a 7 y sombra

- 18-19: código listo. Antes del paso 19 (resto de cuentas): E8, y si el acceso sigue en Explorer, comprobar en Ajustes
  que la previsión no dice «no cabe».
- 20 (menos de 1 s con 25 cuentas): **sin medir** (R10 sigue en 6C; se adelanta, §5).
- 21: manual.
- Sombra: P1-4 (cifras en el parte del dueño) hace viable la rutina diaria.

**Lo que es solo de Enric:** E1 (Basic), cuenta de servicio, fichas y código postal, E4 (Eury), E6 (copia externa),
`BASE_URL`, elegir las cuentas, E2 (R4, núcleo), E3 (A4 y A5) y cotejar los festivos de su comunidad.

---

## 5. Tandas 4-6: qué adelantar y en qué orden

1. **Lote 3.5 «antes de conectar»** (medio día): B1-B4. Si cabe: P1-1 (segunda cuenta de la sonda), E7, P1-4.
2. **Conectar** (día 0) y medir (días 1-3).
3. **Lote «antes de encender»** (días 0-5, en paralelo a la medición): E1, E2, E3, E4, E5, E8, E9. E6 puede esperar a
   la semana 3.
4. **4C (R4 y R9) sube al primer puesto de la tanda 4**, si Enric da el visto bueno. Con cuentas reales cada despliegue
   a mitad de trabajo pierde un día de términos, planificación, auditoría, sonda o calibración (todos de un solo
   intento, `register.ts:80`, `:89`, `:106`, `:143`, `:234`), y durante la sombra se va a desplegar a diario. Mientras
   no esté: **no desplegar de 06:15 a 07:00 ni de 09:15 a 12:15 de Madrid.**
5. **Adelantar a la tanda 4** (antes del día 10, cuando Eury empieza a recibir):
   - **G4** (enlace profundo): la primera sesión real da los parámetros de la URL. Apuntarlos el día 0.
   - **A8** («Reparto recomendado», de 6B): el día 10 hay que tener la matriz rellena.
   - **G7** (aviso útil o ruido, de 5B): la sombra produce esas marcas desde el día 3; si no se guardan con su tasa por
     tipo, la condición «60 % útiles» del día 17 se decide a ojo.
   - **R10** (carga con 25 cuentas, de 6C): antes del paso 20.
   - **Calibración a tabla propia** (migración aditiva): antes de 25 cuentas.
6. **Tanda 4A y 4B** como estaban.
7. **Tanda 5A** (cuota y profesor de subasta) recibe `hasTarget` desconocido y la cuota «< 10 %». Añade consultas: medir
   su coste en operaciones antes, o esperar a Basic.
8. **5B sin G7, 5C y tanda 6** como estaban. A4 y A5 siguen esperando a Enric: conviene decidirlos antes del día 10.

---

## 6. Lo que no está verificado

- No he ejecutado las pruebas ni abierto la aplicación. Los documentos de sesión declaran una prueba intermitente por la
  base compartida (`ads-diagnostico`, `ads-compat`, `ads-terminos`); no la he reproducido.
- La forma exacta de las claves de error de la API (`authenticationError.X`) en la v26 (B2).
- Que 2.880 sea el cupo real del nivel Explorer: mirarlo el día 0 en el centro de la API. Si Google corta antes que el
  tope propio, las clases no protegen: bajar el tope a un 85 % del cupo real.
- Las fechas de `festivos-es.ts` contra el BOE (solo leí diciembre de 2026 a abril de 2027, sin cotejar).
- El retraso real de las importaciones de Analytics y de las subidas (E6), y el del dato horario (E9).
- Que la facturación compartida sea la causa más frecuente de varias cuentas paradas a la vez (E4): experiencia, no dato.
- `decisions.ts`, `avisos-tasks.ts`, `landing.ts`, las vistas y `biddingLowers`: no leídos; su veredicto se apoya en los
  documentos de sesión y en el revisor de código.
- B1 sí está comprobado en los dos lados: `findings.ts:131-146` (`touch`) cambia el canal del hallazgo vivo sin tocar
  `notify_state`, así que el que escala desde el parte entra en `pendingInterruptions`. Lo que no he comprobado es que
  el parte no lo hubiera marcado antes por otra vía.
