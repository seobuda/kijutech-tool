import 'server-only';

// F2 · «¿Qué hago ahora?» (16 dic 2026, docs/DIRECCION.md). Una tarea PROPIA de quien pregunta, con su motivo, un enlace
// seguro y una alternativa (o la ausencia dicha con claridad). Reglas:
//   - Identidad SOLO por el ID estable de ClickUp del actor (ctx.actor.clickupUserId), nunca por un nombre ni por un dato
//     que escriba el modelo: la herramienta no tiene parámetros. La persona debe tener ficha de equipo ACTIVA en el tenant.
//   - Reutiliza «Mis tareas» (lib/operaciones/my-tasks.ts): misma consulta, misma caché por tenant y persona, mismos
//     espacios autorizados. No hace llamadas nuevas a ClickUp ni a la IA.
//   - Nunca propone tareas ajenas, terminadas, bloqueadas ni pendientes de revisión.
//   - Orden: plazo (vencida → hoy → semana → más adelante, en la fecha LOCAL de la persona), luego devuelta para corregir,
//     prioridad, «ya la empezaste» y fecha; desempate por ID para que la misma entrada dé siempre la misma respuesta.
//   - Fuente caída ≠ sin opciones. Lista truncada: se dice. Enlace a la ficha del cliente solo si el cliente es activo del
//     mismo tenant y la persona tiene permiso de edición (el mismo que exige la página de la ficha).
// La herramienta se registra en el núcleo pero NO se añade a ningún agente: la usa el atajo del jefe de Operaciones.
//   - BRAIN-ENTREGA-01 (17 dic 2026): de momento SOLO Enric, con «/jefe ¿Qué hago ahora?», aunque el jefe esté encendido.
//     La herramienta exige ctx.actor.isOwner y que su ID de ClickUp sea el del dueño del token (ops_clickup_connections.
//     me_clickup_id): el equipo no puede usarla directamente aunque alguien se la añada a un agente.
//   - Enlaces: siempre el canónico https://app.clickup.com/t/<id> del ID de la tarea (safeTaskUrl), nunca el texto que llega.
//   - «tareas_propias»: lo que usa «mis_tareas» del jefe (hoy y vencidas de quien pregunta, en SU día local), con la misma identidad por ID.
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, opsClickupConnections, opsClients, opsRequests, opsTeamProfiles, users } from '@/lib/db/schema';
import { getTenantRoleNames, roleAllows } from '@/lib/auth/permissions';
import type { AgentTool } from '@/lib/core/capabilities';
import { getMyTasks, type MyTasks, type WorkTask } from '@/lib/operaciones/my-tasks';

export const NEXT_TASK_TOOL = 'siguiente_tarea';
const DAY = 86_400_000;
const FICHA_STATUSES = ['activo', 'onboarding'];

// --- Tipos ---------------------------------------------------------------------------------------------------------

export type NextTaskPick = {
  id: string;
  title: string;
  reason: string;
  /** Enlace canónico https://app.clickup.com/t/<id> (null si el ID no es seguro). */
  url: string | null;
  requestId: string | null;
};

export type NextTaskResult =
  | { kind: 'tarea'; localDate: string; task: NextTaskPick; alternative: NextTaskPick | null; truncated: boolean; skipped: Skipped }
  | { kind: 'sin_opciones'; localDate: string; truncated: boolean; skipped: Skipped; noDateCount: number | null }
  | { kind: 'fuente_no_disponible' }
  | { kind: 'sin_identidad' };

export type Skipped = { bloqueadas: number; revision: number };

type Exclusion = 'ajena' | 'terminada' | 'bloqueada' | 'revision' | null;

// --- Reglas puras ----------------------------------------------------------------------------------------------------

const norm = (s: string | null | undefined) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

const DONE_RE = /\b(complete|completad|closed|cerrad|done|hech|terminad|finalizad|entregad|publicad)/;
const BLOCKED_RE = /\b(bloque|blocked|on hold|en espera|esperando|pausad)/;
const REVIEW_RE = /\b(revisi|review|validaci|aprobaci|qa\b|pendiente de revis)/;

/** Por qué una tarea no se puede proponer (null = se puede). Puro. */
export function exclusionOf(t: WorkTask, actorId: string): Exclusion {
  if (!t.assigneeIds || !t.assigneeIds.map(String).includes(actorId)) return 'ajena';
  const ext = norm(t.externalStatus);
  if (t.workStatus === 'completado' || DONE_RE.test(ext)) return 'terminada';
  if (t.workStatus === 'bloqueado' || BLOCKED_RE.test(ext)) return 'bloqueada';
  if (t.workStatus === 'en_revision' || REVIEW_RE.test(ext)) return 'revision';
  if (!t.title.trim()) return 'terminada';
  return null;
}

/** Día local (AAAA-MM-DD) de un instante en una zona horaria. Zona no válida → Madrid. */
export function localDay(ms: number, timeZone: string): string {
  const make = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  try {
    return make(timeZone).format(new Date(ms));
  } catch {
    return make('Europe/Madrid').format(new Date(ms));
  }
}

const dayNumber = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, dd) / DAY);
};
const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const PRIORITY_LABEL: Record<number, string> = { 1: 'prioridad urgente', 2: 'prioridad alta' };

/** ID de tarea de ClickUp que se puede poner en un enlace sin escapar nada raro. */
const SAFE_TASK_ID = /^[A-Za-z0-9_-]{1,64}$/;
const canonicalTaskUrl = (id: string) => `https://app.clickup.com/t/${id}`;

/**
 * ¿Es exactamente el enlace de ESA tarea? https, host app.clickup.com, sin credenciales, sin puerto, sin consulta ni
 * fragmento y con la ruta /t/<id> del mismo ID. Un enlace de otra tarea (enlace cruzado) no vale.
 */
export function isTaskUrlFor(raw: string | null | undefined, id: string): boolean {
  if (!raw || !SAFE_TASK_ID.test(id)) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.hostname === 'app.clickup.com' && !u.username && !u.password && u.port === '' && !u.search && !u.hash && (u.pathname === `/t/${id}` || u.pathname === `/t/${id}/`);
  } catch {
    return false;
  }
}

/**
 * El enlace de la tarea, siempre en su forma canónica (https://app.clickup.com/t/<id>). Si el que llega es válido para
 * ese ID se usa (normalizado, sin la barra final); si falta o no vale (javascript:, http, otro dominio, credenciales,
 * puerto, otra tarea…), se genera a partir del ID. En los dos casos el resultado es el mismo: nunca se copia el texto que
 * llega. Sin ID seguro, sin enlace.
 */
export function safeTaskUrl(raw: string | null | undefined, id: string): string | null {
  const taskId = String(id ?? '');
  if (!SAFE_TASK_ID.test(taskId)) return null;
  if (isTaskUrlFor(raw, taskId)) return canonicalTaskUrl(taskId); // el que llega, normalizado
  return canonicalTaskUrl(taskId); // ausente o inválido: el canónico a partir del ID
}

type Ranked = { t: WorkTask; group: number; daysLate: number; localDue: string };

/**
 * Elige la tarea y la alternativa. Puro y reproducible: misma entrada → misma salida.
 * `tasks` es lo que devuelve «Mis tareas»; `timeZone`, la de la ficha de la persona.
 */
export function chooseNextTask(data: Pick<MyTasks, 'overdue' | 'today' | 'week' | 'later' | 'truncated' | 'noDateCount'>, actorId: string, timeZone: string, now: number): NextTaskResult {
  const today = localDay(now, timeZone);
  const todayN = dayNumber(today);
  const skipped: Skipped = { bloqueadas: 0, revision: 0 };
  const seen = new Set<string>();
  const ranked: Ranked[] = [];
  for (const t of [...data.overdue, ...data.today, ...data.week, ...data.later]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    if (t.dueMs === null) continue;
    const ex = exclusionOf(t, actorId);
    if (ex === 'bloqueada') skipped.bloqueadas++;
    if (ex === 'revision') skipped.revision++;
    if (ex) continue;
    const localDue = localDay(t.dueMs, timeZone);
    const diff = dayNumber(localDue) - todayN;
    ranked.push({ t, localDue, daysLate: -diff, group: diff < 0 ? 0 : diff === 0 ? 1 : diff <= 7 ? 2 : 3 });
  }
  const prio = (t: WorkTask) => (t.priority && t.priority >= 1 && t.priority <= 4 ? t.priority : 3);
  ranked.sort(
    (a, b) =>
      a.group - b.group ||
      Number(b.t.workStatus === 'devuelto') - Number(a.t.workStatus === 'devuelto') ||
      prio(a.t) - prio(b.t) ||
      Number(b.t.workStatus === 'en_curso') - Number(a.t.workStatus === 'en_curso') ||
      (a.t.dueMs ?? 0) - (b.t.dueMs ?? 0) ||
      (a.t.id < b.t.id ? -1 : a.t.id > b.t.id ? 1 : 0)
  );
  if (ranked.length === 0) return { kind: 'sin_opciones', localDate: today, truncated: data.truncated, skipped, noDateCount: data.noDateCount };
  const pick = (r: Ranked): NextTaskPick => ({ id: r.t.id, title: r.t.title.trim(), reason: reasonFor(r), url: safeTaskUrl(r.t.externalUrl, r.t.id), requestId: r.t.requestId });
  return { kind: 'tarea', localDate: today, task: pick(ranked[0]), alternative: ranked[1] ? pick(ranked[1]) : null, truncated: data.truncated, skipped };
}

function reasonFor(r: Ranked): string {
  const parts = [r.group === 0 ? `vencida desde el ${shortDate(r.localDue)}${r.daysLate > 1 ? ` (${r.daysLate} días)` : ''}` : r.group === 1 ? 'vence hoy' : `vence el ${shortDate(r.localDue)}`];
  if (r.t.workStatus === 'devuelto') parts.push('devuelta para corregir');
  const p = r.t.priority ? PRIORITY_LABEL[r.t.priority] : undefined;
  if (p) parts.push(p);
  if (r.t.workStatus === 'en_curso') parts.push('ya la habías empezado');
  const s = parts.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// --- Texto para Telegram (HTML escapado) -----------------------------------------------------------------------------

const esc = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export const SOURCE_DOWN_TEXT = '⚠️ Ahora no puedo leer tus tareas: la fuente (ClickUp) no responde. No es que no tengas nada. Ábrelas en «Mis tareas» o vuelve a preguntarme en unos minutos.';
export const NO_IDENTITY_TEXT = '🙋 No te tengo identificado como persona activa del equipo, así que no puedo mirar tus tareas. Pídele a Enric que revise tu ficha de equipo.';

export const OWNER_ONLY_TEXT = '🔒 «¿Qué hago ahora?» está de momento solo en pruebas de Enric (con «/jefe ¿Qué hago ahora?» desde su chat).';

export function renderNextTask(r: NextTaskResult, links: { myTasks: string | null; ficha: Map<string, string> } = { myTasks: null, ficha: new Map() }): string {
  if (r.kind === 'fuente_no_disponible') return SOURCE_DOWN_TEXT;
  if (r.kind === 'sin_identidad') return NO_IDENTITY_TEXT;
  const lines: string[] = [];
  const line = (p: NextTaskPick) => {
    const title = esc(clip(p.title, 200));
    return p.url ? `<a href="${esc(p.url)}">${title}</a>` : title;
  };
  if (r.kind === 'tarea') {
    lines.push(`👉 <b>Ahora:</b> ${line(r.task)}`, `<i>Motivo:</i> ${esc(r.task.reason)}.`);
    const ficha = r.task.requestId ? links.ficha.get(r.task.requestId) : undefined;
    if (ficha) lines.push(`📒 <a href="${esc(ficha)}">Ficha del cliente</a>`);
    lines.push('', r.alternative ? `↪️ <b>Si no puedes con esa:</b> ${line(r.alternative)} (${esc(r.alternative.reason.charAt(0).toLowerCase() + r.alternative.reason.slice(1))})` : '↪️ No tienes otra tarea con fecha en los próximos 14 días.');
  } else {
    lines.push('✅ No tienes ninguna tarea tuya disponible con fecha en los próximos 14 días.');
    if (r.noDateCount) lines.push(`Tienes ${r.noDateCount} sin fecha: mira «Mis tareas» o pregunta a Enric cuál va primero.`);
  }
  const skippedBits = [r.skipped.bloqueadas ? `${r.skipped.bloqueadas} bloqueada${r.skipped.bloqueadas > 1 ? 's' : ''}` : '', r.skipped.revision ? `${r.skipped.revision} en revisión` : ''].filter(Boolean);
  if (skippedBits.length) lines.push(`No te propongo ${skippedBits.join(' ni ')}: esperan a otra persona.`);
  if (r.truncated) lines.push('⚠️ La lista de ClickUp ha llegado incompleta: puede haber algo más urgente. Compruébalo en «Mis tareas».');
  if (links.myTasks) lines.push(`<a href="${esc(links.myTasks)}">Abrir Mis tareas</a>`);
  return lines.join('\n');
}

// --- Fuentes (inyectables en las pruebas) ------------------------------------------------------------------------------

export type NextTaskPerson = { name: string; timezone: string; userId: number | null };
export type NextTaskDeps = {
  person: (tenantId: string, clickupUserId: string) => Promise<NextTaskPerson | null>;
  tasks: (tenantId: string, clickupUserId: string) => Promise<MyTasks>;
  /** requestId → id de cliente, solo los que la persona puede abrir. */
  fichas: (tenantId: string, requestIds: string[], userId: number | null) => Promise<Map<string, string>>;
  baseUrl: () => string;
  now: () => number;
  /** ID de ClickUp del dueño del token del tenant (quien lleva las operaciones), o null si no hay conexión. */
  ownerClickupId: (tenantId: string) => Promise<string | null>;
};

async function ownerClickupId(tenantId: string): Promise<string | null> {
  const [c] = await db.select({ me: opsClickupConnections.meClickupId }).from(opsClickupConnections).where(eq(opsClickupConnections.tenantId, tenantId)).limit(1);
  const me = String(c?.me ?? '').trim();
  return me || null;
}

async function activePerson(tenantId: string, clickupUserId: string): Promise<NextTaskPerson | null> {
  const rows = await db
    .select({ name: opsTeamProfiles.name, timezone: opsTeamProfiles.timezone, userId: opsTeamProfiles.userId })
    .from(opsTeamProfiles)
    .where(and(eq(opsTeamProfiles.tenantId, tenantId), eq(opsTeamProfiles.clickupUserId, clickupUserId), eq(opsTeamProfiles.active, true)))
    .limit(2);
  return rows.length === 1 ? rows[0] : null;
}

async function allowedFichas(tenantId: string, requestIds: string[], userId: number | null): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = requestIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!userId || ids.length === 0) return out;
  // La cuenta de usuario tiene que ser de ESTE tenant, no estar borrada y poder abrir la ficha (permiso «edit»).
  const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, userId), eq(users.tenantId, tenantId), isNull(users.deletedAt))).limit(1);
  if (!u || !roleAllows(await getTenantRoleNames(userId), 'edit')) return out;
  const rows = await db
    .select({ requestId: opsRequests.id, clientId: clients.id })
    .from(opsRequests)
    .innerJoin(opsClients, and(eq(opsClients.tenantId, tenantId), eq(opsClients.clickupOptionId, opsRequests.clientOptionId)))
    .innerJoin(clients, and(eq(clients.id, opsClients.id), eq(clients.tenantId, tenantId), inArray(clients.status, FICHA_STATUSES)))
    .where(and(eq(opsRequests.tenantId, tenantId), inArray(opsRequests.id, ids)));
  for (const r of rows) out.set(r.requestId, r.clientId);
  return out;
}

const DEFAULT_DEPS: NextTaskDeps = {
  person: activePerson,
  tasks: (tenantId, id) => getMyTasks(tenantId, id),
  fichas: allowedFichas,
  baseUrl: () => String(process.env.BASE_URL || '').replace(/\/+$/, ''),
  now: () => Date.now(),
  ownerClickupId
};
let deps: NextTaskDeps = DEFAULT_DEPS;

/** Solo para las pruebas: sustituye alguna fuente (sin argumento, vuelve a las reales). */
export function setNextTaskDepsForTests(d?: Partial<NextTaskDeps>): void {
  deps = d ? { ...DEFAULT_DEPS, ...d } : DEFAULT_DEPS;
}

/** La respuesta completa para el actor identificado por su ID estable. */
export async function nextTaskFor(tenantId: string, clickupUserId: string | null): Promise<{ result: NextTaskResult; html: string }> {
  const id = String(clickupUserId ?? '').trim();
  let person: NextTaskPerson | null = null;
  try {
    person = id ? await deps.person(tenantId, id) : null;
  } catch {
    // Un fallo al leer las fichas no es «no te conozco»: es la fuente (no se consultan tareas).
    const result: NextTaskResult = { kind: 'fuente_no_disponible' };
    return { result, html: renderNextTask(result) };
  }
  if (!person) {
    const result: NextTaskResult = { kind: 'sin_identidad' };
    return { result, html: renderNextTask(result) };
  }
  let data: MyTasks;
  try {
    data = await deps.tasks(tenantId, id);
  } catch {
    const result: NextTaskResult = { kind: 'fuente_no_disponible' };
    return { result, html: renderNextTask(result) };
  }
  const result = chooseNextTask(data, id, person.timezone, deps.now());
  const base = deps.baseUrl();
  const ficha = new Map<string, string>();
  if (result.kind === 'tarea' && base && result.task.requestId) {
    const allowed = await deps.fichas(tenantId, [result.task.requestId], person.userId).catch(() => new Map<string, string>());
    for (const [req, clientId] of allowed) ficha.set(req, `${base}/dashboard/clientes/${encodeURIComponent(clientId)}`);
  }
  return { result, html: renderNextTask(result, { myTasks: base ? `${base}/dashboard/mis-tareas` : null, ficha }) };
}

/**
 * BRAIN-ENTREGA-01: ¿quien pregunta es el dueño, verificado por su ID de ClickUp? Exige el indicador de dueño que pone el
 * canal (Telegram: el miembro vinculado del dueño) Y que su ID estable coincida con el del dueño del token. Ni el nombre ni
 * un dato del modelo cuentan. Fallo al leer la conexión → null (fuente no disponible; no se consulta nada).
 */
export async function isVerifiedOwner(tenantId: string, actor: { isOwner: boolean; clickupUserId: string | null }): Promise<boolean | null> {
  const id = String(actor.clickupUserId ?? '').trim();
  if (actor.isOwner !== true || !id) return false;
  try {
    const owner = await deps.ownerClickupId(tenantId);
    return Boolean(owner) && owner === id;
  } catch {
    return null;
  }
}

/**
 * Herramienta de solo lectura, sin parámetros: siempre para quien pregunta. No se añade a ningún agente.
 * BRAIN-ENTREGA-01: de momento solo para el dueño verificado (la prueba «/jefe» de Enric); al resto, aviso y nada más.
 */
export const siguienteTareaTool: AgentTool = {
  name: NEXT_TASK_TOOL,
  module: 'operaciones',
  title: 'Qué hago ahora',
  description: 'Una tarea propia de quien pregunta para hacer ahora (de las suyas, sin bloqueadas ni en revisión), con el motivo, su enlace y una alternativa. Sin parámetros: siempre es para la persona que escribe. De momento solo para Enric (prueba «/jefe»).',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  async run(ctx) {
    const owner = await isVerifiedOwner(ctx.tenantId, ctx.actor);
    if (owner === null) return { ok: false, content: SOURCE_DOWN_TEXT };
    if (!owner) return { ok: false, content: OWNER_ONLY_TEXT };
    const { result, html } = await nextTaskFor(ctx.tenantId, ctx.actor.clickupUserId);
    return { ok: result.kind === 'tarea' || result.kind === 'sin_opciones', content: html };
  }
};

// --- «mis_tareas» del jefe: hoy y vencidas de quien pregunta, por su ID --------------------------------------------------

export const OWN_TASKS_TOOL = 'tareas_propias';
const OWN_TASKS_MAX = 15;
export const OWN_TASKS_NO_IDENTITY = 'No tengo identificada a la persona que pregunta como miembro activo del equipo: no puedo mirar sus tareas. Que Enric revise su ficha de equipo.';
export const OWN_TASKS_DOWN = 'No puedo leer sus tareas ahora: la fuente (ClickUp) no responde. No significa que no tenga ninguna.';

/**
 * Hoy y vencidas de quien pregunta (la finalidad de siempre de «mis_tareas»), con la identidad SOLO por
 * ctx.actor.clickupUserId y una ficha de equipo activa del tenant: nunca por el nombre (dos personas pueden llamarse
 * igual). Misma fuente y caché que «Mis tareas»; solo tareas en las que figura su ID; enlaces canónicos.
 */
export async function ownTasksText(tenantId: string, clickupUserId: string | null): Promise<{ ok: boolean; content: string }> {
  const id = String(clickupUserId ?? '').trim();
  if (!id) return { ok: false, content: OWN_TASKS_NO_IDENTITY };
  let person: NextTaskPerson | null;
  try {
    person = await deps.person(tenantId, id);
  } catch {
    return { ok: false, content: OWN_TASKS_DOWN };
  }
  if (!person) return { ok: false, content: OWN_TASKS_NO_IDENTITY };
  const { name, timezone } = person;
  let data: MyTasks;
  try {
    data = await deps.tasks(tenantId, id);
  } catch {
    return { ok: false, content: OWN_TASKS_DOWN };
  }
  // «Mis tareas» reparte por el día de Madrid; aquí se reagrupan las cuatro listas por el día LOCAL de la persona, para
  // que «hoy» y «vencidas» coincidan con la fecha que se pinta. Solo propias y con fecha; repetidas una vez.
  const localToday = localDay(deps.now(), timezone);
  const seen = new Set<string>();
  const today: WorkTask[] = [];
  const overdue: WorkTask[] = [];
  for (const t of [...data.overdue, ...data.today, ...data.week, ...data.later]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    if (t.dueMs === null || exclusionOf(t, id) === 'ajena') continue;
    const d = localDay(t.dueMs, timezone);
    if (d === localToday) today.push(t);
    else if (d < localToday) overdue.push(t);
  }
  const byDue = (a: WorkTask, b: WorkTask) => (a.dueMs ?? 0) - (b.dueMs ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  today.sort(byDue);
  overdue.sort(byDue);
  const fmt = (t: WorkTask) => {
    const url = safeTaskUrl(t.externalUrl, t.id);
    const due = t.dueMs !== null ? ` (vence ${localDay(t.dueMs, timezone)})` : '';
    const st = t.workStatus ? ` [${t.workStatus}]` : t.externalStatus ? ` [${clip(t.externalStatus, 40)}]` : '';
    return `- ${clip(t.title.trim(), 200)}${due}${st}${url ? ` ${url}` : ''}`;
  };
  const lines = [`${name}:`, `Hoy (${today.length}):`, ...today.slice(0, OWN_TASKS_MAX).map(fmt), `Vencidas (${overdue.length}):`, ...overdue.slice(0, OWN_TASKS_MAX).map(fmt)];
  if (data.truncated) lines.push('Aviso: la lista de ClickUp llegó incompleta; puede haber más.');
  return { ok: true, content: lines.join('\n') };
}

/** Herramienta de solo lectura y sin parámetros para «mis_tareas» del jefe (lib/agentes/team.ts). No se añade a ningún agente. */
export const tareasPropiasTool: AgentTool = {
  name: OWN_TASKS_TOOL,
  module: 'operaciones',
  title: 'Tareas propias de quien pregunta',
  description: 'Tareas de hoy y vencidas de la persona del equipo que escribe (de ClickUp), con su enlace. Sin parámetros: siempre es para quien pregunta, identificado por su ID.',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  async run(ctx) {
    return ownTasksText(ctx.tenantId, ctx.actor.clickupUserId);
  }
};
