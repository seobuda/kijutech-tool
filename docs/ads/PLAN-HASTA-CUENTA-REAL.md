# Google Ads · Plan hasta «listo para conectar una cuenta real» (29 nov 2026)

**Qué es:** continuación de `docs/ads/REVISION-FABLE-29NOV.md`. Escribe su §4 (robustez), revisa lo desplegado después
(tanda 1 y «Avisos y tareas»), ordena todo lo que queda en tandas de tres lotes paralelos, da la lista de comprobación del
día de la cuenta real y cinco ideas fuera del plan. Solo analiza: no se ha tocado código.

**Sobre qué código:** `main` = producción = `bdbf5ccf`, leído en `.claude/worktrees/ads-tanda1`. Rutas relativas a ese
worktree. `ADS/` = `app/(dashboard)/dashboard/ads/`.

**Convención:** **[verificado]** = leído en el código; **[supuesto]** = conocimiento de la plataforma, estimación o
inferencia sin comprobar. Esfuerzo S (menos de medio día), M (uno a tres días), L (más). «Línea roja» según `CLAUDE.md`.

**Qué se leyó y qué no.** Enteros: `lib/core/jobs.ts`, `lib/ads/client.ts`, `sync.ts`, `register.ts`, `rules.ts`,
`health.ts`, `alerts.ts`, `findings.ts`, `avisos.ts`, `avisos-rules.ts`, `avisos-tasks.ts`, `instrumentation.ts`,
`scripts/deploy.sh`, `docs/ads/DISENO-AVISOS-TAREAS.md` y los apartados D1, D2, UX P0 y avisos-tareas del diseño técnico.
A trozos: `store.ts`, `findings-store.ts`, `views.ts`, `compat.ts`, `terms.ts`, `plan.ts`, `decisions.ts`,
`finding-rules.ts` (`zeroRunTest`, `alertPlan`, `KIND_INFO`), `lib/core/platform.ts`, `lib/operaciones/health.ts` y
`team-bridge.ts`. **No leídos:** `avisos-store.ts`, `avisos-actions.ts`, las dos pantallas de avisos (solo 50 líneas),
`writes.ts`, `landing.ts`, `audit.ts`, `docker-compose.prod.yml` y los scripts del servidor. No se ha ejecutado nada ni
abierto la aplicación.

---

## 0. Veredicto en diez líneas

1. La infraestructura es mejor de lo habitual: descarga idempotente, cursor del histórico que sobrevive a una caída,
   cupo agotado que no cuenta como fallo, cola con latido. No hay que rehacer nada.
2. El riesgo más serio es de **calendario del cupo**: el día de Google acaba a las 09:00 de Madrid, justo después de la
   descarga de las 06:30 y del parte. Si algo gasta el cupo de noche, la mañana sale ciega (R1).
3. Con las 25 cuentas el primer día **no cabe** en 2.880 operaciones: unas 3.500 [estimado]. Hay que escalonar o tener el
   acceso Basic antes (R2).
4. El consumo en régimen es mayor que el del diseño: unas 75-85 operaciones por cuenta y día, no 47 (R1, tabla).
5. Si todo va bien, la herramienta **calla**: sin hallazgos no hay parte. Silencio no distingue «todo bien» de «estoy
   muerta» (R6).
6. En modo sombra tampoco sale el aviso de «nuestra fuente sin datos». Las dos semanas de sombra con cuenta real serían
   dos semanas sin vigilancia de la propia herramienta (R6).
7. El tope de interrupciones no topa y además degrada lo urgente: la tercera alerta del día, aunque sea una página caída,
   llega como resumen sin detalle y sin urgencia (A1).
8. «Campaña parada o gasto desbocado» está clasificada como hecho: sale urgente y admite tarea automática, cuando es la
   alarma estadística más ruidosa del módulo (A2).
9. D1 quedó a medias en lo que importa: la repetición de 90 días que decide si se enciende no existe (N1), y la «segunda
   señal» de la sospecha casi nunca existirá en una cuenta sin CRM (N3).
10. Los avisos no llevan enlace, número de cuenta ni qué hacer. Eury recibe «responde en Hoy» y tiene que buscar (A3).

---

## 1. Robustez de la infraestructura (la §4 que faltaba)

Ordenado por daño real.

### R1 · P0 · El cupo no tiene clases: lo aplazable puede dejar ciega la vigilancia de la mañana

**[verificado]** `client.ts:133-136`: cada consulta suma uno al contador del día del Pacífico y, pasado el tope propio
(`daily_ops_budget`, 2.500 por defecto, `schema.ts:5126`), no se pide nada más. No hay prioridad ni reserva: el histórico
(prioridad 8 en la cola, `sync.ts:236`) gasta del mismo saco que el latido. La prioridad de la cola ordena el turno, no
el cupo.

**[verificado]** `rules.ts:68-70`: el día del cupo es el del Pacífico. Medianoche del Pacífico son las 09:00 de Madrid
(las 08:00 unas tres semanas al año, por el desfase de los cambios de hora). La descarga de las 06:30
(`register.ts:163-166`), los latidos de 07:00 a 09:00 y el parte de la mañana caen en las **últimas horas** del día de
cupo. Si el histórico, una auditoría repetida o unos reintentos agotan el tope a las 03:00, no hay datos de ayer ni
latido hasta las 09:00, y el parte sale con «no comprobado» o no sale.

**Consumo real, contando las llamadas del código** (la frecuencia de planificación es estimada):

| Trabajo | Consultas por pasada | Pasadas al día | Por cuenta y día |
|---|---|---|---|
| Estructura (`sync.ts:264-299`) | 12 (13 si falla la variante de fechas) | 1, más 1 por cambio estructural (`sync.ts:461`) | 12-24 |
| Métricas (`sync.ts:325-331`, `:371-372`) | 5 | 4 por reloj más la de las 06:30 | 25 |
| Cambios (`sync.ts:429`) | 1 o más | 5 | 5 |
| Latido (`sync.ts:475`) | 1 | 16 (07:00-23:00) | 16 |
| Auditoría (`audit.ts:40-56`) | 14 la primera; ~7 después [diseño] | 1 | 7 |
| Términos (`terms.ts:70-102`) | 3, más 1 semanal | 1 | 3-4 |
| Señales | ~2 | 1 | 2 |
| Planificación (`plan.ts:83-97`) | 13, cada una con su cadencia | 1 | ~3 [supuesto] |
| **Total** | | | **~73-86** |

Con 25 cuentas: **1.850-2.150 al día**, el 64-75 % de 2.880 y el 74-86 % del tope propio. El diseño estimaba 1.175 más
255 (`DISENO-TECNICO-ADS.md:206`, `:474`, `:594`); la diferencia viene de la quinta pasada de métricas y de las consultas
aisladas de D2. El margen para reintentos, «Descargar ahora», la sonda (65) y el histórico es de unas 700.

**[supuesto]** 2.880 es el cupo del nivel Explorer y 15.000 el del Basic; el propio código lo trata así
(`health.ts:113`, `settings.ts:23`). Con Basic el problema de volumen desaparece, pero no el de un bucle o una racha de
reintentos que se coma el día.

**Cambio:**

1. `runQuery` recibe `opts.cls: 'vigilancia' | 'diaria' | 'fondo'` (por defecto `diaria`). Techo por clase sobre el tope
   propio: `fondo` hasta el 60 %, `diaria` hasta el 85 %, `vigilancia` hasta el 100 %. `vigilancia` = latido, métricas y
   cambios; `fondo` = histórico, sonda y «Rehacer». La pausa de emergencia ya tiene su reserva aparte (`writes.ts:186`).
2. El histórico, además, con tope propio de operaciones al día (`historyOpsPerDay`, 300 de partida).
3. Guardar el uso por clase y por tipo de trabajo: columna `by_kind jsonb` en `ads_api_usage`, y enseñarlo en Ajustes
   junto al total. Sin esto el «coste en operaciones» del día de la cuenta real no se puede leer.
4. Pasar las métricas de 5 a 3 pasadas (06:30, 13:00, 19:00): el latido ya cubre el día en curso. Ahorra 10 operaciones
   por cuenta y día, 250 con 25 cuentas.

**Archivos:** `lib/ads/client.ts`, `store.ts` (`bumpUsage`), `sync.ts`, `register.ts`, `audit.ts`, `terms.ts`,
`plan.ts`, `signals.ts`, `compat.ts`, `settings.ts`, `ADS/ajustes/ajustes-view.tsx`, esquema y migración.
**Esfuerzo:** M. **Línea roja:** migración aditiva (una columna): permitida; el arnés pregunta por el esquema.

### R2 · P0 · El primer día con 25 cuentas no cabe, y lo pesado arranca todo en la misma hora

**[verificado]** `sync.ts:211-230`: al descubrir, **todas** las cuentas seguidas reciben a la vez sus nueve procesos, con
un desfase de como mucho 60 minutos (`:221`, `Math.min(p.every, 60)`), y su histórico (`:228`). El histórico corre en
tramos seguidos durante 240 s por trabajo (`register.ts:113`) sin más freno que el cupo.

Primer día con 25 cuentas [estimado]: régimen (~1.900) + histórico (13 tramos × 3 × 25 = 975) + primera auditoría
(+175) + primera planificación (+250) + primeros términos + sonda (65) ≈ **3.400-3.600**. Supera 2.880. Qué se queda sin
hacer es arbitrario.

Segundo efecto **[verificado]**: tres huecos en el trabajador (`jobs.ts:401`) y trabajos pesados de hasta 600 s
(`register.ts:75`, `:84`, `:128`). El primer día pueden ocupar los tres a la vez y el latido espera minutos. No es grave
(la cadencia es horaria), pero es otro motivo para escalonar.

**Cambio:**

1. Las cuentas nuevas quedan **sin seguir** por defecto al descubrirlas con credencial real; se activan en Ajustes, con un
   aviso del coste: «activar esta cuenta costará unas N operaciones hoy; quedan M». **[supuesto]** No he leído
   `upsertAccount`: comprobar qué valor de `tracked` pone hoy.
2. Histórico en dos fases: los 180 días más recientes al momento (6 operaciones por cuenta; es lo que necesitan las
   reglas, `findings.ts:53`, y la línea base del diagnóstico) y el resto, hasta 37 meses, en `fondo` con el tope de R1.
3. Auditoría, términos y planificación: primera ejecución repartida en las 3 horas **siguientes** al reinicio del cupo
   (09:15-12:15 de Madrid), no en la hora siguiente al alta. Así nunca compiten con la descarga de las 06:30.

**Archivos:** `lib/ads/sync.ts`, `register.ts`, `store.ts`, `ADS/ajustes/ajustes-view.tsx`. **Esfuerzo:** S-M.
**Línea roja:** no.

### R3 · P1 · Dentro de un trabajo, una petición colgada no tiene tiempo máximo propio

**[verificado]** `client.ts:195`: `signal: signal ?? AbortSignal.timeout(120_000)`. Todos los trabajos pasan su señal
(`register.ts:50-61`), así que el tiempo máximo de 120 s **solo aplica cuando no hay señal**. Una petición que no
responde agota el tiempo del trabajo entero (300 s), el trabajo falla y el reintento repite desde cero las consultas ya
hechas: la estructura gasta sus 12 operaciones dos veces.

**Cambio:** `signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000)` en
`callApi` (`:195`), `callMutate` (`:269`) y `accessToken` (`:85`). **Esfuerzo:** S. **Línea roja:** no.

### R4 · P1 · Un despliegue a mitad de un trabajo de un solo intento lo pierde hasta el día siguiente

**[verificado]** No hay apagado ordenado (búsqueda de `SIGTERM` en `lib`, `scripts` e `instrumentation.ts`: sin
resultados). Al sustituir los contenedores, el trabajo en curso muere. `reapStaleJobs` (`jobs.ts:187-198`) lo recupera a
los 90 s, pero como `attempts` ya se sumó al reclamarlo (`:149`), los de `maxAttempts: 1` pasan a «fallido»: términos,
planificación, auditoría y páginas (`register.ts:75`, `:84`, `:99`, `:101`). Tampoco llama a `recordScheduleOutcome`, así
que el proceso no se entera y no reintenta hasta su siguiente vuelta, 24 h después. En este proyecto se despliega varias
veces al día.

**[verificado]** `scripts/deploy.sh:117-131` verifica la web (200) y los errores de JavaScript de `kijutech_app`. No mira
`kijutech_worker`. Si el trabajador no arranca, el despliegue se da por bueno. Lo detecta después la comprobación «Cola
de trabajos» (`platform.ts:84-98`: crítico con trabajos esperando más de 30 minutos), que sí avisa por Telegram.

**Cambio:**

1. `jobs.ts`: al recibir `SIGTERM`, dejar de reclamar, esperar hasta 25 s a los trabajos en curso y devolver a
   «pendiente» los que queden **sin contar el intento**.
2. `reapStaleJobs`: una muerte del trabajador no consume intento (restar uno, con un máximo de dos rescates por trabajo
   anotado en `payload`) y anota el resultado en el proceso.
3. `deploy.sh`: tras la verificación, comprobar que `kijutech_worker` está en marcha, que su latido
   (`ops_settings.worker_heartbeat`, que ya lee `server-status.sh:43`) es de hace menos de 60 s y que sus logs no tienen
   `ReferenceError`. Si falla, la misma vuelta atrás.

**Archivos:** `lib/core/jobs.ts`, `scripts/deploy.sh`. **Esfuerzo:** M. **Línea roja:** **sí, núcleo** (protocolo de
decisión). `deploy.sh` no es `docker-compose` ni `Dockerfile`, pero conviene que Enric lo sepa. **[supuesto]** Que los
cuatro trabajos sean seguros de repetir tras morir a medias: `replaceTermDays` es transaccional (`term-store.ts:33`); el
resto no lo he comprobado.

### R5 · P1 · Las conversiones que llegan tarde nunca se vuelven a descargar

**[verificado]** `sync.ts:369`: cada pasada pide los últimos 10 días. El histórico pide cada tramo **una vez**
(`:401-405`). Google atribuye la conversión al día del clic y la sigue corrigiendo durante la ventana de conversión.

Daño: una llamada o un lead que convierte a los 12 días, y sobre todo las conversiones subidas desde el CRM (paquete D,
`lead-upload.ts`), caen en días que ya no se piden. El cierre de mes, el CPL de 30 días y la línea base quedan por debajo
de lo que enseña Google Ads, y esa diferencia es la que hace que Eury deje de fiarse. **[supuesto]** La magnitud: pocos
puntos en formularios, mucho más con subidas offline.

**Cambio:** trabajo semanal `ads.repaso` por cuenta: `pullRange` de los días −45 a −11 (3 operaciones) y, el día 1 de cada
mes, de −90 a −46. Clase `diaria`. Guardar en `ads_sync_state` cuánto cambió el total, para saber si hace falta alargar
la ventana. **Archivos:** `sync.ts`, `register.ts`. **Esfuerzo:** S-M. **Línea roja:** no.

### R6 · P1 · Lo que ve Enric si algo se rompe de noche (y lo que no ve)

Lo que ya funciona **[verificado]**: un error interno va al registro central (`sync.ts:135`); el trabajador parado se
detecta en 30 minutos y avisa en rojo (`platform.ts:84-98`, `operaciones/health.ts:400-425`); el cupo al 80 % y al 100 %
tiene su comprobación (`health.ts:112-113`).

Lo que falla:

| # | Qué pasa | Dónde | Cambio | Esf. |
|---|---|---|---|---|
| a | **Sin hallazgos no hay parte.** `runPartes` devuelve sin enviar si no hay nada abierto. El silencio no distingue «todo bien» de «la herramienta no evaluó» | `alerts.ts:215-216` | El parte del dueño sale siempre, con una primera línea fija: «Comprobadas 25 de 25 cuentas · datos completos hasta ayer · cupo al 61 %». Sin hallazgos: «Hoy no hay nada que decidir». Para las personas, configurable | S |
| b | **El aviso técnico (15) depende del modo sombra y del horario.** En sombra no sale nada, tampoco «nuestra fuente sin datos». Durante las dos semanas de sombra con cuenta real nadie se entera de que la descarga cayó, salvo por Salud | `alerts.ts:66`, `:77-112` | Sacar el bloque técnico del `if (!alertsEnabled)`: va siempre al dueño por el bot de Sistema, también en sombra. Fuera de horario, a primera hora | S |
| c | **Todas las cuentas ciegas es solo «aviso» silencioso.** Salud da «crítico» solo si cae la lista de la MCC o el historial lleva 7 días; la lista se descarga una vez al día. Una clave revocada a las 10:00 deja las 25 cuentas «caídas» y Salud manda un aviso sin sonido | `health.ts:104-109`; `operaciones/health.ts:420` | «Crítico» si la mitad o más de las cuentas están sin comprobar, o si el último error es de credencial, permiso o token. Ante un error de credencial, encolar «descubrir» ya | S |
| d | **Reglas ciegas para siempre.** Si una consulta aislada falla (fechas de campaña), su regla dice «no comprobado» cada día y solo se ve en la tabla de Ajustes | `findings.ts:181-183` | Línea en el parte del dueño los lunes: «3 reglas llevan más de 7 días sin poder comprobarse en N cuentas» con enlace | S |
| e | **Un fallo de Google repetido no llega al registro de errores** (decisión del paso 2, `sync.ts:141-143`): correcto, pero entonces (b) es obligatorio | — | — | — |

**Archivos:** `lib/ads/alerts.ts`, `health.ts`. **Línea roja:** no.

### R7 · P1 · Las consultas críticas no tienen versión mínima de respaldo

**[verificado]** D2 aisló fechas, objetivos y estado de puja. Pero `campaign_daily` (`queries.ts:222-232`) sigue
pidiendo en una sola consulta las métricas básicas, `conversions_by_conversion_date` y cuatro cuotas de impresiones. Si
la v26 o la siguiente rechaza una sola de esas columnas, cae la fuente `metricas` entera y con ella todas las reglas. La
sonda lo dirá el primer día, pero no protege de un cambio de versión posterior.

**Cambio:** generalizar `runQueryVariants` (`client.ts:170-182`) para `campaign_daily`, `conversion_daily` y
`campaign_hourly`: variante completa y variante mínima (coste, impresiones, clics, conversiones). Si entra la mínima, las
cuotas quedan en null y se anota en `ads_sync_state`. Cero operaciones de más cuando todo va bien.
**Archivos:** `lib/ads/queries.ts`, `client.ts`, `sync.ts`, `compat.ts`. **Esfuerzo:** S-M. **Línea roja:** no.

### R8 a R12 · P2 y P3

| # | Pri. | Qué pasa | Dónde | Cambio | Esf. |
|---|---|---|---|---|---|
| R8 | P2 | **El contador de cupo cuenta también las consultas rechazadas por el tope propio.** Suma y después compara: pasado el tope, cada intento sigue sumando sin salir a Google. La pantalla dirá «3.100 de 2.500» y la medición del coste real queda falseada | `client.ts:135-136`; `store.ts:60-66` | Sumar solo si cabe: `UPDATE … SET operations = operations + 1 WHERE operations < $tope RETURNING`; sin fila, `cupo_propio` | S |
| R9 | P2 | **Trabajos que siguen vivos tras su tiempo máximo.** El tiempo máximo rechaza la promesa, pero quien no mira la señal sigue escribiendo: la evaluación, el diagnóstico y las páginas no la reciben. Puede coincidir con su propio reintento | `jobs.ts:360-366`; `register.ts:99`, `:102`, `:128` | Pasar `ctx.signal` y comprobarlo entre cuentas y entre reglas | S |
| R10 | P2 | **Rendimiento con 25 cuentas: sin medir.** La ficha de una cuenta calcula la cartera entera (`views.ts:319`). El bucle de avisos monta el directorio del equipo y lee los hallazgos dos veces cada 30 s aunque no haya nada (`alerts.ts:72-79`, `:215`). **[supuesto]** A 25 cuentas son decenas de milisegundos; los índices existen (`schema.ts:5373-5445`, `:5639`) | `views.ts:212-262`, `:314-345` | Modo de carga del simulador (25 cuentas, 400 días) y una prueba que mida Hoy, Cartera y ficha: objetivo menos de 800 ms. Salida temprana en `runAdsAlerts` | S-M |
| R11 | P3 | **Crecimiento de tablas: sin problema a tres años.** La mayor es `ads_term_daily` (400 días, `terms.ts:35`): ~3 millones de filas [estimado]. Horario 60 días, calidad 400, cola con purga semanal (`platform.ts:82`). Sin purga: `ads_ad_group_policy_daily` y `ads_alert_deliveries` | `store.ts`, `avisos-store.ts` | Purgar políticas a 180 días y entregas a 400, registradas en la limpieza del núcleo | S |
| R12 | P3 | **Zonas y cambio de hora: bien resuelto.** `localToUtc` trata la hora repetida y el hueco (`rules.ts:83-100`), el día es el de la cuenta, la descarga de las 06:30 es por reloj. Queda sin probar el domingo del cambio con datos reales | `rules.ts` | Solo la prueba 15 de la lista de comprobación | — |

**Idempotencia y caída a mitad: veredicto.** **[verificado]** Las descargas son inserciones con actualización; el
histórico guarda el cursor después de cada tramo (`sync.ts:405`) y, si el trabajo muere, repite ese tramo; el cupo
agotado corta sin marcar fallo y el planificador vuelve a encolar cada hora (`sync.ts:226-228`); los avisos tienen clave
única por hallazgo, persona y canal y se retoman si quedaron a medias (`alerts.ts:49-54`); la escritura distingue «no se
sabe si se aplicó» (`client.ts:225-226`). Lo único frágil es R4.

**Fuera del módulo, para Enric:** con datos reales de clientes (los leads son datos personales) la copia de seguridad
sigue en el mismo servidor. La copia externa está aparcada desde noviembre. No es del módulo, pero conviene cerrarla
antes de conectar.

---

## 2. Revisión de lo nuevo

### 2.1 Tanda 1

**Bien hecho y sin peros:** la probabilidad día a día, la k que nunca hace la alarma más agresiva que el valor de
partida, la prueba de la cuenta entera, el latido por día de la semana, `parseEsNumber` con el eco del valor
interpretado, deshacer y reabrir con rastro, y «sin leads · X € gastados». La decisión de mantener las últimas fechas
guardadas en vez de ponerlas a null es mejor que la que propuse.

**N1 · P0 · La repetición de 90 días (D1, punto 6) no se construyó, y es la puerta de salida.**
**[verificado]** `DISENO-TECNICO-ADS.md:1946-1950` lo deja pendiente; no hay nada parecido para los hallazgos (búsqueda
de `replay` en `lib/ads`: solo el de términos, `term-stats.ts:320`). El diagnóstico sí tiene su calibración semanal
(`diagnostics.ts:198-200`). Sin esto nadie puede decir cuántas veces habría saltado cada regla, y «encender por tipo» se
decide a ojo.
**Cambio:** `lib/ads/replay.ts`: para cada cuenta y cada día de los últimos 90, construir la foto con `today` desplazado
y pasar las reglas puras (12, 5, 7, 4, 8 y 6; las reglas ya admiten la fecha). Guardar por regla y cuenta: veces que
habría saltado, días de racha y fecha. Pantalla «Calibración» en Ajustes: tabla regla × cuenta, total de interrupciones
por cuenta y mes, y un botón para marcar cada salto como «era real» o «falsa». Trabajo semanal sin red.
**Límite a decir en pantalla:** el dato horario solo existe desde que se conecta (60 días), así que la rama horaria de
«parada» no se puede repetir hacia atrás; solo la diaria.
**Archivos:** `lib/ads/replay.ts` (nuevo), `findings-store.ts`, `register.ts`, `ADS/ajustes/calibracion-view.tsx`
(nuevo), `ADS/ajustes/page.tsx`. **Esfuerzo:** M. **Línea roja:** no.

**N2 · P1 · La regla 12 no sabe que algunas conversiones llegan con uno o dos días de retraso.**
**[verificado]** `finding-rules.ts:733-739`: la racha empieza **ayer** y cuenta hacia atrás mientras el día valga 0.
No mira el tipo de acción ni la tabla de retrasos (búsqueda de `lag`, `GOOGLE_ANALYTICS` y `UPLOAD` en
`finding-rules.ts` y `signal-rules.ts`: sin resultados), aunque `ads_conversion_lag` existe desde el paso 6.
**[supuesto]** Las acciones importadas de Analytics y las subidas suelen aparecer con 24-48 h de retraso. En esas cuentas
ayer y anteayer están casi siempre a cero: la racha arranca con dos días regalados y la alarma se adelanta.
**Cambio:** en `zeroRunTest`, el final de la racha es `ayer − retraso(acción)`: 2 días si `type` es de importación de
Analytics o de subida, 0 si es etiqueta web; mejor, el percentil 90 de `ads_conversion_lag` cuando haya datos. Decir en
la evidencia «se ignoran los últimos 2 días: esta acción llega con retraso».
**Archivos:** `finding-rules.ts`, `findings-store.ts`. **Esfuerzo:** S-M. **Línea roja:** no.

**N3 · P1 · La sospecha exige una segunda señal que casi ninguna cuenta tendrá.**
**[verificado]** Las tres señales son el CRM, el formulario que cambió y la prueba del formulario
(`DISENO-TECNICO-ADS.md:1900`). El CRM solo existe en clientes con la conexión hecha; las otras dos miran el formulario,
no la etiqueta. La causa más frecuente de medición rota en una cuenta local es que la web se rehace y **desaparece el
contenedor de etiquetas**. Nada lo mira (búsqueda de `gtm`, `gtag`, `AW-` en `landing.ts`, `form-check.ts`,
`lead-measure.ts`, `audit-rules.ts`: sin resultados). Con 15 leads al mes, la alarma sola tarda unas dos semanas.
**Cambio:** la comprobación horaria de páginas ya descarga el HTML. Guardar en `formSummary` la huella de etiquetas
(identificadores `GTM-…`, `AW-…`, `G-…` presentes). Si una huella que llevaba 7 días estable desaparece de una página con
gasto: cuarta segunda señal, `etiqueta_desaparecida`. Con esa señal y 2 días a cero, confianza alta. Con la señal sola,
hallazgo propio en el parte: «la página X ya no carga el contenedor GTM-ABC desde el día D».
**Límite:** solo ve lo que está en el HTML servido; una etiqueta rota dentro del gestor no se ve (idea 2 de §5).
**Archivos:** `lib/ads/landing.ts`, `form-check.ts`, `finding-rules.ts` (`measurementSignals`). **Esfuerzo:** M.
**Línea roja:** no (misma petición que ya se hace; sin migración).

**N4 · P1 · La sonda corre dentro del trabajo «descubrir» y dentro de una petición web.**
**[verificado]** Unas 65 consultas en serie dentro de un trabajo con 180 s de máximo (`register.ts:50`, `sync.ts:165`) y
sin tiempo máximo por petición (R3). El resultado se guarda **solo al final** (`compat.ts:194-195`): si el trabajo agota
su tiempo, se pierde todo y la sonda se repite al día siguiente (otras 65). El botón «Pasar la sonda» la ejecuta dentro
de la petición (`compat.ts:230`). **[supuesto]** Con 1-3 s por consulta real, el margen es justo.
Además prueba **una** cuenta: una de solo Búsqueda no demuestra las consultas de PMax ni las de llamadas; la tabla dirá
«pasa» con `rows: false`.
**Cambio:** trabajo propio `ads.sonda` (600 s, un intento, clase `fondo`), progreso guardado cada 10 consultas, y el botón
encola. Dos cuentas (la de más gasto en Búsqueda y la de más gasto en PMax). En la tabla, «pasa, sin filas: el traductor
no está probado» distinto de «pasa con datos».
**Archivos:** `lib/ads/compat.ts`, `register.ts`, `sync.ts`, `ADS/ajustes/compat-view.tsx`. **Esfuerzo:** S.

**N5 · P2 · Detalles.** (a) `zeroRunTest` devuelve `fuera_banda` si los clics de la racha son menos de la mitad o más del
doble de lo normal (`finding-rules.ts:755`) y la regla no prueba: el doble de clics con cero conversiones es justo un
caso sospechoso (tráfico basura o página equivocada). **[supuesto]** No he leído cómo se traduce ese estado; debería ser
«no comprobado» con su motivo, no «bien». (b) El borrador de aviso al cliente no suaviza el texto de una sospecha
(pendiente reconocido en el diseño, `:1943`). (c) U5 queda resuelto solo de palabra hasta G4. **Esfuerzo:** S.

### 2.2 Avisos y tareas

**Bien planteado:** persona = ficha de equipo, la regla dura de «nunca se pierde un aviso», entregas con clave única por
persona y canal, tarea = «Encargar» con reclamación atómica, nada automático en sombra ni en simulado, vista previa de la
última semana. La auditoría hizo su trabajo.

**A1 · P0 · El tope de interrupciones no topa, y convierte lo urgente en un resumen.**
**[verificado]**
- `finding-rules.ts:1237-1240` (`alertPlan`): manda los primeros `tope − enviados` y agrupa el resto. El orden es por
  antigüedad (`findings-store.ts:188`), no por gravedad ni por tipo.
- Tope por defecto: 2 (`schema.ts:5132`).
- `alerts.ts:141-157`: los agrupados salen en un mensaje cuya clave lleva el primer id (`:155`). Una vez pasado el tope,
  **cada hallazgo nuevo genera su propio mensaje** «1 aviso más hoy». El tope no reduce mensajes: les quita el detalle.
- Ese mensaje se envía sin `urgent` (`:155`, `{}`): espera a «Empiezo» y a la comida.

Resultado: si por la mañana saltaron dos avisos de ritmo, la «página de destino caída con gasto» de las 17:00 llega a
Eury como «• Clínica X: Página caída», sin evidencia, sin urgencia y quizá después de comer.

**Cambio:** (1) los hechos no cuentan para el tope ni se agrupan nunca; (2) el resto se ordena por gravedad y exposición
antes de cortar; (3) el agrupado sale como mucho una vez cada 2 horas por persona (clave por tramo), acumulando.
Función nueva en `avisos-rules.ts` para no tocar `finding-rules.ts`.
**Archivos:** `lib/ads/avisos-rules.ts`, `alerts.ts`, `findings-store.ts`. **Esfuerzo:** S-M. **Línea roja:** no.

**A2 · P0 · «Campaña parada o gasto desbocado» no es un hecho.**
**[verificado]** `avisos-rules.ts:36`: `FACT_KINDS` incluye `campana_parada_desbocada` y `lanzamiento`. Los hechos salen
urgentes (`:51`, `alerts.ts:137`) y son los únicos que admiten tarea automática (`:207-211`). Pero la regla 4 es una
comparación estadística de impresiones por horas con una base de 5 esperadas, y la de «desbocada» afirma algo falso sobre
Google: son D3 y D4 de mi revisión, las dos alarmas que **más avisarán de más**. La tanda 2 las corrige, pero seguirán
siendo estadística sin calibrar.
**Cambio:** sacar `campana_parada_desbocada` de `FACT_KINDS` hasta que la repetición (N1) dé menos de una al mes por
cuenta. Mejor: partirla por evidencia. Si la campaña no sirve según el **estado que da Google** (`primary_status`
distinto de apta, o presupuesto o pago caído), es hecho; si se deduce de las impresiones, es estadística. `lanzamiento`
puede seguir urgente, pero sin tarea automática hasta calibrar.
**Archivos:** `lib/ads/avisos-rules.ts` (y la evidencia de la regla 4, que ya toca la tanda 2). **Esfuerzo:** S.

**A3 · P1 · Los avisos no dicen dónde ir ni qué hacer.**
**[verificado]** `alerts.ts:270-274`: título, hasta cuatro líneas y «Responde en Google Ads → Hoy». Sin enlace (no hay
ninguna URL de la aplicación en `lib/ads`), sin número de cuenta y sin botones, aunque `notifyMember` los admite
(`team-bridge.ts:83`) y las tareas ya los usan (`avisos-tasks.ts:77`).
**Cambio:** (1) enlace directo a `…/dashboard/ads/hallazgos/<id>` y número de cuenta en el mensaje y en el correo;
(2) botones «✅ Ya está», «🙋 Lo hago yo» y «⏰ Mañana», que llaman a `respondToFinding` con el permiso de quien pulsa;
(3) al responder por cualquier vía, `closeNotice` quita los botones.
**[supuesto]** La URL pública existirá ya en el núcleo para los correos; no lo he comprobado.
**Archivos:** `lib/ads/alerts.ts`, `avisos-tasks.ts`, `decisions.ts`. **Esfuerzo:** S (enlace) + M (botones).

**A4 · P1 · Fuera de lunes a viernes de 09:00 a 19:00 no avisa nadie, ni de lo que quema dinero.**
**[verificado]** `schema.ts:5130-5131` y `alerts.ts:77`: todas las interrupciones, también los hechos, esperan a la
ventana. La pausa de emergencia está apagada por defecto. Una página caída el viernes a las 19:05 gasta hasta el lunes a
las 09:00: unas 62 horas.
**Cambio:** «guardia» configurable: los hechos con exposición ≥ X € al día salen también fuera de horario, a quien se
elija (por defecto el dueño), de 09:00 a 21:00 en fin de semana. Apagada por defecto.
**Esfuerzo:** S-M. **Línea roja:** no técnica, pero **decide Enric**: es interrumpir a personas fuera de su jornada.

**A5 · P1 · No hay acuse ni escalado, y la ventana es la de la cuenta, no la de la persona.**
**[verificado]** La ventana de interrupciones es la de Madrid (`alerts.ts:70`, `:77`); la zona de la persona solo se usa
para el parte (`:231`). Un hecho urgente no espera a «Empiezo» (`team-bridge.ts:95`). Las fichas tienen por defecto la
zona de Santo Domingo (auditoría, I4). **[supuesto]** Si Eury trabaja con ese horario, un urgente de las 09:00 de Madrid
le llega a las 03:00-04:00 y nadie lo atiende hasta su mañana.
Y en cualquier caso: si quien lo recibe no responde, no pasa nada más. El hallazgo sigue abierto en Hoy.
**Cambio:** (1) un hecho urgente fuera del horario de su destinatario va **también** al dueño; (2) hecho urgente sin
respuesta en 60 minutos de horario: al dueño con «X no ha respondido»; (3) el tiempo hasta la primera respuesta se guarda
(sirve a G7 y a la idea 5).
**Archivos:** `lib/ads/alerts.ts`, `avisos-rules.ts`, `avisos-store.ts`. **Esfuerzo:** M. **Decide Enric** junto con A4.

**A6 · P1 · El correo no tiene tope ni agrupación, y no hay causa común.**
**[verificado]** `alerts.ts:160-168`: un correo por hallazgo y persona. Una incidencia de Google que abra «parada» en 20
cuentas son 20 correos y, por A1, 20 mensajes de Telegram. La causa común existe solo dentro del diagnóstico.
**Cambio:** construir G8 **antes** de encender avisos y agrupar el correo por persona en ventanas de 15 minutos.
**Archivos:** `lib/ads/findings.ts`, `alerts.ts`. **Esfuerzo:** S-M.

**A7 · P1 · La tarea llega a ClickUp sin contexto y se queda huérfana.**
**[verificado]** `decisions.ts:74-75`: título, líneas de evidencia y una frase fija. Sin número de cuenta, campaña,
enlace al hallazgo ni pasos. Si los datos resuelven el hallazgo, la tarea sigue abierta sin ninguna nota (decisión del
diseño, punto 5).
**Cambio:** descripción con cuenta, campaña, enlace al hallazgo, enlace a Google Ads (G4) y «Qué hacer» (los pasos que ya
escribe cada regla). Al resolverse solo: comentario por la bandeja de salida, «la herramienta ya no lo ve desde el día D;
comprueba y cierra». Nunca cerrar la tarea.
**Archivos:** `lib/ads/decisions.ts`, `avisos-tasks.ts`. **Esfuerzo:** S-M. **Línea roja:** no (ClickUp interno, por
`ops_clickup_outbox`).

**A8 a A10 · P2**

| # | Qué pasa | Dónde | Cambio | Esf. |
|---|---|---|---|---|
| A8 | **Matriz sin punto de partida.** 15 filas por cada persona, más tareas, y solo «copiar de…» (búsqueda de «recomendad» y «plantilla» en la vista: sin resultados). Enric tiene que decidir unas 40 casillas en frío | `ADS/ajustes/avisos/avisos-tareas-view.tsx` | Botón «Reparto recomendado»: hechos al gestor por Telegram y al dueño por correo; estadísticos al parte del gestor; técnicos al dueño. No guarda hasta pulsar «Guardar» | S |
| A9 | **El «gestor de la cuenta» depende de un dato que quizá no esté.** Sale del responsable del servicio `google_ads` de la ficha (`avisos.ts:10`, `:42`). Sin él, todo cae al dueño. La pantalla enseña qué le falta a cada persona, no a cada cliente | `avisos.ts`, vista | Lista «Cuentas sin gestor de Google Ads: N» con enlace a cada ficha | S |
| A10 | **La aprobación se puede saltar y no caduca.** Aprueban dueño o admin, pero «Encargar» lo pulsa cualquiera con permiso de edición y cierra la propuesta. Una propuesta sin decidir no recuerda nada | `avisos-tasks.ts:112-145`; `decisions.ts:55-65` | Decirlo en la pantalla; propuesta pendiente más de 24 h: al parte del dueño | S |

---

## 3. Backlog completo hasta «listo para conectar»

### 3.1 Qué entra y qué no

**Entra de la revisión:** U6-U17, D5 con G1, G4, G7, G8 (sube a P1: es requisito de A6), D10, D11, D12, D13, tres de
G6 (conflictos de negativas existentes, enlaces de sitio rotos, vista de fragmentos), U18-U26, U28-U32, y de P3 solo
tres: el aviso «SIMULADO» en Leads, el resumen semanal que casa cuentas por prefijo de nombre (puede mezclar datos de dos
clientes) y el código muerto de `ReviewForm`.

**Descartado, con motivo:**

| Qué | Motivo |
|---|---|
| G6 · ratio de gasto desperdiciado | Con menos de 30 conversiones al mes el ratio baila solo; sería una cifra más que explicar a Eury sin acción asociada |
| G6 · prueba de anuncios con significación | Ninguna de estas cuentas tiene volumen para que un test termine en menos de tres meses |
| G6 · curva de madurez de conversiones | La cubren N2 y la tabla de retrasos del diagnóstico |
| D14 · campos dudosos de la API | No es trabajo de código ahora: lo resuelve la sonda el primer día (§4, paso 3) |
| G10 · TrueClicks en paralelo | Línea roja (un tercero en cuentas de clientes). Se sustituye por la auditoría manual de 3 cuentas de §4 |
| U27 · tablas en móvil | **[supuesto]** Eury trabaja en escritorio; A3 resuelve el caso del móvil, que es responder a un aviso |
| Resto de P3 | Estética o casos que no han ocurrido |

**Ya en construcción (tanda 2, no se repite):** D3, D4, D6, D9, G3, D7, D8.

### 3.2 Tandas

Cada tanda son tres lotes que no comparten archivos. Las tandas van en orden; dentro de una, los lotes en paralelo.

#### Tanda 3 · «Que no falle ni calle» (requisito duro para conectar)

| Lote | Puntos | Archivos | Esf. | Línea roja |
|---|---|---|---|---|
| **3A · Cupo y descarga** | R1, R2, R3, R5, R7, R8, N4 | `lib/ads/client.ts`, `store.ts`, `sync.ts`, `register.ts`, `queries.ts`, `compat.ts`, `settings.ts`, `audit.ts`, `terms.ts`, `plan.ts`, `signals.ts` (solo la clase de cupo), `ADS/ajustes/ajustes-view.tsx`, `compat-view.tsx`, esquema y migración | L | Migración aditiva (una columna): permitida, el arnés pregunta |
| **3B · Avisos que llegan bien** | A1, A2, A3, A6 (con G8), A7, A9, R6 (a-d) | `lib/ads/alerts.ts`, `avisos-rules.ts`, `avisos-store.ts`, `avisos-tasks.ts`, `avisos.ts`, `decisions.ts`, `health.ts`, `findings.ts`, `ADS/ajustes/avisos/*` | L | No |
| **3C · Calibración y medición** | N1, N2, N3, N5 | `lib/ads/replay.ts` (nuevo), `finding-rules.ts`, `signal-rules.ts`, `findings-store.ts`, `landing.ts`, `form-check.ts`, `ADS/ajustes/calibracion-view.tsx` (nuevo), `ADS/ajustes/page.tsx` | L | No |

Notas: 3C toca `finding-rules.ts`, así que empieza cuando la tanda 2 esté fusionada. 3A y 3C tocan `register.ts`: cada
uno añade un trabajo en un bloque propio; fusionar 3A primero. 3B no toca `finding-rules.ts` (el plan de envío nuevo va
en `avisos-rules.ts`).

#### Tanda 4 · «Hoy en treinta segundos» (lo que más horas ahorra a Eury)

| Lote | Puntos | Archivos | Esf. | Línea roja |
|---|---|---|---|---|
| **4A · Hoy, Cartera y tarjeta** | U6, U8, U9, U12 (Cartera), G4, P3 del resumen semanal | `ADS/page.tsx`, `finding-card.tsx`, `task-proposals.tsx`, `ADS/cartera/*`, `lib/ads/links.ts` (nuevo), `views.ts`, `term-views.ts` | M-L | No. G4 necesita una sesión real para sacar los parámetros de la URL: hasta entonces queda con la degradación de U5 |
| **4B · Ficha de cuenta y navegación** | U7, U11, U12 (ficha), U14, U16, U17 | `ADS/layout.tsx`, `loading.tsx`, `error.tsx` (nuevos), `ADS/cuentas/[accountId]/page.tsx`, `review-script.tsx`, `revision-ui.tsx`, `audit-section.tsx`, `signals-section.tsx`, `account-actions.tsx`, `planificacion/plan-section.tsx` | M-L | U16 toca `components/app-shell/nav.ts` (interfaz común): una línea, avisar |
| **4C · Núcleo: cola y despliegue** | R4, R9 | `lib/core/jobs.ts`, `scripts/deploy.sh`, `lib/ads/findings.ts` y `diagnostics.ts` (solo recibir la señal) | M | **Sí, núcleo**: protocolo de decisión y auditoría antes de construir |

Nota: 4C no comparte archivos con 3A-3C salvo `findings.ts` (3B). Si Enric da el visto bueno antes, puede adelantarse a
la tanda 3 dejando R9 para después.

#### Tanda 5 · «La subasta explicada y la herramienta que aprende»

| Lote | Puntos | Archivos | Esf. | Línea roja |
|---|---|---|---|---|
| **5A · Cuota y profesor de subasta** | D5, G1, D12, y los textos de U10 de planificación | `lib/ads/share.ts` (nuevo), `queries.ts`, `sync.ts`, `store.ts`, `plan-rules.ts`, `plan-store.ts`, `revision-views.ts`, `ADS/cuentas/[accountId]/visibility-section.tsx` (nuevo), `planificacion/page.tsx`, esquema y migración (`ads_campaign_share`) | L | Migración aditiva (tabla nueva): permitida |
| **5B · Avisos útiles y reglas pendientes** | G7, D10, D11, D13, A4 y A5 si Enric los aprueba | `lib/ads/usefulness.ts` (nuevo), `finding-rules.ts`, `rules.ts`, `audit-rules.ts`, `thresholds.ts`, `alerts.ts`, `avisos-rules.ts`, `ADS/aprendizaje/page.tsx` | M-L | A4 y A5: decisión de Enric |
| **5C · Un solo idioma** | U10 (resto), U18, U19, U25, U26 | `lib/ads/glossary.ts`, `format.ts` (nuevos), los `*-labels.ts`, `ADS/cuentas/[accountId]/mes/page.tsx`, `terminos/term-batch.tsx`, `audit-section.tsx`, `signals-section.tsx`, `ADS/leads/leads-ui.tsx`, `finding-card.tsx`, `cartera-table.tsx` | M | No |

#### Tanda 6 · «Pulido antes de abrir»

| Lote | Puntos | Archivos | Esf. | Línea roja |
|---|---|---|---|---|
| **6A · Términos y Leads** | U13, U15, U22, U23, U28, U32, vista de fragmentos (G6), «SIMULADO» en Leads | `ADS/cuentas/[accountId]/terminos/*`, `ADS/leads/**`, `lib/ads/term-store.ts`, `term-views.ts`, `lead-views.ts` | M | No |
| **6B · Ajustes, acuerdo y mes** | U29, U20, U21, U24, U30, U31, A8, A10 | `ADS/ajustes/alertas-view.tsx`, `escrituras-view.tsx`, `ADS/ajustes/avisos/*`, `acuerdo/*`, `revision-ui.tsx`, `signals-section.tsx`, `plan-section.tsx` | M | No |
| **6C · Auditoría y carga** | Conflictos de negativas existentes y enlaces de sitio rotos (G6), R10, R11, `ReviewForm` muerto | `lib/ads/audit-rules.ts`, `audit-queries.ts`, `audit.ts`, `sim.ts`, `tests/`, `store.ts`, `account-actions.tsx` | M | No |

**Qué es de verdad requisito.** Para conectar la primera cuenta: tanda 2 y tanda 3. Las tandas 4 y 5 hacen falta antes
de que Eury reciba avisos, y se pueden construir durante las dos semanas de sombra. La tanda 6 no bloquea nada.

### 3.3 Lo que tiene que decidir Enric

| # | Decisión | Por qué es suya |
|---|---|---|
| E1 | Pedir a Google el acceso **Basic** del token de desarrollador | Trámite externo con su cuenta; **[supuesto]** tarda días. Sin él, R1 y R2 son obligatorios y las 25 cuentas van justas |
| E2 | R4 (cola y despliegue) | Núcleo |
| E3 | A4 y A5: guardia fuera de horario, escalado y a quién | Interrumpe a personas fuera de su jornada |
| E4 | Dónde trabaja Eury y con qué horario (zona de su ficha) | De eso depende A5 y la hora de su parte |
| E5 | G9: lead de prueba de extremo a extremo (idea 1 de §5) | Línea roja: escribe en la web y el CRM de un cliente |
| E6 | Copia de seguridad externa antes de tener datos reales de clientes | Infraestructura y coste |
| E7 | Subir los huecos del trabajador de 3 a 5 | `docker-compose.prod.yml` |
| E8 | Migraciones aditivas de 3A y 5A | Permitidas; el arnés pregunta al tocar el esquema |

---

## 4. Lista de comprobación del «día de la cuenta real»

Las cifras de «aceptable» son criterio propuesto, no medidas: **[supuesto]** todas.

### Antes (la semana anterior)

1. Acceso Basic pedido (E1). Si no ha llegado, se conecta igual, pero con el paso 6 limitado a 5 cuentas.
2. Cuenta de servicio de **lectura** añadida a la MCC con acceso de solo lectura. La de escritura, todavía no.
3. Fichas: id de Google Ads en cada cliente; servicio `google_ads` con responsable (A9); CPL máximo acordado o
   provisional en las 5 primeras cuentas; dominios y correos de la agencia en Ajustes (para clasificar autores).
4. Ficha de Eury: usuario, correo, Telegram vinculado, zona y horario reales (E4).
5. Interruptores: avisos apagados, escrituras apagadas, pausa de emergencia apagada, diagnóstico en sombra, tareas en
   «no». Tope propio en 2.500.
6. Copia de seguridad del día comprobada.
7. Elegir las dos primeras cuentas: una de Búsqueda con 30-60 leads al mes y una con PMax. Mejor si una usa número de
   desvío de Google y la otra no.

### Día 0 (unas dos horas, Enric con Claude)

| Paso | Qué | Aceptable |
|---|---|---|
| 1 | Pegar la clave y «Probar conexión» | Sin error. Si lo hay, el mensaje dice si es clave, MCC, token o proyecto |
| 2 | Descubrir cuentas | Aparecen las de la MCC, **sin seguir** (R2). Moneda y zona correctas en todas |
| 3 | **Sonda** contra las dos cuentas (N4) | Consultas críticas: 100 %. Aisladas: anotar cuáles fallan y qué control dejan sin comprobar. Variante de fechas identificada. Si falla una crítica, **parar aquí** y arreglarla |
| 4 | Seguir solo las dos cuentas y esperar la primera pasada | Estructura: mismo número de campañas activas y mismos presupuestos que en Google Ads |
| 5 | Comparar 7 días de coste, clics y conversiones por campaña con Google Ads | Coste y clics ±1 %; conversiones ±2 % (por la atribución tardía) |
| 6 | Uso del cupo por tipo de trabajo tras la primera pasada | Primera pasada menos de 60 por cuenta, sin el histórico |
| 7 | Histórico de 180 días | Completo en menos de una hora; el resto sigue en segundo plano |

### Días 1 a 3

| # | Qué | Aceptable |
|---|---|---|
| 8 | **Coste en operaciones** de 24 h con 2 cuentas | 75-90 por cuenta. Más de 100: revisar antes de añadir cuentas |
| 9 | **Cobertura**: control frente a suma de campañas, 14 días | Como mucho 1 día de 14 incompleto por cuenta. Si falla más, mirar campañas eliminadas y tipos que el total incluye |
| 10 | Retraso del dato horario (guardar la hora H cada hora, una semana) | Menos del 1 % de las horas tarda más de 2 h. Si no, subir `HOURLY_LAG_HOURS` (`findings.ts:26`) |
| 11 | Zona y cierre del día | El día «completo» aparece hacia las 03:00 de la cuenta; sin días duplicados |
| 12 | Autores del historial: un cambio desde la interfaz, uno desde Editor, una recomendación aplicada a mano | Los tres bien clasificados; apuntar qué devuelven `user_email` y `client_type` |
| 13 | Llamadas | La cuenta con número de desvío tiene filas; la otra dice «no mide llamadas», no «bien» |
| 14 | Acciones de conversión heredadas de la MCC | Aparecen con su dueño y la regla de medición las evalúa |
| 15 | Auditoría de entrada, leída por Enric contra la cuenta | Ningún control en «mal» que sea falso. Los «no comprobado», explicados |
| 16 | **Repetición de 90 días** (N1) en las dos cuentas | Interrupciones: menos de 1 por cuenta y mes. Parte: menos de 4 decisiones por cuenta y semana. Si hubo una caída real conocida, la habría detectado |
| 17 | El parte del dueño sale aunque no haya nada (R6a) y el aviso técnico sale en sombra (R6b): cortar la descarga 3 horas a propósito | Llega el aviso técnico; al reanudar, se cierra solo |

### Días 3 a 7: de 2 a 25 cuentas

18. Añadir 5 cuentas. A las 24 h, proyección = operaciones por cuenta × 25. Seguir solo si queda por debajo del 70 % del
    cupo (2.000 con Explorer). Si no: bajar las métricas a 3 pasadas (R1.4) o esperar a Basic.
19. Añadir el resto en dos días, por la mañana después de las 09:15 (cupo recién reiniciado).
20. Con las 25: Hoy, Cartera y una ficha cargan en menos de 1 s; el trabajador no acumula trabajos de más de 10 minutos
    de espera (Salud → Cola de trabajos).
21. Auditoría manual de 3 cuentas por Enric o Eury, sin mirar la herramienta, y comparar (sustituye a G10): la
    herramienta debe haber visto al menos el 80 % de lo que vio la persona.

### Dos semanas en sombra (días 3 a 17)

- Todo se calcula y se guarda; no se envía nada salvo el parte del dueño y lo técnico.
- Diez minutos al día: Enric (y Eury desde la segunda semana) marcan cada hallazgo de Hoy como útil o ruido con las
  respuestas normales, y puntúan cada diagnóstico.
- Lote de términos: Eury revisa a mano los términos de 3 cuentas. La herramienta debe proponer al menos el 70 % de lo que
  ella negativizaría y **ninguna** frase que bloquee una búsqueda buena.
- Coste de IA proyectado a un mes: por debajo de 15 $.

### Cuándo se enciende cada cosa

| Cuándo | Qué | Condición |
|---|---|---|
| Día 0 | Técnico (15) y parte del dueño | Siempre |
| Día 5 | Hechos al dueño: la cuenta no sirve, anuncio rechazado con gasto, página caída | Cero falsos en lo que lleven en sombra |
| Día 10 | Los mismos al gestor de cada cuenta | A1 y A3 desplegados; Eury ha recibido su prueba |
| Día 17 | Parte de la mañana a Eury con ritmo, pausado que aportaba, cambio ajeno y lote de términos | Al menos el 60 % marcados útiles en sombra. Un tipo por debajo del 40 % no entra: se recalibra |
| Día 17 | Tareas «con aprobación» para los tres hechos | Reparto guardado y cuentas con gestor |
| Semana 4 | Ceros estadísticos (medición rota, lead que no llega, llamadas) como interrupción | Repetición: como mucho 1 falsa por cuenta y trimestre. La «sospecha» va al parte, no interrumpe |
| Semana 4 | Parada y desbocada | Tanda 2 desplegada y repetición por debajo de 1 al mes por cuenta. Hasta entonces, al parte |
| Semana 5 | Hallazgo 13 (caída de leads con su porqué) | La calibración dice «listo para encender» y al menos 15 diagnósticos puntuados con el 60 % «acertado» |
| Semana 6 | Tareas automáticas en los tres hechos | Cuatro semanas con al menos el 90 % de propuestas aprobadas sin cambios |
| Aparte | Negativas con un clic | Prueba de punta a punta en una cuenta de la agencia: una sola lista, una sola negativa, deshacer la quita, el doble clic no duplica |
| Aparte | Pausa de emergencia | Dos semanas de comprobación de páginas sin una sola «caída» falsa, y la prueba del cortafuegos (403 al robot) sin pausa. Decide Enric |

---

## 5. Lo que haría de esta la mejor herramienta del mundo y no está en el plan

| # | Idea | Qué da | Coste | Riesgo y línea roja |
|---|---|---|---|---|
| 1 | **Lead de prueba de extremo a extremo** (G9): una vez por semana, un lead marcado recorre formulario, CRM y conversión de Google, y la herramienta comprueba que llega a los tres | La única prueba real de que la medición y la entrega funcionan. Convierte dos semanas de espera estadística en un día. Nadie en el mercado lo hace | M | **Línea roja**: escribe en la web y el CRM del cliente y crea una conversión que hay que excluir. Por cliente, con consentimiento y un contacto reservado que el CRM filtre |
| 2 | **Comprobación de la etiqueta con un navegador real**: cargar la página, aceptar el aviso de cookies y ver si se dispara la petición de conversión de Google, sin enviar el formulario | Detecta la medición rota por dentro del gestor de etiquetas y los avisos de cookies mal configurados, que N3 no ve | M-L, y memoria en el servidor | **Línea roja 5**: dependencia nueva y cambio de `Dockerfile`. Falsos negativos si la página bloquea robots |
| 3 | **Cuaderno de cambios con resultado**: cada cambio manual del historial (presupuesto, puja, anuncio, negativa) se evalúa solo a los 14 y 28 días con la estadística que ya existe (`evaluateOutcome`) y se resume por persona y trimestre: «12 cambios mejoraron, 5 neutros, 3 empeoraron» | Convierte la herramienta en un entrenador: Eury aprende qué funciona en sus cuentas, y Enric ve la calidad de la gestión con datos. Ninguna herramienta lo da | M | Sin línea roja. Riesgo: atribuir a un cambio lo que es estacionalidad; enseñar siempre el intervalo y «no concluyente» |
| 4 | **«Explícamelo» en cada hallazgo**: un botón que redacta, con el modelo pequeño y **solo** con la evidencia guardada y el glosario, qué pasa, por qué importa y qué mirar, en tres frases para alguien que no sabe estadística | Es el «profesor» aplicado a todo el módulo, no solo a la cuota. Reduce la dependencia de Enric | S-M; céntimos al mes | Sin línea roja. Riesgo: que invente; se limita a las cifras de la evidencia, pasa examen de prompt y se guarda en caché por hallazgo |
| 5 | **Panel de servicio y traspaso**: tiempo desde el hallazgo hasta la respuesta por cuenta y por persona, revisiones vencidas, y un botón «me voy una semana» que genera el traspaso de cada cuenta (qué está abierto, qué se espera del cliente, qué no tocar) | Enric gestiona por excepción y la agencia deja de depender de una sola persona | M | Sin línea roja técnica. Es un sistema que mide al equipo: diseñarlo con el criterio de motivación del proyecto, como ayuda y no como vigilancia |

---

## 6. Recuento

**Nuevos de este documento:** 27 puntos (12 de robustez, 5 de la tanda 1 y 10 de avisos y tareas). Con los 41 de la
revisión que siguen vivos, el backlog son 68 puntos en cuatro tandas.

| Prioridad | Nuevos | De la revisión que siguen vivos | Total |
|---|---|---|---|
| P0 | 5 | 0 | **5** |
| P1 | 13 (R3-R7, N2-N4, A3-A7) | 17 (U6-U17, D5, G1, G4, G7, G8) | **30** |
| P2 | 7 (R8-R10, N5, A8-A10) | 21 (D10-D13, tres de G6, U18-U26, U28-U32) | **28** |
| P3 | 2 (R11, R12) | 3 | **5** |

**Los tres riesgos más graves:**

1. **El cupo se agota de noche y la mañana sale ciega** (R1, R2): el día de Google acaba a las 09:00 de Madrid y el
   primer día con 25 cuentas no cabe en 2.880.
2. **La herramienta calla cuando falla** (R6, A1): sin hallazgos no hay parte, en sombra no sale el aviso técnico, y lo
   urgente se degrada a resumen a partir del tercer aviso del día.
3. **Se enciende sin haber medido** (N1, A2): no existe la repetición de 90 días, y la alarma más ruidosa está
   clasificada como hecho urgente con tarea automática.
