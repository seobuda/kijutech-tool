# F2 · «¿Qué hago ahora?»

16 de diciembre de 2026. Intento 1, rama `codex/f2-siguiente-tarea`, base `5ba2933`. Claude Code implementó el cambio y sus pruebas. Codex ejecuta las pruebas en Docker, revisa y guarda el commit. Riesgo propuesto: **medio** (funcionalidad interna reversible y sin efectos externos; lee permisos y tareas). Sin publicar ni activar.

## Qué hace

Cuando una persona del equipo escribe al bot principal «¿Qué hago ahora?» o una variante corta, el jefe de Operaciones responde **sin llamar a la IA**. Solo pasa si el jefe ya está encendido o si Enric lo prueba con `/jefe`. La respuesta incluye una tarea propia, su motivo y el enlace https a ClickUp. Si la persona tiene permiso de edición, añade la ficha del cliente. También ofrece una alternativa o dice que no hay otra.

| Criterio | Cómo se cumple |
|---|---|
| Identidad | Solo el ID de ClickUp que pone el canal (`m.clickupUserId`) y una ficha de equipo **activa** del mismo tenant. La herramienta no tiene parámetros: ni el modelo ni el texto pueden pedir las tareas de otra persona. Sin ID, con un ID desconocido o con una ficha inactiva, responde «no te tengo identificado» y no consulta tareas. |
| Fuente | Reutiliza `getMyTasks`: la misma consulta, la caché por tenant y persona y los espacios seleccionados. No añade llamadas a ClickUp ni a la IA. |
| Exclusiones | Tareas ajenas (sin el ID entre los responsables), terminadas, bloqueadas y pendientes de revisión, ya sea por el estado del encargo o por el de ClickUp. Las bloqueadas y las que están en revisión se cuentan aparte. |
| Orden | Primero el plazo en la **fecha local** de la persona: vencida, hoy, 7 días y después. Luego van las devueltas, la prioridad (de ClickUp o del encargo) y las ya empezadas. A igualdad, decide la fecha y después el ID, para que la misma entrada dé siempre la misma respuesta. |
| Enlaces | Siempre el canónico `https://app.clickup.com/t/<id>` del ID de **esa** tarea (también en la alternativa). Solo se acepta como válido un enlace https de `app.clickup.com` sin credenciales, sin puerto, sin consulta ni fragmento y con la ruta `/t/<id>` del mismo ID; si falta o no vale (otro dominio, `javascript:`, enlace cruzado a otra tarea…), se genera a partir del ID. Sin ID seguro (`[A-Za-z0-9_-]{1,64}`), sin enlace. El texto va escapado. La ficha usa `BASE_URL/dashboard/clientes/<id>` solo con estas condiciones: el cliente está activo o en puesta en marcha en el mismo tenant, el usuario de la ficha de equipo pertenece al tenant y tiene permiso `edit` (el mismo que pide la página). |
| Errores | Si la fuente falla, el mensaje no es «sin opciones». Si la lista llega truncada, se avisa. Si no hay opciones, se indica y se cuentan las tareas sin fecha. |

## Corrección 1 (mismo ID)

Tras la revisión de Codex, Claude Code corrigió sin ejecutar nada:

1. **Enlaces** (`safeTaskUrl(raw, id)` e `isTaskUrlFor`): regla de la tabla de arriba. Antes aceptaba cualquier `*.clickup.com` y cualquier ruta.
2. **`mis_tareas` del jefe ya no busca por nombre.** Llama por el núcleo a la nueva herramienta de Operaciones `tareas_propias` (sin parámetros, `lib/operaciones/next-task.ts`), que resuelve solo por `ctx.actor.clickupUserId` y una ficha de equipo **activa** del tenant del contexto. Misma finalidad: hoy y vencidas, con enlace canónico. Sin ID, ID desconocido o ficha inactiva: no consulta nada. Fuente caída: lo dice (`ok: false`), no «sin tareas». `tareas_propias` se registra en `agent-capabilities.ts` y **no se añade a ningún agente**; `tareas_de_persona` (consultas del dueño) no cambia.
3. **Regresiones nuevas** en `tests/siguiente-tarea.test.ts`: enlaces (credenciales, puerto, subdominio, consulta, fragmento, enlace cruzado, ID inseguro), tarea y alternativa con enlaces cruzados, `mis_tareas` con actor ausente, desconocido o inactivo, tenant del contexto y fuente caída, y dos pruebas de **integración** que atraviesan `getMyTasks` real (caché, filtro por responsable y reparto) con un ClickUp ficticio: `fetch` sustituido que solo responde a la consulta del workspace ficticio y devuelve también tareas ajenas. Una entra por `handleInbound` («¿Qué hago ahora?»); la otra comprueba dos homónimas (mismo nombre, distinto ID). Un espía de `tareas_de_persona` confirma que nunca se usa.

## Corrección final

Codex confirmó que las 17 pruebas pasaban. Tras su revisión, Claude Code corrigió sin ejecutar nada (solo `next-task.ts` y la prueba):

1. **`tareas_propias` por día local.** Antes usaba `data.today` y `data.overdue`, que reparte «Mis tareas» con el día de Madrid, aunque pintaba la fecha local. Ahora junta las cuatro listas (vencidas, hoy, semana, más adelante), quita repetidas, se queda con las propias con fecha y las reparte según `localDay(deps.now(), zona de la ficha)`: igual = hoy, anterior = vencida; posteriores fuera. Orden por fecha e ID.
2. **Ficha de equipo ilegible** en `nextTaskFor`: ya respondía «fuente no disponible» (no «no te conozco») sin consultar tareas; se añade la regresión, también para `mis_tareas`.
3. **Pruebas nuevas** con hora fija: medianoche de Santo Domingo (03:30 y 04:30 UTC) y de Madrid (22:30 y 23:30 UTC, con reparto de listas desfasado y una tarea repetida), y fallo de la ficha. Pendientes de ejecutar en Docker.

## Archivos

- `lib/operaciones/next-task.ts` (nuevo). Contiene el selector puro, el texto, las fuentes inyectables y la herramienta `siguiente_tarea`. Se registra en `agent-capabilities.ts` y **no se añade a ningún agente**.
- `lib/agentes/team.ts`: `isNextTaskQuestion`, que solo acepta el mensaje completo, y el atajo antes de los ajustes y de la IA. No crea un registro de duda.
- `lib/operaciones/my-tasks.ts` y `clickup.ts`: campos opcionales `assigneeIds` y `priority`. Las pantallas actuales no cambian.
- `lib/agentes/process-map.ts`: nota en «Jefe de operaciones».
- `tests/siguiente-tarea.test.ts` (nuevo).

## Pruebas

En `tests/siguiente-tarea.test.ts`, que **está pendiente de ejecutar en Docker** (`docker exec kijutech_app pnpm vitest run tests/siguiente-tarea.test.ts tests/mis-tareas.test.ts tests/equipo.test.ts`), la entrada es `handleInbound`, como un mensaje real de Telegram. Todos los datos son ficticios. Ana está en Madrid con rol de editora. Bruno está en Santo Domingo con rol de lector. Hay además una ficha inactiva y otra cuenta con el mismo ID de ClickUp. La IA y `getMyTasks` se simulan, pero la base de datos es real. Las pruebas comprueban:

- cero llamadas a la IA;
- exclusiones y enlace `javascript:` descartado;
- escape de HTML;
- ficha solo para la editora;
- fecha local dominicana;
- aviso de lista truncada;
- fuente caída frente a sin opciones;
- identidad;
- aislamiento entre cuentas;
- jefe apagado sin respuesta.

## Límites y pendiente

- Resuelto en la corrección 1: `mis_tareas` ya va por ID. Resuelto en la corrección final: su «hoy» y «vencidas» son los del día local de la persona.
- Corrección 1: 17 pruebas pasadas (Codex). Corrección final pendiente de ejecutar: pruebas y tipos los valida Codex.
- Las tareas sin fecha no se proponen. Solo se cuentan y se remite a «Mis tareas».
- La respuesta no se guarda en `agt_team_questions` y no aparece en el informe semanal de dudas.
- Sin comprobar en el servidor ni con ClickUp real. La activación del jefe para el equipo sigue siendo decisión de Enric.

## Reversión

Revertir el commit de esta entrega. No hay migraciones, datos ni ajustes que deshacer.
