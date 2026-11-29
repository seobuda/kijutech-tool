# Google Ads · Avisos y tareas: quién recibe qué, por dónde, y tareas con aprobación (29 nov 2026)

**Estado:** **v2 aprobada por la auditoría** («adelante con cambios»). La sección «Decisión final (v2)», al final,
manda sobre la hipótesis de más abajo.
**Rama:** `feature/ads-avisos-tareas` (desde `main` 03ce4869).

## Petición de Enric (29 nov, literal resumido)

> Los avisos por Telegram, correo y la asignación de tareas deberían controlarse fácilmente desde una sección del módulo
> Ads: recibir yo algunas alertas, asignar otras a Eury, que a mí me lleguen por correo y a Eury por Telegram y correo; y si
> el aviso es algo que pide una tarea, acción o comprobación, crear directamente la tarea, de momento pasando por mi
> aprobación (con opción de aprobación automática o pasando por mí).

Es la propuesta **G2** del informe `docs/ads/REVISION-FABLE-29NOV.md` («los avisos no llegan a quien usa la
herramienta»), ampliada. Enric da el OK a tocar el núcleo para esto.

## Lo que ya existe (verificado en el código)

- **Avisos de Ads:** `lib/ads/alerts.ts`. Tienen modo sombra, horario laboral, un tope de interrupciones al día, un parte
  de la mañana con corte 5 + 3 y los técnicos por el bot de Sistema. Todo va **solo a Enric**, por
  `telegramOutbound().notifyOwner` (`lib/core/capabilities.ts`). Los hallazgos llevan `recipient` `gestor` | `tecnico`.
- **Cola de avisos del núcleo:** `ops_notifications`, con clave única y reintentos. Ya admite destinatario por miembro
  (`for_clickup_user_id`, `for_name`, `chat_id` resuelto al enviar). Operaciones la usa para avisar a cada persona de sus
  encargos. `notifyOwner` (en `lib/operaciones/agent-capabilities.ts`) solo pone al dueño como destinatario.
- **Correo:** el buzón del agente (Resend) solo responde en hilo (`emailOutbound().reply`). El correo a clientes va por
  Comunicaciones, con aprobación. **No existe correo interno al equipo.**
- **Tareas:** `workSource().createTask` del núcleo, que implementa Operaciones contra ClickUp con la caché, el contador y
  la bandeja de salida. Ya lo usan el plan SEO y los briefs. Lista, responsable, fecha y prioridad son opcionales; si
  faltan, los elige Operaciones con sus fichas. También existe `taskOptions` (listas y personas desde la caché).
- **Aprobación:** Para ti (`lib/inicio/para-ti.ts`) ya lee `ads_findings` directamente. Existe el motor de propuestas de
  Operaciones (`proposeChange` y `registerChangeExecutor`, «✅ Hacerlo / ✖️ Descartar» con autonomía por herramienta) y
  los botones de módulo por Telegram (`registerModuleButtons`, prefijo `x:<mod>:`).
- **Tipos de aviso de Ads:** los 15 de la lista cerrada (`KIND_INFO`), más el parte de la mañana y el bloque técnico.

## Tres puntos de vista

1. **Arquitecto de software.** No construir un sistema de avisos nuevo dentro de Ads. Hacen falta dos contratos mínimos y
   genéricos en el núcleo, que mañana sirvan a SEO u Operaciones: `notifyMember` (Telegram a una persona por la misma
   cola) y `teamMail` (correo interno a una persona, también por la cola, con clave única). La tabla de reglas sí es de
   Ads (`ads_alert_routes`). Las tareas van por `createTask`, que ya existe. Riesgo: que el correo meta en
   `ops_notifications` lógica de canal que hoy es solo de Telegram.
2. **Quien gestiona las cuentas (Eury, y Enric como dueño).** Una pantalla, una tabla: filas = tipos de aviso con nombre
   (nunca el número), columnas = personas, y en cada celda «nada / Telegram / correo / los dos». En otra columna, «crear
   tarea: no / con mi aprobación / automática» y a quién se asigna. Además, cada persona con su horario y su tope (el parte
   de la mañana por persona). Riesgo: el ruido. Una tarea por cada hallazgo inunda ClickUp, y el aviso y la tarea de la
   misma causa duplican la interrupción.
3. **Seguridad, costes y operación.** Solo admin edita el reparto (permiso `admin`); cada persona solo ve lo suyo. El
   correo interno va solo a direcciones de usuarios de la cuenta (nunca a un cliente: no es una línea roja de envío). Las
   tareas en ClickUp respetan el límite de 100 peticiones por minuto: crearlas en el momento de aprobar, nunca en bucle.
   Las cuentas simuladas jamás crean tareas reales. La aprobación automática solo para tipos «de hechos» (cuenta que no
   sirve, rechazo, página caída) y apagada por defecto.

## Alternativas

| | Qué es | Coste y esfuerzo | Riesgo | Qué se pierde |
|---|---|---|---|---|
| A. Mínimo (G2 tal cual) | Cambiar el destinatario fijo de Enric a «el gestor» | S | Bajo | No cumple la petición: no hay reparto por tipo, ni canal por persona, ni tareas |
| B. Centro de avisos del núcleo | Una sección de toda la herramienta (Ajustes → Avisos) con reglas para todos los módulos | L. Toca Operaciones, SEO y Agentes, que hoy avisan cada uno a su manera | Medio-alto: rompe flujos que funcionan | Nada de producto, pero retrasa Ads semanas y mezcla módulos congelados (SEO) |
| **C. Panel en Ads + 2 contratos genéricos del núcleo** | `ads_alert_routes` y la pantalla en Ads; `notifyMember` y `teamMail` en el núcleo; tareas por `createTask` | M (2-3 días) | Medio-bajo | Cada módulo configura lo suyo hasta que B tenga sentido; los contratos ya preparan B |
| D. Reutilizar el motor de propuestas de Operaciones para aprobar tareas | `proposeChange('ads_crear_tarea', …)` con la autonomía por herramienta de la pantalla Agentes | S en lo de aprobar | Medio: la autonomía es por herramienta, no por tipo de aviso, y vive en otra pantalla; además exige un `ToolContext` de agente | Encaja como parte de C (botones y bandeja ya hechos), no como alternativa completa |

## Hipótesis de decisión

**C, aprobando las tareas con una bandeja propia de Ads (y no con el motor de propuestas):** reglas en Ads, dos contratos
genéricos en el núcleo y tareas por `createTask`.

- **Reglas (`ads_alert_routes`, migración aditiva):** una fila por (tipo de aviso, persona) con `channels` (telegram,
  email) y `active`. Tipos = los 15, más `parte_manana` y `tecnico`. La persona es un usuario de la cuenta (`users.id`).
  El Telegram se resuelve por su miembro de Operaciones; si no lo tiene vinculado, la celda lo dice y no se puede elegir
  Telegram. Por defecto, todo a Enric por Telegram (igual que hoy), así que no cambia nada hasta que alguien lo toque.
- **Destino dinámico «gestor de la cuenta»** (opcional, si ya existe o es barato): permitiría que lo de las cuentas de
  Eury le llegue a Eury. *Hoy no hay un gestor por cuenta en `ads_accounts`*: se añadiría una columna anulable.
- **Horario y tope por persona:** `alertPlan` ya calcula el tope. Pasa a calcularse por persona, con el estado en
  `ads_settings.state.alerts[userId]`. El horario sigue siendo el de la cuenta (simple).
- **Tareas (`ads_task_rules` + `ads_task_proposals`, aditivas):** por tipo, `mode` (`no` | `aprobacion` |
  `automatica`), `assignee` (persona, o «gestor de la cuenta») y plazo en días. Al abrir un episodio de un hallazgo de un
  tipo con tarea se crea **una propuesta por episodio**, con la clave del aviso. En `aprobacion`, sale en Hoy («Tareas por
  aprobar»), en Para ti y con botones `x:ads:` en el Telegram de quien aprueba (Enric). En `automatica`, se crea al
  momento. Crear = `workSource().createTask` con cliente, título, evidencia, enlace al hallazgo, responsable y fecha. La
  referencia se guarda en el hallazgo (columna `task_ref`, aditiva), que muestra «Tarea creada: …».
  - Si el hallazgo se resuelve antes de aprobar, la propuesta caduca sola.
  - Si se resuelve con la tarea abierta, no se toca ClickUp; la tarjeta dice «resuelto por los datos; la tarea sigue
    abierta».
  - Las cuentas simuladas nunca crean tareas.
  - Automática solo para los tipos de hechos (1, 2, 3, 4, 14, 15); para los estadísticos la pantalla no la ofrece hasta
    que la tasa de alertas útiles (G7) lo avale.
- **Aviso y tarea de la misma causa:** si se crea la tarea, el aviso a la persona asignada lo dice («te he creado la
  tarea …») en un solo mensaje, en vez de dos.
- **Núcleo:**
  - `TelegramOutbound.notifyMember(tenantId, userId, key, html, buttons?, opts?)`: Operaciones resuelve el miembro y
    encola en `ops_notifications`.
  - `teamMail()` con `send(tenantId, { userId, key, subject, html })`: Operaciones lo implementa con el remitente del
    agente (Resend) y una cola con clave única y reintentos. Lo más simple es una columna `channel` (`telegram` | `email`)
    y una `email_to` en `ops_notifications`, aditivas, y una rama de envío por correo en `sendOne`.
  - Correo solo a `users.email` de la cuenta; nunca a direcciones libres.
- **Pantalla:** Google Ads → Ajustes → «Avisos y tareas» (admin): la matriz de avisos, la de tareas, una vista previa de
  «qué le habría llegado a cada persona la última semana» (calculada con los hallazgos guardados, sin enviar nada) y un
  botón «Enviarme una prueba» (solo a uno mismo).

## Lo que se cuestiona

1. **¿Cumple el objetivo final (Operaciones sustituye a un humano, con supervisión)?** Sí. El sistema detecta, crea la
   tarea, la asigna y solo pide aprobación donde Enric quiere. La automática por tipo es el paso de supervisión a autonomía.
2. **¿Coste o riesgo oculto a semanas vista?**
   - Ruido: con 25 cuentas y tareas en los 15 tipos, decenas de tareas a la semana. Mitigan la propuesta por episodio (no
     por evaluación), la caducidad y que la automática solo esté en los tipos de hechos.
   - Correo: Resend tiene límites de envío **[sin verificar el plan contratado]**.
   - ClickUp: cada `createTask` son unas 2-4 peticiones **[estimado]**, despreciable.
3. **¿Hay algo que ya tenemos y no usamos?**
   - El motor de propuestas (D). Se descarta para la aprobación porque su autonomía es por herramienta y vive en
     Agentes; Enric la quiere por tipo de aviso y en Ads.
   - Sí se reutilizan los botones de módulo por Telegram, Para ti y `createTask`.
   - **Por verificar en la auditoría:** si `ops_notifications` y `sendOne` admiten bien un segundo canal, o si es mejor
     una cola de correo aparte en el núcleo.

## Sin verificar

- Límites de Resend del plan actual.
- Si hay más personas con Telegram vinculado además de Enric y Eury (tabla `ops_telegram_members`).
- Si Eury tiene usuario con correo en la herramienta.

## Auditoría independiente (Opus 5.5, esfuerzo alto, 29 nov)

Veredicto: **adelante con cambios**. La forma (C) es correcta y respeta las barreras. Hallazgos:

- **Graves:**
  - **G1:** «Encargar» (`lib/ads/decisions.ts`) ya crea tareas y silencia el hallazgo. Una propuesta aparte duplicaría las
    tareas y dejaría el hallazgo interrumpiendo.
  - **G2:** `createTask` no es idempotente. Hay tres vías de aprobación (web, Para ti y Telegram) y nada reclama la
    propuesta de forma atómica.
  - **G3:** el dueño se reconoce por la conexión de ClickUp y no por `users.id`. Si todo apunta a usuarios, Enric puede
    dejar de recibir avisos, y lo de quien se va se pierde sin avisar.
- **Importantes:**
  - **I1:** sí existe correo interno (`sendInternalEmail` en `lib/operaciones/resend.ts`, con clave de idempotencia).
    Meterlo en `ops_notifications` choca con:
    - la configuración de Telegram;
    - el modo pruebas;
    - la retención por la jornada y la comida;
    - la clave cortada a 200 caracteres;
    - el panel de Salud.
  - **I2:** el estado de aviso es uno por hallazgo y el reparto lo necesita por persona.
  - **I3:** «canal» del hallazgo (interrupción o parte) frente a canal de envío (Telegram o correo).
  - **I4:** zona horaria de cada persona (las fichas usan por defecto Santo Domingo) y la retención no urgente de
    `sendOne`.
  - **I5:** Operaciones ya avisa del encargo nuevo al responsable.
  - **I6:** `createTask` sin lista llama a la IA.
  - **I7:** no hay tarea sin cliente; el tipo 15 es técnico.
  - **I8:** el «gestor» ya existe: es el responsable del servicio del cliente.
  - **I9:** la persona debe ser la ficha de equipo.
  - **I10:** hay que quitar los botones de Telegram una vez decidido.
  - **I11:** no volver a proponer si la tarea de la misma causa sigue abierta.
  - **I12:** nada automático en modo sombra.
- **Menores:**
  - Registro de quién aprobó.
  - Para ti `ownerOnly`.
  - Correo solo a usuarios activos y sin el usuario de pruebas.
  - Guards con pruebas.
  - Matriz agrupada.
  - Filtro «lo mío».
  - Bot de Sistema solo al dueño.
  - Límites de Resend sin verificar.

## Decisión final (v2)

1. **Persona = ficha de equipo** (`ops_team_profiles.id`). De ella salen el usuario (permisos), el miembro de ClickUp
   (Telegram y tareas), el correo (el mismo que usa `jornada.ts`) y la zona horaria. Además hay dos destinos especiales:
   - **«dueño»**: el de siempre, `notifyOwner`, con el bot de Sistema;
   - **«gestor de la cuenta»**: el responsable del servicio de Ads del cliente, sacado de `taskOptions(..., 'ads')` /
     `ops_client_services`.

   En cada casilla, la pantalla dice qué tramo falta (sin usuario, sin Telegram vinculado, sin correo).
   > **Cambio del 29 nov (feature/ads-final-avisos2, veredicto final de Fable):** sin reparto guardado, solo los hechos, el
   > lanzamiento y el técnico van al dueño por Telegram; los estadísticos se quedan en Hoy. Un tipo estadístico con todas
   > sus casillas en «Nada» se calla (estado «silencio»; el parte del dueño lo cuenta). Los hechos, el lanzamiento y el
   > técnico nunca se callan: en «Nada», siguen al dueño. La regla dura de abajo sigue para «había destinatario y no se le
   > puede entregar».
2. **Por defecto, todo a «dueño» por Telegram**, igual que hoy. **Regla dura:** un aviso sin ningún destinatario que se
   pueda entregar va al dueño, y la pantalla lo marca como «sin destinatario válido».
3. **Envío:**
   - Telegram a una persona: contrato nuevo del núcleo `TelegramOutbound.notifyMember(tenantId, clickupUserId, key, html,
     buttons?, opts?)`, que Operaciones encola en `ops_notifications`. Los avisos de hechos (tipos 1-4 y 14) van como
     urgentes: no esperan a «Empiezo» ni a la comida.
   - Correo: contrato `teamMail().send(tenantId, { email, key, subject, html })`, que envuelve `sendInternalEmail`. En modo
     pruebas va a la copia oculta, igual que la jornada.
   - Estado de entrega por persona y canal en una tabla de Ads, `ads_alert_deliveries`, con un índice único (hallazgo,
     destino, canal) y reintentos propios. Sirve también para la vista previa de «qué le llegó a cada uno».
   - Las claves llevan el hash de la causa.
   - `ops_notifications` y `sendOne` **no cambian**.
4. **Canal del hallazgo frente a canal de envío:**
   - Las interrupciones salen al momento por los canales de cada persona.
   - El parte es **por persona**, con solo los tipos que le tocan, a su hora de inicio en **su** zona horaria.
   - El correo no cuenta para el tope de interrupciones.
   - La fila `parte_manana` deja de existir como tipo: es un ajuste por persona (recibir el parte sí o no, y por dónde).
5. **Tareas = la respuesta «encargar»:**
   - Aprobar una propuesta ejecuta exactamente el mismo código que «Encargar»: respuesta, silencio hasta la fecha de
     entrega y referencia.
   - Pulsar «Encargar» a mano cierra la propuesta pendiente.
   - Para no duplicar:
     - `ads_task_proposals` es única por hallazgo;
     - se reclama con `UPDATE … WHERE status='pendiente' RETURNING`;
     - `NewTaskInput` gana `dedupeKey?` (aditivo; Operaciones no crea otro encargo con la misma clave);
     - una propuesta que se quede «creando» no se reintenta sola.
   - **Sin IA:**
     - lista, responsable y fecha salen de `taskOptions` y se pasan explícitos;
     - si el cliente no tiene lista habitual, no hay modo automático.
   - **Nunca hay tarea:**
     - con el tipo 15;
     - en cuentas sin cliente (queda «vincula el cliente o créala a mano»);
     - en cuentas simuladas.
   - **Nada automático en modo sombra:** solo se crean propuestas, visibles en Hoy.
   - La creación va en una tarea del planificador propia que reclama filas, no dentro del bucle de avisos.
   - Antes de proponer, si hay una tarea abierta de la misma causa (`requestStatus`), se enlaza en vez de proponer.
   - El aviso de Ads no anuncia la tarea: eso lo hace Operaciones al responsable.
6. **Aprobar:**
   - Pueden el dueño (`isInboxOwner`) o un admin, comprobado en el servidor y con pruebas.
   - Vías: Hoy («Tareas por aprobar»), Para ti (`ownerOnly`) y botones `x:ads:` en el Telegram del dueño.
   - Contrato nuevo del núcleo `TelegramOutbound.closeNotice(tenantId, key, line)` para quitar los botones cuando se decide
     por otra vía.
   - Registro de quién aprobó, cuándo, por qué vía y con qué resultado.
   - Automática solo en los tipos de hechos 1, 2, 3, 4 y 14.
7. **Pantalla (admin):** Google Ads → Ajustes → «Avisos y tareas».
   - Columnas: personas con ficha enlazada.
   - Filas agrupadas en hechos, estadísticos y técnicos.
   - Acción de grupo «copiar de…».
   - Automática deshabilitada con su motivo cuando no se puede.
   - Vista previa de la última semana sin enviar nada.
   - «Enviarme una prueba», solo al propio usuario.
   - En Hoy, filtro «lo mío».
   - Fuera de las columnas: el usuario de pruebas de desarrollo y los usuarios borrados.
8. **Queda por verificar:** límites de Resend del plan contratado; zona horaria y vínculos reales de Eury.
