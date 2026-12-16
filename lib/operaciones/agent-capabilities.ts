import 'server-only';

// Lo que Operaciones pone al servicio de los agentes (13 nov 2026), publicado en el registro del núcleo
// (lib/core/capabilities.ts) para que el módulo Agentes lo use sin importar Operaciones:
//   - Herramientas de LECTURA (se ejecutan al momento): estado del equipo, tareas de una persona, jornada, lo que espera de
//     Enric, ficha de un cliente, encargos recientes, gasto de IA y servidor, informe de la semana, calendario.
//   - Herramientas de CAMBIO (crear encargo, reasignar, mover fecha, comentar, apuntar una ausencia): pasan por el MOTOR DE
//     ACCIONES (tipo «agent_tool»). Con autonomía «con tu aprobación» (por defecto) se envía la propuesta a Enric con
//     ✅ Hacerlo / ✖️ Descartar; en «autónomo» se hace y queda registrado. La autonomía es por herramienta.
//   - Salida por Telegram para el agente (texto, nota de voz, «escribiendo…» y aviso fiable al dueño).
import { randomUUID } from 'crypto';
import { and, asc, desc, eq, notInArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAgentActions, opsRequests, roles, userRoles, users } from '@/lib/db/schema';
import { getPrompt } from '@/lib/ai/gateway';
import { classOfAction, isActionClass, type ActionClass } from '@/lib/core/action-classes';
import { changeExecutor, type DecidedBy, emitDecision, getTool, registerApprovalSource, registerClientDeleteGuard, setSwitchReader, type ApprovalItem, type ApprovalSource, registerTools, registerWorkSource, setChangeProposer, setClientServicesSource, setEmailOutbound, setTeamDirectory, setTeamMail, setTelegramOutbound, type AgentTool, type ToolContext, type ToolResult } from '@/lib/core/capabilities';
import { decideAction, getAction, recordAction, type Autonomy } from '@/lib/operaciones/agent-actions';
import { OPS_WORK_SOURCE } from '@/lib/operaciones/work-source';
import { getCalendar, saveCalendar, validateEntry, KIND_LABEL, type CalendarEntry } from '@/lib/operaciones/calendar';
import { findClientInText, getLevels, getServices, listClients, normText, type ClientWithServices } from '@/lib/operaciones/clients';
import { applyClientPlan, loadTarget, MEMORY_KINDS, opsSheetText, planClientChange, planHtml, type AgentClientInput, type ClientPlan, type MemoryKind } from '@/lib/operaciones/client-write';
import { addMemory, ClientError, getClientSheet, sheetText } from '@/lib/core/clients';
import { getInbox, waitLabel } from '@/lib/operaciones/inbox';
import { getCurrentDays, todayIn } from '@/lib/operaciones/jornada';
import { enqueueNotification } from '@/lib/operaciones/notifications';
import { enqueueOutbox } from '@/lib/operaciones/outbox';
import { getPendingEmailProposals } from '@/lib/operaciones/owner-queue';
import { ALL_SPACES, NOTE_PROMPT_KEY, proposeRequests } from '@/lib/operaciones/request-proposer';
import { getStructure, selectedSpaces, validClient, type CachedStructure } from '@/lib/operaciones/structure';
import { syncToClickUp } from '@/lib/operaciones/sync';
import { decodeBotToken, getOwnerMember, getTelegramConfig } from '@/lib/operaciones/telegram-config';
import { registerCommsBridge } from '@/lib/operaciones/comms-bridge';
import { closeNotice, notifyMember, OPS_TEAM_DIRECTORY, OPS_TEAM_MAIL } from '@/lib/operaciones/team-bridge';
import { clampMessage, escapeHtml, htmlToPlain, tg, tgSendVoice } from '@/lib/operaciones/telegram';
import { readyDeptBotToken } from '@/lib/operaciones/dept-bots';
import { estadoSistemaTool } from '@/lib/operaciones/system-report';
import { siguienteTareaTool, tareasPropiasTool } from '@/lib/operaciones/next-task';
import { getTeamToday } from '@/lib/operaciones/team-today';
import { effectiveToolAutonomy, getToolAutonomy, trustSwitch } from '@/lib/operaciones/trust';
import { verifyAction, verifySuffix } from '@/lib/operaciones/verify';
import { routeNewItem } from '@/lib/operaciones/approvals';
import { getAuto } from '@/lib/operaciones/automations';
import { registerKbVideoJobs } from '@/lib/operaciones/kb-videos';
import { registerClientBatch } from '@/lib/operaciones/client-batch';
import type { ProposalItem } from '@/lib/operaciones/note-types';

const TZ = 'Europe/Madrid';
const MAX_LIST = 25;
const ok = (content: string): ToolResult => ({ ok: true, content });
const fail = (content: string): ToolResult => ({ ok: false, content });
/** Falta un dato que tiene que dar la persona (qué lista, qué cliente, qué tarea): no es un fallo de la herramienta. */
const ask = (content: string): ToolResult => ({ ok: false, content, needsInput: true });
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// --- Búsquedas comunes -----------------------------------------------------------------------------

async function findMember(tenantId: string, name: string) {
  const members = (await getStructure(tenantId)).members;
  const q = normText(name);
  if (!q) return { member: null, options: members.map((m) => m.username) };
  const exact = members.filter((m) => normText(m.username) === q);
  if (exact.length === 1) return { member: exact[0], options: [] };
  const partial = members.filter((m) => normText(m.username).split(' ').some((w) => w.startsWith(q)) || normText(m.username).includes(q));
  return partial.length === 1 ? { member: partial[0], options: [] } : { member: null, options: (partial.length ? partial : members).map((m) => m.username) };
}

type FoundTask = { taskId: string; title: string; url: string | null; assigneeIds: string[]; requestId: string | null };

/** Tarea por su nombre: primero encargos abiertos de la herramienta, luego las tareas de hoy y vencidas de ClickUp. */
async function findTask(tenantId: string, text: string): Promise<{ task: FoundTask | null; options: string[] }> {
  const q = normText(text);
  const reqs = await db
    .select()
    .from(opsRequests)
    .where(and(eq(opsRequests.tenantId, tenantId), eq(opsRequests.status, 'creado'), notInArray(opsRequests.workStatus, ['completado'])))
    .orderBy(desc(opsRequests.createdAt))
    .limit(300);
  const fromReqs: FoundTask[] = reqs
    .filter((r) => r.clickupTaskId && normText(r.title).includes(q))
    .map((r) => ({ taskId: r.clickupTaskId!, title: r.title, url: r.clickupTaskUrl, assigneeIds: r.assigneeClickupId ? [r.assigneeClickupId] : [], requestId: r.id }));
  let found = fromReqs;
  if (!found.length) {
    try {
      const team = await getTeamToday(tenantId);
      const seen = new Set<string>();
      found = team.members
        .flatMap((m) => [...m.today, ...m.overdue])
        .filter((t) => normText(t.name).includes(q) && !seen.has(t.id) && (seen.add(t.id), true))
        .map((t) => ({ taskId: t.id, title: t.name, url: t.url, assigneeIds: t.assigneeIds.map(String), requestId: null }));
    } catch {
      /* sin ClickUp: solo encargos */
    }
  }
  if (found.length === 1) return { task: found[0], options: [] };
  return { task: null, options: found.slice(0, 8).map((t) => t.title) };
}

// --- Autonomía por herramienta y propuestas ----------------------------------------------------------

// La autonomía por herramienta vive en trust.ts (agencia, fase 1) y se reexporta aquí para quien ya la usaba.
export { getToolAutonomy, setToolAutonomy } from '@/lib/operaciones/trust';

type Executor = (tenantId: string, input: Record<string, unknown>, by: string, decidedBy?: DecidedBy) => Promise<ToolResult>;
const EXECUTORS: Record<string, Executor> = {};

/** Clase de una acción concreta (G3): la de su herramienta registrada y la de sus datos; sin herramienta, «enviar». */
export function actionClassFor(tool: string, data: Record<string, unknown>): ActionClass {
  return classOfAction(getTool(tool), data);
}

/**
 * Herramienta de cambio: prepara la propuesta (texto legible + datos ya resueltos) y la ejecuta o la manda a aprobar.
 * Agencia, fase 1 (11 dic 2026), todo detrás de su interruptor (M4: apagado, idéntico a antes):
 *   - «Agencia: confianza»: autonomía por agente con el tope de la clase y verificación tras actuar.
 *   - «Agencia: aprobadores delegados»: si una regla delega esta propuesta, el aviso va al aprobador y NO al dueño (M1:
 *     sin aviso doble para las propuestas de los agentes; ver el documento de sesión del 11 dic).
 * La herramienta, el agente y la clase se guardan siempre en la fila (columnas nuevas; no cambian ninguna salida).
 */
async function proposeOrRun(ctx: ToolContext, tool: string, summaryHtml: string, data: Record<string, unknown>): Promise<ToolResult> {
  const trust = await trustSwitch(ctx.tenantId);
  const cls = actionClassFor(tool, data);
  const configured = await effectiveToolAutonomy(ctx.tenantId, tool, ctx.agentKey, cls, trust.on);
  // Si el agente leyó una web en este turno, nada se ejecuta solo (I13).
  const autonomy: Autonomy = configured === 'autonomo' && ctx.untrustedInput ? 'aprobacion' : configured;
  const exec = EXECUTORS[tool] ?? changeExecutor(tool);
  if (!exec) return fail('Esa acción no está disponible.');
  const cols = { tool, agentKey: ctx.agentKey.slice(0, 40), actionClass: cls };
  if (autonomy === 'autonomo') {
    const res = await exec(ctx.tenantId, data, `Agente (${ctx.agentKey})`, { kind: 'agente' });
    // Verificación tras actuar: solo con la puerta encendida (M4).
    const verify = trust.on && trust.cfg.verify && res.ok ? await verifyAction(ctx.tenantId, tool, data, res.refs) : null;
    await recordAction({
      tenantId: ctx.tenantId,
      kind: 'agent_tool',
      status: 'auto',
      autonomy,
      summary: htmlToPlain(summaryHtml).slice(0, 480),
      proposal: { tool, data, agent: ctx.agentKey, requestedBy: ctx.actor.name },
      final: trust.on ? { result: res.content, refs: res.refs ?? [] } : { result: res.content },
      decidedVia: 'agente',
      dedupeKey: `agent_tool:${randomUUID()}`,
      extra: { ...cols, ...(verify ? { verifyStatus: verify.status, verifyDetail: verify.detail.slice(0, 500), verifiedAt: verify.status === 'pendiente' ? null : new Date() } : {}) }
    });
    return verify ? { ...res, content: `${res.content}${verifySuffix(verify)}` } : res;
  }
  const action = await recordAction({
    tenantId: ctx.tenantId,
    kind: 'agent_tool',
    status: autonomy === 'sombra' ? 'sombra' : 'propuesto',
    autonomy,
    summary: htmlToPlain(summaryHtml).slice(0, 480),
    proposal: { tool, data, agent: ctx.agentKey, requestedBy: ctx.actor.name, conversationId: ctx.conversationId, ...(ctx.untrustedInput ? { untrusted: true } : {}) },
    dedupeKey: `agent_tool:${randomUUID()}`,
    extra: cols
  });
  if (!action) return fail('No se pudo registrar la propuesta.');
  if (autonomy === 'sombra') return ok('Modo sombra: la acción queda anotada para medir, pero no se ejecuta ni se pide aprobación. Díselo a quien te habla.');
  const buttons = [[{ text: '✅ Hacerlo', data: `at:ok:${action.id}` }, { text: '✖️ Descartar', data: `at:no:${action.id}` }]];
  // Conversación por Telegram con el dueño: la propuesta va dentro de la respuesta del agente (un solo mensaje).
  if (ctx.channel === 'telegram' && ctx.actor.isOwner) {
    return {
      ok: true,
      proposed: true,
      card: { html: clampMessage(summaryHtml), buttons },
      content:
        'Propuesta preparada: se enseña a Enric justo debajo de tu respuesta, con los botones ✅ Hacerlo / ✖️ Descartar. No está hecha todavía. No repitas su contenido: di en una o dos frases qué le propones y, si falta algo importante, pregúntalo.'
    };
  }
  // Aprobadores delegados (apagado: routeNewItem devuelve null sin tocar nada).
  const routed = await routeNewItem(ctx.tenantId, 'ops.agent_tool', action.id).catch((e) => {
    console.error('[agente] aprobación delegada:', e instanceof Error ? e.message : e);
    return null;
  });
  // Ya enrutada (también si se escaló por no poder avisar al delegado: el aviso ya salió, no se duplica al dueño).
  if (routed) return { ok: true, proposed: true, content: routed.escalated ? `Propuesta enviada a ${routed.assignee} para que la apruebe (no se pudo avisar a quien la aprueba normalmente). No está hecha todavía: dilo así.` : `Propuesta enviada a ${routed.assignee}, que es quien la aprueba, con un plazo. No está hecha todavía: dilo así.` };
  const owner = await getOwnerMember(ctx.tenantId);
  if (!owner) return fail('No hay dueño con Telegram vinculado para aprobar.');
  await enqueueNotification({
    tenantId: ctx.tenantId,
    kind: 'digest',
    dedupeKey: `at:prop:${action.id}`,
    forClickupUserId: owner.clickupUserId,
    forName: owner.username,
    payload: {
      text: clampMessage(`🤖 <b>Propuesta del agente</b>\n${summaryHtml}`),
      toOwner: true,
      buttons
    }
  });
  return { ok: true, proposed: true, content: `Propuesta enviada a ${owner.username} con los botones ✅ Hacerlo / ✖️ Descartar. No está hecha todavía: dilo así.` };
}

/** Botones at:ok/at:no (solo el dueño) y Para ti en la web (via «panel»). Devuelve el texto de respuesta para el botón y la línea para el mensaje. */
export const AGENT_TOOL_CALLBACK_RE = /^at:(ok|no):([0-9a-f-]{36})$/;

/**
 * Decide una propuesta. `opts.how` (M2): quién decidió (sin él, el dueño, como siempre); con el plazo vencido la vía es
 * «agente» y el nombre «Plazo vencido» (el CHECK de decided_via ya lo admite).
 */
export async function decideAgentTool(
  tenantId: string,
  actionId: string,
  approve: boolean,
  byName: string,
  via: 'telegram' | 'panel' | 'agente' = 'telegram',
  opts: { how?: 'dueno' | 'delegado' | 'plazo'; note?: string | null; decidedBy?: DecidedBy } = {}
): Promise<{ answer: string; line: string }> {
  const action = await getAction(tenantId, actionId);
  if (!action || action.kind !== 'agent_tool') return { answer: 'Esta propuesta ya no existe.', line: '' };
  if (action.status !== 'propuesto') return { answer: 'Esta propuesta ya estaba decidida.', line: '' };
  const p = action.proposal as { tool: string; data: Record<string, unknown>; agent?: string; untrusted?: boolean };
  const event = (outcome: 'aprobado' | 'rechazado') =>
    emitDecision({ tenantId, source: 'ops.agent_tool', refId: actionId, agentKey: action.agentKey ?? p.agent ?? null, tool: action.tool ?? p.tool, outcome, before: p.data, after: null, note: opts.note ?? null, byName, how: opts.how ?? 'dueno', at: new Date(), untrusted: p.untrusted === true });
  if (!approve) {
    const done = await decideAction(tenantId, actionId, { status: 'rechazado', via, byName, how: opts.how, note: opts.note });
    if (!done) return { answer: 'Esta propuesta ya estaba decidida.', line: '' };
    await event('rechazado');
    return { answer: 'Descartada.', line: '✖️ Descartada' };
  }
  const exec = EXECUTORS[p.tool] ?? changeExecutor(p.tool);
  if (!exec) return { answer: 'Esa acción ya no está disponible.', line: '' };
  const decided = await decideAction(tenantId, actionId, { status: 'aprobado', via, byName, how: opts.how, note: opts.note });
  if (!decided) return { answer: 'Esta propuesta ya estaba decidida.', line: '' };
  // Tanda 2: el ejecutor sabe quién decidió (persona identificada, plazo o sistema). Sin dato, «sistema»: nunca una persona.
  const res = await exec(tenantId, p.data, byName, opts.decidedBy ?? { kind: 'sistema' });
  let suffix = '';
  const trust = await trustSwitch(tenantId);
  if (trust.on && trust.cfg.verify && res.ok) {
    const v = await verifyAction(tenantId, p.tool, p.data, res.refs);
    await db
      .update(opsAgentActions)
      .set({ verifyStatus: v.status, verifyDetail: v.detail.slice(0, 500), verifiedAt: v.status === 'pendiente' ? null : new Date(), final: { result: res.content, refs: res.refs ?? [] } })
      .where(eq(opsAgentActions.id, actionId));
    suffix = verifySuffix(v);
  }
  await event('aprobado');
  return { answer: res.ok ? '✅ Hecho.' : 'No se pudo hacer.', line: `${res.ok ? '✅' : '⚠️'} ${res.content}${suffix}` };
}

// --- Fuente de aprobaciones «ops.agent_tool» (agencia, fase 1) ------------------------------------------------------
// Las propuestas de los agentes como fuente del registro del núcleo. Delegable; las fichas de cliente (pueden llevar el
// contrato) y lo de clases que siempre necesitan una persona no se delegan nunca (M13).
const NOT_DELEGABLE_TOOLS = new Set(['crear_cliente', 'actualizar_cliente']);

function agentToolItem(a: { id: string; summary: string; tool: string | null; actionClass: string | null; proposal: unknown; createdAt: Date }): ApprovalItem {
  const p = (a.proposal ?? {}) as { tool?: string; data?: Record<string, unknown>; untrusted?: boolean };
  const tool = a.tool ?? p.tool ?? null;
  const cls = isActionClass(a.actionClass) ? a.actionClass : actionClassFor(tool ?? '', p.data ?? {});
  const t = tool ? getTool(tool) : null;
  const clientId = typeof p.data?.clientId === 'string' ? p.data.clientId : null;
  return {
    sourceKey: 'ops.agent_tool',
    itemId: a.id,
    title: (t ? `${t.title}: ${a.summary}` : a.summary).slice(0, 200),
    summaryHtml: escapeHtml(a.summary),
    delegateSummaryHtml: escapeHtml(a.summary),
    clientId,
    tool,
    area: 'operaciones',
    actionClass: cls,
    createdAt: a.createdAt,
    href: '/dashboard/para-ti',
    // I13: si el agente leyó una web al proponerlo, lo decide el dueño (nunca un delegado ni el plazo).
    delegable: !(tool && NOT_DELEGABLE_TOOLS.has(tool)) && p.untrusted !== true
  };
}

export const OPS_AGENT_TOOL_SOURCE: ApprovalSource = {
  key: 'ops.agent_tool',
  module: 'operaciones',
  label: 'Propuestas de los agentes',
  delegable: true,
  // Lo que puede delegarse por aquí; lo de enviar/gastar/publicar/borrar nunca se delega (va al dueño, como hoy).
  classes: ['preparar', 'interno'],
  async listPending(tenantId, limit) {
    const rows = await db
      .select({ id: opsAgentActions.id, summary: opsAgentActions.summary, tool: opsAgentActions.tool, actionClass: opsAgentActions.actionClass, proposal: opsAgentActions.proposal, createdAt: opsAgentActions.createdAt })
      .from(opsAgentActions)
      .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.kind, 'agent_tool'), eq(opsAgentActions.status, 'propuesto')))
      .orderBy(asc(opsAgentActions.createdAt))
      .limit(limit);
    return rows.map(agentToolItem);
  },
  async getItem(tenantId, itemId) {
    const a = await getAction(tenantId, itemId);
    return a && a.kind === 'agent_tool' && a.status === 'propuesto' ? agentToolItem(a) : null;
  },
  async isPending(tenantId, itemId) {
    const a = await getAction(tenantId, itemId);
    return Boolean(a && a.status === 'propuesto');
  },
  async decide(tenantId, itemId, d) {
    const r = await decideAgentTool(tenantId, itemId, d.decision === 'aprobar', d.byName, d.via === 'plazo' ? 'agente' : d.via, { how: d.how, note: d.note ?? null, decidedBy: d.how === 'plazo' ? { kind: 'plazo' } : d.decidedBy });
    if (!r.line) return { ok: false, message: r.answer };
    return { ok: true, message: r.line.replace(/^\S+\s/, '') || r.answer };
  }
};

// --- Herramientas de lectura ---------------------------------------------------------------------

const estadoEquipo: AgentTool = {
  name: 'estado_equipo',
  module: 'operaciones',
  title: 'Estado del equipo hoy',
  description: 'Cómo está hoy cada persona del equipo: jornada (trabajando, en pausa, ausente, sin empezar), con qué tarea, y cuántas tareas tiene para hoy y vencidas. Úsala para preguntas del tipo «¿cómo va el equipo?», «¿quién no ha fichado?».',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  async run(ctx) {
    const [days, team, owner] = await Promise.all([getCurrentDays(ctx.tenantId), getTeamToday(ctx.tenantId).catch(() => null), getOwnerMember(ctx.tenantId)]);
    const lines: string[] = [];
    for (const m of team?.members ?? []) {
      const d = days.get(m.member.id);
      const st = d ? `${d.state.status}${d.state.activeTask ? ` (con «${d.state.activeTask.name}»)` : ''}` : 'sin ficha';
      lines.push(`- ${m.member.username}${m.member.id === owner?.clickupUserId ? ' (Enric, dueño)' : ''}: jornada ${st}; ${m.today.length} tareas hoy, ${m.overdue.length} vencidas`);
    }
    if (!lines.length) for (const [, d] of days) lines.push(`- ${d.person.name}: jornada ${d.state.status}`);
    return ok(lines.join('\n') || 'Sin datos del equipo.');
  }
};

const tareasPersona: AgentTool = {
  name: 'tareas_de_persona',
  module: 'operaciones',
  title: 'Tareas de una persona',
  description: 'Lista las tareas de hoy y vencidas de una persona del equipo (de ClickUp), con su enlace.',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: { persona: { type: 'string', description: 'Nombre de la persona (vale el nombre de pila)' } }, required: ['persona'], additionalProperties: false },
  async run(ctx, input) {
    const { member, options } = await findMember(ctx.tenantId, str(input.persona));
    if (!member) return fail(`No sé a quién te refieres. Personas: ${options.join(', ')}`);
    const team = await getTeamToday(ctx.tenantId);
    const m = team.members.find((x) => x.member.id === member.id);
    if (!m) return ok(`${member.username} no tiene tareas para hoy ni vencidas.`);
    const fmt = (t: { name: string; url: string; dueDate: number | null }) => `- ${t.name}${t.dueDate ? ` (vence ${new Date(t.dueDate).toISOString().slice(0, 10)})` : ''} ${t.url}`;
    return ok([`${member.username}:`, `Hoy (${m.today.length}):`, ...m.today.slice(0, MAX_LIST).map(fmt), `Vencidas (${m.overdue.length}):`, ...m.overdue.slice(0, MAX_LIST).map(fmt)].join('\n'));
  }
};

const pendientesDueno: AgentTool = {
  name: 'pendientes_de_enric',
  module: 'operaciones',
  title: 'Lo que espera de Enric',
  description: 'Revisiones, bloqueos escalados y respuestas a correos de clientes que esperan la decisión de Enric, con su antigüedad.',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  async run(ctx) {
    const [inbox, emails] = await Promise.all([getInbox(ctx.tenantId), getPendingEmailProposals(ctx.tenantId)]);
    const lines = [
      ...emails.map((e) => `- Correo de ${e.clientName ?? e.from}: «${e.subject}» (espera ${waitLabel(e.since)})`),
      ...inbox.map((i) => `- ${i.kind === 'review' ? 'Revisión' : 'Bloqueo'}: «${i.req.title}» (espera ${waitLabel(i.since)})`)
    ];
    return ok(lines.length ? lines.join('\n') : 'Nada espera la decisión de Enric.');
  }
};

const fichaCliente: AgentTool = {
  name: 'ficha_cliente',
  module: 'operaciones',
  title: 'Ficha de un cliente',
  description:
    'Ficha completa de un cliente: estado, empresa, negocio, objetivos y estrategia, contactos (con rol y canal preferido), locales, webs y cuentas (con su acceso), competencia, memoria, nivel, servicios con responsable y ClickUp, y qué le falta a la ficha. Léela antes de editar una ficha o de trabajar para un cliente.',
  risk: 'lectura',
  external: true, // M7: memoria y datos con texto de clientes y de webs
  inputSchema: { type: 'object', properties: { cliente: { type: 'string' } }, required: ['cliente'], additionalProperties: false },
  async run(ctx, input) {
    const { client, options } = await findClient(ctx.tenantId, str(input.cliente));
    if (!client) return ask(options.length ? `Hay varios clientes posibles: ${options.join(' | ')}. Pregunta cuál.` : 'No encuentro ese cliente.');
    const sheet = await getClientSheet(ctx.tenantId, client.id);
    if (!sheet) return ask('No encuentro ese cliente.');
    // El contrato (cuota) solo para el dueño.
    return ok(`${sheetText(sheet, { withContract: ctx.actor.isOwner })}\n${await opsSheetText(ctx.tenantId, client)}`);
  }
};

/** Cliente por nombre o alias: exacto o, si no, el único que lo contenga. */
async function findClient(tenantId: string, text: string): Promise<{ client: ClientWithServices | null; options: string[] }> {
  const clients = await listClients(tenantId);
  const q = normText(text);
  if (!q) return { client: null, options: [] };
  const hit = findClientInText(clients, text);
  if (hit) return { client: hit, options: [] };
  const partial = clients.filter((c) => normText(c.name).includes(q) || c.aliases.some((a) => normText(a).includes(q)));
  return partial.length === 1 ? { client: partial[0], options: [] } : { client: null, options: partial.slice(0, 8).map((c) => c.name) };
}

const encargosRecientes: AgentTool = {
  name: 'encargos_recientes',
  module: 'operaciones',
  title: 'Encargos recientes',
  description: 'Últimos encargos creados en la herramienta, filtrables por cliente o persona, con su estado (asignado, en curso, en revisión, completado…).',
  risk: 'lectura',
  external: true, // M7: títulos y peticiones con texto de clientes
  inputSchema: { type: 'object', properties: { cliente: { type: 'string' }, persona: { type: 'string' } }, additionalProperties: false },
  async run(ctx, input) {
    const rows = await db.select().from(opsRequests).where(eq(opsRequests.tenantId, ctx.tenantId)).orderBy(desc(opsRequests.createdAt)).limit(200);
    const qc = normText(str(input.cliente));
    const qp = normText(str(input.persona));
    const list = rows.filter((r) => (!qc || normText(r.clientName ?? '').includes(qc) || normText(r.title).includes(qc)) && (!qp || normText(r.assigneeName ?? '').includes(qp))).slice(0, MAX_LIST);
    return ok(list.length ? list.map((r) => `- «${r.title}» · ${r.assigneeName ?? 'sin asignar'} · ${r.workStatus} · ${r.dueDate ?? 'sin fecha'}${r.clickupTaskUrl ? ` · ${r.clickupTaskUrl}` : ''}`).join('\n') : 'No hay encargos con ese filtro.');
  }
};

const costes: AgentTool = {
  name: 'costes_del_sistema',
  module: 'operaciones',
  title: 'Gasto de IA y servidor',
  description: 'Gasto de IA del mes y previsión frente al presupuesto (con picos y recomendaciones) y coste y capacidad del servidor de DigitalOcean.',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  async run(ctx) {
    const { getAiOverview } = await import('@/lib/operaciones/ai-watch');
    const { getInfraOverview } = await import('@/lib/operaciones/infra-watch');
    const [ai, infra] = await Promise.all([getAiOverview(ctx.tenantId), getInfraOverview(ctx.tenantId, { cachedOnly: true })]);
    const lines = [
      `IA: ${ai.mtd.toFixed(2)} $ este mes (herramienta), previsión ${ai.forecast.toFixed(2)} $ de ${ai.settings.monthly} $ de presupuesto.`,
      ...ai.spikes.map((s) => `Pico hoy en ${s.fn}: ${s.today.usd.toFixed(2)} $ (${s.reasons[0]})`),
      ...ai.recommendations.slice(0, 3).map((r) => `Recomendación IA: ${r.title}`),
      infra.data ? `Servidor: ${infra.data.mtdUsd.toFixed(2)} $ este mes, previsión ${infra.forecast?.toFixed(2)} $; memoria ${infra.data.capacity?.memUsedPctP95_24h ?? '?'} %, disco ${infra.data.capacity?.diskUsedPct ?? '?'} %.` : 'Servidor: DigitalOcean sin conectar.'
    ];
    return ok(lines.join('\n'));
  }
};

const informeSemana: AgentTool = {
  name: 'informe_semanal',
  module: 'operaciones',
  title: 'Informe de la semana',
  description: 'Resumen de la semana pasada (o de la actual si se pide): entregas y a tiempo, horas, precisión, bloqueos, clientes en alerta, agente, sistema y pendientes.',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: { semana: { type: 'string', enum: ['pasada', 'actual'] } }, additionalProperties: false },
  async run(ctx, input) {
    const { buildWeeklyReport, mondayOf, weeklyText } = await import('@/lib/operaciones/reports');
    const { shiftDate } = await import('@/lib/operaciones/jornada');
    const thisMonday = mondayOf(todayIn(TZ));
    const r = await buildWeeklyReport(ctx.tenantId, input.semana === 'actual' ? thisMonday : shiftDate(thisMonday, -7));
    return ok(htmlToPlain(weeklyText(r, null)));
  }
};

const calendario: AgentTool = {
  name: 'calendario_equipo',
  module: 'operaciones',
  title: 'Calendario del equipo',
  description: 'Próximos festivos, vacaciones y ausencias planificadas del equipo.',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  async run(ctx) {
    const today = todayIn(TZ);
    const members = new Map((await getStructure(ctx.tenantId)).members.map((m) => [m.id, m.username]));
    const next = (await getCalendar(ctx.tenantId)).filter((e) => e.to >= today).slice(0, MAX_LIST);
    return ok(next.length ? next.map((e) => `- ${KIND_LABEL[e.kind]} ${e.name}: ${e.from}${e.to !== e.from ? ` a ${e.to}` : ''} · ${e.users?.length ? e.users.map((u) => members.get(u) ?? u).join(', ') : 'toda la agencia'}`).join('\n') : 'Sin festivos ni ausencias próximas.');
  }
};

// --- Herramientas de cambio (con aprobación) -------------------------------------------------------

async function ownerUserId(tenantId: string): Promise<number | null> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(users.tenantId, tenantId), eq(roles.name, 'super_admin')))
    .orderBy(users.id)
    .limit(1);
  return row?.id ?? null;
}

// Listas de los espacios seleccionados con su ruta legible («Espacio / Carpeta / Lista»).
function allLists(structure: CachedStructure) {
  return selectedSpaces(structure).flatMap((sp) => sp.lists.map((l) => ({ id: l.id, name: l.name, space: sp, path: [sp.name, l.folder, l.name].filter(Boolean).join(' / ') })));
}

type UsualLists = { usualListIds: string[]; usualSpaceId: string | null } | null;

/**
 * La lista que nombró Enric («formación», «Kijutech / Interno»…): exacta por nombre, o la única que lo contiene. Si
 * encajan varias (se nombró una carpeta o un espacio, p. ej. «PPC») y solo UNA es lista habitual del cliente, es esa
 * (2 dic 2026: antes fallaba aunque el cliente tuviera justo una lista habitual dentro).
 */
export function findList(structure: CachedStructure, wanted: string, client: UsualLists = null) {
  const q = normText(wanted);
  const lists = allLists(structure);
  const exact = lists.filter((l) => normText(l.name) === q || normText(l.path) === q);
  if (exact.length === 1) return { list: exact[0], options: [] as string[] };
  const partial = (exact.length ? exact : lists).filter((l) => normText(l.path).includes(q));
  if (partial.length === 1) return { list: partial[0], options: [] as string[] };
  const usual = client ? partial.filter((l) => client.usualListIds.includes(l.id)) : [];
  if (usual.length === 1) return { list: usual[0], options: [] as string[] };
  return { list: null, options: sortForClient(partial, client).slice(0, 10).map((l) => l.path) };
}

// Listas que suelen ser para trabajo interno, para sugerirlas cuando un encargo se queda sin lista y no hay cliente.
const INTERNAL_HINT = /(intern|formaci|kijutech|agencia|equipo|general|administ|procesos|propi)/;
/** Primero las listas habituales del cliente, luego las de su espacio habitual, luego el resto (orden estable). */
function sortForClient<T extends { id: string; space: { id: string } }>(lists: T[], client: UsualLists): T[] {
  if (!client) return lists;
  const rank = (l: T) => (client.usualListIds.includes(l.id) ? 0 : l.space.id === client.usualSpaceId ? 1 : 2);
  return lists.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map((x) => x.l);
}
/** Listas para sugerir: con cliente, las suyas primero (antes siempre salían las internas, también para un cliente). */
export function suggestLists(structure: CachedStructure, client: UsualLists = null): string[] {
  const lists = allLists(structure);
  const own = client ? sortForClient(lists, client).filter((l) => client.usualListIds.includes(l.id) || l.space.id === client.usualSpaceId) : [];
  if (own.length) return own.slice(0, 10).map((l) => l.path);
  const hinted = lists.filter((l) => INTERNAL_HINT.test(normText(l.path)));
  return (hinted.length ? hinted : lists).slice(0, 10).map((l) => l.path);
}

const crearEncargo: AgentTool = {
  name: 'crear_encargo',
  module: 'operaciones',
  title: 'Crear encargos',
  description:
    'Crea uno o varios encargos (tareas de ClickUp con aviso a la persona) a partir de lo que pide quien te habla, también tareas internas de la agencia (formación, investigación) sin cliente. Pasa en «texto» la petición completa en lenguaje natural, con persona, cliente y fecha si los dijo: el sistema elige lista, cliente, responsable y fecha con las fichas. Si Enric dice (o elige después) la lista de ClickUp, pásala en «lista». Si la herramienta responde que falta la lista, pregúntale a Enric cuál con las opciones que te da y vuelve a llamarla con el mismo texto y «lista».',
  risk: 'cambio',
  actionClass: 'interno',
  inputSchema: {
    type: 'object',
    properties: {
      texto: { type: 'string', description: 'La petición completa, tal como la diría Enric' },
      cliente: { type: 'string', description: 'Cliente, si se sabe' },
      lista: { type: 'string', description: 'Lista de ClickUp donde crearlo (nombre o parte), solo si Enric la dijo o la eligió' }
    },
    required: ['texto'],
    additionalProperties: false
  },
  async run(ctx, input) {
    const text = str(input.texto, 4000);
    if (!text) return fail('Falta el texto del encargo.');
    const structure = await getStructure(ctx.tenantId);
    if (!allLists(structure).length) return fail('No hay listas de ClickUp en la caché: dile a Enric que pulse «Actualizar desde ClickUp» en Ajustes.');
    // El cliente primero (2 dic 2026): sus listas habituales deciden entre varias que encajan y van primero en las sugerencias.
    const clients = await listClients(ctx.tenantId);
    const client = findClientInText(clients, `${str(input.cliente)} ${text}`);
    const wanted = str(input.lista, 200);
    const forced = wanted ? findList(structure, wanted, client) : null;
    if (forced && !forced.list) {
      return ask(forced.options.length ? `Hay varias listas que encajan con «${wanted}»: ${forced.options.join(' | ')}. Pregunta a Enric cuál.` : `No encuentro la lista «${wanted}». Algunas listas: ${suggestLists(structure, client).join(' | ')}. Pregunta a Enric cuál.`);
    }
    // Espacio: el de la lista elegida, o el habitual del cliente; si no hay ninguno (tarea interna, cliente sin ficha),
    // la IA ve las listas de TODOS los espacios seleccionados y elige (antes se miraba solo el primero).
    const space = forced?.list?.space ?? structure.spaces.find((s) => s.id === client?.usualSpaceId && s.lists.length) ?? null;
    const prompt = await getPrompt(NOTE_PROMPT_KEY);
    if (!prompt) return fail('El prompt de conversión de notas está desactivado.');
    const { items, notConverted } = await proposeRequests(ctx.tenantId, { text, spaceId: space?.id ?? ALL_SPACES, spaceName: space?.name ?? 'todos los espacios', assigneeClickupId: null, assigneeName: null }, prompt);
    if (forced?.list) for (const i of items) i.listId = forced.list.id;
    const extra = notConverted.length ? ` Además, no son encargos: ${notConverted.join('; ')}.` : '';
    if (!items.length) {
      return ask(`No he visto ninguna tarea concreta en lo que pide.${extra} Si Enric quiere crearla igualmente, vuelve a llamarme con un «texto» que diga directamente la tarea: qué hay que hacer, quién y para cuándo.`);
    }
    const noList = items.filter((i) => !i.listId);
    if (noList.length) {
      // Antes se descartaban en silencio y el aviso no decía qué se había perdido (19 nov 2026).
      return ask(
        `He preparado ${items.length === 1 ? 'el encargo' : `${items.length} encargos`} (${items.map((i) => `«${i.title}»${i.assigneeName ? ` para ${i.assigneeName}` : ''}`).join(', ')}), pero ${noList.length === items.length ? 'no sé' : `para ${noList.map((i) => `«${i.title}»`).join(', ')} no sé`} en qué lista de ClickUp crearlo. Pregunta a Enric en cuál (por ejemplo: ${suggestLists(structure, client).join(' | ')}) y vuelve a llamarme con el mismo texto y «lista».${extra}`
      );
    }
    const lists = new Map(allLists(structure).map((l) => [l.id, l.path]));
    const summary = items
      .map((i) => `📝 <b>${escapeHtml(i.title)}</b>\n${[lists.get(i.listId) ?? '', i.clientName ?? '', i.assigneeName || 'sin asignar', i.dueDate || 'sin fecha', i.priority === 1 ? 'urgente' : ''].filter(Boolean).map(escapeHtml).join(' · ')}`)
      .join('\n\n');
    const aside = notConverted.length ? `\n\n<i>No son encargos: ${escapeHtml(notConverted.join('; '))}</i>` : '';
    return proposeOrRun(ctx, 'crear_encargo', summary + aside, { items, text, spaceId: space?.id ?? ALL_SPACES, requestedBy: ctx.actor.name });
  }
};
EXECUTORS.crear_encargo = async (tenantId, data, by) => {
  const items = (data.items as ProposalItem[]) ?? [];
  const createdBy = await ownerUserId(tenantId);
  if (!createdBy) return fail('No hay administrador en la cuenta.');
  const structure = await getStructure(tenantId);
  const lists = new Map(structure.spaces.flatMap((s) => s.lists.map((l) => [l.id, l.name])));
  const out: string[] = [];
  const refs: { kind: string; id: string }[] = [];
  for (const item of items) {
    const [row] = await db
      .insert(opsRequests)
      .values({
        tenantId,
        createdBy,
        clickupListId: item.listId,
        clickupListName: lists.get(item.listId) ?? null,
        title: item.title,
        originalRequest: `Pedido al agente por ${String(data.requestedBy ?? by)}: ${String(data.text ?? '')}`.slice(0, 8000),
        preparedDescription: item.description,
        assigneeClickupId: item.assigneeId || null,
        assigneeName: item.assigneeName || null,
        dueDate: item.dueDate || null,
        priority: item.priority,
        ...validClient(structure, item.listId, item.clientOptionId ?? ''),
        status: 'pendiente_clickup'
      })
      .returning({ id: opsRequests.id });
    refs.push({ kind: 'request', id: row.id });
    const res = await syncToClickUp(row.id, tenantId, false);
    out.push(res.ok ? `«${item.title}» creada${res.taskUrl ? ` (${res.taskUrl})` : ''}` : `«${item.title}» guardada, pero ClickUp falló: reinténtalo desde Encargos o Salud`);
  }
  return { ...ok(out.join('; ')), refs };
};

const reasignar: AgentTool = {
  name: 'reasignar_tarea',
  module: 'operaciones',
  title: 'Reasignar una tarea',
  description: 'Cambia el responsable de una tarea en ClickUp (quita a los actuales y pone a la persona nueva; la persona nueva recibe el aviso).',
  risk: 'cambio',
  actionClass: 'interno',
  inputSchema: { type: 'object', properties: { tarea: { type: 'string', description: 'Nombre (o parte) de la tarea' }, persona: { type: 'string' } }, required: ['tarea', 'persona'], additionalProperties: false },
  async run(ctx, input) {
    const { task, options } = await findTask(ctx.tenantId, str(input.tarea));
    if (!task) return ask(options.length ? `Hay varias tareas posibles: ${options.join(' | ')}. Pregunta cuál.` : 'No encuentro esa tarea entre las abiertas.');
    const { member, options: people } = await findMember(ctx.tenantId, str(input.persona));
    if (!member) return fail(`No sé a quién te refieres. Personas: ${people.join(', ')}`);
    return proposeOrRun(ctx, 'reasignar_tarea', `👤 Reasignar <b>${escapeHtml(task.title)}</b> a <b>${escapeHtml(member.username)}</b>`, { task, to: member.id, toName: member.username });
  }
};
EXECUTORS.reasignar_tarea = async (tenantId, data) => {
  const task = data.task as FoundTask;
  const dedupeKey = `agt:as:${task.taskId}:${data.to}:${Date.now()}`;
  await enqueueOutbox({ tenantId, action: 'set_assignee', payload: { taskId: task.taskId, add: [String(data.to)], rem: task.assigneeIds.filter((a) => a !== String(data.to)) }, dedupeKey });
  return { ...ok(`«${task.title}» reasignada a ${String(data.toName)} (ClickUp se actualiza en segundos).`), refs: [{ kind: 'outbox', id: dedupeKey }] };
};

const moverFecha: AgentTool = {
  name: 'mover_fecha',
  module: 'operaciones',
  title: 'Cambiar la fecha de una tarea',
  description: 'Cambia la fecha de entrega de una tarea en ClickUp. La fecha en formato AAAA-MM-DD (calcúlala tú a partir de «mañana», «el viernes»…, con la fecha de hoy del contexto).',
  risk: 'cambio',
  actionClass: 'interno',
  inputSchema: { type: 'object', properties: { tarea: { type: 'string' }, fecha: { type: 'string', description: 'AAAA-MM-DD' } }, required: ['tarea', 'fecha'], additionalProperties: false },
  async run(ctx, input) {
    const fecha = str(input.fecha, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return fail('La fecha tiene que ser AAAA-MM-DD.');
    const { task, options } = await findTask(ctx.tenantId, str(input.tarea));
    if (!task) return ask(options.length ? `Hay varias tareas posibles: ${options.join(' | ')}. Pregunta cuál.` : 'No encuentro esa tarea entre las abiertas.');
    return proposeOrRun(ctx, 'mover_fecha', `📅 Mover <b>${escapeHtml(task.title)}</b> al <b>${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}</b>`, { task, fecha });
  }
};
EXECUTORS.mover_fecha = async (tenantId, data) => {
  const task = data.task as FoundTask;
  const dedupeKey = `agt:due:${task.taskId}:${data.fecha}:${Date.now()}`;
  await enqueueOutbox({ tenantId, requestId: task.requestId, action: 'set_due', payload: { taskId: task.taskId, dueYmd: String(data.fecha) }, dedupeKey });
  return { ...ok(`«${task.title}» movida al ${String(data.fecha)}.`), refs: [{ kind: 'outbox', id: dedupeKey }] };
};

const comentar: AgentTool = {
  name: 'comentar_tarea',
  module: 'operaciones',
  title: 'Comentar en una tarea',
  description: 'Añade un comentario a una tarea de ClickUp (por ejemplo, una instrucción o un dato que falta).',
  risk: 'cambio',
  actionClass: 'interno',
  inputSchema: { type: 'object', properties: { tarea: { type: 'string' }, texto: { type: 'string' } }, required: ['tarea', 'texto'], additionalProperties: false },
  async run(ctx, input) {
    const texto = str(input.texto, 3000);
    if (!texto) return fail('Falta el texto del comentario.');
    const { task, options } = await findTask(ctx.tenantId, str(input.tarea));
    if (!task) return ask(options.length ? `Hay varias tareas posibles: ${options.join(' | ')}. Pregunta cuál.` : 'No encuentro esa tarea entre las abiertas.');
    return proposeOrRun(ctx, 'comentar_tarea', `💬 Comentar en <b>${escapeHtml(task.title)}</b>:\n<i>${escapeHtml(texto.slice(0, 600))}</i>`, { task, texto });
  }
};
EXECUTORS.comentar_tarea = async (tenantId, data) => {
  const task = data.task as FoundTask;
  const dedupeKey = `agt:cm:${task.taskId}:${Date.now()}`;
  await enqueueOutbox({ tenantId, requestId: task.requestId, action: 'comment', payload: { taskId: task.taskId, text: String(data.texto) }, dedupeKey });
  return { ...ok(`Comentario añadido en «${task.title}».`), refs: [{ kind: 'outbox', id: dedupeKey }] };
};

const ausencia: AgentTool = {
  name: 'apuntar_ausencia',
  module: 'operaciones',
  title: 'Apuntar vacaciones, ausencia o festivo',
  description: 'Apunta en el calendario del equipo unas vacaciones, una ausencia (médico, permiso) o un festivo, por rango de fechas AAAA-MM-DD. La jornada, los recordatorios y los plazos lo respetan.',
  risk: 'cambio',
  actionClass: 'interno',
  inputSchema: {
    type: 'object',
    properties: { tipo: { type: 'string', enum: ['vacaciones', 'ausencia', 'festivo'] }, desde: { type: 'string' }, hasta: { type: 'string' }, motivo: { type: 'string' }, persona: { type: 'string', description: 'Vacío para un festivo de toda la agencia' } },
    required: ['tipo', 'desde', 'hasta', 'motivo'],
    additionalProperties: false
  },
  async run(ctx, input) {
    let users: string[] | null = null;
    let who = 'toda la agencia';
    if (str(input.persona)) {
      const { member, options } = await findMember(ctx.tenantId, str(input.persona));
      if (!member) return fail(`No sé a quién te refieres. Personas: ${options.join(', ')}`);
      users = [member.id];
      who = member.username;
    }
    const entry = { kind: str(input.tipo) as CalendarEntry['kind'], from: str(input.desde, 10), to: str(input.hasta, 10), name: str(input.motivo, 120), users };
    const err = validateEntry(entry);
    if (err) return fail(err);
    return proposeOrRun(ctx, 'apuntar_ausencia', `${KIND_LABEL[entry.kind]} <b>${escapeHtml(entry.name)}</b> · ${escapeHtml(who)} · ${entry.from}${entry.to !== entry.from ? ` a ${entry.to}` : ''}`, { entry });
  }
};
EXECUTORS.apuntar_ausencia = async (tenantId, data, by) => {
  const e = data.entry as Omit<CalendarEntry, 'id' | 'createdBy' | 'createdAt'>;
  const entries = await getCalendar(tenantId);
  await saveCalendar(tenantId, [...entries, { ...e, id: randomUUID(), createdBy: by, createdAt: new Date().toISOString() }]);
  return ok(`Apuntado en el calendario: ${e.name} (${e.from}${e.to !== e.from ? ` a ${e.to}` : ''}).`);
};

// --- Fichas de cliente (14 nov 2026, sobre la ficha del núcleo) ------------------------------------------------------
// El agente redacta (de lo que cuenta Enric y, si hay web, de lo que lee en ella); client-write.ts valida contra los datos
// reales y arma el plan; se enseña en Telegram y se guarda solo con ✅ (o en autónomo). Contactos, locales, webs y
// cuentas, competencia y memoria van cada uno a su sitio.

const CLIENT_PROPS = {
  nombre: { type: 'string', description: 'Nombre comercial' },
  alias: { type: 'array', items: { type: 'string' }, description: 'Otras formas de llamarlo (marca, dominio, abreviaturas)' },
  estado: { type: 'string', enum: ['prospecto', 'onboarding', 'activo', 'pausado', 'baja'], description: 'Un cliente que empieza: onboarding' },
  sector: { type: 'string' },
  descripcion: { type: 'string', description: 'Resumen de una o dos frases' },
  razon_social: { type: 'string' },
  cif: { type: 'string' },
  direccion_fiscal: { type: 'string' },
  negocio: { type: 'string', description: 'A qué se dedica, en 2-4 frases profesionales' },
  productos_servicios: { type: 'string', description: 'Qué vende u ofrece' },
  zona: { type: 'string' },
  publico: { type: 'string' },
  propuesta_valor: { type: 'string' },
  tono_marca: { type: 'string', description: 'Cómo habla la marca y cómo hay que tratar al cliente' },
  objetivos: { type: 'string', description: 'Lo que quiere conseguir, concreto y medible si se puede' },
  estrategia: { type: 'string' },
  notas: { type: 'string' },
  nivel: { type: 'string', description: 'Nivel del cliente si se dijo' },
  servicios: { type: 'array', items: { type: 'object', properties: { servicio: { type: 'string' }, responsable: { type: 'string' } }, required: ['servicio'], additionalProperties: false } },
  horas_mes: { type: 'number' },
  web: { type: 'string', description: 'Web principal (dominio o URL)' },
  contactos: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        nombre: { type: 'string' },
        cargo: { type: 'string' },
        rol: { type: 'string', enum: ['decisor', 'facturacion', 'tecnico', 'marketing', 'otro'] },
        email: { type: 'string' },
        telefono: { type: 'string' },
        whatsapp: { type: 'string' },
        canal_preferido: { type: 'string', enum: ['email', 'telefono', 'whatsapp', 'otro'] },
        principal: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  locales: {
    type: 'array',
    items: {
      type: 'object',
      properties: { nombre: { type: 'string' }, direccion: { type: 'string' }, ciudad: { type: 'string' }, codigo_postal: { type: 'string' }, provincia: { type: 'string' }, pais: { type: 'string' }, telefono: { type: 'string' }, horario: { type: 'string' }, principal: { type: 'boolean' } },
      additionalProperties: false
    },
    description: 'Tiendas, oficinas o sedes. El teléfono general del negocio va en el local principal.'
  },
  activos: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['web', 'dominio', 'search_console', 'analytics', 'business_profile', 'google_ads', 'meta', 'instagram', 'tiktok', 'linkedin', 'youtube', 'tienda', 'crm', 'mapa_contenido', 'otro'] },
        nombre: { type: 'string' },
        url: { type: 'string', description: 'URL o identificador (p. ej. sc-domain:cliente.com)' },
        acceso: { type: 'string', enum: ['si', 'pendiente', 'no', 'no_aplica'] },
        donde_accesos: { type: 'string', description: 'Dónde están los accesos. NUNCA la contraseña.' },
        principal: { type: 'boolean' },
        nota: { type: 'string' }
      },
      additionalProperties: false
    },
    description: 'Webs y cuentas del cliente (Search Console, Analytics, ficha de Google, Ads, redes, tienda, CRM).'
  },
  competidores: { type: 'array', items: { type: 'object', properties: { nombre: { type: 'string' }, dominio: { type: 'string' }, nota: { type: 'string' } }, additionalProperties: false } },
  memoria: { type: 'array', items: { type: 'object', properties: { tipo: { type: 'string', enum: ['preferencia', 'promesa', 'decision', 'contexto', 'restriccion'] }, texto: { type: 'string' } }, required: ['tipo', 'texto'], additionalProperties: false } },
  contrato_servicios: { type: 'string' },
  cuota_mensual: { type: 'number', description: 'Euros al mes, solo si Enric la dice' },
  contrato_inicio: { type: 'string', description: 'AAAA-MM-DD' },
  contrato_renovacion: { type: 'string', description: 'AAAA-MM-DD' }
};

const crearCliente: AgentTool = {
  name: 'crear_cliente',
  module: 'operaciones',
  title: 'Crear una ficha de cliente',
  description:
    'Crea la ficha de un cliente nuevo con todo lo que se sepa: empresa, negocio, objetivos, contactos, locales, webs y cuentas, competencia y memoria. Redacta de forma profesional y completa a partir de lo que cuenta Enric (y de su web si la has leído), sin inventar teléfonos, correos, cifras ni servicios contratados. Lo que deduces de la web, dilo («según su web…»). Se enseña a Enric con ✅ / ✖️ antes de guardarse.',
  risk: 'cambio',
  actionClass: 'interno',
  inputSchema: { type: 'object', properties: CLIENT_PROPS, required: ['nombre'], additionalProperties: false },
  async run(ctx, input) {
    const res = await planClientChange(ctx.tenantId, 'crear', input as AgentClientInput, null, { withContract: ctx.actor.isOwner });
    if ('error' in res) return fail(res.error);
    return proposeOrRun(ctx, 'crear_cliente', planHtml(res.plan, await getLevels(ctx.tenantId)), { plan: res.plan });
  }
};

/** G3 (auditoría): un plan de ficha que quita algo o da de baja al cliente es «borrar»; si no, se queda en la clase base. */
export function classifyClientPlan(plan: Pick<ClientPlan, 'remove' | 'servicesRemove' | 'profile'> | undefined | null): ActionClass | null {
  if (!plan) return null;
  const r = plan.remove;
  const removes = (r?.contacts?.length ?? 0) + (r?.locations?.length ?? 0) + (r?.assets?.length ?? 0) + (r?.competitors?.length ?? 0) + (plan.servicesRemove?.length ?? 0);
  if (removes > 0 || plan.profile?.status === 'baja') return 'borrar';
  return null;
}

const actualizarCliente: AgentTool = {
  name: 'actualizar_cliente',
  module: 'operaciones',
  title: 'Editar una ficha de cliente',
  description:
    'Completa o corrige la ficha de un cliente que ya existe. Lee antes la ficha con ficha_cliente. Pasa SOLO lo que cambia: los textos (negocio, objetivos, estrategia, notas…) se REEMPLAZAN, así que para añadir algo pasa el texto completo nuevo. Contactos, locales, webs y cuentas, competidores, servicios y memoria se SUMAN (si ya existe uno con el mismo correo, nombre o dominio, se completa). Para quitar algo usa servicios_quitar o quitar. Para dar de baja un cliente: estado «baja». Se enseña a Enric con ✅ / ✖️.',
  risk: 'cambio',
  actionClass: 'interno',
  // G3: quitar contactos, locales, cuentas, competidores o servicios, o dar de baja al cliente, es «borrar».
  classify: (data) => classifyClientPlan(data.plan as ClientPlan | undefined),
  inputSchema: {
    type: 'object',
    properties: {
      cliente: { type: 'string', description: 'Nombre actual (o alias) del cliente' },
      ...CLIENT_PROPS,
      servicios_quitar: { type: 'array', items: { type: 'string' } },
      quitar: {
        type: 'object',
        properties: { contactos: { type: 'array', items: { type: 'string' } }, locales: { type: 'array', items: { type: 'string' } }, activos: { type: 'array', items: { type: 'string' } }, competidores: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
        description: 'Lo que hay que quitar, por nombre, correo, dominio o URL'
      }
    },
    required: ['cliente'],
    additionalProperties: false
  },
  async run(ctx, input) {
    const { client, options } = await findClient(ctx.tenantId, str(input.cliente));
    if (!client) return fail(options.length ? `Hay varios clientes posibles: ${options.join(' | ')}. Pregunta cuál.` : 'No encuentro ese cliente: si es nuevo, usa crear_cliente.');
    const target = await loadTarget(ctx.tenantId, client.id);
    if (!target) return fail('No encuentro ese cliente.');
    const res = await planClientChange(ctx.tenantId, 'editar', input as AgentClientInput, target, { withContract: ctx.actor.isOwner });
    if ('error' in res) return fail(res.error);
    return proposeOrRun(ctx, 'actualizar_cliente', planHtml(res.plan, await getLevels(ctx.tenantId)), { plan: res.plan });
  }
};

const runPlan: Executor = async (tenantId, data) => {
  const res = await applyClientPlan(tenantId, data.plan as ClientPlan, await ownerUserId(tenantId));
  return res.ok ? ok(res.text) : fail(res.text);
};
EXECUTORS.crear_cliente = async (tenantId, data, by) => {
  const res = await runPlan(tenantId, data, by);
  return res.ok ? ok(`${res.content}\n¿Empezamos su onboarding? Díselo al agente.`) : res;
};
EXECUTORS.actualizar_cliente = runPlan;

const anotarMemoria: AgentTool = {
  name: 'anotar_memoria_cliente',
  module: 'operaciones',
  title: 'Anotar en la memoria de un cliente',
  description:
    'Guarda en la memoria de un cliente algo que hay que recordar siempre: una preferencia («no quiere que le llamen por la mañana»), una promesa hecha, una decisión, una restricción o contexto. Lo usan los encargos, los correos y los agentes. Una nota por llamada, en una frase clara.',
  risk: 'cambio',
  actionClass: 'interno',
  inputSchema: {
    type: 'object',
    properties: { cliente: { type: 'string' }, tipo: { type: 'string', enum: [...MEMORY_KINDS] }, texto: { type: 'string' } },
    required: ['cliente', 'tipo', 'texto'],
    additionalProperties: false
  },
  async run(ctx, input) {
    const texto = str(input.texto, 1000);
    if (!texto) return fail('Falta el texto de la nota.');
    if (/(contrase[ñn]a|password|clave de acceso)\s*[:=]/i.test(texto)) return fail('En la memoria no se guardan contraseñas.');
    const tipo = (MEMORY_KINDS as readonly string[]).includes(str(input.tipo)) ? (str(input.tipo) as MemoryKind) : 'contexto';
    const { client, options } = await findClient(ctx.tenantId, str(input.cliente));
    if (!client) return fail(options.length ? `Hay varios clientes posibles: ${options.join(' | ')}. Pregunta cuál.` : 'No encuentro ese cliente.');
    return proposeOrRun(ctx, 'anotar_memoria_cliente', `🧠 Memoria de <b>${escapeHtml(client.name)}</b> (${tipo}):\n<i>${escapeHtml(texto)}</i>`, { clientId: client.id, clientName: client.name, tipo, texto });
  }
};
EXECUTORS.anotar_memoria_cliente = async (tenantId, data) => {
  try {
    await addMemory(tenantId, String(data.clientId), { kind: String(data.tipo), text: String(data.texto), status: 'aceptado', sourceType: 'agente', by: await ownerUserId(tenantId) });
    return ok(`Anotado en la memoria de ${String(data.clientName)}.`);
  } catch (e) {
    return fail(e instanceof ClientError ? e.userMessage : 'No se pudo anotar.');
  }
};

export const OPS_AGENT_TOOLS: AgentTool[] = [estadoEquipo, tareasPersona, pendientesDueno, fichaCliente, encargosRecientes, costes, informeSemana, calendario, crearEncargo, reasignar, moverFecha, comentar, ausencia, crearCliente, actualizarCliente, anotarMemoria];

// --- Salida por Telegram para los agentes -------------------------------------------------------------

// Con bot de departamento (organigrama, 20 nov 2026), el suyo si está listo; si no, el principal.
async function botToken(tenantId: string, bot?: string | null): Promise<string | null> {
  const dept = await readyDeptBotToken(tenantId, bot);
  if (dept) return dept;
  const cfg = await getTelegramConfig(tenantId);
  return cfg ? decodeBotToken(cfg) : null;
}

let registered = false;
export function registerOperacionesCapabilities(): void {
  if (registered) return;
  registered = true;
  registerKbVideoJobs(); // vídeo de ClickUp → borrador de conocimiento, en el trabajador de la cola (10 dic 2026)
  registerClientBatch(); // lote «Completar fichas desde internet» (16 dic 2026), en el trabajador de la cola
  registerCommsBridge(); // cimientos (23 nov 2026): envío de mensajes a clientes y su aprobación por Telegram
  registerTools(OPS_AGENT_TOOLS);
  registerTools([estadoSistemaTool]); // organigrama: herramienta del jefe de Sistema
  // F2 (16 dic 2026): «¿Qué hago ahora?». Solo lectura, sin parámetros, por el ID del actor. No se añade a ningún agente:
  // la usa el atajo del jefe de Operaciones (lib/agentes/team.ts) sin llamar a la IA, y de momento solo en la prueba
  // «/jefe» de Enric (BRAIN-ENTREGA-01: la herramienta coteja su ID de ClickUp con el del dueño del token).
  // «mis_tareas» del jefe la usa por el núcleo: hoy y vencidas de quien pregunta, por su ID (nunca por el nombre).
  registerTools([siguienteTareaTool, tareasPropiasTool]);
  // El motor de propuestas queda disponible para las herramientas de cambio de otros módulos (núcleo: proposeChange).
  setChangeProposer(proposeOrRun);
  // Agencia autónoma, fase 1: los interruptores (automatizaciones «agencia_*») los leen otros módulos por el núcleo, y
  // las propuestas de los agentes son una fuente de aprobaciones.
  setSwitchReader(async (tenantId, key) => {
    const a = await getAuto(tenantId, key);
    return a ? { on: a.enabled, cfg: a.cfg } : { on: false, cfg: {} };
  });
  registerApprovalSource(OPS_AGENT_TOOL_SOURCE);
  // Encargos terminados, carga del cliente y preguntas sobre un encargo, para otros módulos (Estrategia).
  registerWorkSource(OPS_WORK_SOURCE);
  // Qué servicios le hacemos a cada cliente: de aquí salen sus Preguntas del banco (núcleo, 25 nov 2026).
  setClientServicesSource({
    all: async (tenantId) => (await getServices(tenantId)).filter((s) => s.active).map((s) => ({ key: s.key, label: s.label })),
    ofClient: async (tenantId, clientId) => (await listClients(tenantId)).find((c) => c.id === clientId)?.services.map((s) => s.serviceKey) ?? [],
    clientsWithServices: async (tenantId) => (await listClients(tenantId)).filter((c) => c.services.length > 0 && c.status !== 'baja').map((c) => c.id),
    setResponsible: async (tenantId, clientId, serviceKey, responsibleId) => {
      const { setServiceResponsible } = await import('@/lib/operaciones/client-ops');
      await setServiceResponsible(tenantId, clientId, serviceKey, responsibleId);
    }
  });
  // Un cliente con encargos no se borra (se le da de baja): así no se pierde el historial.
  registerClientDeleteGuard('operaciones', async (tenantId, clientId) => {
    const c = (await listClients(tenantId)).find((x) => x.id === clientId);
    if (!c?.clickupOptionId) return null;
    const { requestCountsByOption } = await import('@/lib/operaciones/clients');
    const n = (await requestCountsByOption(tenantId)).get(c.clickupOptionId) ?? 0;
    return n > 0 ? `Tiene ${n} encargo${n === 1 ? '' : 's'} en Operaciones.` : null;
  });
  setEmailOutbound({
    async reply(tenantId, input) {
      try {
        const { getEmailConfig, sendReply } = await import('@/lib/operaciones/resend');
        const cfg = await getEmailConfig(tenantId);
        if (!cfg.apiKey) return false;
        await sendReply(cfg, { to: input.to, subject: input.subject, text: input.text, inReplyTo: input.inReplyTo, references: input.references, idempotencyKey: input.key });
        return true;
      } catch (e) {
        console.error('[agente] correo:', e instanceof Error ? e.message : e);
        return false;
      }
    }
  });
  setTelegramOutbound({
    async sendText(tenantId, chatId, html, buttons, opts) {
      const token = await botToken(tenantId, opts?.bot);
      if (!token) return;
      const params = { chat_id: chatId, text: clampMessage(html), parse_mode: 'HTML', disable_web_page_preview: true, ...(opts?.silent ? { disable_notification: true } : {}), ...(buttons?.length ? { reply_markup: { inline_keyboard: buttons.map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) } } : {}) };
      try {
        await tg(token, 'sendMessage', params);
      } catch {
        // Si Telegram rechaza el formato, va como texto plano.
        await tg(token, 'sendMessage', { ...params, text: htmlToPlain(html).slice(0, 4000), parse_mode: undefined }).catch(() => undefined);
      }
    },
    async sendVoice(tenantId, chatId, ogg, caption, opts) {
      const token = await botToken(tenantId, opts?.bot);
      return token ? tgSendVoice(token, chatId, ogg, caption) : false;
    },
    async sendTyping(tenantId, chatId, action, opts) {
      const token = await botToken(tenantId, opts?.bot);
      if (token) await tg(token, 'sendChatAction', { chat_id: chatId, action }).catch(() => undefined);
    },
    async notifyOwner(tenantId, key, html, buttons, opts) {
      const owner = await getOwnerMember(tenantId);
      if (!owner) return;
      await enqueueNotification({
        tenantId,
        kind: 'digest',
        dedupeKey: key.slice(0, 200),
        forClickupUserId: owner.clickupUserId,
        forName: owner.username,
        payload: { text: clampMessage(html), toOwner: true, buttons: buttons?.length ? buttons : undefined, ...(opts?.bot ? { bot: opts.bot } : {}), ...(opts?.silent ? { silent: true } : {}) }
      });
    },
    // Avisos y tareas de Google Ads (29 nov 2026): aviso a una persona y cierre de un aviso ya decidido.
    notifyMember,
    closeNotice
  });
  // Avisos y tareas de Google Ads (29 nov 2026): quién es quién en el equipo y correo interno a una persona.
  setTeamDirectory(OPS_TEAM_DIRECTORY);
  setTeamMail(OPS_TEAM_MAIL);
}

// Para las pruebas: lista de herramientas por nombre.
export const OPS_TOOL_NAMES = OPS_AGENT_TOOLS.map((t) => t.name);
export const _test = { findMember, findTask, findClient };

/** Autonomía actual de cada herramienta de cambio (pantalla Agentes). */
export async function listToolAutonomies(tenantId: string): Promise<{ name: string; title: string; autonomy: Autonomy }[]> {
  const out: { name: string; title: string; autonomy: Autonomy }[] = [];
  for (const t of OPS_AGENT_TOOLS.filter((x) => x.risk === 'cambio')) out.push({ name: t.name, title: t.title, autonomy: await getToolAutonomy(tenantId, t.name) });
  return out;
}
