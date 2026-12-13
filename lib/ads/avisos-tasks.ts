import 'server-only';

// Módulo Google Ads · tareas de los avisos (29 nov 2026; Avisos y tareas v2, puntos 5 y 6). Tarea del planificador
// «ads tareas» (cada 30 s, líder; trabaja cada minuto), separada del bucle de avisos:
//  - Propone UNA tarea por hallazgo abierto (episodio) de los tipos con tarea en Ajustes → Avisos y tareas, sin IA: lista,
//    responsable y fecha salen de taskOptions (caché de Operaciones) y se pasan explícitos. Nunca con el tipo 15, en
//    cuentas sin cliente ni automática en cuentas simuladas o en modo sombra (solo se proponen y se ven en Hoy).
//  - Si ya hay una tarea abierta de la misma causa (requestStatus), se enlaza en vez de proponer otra.
//  - «Automática» (solo hechos 1, 2, 3, 4 y 14, con lista habitual y avisos encendidos): se aprueba sola.
//  - «Con aprobación»: sale en Hoy («Tareas por aprobar»), en Para ti (solo el dueño) y, con los avisos encendidos, en el
//    Telegram del dueño con ✅ / ✖️ (botones x:ads:…). Decidida por otra vía, el aviso pierde los botones (closeNotice).
//  - Aprobar = reclamar la propuesta (UPDATE … WHERE status pendiente RETURNING) y ejecutar «Encargar»
//    (lib/ads/decisions.ts): respuesta, silencio hasta la entrega y referencia. Una que se quede «creando» no se reintenta.
//  - Si el hallazgo se cierra antes de decidir, la propuesta caduca sola.
import { getTenantRoleNames, roleAllows } from '@/lib/auth/permissions';
import { registerModuleButtons, teamDirectory, telegramOutbound, workSource, type ModuleCallbackResult } from '@/lib/core/capabilities';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import { listFindings } from '@/lib/ads/findings-store';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { getSettingsRow } from '@/lib/ads/store';
import { dueDays, OPEN_PROPOSAL, resolvedTaskComment, RESPONSE_BUTTON_RE, RESPONSE_BUTTONS, taskDecision } from '@/lib/ads/avisos-rules';
import { claimProposal, expireProposals, getProposal, insertProposal, lastTaskOfCause, markFindingTaskNoted, pendingAutomatic, proposalFindingIds, setProposal, tasksToNote } from '@/lib/ads/avisos-store';
import { routingContext, type RoutingContext } from '@/lib/ads/avisos';
import { AdsDecisionError, respondToFinding } from '@/lib/ads/decisions';

export const ADS_TASKS_TASK = 'ads tareas';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const noticeKey = (id: string) => `ads:tarea:${id}`;

/** Responsable de la tarea según la regla: el gestor (por defecto), el dueño o una persona; solo si está en ClickUp. */
function assigneeFor(rule: { assignee: string | null }, ctx: RoutingContext, opts: { members: { id: string; name: string }[]; defaults: { assigneeId: string | null } }): { id: string | null; name: string | null } {
  let id: string | null = null;
  if (!rule.assignee || rule.assignee === 'gestor') id = opts.defaults.assigneeId;
  else if (rule.assignee === 'dueno') id = ctx.owner?.clickupUserId ?? null;
  else if (rule.assignee.startsWith('p:')) id = ctx.people.get(rule.assignee.slice(2))?.clickupUserId ?? null;
  const m = id ? opts.members.find((x) => x.id === id) : null;
  return m ? { id: m.id, name: m.name } : { id: null, name: null };
}

export async function runAdsTasks(tenantId: string, now: Date = new Date()): Promise<{ proposed: number; linked: number; auto: number; expired: number; noted?: number; reason?: string }> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { proposed: 0, linked: 0, auto: 0, expired: 0, reason: 'sin configurar' };
  const out = telegramOutbound();
  // Caducar lo que ya no tiene hallazgo vivo (y quitar los botones del aviso).
  const expired = await expireProposals(tenantId);
  for (const p of expired) if (p.noticeKey) await out?.closeNotice?.(tenantId, p.noticeKey, 'Caducada: el hallazgo se cerró.').catch(() => undefined);

  const ctx = await routingContext(tenantId);
  const rules = new Map(ctx.cfg.tasks.map((t) => [t.kind, t]));
  const shadow = !settings.alertsEnabled;
  let proposed = 0;
  let linked = 0;
  if ([...rules.values()].some((r) => r.mode !== 'no')) {
    const open = (await listFindings(tenantId)).filter((f) => f.status === 'abierto' && rules.get(f.kind)?.mode && rules.get(f.kind)?.mode !== 'no');
    const has = await proposalFindingIds(tenantId, open.map((f) => f.id));
    const ws = workSource();
    const today = zonedParts(now, 'Europe/Madrid').date;
    for (const f of open.filter((x) => !has.has(x.id))) {
      const rule = rules.get(f.kind) ?? null;
      const opts = await ctx.options(f.clientId);
      // A2 y revisor de la tanda 2: la automática depende también del canal, la confianza y la evidencia del hallazgo.
      // E3 (auditoría): lo acumulado en modo sombra antes de encender (`notify_state` «sombra») se trata como sombra: su
      // propuesta, si se crea, pasa por aprobación y no se avisa por Telegram (si no, al configurar las tareas después de
      // encender saldría un «¿creo la tarea?» por cada hallazgo viejo).
      const fromShadow = shadow || f.notifyState === 'sombra';
      const d = taskDecision({ kind: f.kind, rule, simulated: Boolean(f.simulated), hasClient: Boolean(f.clientId), shadow: fromShadow, hasUsualList: Boolean(opts?.defaults.listId), channel: f.channel, confidence: f.confidence, causeKey: f.causeKey, evidence: f.evidence });
      if (!d.propose) continue;
      const base = { tenantId, findingId: f.id, accountId: f.accountId, clientId: f.clientId, kind: f.kind, causeKey: f.causeKey, simulated: Boolean(f.simulated) };
      // ¿Hay ya una tarea abierta de la misma causa? Se enlaza en vez de proponer otra.
      const prev = await lastTaskOfCause(tenantId, f.causeKey);
      if (prev && ws?.requestStatus) {
        const [st] = await ws.requestStatus(tenantId, [prev.taskRef]).catch(() => []);
        if (st && !st.doneAt && !st.cancelled) {
          if (await insertProposal({ ...base, mode: 'aprobacion', status: 'enlazada', taskRef: prev.taskRef, taskUrl: prev.taskUrl, message: 'Ya hay una tarea abierta de la misma causa: se enlaza en vez de crear otra.', decidedVia: 'sistema', decidedAt: now })) linked++;
          continue;
        }
      }
      const who = opts && rule ? assigneeFor(rule, ctx, opts) : { id: null, name: null };
      const due = addDays(today, dueDays(rule, opts?.defaults.dueDays ?? null));
      const p = await insertProposal({ ...base, mode: d.mode, status: 'pendiente', listId: opts?.defaults.listId ?? null, assigneeId: who.id, assigneeName: who.name, dueDate: due, message: d.note });
      if (!p) continue;
      proposed++;
      // Con aprobación y avisos encendidos: al dueño por Telegram con los botones (nunca en modo sombra ni simulado).
      if (p.mode === 'aprobacion' && !fromShadow && settings.authMode !== 'sim' && !p.simulated && out) {
        const listName = p.listId ? opts?.lists.find((l) => l.id === p.listId)?.name : null;
        const html = `🧩 <b>Google Ads · ¿creo la tarea?</b>\n${esc(f.accountName ?? '')}: ${esc(f.title)}\n<i>${esc(KIND_INFO[f.kind as FindingKind]?.label ?? f.kind)}</i>\n\nPara: ${esc(p.assigneeName ?? 'sin responsable')} · entrega ${p.dueDate}${listName ? ` · lista ${esc(listName)}` : ''}${p.listId ? '' : '\n<b>El cliente no tiene lista habitual:</b> elígela en Google Ads → Hoy.'}`;
        const buttons = p.listId ? [[{ text: '✅ Crear tarea', data: `x:ads:ok:${p.id}` }, { text: '✖️ Descartar', data: `x:ads:no:${p.id}` }]] : [[{ text: '✖️ Descartar', data: `x:ads:no:${p.id}` }]];
        await out.notifyOwner(tenantId, noticeKey(p.id), html, buttons).catch(() => undefined);
        await setProposal(tenantId, p.id, { noticeKey: noticeKey(p.id) });
      }
    }
  }

  // Automáticas: nunca en modo sombra (taskDecision ya no las crea así, pero si se apagan los avisos con alguna pendiente,
  // esperan a que se vuelvan a encender o a que alguien las apruebe).
  let auto = 0;
  if (!shadow && settings.authMode !== 'sim') {
    for (const p of await pendingAutomatic(tenantId)) {
      try {
        await approveProposal(tenantId, p.id, { id: null, name: 'Automática', email: '' }, 'automatica', {}, now);
        auto++;
      } catch (e) {
        if (!(e instanceof AdsDecisionError)) console.error('[ads] tarea automática:', e instanceof Error ? e.message : e);
        // No se reintenta sola (no duplicar en ClickUp): se avisa al dueño para que la reintente en Hoy.
        await out?.notifyOwner(tenantId, `ads:tarea-fallida:${p.id}`, `⚠️ <b>Google Ads · no se pudo crear una tarea automática</b>
${esc(e instanceof AdsDecisionError ? e.userMessage : 'Error al crearla.')}
Reinténtala en Google Ads → Hoy («Tareas por aprobar»).`).catch(() => undefined);
      }
    }
  }
  const noted = settings.authMode === 'sim' ? 0 : await noteResolvedTasks(tenantId, now);
  return { proposed, linked, auto, expired: expired.length, noted };
}

/**
 * A7 · tarea huérfana: si los datos dejan de ver el hallazgo con la tarea aún abierta, se deja un comentario en ella por la
 * bandeja de salida («la herramienta ya no lo ve desde el día D; comprueba y cierra»). Nunca se cierra la tarea. Una vez por
 * hallazgo (`evidence.taskNotedAt`); si la tarea aún no está en ClickUp, se reintenta en la pasada siguiente.
 */
export async function noteResolvedTasks(tenantId: string, now: Date = new Date()): Promise<number> {
  const ws = workSource();
  if (!ws?.commentTask) return 0;
  let n = 0;
  for (const t of await tasksToNote(tenantId, now)) {
    const [st] = ws.requestStatus ? await ws.requestStatus(tenantId, [t.taskRef]).catch(() => []) : [];
    if (st && (st.doneAt || st.cancelled)) {
      await markFindingTaskNoted(tenantId, t.findingId, now, 'la tarea ya estaba cerrada');
      continue;
    }
    const day = zonedParts(t.resolvedAt ?? now, 'Europe/Madrid').date;
    if (await ws.commentTask(tenantId, t.taskRef, resolvedTaskComment(day), `ads:resuelto:${t.findingId}`).catch(() => false)) {
      await markFindingTaskNoted(tenantId, t.findingId, now, 'comentario en la tarea');
      n++;
    } else if (t.resolvedAt && now.getTime() - t.resolvedAt.getTime() > 86_400_000) {
      // Un día sin poder comentar (la tarea no llegó a ClickUp o ya no existe): se deja, para no atascar a las demás.
      await markFindingTaskNoted(tenantId, t.findingId, now, 'no se pudo comentar en la tarea');
    }
  }
  return n;
}

export type Approver = { id: number | null; name: string | null; email: string };

/**
 * Aprobar una propuesta: se reclama de forma atómica (solo una vía gana) y se ejecuta «Encargar». `overrides`: lista,
 * responsable y fecha elegidos en Hoy. Quien llama ya comprobó que puede aprobar (dueño o admin).
 */
export async function approveProposal(tenantId: string, id: string, who: Approver, via: 'web' | 'para_ti' | 'telegram' | 'automatica', overrides: { listId?: string | null; assigneeId?: string | null; dueDate?: string | null } = {}, now: Date = new Date()): Promise<{ message: string; taskUrl: string | null }> {
  const cur = await getProposal(tenantId, id);
  if (!cur) throw new AdsDecisionError('Esa propuesta ya no existe.');
  const from = via === 'automatica' ? ['pendiente'] : [...OPEN_PROPOSAL];
  if (!from.includes(cur.status)) throw new AdsDecisionError(cur.status === 'creando' ? 'La tarea se está creando ahora mismo.' : 'Esta propuesta ya está decidida.');
  // Lista, responsable y fecha: lo elegido en Hoy (validado contra las opciones del cliente) o lo de la propuesta.
  const patch: { listId?: string | null; assigneeId?: string | null; assigneeName?: string | null; dueDate?: string | null } = {};
  if (!cur.simulated && cur.clientId && (overrides.listId || overrides.assigneeId !== undefined)) {
    const opts = await workSource()?.taskOptions?.(tenantId, cur.clientId, 'google_ads').catch(() => null);
    if (overrides.listId) {
      if (!opts?.lists.some((l) => l.id === overrides.listId)) throw new AdsDecisionError('Esa lista de ClickUp no es de este cliente: elige otra.');
      patch.listId = overrides.listId;
    }
    if (overrides.assigneeId !== undefined) {
      const m = overrides.assigneeId ? opts?.members.find((x) => x.id === overrides.assigneeId) : null;
      if (overrides.assigneeId && !m) throw new AdsDecisionError('Esa persona no está en ClickUp: elige otra.');
      patch.assigneeId = m?.id ?? null;
      patch.assigneeName = m?.name ?? null;
    }
  }
  if (overrides.dueDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(overrides.dueDate) || overrides.dueDate < zonedParts(now, 'Europe/Madrid').date) throw new AdsDecisionError('La fecha de entrega tiene que ser hoy o después.');
    patch.dueDate = overrides.dueDate;
  }
  const listId = patch.listId ?? cur.listId;
  if (!cur.simulated && !listId) throw new AdsDecisionError('Elige la lista de ClickUp de la tarea (el cliente no tiene lista habitual).');
  const name = (who.name || who.email || 'Alguien').slice(0, 120);
  const claimed = await claimProposal(tenantId, id, from, { userId: who.id, name, via }, patch);
  if (!claimed) throw new AdsDecisionError('Otra persona acaba de decidir esta propuesta.');
  try {
    const r = await respondToFinding(tenantId, { id: who.id, name, email: who.email }, claimed.findingId, 'encargar', { until: claimed.dueDate }, now, { proposal: claimed });
    return { message: r.message, taskUrl: r.taskUrl ?? null };
  } catch (e) {
    // Lo que falla antes de «Encargar» (el hallazgo se cerró…) deja la propuesta fallida con su motivo, nunca «creando».
    const after = await getProposal(tenantId, id);
    if (after?.status === 'creando') await setProposal(tenantId, id, { status: 'fallida', message: e instanceof AdsDecisionError ? e.userMessage : 'No se pudo crear la tarea.' });
    throw e;
  }
}

export async function discardProposal(tenantId: string, id: string, who: Approver, via: 'web' | 'para_ti' | 'telegram'): Promise<void> {
  const cur = await getProposal(tenantId, id);
  if (!cur) throw new AdsDecisionError('Esa propuesta ya no existe.');
  const name = (who.name || who.email || 'Alguien').slice(0, 120);
  const claimed = await claimProposal(tenantId, id, [...OPEN_PROPOSAL], { userId: who.id, name, via });
  if (!claimed) throw new AdsDecisionError('Esta propuesta ya está decidida.');
  await setProposal(tenantId, id, { status: 'descartada', message: `Descartada por ${name}.` });
  if (claimed.noticeKey) await telegramOutbound()?.closeNotice?.(tenantId, claimed.noticeKey, `✖️ Descartada por ${name}.`).catch(() => undefined);
}

/**
 * Tarjeta de Acción · «Ya lo hice»: una persona lo arregló a mano. La propuesta queda «anotada» sin crear tarea y el
 * hallazgo recibe la respuesta «hecho» (se comprueba solo en las próximas evaluaciones: si sigue, vuelve en 2 días).
 * Nunca toca la cuenta de Google Ads. Quien llama ya comprobó el permiso.
 */
export async function markProposalDoneByHuman(tenantId: string, id: string, who: Approver, now: Date = new Date()): Promise<{ message: string }> {
  const cur = await getProposal(tenantId, id);
  if (!cur) throw new AdsDecisionError('Esa propuesta ya no existe.');
  const name = (who.name || who.email || 'Alguien').slice(0, 120);
  // Revisor (13 dic): sin estado intermedio. Aquí no se crea nada fuera, así que se reclama directamente como «anotada»
  // en el mismo UPDATE atómico: un reinicio a mitad nunca la deja en «creando».
  const claimed = await claimProposal(tenantId, id, [...OPEN_PROPOSAL], { userId: who.id, name, via: 'para_ti' }, { message: `Hecho a mano por ${name}.` }, 'anotada');
  if (!claimed) throw new AdsDecisionError(cur.status === 'creando' ? 'La tarea se está creando ahora mismo.' : 'Esta propuesta ya está decidida.');
  let message = 'Anotado como hecho a mano.';
  try {
    message = (await respondToFinding(tenantId, { id: who.id, name, email: who.email }, claimed.findingId, 'hecho', {}, now)).message;
  } catch (e) {
    // El hallazgo ya se cerró por otra vía: la propuesta queda anotada igualmente. Otro fallo: vuelve a «fallida» (nunca
    // se queda en «creando»), y se puede reintentar.
    if (!(e instanceof AdsDecisionError)) {
      await setProposal(tenantId, id, { status: 'fallida', message: 'No se pudo anotar como hecho: reinténtalo.' }).catch(() => undefined);
      throw e;
    }
  }
  if (claimed.noticeKey) await telegramOutbound()?.closeNotice?.(tenantId, claimed.noticeKey, `✅ Hecho a mano por ${name}.`).catch(() => undefined);
  return { message };
}

/**
 * A3 · quién pulsó un botón de respuesta de un aviso, como usuario de la herramienta con permiso de edición. El dueño, por
 * su usuario enlazado; una persona, por su miembro de ClickUp y su ficha. null = no puede responder en su nombre.
 */
async function buttonUser(i: { tenantId: string; isOwner: boolean; clickupUserId?: string | null; by: string }): Promise<{ id: number; name: string } | null> {
  const dir = teamDirectory();
  if (!dir) return null;
  let userId: number | null = null;
  let name = i.by;
  if (i.isOwner) {
    const o = await dir.owner(i.tenantId).catch(() => null);
    userId = o?.userId ?? null;
    name = o?.name ?? name;
  } else if (i.clickupUserId) {
    const p = (await dir.people(i.tenantId).catch(() => [])).find((x) => x.clickupUserId === i.clickupUserId && !x.userDeleted);
    userId = p?.userId ?? null;
    name = p?.name ?? name;
  }
  if (!userId || !roleAllows(await getTenantRoleNames(userId), 'edit')) return null;
  return { id: userId, name };
}

/**
 * Botones x:ads:… del Telegram:
 *  - ok:<id> y no:<id>, de las propuestas de tarea (solo el dueño);
 *  - r:<h|y|m>:<hallazgo>, de los avisos (A3): «Ya está», «Lo hago yo» y «Mañana», con el permiso de quien pulsa.
 */
export function registerAdsTaskButtons(): void {
  registerModuleButtons('ads', {
    async callback(i): Promise<ModuleCallbackResult> {
      const rb = i.data.match(RESPONSE_BUTTON_RE);
      if (rb) {
        const u = await buttonUser(i);
        if (!u) return { answer: 'No puedes responder desde aquí: hace falta tu usuario con permiso de edición. Hazlo en Google Ads → Hoy.', alert: true };
        const b = RESPONSE_BUTTONS.find((x) => x.code === rb[1])!;
        try {
          const r = await respondToFinding(i.tenantId, { id: u.id, name: u.name, email: '' }, rb[2], b.response, b.response === 'posponer' ? { days: 1 } : {});
          return { answer: 'Hecho.', keyboard: null, reply: esc(r.message) };
        } catch (e) {
          return { answer: e instanceof AdsDecisionError ? e.userMessage : 'No se pudo: inténtalo en Google Ads → Hoy.', alert: true, keyboard: e instanceof AdsDecisionError ? null : undefined };
        }
      }
      if (!i.isOwner) return { answer: 'Este botón es solo de quien lleva las operaciones.', alert: true };
      const m = i.data.match(/^(ok|no):([0-9a-f-]{36})$/);
      if (!m) return { answer: 'Botón no válido.', alert: true };
      try {
        if (m[1] === 'ok') {
          const r = await approveProposal(i.tenantId, m[2], { id: null, name: i.by, email: '' }, 'telegram');
          return { answer: 'Hecho.', keyboard: null, reply: `✅ ${esc(r.message)}` };
        }
        await discardProposal(i.tenantId, m[2], { id: null, name: i.by, email: '' }, 'telegram');
        return { answer: 'Descartada.', keyboard: null };
      } catch (e) {
        return { answer: e instanceof AdsDecisionError ? e.userMessage : 'No se pudo: inténtalo en Google Ads → Hoy.', alert: true, keyboard: e instanceof AdsDecisionError ? null : undefined };
      }
    }
  });
}
