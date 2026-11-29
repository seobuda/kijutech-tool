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
import { registerModuleButtons, telegramOutbound, workSource, type ModuleCallbackResult } from '@/lib/core/capabilities';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import { listFindings } from '@/lib/ads/findings-store';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { getSettingsRow } from '@/lib/ads/store';
import { dueDays, OPEN_PROPOSAL, taskDecision } from '@/lib/ads/avisos-rules';
import { claimProposal, expireProposals, getProposal, insertProposal, lastTaskOfCause, pendingAutomatic, proposalFindingIds, setProposal } from '@/lib/ads/avisos-store';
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

export async function runAdsTasks(tenantId: string, now: Date = new Date()): Promise<{ proposed: number; linked: number; auto: number; expired: number; reason?: string }> {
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
      const d = taskDecision({ kind: f.kind, rule, simulated: Boolean(f.simulated), hasClient: Boolean(f.clientId), shadow, hasUsualList: Boolean(opts?.defaults.listId), channel: f.channel, confidence: f.confidence, causeKey: f.causeKey, evidence: f.evidence });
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
      if (p.mode === 'aprobacion' && !shadow && settings.authMode !== 'sim' && !p.simulated && out) {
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
  return { proposed, linked, auto, expired: expired.length };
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

/** Botones x:ads:ok:<id> y x:ads:no:<id> del Telegram del dueño (solo el dueño los puede pulsar). */
export function registerAdsTaskButtons(): void {
  registerModuleButtons('ads', {
    async callback(i): Promise<ModuleCallbackResult> {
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
