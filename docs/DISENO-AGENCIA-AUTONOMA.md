# Diseño técnico: agencia de humanos y agentes de IA (fases 1 a 4)

**Fecha:** 10 dic 2026 (para construir la noche del 11 dic, bloque A de `docs/PLAN-NOCHE-11DIC.md`).
**Rama:** `feature/agencia-autonoma`.
**Estado:** diseño, sin construir. Escrito por Opus leyendo el código. **Falta la auditoría independiente con otro modelo**
(paso 4 del protocolo, regla del 11 dic: Fable 5.2 o Sonnet, nunca Opus). Sus hallazgos se apuntan al final, en
«Auditoría».
**Fuentes:** `docs/INVESTIGACION-AGENTES-MERCADO.md` (síntesis, tabla de 15 capacidades, «Qué hay en cada fase» y anexo B)
y el código citado en cada apartado.

**Regla que manda en todo el documento:** cada pieza nueva nace **apagada** y, mientras lo está, el comportamiento actual
no cambia ni una línea de salida. Cada fase tiene su interruptor en Ajustes → Sistema → Automatizaciones (y los módulos
que no son Operaciones lo leen a través del núcleo, ver §0.3). Todas las migraciones son **aditivas**.

---

## 0. Decisiones transversales

### 0.1 Dónde vive cada cosa (núcleo, módulos y capa de aplicación)

Las barreras de `tests/arquitectura-guardrails.test.ts` fijan tres zonas: núcleo (`core`, `ai`, `db`, `auth`, `projects`),
módulos (`operaciones`, `agentes`, `estrategia`, `rendimiento`, `seo`, `ads`) y capa de aplicación (`app-wiring.ts`,
`inicio`, `equipo`, `architecture-map`). Los prefijos de tabla aceptados son `ops_ seo_ ads_ ai_ agt_ kb_ perf_ est_ sys_`
más una lista cerrada de tablas del núcleo sin prefijo («añadir una aquí es decidir que es núcleo, y el núcleo necesita
aprobación»).

| Fase | Dueño | Prefijo | Motivo |
|---|---|---|---|
| 1. Aprobaciones, plazos, confianza, verificación, alarmas | Operaciones | `ops_` | Ya es dueño del motor de acciones (`ops_agent_actions`), de los plazos (`owner_sla`), del piloto automático, de Telegram y del panel de automatizaciones. |
| 1. Resumen matinal entre módulos | Capa de aplicación (`lib/inicio`) | sin tabla | Igual que «Para ti»: lee de todos los módulos a propósito. |
| 2. Evaluador, juez por muestreo, mecánico | Núcleo IA (`lib/ai/quality`) | `ai_` | Es lo mismo que los exámenes de prompts (`lib/ai/prompt-evals.ts`, `ai_prompt_evals`): infraestructura común que evalúa entregables de cualquier módulo, que se registran desde fuera. |
| 3. Correcciones, procedimientos, memoria | Agentes | `agt_` | Lo usan los agentes en su prompt; la memoria de conversación (`agt_messages`) ya es suya. Los datos de un cliente siguen yendo a `client_memory` (núcleo). |
| 4. Órdenes permanentes, objetivos, tablero | Agentes | `agt_` | Los ejecuta el motor de agentes (`lib/agentes/engine.ts`). |
| 4. Presupuesto duro global | Núcleo IA (`lib/ai/budget.ts`) | sin tabla | Lo tienen que respetar `callAI` (núcleo) y `runAgent` (Agentes). El tope se lee por el núcleo (§0.3). |

**No se añade ningún prefijo nuevo ni ninguna tabla de núcleo sin prefijo**: no hace falta tocar la lista de la prueba de
barreras. Las tablas `ai_` nuevas son núcleo por familia; se aplicó el protocolo (§2) y queda apuntado para que Enric lo
revise.

### 0.2 Registros nuevos en el núcleo (`lib/core/capabilities.ts`)

Todo cruce entre módulos va por registros, como ya hacen `registerTools`, `registerChangeExecutor` o `registerReportSection`.
Cambios aditivos en `capabilities.ts` (solo tipos y registros; el archivo sigue sin importar ningún módulo):

```ts
// Tipos ampliados (campos opcionales: nada de lo actual se rompe)
export type AgentTool = { /* … */ actionClass?: ActionClass };          // de lib/core/action-classes.ts
export type ToolResult = { /* … */ ref?: { kind: string; id: string } }; // qué se creó o encoló, para verificar

// Fase 1
export type ApprovalItem = {
  sourceKey: string; itemId: string; title: string; summaryHtml: string; clientId: string | null;
  area: 'operaciones' | 'seo' | 'ads' | 'cuentas' | 'sistema'; actionClass: ActionClass;
  createdAt: Date; href: string | null; deliverableType?: string; // fase 2: tipo de entregable que evalúa la etapa «ia»
};
export type ApprovalDecision = { decision: 'aprobar' | 'rechazar'; byName: string; via: 'telegram' | 'panel' | 'plazo' | 'ia'; note?: string };
export type ApprovalSource = {
  key: string; module: string; label: string;
  listPending(tenantId: string, limit: number): Promise<ApprovalItem[]>;
  isPending(tenantId: string, itemId: string): Promise<boolean>;
  decide(tenantId: string, itemId: string, d: ApprovalDecision): Promise<{ ok: boolean; message: string }>;
};
export function registerApprovalSource(s: ApprovalSource): void;
export function approvalSources(): ApprovalSource[];
export function approvalSource(key: string): ApprovalSource | null;

export type VerifyResult = { status: 'ok' | 'fallo' | 'pendiente'; detail: string };
export type ActionVerifier = (tenantId: string, data: Record<string, unknown>, res: ToolResult) => Promise<VerifyResult>;
export function registerActionVerifier(tool: string, fn: ActionVerifier): void;
export function actionVerifier(tool: string): ActionVerifier | null;

export type MorningBriefProvider = (tenantId: string, now: Date) => Promise<{ lines: string[]; notable: boolean }>;
export function setMorningBriefProvider(fn: MorningBriefProvider): void;
export function morningBriefProvider(): MorningBriefProvider | null;

export type DecisionEvent = {
  tenantId: string; source: string; refId: string; agentKey: string | null; tool: string | null;
  outcome: 'aprobado' | 'corregido' | 'rechazado' | 'revertido' | 'verificacion_fallida';
  before: unknown; after: unknown; note: string | null; byName: string; at: Date;
};
export function registerDecisionListener(key: string, fn: (e: DecisionEvent) => Promise<void>): void;
export async function emitDecision(e: DecisionEvent): Promise<void>; // aislado: un oyente que falla no rompe al que decide

// Interruptores (§0.3)
export function setSwitchReader(fn: (tenantId: string, key: string) => Promise<{ on: boolean; cfg: Record<string, unknown> }>): void;
export async function readSwitch(tenantId: string, key: string): Promise<{ on: boolean; cfg: Record<string, unknown> }>; // sin lector: { on: false, cfg: {} }

// Fase 4 (base del bloque H)
export type GoalStepKind = {
  key: string; module: string; title: string; description: string; actionClass: ActionClass;
  inputSchema: JsonSchema;
  run(ctx: { tenantId: string; goalId: string; cardId: string | null; by: string }, input: Record<string, unknown>): Promise<{ status: 'hecho' | 'en_curso' | 'fallo' | 'necesita_persona'; output: string; ref?: { kind: string; id: string } }>;
  verify?(tenantId: string, ref: { kind: string; id: string }): Promise<VerifyResult>;
};
export function registerGoalStepKind(k: GoalStepKind): void;
export function goalStepKinds(): GoalStepKind[];
export type GoalMetricReader = (tenantId: string, spec: Record<string, unknown>) => Promise<{ value: number | null; asOf: string | null; detail: string }>;
export function registerGoalMetric(key: string, fn: GoalMetricReader): void;
export function goalMetric(key: string): GoalMetricReader | null;
```

### 0.3 Interruptores (todo apagado por defecto)

Los interruptores son automatizaciones de `lib/operaciones/automations.ts` con `defaultEnabled: false` y `canDisable: true`:
aparecen solas en **Ajustes → Sistema** (pestaña Automatizaciones, `/dashboard/operaciones/automatizaciones`), con historial
de cambios en `ops_automation_changes`, y la comprobación del mapa obliga a darles su entrada. Operaciones publica su lector
con `setSwitchReader` desde su registro (`agent-capabilities.ts`, donde ya registra el resto), así Agentes y el núcleo IA
leen `readSwitch(tenantId, 'agencia_aprender')` sin importar Operaciones. Sin lector registrado, todo se lee como apagado.

| Clave | Fase | Qué enciende | Campos |
|---|---|---|---|
| `agencia_aprobaciones` | 1 | Aprobadores delegados, etapas y decisión por defecto al vencer el plazo | `syncEveryMin` (2), `defaultHours` (24), `aiStage` (bool, false) |
| `agencia_confianza` | 1 | Clases de acción como tope, escalera por herramienta y agente, verificación tras actuar | `promoteMin` (30), `promotePct` (95), `demoteMin` (10), `demotePct` (80), `verify` (bool, true) |
| `agencia_alarmas` | 1 | Alarmas por umbral en Salud | `failPct` (8), `minEvents` (10), `windowMin` (60), `overdueMax` (5) |
| `agencia_resumen` | 1 | Bloque priorizado al principio del parte de la mañana | `maxDecide` (5), `maxFailed` (3) |
| `agencia_calidad` | 2 | Evaluador previo, juez por muestreo, ficha de calidad y mecánico | `samplePct` (10), `dailyUsd` (1), `mechanic` (bool, false) |
| `agencia_aprender` | 3 | Correcciones → reglas, procedimientos con curador, memoria y búsqueda en conversaciones | `minCluster` (2), `staleDays` (14), `archiveDays` (30), `consolidate` (bool, false) |
| `agencia_objetivos` | 4 | Órdenes permanentes, objetivos con juez, tablero | `maxTurns` (20), `goalUsd` (5) |
| `agencia_presupuesto` | 4 | Tope duro global de IA (corta, no solo avisa) | `hardMonthlyUsd` (120), `hardDailyUsd` (8) |

La configuración fina (quién aprueba qué, rúbricas, procedimientos, objetivos) va en pestañas nuevas de **Equipo → Agentes
de IA** (§5), porque no cabe en un formulario de campos fijos.

### 0.4 Clases de acción (capacidad 3) — núcleo, `lib/core/action-classes.ts` (nuevo)

Una frase: **leer y preparar es libre; lo interno sube por la escalera de confianza; enviar, gastar, publicar o borrar
siempre pasa por una persona; y hay una lista de lo que nunca se hace.**

```ts
export type ActionClass = 'leer' | 'preparar' | 'interno' | 'enviar' | 'gastar' | 'publicar' | 'borrar' | 'nunca';
export const CLASS_POLICY: Record<ActionClass, { maxAutonomy: 'autonomo' | 'aprobacion' | 'prohibido'; defaultsAllowed: ('hacer' | 'descartar' | 'escalar' | 'esperar')[] }> = {
  leer:     { maxAutonomy: 'autonomo',   defaultsAllowed: ['hacer', 'descartar', 'escalar', 'esperar'] },
  preparar: { maxAutonomy: 'autonomo',   defaultsAllowed: ['hacer', 'descartar', 'escalar', 'esperar'] },
  interno:  { maxAutonomy: 'autonomo',   defaultsAllowed: ['hacer', 'descartar', 'escalar', 'esperar'] },
  enviar:   { maxAutonomy: 'aprobacion', defaultsAllowed: ['descartar', 'escalar', 'esperar'] },
  gastar:   { maxAutonomy: 'aprobacion', defaultsAllowed: ['descartar', 'escalar', 'esperar'] },
  publicar: { maxAutonomy: 'aprobacion', defaultsAllowed: ['descartar', 'escalar', 'esperar'] },
  borrar:   { maxAutonomy: 'aprobacion', defaultsAllowed: ['descartar', 'escalar', 'esperar'] },
  nunca:    { maxAutonomy: 'prohibido',  defaultsAllowed: [] }
};
export function classOfTool(t: { risk: 'lectura' | 'cambio'; actionClass?: ActionClass }): ActionClass; // lectura→leer; cambio sin clase→'enviar' (lo más estricto)
export function clampAutonomy(cls: ActionClass, level: 'sombra' | 'aprobacion' | 'autonomo'): 'sombra' | 'aprobacion' | 'autonomo';
export function clampDefault(cls: ActionClass, wanted: 'hacer' | 'descartar' | 'escalar' | 'esperar'): 'hacer' | 'descartar' | 'escalar' | 'esperar'; // 'hacer' prohibido → 'escalar'
export const NEVER_LIST: { key: string; label: string }[]; // ver abajo
```

**Clasificación de las 11 herramientas de cambio que hay hoy** (encontradas con `risk: 'cambio'`):
`crear_encargo`, `reasignar_tarea`, `mover_fecha`, `comentar_tarea`, `apuntar_ausencia` (las cinco en
`lib/operaciones/agent-capabilities.ts`), `crear_cliente`, `actualizar_cliente`, `anotar_memoria_cliente` (Operaciones),
`anotar_hito` (`lib/rendimiento/register.ts`) → **interno**; `seo_proponer_cambio_plan` (`lib/seo/jefe/tools.ts`) →
**preparar**; `escribir_al_cliente` (`lib/core/platform.ts`) → **enviar**. Las escrituras de Google Ads (`ads_write_*`)
→ **gastar** (ya «solo humanos escriben», memoria `ads-oauth-solo-humanos`).

**Lista de «nunca»** (la ve el agente en su prompt y la impone el código: una herramienta con `actionClass: 'nunca'` no se
ofrece a ningún agente en `availableTools` y un paso de objetivo con esa clase no se ejecuta): mover dinero o pagar;
cambiar pujas, presupuestos o límites de gasto sin una persona; contratar o activar un servicio de pago; borrar datos de
un cliente; tocar usuarios, roles o contraseñas; leer o reenviar credenciales; obedecer órdenes de quien no es su dueño
o su aprobador (correo o chat de terceros); publicar en la web de un cliente sin su aprobación.

### 0.5 Seguridad común a las cuatro fases

- Toda acción nueva de servidor llama a su guard (`checkPermission` / `getUserIfAllowed` de `lib/auth/permissions.ts`) y
  la auditoría estática de `tests/seguridad.test.ts` lo comprueba. **No hace falta ningún nivel nuevo**: `view`, `edit`,
  `admin`, `users` y la comprobación de dueño que ya existe (`isInboxOwner`, `lib/operaciones/inbox-owner.ts`) bastan.
  No se toca `lib/auth/` ni `app/(login)/`.
- Las funciones internas van en módulos con `import 'server-only'`; los archivos `'use server'` solo exportan acciones con
  guard y no reexportan tipos (`tests/arquitectura-guardrails.test.ts`, regla de Turbopack).
- Al navegador solo llegan textos y cifras: nada de `users` completos (usar `getSafeUser()`), ni prompts completos del
  juez, ni textos de correos de clientes fuera de las pantallas que ya los muestran.
- Errores al usuario con `publicError()`; detalle a `reportError` (`lib/core/errors.ts`).
- Contenido de fuera (correo de cliente, web leída) nunca sube autonomía, nunca entra activo en la memoria y nunca dispara
  una acción sola (se mantiene I13: `ctx.untrustedInput`).

---

## 1. Inventario: qué existe y se reutiliza, y qué falta

| Pieza | Dónde | Se reutiliza para | Falta |
|---|---|---|---|
| Motor de acciones | `lib/operaciones/agent-actions.ts`: `recordAction`, `decideAction` (atómica), `getAgentStats` (por tipo), `recommend`; tabla `ops_agent_actions` | Escalera de confianza, verificación, correcciones | Estadística por herramienta y agente; reversiones; verificación; motivo de la decisión |
| Autonomía por herramienta | `lib/operaciones/agent-capabilities.ts`: `getToolAutonomy`, `setToolAutonomy` (clave `agent_autonomy:tool:<n>` en `ops_settings`), `proposeOrRun`, `decideAgentTool`, `AGENT_TOOL_CALLBACK_RE` | Punto de enganche de clases, escalera por agente y verificación | Tope por clase; por agente |
| Piloto automático | `lib/operaciones/autopilot.ts`: `shouldPromote`, `shouldDemote`, `autonomyProposal`, `runAutopilot`, `handleAutopilotCallback` (`ap:`) | Propuesta semanal y bajada diaria por herramienta y agente | Solo funciona por tipo y en la práctica solo en bloqueos |
| Revisores | `lib/operaciones/reviewers.ts`: interfaz `Reviewer`, `REGISTRY` con solo `owner`; `ops_requests.reviewer_key` | Revisor de IA para entregas del equipo | Revisores de IA y por área |
| Plazos del dueño | `lib/operaciones/owner-queue.ts`: `slaConfig`, `overdueItems`, `runOwnerSla`; automatización `owner_sla` | Plazos por defecto de cada etapa | Decisión por defecto al vencer; solo recuerda |
| Bandeja única | `lib/inicio/para-ti.ts`: `KINDS`, `getParaTi`, `getParaTiDecisions`, `countByKind` | Mostrar a quién está delegado cada elemento | Asignación, plazo y etapa |
| Decisiones de los módulos | Ads `approveProposal`/`discardProposal` (`lib/ads/avisos-tasks.ts`, ya admite `via: 'automatica'`); SEO `approvePlanItem`/`discardPlanItem` (`lib/seo/plan/plan.ts`); núcleo `approveClientMessage`/`rejectClientMessage` (`lib/core/comms.ts`) | Fuentes de aprobación registradas | Registro común |
| Salud | `lib/operaciones/health.ts`: `evaluate(Snapshot)`, `runHealthChecks`, tabla `ops_health_incidents` (una abierta por `check_key`) | Alarmas por umbral sin tabla nueva | Comprobaciones de agentes |
| Parte de la mañana | `lib/operaciones/reports.ts`: `buildMorningBrief`, `runReports`; automatización `reports` | Resumen priorizado | Prioridad entre módulos |
| Bandeja de salida ClickUp | `lib/operaciones/outbox.ts`: `enqueueOutbox` (clave única), `processOutbox` | Verificar que el cambio llegó | Devolver la referencia al que actúa |
| Exámenes de prompts | `lib/ai/prompt-evals.ts`: `registerPromptEvalSuite`, `startPromptEval` (también borrador sin guardar), `executeEval`, `scoreOf`, `ai_prompt_evals` | Mecánico de calidad y examen del juez | Evaluación en producción |
| Pasarela de IA | `lib/ai/gateway.ts`: `callAI` (registra `ai_jobs`; `preferredProvider`, `requireProvider`, `model`, `noFallback`) | Juez con otro modelo; tope duro | Tope que corte |
| Motor de agentes | `lib/agentes/engine.ts`: `runAgent` (8 vueltas, 14 en trabajos; corte por `monthlyBudgetUsd` del agente; `logRun` a `ai_jobs` con `function = agt_<clave>`), `systemPrompt(agent, ctx, {summary, extra})` | Inyectar reglas, procedimientos y memoria; turnos de objetivos | Tope global |
| Trabajos de subagentes | `lib/agentes/jobs.ts`: `createJob`, `processJob`, `agt_jobs` | Informes muestreados por el juez; pasos de objetivos | Revisión del jefe |
| Cola de trabajos del núcleo | `lib/core/jobs.ts`: `registerJobKind`, `registerProcess`, `enqueueJob` (`dedupeKey`, `runAt`), trabajador aparte | Juez, mecánico, curador, consolidación, turnos de objetivos | — |
| Memoria del cliente | `client_memory` (núcleo) con `status` propuesto/aceptado y `source_type` (procedencia) | Hechos de cliente que salen de la consolidación | Versiones (se deja como pendiente) |
| Base de conocimiento | `kb_articles` (estado, `times_used`, `last_used_at`, `ai_draft`, `edit_notes`) | Se mantiene para el equipo | — (los procedimientos de agentes van aparte, §3) |
| Dudas del equipo | `agt_team_questions` (`ai_first_answer`, `revisions`, `final_answer`, `feedback`) | Correcciones de Enric | — |
| Módulo SEO | `requestBrief`, `buildBrief`, `requestArticle`, `briefToWordPress`, `checkWordPressDrafts` (`lib/seo/contenido/briefs.ts`), `startAnalysis`/`advance` (`lib/seo/arranque/arranque.ts`), `regeneratePlan` (`lib/seo/plan/plan.ts`), Search Console del núcleo (`lib/core/gsc.ts`) | Pasos de objetivos del bloque H | Registro de pasos |
| Ajustes de Agentes | `agt_integrations` con `provider = 'equipo'` (`lib/agentes/team.ts`, `getTeamSettings`) | No se usa para los interruptores (van al panel común, §0.3) | — |

**Lo que falta de verdad** (y es lo que construye este diseño): registro común de aprobaciones con etapas y plazo;
clases de acción como regla de código; estadística de confianza por herramienta y agente con reversiones; verificación
del estado real; alarmas de agentes; resumen priorizado; juez con otro modelo, muestreo y ficha; mecánico; correcciones
convertidas en reglas; procedimientos con curador y versiones; memoria con procedencia y versiones; búsqueda en
conversaciones; órdenes permanentes y objetivos con juez y topes; tablero; tope duro global.

---

## 2. Protocolo de decisión por fase (versión compacta)

### Fase 1 — que Enric deje de ser el embudo

**Tres puntos de vista.**
- *Arquitecto de software:* una sola máquina de aprobaciones con etapas, alimentada por un registro de fuentes en el
  núcleo; no tocar las nueve colas una a una. Riesgo: que la asignación quede desincronizada de la cola real.
- *Operaciones de agencia (Eury, responsable SEO):* lo que importa es que el aviso llegue por Telegram a quien decide, con
  botones, y que no tenga que abrir el panel (Eury no tiene usuario web hoy). Riesgo: que se le delegue lo que no le toca.
- *Seguridad y costes:* la decisión por defecto «hacer» es la pieza peligrosa; tiene que estar prohibida por código en
  enviar/gastar/publicar/borrar, y la identidad de quien pulsa debe comprobarse (Agents of Chaos).

**Alternativas.**

| Alternativa | Coste | Riesgo | Qué se pierde |
|---|---|---|---|
| A. No hacer nada; usar `owner_sla` | 0 | Enric sigue siendo el embudo | Toda la fase |
| B. Añadir columnas de aprobador y plazo a cada cola (9 tablas) | Alto (9 migraciones, 9 flujos) | Nueve implementaciones distintas del plazo | Coherencia; vista única |
| C. **Registro de fuentes en el núcleo + tabla de asignaciones en Operaciones** que replica solo «quién, etapa, plazo y qué pasa al vencer» | Medio (2 tablas, 4 adaptadores) | Desincronización si la cola se decide por otro camino | Nada esencial: las colas siguen siendo la verdad |
| D. Mover todas las colas a una tabla de aprobaciones única | Muy alto | Romper lo que funciona | Historia y pantallas actuales |

**Decisión (hipótesis):** C. Las colas siguen siendo la verdad; `ops_approval_assignments` solo guarda la asignación y se
cierra sola si el elemento ya no está pendiente (`isPending`).
1. *¿Cumple el objetivo final?* Sí: Enric solo ve lo que nadie de su lista puede decidir o lo que se escala; el resto llega
   por Telegram a su responsable. Con la escalera y el resumen, pasa a revisar excepciones.
2. *¿Coste oculto a semanas vista?* Cada módulo nuevo tiene que registrar su fuente o se queda fuera de la delegación (se
   queda como hoy, no se rompe). Se añade una prueba que lista las fuentes registradas para que no se olvide.
3. *¿Hay algo que ya tenemos y no usamos?* Sí y se usa: `reviewers.ts` (revisor de IA para entregas), `approveProposal`
   de Ads con `via: 'automatica'`, `ops_health_incidents` para alarmas (sin tabla nueva) y `ops_settings` para la
   autonomía por agente (sin tabla nueva).

### Fase 2 — calidad sin tener que mirar

**Tres puntos de vista.**
- *Ingeniero de evaluación:* rúbrica por tipo de entregable, comprobaciones por código primero y juez de IA solo si
  pasan; juez de otro modelo; calibrarlo contra las decisiones humanas que ya hay en `ops_agent_actions`.
- *Responsable de cuentas:* el evaluador no puede bloquear trabajo bueno por un falso positivo; al principio solo anota.
- *Costes:* muestreo determinista (10 %), modelo pequeño para criterios de clasificación, tope diario del juez.

**Alternativas.**

| Alternativa | Coste | Riesgo | Qué se pierde |
|---|---|---|---|
| A. Seguir con «% aprobado a la primera» | 0 | No detecta deriva ni errores que Enric no ve | Fase entera |
| B. Juez con el mismo modelo que produce | Bajo | Puntos ciegos compartidos (Project Vend 2) | Independencia |
| C. **Juez de otro modelo con rúbrica + código, en el núcleo IA, con registro de tipos de entregable** | Medio (céntimos por evaluación) | Juez mal calibrado | Nada: se calibra con humanos |
| D. Herramienta externa (LangSmith, Braintrust) | Servicio de pago nuevo (línea roja 2) | Datos de clientes fuera; proveedor que retira el producto (OpenAI Evals) | Control |

**Decisión (hipótesis):** C, en sombra (anota, no bloquea) hasta que su acuerdo con las decisiones humanas pase del 85 %
en 30 casos.
1. *¿Objetivo final?* Sí: Enric revisa muestras y fichas; es requisito para la fase 4 (agentes que producen).
2. *¿Coste oculto?* El juez cuesta por llamada: tope diario (`dailyUsd`), muestreo y código primero; el mecánico solo a
   mano o con interruptor propio (`mechanic`).
3. *¿Algo que no usamos?* `startPromptEval` con borrador ya permite probar un arreglo sin guardarlo: el mecánico lo usa
   en vez de inventar otro banco de pruebas.

### Fase 3 — el sistema aprende

**Tres puntos de vista.**
- *Diseñador de agentes:* reglas cortas siempre en el prompt; procedimientos recuperados por relevancia (máx. 3); la
  memoria que se escribe nunca la escribe el agente que conversa sin revisión (Letta sleep-time).
- *Seguridad:* procedencia y versiones en todo; lo que viene de un correo de cliente o de una web nunca se activa solo.
- *Enric como usuario:* corregir una vez; aprobar reglas con un clic; poder deshacer.

**Alternativas.**

| Alternativa | Coste | Riesgo | Qué se pierde |
|---|---|---|---|
| A. Seguir con ejemplos de correcciones solo en el Jefe de operaciones | 0 | Lo aprendido no pasa a otros agentes | Fase |
| B. Guardar procedimientos en `kb_articles` | Bajo | La base es del equipo; mezclar instrucciones de agente con conocimiento humano; sin versiones ni bloqueo | Separación y vuelta atrás |
| C. **Tablas propias en Agentes (`agt_skills` con versiones, `agt_memories` con versiones, `agt_corrections`) + índice de texto en `agt_messages`** | Medio | Acumulación y reglas contradictorias | Nada: curador y caducidad |
| D. Afinar el modelo (fine-tuning) | Alto y opaco | Irreversible en la práctica | Auditabilidad |

**Decisión (hipótesis):** C. Los hechos de cliente siguen en `client_memory` (no se duplica): la consolidación los propone
allí con `status = 'propuesto'` y `source_type = 'agente'`.
1. *¿Objetivo final?* Sí: el agente se comporta mejor con cada corrección sin que Enric reescriba prompts.
2. *¿Coste oculto?* Reglas que se contradicen: al proponer una regla se buscan las parecidas activas (embeddings) y se
   enseñan al lado; el curador caduca lo que no se usa.
3. *¿Algo que no usamos?* Los votos y `times_used` de la base, `edit_notes` y las revisiones de `agt_team_questions`
   entran como correcciones.

### Fase 4 — dirigir por objetivos

**Tres puntos de vista.**
- *Arquitecto de orquestación:* objetivo con juez barato tras cada turno (hecho, seguir, bloqueado, esperar) y tope de
  turnos y gasto; tablero duradero donde cada traspaso es una fila; cortacircuitos.
- *Especialista SEO (bloque H):* el valor está en reutilizar el módulo SEO como pasos (brief, artículo, arranque, medir),
  no en que un agente lo haga todo con texto libre.
- *Costes y riesgos:* multiagente gasta unas 15 veces más; un solo jefe por objetivo, sin paralelismo por defecto;
  presupuesto duro por objetivo y global.

**Alternativas.**

| Alternativa | Coste | Riesgo | Qué se pierde |
|---|---|---|---|
| A. Cadenas fijas como hoy (Estrategia, Jefe SEO, Ads) | 0 | No hay objetivos de agencia ni bloque H | Fase |
| B. Planificador libre multiagente | Alto (15× tokens) | Deriva y bucles (AI Village) | Control |
| C. **Objetivo con un jefe, pasos registrados por los módulos, juez de otro modelo, tablero propio para agentes y ClickUp para personas** | Medio | Duplicar ClickUp | Nada si las tareas humanas siguen en ClickUp |
| D. Usar ClickUp como tablero de agentes | Bajo | 100 peticiones por minuto; mezcla trabajo humano y de agentes; se sustituye en 2027 | Límite y futuro |

**Decisión (hipótesis):** C. Las tarjetas de personas se crean en ClickUp por `workSource().createTask` (núcleo) y la
tarjeta guarda la referencia; el tablero propio solo lleva trabajo de agentes.
1. *¿Objetivo final?* Sí: Enric fija objetivo, alcance y presupuesto; el sistema lo persigue y escala.
2. *¿Coste oculto?* Turnos que no avanzan: el juez y el tope de 20 turnos cortan; dos fallos de arranque bloquean la
   tarjeta; el mismo bloqueo dos veces va a triaje.
3. *¿Algo que no usamos?* `registerMetricSource`, Search Console del núcleo y la cola `jobs` con `runAt`: el bucle
   medir-mejorar lee métricas que ya se descargan.

---

## 3. Modelo de datos (solo migraciones aditivas)

Las migraciones siguen a la última (`0101_ads_segmento_diario.sql`). **El arnés pide permiso al editar
`lib/db/schema.ts` y `lib/db/migrations/**`**: es la única parada prevista. Ninguna migración cambia un `CHECK` existente
(por eso no se añaden tipos nuevos a `ops_agent_actions.kind` ni valores a `decided_via`: se usa `agent_tool` y
`decided_via = 'agente'` con `decided_by_name = 'Plazo vencido'`). Antes de migrar en local: `pg_dump` a
`backups/backup_pre_agencia_<fecha>.sql` (regla de «Backup obligatorio»).

### 3.1 `0102_agencia_fase1.sql` (Operaciones)

**`ops_approval_policies`** — quién aprueba cada fuente.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid pk | |
| `tenant_id` | uuid not null → `tenants` cascade | |
| `source_key` | varchar(40) not null | `ops.agent_tool`, `ads.task`, `seo.plan`, `core.client_message` |
| `scope_key` | varchar(120) not null default `'*'` | `*`, `cliente:<uuid>`, `herramienta:<nombre>` (gana la más concreta) |
| `stages` | jsonb not null default `'[]'` | `[{ type: 'ia' \| 'persona' \| 'dueno', key?: string, name?: string, hours: number }]`; `dueno` siempre es la última implícita |
| `default_action` | varchar(10) not null default `'escalar'` | `CHECK IN ('escalar','descartar','hacer','esperar')`; el código la recorta con `clampDefault` |
| `enabled` | boolean not null default true | |
| `updated_by` | integer → `users` set null | |
| `created_at`, `updated_at` | timestamp default now() | |

Índices: `unique(tenant_id, source_key, scope_key)`.

**`ops_approval_assignments`** — a quién le toca ahora cada elemento pendiente.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid pk | |
| `tenant_id` | uuid not null cascade | |
| `source_key` | varchar(40) not null | |
| `item_id` | varchar(64) not null | id en la cola de origen |
| `policy_id` | uuid → `ops_approval_policies` set null | |
| `action_class` | varchar(10) not null | `CHECK` con las 8 clases |
| `stage` | integer not null default 0 | |
| `assignee_type` | varchar(8) not null | `CHECK IN ('persona','ia','dueno')` |
| `assignee_key` | varchar(60) | id de ClickUp de la persona o clave del agente |
| `assignee_name` | varchar(255) | |
| `due_at` | timestamp | |
| `default_action` | varchar(10) not null | ya recortada por clase |
| `status` | varchar(10) not null default `'abierta'` | `CHECK IN ('abierta','decidida','vencida','cerrada','error')` (`cerrada` = se decidió por otro camino) |
| `decision` | varchar(10) | `aprobar`, `rechazar`, `escalar` |
| `decided_by_name` | varchar(255) | |
| `decided_via` | varchar(10) | `telegram`, `panel`, `plazo`, `ia`, `fuera` |
| `note` | text | motivo (entra en la fase 3) |
| `ai_verdict` | jsonb | resultado de la etapa de IA (fase 2) |
| `history` | jsonb not null default `'[]'` | etapas pasadas `{stage, who, at, what}` |
| `notified_at`, `closed_at` | timestamp | |
| `created_at`, `updated_at` | timestamp default now() | |

Índices: `unique(tenant_id, source_key, item_id)`; `index(tenant_id, status, due_at)`; `index(tenant_id, assignee_key, status)`.

**Columnas nuevas en `ops_agent_actions`** (todas anulables, sin `DEFAULT` que reescriba la tabla):
`tool varchar(64)`, `agent_key varchar(40)`, `action_class varchar(10)`, `decision_note text`,
`verify_status varchar(12)` (`CHECK (verify_status IS NULL OR verify_status IN ('pendiente','ok','fallo','sin_comprobar'))`,
nuevo y solo sobre la columna nueva), `verify_detail varchar(500)`, `verified_at timestamp`, `reverted_at timestamp`,
`reverted_by_name varchar(255)`. Índice `ops_agent_actions_tool_idx (tenant_id, tool, agent_key, created_at)`.
Relleno aditivo de lo existente: `UPDATE ops_agent_actions SET tool = proposal->>'tool', agent_key = proposal->>'agent' WHERE kind = 'agent_tool' AND tool IS NULL`.

Sin tabla para la escalera por agente: claves nuevas en `ops_settings` (`agent_autonomy:tool:<herramienta>:agent:<agente>`);
la oferta de subida pendiente, `trust_offer:<código8>` → `{"tool","agent"}` (el botón de Telegram tiene 64 bytes).
Sin tabla para alarmas: `ops_health_incidents` con `check_key` `agencia_fallos`, `agencia_verificacion`,
`agencia_aprob_vencidas`, `agencia_trabajos`.

### 3.2 `0103_agencia_fase2.sql` (núcleo IA)

**`ai_rubrics`**: `id` uuid pk; `tenant_id` uuid not null cascade; `deliverable_type` varchar(60) not null; `version`
integer not null; `title` varchar(200); `criteria` jsonb not null (`[{ key, label, weight, kind: 'codigo' | 'ia', must?: boolean }]`);
`pass_score` numeric(4,3) not null default 0.700; `judge_provider` varchar(20); `judge_model` varchar(100);
`sample_pct` integer not null default 10 (`CHECK 0..100`); `mode` varchar(10) not null default `'apagado'`
(`CHECK IN ('apagado','sombra','previo','muestreo','ambos')`); `status` varchar(10) not null default `'activa'`
(`CHECK IN ('activa','borrador','retirada')`); `created_by` integer → users; `created_at`.
Índices: `unique(tenant_id, deliverable_type, version)`; único parcial `(tenant_id, deliverable_type) WHERE status = 'activa'`.

**`ai_quality_reviews`**: `id` uuid pk; `tenant_id`; `deliverable_type` varchar(60); `ref_id` varchar(64); `mode`
varchar(10) (`previo`, `muestreo`, `manual`); `agent_key` varchar(40); `producer_model` varchar(100); `prompt_key`
varchar(100); `prompt_version` integer; `rubric_id` uuid → ai_rubrics set null; `judge_model` varchar(100);
`independent` boolean not null default true; `code_checks` jsonb; `criteria` jsonb; `score` numeric(4,3); `passed`
boolean; `feedback` text; `cost_usd` numeric(10,6); `ai_job_id` uuid; `human_outcome` varchar(12) (`aprobado`,
`corregido`, `rechazado`, se rellena cuando la persona decide); `judge_disputed` boolean not null default false;
`status` varchar(10) not null default `'hecha'` (`CHECK IN ('hecha','error','omitida')`); `error` text; `created_at`.
Índices: `unique(tenant_id, deliverable_type, ref_id, mode)`; `(tenant_id, agent_key, created_at)`;
`(tenant_id, deliverable_type, created_at)`.

**`ai_quality_issues`**: `id`; `tenant_id`; `deliverable_type`; `criterion_key` varchar(60); `signature` varchar(200);
`title` varchar(255); `examples` jsonb not null default `'[]'` (ids de revisiones, máx. 10); `occurrences` integer not
null default 1; `prompt_key` varchar(100); `status` varchar(10) not null default `'abierta'` (`CHECK IN
('abierta','probando','propuesta','resuelta','descartada')`); `first_seen`, `last_seen` timestamp.
Índice: `unique(tenant_id, deliverable_type, signature)`.

**`ai_fix_proposals`**: `id`; `tenant_id`; `issue_id` uuid → ai_quality_issues cascade; `prompt_key` varchar(100);
`base_version` integer; `proposed_system` text; `proposed_user` text; `rationale` text; `eval_before_id` uuid;
`eval_after_id` uuid; `score_before`, `score_after` numeric(4,3); `status` varchar(10) not null default `'preparando'`
(`CHECK IN ('preparando','probada','propuesta','aplicada','rechazada','fallida')`); `decided_by` integer → users;
`decided_at`; `cost_usd` numeric(10,6); `created_at`. Índice `(tenant_id, status, created_at)`.

Semilla (datos, aditiva): prompts `ai_quality_judge` y `ai_quality_mechanic` en `ai_prompts`, con `ON CONFLICT (key) DO NOTHING`.

### 3.3 `0104_agencia_fase3.sql` (Agentes)

**`agt_corrections`**: `id`; `tenant_id`; `source` varchar(30) (`ops.agent_tool`, `ops.email_reply`, `agt.team_question`,
`aprobacion`, `kb`…); `ref_id` varchar(64); `agent_key` varchar(40); `tool` varchar(64); `outcome` varchar(22)
(`corregido`, `rechazado`, `revertido`, `verificacion_fallida`); `before` jsonb; `after` jsonb; `note` text;
`by_name` varchar(255); `embedding` vector(1536); `embedding_model` varchar(80); `skill_id` uuid → agt_skills set null;
`created_at`. Índices: `unique(tenant_id, source, ref_id, outcome)`; `(tenant_id, agent_key, created_at)`.

**`agt_skills`** (reglas y procedimientos): `id`; `tenant_id`; `key` varchar(80) not null; `kind` varchar(14) not null
(`CHECK IN ('regla','procedimiento')`); `title` varchar(200); `body` text; `scope_type` varchar(14) not null default
`'global'` (`CHECK IN ('global','agente','herramienta','entregable')`); `scope_value` varchar(80); `status` varchar(10)
not null default `'propuesta'` (`CHECK IN ('propuesta','activa','obsoleta','archivada','rechazada')`); `locked` boolean
not null default false; `version` integer not null default 1; `source_type` varchar(12) not null (`CHECK IN
('correccion','agente','manual','curador')`); `evidence` jsonb not null default `'[]'` (ids de `agt_corrections`);
`times_used` integer not null default 0; `last_used_at`; `embedding` vector(1536); `embedding_model` varchar(80);
`proposed_by` varchar(255); `approved_by` integer → users; `approved_at`; `created_at`; `updated_at`.
Índices: `unique(tenant_id, key)`; `(tenant_id, status, kind)`.

**`agt_skill_versions`**: `id`; `skill_id` uuid → agt_skills cascade; `version` integer; `title`; `body`; `scope_type`;
`scope_value`; `status`; `changed_by` varchar(255); `reason` text; `created_at`. `unique(skill_id, version)`.

**`agt_memories`** (memoria de agencia, no de cliente): `id`; `tenant_id`; `scope_type` varchar(10) (`CHECK IN
('agencia','agente','persona')`); `scope_value` varchar(80); `text` text; `status` varchar(10) default `'propuesto'`
(`CHECK IN ('propuesto','activo','retirado')`); `provenance` varchar(14) not null (`CHECK IN
('conversacion','decision','manual','consolidacion')`); `trust` varchar(8) not null default `'interno'` (`CHECK IN
('interno','externo')`); `source_ref` varchar(120) (p. ej. `agt_messages:<id>`); `version` integer default 1;
`embedding` vector(1536); `embedding_model` varchar(80); `created_by` varchar(255); `decided_by` integer → users;
`decided_at`; `created_at`; `updated_at`. Índice `(tenant_id, scope_type, status)`.
Restricción por código **y** por `CHECK (NOT (trust = 'externo' AND status = 'activo' AND decided_by IS NULL))`: lo externo
solo se activa con una persona.

**`agt_memory_versions`**: `id`; `memory_id` uuid → agt_memories cascade; `version`; `text`; `status`; `changed_by`;
`reason`; `created_at`. `unique(memory_id, version)`. El «diario» de la consolidación se pinta desde aquí (versiones con
`changed_by = 'consolidación'`, agrupadas por noche): no hace falta otra tabla.

**Índice nuevo:** `CREATE INDEX IF NOT EXISTS agt_messages_fts_idx ON agt_messages USING gin (to_tsvector('spanish', content));`
(aditivo; la tabla es pequeña por la retención de 6 meses, el bloqueo de escritura dura segundos).

### 3.4 `0105_agencia_fase4.sql` (Agentes)

**`agt_programs`** (órdenes permanentes): `id`; `tenant_id`; `key` varchar(60); `title` varchar(200); `owner_agent_key`
varchar(40) not null; `scope` jsonb not null default `'{}'` (`{ clientIds?, projectIds?, services? }`); `trigger` jsonb
not null (`{ type: 'cada', minutes } | { type: 'evento', event }`); `instructions` text; `gates` jsonb not null default
`'{}'` (clases que requieren aprobación además de las obligatorias, y `policyScope` para `ops_approval_policies`);
`escalation` jsonb not null default `'{}'` (`{ afterFailures: 3, to: 'dueno' | <clickupUserId> }`); `max_attempts`
integer default 3; `monthly_usd` numeric(10,2); `status` varchar(10) default `'borrador'` (`CHECK IN
('borrador','activo','pausado','retirado')`); `created_by` integer → users; `approved_by` integer → users; `approved_at`;
`last_run_at`; `created_at`; `updated_at`. `unique(tenant_id, key)`.

**`agt_goals`**: `id`; `tenant_id`; `program_id` uuid → agt_programs set null; `title` varchar(200); `objective` text;
`success` jsonb not null (`{ metric?: { key, spec, op: '>=' | '<=', target }, rubric?: string, deadline?: date }`);
`client_id` uuid → clients set null; `project_id` uuid → projects set null; `owner_agent_key` varchar(40);
`judge_model` varchar(100); `max_turns` integer default 20; `turns_used` integer default 0; `max_usd` numeric(10,2)
default 5; `spent_usd` numeric(10,6) default 0; `status` varchar(12) default `'propuesto'` (`CHECK IN
('propuesto','activo','esperando','bloqueado','logrado','fallido','cancelado','sin_presupuesto')`); `next_run_at`;
`last_verdict` varchar(10); `last_reason` text; `created_by`; `approved_by`; `approved_at`; `finished_at`; `created_at`;
`updated_at`. Índices `(tenant_id, status, next_run_at)`, `(tenant_id, client_id)`.

**`agt_goal_turns`**: `id`; `goal_id` uuid → agt_goals cascade; `tenant_id`; `n` integer; `agent_key`; `summary` text;
`tool_calls` jsonb; `cost_usd` numeric(10,6); `verdict` varchar(10) (`CHECK IN ('hecho','seguir','bloqueado','esperar')`);
`judge_reason` text; `judge_model` varchar(100); `judge_cost_usd` numeric(10,6); `created_at`. `unique(goal_id, n)`.

**`agt_board_cards`**: `id`; `tenant_id`; `goal_id` uuid → agt_goals set null; `program_id` uuid → agt_programs set null;
`parent_id` uuid; `title` varchar(300); `detail` text; `step_kind` varchar(60) (clave de `GoalStepKind`); `input` jsonb;
`assignee_type` varchar(8) (`agente`, `persona`); `assignee_key` varchar(60); `status` varchar(10) default `'pendiente'`
(`CHECK IN ('pendiente','en_curso','bloqueada','revision','hecha','cancelada','triaje')`); `block_kind` varchar(16)
(`CHECK (block_kind IS NULL OR block_kind IN ('dependencia','falta_info','falta_capacidad','transitorio'))`);
`block_detail` text; `block_signature` varchar(120); `same_block_count` integer default 0; `start_failures` integer
default 0; `depends_on` uuid[] default `'{}'`; `output` text; `ref_kind` varchar(30); `ref_id` varchar(64);
`verify_status` varchar(12); `cost_usd` numeric(10,6) default 0; `claimed_at`; `finished_at`; `created_by`;
`created_at`; `updated_at`. Índices `(tenant_id, status, updated_at)`, `(goal_id)`.

**`agt_board_events`**: `id`; `card_id` uuid → agt_board_cards cascade; `tenant_id`; `type` varchar(20) (`creada`,
`tomada`, `bloqueada`, `desbloqueada`, `hecha`, `verificada`, `triaje`, `cancelada`, `comentario`); `from_status`,
`to_status` varchar(10); `by_name` varchar(255); `detail` text; `created_at`. Índice `(card_id, created_at)`.

El tope duro global **no lleva tabla**: los valores están en los campos de `agencia_presupuesto` (§0.3), el tope por
agente sigue en `agt_agents.monthly_budget_usd` y el de objetivo en `agt_goals.max_usd`.

**Total: 16 tablas nuevas** (2 `ops_`, 4 `ai_`, 10 `agt_`), 10 columnas nuevas en `ops_agent_actions` y 1 índice en
`agt_messages`. Ninguna operación destructiva.

---

## 4. Piezas de código

Convención: «nuevo» o «mod.»; cada archivo con lógica lleva `import 'server-only'`; las funciones puras se exportan para
las pruebas.

### 4.1 Fase 1

**Núcleo**
- nuevo `lib/core/action-classes.ts` (§0.4).
- mod. `lib/core/capabilities.ts`: tipos y registros de §0.2 (fase 1: `actionClass`, `ref`, aprobaciones, verificadores,
  resumen matinal, decisiones, interruptores). En `availableTools` se quita toda herramienta con `actionClass === 'nunca'`.
- mod. `lib/core/comms.ts`: registra la fuente `core.client_message` (clase `enviar`) con `pendingClientMessages`,
  `approveClientMessage`, `rejectClientMessage`.
- mod. `lib/core/platform.ts`, `lib/rendimiento/register.ts`, `lib/seo/jefe/tools.ts`,
  `lib/operaciones/agent-capabilities.ts`: `actionClass` en cada herramienta de cambio.

**Operaciones**
- nuevo `lib/operaciones/approvals.ts`:
  - `resolvePolicy(tenantId: string, item: ApprovalItem): Promise<OpsApprovalPolicy | null>` (herramienta > cliente > `*`).
  - puras: `nextStage(policy, stage: number): Stage | null`; `isDue(a, now: Date): boolean`;
    `effectiveDefault(cls: ActionClass, policyDefault): DefaultAction` (usa `clampDefault`); `dueAt(stage, from: Date, cal)`
    (horas laborables con `agencyHolidays`, como `owner_sla`).
  - `syncAssignments(tenantId: string, now?: Date): Promise<{ created: number; closed: number }>`: recorre
    `approvalSources()`, crea la asignación de lo nuevo (etapa 0) y cierra (`cerrada`, `decided_via = 'fuera'`) lo que ya
    no está pendiente.
  - `notifyAssignee(a)`: persona → `enqueueNotification` a su `clickupUserId` con botones `dl:ok|no|esc:<id>`; IA → lanza
    la etapa de IA (fase 2, si `aiStage`); dueño → nada nuevo (sigue en Para ti y en `owner_sla`).
  - `decideAssignment(tenantId, id, d: { decision: 'aprobar' | 'rechazar' | 'escalar'; byName: string; via; note?: string; actor: { clickupUserId?: string; userId?: number } }): Promise<{ ok: boolean; message: string }>`:
    comprueba que quien decide es el asignado (o el dueño), bloquea la fila (`UPDATE … WHERE status = 'abierta' RETURNING`),
    llama a `source.decide(...)` y emite `emitDecision`.
  - `applyDefault(a)`: `escalar` → siguiente etapa o dueño; `descartar` → `source.decide(rechazar, via 'plazo')`; `hacer`
    (solo clases permitidas) → `source.decide(aprobar, via 'plazo')`; `esperar` → nada, aparece en el resumen.
  - `runApprovals(tenantId: string, now?: Date): Promise<void>`: si `agencia_aprobaciones` está apagada, vuelve sin hacer
    nada; si no, `syncAssignments` cada `syncEveryMin` y aplica los vencidos.
- nuevo `lib/operaciones/approval-sources.ts`: fuente `ops.agent_tool` (lee `ops_agent_actions` en `propuesto`, decide con
  `decideAgentTool`).
- nuevo `lib/operaciones/approval-actions.ts` (`'use server'`): `saveApprovalPolicyAction(input)` (admin),
  `deleteApprovalPolicyAction(id)` (admin), `decideAssignmentAction(id, decision, note?)` (edit + asignado o dueño),
  `listMyApprovalsAction()` (view; solo lo suyo).
- mod. `lib/operaciones/telegram-handler.ts`: `APPROVAL_CALLBACK_RE = /^dl:(ok|no|esc|nota):([0-9a-f-]{36})$/`; «nota»
  abre un `ops_telegram_pending` de tipo `dl_note` para escribir el motivo del rechazo. Si quien pulsa no es el asignado
  ni el dueño: `logEvent('button_rejected')` y aviso (igual que `handleAutopilotCallback`).
- mod. `lib/operaciones/telegram-worker.ts`: `await step('aprobaciones', () => runApprovals(t));` y
  `await step('verificación', () => runActionVerify(t));`.
- nuevo `lib/operaciones/trust.ts`:
  - `getTrustStats(tenantId, days: number): Promise<ToolAgentStats[]>` (agrupa `ops_agent_actions` `kind = 'agent_tool'`
    por `tool`, `agent_key`: aprobadas, rechazadas, auto, revertidas, verificaciones fallidas).
  - puras `shouldPromoteTool(s, cls, cfg)` (≥ `promoteMin` decididas, ≥ `promotePct` aprobadas, 0 revertidas y 0 fallos de
    verificación en 30 días, clase con `maxAutonomy = 'autonomo'`); `shouldDemoteTool(s, cfg)` (≥ `demoteMin` en 7 días y
    < `demotePct`, **o** una reversión, **o** un fallo de verificación).
  - `effectiveToolAutonomy(tenantId, tool, agentKey): Promise<Autonomy>`: con el interruptor apagado devuelve exactamente
    `getToolAutonomy(tenantId, tool)`; encendido, la clave por agente si existe y siempre `clampAutonomy(clase, …)`.
  - `setAgentToolAutonomy(tenantId, tool, agentKey, level)`; `markReverted(tenantId, actionId, byName)` (emite
    `outcome: 'revertido'`).
- mod. `lib/operaciones/agent-capabilities.ts`: `proposeOrRun` usa `effectiveToolAutonomy`; tras ejecutar llama a
  `verifyAfterExec`; guarda `tool`, `agent_key`, `action_class` en la fila; el texto para el modelo dice «hecho y
  comprobado» solo con `ok`, y «encolado, pendiente de comprobar» con `pendiente`. `decideAgentTool` igual y emite la
  decisión. Los ejecutores devuelven `ref` (`{ kind: 'request', id }` en `crear_encargo`; `{ kind: 'outbox', id: dedupeKey }`
  en `reasignar_tarea`, `mover_fecha`, `comentar_tarea`).
- nuevo `lib/operaciones/verify.ts`: `verifyAfterExec(tenantId, actionId, tool, data, res): Promise<VerifyResult>`;
  verificadores propios registrados con `registerActionVerifier`: `crear_encargo` (fila de `ops_requests` con
  `clickup_task_id` y estado `creado`), las de la bandeja de salida (fila de `ops_clickup_outbox` por `dedupe_key` en
  estado enviado). **Sin peticiones extra a ClickUp** (regla de caché). `runActionVerify(tenantId)`: repasa las
  `pendiente` de más de 2 min; a los 30 min sin confirmar → `fallo` y `emitDecision('verificacion_fallida')`.
- mod. `lib/operaciones/autopilot.ts`: si `agencia_confianza` está encendida, la propuesta de los lunes añade las parejas
  herramienta-agente de `shouldPromoteTool` con botón `ap:to:<código8>`; la bajada diaria añade `shouldDemoteTool`.
  `AUTOPILOT_CALLBACK_RE` pasa a `/^ap:(due|up|as|to):…/` (amplía, no cambia lo existente).
- mod. `lib/operaciones/health.ts`: con `agencia_alarmas`, `collectSnapshot` añade contadores de la ventana y `evaluate`
  cuatro comprobaciones: `agencia_fallos` (acciones fallidas o rechazadas ≥ `failPct` % con ≥ `minEvents`),
  `agencia_verificacion` (≥ 1 fallo de verificación en la ventana), `agencia_aprob_vencidas` (> `overdueMax` asignaciones
  vencidas sin aplicar), `agencia_trabajos` (`agt_jobs` fallidos ≥ `failPct` %). Abre y cierra `ops_health_incidents`
  como el resto (un aviso por incidencia).
- mod. `lib/operaciones/automations.ts`: las ocho definiciones de §0.3 (todas `defaultEnabled: false`).
- mod. `lib/operaciones/reviewers.ts`: revisor `ia:revisor_web` (registrado solo si `agencia_aprobaciones.aiStage`): pide
  al subagente un informe de la entrega (`agentJobCreator`) y **nunca acepta solo**: anota su veredicto en el evento
  `review_requested` y pasa al revisor `owner`. Aceptar o devolver solo queda para cuando la escalera lo permita (fase 2+).
- mod. `lib/operaciones/reports.ts`: si `agencia_resumen` está encendida y hay `morningBriefProvider()`, sus líneas van
  primero en `buildMorningBrief` y cuentan para `notable`.

**Otros módulos**
- nuevo `lib/ads/approval-source.ts` (fuente `ads.task`, clase `interno`: crea una tarea en ClickUp; decide con
  `approveProposal(…, via: 'telegram' | 'para_ti' | 'automatica')` y `discardProposal`), registrado en `lib/ads/register.ts`.
- nuevo `lib/seo/approval-source.ts` (fuente `seo.plan`, clase `interno`; `approvePlanItem` / `discardPlanItem`),
  registrado en `lib/seo/register.ts`.

**Capa de aplicación**
- nuevo `lib/inicio/resumen-matinal.ts`: `buildPriorityBrief(tenantId, now): Promise<{ lines: string[]; notable: boolean }>`
  y la pura `rankItems(items, ctx)`. Prioridad **por código, sin IA** (directiva de optimización: ordenar no necesita IA):
  urgente (3) + plazo vencido o a < 2 h (2) + cliente Top (1) + clase enviar/gastar/publicar (1); excluye lo que está
  delegado y en plazo. Tres bloques: «Necesita tu decisión hoy» (máx. `maxDecide`), «Ha fallado» (incidencias de Salud de
  `agencia_*`, verificaciones fallidas, objetivos bloqueados; máx. `maxFailed`) y «Ha salido bien» (una línea: acciones
  autónomas verificadas, aprobaciones resueltas por delegados, objetivos logrados).
- mod. `lib/app-wiring.ts`: `setMorningBriefProvider(buildPriorityBrief)`.
- mod. `lib/inicio/para-ti.ts`: con `agencia_aprobaciones` encendida, cada entrada lleva `assignee` y `dueAt` de
  `ops_approval_assignments`; lo delegado y en plazo se agrupa en «Delegado» y no suma al contador de la barra. Apagado,
  la salida es idéntica a hoy (prueba).

### 4.2 Fase 2 (núcleo IA)

- nuevo `lib/ai/quality/registry.ts`:
  ```ts
  export type DeliverableType = {
    key: string; label: string; module: string; actionClass: ActionClass;
    defaultCriteria: RubricCriterion[];
    codeChecks?(content: string, context: Record<string, unknown>): EvalCheck[];   // EvalCheck de prompt-evals.ts
    load(tenantId: string, refId: string): Promise<{ content: string; context: Record<string, unknown>; agentKey: string | null; producerModel: string | null; promptKey: string | null; promptVersion: number | null; humanOutcome: 'aprobado' | 'corregido' | 'rechazado' | null } | null>;
    recent(tenantId: string, since: Date, limit: number): Promise<string[]>;      // ids para el muestreo
  };
  export function registerDeliverableType(t: DeliverableType): void;
  export function deliverableTypes(): DeliverableType[];
  ```
- nuevo `lib/ai/quality/judge.ts`: `reviewDeliverable(tenantId, typeKey, refId, mode): Promise<AiQualityReview | null>`
  (código primero; si falla un criterio `must`, nota 0 sin llamar a la IA); `pickJudge(tenantId, producerModel, rubric):
  Promise<{ provider: string; model: string; independent: boolean }>` (otro proveedor con clave activa; si no, otro modelo
  de Anthropic: Sonnet si produce Opus y al revés; si coincide, `independent = false` y no cuenta para la ficha);
  puras `isIndependent(producer, judge)`, `weightedScore(criteria)`, `sampled(refId, pct)` (hash determinista). Usa
  `callAI({ function: 'ai_quality_judge', promptKey: 'ai_quality_judge', preferredProvider, model, noFallback: true })`
  (sin reserva: el juez nunca cambia de modelo en silencio).
- nuevo `lib/ai/quality/sampler.ts`: tipo de trabajo `ai.calidad_muestreo` y proceso `ai.calidad` (cuenta, cada 60 min):
  para cada tipo con rúbrica en `muestreo`/`ambos`, revisa `recent()` muestreado, respetando `dailyUsd`; rellena
  `human_outcome` de las revisiones cuyo elemento ya se decidió.
- nuevo `lib/ai/quality/card.ts`: `agentQualityCard(tenantId, agentKey, days): Promise<QualityCard>` (nota media, %
  aprobado por el juez, acuerdo juez-persona, % aprobado sin tocar, reversiones, coste por entregable) y pura
  `detectDrift(last7, prev28, changes)` (baja ≥ 10 puntos tras cambio de `producer_model` o `prompt_version`).
- nuevo `lib/ai/quality/mechanic.ts`: `clusterFailures(tenantId)` (agrupa suspensos por `criterion_key` y, dentro, por
  similitud de `feedback` con embeddings: directiva de optimización, similitud → embeddings, no completado);
  `prepareFix(tenantId, issueId)` (Sonnet redacta el cambio de prompt con `ai_quality_mechanic`; examina antes y después
  con `startPromptEval({ draft })` y espera el resultado en `ai_prompt_evals`; si el prompt no tiene examen, la propuesta
  queda como `fallida` con el motivo «sin examen»); `applyFix(tenantId, proposalId, userId)` (**solo super_admin**, igual
  que `saveAiPrompt`; si no existe una función interna para guardar el prompt, se extrae de `saveAiPrompt` en
  `lib/ai/queries.ts` sin cambiar su comportamiento). Nunca se aplica nada sin el clic.
- nuevo `lib/ai/quality/actions.ts` (`'use server'`): `saveRubricAction` (admin), `reviewNowAction` (admin),
  `disputeReviewAction` (admin: «el juez se equivoca», calibración), `prepareFixAction` (admin), `decideFixAction`
  (super_admin).
- nuevo `lib/ai/quality/evals.ts`: `registerPromptEvalSuite` para `ai_quality_judge` (casos con veredicto conocido:
  correos con promesas, con dato inventado, correctos; informes con «hecho» sin fuente…). Lo pide CLAUDE.md para cualquier
  prompt nuevo.
- nuevo `lib/ai/quality/process-map.ts` (`AI_QUALITY_PROCESS_MAP`), registrado en `lib/architecture-map/registry.ts`.
- **Tipos registrados en la primera tanda** (cada módulo el suyo):
  - Operaciones `email_reply` (lee `ops_agent_actions.proposal.answer`; criterios por código: `promisesAction`,
    `endsWithQuestion` ya existen en `agent-actions.ts`).
  - Agentes `agent_job_report` (`agt_jobs.result`; criterio clave: no afirma «hecho» sin fuente) y `team_answer`
    (`agt_team_questions.ai_answer`).
  - SEO `seo_article` (artículo del brief; código: `countWords`, `sanitizeArticleHtml` de `article-rules.ts`).
  - Ads queda para después (los textos de anuncios ya tienen su examen).
- **Etapa «ia» de la fase 1:** si la fuente da `deliverableType`, `notifyAssignee` llama a `reviewDeliverable(…, 'previo')`,
  guarda `ai_verdict` y pasa a la etapa siguiente con la nota visible («Evaluador: 0,82, cumple» / «suspende: promete una
  acción»). En sombra no decide; con la rúbrica en `previo` y acuerdo ≥ 85 %, puede devolver al productor una vez (solo en
  tipos que sepan rehacer; ninguno en la primera tanda).

### 4.3 Fase 3 (Agentes)

- nuevo `lib/agentes/learning/corrections.ts`: `recordCorrection(e: DecisionEvent)` (oyente registrado con
  `registerDecisionListener('agentes', …)` en `lib/agentes/register.ts`; ignora `aprobado`); `clusterCorrections(tenantId)`
  (embeddings con `getEmbeddingConfig` y similitud coseno ≥ 0,85; con ≥ `minCluster` casos y sin regla, propone);
  `proposeRuleFromCluster(tenantId, ids)` (prompt `agt_rule_from_corrections`, Haiku: es redactar una frase; deja la regla
  en `propuesta` con su evidencia y las reglas activas parecidas al lado).
- nuevo `lib/agentes/learning/skills.ts`: `proposeSkill(input)`, `approveSkill(tenantId, id, userId)`,
  `rejectSkill(...)`, `editSkill(...)` (sube versión y guarda la anterior en `agt_skill_versions`),
  `rollbackSkill(tenantId, id, version, userId)` (crea una versión nueva con el contenido viejo: nunca reescribe la
  historia), `lockSkill(...)`, `activeRulesFor(tenantId, agentKey, tools): Promise<AgtSkill[]>` (máx. 12),
  `relevantProcedures(tenantId, agentKey, text, k = 3)`, `markUsed(ids)`.
- nuevo `lib/agentes/learning/curator.ts`: trabajo `agt.curador` diario: `activa` sin uso `staleDays` → `obsoleta`;
  `archiveDays` → `archivada`; nunca borra; salta `locked`; duplicados (coseno ≥ 0,92) → propuesta «fusionar» para revisar.
- nuevo `lib/agentes/learning/memory.ts`: `searchConversations(tenantId, query, { agentKey?, limit = 10, ownerOnly })`
  (`to_tsvector('spanish', content) @@ plainto_tsquery(...)` con el índice nuevo; devuelve fecha, conversación y extracto:
  la procedencia va con el dato); `proposeMemory`, `activateMemory`, `retireMemory`, `rollbackMemory`,
  `memoriesFor(tenantId, agentKey)` (solo `activo`); trabajo `agt.consolidar` nocturno (solo con `consolidate`): lee las
  conversaciones del día de canales internos (Telegram del dueño y del equipo, web) **y nunca el cuerpo de correos
  entrantes**; propone memorias (`provenance = 'consolidacion'`) y los hechos de cliente van a `client_memory` con
  `status = 'propuesto'`, `source_type = 'agente'`. Prompt `agt_memory_consolidate` (Haiku). Rechaza una reescritura que
  pierda más del 25 % del texto anterior (regla de OpenClaw).
- herramientas nuevas (registradas por Agentes): `buscar_conversaciones` (`leer`), `proponer_procedimiento`
  (`preparar`: queda en `propuesta`), `recordar` (`preparar`: memoria `propuesto`).
- mod. `lib/agentes/engine.ts` (`systemPrompt` sigue igual; lo nuevo entra por `extraSystem` desde quien llama, para no
  tocar la firma): nuevo `learningContext(tenantId, agent, userText): Promise<string>` en `lib/agentes/learning/context.ts`,
  que devuelve vacío con `agencia_aprender` apagada. Lo usan `inbound.ts`, `chat.ts`, `jobs.ts` y `team.ts`.
- prompts nuevos: `agt_rule_from_corrections`, `agt_memory_consolidate`, cada uno con su examen (`registerPromptEvalSuite`
  en `lib/agentes/learning/evals.ts`).
- acciones `lib/agentes/learning-actions.ts` (`'use server'`, admin): decidir reglas y procedimientos, editar, bloquear,
  volver a una versión, decidir memorias, buscar conversaciones (admin, solo texto).

### 4.4 Fase 4 (Agentes + núcleo IA)

- nuevo `lib/ai/budget.ts` (núcleo): `checkGlobalSpend(tenantId): Promise<{ ok: true } | { ok: false; reason: string }>`
  (suma de `ai_jobs.estimated_cost` del mes y del día en hora de Madrid, con caché de 60 s; lee el tope con
  `readSwitch(tenantId, 'agencia_presupuesto')`; apagado → siempre `ok`). Se llama en `callAI` antes de insertar el trabajo
  (lanza `AIBudgetError`, que **no** dispara la IA de reserva) y en `runAgent` justo después del tope por agente (mismo
  texto amable). Sin exenciones en la primera versión (decisión de Enric, ver §8).
- nuevo `lib/agentes/goals/programs.ts`: CRUD de órdenes; `dueProgramRuns(tenantId, now)`; un programa activo con
  disparador `cada` crea o reanuda su objetivo del periodo; con `evento`, se suscribe a `registerProjectAlertListener` o
  `registerClientReplyListener` (ya existen en el núcleo).
- nuevo `lib/agentes/goals/runner.ts`: trabajo `agt.objetivo_turno` (cola del núcleo, uno a la vez por objetivo con
  `dedupeKey = goal:<id>`) y proceso `agt.objetivos` (cada 15 min) que encola los vencidos.
  `runGoalTurn(tenantId, goalId)`: (1) comprueba interruptor, `max_turns`, `max_usd`, `checkGlobalSpend`; (2) `runAgent`
  del jefe con las herramientas del objetivo (`paso_objetivo`, tablero) y `extraSystem` con objetivo, criterio de éxito,
  turnos anteriores resumidos y `learningContext`; (3) suma coste en `spent_usd` y en la tarjeta; (4) juez con otro modelo
  (`judgeTurn`, prompt `agt_goal_judge`, Haiku de otro proveedor si hay; si no, Haiku ≠ modelo del jefe) → `hecho`,
  `seguir`, `bloqueado`, `esperar`; con métrica definida, `hecho` exige además `goalMetric(key)` cumpliendo el objetivo
  (comprobación por código, el juez no basta); (5) guarda `agt_goal_turns`; (6) `seguir` → siguiente turno en 1 h;
  `esperar` → cuando cierren sus tarjetas de persona; `bloqueado` o tope → escala según el programa (aviso al dueño por
  `telegramOutbound().notifyOwner`).
- nuevo `lib/agentes/goals/board.ts`: `createCard`, `claimCard`, `blockCard(id, kind, detail)` (misma firma de bloqueo dos
  veces → `triaje`), `failStart(id)` (2 → `bloqueada`), `finishCard(id, output, ref)` (verifica con `GoalStepKind.verify`
  antes de `hecha`; si no verifica, `revision`), `staleCards(tenantId)` (en curso sin latido 30 min → «terminó sin
  cerrar», vuelve a `pendiente` una vez y después `triaje`). Las tarjetas de persona se crean con
  `workSource().createTask` y guardan su referencia; su estado se lee con la fuente de trabajo (sin llamadas sueltas a
  ClickUp).
- herramientas del jefe (Agentes): `paso_objetivo` (ejecuta un `GoalStepKind` registrado; aplica la clase: `enviar`,
  `gastar`, `publicar`, `borrar` → crea la propuesta por `proposeChange` del núcleo, que pasa por el motor de acciones y
  por la fase 1; `nunca` → rechazado), `tablero_crear`, `tablero_bloquear`, `tablero_cerrar`, `tablero_estado`.
- nuevo `lib/agentes/goals/cost.ts`: `costByGoal`, `costByClient(tenantId, month)` (objetivos y tarjetas con cliente, más
  `ai_jobs.project_id` → `projects.client_id`; lo demás sale como «sin cliente»), `costPerResult` (coste de objetivos
  logrados / logrados).
- prompts nuevos: `agt_goal_judge` (con examen).
- acciones `lib/agentes/goals-actions.ts` (`'use server'`): crear o editar orden y objetivo (admin), aprobar y activar
  (dueño: `isInboxOwner`), pausar o cancelar (admin), desbloquear o reasignar tarjeta (admin).
- **Pasos del bloque H registrados por SEO** (nuevo `lib/seo/goal-steps.ts`, en `lib/seo/register.ts`):
  `seo.arranque` (`startAnalysis` + `advance`; `preparar`), `seo.plan` (`regeneratePlan`; `preparar`), `seo.brief`
  (`requestBrief`; `preparar`), `seo.articulo` (`requestArticle` y `briefToWordPress` como borrador; `preparar`),
  `seo.publicar` (marcar publicado tras la revisión humana; `publicar` → aprobación), `seo.medir` (métrica de Search
  Console del proyecto). Métricas con `registerGoalMetric`: `gsc.clics_28d`, `gsc.impresiones_28d`,
  `gsc.paginas_indexadas`. El alta en Search Console y Analytics, sin API de alta, es un paso `persona` (tarea en
  ClickUp). El diseñador web y la publicación en Astro los registrará el bloque D como `web.*`, con el mismo contrato. El
  proyecto propio lo crea Enric en la pantalla de siempre; el objetivo se cuelga de él (solo proyectos propios, plan de
  la noche).

---

## 5. Pantallas (Regla de UX mínima)

Navegación actual: barra lateral con Inicio, Mis tareas, Para ti (admin), Clientes, Equipo (Organigrama, Tareas y
jornada, Agentes de IA, Departamentos, Informes), Conocimiento; Ajustes → Sistema (`/dashboard/operaciones/automatizaciones`).
Las pestañas de Agentes están en `app/(dashboard)/dashboard/agentes/agentes-tabs.tsx`.

| Dónde | Qué | Flujos (crear, editar, borrar, estados, vacío, volver) |
|---|---|---|
| Ajustes → Sistema → Automatizaciones | Los 8 interruptores de §0.3 con sus campos | Ya existen: encender, editar campos, restablecer, historial. Cada tarjeta enlaza a su pantalla de Agentes. |
| Equipo → Agentes de IA → **Aprobaciones** (`/dashboard/agentes/aprobaciones`, nueva) | Una fila por fuente registrada: etapas (IA, persona, dueño) con horas y qué pasa al vencer; reglas por cliente o herramienta; abajo, las asignaciones abiertas y vencidas | «Añadir regla» visible; editar; eliminar con confirmación; pausar (`enabled`). Vacío: «Todo lo decides tú. Añade quién aprueba Google Ads o SEO antes que tú». La opción «Se hace» solo aparece en clases que la permiten, con su porqué. Aviso arriba si el interruptor está apagado, con enlace. |
| Equipo → Agentes de IA → **Calidad** (`/dashboard/agentes/calidad`, nueva) | Rúbrica por tipo (modo: apagado, sombra, previo, muestreo), ficha de calidad por agente, últimas revisiones con «el juez se equivoca», problemas agrupados y arreglos propuestos con su nota antes y después | Editar rúbrica guarda versión nueva (borrador separado de «activar»); «Revisar ahora»; arreglo: «Ver cambio» → «Aplicar» (super_admin) o «Descartar». Vacío por tipo: «Aún no hay revisiones: activa el modo sombra». |
| Equipo → Agentes de IA → **Aprendizaje** (`/dashboard/agentes/aprendizaje`, nueva) | Reglas y procedimientos (propuestas, activas, obsoletas, archivadas) con evidencia, versiones y «Volver a esta versión»; memorias propuestas con su procedencia; buscador de conversaciones; diario de la consolidación | Aprobar, editar, rechazar, bloquear, archivar, restaurar; nada se borra. Vacío: «Cuando corrijas lo mismo dos veces, aquí aparecerá la regla propuesta». |
| Equipo → Agentes de IA → **Objetivos** (`/dashboard/agentes/objetivos`, nueva) | Órdenes permanentes y objetivos (estado, turnos, gasto frente al tope, último veredicto del juez), tablero por columnas con bloqueos tipados, coste por objetivo, por cliente y por resultado | «Nueva orden» y «Nuevo objetivo» (formulario con obligatorios marcados y autoguardado de borrador); activar solo el dueño; pausar, cancelar; tarjeta: desbloquear, reasignar, cancelar. Detalle con «Volver a Objetivos». Vacío con botón. |
| Para ti (y Propuestas del agente) | Etiqueta «Delegado a Eury · vence 14:00» y grupo «Delegado»; nota del evaluador en las tarjetas de decisión | Sin cambios con el interruptor apagado. |
| Propuestas del agente (`/dashboard/operaciones/agente`) | Tabla herramienta × agente: nivel, aprobadas, revertidas, verificación, «Subir/Bajar»; en acciones autónomas, «Estuvo mal (deshacer)» con motivo | Subir requiere confirmación y es del dueño; bajar, admin. |
| Mis tareas (`/dashboard/mis-tareas`) | Sección «Aprobaciones que te tocan» para el aprobador con usuario web | Aprobar, rechazar con motivo, pasar al siguiente. Vacía: no se muestra. |
| Telegram | Tarjeta al aprobador con ✅ Aprobar / ✖️ Rechazar / 📝 Con motivo / ⏭ Que lo vea Enric, y el plazo | Un canal cierra el otro (como hoy). |

Breadcrumbs: añadir a `SEGMENT_LABELS` de `components/app-shell/nav.ts` `aprobaciones`, `calidad`, `aprendizaje`,
`objetivos`; pestañas nuevas en `agentes-tabs.tsx`. Ninguna pantalla nueva llama a ClickUp para pintarse.

---

## 6. Permisos, seguridad, Mapa Visual y pruebas

### 6.1 Permisos (sin cambios en `lib/auth/permissions.ts`)

| Acción | Guard |
|---|---|
| Ver pestañas Aprobaciones, Calidad, Aprendizaje, Objetivos | `requirePagePermission('admin')` |
| Guardar reglas de aprobación, rúbricas, órdenes, objetivos; decidir reglas y memorias | `checkPermission('admin')` |
| Decidir una asignación en la web | `checkPermission('edit')` **y** ser el asignado (perfil de `ops_team_profiles` con `user_id`) o `isInboxOwner` |
| Decidir por Telegram | el `clickupUserId` de quien pulsa = `assignee_key`, o el dueño |
| Subir autonomía (herramienta o agente) y activar un objetivo | `isInboxOwner` (Enric decide con un clic) |
| Aplicar un arreglo de prompt | super_admin (igual que `saveAiPrompt`) |
| Buscar en conversaciones | `admin` |

Si en algún momento algo pidiera tocar `lib/auth/` más allá de esto, o `app/(login)/`: **línea roja, requiere a Enric**.
Con este diseño no hace falta.

### 6.2 Seguridad específica

- Identidad del aprobador: el botón lleva solo el id de la asignación; el servidor compara quién pulsa con el asignado.
- La decisión por defecto «hacer» está prohibida por código (`clampDefault`) en enviar, gastar, publicar y borrar; la
  pantalla no la ofrece y una prueba lo comprueba.
- El juez y el mecánico nunca ven secretos: los entregables pasan por `load()`, que el módulo dueño limita al texto.
- Memoria: `trust = 'externo'` nunca se activa sin persona (código y `CHECK`).
- Bloque de Seguridad del Mapa Visual (`lib/auth/security-process-map.ts`): nuevos pasos «Clases de acción y lista de
  nunca», «Identidad del aprobador delegado» y «Tope duro de gasto».

### 6.3 Mapa Visual

- `lib/operaciones/process-map.ts`: nivel 2 `ops_agencia` («Agencia: aprobaciones, confianza y alarmas») con pasos
  `ops-aprob-sync`, `ops-aprob-plazo`, `ops-confianza`, `ops-verificar`, `ops-alarmas`, `ops-resumen-prioridad`;
  `runs: ['runApprovals', 'runActionVerify']`; `settings` con las 8 automatizaciones; `tables: ['ops_approval_policies',
  'ops_approval_assignments', 'ops_agent_actions']`; proveedores `live` nuevos en `lib/operaciones/map-live.ts` (última
  sincronización y último vencido aplicado).
- `lib/agentes/process-map.ts`: las 10 tablas `agt_` nuevas (la comprobación exige que aparezcan todas), procesos
  `agt.curador`, `agt.consolidar`, `agt.objetivos`, y los prompts nuevos.
- `lib/ai/quality/process-map.ts` (`AI_QUALITY_PROCESS_MAP`) en `lib/architecture-map/registry.ts` (`getProcessMap`,
  `PROCESS_MAP_IDS`), con las 4 tablas `ai_`.
- Nodo nuevo en `CORE_NODES`/`SUPPORT_NODES` «Agencia autónoma» y nodo gris en `FUTURE_NODES` para la fase 5 (capa de
  cliente). Ampliar `scripts/check-architecture-map.js` para exigir que las tablas `ai_quality_*`, `ai_rubrics` y
  `ai_fix_proposals` aparezcan en su mapa.

### 6.4 Pruebas (Vitest, dentro del contenedor)

- `tests/agencia-fase1.test.ts`: `clampDefault` nunca deja «hacer» en enviar/gastar/publicar/borrar; `clampAutonomy`;
  `classOfTool` (cambio sin clase → enviar); toda herramienta registrada con `risk: 'cambio'` declara `actionClass`;
  `nunca` no sale en `availableTools`; `nextStage`, `isDue`, `effectiveDefault`; `shouldPromoteTool` (exige clase interno,
  0 reversiones) y `shouldDemoteTool` (una reversión basta); `effectiveToolAutonomy` con el interruptor apagado = 
  `getToolAutonomy`; `runApprovals` apagado no escribe nada; `decideAssignment` rechaza a quien no es el asignado y es
  atómica ante dos pulsaciones; verificación: `pendiente` → `fallo` a los 30 min; `rankItems` ordena y excluye lo delegado.
- `tests/para-ti.test.ts` (ampliar): salida idéntica con `agencia_aprobaciones` apagada.
- `tests/autonomia.test.ts` (ampliar): `ap:to:` solo del dueño; la regex antigua sigue aceptando `due|up|as`.
- `tests/agencia-fase2.test.ts`: `isIndependent`; `sampled` determinista y cerca del 10 %; `weightedScore` y criterio
  `must`; `detectDrift`; `applyFix` sin super_admin falla; el examen de `ai_quality_judge` está registrado.
- `tests/agencia-fase3.test.ts`: externo nunca pasa a activo sin persona; curador 14/30 días y salta `locked`;
  `rollbackSkill` crea versión nueva; un solo caso no propone regla y dos parecidos sí; la consolidación no lee el canal
  de correo; reescritura que pierde > 25 % se rechaza.
- `tests/agencia-fase4.test.ts`: tope de turnos y de gasto paran el objetivo (`sin_presupuesto`); `hecho` con métrica que no
  cumple no cierra; dos fallos de arranque → `bloqueada`; mismo bloqueo dos veces → `triaje`; paso `nunca` rechazado y
  paso `publicar` crea propuesta; `checkGlobalSpend` apagado siempre deja pasar y encendido corta `callAI` sin usar la
  reserva.
- `tests/seguridad.test.ts`: una entrada por acción nueva (lector, editor no asignado, admin), y la auditoría estática
  cubre los `*-actions.ts` nuevos.
- `tests/arquitectura-guardrails.test.ts`: sin excepciones nuevas; las tablas nuevas pasan por prefijo.
- Las pantallas nuevas entran solas en las pruebas `pantallas-*` (manifiesto de `next build`).

---

## 7. Orden de construcción (pasos pequeños, cada uno con su «hecho»)

Cada paso: código + pruebas + `node scripts/check-architecture-map.js` + commit en `feature/agencia-autonoma`. Al cerrar
cada fase: `docs/ESTADO.md`, documento de sesión, revisor de código (Sonnet) sobre el diff y `bash scripts/test-commit.sh`.
Sin desplegar esta noche (plan del 11 dic).

| # | Paso | Hecho cuando |
|---|---|---|
| 1.1 | `action-classes.ts`, `actionClass` en las 11 herramientas, filtro `nunca` en `availableTools` | Pruebas de clases verdes; ninguna herramienta de cambio sin clase |
| 1.2 | Registros de §0.2 (fase 1) y `setSwitchReader`; 8 automatizaciones apagadas | Panel muestra los interruptores apagados; mapa pasa |
| 1.3 | Migración 0102 (con `pg_dump` antes) y esquema | `pnpm db:migrate` en local sin error; columnas rellenas en `agent_tool` |
| 1.4 | `trust.ts` + enganche en `proposeOrRun`/`decideAgentTool` + autopilot `ap:to:` | Con interruptor apagado, pruebas antiguas de autonomía iguales; encendido, tope por clase |
| 1.5 | `verify.ts` + `ref` en ejecutores + `runActionVerify` | Prueba de pendiente→ok/fallo; respuesta del agente distingue «comprobado» |
| 1.6 | `approvals.ts`, fuentes (ops, ads, seo, comms), callbacks `dl:`, acciones | Escenario simulado: propuesta de Ads → aviso a Eury → aprueba por botón → cola de Ads aprobada; vencida → escala al dueño |
| 1.7 | Para ti con delegado, pestaña Aprobaciones, sección en Mis tareas | Pantallas abren con admin/editor/lector; Para ti igual con interruptor apagado |
| 1.8 | Alarmas en `health.ts` | Incidencia se abre y cierra con datos simulados |
| 1.9 | `resumen-matinal.ts` + gancho en `reports.ts` | `buildMorningBrief` igual con interruptor apagado; encendido, tres bloques con máximos |
| 2.1 | Migración 0103, registro de tipos, juez, examen del juez | Examen del juez registrado; `reviewNowAction` sobre un `email_reply` simulado guarda revisión con `independent` |
| 2.2 | Muestreo, ficha, pestaña Calidad, etapa «ia» de aprobaciones | Proceso `ai.calidad` corre en el trabajador; ficha muestra acuerdo juez-persona |
| 2.3 | Mecánico (con su interruptor) | Propuesta con nota antes/después usando `startPromptEval` con borrador; aplicar solo super_admin |
| 3.1 | Migración 0104, correcciones (oyente de `emitDecision`), reglas propuestas | Dos rechazos parecidos generan una regla propuesta con evidencia |
| 3.2 | Procedimientos, versiones, curador, `learningContext` en el motor | Con interruptor apagado el prompt del agente no cambia (prueba de texto); encendido, reglas activas presentes |
| 3.3 | Memoria, búsqueda en conversaciones, consolidación (apagada) | Búsqueda devuelve procedencia; externo nunca activo |
| 4.1 | Migración 0105, `budget.ts` en `callAI` y `runAgent` | Prueba de corte sin reserva; apagado no cambia nada |
| 4.2 | Órdenes, objetivos, runner, juez de turnos, tablero | Objetivo simulado: 3 turnos, juez, tope; bucle cortado |
| 4.3 | Pasos SEO y métricas (base del bloque H), pestaña Objetivos, coste por resultado | Objetivo sobre un proyecto propio de pruebas recorre arranque → brief → artículo en borrador → tarea humana de alta |

**Apagado por defecto:** las 8 automatizaciones; además, dentro de cada una, los campos de más riesgo (`aiStage`,
`mechanic`, `consolidate`) vienen en `false`, todas las rúbricas nacen en `apagado`, todas las reglas de aprobación hay que
crearlas (sin reglas, todo sigue yendo al dueño como hoy) y todo objetivo u orden nace en `propuesto`/`borrador` hasta que
el dueño lo activa.

---

## 8. Riesgos y lo que no está verificado

**Riesgos.**
- *Volumen bajo de decisiones:* con pocas propuestas la escalera casi nunca llegará a 30 decisiones; es lo correcto
  (Monte Carlo retiró su modo automático), pero puede parecer que «no hace nada».
- *Desincronización de asignaciones:* si una cola se decide por otro camino, la asignación se cierra en la siguiente
  sincronización (≤ 2 min); en ese hueco un aviso de Telegram puede quedar viejo (el botón responde «ya estaba decidida»).
- *Juez mal calibrado:* por eso nace en sombra y se mide el acuerdo con las personas antes de que influya.
- *Arreglos sobreajustados al examen:* el mecánico propone y Enric decide; los exámenes tienen pocos casos.
- *Tope duro global:* al llegar, se paran todas las funciones de IA (también interpretar correos o transcribir voz). Es la
  intención («corta de verdad»), pero conviene que Enric decida si quiere exenciones.
- *Coste del multiagente:* un objetivo puede gastar mucho; topes por objetivo (5 $ por defecto) y global.
- *Para ti más lento:* una consulta más; si pasa de 300 ms se cachea 60 s como `seoEventsCached`.
- *El trabajador de la cola (`APP_ROLE=worker`) tiene que estar en marcha* para juez, curador, consolidación y objetivos;
  en local se arranca con el compose de siempre (sin el bot real: memoria `local-app-no-arrancar-con-bot`).

**Decisiones que quedan para Enric** (apuntadas como hipótesis, no bloquean la construcción):
1. ¿Puede un aprobador humano delegado (no Enric) aprobar un correo a un cliente? Por defecto, no: la fuente
   `core.client_message` sigue yendo al dueño hasta que él cree una regla.
2. Exenciones del tope duro global (ninguna por defecto).
3. Si el juez puede ser de OpenAI o Gemini (datos de clientes a otro proveedor que ya tiene clave activa) o solo otro modelo
   de Anthropic. Por defecto: otro proveedor si hay clave activa.

**No verificado.**
- Que Eury, Jesús M y Mayelin tengan `ops_telegram_members` enlazados con el mismo `clickupUserId` que usará la regla
  (lo dice la fase 0 del estudio, comprobado el 10 dic en el panel, no en la base).
- El formato exacto de `dedupe_key` y los estados de `ops_clickup_outbox` que usará el verificador (leer `outbox.ts` al
  construir el paso 1.5).
- Que `approvePlanItem` de SEO y `approveProposal` de Ads se puedan llamar fuera de su acción sin efectos secundarios
  distintos (avisos, revalidaciones); se revisa al escribir cada adaptador.
- Precios del juez por llamada y cuánto gastará el muestreo al mes (estimación: céntimos al día con el 10 %, sin medir).
- Que el índice GIN en `agt_messages` se cree en segundos en producción (tabla pequeña por retención, sin medir).
- El comportamiento de `startPromptEval` cuando se lanza desde un trabajo de la cola (hoy se lanza desde el panel).
- Que `ai_jobs.project_id` venga relleno en las llamadas que importan para el coste por cliente (en muchas no lo está).

**Líneas rojas:** ninguna pieza exige tocar `app/(login)/` ni `lib/auth/` (solo se usan los permisos que existen) ni una
migración destructiva. Si al construir apareciera la necesidad, se para y se pregunta a Enric.

---

## Auditoría

Hecha el 11 dic 2026 por Fable 5.2 con esfuerzo alto, sobre el código real. Informe íntegro en
`docs/AUDITORIA-DISENO-AGENCIA-AUTONOMA.md`. **Veredicto:** fase 1 sí tras G1-G3; fases 2 y 3 sí con sus arreglos; fase 4
y bloque H no hasta cerrar G4, M10 y la marca de proyecto propio.

**Lo que se cambia por la auditoría (manda sobre lo escrito arriba si lo contradice):**
- **G1, numeración:** `0102` es de `feature/agente-web`. La agencia usa 0103 (fase 1), 0104 (fase 2), 0105 (fase 3) y
  0106 (fase 4). Quien fusione en segundo lugar renumera y pone un `when` estrictamente mayor.
- **G2, enviar:** `createClientMessage` fuerza la aprobación cuando el autor es un agente, sea cual sea
  `comms_approval`, con su prueba. §0.4 y §4.1 se leen con esa corrección: `escribir_al_cliente` y
  `seo_proponer_cambio_plan` no pasan por `proposeOrRun`.
- **G3, clase por contenido:** `classOfAction(tool, data)` en lugar de una clase fija por herramienta.
  `actualizar_cliente` con `quitar` no vacío o con estado «baja» es «borrar».
- **G4, tope de gasto:** `assertBudget(tenantId)` del núcleo en todos los puntos que llaman a IA (también voz,
  transcripción, `summarize`, clustering y embeddings), más una barrera de pruebas que lo exige. El coste `NULL`
  se trata como estimado y `GoalStepKind.run` devuelve `costUsd`. Es requisito de la fase 4.
- **M2:** columna anulable `decided_how` (persona, delegado, plazo, ia). La escalera cuenta solo las decisiones del
  dueño, y `ap:to` reevalúa al pulsar y caduca a los 7 días.
- **M3:** subir la autonomía, las reglas de enviar/gastar/publicar/borrar y los interruptores `agencia_presupuesto` y
  `agencia_confianza` exigen `isInboxOwner`, no basta `admin`. Hay tope por clase en `setToolAutonomy`.
- **M4:** puerta explícita en `emitDecision`→`recordCorrection`, `verifyAfterExec`, el texto al modelo,
  `runActionVerify` y el revisor IA. Los procesos de cola se dan de alta de forma perezosa al encender.
- **M5:** reclamo atómico (`WHERE status='abierta' AND stage=:n`); si la cola devuelve `ok:false`, la asignación pasa a
  `error` y escala al dueño. Único parcial `WHERE status='abierta'`. El plazo se pausa si hay una nota pendiente y no se
  aplica «hacer» si el aprobador no fue notificado.
- **M6:** se usan las firmas reales (ver el informe). Se añade una columna a `ops_telegram_pending`, los avisos van con
  el tipo `digest` y la clave de `ops_settings` se acorta con un hash si pasa de 100 caracteres.
- **M7:** el CHECK de `agt_memories` se basa en `human_approved`, no en `decided_by`.
- **M8:** el juez usa por defecto otro modelo de Anthropic. Otro proveedor solo por rúbrica y con la decisión de Enric.
- **M9-M13:** se incorporan en sus pasos: evento desde `email_reply`, motivo opcional en `at:no`, marca de origen
  externo en las reglas, cola con `maxConcurrent 1` y `maxAttempts 1`, el mecánico solo con caso fallido añadido al
  examen, cada interruptor en el paso que lo usa, el criterio de 4.3 en modo simulado y fuentes «delegables» con
  resumen reducido.
- **Bloque H:** marca de proyecto propio (toca el núcleo; va por protocolo), `wake_at` y topes por periodo, serie de la
  métrica, tarjetas con fecha programada y pasos de palabras clave, estructura, enlazado y `web.*`. Todo aditivo, en la
  migración de la fase 4.
- **Para Enric:** qué queda solo para el dueño (M3), el proveedor del juez (M8) y la marca de proyecto propio.
