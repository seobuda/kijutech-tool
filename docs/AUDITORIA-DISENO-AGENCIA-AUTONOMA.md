> Auditoría independiente (paso 4 del protocolo) del diseño de la agencia autónoma, hecha por Fable 5.2 con esfuerzo alto el 11 dic 2026. Copia íntegra. El diseño la incorpora en su sección «Auditoría».

# Auditoría independiente (Fable 5.2) de `docs/DISENO-AGENCIA-AUTONOMA.md`

Auditado contra el código de `feature/agencia-autonoma`. La rama ya va por `60e9cb7e`; el documento no ha cambiado desde `f705a050`. Solo lectura, nada editado ni ejecutado en contenedores.

**Veredicto corto:** la fase 1 se puede construir tras arreglar G1, G2 y G3. La fase 4 no debe empezar hasta resolver G4. Cada hallazgo lleva [V] si está verificado en el código u [O] si es opinión.

## GRAVES

**G1. La migración `0102` ya está cogida [V].**
- Evidencia: `feature/agente-web` (commit `208e7c47`, 01:45 de hoy) trae `0102_web_agente.sql`, con `idx 102` y `when 1799930000000` en `_journal.json`. Esa rama no está fusionada aquí.
- Problema: choca con `0102_agencia_fase1.sql` en número, en el diario y en `schema.ts`. Drizzle se salta sin avisar una migración cuyo `when` no supere al último aplicado.
- Arreglo: reservar ya los números (por ejemplo, agencia 0103–0106). Quien fusione segundo renumera y pone un `when` estrictamente mayor antes de migrar.

**G2. «Enviar siempre pasa por una persona» no lo impone el código [V].**
- Evidencia: `escribir_al_cliente` no pasa por `proposeOrRun`; llama a `createClientMessage` (`lib/core/platform.ts:42-57`). La aprobación depende de `tenants.comms_approval_default` y `clients.comms_approval` (`lib/core/comms.ts:76-84,103`; `comms-rules.ts:43-47`). Con «nunca», el correo se encola y sale solo (`comms.ts:134-135`).
- Problema: el enganche de clases en `proposeOrRun` no toca la única herramienta `enviar`. Solo 9 de las 11 herramientas de cambio pasan por el motor; `seo_proponer_cambio_plan` tampoco. En la fase 4 un jefe autónomo podría escribir a un cliente sin persona.
- Arreglo: en `createClientMessage`, forzar la aprobación cuando `author.kind === 'agente'`, con su prueba. Corregir §0.4 y §4.1 para decir qué herramientas quedan fuera del motor.

**G3. `actualizar_cliente` clasificada «interno» borra datos de cliente [V].**
- Evidencia: admite `quitar` (contactos, locales, activos, competidores) y estado «baja» (`agent-capabilities.ts:689-701`). El ejecutor llama a `deleteContact`, `deleteLocation`, `deleteAsset` y `deleteCompetitor` (`client-write.ts:488-491`).
- Problema: «interno» permite autonomía y «hacer» al vencer el plazo. Es el camino lateral a «borrar», y contradice la lista de «nunca».
- Arreglo: clasificar por contenido de la acción, no por herramienta: `classOfAction(tool, data)`. Un plan con `remove` no vacío o «baja» pasa a `borrar`. Añadir prueba.

**G4. Los topes de gasto de la fase 4 se pueden saltar [V].**
- IA fuera de `callAI` y `runAgent`:
  - `operaciones/transcribe.ts:58`;
  - `agentes/voice.ts:105,159`;
  - `engine.ts:245-260` (`summarize`);
  - las capas 0, 1 y 4 de clustering;
  - todos los embeddings (`knowledge.ts`, `seo/mapa`, y los que añaden las fases 2 y 3).
- Los modelos sin precio guardan coste `NULL` (`engine.ts:95-96`, `gateway.ts:343`), que suma cero.
- `GoalStepKind.run` no devuelve coste. Los pasos SEO gastan IA y DataForSEO por dentro, y `spent_usd` solo suma el `runAgent` del jefe. El tope de 5 $ por objetivo no ve lo caro.
- Arreglo: una función `assertBudget(tenantId)` del núcleo llamada en todos esos puntos, con una barrera que falle si alguien llama a un proveedor sin ella. Tratar `NULL` como coste estimado. `run()` debe devolver `costUsd`, o `ai_jobs` debe llevar una referencia al objetivo.

## MEDIOS

**M1. La delegación no saca a Enric del embudo [V].**
- `proposeOrRun` avisa siempre al dueño al crear la propuesta (`agent-capabilities.ts:145-167`). Lo mismo hacen el aviso de correos a clientes y las propuestas de Ads. `owner_sla` le seguirá recordando lo delegado.
- Arreglo: consultar la regla antes del aviso de origen, o aceptar el aviso doble y decirlo en el documento.

**M2. La estadística de confianza se contamina [V/O].**
- Una aprobación por plazo o por delegado queda como `aprobado` y cuenta igual en la escalera. Además `decideAction` y `decideAgentTool` solo admiten `via: 'telegram' | 'panel'` (`agent-actions.ts:155`, `agent-capabilities.ts:179`).
- El botón de subida actual no caduca ni recalcula al pulsar (`autopilot.ts:189-192`), y `ap:to` lo heredaría.
- Arreglo: columna nueva anulable `decided_how` (persona, delegado, plazo, ia). `getTrustStats` cuenta solo las decisiones del dueño. `ap:to` reevalúa al pulsar y caduca a los 7 días.

**M3. Los permisos son más laxos que lo que dice el diseño [V].**
- `setToolAutonomyAction` es de `admin` y acepta cualquier nombre de herramienta (`agent-capabilities-actions.ts:16-20`).
- El panel de automatizaciones es de `admin` (`automation-actions.ts:44`). Cualquier admin apaga `agencia_presupuesto` o baja `promoteMin`.
- Las reglas de aprobación también son de `admin`, incluida la que delega `core.client_message`.
- Arreglo: `isInboxOwner` para subir autonomía, para reglas de clases enviar, gastar, publicar y borrar, y para `agencia_presupuesto` y `agencia_confianza`. Tope por clase en `setToolAutonomy`.

**M4. «Apagado» no es idéntico al comportamiento actual en cinco puntos [V].**
- `emitDecision` llega a `recordCorrection` sin interruptor: escribiría `agt_corrections` y pagaría embeddings.
- `verifyAfterExec` y el texto nuevo al modelo («hecho y comprobado») no llevan puerta explícita.
- `REVIEWER_OPTIONS` es estático (`reviewers.ts:71-73`). «Registrar solo si `aiStage`» no es posible por cuenta, y la opción saldría en el selector de encargos.
- Los procesos de la cola necesitan una fila en `job_schedules` (`core/jobs.ts:218-235,304-335`). O se crean siempre, con trabajos vacíos cada 15 o 60 minutos, o falta quién los crea al encender. No existe un gancho de «interruptor cambiado».
- `runActionVerify` no tiene puerta.
- Arreglo: puerta en cada uno y un registro `onSwitchChange` en el núcleo, o alta perezosa del proceso.

**M5. Las asignaciones no tienen compensación ni carreras cerradas [V/O].**
- `applyDefault` no reclama la fila de forma atómica.
- `approveProposal` lanza `AdsDecisionError` (`avisos-tasks.ts:150-176`). `approvePlanItem` lanza `PlanError` o devuelve `ok:false` dejando la propuesta pendiente (`plan.ts:208-212`). La asignación quedaría «decidida» con la cola pendiente, huérfana.
- `unique(tenant, source, item)` impide reasignar algo que se reabre (`reopenPlanItem`).
- Si el plazo vence mientras alguien escribe el motivo de un rechazo, se ejecuta «hacer».
- Las colas sí son atómicas por sí mismas (verificado en las cuatro), así que no hay doble ejecución; el fallo es de contabilidad y de huérfanos.
- Arreglo: reclamo con `WHERE status='abierta' AND stage=:n`. `ok:false` pasa a `error` y escala al dueño, sin bucle. Único parcial `WHERE status='abierta'`. Plazo en pausa con nota pendiente. No aplicar «hacer» si el aprobador estaba ausente o sin notificar.

**M6. Firmas y datos que no son como dice el diseño [V].**
- `approveProposal(tenantId, id, who: Approver, via, overrides)`; `discardProposal` no admite `'automatica'`.
- `approvePlanItem` necesita `projectId`.
- El botón de Ads exige usuario web con rol `edit` (`avisos-tasks.ts:202-217`). Eury no lo tiene, así que el criterio del paso 1.6 no se cumple tal cual.
- `crear_encargo` crea varios encargos (`agent-capabilities.ts:462-469`); un `ref` único no sirve.
- La bandeja de salida usa los estados `pendiente`, `hecho` y `fallido` (no «enviado»), y `enqueueOutbox` devuelve `void`.
- `runAgent` no acepta herramientas por ejecución; usa `agent.tools` (`engine.ts:135`).
- `callAI.model` solo se respeta con Anthropic (`gateway.ts:300`). `judge_model` de otro proveedor se ignoraría; hay que usar `requireProvider` y guardar el modelo de la respuesta.
- `ops_telegram_pending` tiene PK `chat_id`, `kind varchar(20)` y ninguna columna para la asignación (`schema.ts:1739-1752`). Falta una columna en la migración.
- `ops_notifications.kind` tiene CHECK cerrado (`schema.ts:1605`): usar `digest`.
- `ops_settings.key` es `varchar(100)`; la clave herramienta más agente puede pasarse.

**M7. El CHECK de `agt_memories` rompe el borrado de usuarios [V por esquema].**
- `decided_by` apunta a `users` con «set null». Al borrar al usuario que aprobó, el CHECK (`trust='externo' AND status='activo' AND decided_by IS NULL`) falla.
- Arreglo: basarlo en `decided_at` o en una columna `human_approved`.

**M8. El juez manda datos de clientes a otro proveedor por defecto [O].**
- Hoy eso solo ocurre con la IA de reserva, ante un fallo (`gateway.ts:382-394`).
- Arreglo: por defecto, otro modelo de Anthropic. Otro proveedor solo por rúbrica, tras la decisión de Enric.

**M9. La fase 3 tiene poca materia y sin procedencia en las reglas [V/O].**
- Los rechazos no llevan motivo (`decideAction` no tiene nota). La corrección de `email_reply` (flujo `ag:`) no emite evento.
- `agt_skills` no tiene marca de confianza. El texto de `before/after`, que puede incluir correo de cliente, entraría en el prompt que redacta reglas.
- `agt_messages` solo guarda conversaciones del dueño (`inbound.ts:39`), lo cual es bueno. Pero no registra si el turno leyó webs.
- Arreglo: emitir desde `email_reply`, motivo opcional en `at:no`, y marca «derivada de contenido externo» visible al aprobar.

**M10. La cola se puede atascar y duplicar turnos [V].**
- Hay 3 huecos y los chats comparten cola (`jobs.ts:419-423`).
- El tiempo máximo por defecto es 300 s y no cancela el trabajo (`jobs.ts:375-381`). El reintento lanzaría un segundo turno con el primero vivo, con herramientas ejecutadas dos veces.
- `dedupeKey goal:<id>` impide encolar el turno siguiente desde dentro del propio trabajo (`jobs.ts:125`).
- Arreglo: `maxConcurrent 1`, `maxAttempts 1`, `timeoutS` explícito, siguiente turno solo por `next_run_at`, y el mecánico sin esperar dentro del trabajo.

**M11. El mecánico nace casi inútil [V].**
- Solo 6 prompts tienen examen (tres de Ads, uno de Operaciones, dos del Jefe SEO). Ninguno corresponde a los 4 entregables de la primera tanda, así que todo saldría «fallida: sin examen».
- El examen no contiene el caso que falló: «probada» solo mide que no empeora.
- Arreglo: posponer el paso 2.3 o añadir el caso fallido al examen.

**M12. El orden de construcción tiene un paso que no cierra [V].**
- El paso 1.2 mete los 8 interruptores. `check-architecture-map.js:33-36,75` exige su entrada en el mapa y que los archivos citados existan.
- Resultado: o se citan archivos que aún no existen, o quedan interruptores muertos de las fases 2 a 4 en el panel.
- Arreglo: cada interruptor entra en el paso que construye lo que lo usa.
- El criterio del paso 4.3 exige IA, DataForSEO y ClickUp reales: hay que definirlo en modo simulado.

**M13. Delegar puede enseñar datos solo del dueño [V].**
- El resumen de `crear_cliente` incluye el contrato si lo pidió el dueño (`agent-capabilities.ts:678`). Hay tipos marcados `ownerOnly` (`para-ti.ts:20-35`).
- Arreglo: que cada fuente declare si es delegable y dé un resumen reducido.

## MENORES
- `ApprovalItem.area` mete nombres de módulos en un tipo del núcleo: usar `string` [V].
- Habría dos tarjetas de presupuesto (`ai_budget` avisa, `agencia_presupuesto` corta): enlazarlas [V].
- Ninguna de las 16 tablas registra retención. Las copias de texto escapan a `aiTextDays` [V].
- «Estuvo mal (deshacer)» no deshace nada: cambiar el texto [O].
- Falta `onDelete` en varias FK a `users` [V].
- El relleno con `UPDATE` y el índice GIN son aditivos y están bien. El `CREATE INDEX` no es concurrente (tiempo sin medir) [V].

## Lo que sí cuadra [V]
- **Arquitectura:** las 4 tablas `ai_` pasan la barrera (`TABLE_PREFIXES`, línea 398; `lib/ai` es núcleo, línea 39). No he encontrado ningún import de módulo a módulo ni de núcleo a módulo en lo propuesto.
- **Registros:** viven en `globalThis` y `wireApp()` corre en web y en trabajador, así que `readSwitch` no falla en abierto en producción.
- **Telegram:** solo chats privados, miembro por `chat_id`, secreto del webhook con `timingSafeEqual`. El esquema `dl:<uuid>` con comprobación del asignado es correcto.
- **CHECK existentes:** `decided_via` admite `agente`; `client_memory` admite `propuesto` y `agente`.
- **Funciones citadas:** existen `registerJobKind`, `registerProcess`, `agentJobCreator`, `workSource().createTask`, `proposeChange`, `notifyOwner` y las funciones SEO.

## Bloque H: la base no basta para el bucle completo
- **No hay marca de «proyecto propio» [V]** (`schema.ts:64-86`). «Solo proyectos propios» no se puede imponer, y `seo.articulo` (clase «preparar») crea un borrador en el WordPress del cliente (`briefs.ts:255-259`). Hace falta una marca, que toca el núcleo y va por protocolo, o una lista cerrada en la orden.
- **Falta esperar por fecha.** «Esperar» solo despierta con tarjetas de persona. 20 turnos y 5 $ de por vida no sirven para meses: hacen falta `wake_at` y topes por periodo.
- **Falta la serie de la métrica** (un valor por turno o una tabla) para el «medir-mejorar».
- **Las tarjetas no tienen fecha programada** para los artículos semanales, y «objetivo del periodo» no está definido.
- **Faltan pasos:** investigación de palabras clave, estructura, enlazado y los `web.*`. El módulo `web` exige tocar `MODULES` y el prefijo `web_` en las barreras.
- Todo es aditivo y conviene meterlo ya en la migración de la fase 4.

## Veredicto
- **Fase 1:** sí, tras G1, G2 y G3, incorporando M2 a M6 dentro de sus pasos.
- **Fase 2:** sí, con M8 y M11.
- **Fase 3:** sí, con M7 y M9.
- **Fase 4:** no, hasta cerrar G4 y M10.
- **Bloque H:** no, hasta añadir la marca de proyecto propio.

Queda para Enric: M3 (qué es solo del dueño), M8 (proveedor del juez) y la marca de proyecto propio.
