# Estrategia SEO: especificación de construcción

26 dic 2026. Rama `feature/estrategia-seo`. Plan aprobado por Enric (las siete recomendaciones, sí). Contrato: `lib/seo/estrategia/contrato.ts` y tipos `Strategy*` de `lib/db/schema.ts`. Migración `0125_seo_estrategia.sql`.

## 1. Reglas que no se negocian
- Lo aprobado sigue viviendo en `seo_cycles` (estrategia), `seo_cycle_lines` (apuestas) y `seo_cycle_slots` (trabajos). No hay segunda fuente.
- Solo un administrador aprueba, pide cambios, rechaza y decide un cambio de apuesta. Desaparece la autonomía de editores para esto.
- Aprobar la estrategia aprueba todos sus trabajos: no hay aprobación por meses.
- Apuestas: hasta 8 h/mes, 1; de más de 8 a 20 h, 2; más de 20, 3. Arreglos: máximo entre el 30 % y 2 h/mes.
- Sin objetivo no se aprueba; vale uno provisional. Si falta una cifra pone «sin dato» y no bloquea.
- Las cifras las calcula el código. No hay llamadas de IA nuevas: los motivos salen de reglas con el dato citado o del plan de servicio ya aprobado.
- Proponer nunca crea encargos, tareas ni gasto.
- Nada se da por fallido antes de su plazo; contenido nuevo, antes de la semana 12. Sin trabajo hecho no se juzga el resultado.
- Reseñas: recomendación aparte. Nunca apuesta, nunca hace fallar la estrategia ni a una persona, nunca se atribuyen a la agencia. Sin regalos ni filtrar a los contentos.
- GEO: área vigilada, sin horas propias.
- Un editor (Jesús) ve todo salvo costes y botones de decisión. Deja dudas, cambia temas y orden dentro de una apuesta (queda en versiones) y apunta lo que debe el cliente.
- Nada de datos de otro cliente en el aprendizaje; mínimo 5 casos de 3 clientes.

## 2. Reparto (cada archivo tiene un solo dueño)
| Pieza | Archivos propios |
|---|---|
| A · Propuesta y aprobación | `lib/seo/estrategia/{propuesta,propuesta-rules,areas-rules,caso-rules,objetivo,prevision-rules,aprobar}.ts`, `playbooks.ts`, `ciclos.ts`, `lib/seo/jefe/{ciclos,ciclo-rules}.ts`, `lib/seo/estrategia-actions.ts`, `lib/seo/jefe-actions.ts`, `lib/seo/rumbo/rumbo.ts` |
| B · Seguimiento, cambio y relevo | `lib/seo/estrategia/{seguimiento,seguimiento-rules,cambio,cambio-rules,relevo,avisos,versiones,pasada}.ts`, `lib/seo/estrategia/seguimiento-actions.ts`, `lib/seo/jefe/revision*.ts`, `lib/seo/register.ts` |
| C · Pantallas | `app/(dashboard)/dashboard/projects/[projectId]/{estrategia,rumbo,servicio}/**`, `seo-nav.tsx`, `resumen/**`, `dashboard/seo/{clientes,supervision,jefe}/**`, `lib/seo/cartera/**` |
| D · Reseñas, tareas, dudas y lo del cliente | `lib/seo/resenas/**`, `lib/seo/tareas/**`, `lib/seo/estrategia/{notas,necesidades}.ts` y sus acciones, `lib/seo/tareas-actions.ts`, `dashboard/seo/{_ui,page.tsx}`, `projects/[projectId]/{tareas,local}/**` |
| E · Cierre, historial y aprendizaje | `lib/seo/estrategia/{cierre,cierre-rules,historial,aprendizaje,aprendizaje-rules,resumen-cliente}.ts`, `historial-actions.ts`, `estrategia/historial/**`, `lib/seo/demo/sembrar.ts` |

Mapa Visual, `docs/ESTADO.md`, esquema y migración: solo el coordinador. Cada pieza trae su prueba `tests/seo-estrategia-<letra>.test.ts` y arregla las pruebas antiguas de sus archivos.

## 3. Funciones que se ofrecen unos a otros
Todas: `(tenantId, projectId, …)`, comprueban que el proyecto es de la cuenta y lanzan `StrategyError` con mensaje legible.

**A**
- `propuesta.ts`: `buildStrategy(t, p, opts?: { now?: Date; startsOn?: string; carry?: { lineId: string; bet: StrategyBet }[] }): Promise<StrategyDoc>` (no escribe) · `proposeStrategy(t, p, by, opts?: { kind?: 'inicial' | 'siguiente'; now?: Date; carry?: … }): Promise<string>` · `openProposal(t, p): Promise<ProposalView | null>` (inicial o siguiente; también la aprobada que espera empezar) · `lastProposals(t, p, n)`.
- `aprobar.ts`: `approveStrategy(t, p, proposalId, by): Promise<{ cycleId: string | null }>` (null = empieza al acabar la actual) · `requestChanges(t, p, id, by, reason)` (rehace la propuesta con lo pedido como nota visible) · `rejectStrategy(t, p, id, by, reason)` · `startWaiting(t, p, now?): Promise<string | null>` · `activateBet(tx, …)` para añadir una apuesta a un ciclo (la usa B).
- `objetivo.ts`: `getGoal(t, p): Promise<StrategyGoal | null>` y `saveGoal(t, p, input, by, userId)`. Lee y escribe `est_objectives` del cliente (KPI o hito), nunca una tabla propia. El objetivo provisional lleva la marca en `notes`.
- `ciclos.ts`: `materialize` respeta los temas ya puestos en el hueco (`keyword`, `topic_key`, `target_url`, `finding_ids`) y la prórroga (`extended_until`).

**B**
- `versiones.ts` (PRIMERO, lo usan A, D y E): `addVersion(tx, { tenantId, projectId, cycleId, kind, doc, summary, reason, by }): Promise<number>` (número siguiente bajo candado) · `currentDoc(t, cycleId): Promise<{ n: number; doc: StrategyDoc } | null>`.
- `seguimiento.ts`: `getActive(t, p, now?): Promise<ActiveStrategy | null>` · `currentFigures(t, p): Promise<StrategyFigure[]>` (las mismas claves que el punto de partida de A).
- `cambio.ts`: `openChange(t, p): Promise<ProposalView | null>` · `proposeChange(t, p, lineId, by, opts)` · `decideChange(t, p, id, accept, by, reason)`.
- `relevo.ts`: `relayPass(t, p, now?)` propone la siguiente 14 días antes del final, prorroga hasta 4 semanas lo aprobado, nada nuevo, y arranca la que espera.
- `avisos.ts`: `listAlerts(t, p?): Promise<(AlertView & { projectId: string })[]>` · `raise/resolve`.
- `pasada.ts`: `strategyPass(t, now?)`, una vez al día, en orden: arrancar la que espera → relevo → encargar → seguimiento y avisos → cierre y lecturas (E) → recordatorio de reseñas (D). Un proyecto que falla no para a los demás. Sustituye a `jefeCyclePass`.

**D**
- `resenas/programa.ts`: `getReviewProgram`, `startReviewProgram`, `setReviewProgram`, `addReading`, `markDelivered`, `markReminded`, `reviewPass(t, p, now?)`.
- `notas.ts`: `listNotes`, `addNote`, `answerNote`. `necesidades.ts`: `listNeeds`, `seedNeeds(tx, …)` (la llama A al aprobar), `setNeed`, `addNeed`.
- `tareas/tareas.ts`: cada tarea lleva `cycleLineId`; `TaskView.purpose: TaskPurpose`; «Hecha» admite minutos reales; los trabajos retirados por un cambio de apuesta se cierran con su motivo.

**E**
- `cierre.ts`: `closeCycle(t, cycleId, now?)`, `readDue(t, p, now?)` (seis meses desde el inicio), con `CloseReport` y `ReadReport` en `seo_cycles.close_report/read_report`, `seo_cycle_lines.verdict` y estado `leido`.
- `historial.ts`: `listPast`, `listVersions`, `compareStrategies(t, p, a, b)`. `aprendizaje.ts`: `lessonsFor(t, p): Promise<Lesson[]>`, `trackRecord(t)`.
- `resumen-cliente.ts`: `clientSummary(t, p): Promise<string>` texto llano para copiar; no envía nada.

## 4. Pantalla «Estrategia» (ruta `estrategia`)
Pestaña segunda, tras Resumen. Vistas: **La estrategia** (propuesta por decidir o activa), **Seguimiento**, **Historial**, **Reseñas**, **Rumbo del año** (`servicio`). `rumbo` redirige a `estrategia`. «Mejoras» pasa a llamarse «Arreglos», como apartado de «Qué hacer». Supervisión enseña estrategias por decidir, cambios propuestos y avisos; Clientes enseña el estado de la estrategia de cada uno. A la vista: objetivo, cuatro cifras, apuestas y botones; lo demás, plegado. Presupuestos de texto de `contenido-interfaz`; piezas de `components/ui/piezas.tsx`; claro, oscuro y móvil de 390 px; botones de 44 px.

## 5. Decisiones del coordinador
- Sin IA nueva: el plan preveía que la IA explicara el porqué. Las reglas ya tienen el dato y el motivo, y el plan de servicio aprobado aporta la redacción cuando existe. Coste añadido, 0 $.
- `local_ficha_resenas` conserva la clave (hay historial) y pasa a ser «Ficha de Google», versión 2, sin pedir reseñas.
- Las propuestas antiguas (`seo_jefe_proposals`, tipo `ciclo`) dejan de crearse y caducan al crear la primera de las nuevas. No se borra nada.

## 6. Ajustes tras la revisión de la base (mandan sobre lo anterior)
- **Temas y orden:** de A, en `ciclos.ts`: `setTopic(t, p, slotId, topic, by, reason?)` y `moveTopic(t, p, slotId, week, by)`, con versión y acción `edit`. El único `(line_id, due_week, n)` no es diferible: calcular el `n` libre bajo candado.
- **Necesidades del cliente:** `seedNeeds` solo cuando ya existe el ciclo, nunca con ciclo nulo.
- **Cifras:** una sola función, `lib/seo/estrategia/cifras.ts`, de A: `strategyFigures(t, p, now?)`. La usan A (partida), B (`currentFigures` la reexpone) y E (final).
- **Objetivos:** SEO no escribe en `est_objectives`. A añade al núcleo (`lib/core/capabilities.ts`) `registerClientGoals`/`clientGoals` y lo implementa en `lib/estrategia/register.ts` con `listObjectives` y `saveObjective`. Provisional sin meta = `hito`. Sin cliente en el proyecto, `StrategyError` que dice que hay que asignarlo.
- **Tareas de una apuesta:** D ofrece `tasksOfLine(t, p, lineId)` y `closeTasks(tx, t, ids, reason)`; las usa B.
- **Rutas:** `projects/[projectId]/estrategia/historial/**` es solo de E; el resto de `estrategia/**`, de C.
- **`lib/seo/jefe/metricas.ts`:** de A; lee las propuestas nuevas y pierde la autonomía. C quita sus usos.
- **Toda la cuenta:** A ofrece `listOpenProposals(t): Promise<(ProposalView & { projectId: string })[]>`, con estrategias y cambios.
- `objective_id`, `proposal_id`, `carried_from` y `cycle_line_id` no llevan clave foránea: al leer el objetivo de una estrategia manda `doc.goal`.
