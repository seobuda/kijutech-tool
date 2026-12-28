# SEO · Adelantar trabajo y comprobar al momento (28 dic 2026)

Pedido de Enric (28 dic), tras aprobar la primera estrategia real. Construye Opus 5.6. Sin migración.

## Qué falló con el primer cliente

- **A.** Los encargos salieron a nombre de Enric y con fecha 31 dic. `materialize` no pasa lista ni responsable; sin lista,
  `createTask` pregunta a la IA de notas y descarta el responsable y la fecha que recibe.
- **B.** Se volvieron a encargar enlaces que una persona acababa de poner. Las sugerencias siguen en `propuesto` hasta el
  siguiente rastreo, y `ownWork` solo mira eso.
- **C.** Al aprobar no se crean las tareas: lo hace la pasada de 30 minutos. Mientras tanto pone «falta comprobarlo».
- **D.** «Hecha» se comprueba a los 14 días (o más), cuando quien la hizo ya no se acuerda.
- **E.** Lo previsto dura bastante más que lo real (77 minutos frente a 205) y no hay forma de seguir con el cliente.

## Tres puntos de vista

- **Quien ejecuta:** quiere saber en el momento si está bien y, si no, qué falta y dónde. Quiere seguir con un cliente si va lanzado.
- **Quien dirige la agencia:** no quiere vigilar. Quiere ver quién hizo qué y cuándo, y que Mi día no se llene de un cliente.
- **Arquitectura y coste:** leer páginas públicas es gratis, pero hay que ir despacio, con tope y sin fiarse de la caché de la web.

## Alternativas

| Tema | Descartada | Motivo |
|---|---|---|
| Comprobar | Rastreo completo al pulsar «Hecha» | Hasta 500 páginas a una por segundo: no es «en el momento» |
| Comprobar | Solo cola de trabajos | Obliga a sondear desde la pantalla para decir lo mismo |
| Comprobar | No tocar nada | Es justo lo que se pide cambiar |
| Adelantar | Encargar el trimestre entero al aprobar | Llena ClickUp y Mi día; contradice la regla de dos semanas |
| Adelantar | Que el sistema adelante solo | Quita la decisión a la persona y puede gastar horas de contrato sin que nadie lo vea |
| Tiempos | Cambiar las horas ya aprobadas | Lo aprobado es un acuerdo; se corrige lo que se ve y las propuestas siguientes |

## Decisión

### 1. Comprobar al momento

- Pulsar «Ya está hecha» guarda la respuesta. La pantalla pide después la comprobación (`checkTaskAction`, permiso `edit`) y
  muestra «Mirando la web…». Si se cierra el navegador, la pasada de 30 minutos la hace.
- Lectura con `safeFetcher` del núcleo: solo direcciones públicas, como mucho 40 páginas, 4 a la vez, 45 segundos en total.
  Solo páginas de la web del proyecto. Lo que falla se vuelve a leer con un parámetro que se salta la caché.
- Qué se mira, según el trabajo:
  - **Enlaces** (sueltos y de la estrategia): cada origen tiene un enlace normal (sin `nofollow`) hacia el destino. El texto
    distinto no suspende: se dice.
  - **Hallazgos de Salud**: se releen las páginas del hallazgo, se cambian por las nuevas en el último rastreo y se pasan las
    mismas reglas (`auditCrawl` y las de página). Si el hallazgo ya no sale, está arreglado.
  - **Reforzar una página**: la búsqueda está en el título y en el H1 (sin acentos, plurales ni palabras vacías) y la página ha
    cambiado desde el último rastreo. El texto lo juzga una persona: se dice que eso no se mira.
  - **Unir o diferenciar**: una redirige a la otra, o tienen título y H1 distintos.
  - **Artículos**: el paso siguiente ya no está pendiente.
  - **Lo demás** (ficha de Google, enlaces de otras webs…): «Brain no puede ver este trabajo». Se queda como hoy.
- Resultado:
  - **bien** → `verificada`, evento con lo que se miró; las sugerencias de enlace pasan a `hecho`; la propuesta, a `hecha`; la
    intervención se fecha en el momento de hacerla; y su encargo se cierra en ClickUp por la bandeja de salida.
  - **falta** → vuelve a «Por hacer» con la lista exacta de lo que falta y por qué. Botones «Comprobar otra vez» (no vuelve a
    preguntar el tiempo) y «Está bien así» con motivo (queda a nombre de quien lo dice).
  - **no se pudo leer** → sigue «hecha», se dice qué página no respondió y la pasada lo reintenta (tres veces como mucho).
- Un encargo cerrado en ClickUp cuya comprobación falla no vuelve a marcarse hecho solo: manda la comprobación.
- El efecto en Google sigue midiéndose a las semanas de siempre. La pantalla separa «está bien hecho» de «da resultado».

### 2. Encargar bien a la primera

- `materialize` y `briefToTask` pasan lista habitual, responsable de Ajustes SEO (o de artículos) traducido a ClickUp, y la fecha
  de su semana. `createTask` sin lista usa la IA solo para la lista y respeta responsable y fecha si llegan.
- Antes de encargar enlaces: si ese destino tiene una tarea hecha sin comprobar, se espera; si ya están puestos por una tarea, el
  trabajo cuenta como hecho, no como saltado. Una tarea suelta sin empezar del mismo destino se cierra a favor de la estrategia.
- Al aprobar (y al encargar) se crean las tareas en el acto.
- Cambiar el responsable en Ajustes mueve las tareas abiertas que nadie asignó a mano. En ClickUp no: se dice.

### 3. Adelantar

- En Estrategia → Seguimiento, cada trabajo aprobado lleva «Hacer ahora», y cada apuesta «Coger los N siguientes» (de 3 en 3) y
  «Coger todo lo que queda». Permiso `edit`: ya está aprobado, solo cambia cuándo.
- Adelantar mueve el trabajo a la semana actual (queda en versiones), lo encarga y crea su tarea. Como mucho 10 por vez.
- Un contenido adelantado prepara antes su guion: el gasto es el ya aprobado, no uno nuevo.
- Al quedarse sin tareas de un cliente, «Qué hacer» y Mi día proponen seguir: «Quedan 13 trabajos. ¿Coges los 3 siguientes?».
- Mi día enseña como mucho 3 tareas por cliente, salvo lo urgente (vencida o que ha vuelto); el resto se cuenta y se abre en la ficha.

### 4. Tiempos reales

- Por tipo de trabajo, mediana de real ÷ previsto con al menos 5 tareas terminadas (entre 0,25 y 2). Corrige los minutos de las
  tareas nuevas y las horas de las propuestas siguientes. Las horas aprobadas no se tocan.
- Lo previsto de partida se lee de la propuesta o de la receta, nunca del dato ya corregido.

### 5. Quién y cuándo

- «Hecho y su resultado» enseña en cada fila quién la hizo, el día y si está comprobada.

## Hipótesis y dudas

1. **¿Cumple el objetivo?** Sí si quien ejecuta sabe en menos de un minuto si está bien, sin Enric.
2. **¿Qué puede salir mal?** Decir «falta» cuando está bien (caché, enlace en un menú con JavaScript, título legítimo distinto).
   Por eso: relectura sin caché, lista exacta, salida «Está bien así» y nunca suspender lo que no se puede ver.
3. **¿Usamos lo que hay?** Lector del núcleo, reglas de Salud, bandeja de ClickUp y `moveTopic`. Sin tablas nuevas.

## Sin verificar

- Webs que bloqueen a nuestro lector: saldrá «no se pudo leer».
- Cuánto tarda en la práctica con 15 enlaces (se mide en la vista previa).

## Auditoría independiente (Fable 5.2, 28 dic) y lo que cambia

Veredicto: apta con cambios. **Lo de esta sección manda sobre lo anterior.**

1. **Solapes.** «Diferenciar» no se comprueba al momento (los títulos ya eran distintos): espera al rastreo. «Unir» sí: una redirige a
   la otra, y entonces el solape queda `resuelto`.
2. **Hallazgos.** Nada de sustituir páginas en el rastreo entero. Solo se comprueban los que se ven en su propia página o en su grupo de
   páginas repetidas. Lo que depende de otras páginas, del sitemap, de robots o de otra fuente dice «se comprueba en el próximo rastreo»,
   nunca «falta». Solo hay «bien» si la página responde 200 y Google puede indexarla.
3. **Encargo cerrado y comprobación fallida.** Al faltar algo, la propuesta vuelve a `aprobada`, el hueco a `encargado` y la intervención a
   `prevista` y sin encargo (`reopenIntervention`, núcleo): así la pasada horaria no la vuelve a fechar y no hay bucle.
4. **Cerrar el encargo.** `closeTask`, método nuevo y opcional de `WorkSource`; Operaciones lo resuelve con `finishWork`, que respeta la
   revisión, cierra el tiempo y usa la bandeja de salida.
5. **Reforzar.** Se compara con el último rastreo anterior al encargo (título, H1, encabezados y texto). Sin esa foto no se suspende. La
   búsqueda en el título se informa, no suspende.
6. **Enlaces.** La lista encargada se guarda en la propuesta y es la que se comprueba. El mapa compara con el inicio del rastreo.
7. **Una sola vía.** Trabajo de cola `seo.tarea.comprobar`, con clave por tarea; la pantalla espera el resultado. La pasada solo encola.
   Todo efecto va detrás de un cambio condicionado a que la tarea siga «hecha».
8. **Lectura.** 2 páginas a la vez, 40 como mucho. Cada redirección pasa por el lector seguro y debe seguir en la misma web. A las reglas
   llega la dirección original, sin el parámetro.
9. **Adelantar no mueve la semana:** encarga por identificador fuera del horizonte. Como mucho 10 por vez y 3 contenidos. Sin versiones
   nuevas ni retrasos falsos. Con la estrategia en prórroga no se adelanta.
10. **Tiempos.** Al menos 8 tareas de los últimos 90 días y un solo punto de aplicación: los minutos de la tarea. Las propuestas siguientes
    no se tocan aún: haría falta más de una persona y más muestra.
11. **«Está bien así»** lleva su propio nombre en el historial. Un «falta» inmediato no cuenta como «ha vuelto». Una página pintada con
    JavaScript no se puede ver y se dice.
12. Si los enlaces ya los puso una tarea suelta, el trabajo de la estrategia se salta con su motivo; no cuenta como hecho. El encargo de lo
    marcado hace más de 48 h se comprueba, pero no se cierra solo.
13. Reasignar también en ClickUp al cambiar Ajustes queda fuera de esta entrega y la pantalla lo dice.
