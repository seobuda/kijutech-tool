import 'server-only';

// Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.1 paso 1.6 y «Auditoría»): aprobadores
// delegados con etapas y plazo. Que Enric deje de ser el embudo.
//   - Las colas de cada módulo siguen siendo la verdad (fuentes registradas en el núcleo: registerApprovalSource). Aquí
//     solo se guarda a quién le toca ahora cada elemento, hasta cuándo y qué pasa al vencer (ops_approval_assignments).
//   - Sin reglas (ops_approval_policies), o con «Agencia: aprobadores delegados» apagada, no se crea nada: todo va al
//     dueño como siempre (M4, con prueba).
//   - El aviso al delegado va por Telegram con botones dl:ok|no|nota|esc:<asignación>. El servidor comprueba que quien
//     pulsa es el asignado o el dueño (nunca se fía del botón).
//   - M5: reclamo atómico (WHERE status='abierta' AND stage=:n); si la cola devuelve ok:false o falla, la asignación pasa a
//     «error» y se avisa al dueño UNA vez (sin bucle). Único parcial (solo abiertas). El plazo se pausa mientras se
//     escribe un motivo. Nunca se «hace» por plazo si el aprobador no fue avisado.
//   - Clases (§0.4): la decisión por defecto «hacer» se recorta con clampDefault (prohibida en enviar/gastar/publicar/borrar).
import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsApprovalAssignments, opsApprovalPolicies, opsSettings, type OpsApprovalAssignment, type OpsApprovalPolicy } from '@/lib/db/schema';
import { clampDefault, isActionClass, isHumanClass, type ActionClass, type DefaultAction } from '@/lib/core/action-classes';
import { approvalSource, approvalSources, emitDecision, readSwitch, type ApprovalItem, type ApprovalSource, type DecidedBy } from '@/lib/core/capabilities';
import { getAuto, num } from '@/lib/operaciones/automations';
import { agencyHolidays, getCalendar } from '@/lib/operaciones/calendar';
import { logEvent } from '@/lib/operaciones/events';
import { closeDecidedNotice, enqueueNotification, localParts } from '@/lib/operaciones/notifications';
import { notifyMember } from '@/lib/operaciones/team-bridge';
import { clampMessage, escapeHtml } from '@/lib/operaciones/telegram';
import { getOwnerMember, getTelegramConfig } from '@/lib/operaciones/telegram-config';
import { requestPreviewReview } from '@/lib/ai/quality/sampler';

export const APPROVALS_SWITCH = 'agencia_aprobaciones';
const TZ = 'Europe/Madrid';
export const APPROVAL_CALLBACK_RE = /^dl:(ok|no|esc|nota):([0-9a-f-]{36})$/;

export type Stage = { type: 'persona'; key: string; name: string; hours: number };
export type PolicyInput = { sourceKey: string; scopeKey: string; stages: Stage[]; defaultAction: DefaultAction; enabled: boolean };

export const DEFAULT_LABEL: Record<DefaultAction, string> = {
  escalar: 'te llega a ti',
  descartar: 'se descarta',
  hacer: 'se hace',
  esperar: 'se queda esperando (sale en tu resumen)'
};

// --- Funciones puras -----------------------------------------------------------------------------------------------

/** Etapas válidas de una regla (solo personas con su miembro de ClickUp y 1-168 h). El dueño es la última implícita. */
export function parseStages(raw: unknown): Stage[] {
  if (!Array.isArray(raw)) return [];
  const out: Stage[] = [];
  for (const s of raw.slice(0, 3)) {
    const o = (s ?? {}) as Record<string, unknown>;
    if (o.type !== 'persona' || typeof o.key !== 'string' || !/^\d{1,20}$/.test(o.key)) continue;
    const hours = Math.round(Number(o.hours));
    out.push({ type: 'persona', key: o.key, name: String(o.name ?? '').slice(0, 120) || 'Aprobador', hours: Number.isFinite(hours) ? Math.min(168, Math.max(1, hours)) : 24 });
  }
  return out;
}

/** Etapa n de una regla; null = el dueño (fin de la escalera). */
export function stageAt(stages: Stage[], n: number): Stage | null {
  return n >= 0 && n < stages.length ? stages[n] : null;
}
export function nextStage(stages: Stage[], n: number): Stage | null {
  return stageAt(stages, n + 1);
}

/** La regla que manda para un elemento: herramienta > cliente > «*». Solo las encendidas de su fuente. */
export function pickPolicy<P extends Pick<OpsApprovalPolicy, 'sourceKey' | 'scopeKey' | 'enabled'>>(policies: P[], item: Pick<ApprovalItem, 'sourceKey' | 'tool' | 'clientId'>): P | null {
  const mine = policies.filter((p) => p.enabled && p.sourceKey === item.sourceKey);
  return (
    (item.tool ? mine.find((p) => p.scopeKey === `herramienta:${item.tool}`) : undefined) ??
    (item.clientId ? mine.find((p) => p.scopeKey === `cliente:${item.clientId}`) : undefined) ??
    mine.find((p) => p.scopeKey === '*') ??
    null
  );
}

/** Decisión por defecto efectiva: la de la regla recortada por la clase. */
export function effectiveDefault(cls: ActionClass, policyDefault: DefaultAction): DefaultAction {
  return clampDefault(cls, policyDefault);
}

/** ¿Venció el plazo de esta asignación? (abierta, de una persona, con plazo pasado y sin pausa). */
export function isDue(a: Pick<OpsApprovalAssignment, 'status' | 'assigneeType' | 'dueAt' | 'pausedUntil'>, now: Date): boolean {
  if (a.status !== 'abierta' || a.assigneeType !== 'persona' || !a.dueAt) return false;
  if (a.pausedUntil && a.pausedUntil.getTime() > now.getTime()) return false;
  return a.dueAt.getTime() <= now.getTime();
}

/** Qué hacer al vencer: «hacer» sin aviso entregado pasa a «escalar» (M5). */
export function defaultOnDue(a: Pick<OpsApprovalAssignment, 'actionClass' | 'defaultAction' | 'notifiedAt'>): DefaultAction {
  const cls = isActionClass(a.actionClass) ? a.actionClass : 'enviar';
  const d = clampDefault(cls, (a.defaultAction as DefaultAction) ?? 'escalar');
  if (d === 'hacer' && !a.notifiedAt) return 'escalar';
  return d;
}

/** Plazo en horas laborables (9:00-18:00 de lunes a viernes sin festivos de la agencia, hora de Madrid). Pura. */
export function dueAtFrom(from: Date, hours: number, holidays: Set<string>): Date {
  let cursor = from.getTime();
  let remaining = Math.max(1, Math.round(hours)) * 60;
  for (let i = 0; i < 24 * 60 && remaining > 0; i++) {
    const lp = localParts(TZ, new Date(cursor));
    const weekend = lp.weekday === 'Sat' || lp.weekday === 'Sun';
    // Horas laborables: de 9:00 a 18:00 (hora de Madrid), lunes a viernes, sin festivos de la agencia.
    if (!weekend && !holidays.has(lp.date) && lp.minutes >= 9 * 60 && lp.minutes < 18 * 60) remaining -= 60;
    cursor += 3_600_000;
  }
  return new Date(cursor);
}

/** ¿Puede decidir? El asignado (por su miembro de ClickUp) o el dueño. Pura. */
export function canDecide(a: Pick<OpsApprovalAssignment, 'assigneeType' | 'assigneeKey'>, actor: { clickupUserId: string | null; isOwner: boolean }): { ok: boolean; how: 'dueno' | 'delegado' } {
  if (actor.isOwner) return { ok: true, how: 'dueno' };
  const mine = a.assigneeType === 'persona' && Boolean(actor.clickupUserId) && actor.clickupUserId === a.assigneeKey;
  return { ok: mine, how: 'delegado' };
}

// --- Reglas ------------------------------------------------------------------------------------------------------------

export async function listPolicies(tenantId: string): Promise<OpsApprovalPolicy[]> {
  return db.select().from(opsApprovalPolicies).where(eq(opsApprovalPolicies.tenantId, tenantId)).orderBy(asc(opsApprovalPolicies.sourceKey), asc(opsApprovalPolicies.scopeKey));
}

/** Clases posibles de una fuente: si alguna es enviar/gastar/publicar/borrar, sus reglas son solo del dueño (M3). */
export function sourceTouchesHumanClass(s: Pick<ApprovalSource, 'classes'>): boolean {
  return (s.classes ?? ['enviar']).some((c) => isHumanClass(c));
}

export function validatePolicy(input: PolicyInput): string | null {
  const src = approvalSource(input.sourceKey);
  if (!src) return 'Esa fuente no existe.';
  if (!src.delegable) return 'Esta fuente no admite aprobadores delegados: la decides siempre tú.';
  if (!/^(\*|cliente:[0-9a-f-]{36}|herramienta:[a-z][a-z0-9_]{1,63})$/.test(input.scopeKey)) return 'El alcance no es válido.';
  if (!input.stages.length) return 'Añade al menos una persona que apruebe.';
  if (!['escalar', 'descartar', 'hacer', 'esperar'].includes(input.defaultAction)) return 'La decisión al vencer no es válida.';
  const classes = src.classes ?? ['enviar'];
  if (input.defaultAction === 'hacer' && classes.some((c) => clampDefault(c, 'hacer') !== 'hacer')) return '«Se hace» no está permitido en esta fuente: alguna de sus acciones siempre necesita una persona.';
  return null;
}

export async function savePolicy(tenantId: string, userId: number, input: PolicyInput, id?: string | null): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const err = validatePolicy(input);
  if (err) return { ok: false, error: err };
  const values = { sourceKey: input.sourceKey, scopeKey: input.scopeKey, stages: input.stages, defaultAction: input.defaultAction, enabled: input.enabled, updatedBy: userId, updatedAt: new Date() };
  try {
    if (id) {
      const [row] = await db.update(opsApprovalPolicies).set(values).where(and(eq(opsApprovalPolicies.id, id), eq(opsApprovalPolicies.tenantId, tenantId))).returning({ id: opsApprovalPolicies.id });
      return row ? { ok: true, id: row.id } : { ok: false, error: 'Esa regla ya no existe.' };
    }
    const [row] = await db.insert(opsApprovalPolicies).values({ tenantId, ...values }).returning({ id: opsApprovalPolicies.id });
    return { ok: true, id: row.id };
  } catch (e) {
    if (String((e as { code?: string })?.code ?? '') === '23505' || /unique/i.test(e instanceof Error ? e.message : '')) return { ok: false, error: 'Ya hay una regla para esa fuente y ese alcance: edítala.' };
    throw e;
  }
}

export async function getPolicy(tenantId: string, id: string): Promise<OpsApprovalPolicy | null> {
  const [r] = await db.select().from(opsApprovalPolicies).where(and(eq(opsApprovalPolicies.id, id), eq(opsApprovalPolicies.tenantId, tenantId))).limit(1);
  return r ?? null;
}

/** Borrar una regla no toca lo ya asignado: sigue su curso (el dueño sigue pudiendo decidir). */
export async function deletePolicy(tenantId: string, id: string): Promise<boolean> {
  const r = await db.delete(opsApprovalPolicies).where(and(eq(opsApprovalPolicies.id, id), eq(opsApprovalPolicies.tenantId, tenantId))).returning({ id: opsApprovalPolicies.id });
  return r.length > 0;
}

// --- Asignaciones ------------------------------------------------------------------------------------------------------

export async function approvalsOn(tenantId: string): Promise<{ on: boolean; syncEveryMin: number; defaultHours: number }> {
  const s = await readSwitch(tenantId, APPROVALS_SWITCH);
  return { on: s.on, syncEveryMin: Number(s.cfg.syncEveryMin ?? 2) || 2, defaultHours: Number(s.cfg.defaultHours ?? 24) || 24 };
}

export async function getAssignment(tenantId: string, id: string): Promise<OpsApprovalAssignment | null> {
  const [r] = await db.select().from(opsApprovalAssignments).where(and(eq(opsApprovalAssignments.id, id), eq(opsApprovalAssignments.tenantId, tenantId))).limit(1);
  return r ?? null;
}

const noticeKey = (id: string, stage: number) => `dl:n:${id}:${stage}`;
const hist = (what: string, who: string, stage: number) => ({ stage, who: who.slice(0, 120), at: new Date().toISOString(), what: what.slice(0, 300) });
const fmtDue = (d: Date) => new Intl.DateTimeFormat('es-ES', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);

function buttons(id: string, ownerFirst: string | null) {
  return [
    [
      { text: '✅ Aprobar', data: `dl:ok:${id}` },
      { text: '✖️ Rechazar', data: `dl:no:${id}` }
    ],
    [
      { text: '📝 Con motivo', data: `dl:nota:${id}` },
      { text: `⏭ Que lo vea ${ownerFirst ?? 'el responsable'}`.slice(0, 40), data: `dl:esc:${id}` }
    ]
  ];
}

async function sourceItem(src: ApprovalSource, tenantId: string, itemId: string): Promise<ApprovalItem | null> {
  if (src.getItem) return src.getItem(tenantId, itemId);
  return (await src.listPending(tenantId, 200)).find((i) => i.itemId === itemId) ?? null;
}

/** Aviso a la persona de la etapa actual. Devuelve si se pudo entregar. */
async function notifyStage(tenantId: string, a: OpsApprovalAssignment, item: ApprovalItem | null): Promise<boolean> {
  const src = approvalSource(a.sourceKey);
  const owner = await getOwnerMember(tenantId);
  const ownerFirst = owner?.username.split(' ')[0] ?? null;
  const body = item?.delegateSummaryHtml ?? escapeHtml(item?.title ?? a.title);
  if (a.assigneeType === 'persona' && a.assigneeKey) {
    const due = a.dueAt ? `\n⏳ Plazo: <b>${escapeHtml(fmtDue(a.dueAt))}</b>. Si no decides, ${escapeHtml(DEFAULT_LABEL[defaultOnDue({ ...a, notifiedAt: new Date() })])}.` : '';
    const html = clampMessage(`🗳 <b>Te toca aprobar</b> · ${escapeHtml(src?.label ?? a.sourceKey)}\n${body}${due}`);
    return notifyMember(tenantId, a.assigneeKey, noticeKey(a.id, a.stage), html, buttons(a.id, ownerFirst));
  }
  // Etapa del dueño (escalado): un aviso con los mismos botones (el dueño puede decidir con ellos).
  if (!owner) return false;
  const why = (a.history as { what: string }[]).at(-1)?.what ?? 'escalado';
  const html = clampMessage(`⏭ <b>Te llega una aprobación</b> · ${escapeHtml(src?.label ?? a.sourceKey)}\n${item?.summaryHtml || escapeHtml(item?.title ?? a.title)}\n<i>${escapeHtml(why)}</i>`);
  await enqueueNotification({ tenantId, kind: 'digest', dedupeKey: noticeKey(a.id, a.stage), forClickupUserId: owner.clickupUserId, forName: owner.username, payload: { text: html, toOwner: true, buttons: buttons(a.id, ownerFirst).map((r) => r.filter((b) => !b.data.startsWith('dl:esc:'))) } });
  return true;
}

/**
 * Elemento ya enrutado por una regla. `escalated`: no se pudo avisar al aprobador y pasó a la etapa siguiente (o al
 * dueño), que YA recibió su aviso: quien llama no debe avisar otra vez.
 */
export type RoutedItem = { assignee: string; assignmentId: string; escalated?: boolean };

/**
 * Crea la asignación de un elemento nuevo si una regla lo delega (etapa 0) y avisa al aprobador. Devuelve quien lo tiene
 * ahora (también si se escaló por no poder avisar), o null si va al dueño como siempre (sin regla, fuente no delegable,
 * interruptor apagado…).
 */
export async function routeNewItem(tenantId: string, sourceKey: string, itemId: string, now = new Date()): Promise<RoutedItem | null> {
  const sw = await approvalsOn(tenantId);
  if (!sw.on) return null;
  const src = approvalSource(sourceKey);
  if (!src?.delegable) return null;
  const item = await sourceItem(src, tenantId, itemId);
  if (!item) return null;
  return assignItem(tenantId, src, item, await listPolicies(tenantId), sw.defaultHours, now);
}

async function assignItem(tenantId: string, src: ApprovalSource, item: ApprovalItem, policies: OpsApprovalPolicy[], defaultHours: number, now: Date): Promise<RoutedItem | null> {
  if (item.delegable === false || isHumanClass(item.actionClass) || item.actionClass === 'nunca') return null;
  const policy = pickPolicy(policies, item);
  if (!policy) return null;
  const stages = parseStages(policy.stages);
  const first = stageAt(stages, 0);
  if (!first) return null;
  const holidays = agencyHolidays(await getCalendar(tenantId));
  const [row] = await db
    .insert(opsApprovalAssignments)
    .values({
      tenantId,
      sourceKey: src.key,
      itemId: item.itemId,
      policyId: policy.id,
      title: item.title.slice(0, 300),
      actionClass: item.actionClass,
      stage: 0,
      assigneeType: 'persona',
      assigneeKey: first.key,
      assigneeName: first.name,
      dueAt: dueAtFrom(now, first.hours || defaultHours, holidays),
      defaultAction: effectiveDefault(item.actionClass, policy.defaultAction as DefaultAction),
      history: [hist(`Asignado a ${first.name}`, 'Sistema', 0)]
    })
    .onConflictDoNothing()
    .returning();
  if (!row) return null; // ya tenía una abierta (dos sincronizaciones a la vez)
  const delivered = await notifyStage(tenantId, row, item);
  if (!delivered) {
    // M5: si no se puede avisar, no espera al plazo: pasa ya a la siguiente etapa (o al dueño), que ya avisa él.
    // Revisión global (11 dic): se devuelve «ya enrutado» (escalated) para que quien propone no avise otra vez al dueño.
    await escalate(tenantId, row, `No se pudo avisar a ${first.name} por Telegram`, now);
    const [cur] = await db.select({ assigneeName: opsApprovalAssignments.assigneeName, assigneeType: opsApprovalAssignments.assigneeType }).from(opsApprovalAssignments).where(eq(opsApprovalAssignments.id, row.id)).limit(1);
    // Revisión del revisor: si acabó en el dueño y no hay dueño con Telegram, nadie recibió aviso: null, para que quien
    // propone diga «No hay dueño con Telegram vinculado» en vez de dar la propuesta por enviada.
    if (cur?.assigneeType === 'dueno' && !(await getOwnerMember(tenantId))) return null;
    return { assignee: cur?.assigneeName ?? 'quien lleva las operaciones', assignmentId: row.id, escalated: true };
  }
  if (!(await testModeOn(tenantId))) await db.update(opsApprovalAssignments).set({ notifiedAt: now, updatedAt: now }).where(eq(opsApprovalAssignments.id, row.id));
  await logEvent(tenantId, { actor: { clickupUserId: null, name: 'Aprobaciones' }, type: 'autonomia', payload: { kind: 'aprobacion', what: 'asignada', source: src.key, itemId: item.itemId, to: first.name } });
  // Fase 2 (etapa «ia»): si la fuente dice qué tipo de entregable es, el juez lo revisa en segundo plano. Solo anota (en
  // sombra) y solo con «Agencia: juez de calidad» encendida y una rúbrica que revise antes de aprobar.
  if (item.deliverableType) await requestPreviewReview(tenantId, item.deliverableType, item.itemId);
  return { assignee: first.name, assignmentId: row.id };
}

/** Pasa a la etapa siguiente (o al dueño). Atómico por etapa: dos escalados a la vez solo avanzan una. */
export async function escalate(tenantId: string, a: OpsApprovalAssignment, reason: string, now = new Date()): Promise<{ ok: boolean; message: string }> {
  const policy = a.policyId ? await getPolicy(tenantId, a.policyId) : null;
  const stages = parseStages(policy?.stages ?? []);
  const next = a.assigneeType === 'dueno' ? null : nextStage(stages, a.stage);
  if (a.assigneeType === 'dueno') return { ok: false, message: 'Ya lo tiene quien lleva las operaciones.' };
  const owner = await getOwnerMember(tenantId);
  const holidays = next ? agencyHolidays(await getCalendar(tenantId)) : new Set<string>();
  const history = [...((a.history as unknown[]) ?? []), hist(next ? `${reason} → ${next.name}` : `${reason} → dueño`, 'Sistema', a.stage + 1)];
  const [row] = await db
    .update(opsApprovalAssignments)
    .set({
      stage: a.stage + 1,
      assigneeType: next ? 'persona' : 'dueno',
      assigneeKey: next ? next.key : (owner?.clickupUserId ?? null),
      assigneeName: next ? next.name : (owner?.username ?? 'Dueño'),
      dueAt: next ? dueAtFrom(now, next.hours, holidays) : null,
      pausedUntil: null,
      notifiedAt: null,
      history,
      updatedAt: now
    })
    .where(and(eq(opsApprovalAssignments.id, a.id), eq(opsApprovalAssignments.status, 'abierta'), eq(opsApprovalAssignments.stage, a.stage)))
    .returning();
  if (!row) return { ok: false, message: 'Esta aprobación ya cambió.' };
  await closeDecidedNotice(tenantId, noticeKey(a.id, a.stage), `⏭ ${reason}`);
  const src = approvalSource(a.sourceKey);
  const item = src ? await sourceItem(src, tenantId, a.itemId).catch(() => null) : null;
  const delivered = await notifyStage(tenantId, row, item);
  if (delivered && !(await testModeOn(tenantId))) await db.update(opsApprovalAssignments).set({ notifiedAt: now }).where(eq(opsApprovalAssignments.id, row.id));
  else if (next) return escalate(tenantId, row, `No se pudo avisar a ${next.name}`, now);
  return { ok: true, message: next ? `Pasa a ${next.name}.` : `Pasa a ${owner?.username ?? 'quien lleva las operaciones'}.` };
}

async function markError(tenantId: string, a: OpsApprovalAssignment, message: string): Promise<void> {
  await db
    .update(opsApprovalAssignments)
    .set({ status: 'error', note: [a.note, `Error: ${message}`].filter(Boolean).join('\n').slice(0, 2000), updatedAt: new Date() })
    .where(eq(opsApprovalAssignments.id, a.id));
  const owner = await getOwnerMember(tenantId);
  if (!owner) return;
  // Una sola vez por asignación (clave única): la cola sigue pendiente y te llega a ti.
  await enqueueNotification({
    tenantId,
    kind: 'digest',
    dedupeKey: `dl:err:${a.id}`,
    forClickupUserId: owner.clickupUserId,
    forName: owner.username,
    payload: { text: clampMessage(`⚠️ <b>Una aprobación no se pudo aplicar</b>\n${escapeHtml(a.title)}\n<i>${escapeHtml(message.slice(0, 300))}</i>\nSigue pendiente: decídela en Para ti.`), toOwner: true }
  });
}

/** Aplica la decisión en la cola de origen tras reclamar la asignación. */
async function applyToSource(tenantId: string, claimed: OpsApprovalAssignment, decision: 'aprobar' | 'rechazar', byName: string, via: 'telegram' | 'panel' | 'plazo', how: 'dueno' | 'delegado' | 'plazo', note: string | null, decidedBy: DecidedBy): Promise<{ ok: boolean; message: string }> {
  const src = approvalSource(claimed.sourceKey);
  let r: { ok: boolean; message: string };
  if (!src) r = { ok: false, message: 'La fuente ya no está disponible.' };
  else {
    try {
      r = await src.decide(tenantId, claimed.itemId, { decision, byName, via, how, decidedBy, ...(note ? { note } : {}) });
    } catch (e) {
      const um = (e as { userMessage?: unknown })?.userMessage;
      r = { ok: false, message: typeof um === 'string' ? um : 'No se pudo aplicar en su cola.' };
      console.error(`[aprobaciones] ${claimed.sourceKey}:`, e instanceof Error ? e.message : e);
    }
  }
  if (!r.ok) {
    const stillPending = src ? await src.isPending(tenantId, claimed.itemId).catch(() => true) : true;
    if (!stillPending) {
      await db.update(opsApprovalAssignments).set({ status: 'cerrada', decidedVia: 'fuera', updatedAt: new Date() }).where(eq(opsApprovalAssignments.id, claimed.id));
      return { ok: false, message: 'Ya estaba decidida por otro camino.' };
    }
    await markError(tenantId, claimed, r.message);
    return r;
  }
  await closeDecidedNotice(tenantId, noticeKey(claimed.id, claimed.stage), `${decision === 'aprobar' ? '✅ Aprobada' : '✖️ Rechazada'} por ${byName}`);
  // ops.agent_tool emite su propia decisión (con agente y herramienta); el resto, aquí.
  if (claimed.sourceKey !== 'ops.agent_tool') {
    await emitDecision({ tenantId, source: claimed.sourceKey, refId: claimed.itemId, agentKey: null, tool: null, outcome: decision === 'aprobar' ? 'aprobado' : 'rechazado', before: null, after: null, note, byName, how, at: new Date() });
  }
  return r;
}

/**
 * Decide una asignación (botón de Telegram o pantalla). Comprueba que quien decide es el asignado o el dueño, reclama
 * la fila de forma atómica y aplica la decisión en la cola de origen.
 */
export async function decideAssignment(
  tenantId: string,
  id: string,
  d: { decision: 'aprobar' | 'rechazar' | 'escalar'; byName: string; via: 'telegram' | 'panel'; note?: string | null; actor: { clickupUserId: string | null; isOwner: boolean; userId?: number | null } },
  now = new Date()
): Promise<{ ok: boolean; message: string; forbidden?: boolean }> {
  const a = await getAssignment(tenantId, id);
  if (!a) return { ok: false, message: 'Esta aprobación ya no existe.' };
  const who = canDecide(a, d.actor);
  if (!who.ok) return { ok: false, message: 'Esta aprobación no es tuya.', forbidden: true };
  if (a.status !== 'abierta') return { ok: false, message: 'Esta aprobación ya estaba decidida.' };
  if (d.decision === 'escalar') return escalate(tenantId, a, `${d.byName} lo pasa`, now);
  const note = d.note?.trim() ? d.note.trim().slice(0, 2000) : null;
  const [claimed] = await db
    .update(opsApprovalAssignments)
    .set({
      status: 'decidida',
      decision: d.decision,
      decidedByName: d.byName.slice(0, 255),
      decidedVia: d.via,
      note,
      closedAt: now,
      updatedAt: now,
      history: [...((a.history as unknown[]) ?? []), hist(`${d.decision === 'aprobar' ? 'Aprobada' : 'Rechazada'}${note ? `: ${note}` : ''}`, d.byName, a.stage)]
    })
    .where(and(eq(opsApprovalAssignments.id, a.id), eq(opsApprovalAssignments.status, 'abierta'), eq(opsApprovalAssignments.stage, a.stage)))
    .returning();
  if (!claimed) return { ok: false, message: 'Otra persona acaba de decidirla.' };
  await logEvent(tenantId, { actor: { clickupUserId: d.actor.clickupUserId, name: d.byName }, type: 'autonomia', payload: { kind: 'aprobacion', what: d.decision, source: a.sourceKey, itemId: a.itemId, how: who.how, via: d.via } });
  // Tanda 2: la fuente (y su ejecutor) sabe que decidió una persona y con qué identificador comprobado.
  return applyToSource(tenantId, claimed, d.decision, d.byName, d.via, who.how, note, { kind: 'persona', userId: d.actor.userId ?? null, clickupUserId: d.actor.clickupUserId });
}

/** Al vencer el plazo: lo que diga la regla, recortado por la clase. Reclamo atómico por etapa y sin pausa. */
export async function applyDefault(tenantId: string, a: OpsApprovalAssignment, now = new Date()): Promise<string> {
  if (!isDue(a, now)) return 'no_vence';
  const d = defaultOnDue(a);
  if (d === 'escalar') {
    await escalate(tenantId, a, `${a.assigneeName ?? 'El aprobador'} no decidió a tiempo`, now);
    return 'escalada';
  }
  if (d === 'esperar') {
    await db
      .update(opsApprovalAssignments)
      .set({ status: 'vencida', updatedAt: now, history: [...((a.history as unknown[]) ?? []), hist('Plazo vencido: queda esperando', 'Plazo', a.stage)] })
      .where(and(eq(opsApprovalAssignments.id, a.id), eq(opsApprovalAssignments.status, 'abierta'), eq(opsApprovalAssignments.stage, a.stage)));
    return 'vencida';
  }
  const decision = d === 'hacer' ? 'aprobar' : 'rechazar';
  const [claimed] = await db
    .update(opsApprovalAssignments)
    .set({ status: 'decidida', decision, decidedByName: 'Plazo vencido', decidedVia: 'plazo', closedAt: now, updatedAt: now, history: [...((a.history as unknown[]) ?? []), hist(`Plazo vencido: ${DEFAULT_LABEL[d]}`, 'Plazo', a.stage)] })
    .where(
      and(
        eq(opsApprovalAssignments.id, a.id),
        eq(opsApprovalAssignments.status, 'abierta'),
        eq(opsApprovalAssignments.stage, a.stage),
        or(isNull(opsApprovalAssignments.pausedUntil), lte(opsApprovalAssignments.pausedUntil, now))
      )
    )
    .returning();
  if (!claimed) return 'ya_decidida';
  await applyToSource(tenantId, claimed, decision, 'Plazo vencido', 'plazo', 'plazo', null, { kind: 'plazo' });
  return d;
}

/** Pausa el plazo mientras el aprobador escribe el motivo (M5). */
export async function pauseForNote(tenantId: string, id: string, minutes: number): Promise<void> {
  await db
    .update(opsApprovalAssignments)
    .set({ pausedUntil: new Date(Date.now() + minutes * 60_000), updatedAt: new Date() })
    .where(and(eq(opsApprovalAssignments.id, id), eq(opsApprovalAssignments.tenantId, tenantId), eq(opsApprovalAssignments.status, 'abierta'), isNull(opsApprovalAssignments.pausedUntil)));
}

/** Modo pruebas de Telegram: todo llega al dueño, así que el aprobador no ha visto nada (nunca cuenta como avisado). */
async function testModeOn(tenantId: string): Promise<boolean> {
  return (await getTelegramConfig(tenantId).catch(() => null))?.testMode ?? true;
}

/**
 * Sincroniza con las colas: crea la asignación de lo nuevo que delega una regla y cierra («cerrada», vía «fuera») lo que
 * ya no está pendiente porque se decidió por otro camino. Solo mira lo creado desde que existe la regla (no reparte el
 * atasco antiguo de golpe).
 */
export async function syncAssignments(tenantId: string, now = new Date()): Promise<{ created: number; closed: number }> {
  const sw = await approvalsOn(tenantId);
  if (!sw.on) return { created: 0, closed: 0 };
  let created = 0;
  let closed = 0;
  // 1. Cerrar lo que ya no está pendiente.
  const open = await db.select().from(opsApprovalAssignments).where(and(eq(opsApprovalAssignments.tenantId, tenantId), inArray(opsApprovalAssignments.status, ['abierta', 'vencida']))).limit(500);
  for (const a of open) {
    const src = approvalSource(a.sourceKey);
    const pending = src ? await src.isPending(tenantId, a.itemId).catch(() => true) : false;
    if (pending) continue;
    const [c] = await db
      .update(opsApprovalAssignments)
      .set({ status: 'cerrada', decidedVia: 'fuera', closedAt: now, updatedAt: now, history: [...((a.history as unknown[]) ?? []), hist('Decidida por otro camino', 'Sistema', a.stage)] })
      .where(and(eq(opsApprovalAssignments.id, a.id), eq(opsApprovalAssignments.status, a.status)))
      .returning({ id: opsApprovalAssignments.id });
    if (c) {
      closed++;
      await closeDecidedNotice(tenantId, noticeKey(a.id, a.stage), '☑️ Ya estaba decidida por otro camino');
    }
  }
  // 2. Lo nuevo con regla.
  const policies = (await listPolicies(tenantId)).filter((p) => p.enabled);
  if (!policies.length) return { created, closed };
  for (const src of approvalSources().filter((s) => s.delegable && policies.some((p) => p.sourceKey === s.key))) {
    const since = Math.min(...policies.filter((p) => p.sourceKey === src.key).map((p) => p.createdAt.getTime()));
    let items: ApprovalItem[] = [];
    try {
      items = (await src.listPending(tenantId, 200)).filter((i) => i.createdAt.getTime() >= since);
    } catch (e) {
      console.error(`[aprobaciones] ${src.key}:`, e instanceof Error ? e.message : e);
      continue;
    }
    if (!items.length) continue;
    const existing = await db
      .select({ itemId: opsApprovalAssignments.itemId, status: opsApprovalAssignments.status, closedAt: opsApprovalAssignments.closedAt })
      .from(opsApprovalAssignments)
      .where(and(eq(opsApprovalAssignments.tenantId, tenantId), eq(opsApprovalAssignments.sourceKey, src.key), inArray(opsApprovalAssignments.itemId, items.map((i) => i.itemId))));
    for (const item of items) {
      const prev = existing.filter((e) => e.itemId === item.itemId);
      // Abierta, vencida o con error: sigue su curso. Decidida hace poco: la cola aún no se ha puesto al día.
      if (prev.some((p) => ['abierta', 'vencida', 'error'].includes(p.status) || (p.closedAt && now.getTime() - p.closedAt.getTime() < 10 * 60_000))) continue;
      // Ya decidida antes y vuelve a estar pendiente (se reabrió): se asigna otra vez (único parcial, M5).
      if (await assignItem(tenantId, src, item, policies, sw.defaultHours, now)) created++;
    }
  }
  return { created, closed };
}

/** Aplica lo vencido. */
export async function applyDue(tenantId: string, now = new Date()): Promise<number> {
  const due = await db
    .select()
    .from(opsApprovalAssignments)
    .where(and(eq(opsApprovalAssignments.tenantId, tenantId), eq(opsApprovalAssignments.status, 'abierta'), eq(opsApprovalAssignments.assigneeType, 'persona'), lte(opsApprovalAssignments.dueAt, now)))
    .orderBy(asc(opsApprovalAssignments.dueAt))
    .limit(50);
  let n = 0;
  for (const a of due) if ((await applyDefault(tenantId, a, now)) !== 'no_vence') n++;
  return n;
}

const lastRun = new Map<string, number>();
/** Planificador: apagado no hace nada (ni lee las colas). Encendido, cada `syncEveryMin` sincroniza y aplica lo vencido. */
export async function runApprovals(tenantId: string, now = new Date()): Promise<{ skipped: boolean; created?: number; closed?: number; applied?: number }> {
  const sw = await approvalsOn(tenantId);
  if (!sw.on) return { skipped: true };
  if (now.getTime() - (lastRun.get(tenantId) ?? 0) < sw.syncEveryMin * 60_000) return { skipped: true };
  lastRun.set(tenantId, now.getTime());
  const s = await syncAssignments(tenantId, now);
  const applied = await applyDue(tenantId, now);
  await db
    .insert(opsSettings)
    .values({ tenantId, key: 'agencia_aprobaciones_last', value: JSON.stringify({ at: now.toISOString(), ...s, applied }) })
    .onConflictDoUpdate({ target: [opsSettings.tenantId, opsSettings.key], set: { value: JSON.stringify({ at: now.toISOString(), ...s, applied }), updatedAt: now } });
  return { skipped: false, ...s, applied };
}
// Para las pruebas: olvidar la última pasada.
export function _resetApprovalsClock(): void {
  lastRun.clear();
}

// --- Botones de Telegram -----------------------------------------------------------------------------------------------

export type ApprovalCallbackResult = { answer: string; alert?: boolean; closeKeyboard?: boolean; reply?: string; awaitNote?: string };

/** Botones dl:… Comprueba quién pulsa (asignado o dueño); nunca se fía del botón. */
export async function handleApprovalCallback(tenantId: string, data: string, presser: { clickupUserId: string | null; username: string }, isOwner: boolean): Promise<ApprovalCallbackResult> {
  const m = data.match(APPROVAL_CALLBACK_RE);
  if (!m) return { answer: 'Botón no válido.', alert: true };
  const [, action, id] = m;
  const a = await getAssignment(tenantId, id);
  if (!a) return { answer: 'Esta aprobación ya no existe.', alert: true, closeKeyboard: true };
  const who = canDecide(a, { clickupUserId: presser.clickupUserId, isOwner });
  if (!who.ok) {
    await logEvent(tenantId, { actor: { clickupUserId: presser.clickupUserId, name: presser.username }, type: 'button_rejected', payload: { button: `dl:${action}`, assignmentId: id } });
    return { answer: 'Esta aprobación no es tuya.', alert: true };
  }
  if (a.status !== 'abierta') return { answer: 'Esta aprobación ya estaba decidida.', alert: true, closeKeyboard: true };
  if (action === 'nota') {
    await pauseForNote(tenantId, id, num(await getAuto(tenantId, 'delivery'), 'pendingMinutes'));
    return { answer: 'Escribe el motivo', awaitNote: id, reply: `📝 <b>${escapeHtml(a.title.slice(0, 120))}</b>\nEscribe por qué la rechazas (o /cancelar). Mientras escribes, el plazo no corre.` };
  }
  const decision = action === 'ok' ? 'aprobar' : action === 'no' ? 'rechazar' : 'escalar';
  const r = await decideAssignment(tenantId, id, { decision, byName: presser.username, via: 'telegram', actor: { clickupUserId: presser.clickupUserId, isOwner } });
  if (!r.ok) return { answer: r.message.slice(0, 190), alert: true, closeKeyboard: !r.forbidden };
  return { answer: decision === 'aprobar' ? '✅ Aprobada' : decision === 'rechazar' ? '✖️ Rechazada' : '⏭ Pasada', closeKeyboard: true, reply: escapeHtml(r.message) };
}

/** Motivo escrito tras «📝 Con motivo»: rechaza con esa nota. */
export async function rejectWithNote(tenantId: string, id: string, note: string, presser: { clickupUserId: string | null; username: string }, isOwner: boolean): Promise<string> {
  const r = await decideAssignment(tenantId, id, { decision: 'rechazar', byName: presser.username, via: 'telegram', note, actor: { clickupUserId: presser.clickupUserId, isOwner } });
  return r.ok ? `✖️ Rechazada con tu motivo. ${escapeHtml(r.message)}` : escapeHtml(r.message);
}

// --- Lecturas para pantallas -------------------------------------------------------------------------------------------

export async function listAssignments(tenantId: string, opts: { statuses?: string[]; assigneeKey?: string | null; limit?: number } = {}): Promise<OpsApprovalAssignment[]> {
  const conds = [eq(opsApprovalAssignments.tenantId, tenantId)];
  if (opts.statuses?.length) conds.push(inArray(opsApprovalAssignments.status, opts.statuses));
  if (opts.assigneeKey) conds.push(eq(opsApprovalAssignments.assigneeKey, opts.assigneeKey), eq(opsApprovalAssignments.assigneeType, 'persona'));
  return db.select().from(opsApprovalAssignments).where(and(...conds)).orderBy(desc(opsApprovalAssignments.createdAt)).limit(opts.limit ?? 100);
}

/** Lo delegado y en plazo, por fuente y elemento (Para ti y el resumen de la mañana). */
export async function openDelegations(tenantId: string, now = new Date()): Promise<Map<string, { to: string; dueAt: Date | null; overdue: boolean }>> {
  const rows = await db
    .select({ sourceKey: opsApprovalAssignments.sourceKey, itemId: opsApprovalAssignments.itemId, name: opsApprovalAssignments.assigneeName, dueAt: opsApprovalAssignments.dueAt })
    .from(opsApprovalAssignments)
    .where(and(eq(opsApprovalAssignments.tenantId, tenantId), eq(opsApprovalAssignments.status, 'abierta'), eq(opsApprovalAssignments.assigneeType, 'persona')));
  return new Map(rows.map((r) => [`${r.sourceKey}:${r.itemId}`, { to: r.name ?? 'Aprobador', dueAt: r.dueAt, overdue: Boolean(r.dueAt && r.dueAt.getTime() <= now.getTime()) }]));
}

/** Asignaciones vencidas sin aplicar (alarma de la fase 1). */
export async function overdueAssignments(tenantId: string, now = new Date()): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(opsApprovalAssignments)
    .where(and(eq(opsApprovalAssignments.tenantId, tenantId), or(and(eq(opsApprovalAssignments.status, 'abierta'), eq(opsApprovalAssignments.assigneeType, 'persona'), lte(opsApprovalAssignments.dueAt, new Date(now.getTime() - 15 * 60_000))), eq(opsApprovalAssignments.status, 'vencida'))));
  return Number(r?.n ?? 0);
}
