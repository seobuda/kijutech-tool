import 'server-only';

// Módulo Google Ads · lo que decide el gestor en el paso 2 (funciones internas; las acciones 'use server' comprueban el
// permiso antes de llamarlas): responder a un hallazgo (7.4), marcar una cuenta como revisada y fijar el objetivo
// provisional congelado (2.2, §7). Nada de esto escribe en Google Ads.
import { telegramOutbound, workSource } from '@/lib/core/capabilities';
import type { AdsTaskProposalRow } from '@/lib/db/schema';
import { findingUrl, OPEN_PROPOSAL, taskDescription } from '@/lib/ads/avisos-rules';
import { claimProposal, insertProposal, proposalOfFinding, setProposal, telegramKeysOfFinding } from '@/lib/ads/avisos-store';
import { KIND_INFO, nextReviewDate, provisionalGoal, RESPONSE_LABEL, reopenEffect, responseEffect, type FindingKind, type ResponseKind } from '@/lib/ads/finding-rules';
import * as fs from '@/lib/ads/findings-store';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { clientLevels, getAccount, getSettingsRow } from '@/lib/ads/store';

export class AdsDecisionError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsDecisionError';
  }
}

// Quién responde. `id` null: la aprobación llegó por Telegram (botón del dueño) o fue automática.
type Who = { id: number | null; name: string | null; email: string };
const today = (now: Date) => zonedParts(now, 'Europe/Madrid').date;

/**
 * Responder a un hallazgo. Devuelve el mensaje de «qué pasa ahora».
 *
 * «Encargar» es el ÚNICO camino que crea la tarea de un hallazgo (Avisos y tareas v2, punto 5): aprobar una propuesta de
 * tarea llama aquí con la propuesta ya reclamada (`opts.proposal`); pulsar «Encargar» a mano reclama y cierra la propuesta
 * pendiente. El encargo lleva una clave de idempotencia por hallazgo y número de encargo, así que dos vías a la vez no
 * crean dos tareas.
 */
export async function respondToFinding(
  tenantId: string,
  user: Who,
  findingId: string,
  kind: string,
  input: { reason?: string | null; until?: string | null; days?: number | null },
  now: Date = new Date(),
  opts: { proposal?: AdsTaskProposalRow | null } = {}
): Promise<{ message: string; taskUrl?: string | null; taskRef?: string | null }> {
  const f = await fs.getFinding(tenantId, findingId);
  if (!f) throw new AdsDecisionError('Ese hallazgo ya no existe.');
  if (f.status !== 'abierto' && f.status !== 'silenciado') throw new AdsDecisionError('Ese hallazgo ya está cerrado.');
  const postpones = await fs.countResponses(f.id, 'posponer');
  const r = responseEffect(kind, input, { now, today: today(now), postpones });
  if (!r.ok) throw new AdsDecisionError(r.error);
  let message = r.effect.message;
  let taskUrl: string | null = null;
  let taskRef: string | null = null;
  let reason = r.effect.reason;
  // «Encargar»: si la cuenta tiene cliente y hay fuente de trabajo, se crea el encargo; si no, queda anotado.
  let proposal: AdsTaskProposalRow | null = null;
  if (kind === 'encargar') {
    const who = { userId: user.id, name: user.name || user.email || 'Alguien', via: 'encargar' };
    proposal = opts.proposal ?? null;
    if (!proposal) {
      const p = await proposalOfFinding(tenantId, f.id);
      if (p?.status === 'creando') throw new AdsDecisionError('La tarea de este hallazgo se está creando ahora mismo: espera un momento.');
      if (p && (OPEN_PROPOSAL as readonly string[]).includes(p.status)) {
        proposal = await claimProposal(tenantId, p.id, [...OPEN_PROPOSAL], who);
        if (!proposal) throw new AdsDecisionError('Otra persona acaba de decidir la tarea de este hallazgo.');
      }
    }
    try {
      const acc = f.accountId ? await getAccount(tenantId, f.accountId) : null;
      const ws = workSource();
      if (acc?.clientId && !acc.simulated && ws?.createTask) {
        const n = await fs.countResponses(f.id, 'encargar');
        // A7: la tarea llega con contexto: cuenta y su número, campaña, enlace al hallazgo, evidencia y «Qué hacer».
        const campaignName = (await fs.listFindings(tenantId, { id: f.id }))[0]?.campaignName ?? null;
        const res = await ws.createTask(tenantId, {
          clientId: acc.clientId,
          title: `Google Ads: ${f.title}`.slice(0, 200),
          description: taskDescription({
            title: f.title,
            kindLabel: KIND_INFO[f.kind as FindingKind]?.label ?? f.kind,
            accountName: acc.name,
            customerId: acc.customerId,
            campaignName,
            lines: (f.evidence as { lines?: string[] }).lines ?? [],
            url: findingUrl(process.env.BASE_URL, f.id)
          }),
          workType: null,
          requestedBy: user.name || user.email || 'Google Ads',
          dueDate: r.effect.until,
          origin: 'Hallazgo de Google Ads',
          // Lista y responsable elegidos en la propuesta (sin IA); sin propuesta, como siempre.
          listId: proposal?.listId ?? null,
          assigneeId: proposal?.assigneeId ?? null,
          // Con propuesta, la clave es la de la propuesta: reintentar tras un fallo reutiliza el mismo encargo.
          dedupeKey: proposal ? `ads:p:${proposal.id}` : `ads:f:${f.id}:${n}`
        });
        if (!res.ok) throw new AdsDecisionError(res.message || 'No se pudo crear la tarea.');
        taskUrl = res.url;
        taskRef = res.ref;
        reason = [reason, res.ref ? `encargo ${res.ref}` : null].filter(Boolean).join(' · ') || null;
        message = `Tarea creada en ClickUp. ${message}`;
      } else {
        message = `${acc?.simulated ? 'Cuenta simulada: no se crea una tarea real.' : !acc?.clientId ? 'La cuenta no tiene cliente vinculado: no se crea la tarea.' : 'No hay ClickUp conectado para crear tareas.'} Queda anotado. ${message}`;
      }
    } catch (e) {
      if (proposal) await setProposal(tenantId, proposal.id, { status: 'fallida', message: e instanceof AdsDecisionError ? e.userMessage : 'No se pudo crear la tarea.' }).catch(() => undefined);
      throw e;
    }
  }
  try {
  await fs.insertResponse({ tenantId, findingId: f.id, userId: user.id, response: kind, reason, until: r.effect.until });
  await fs.updateFinding(tenantId, f.id, { status: r.effect.status, silencedUntil: r.effect.silencedUntil, ...(r.effect.status === 'descartado' ? { resolvedAt: now } : {}) });
  if (kind === 'encargar') {
    const acc = f.accountId ? await getAccount(tenantId, f.accountId) : null;
    if (proposal) {
      await setProposal(tenantId, proposal.id, { status: taskRef ? 'creada' : 'anotada', taskRef, taskUrl, message });
      if (proposal.noticeKey) await telegramOutbound()?.closeNotice?.(tenantId, proposal.noticeKey, taskRef ? '✅ Tarea creada.' : 'Anotado sin tarea.').catch(() => undefined);
    } else if (taskRef) {
      // Sin propuesta: queda registrada para no volver a proponer mientras la tarea de la misma causa siga abierta.
      const ins = await insertProposal({ tenantId, findingId: f.id, accountId: f.accountId, clientId: acc?.clientId ?? null, kind: f.kind, causeKey: f.causeKey, mode: 'aprobacion', status: 'creada', taskRef, taskUrl, message, decidedBy: user.id, decidedByName: (user.name || user.email || '').slice(0, 120), decidedVia: 'encargar', decidedAt: now });
      // El planificador propuso a la vez: esa propuesta queda enlazada a este encargo (aprobarla no crearía otro).
      if (!ins) {
        const other = await proposalOfFinding(tenantId, f.id);
        if (other && (OPEN_PROPOSAL as readonly string[]).includes(other.status)) {
          const won = await claimProposal(tenantId, other.id, [...OPEN_PROPOSAL], { userId: user.id, name: user.name || user.email || 'Alguien', via: 'encargar' });
          if (won) await setProposal(tenantId, other.id, { status: 'enlazada', taskRef, taskUrl, message: 'Tarea creada a mano a la vez: enlazada a esa tarea.' });
        }
      }
    }
  }
  } catch (e) {
    // Lo que falle después de crear el encargo (guardar la respuesta, el silencio…) deja la propuesta «fallida» con la
    // referencia, nunca «creando»: reintentar usa la misma clave y no crea otra tarea.
    if (proposal) await setProposal(tenantId, proposal.id, { status: 'fallida', taskRef, taskUrl, message: 'La tarea se pidió, pero no se pudo guardar la respuesta: reinténtalo (no se duplica).' }).catch(() => undefined);
    throw e;
  }
  // A3: respondido por cualquier vía (Hoy, Para ti o un botón), los avisos de Telegram de este hallazgo pierden los botones.
  await closeFindingNotices(tenantId, f.id, `${RESPONSE_LABEL[kind as ResponseKind] ?? kind} · ${user.name || user.email || 'alguien'}`);
  return { message, taskUrl, taskRef };
}

/** Quita los botones de los avisos de un hallazgo ya respondido y dice quién respondió. Nunca hace fallar la respuesta. */
async function closeFindingNotices(tenantId: string, findingId: string, line: string): Promise<void> {
  const out = telegramOutbound();
  if (!out?.closeNotice) return;
  const keys = await telegramKeysOfFinding(tenantId, findingId).catch(() => [] as string[]);
  for (const key of keys) await out.closeNotice(tenantId, key, line).catch(() => undefined);
}

/**
 * U3: deshacer una respuesta o reabrir un descartado. Quita el silencio y la fecha de cierre que puso la respuesta (con eso
 * deja de contar como descarte activo de su causa) y deja rastro de quién y cuándo en la evidencia. La respuesta original
 * se conserva en su historial.
 */
export async function reopenFinding(tenantId: string, user: Who & { id: number }, findingId: string, now: Date = new Date()): Promise<{ message: string }> {
  const f = await fs.getFinding(tenantId, findingId);
  if (!f) throw new AdsDecisionError('Ese hallazgo ya no existe.');
  const responses = await fs.responsesFor(tenantId, [f.id]);
  const lastResponse = responses[responses.length - 1]?.response ?? null;
  const liveDuplicate = f.status === 'descartado' ? await fs.liveByCause(tenantId, f.causeKey, f.id) : false;
  const r = reopenEffect(f, { now, user, lastResponse, liveDuplicate });
  if (!r.ok) throw new AdsDecisionError(r.error);
  let done = false;
  try {
    done = await fs.reopenFindingRow(tenantId, f.id, f.status, r.evidence);
  } catch (e) {
    // Índice único de causa viva: otro hallazgo de la misma causa se abrió entre la lectura y la escritura.
    const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
    if (code === '23505') throw new AdsDecisionError('Ya hay otro hallazgo abierto por la misma causa: responde en ese.');
    throw e;
  }
  if (!done) throw new AdsDecisionError('El hallazgo cambió mientras tanto: recarga la página.');
  // Revisión de la integración (tanda 1): la propuesta de tarea que caducó al cerrarse el hallazgo vuelve a «pendiente».
  // Si no, al ser única por hallazgo, el reabierto ya no podría proponer ni crear su tarea.
  const prop = await proposalOfFinding(tenantId, f.id);
  if (prop?.status === 'caducada') await setProposal(tenantId, prop.id, { status: 'pendiente', decidedVia: null, decidedAt: null, message: null });
  return { message: r.message };
}

/** «Marcar revisada»: nota de una línea y próxima revisión según el nivel del cliente (A 7, B 14, C 30 días). */
export async function reviewAccount(tenantId: string, user: Who, accountId: string, note: string, now: Date = new Date()): Promise<{ next: string }> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) throw new AdsDecisionError('Esa cuenta no existe.');
  const clean = String(note ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length < 3) throw new AdsDecisionError('Escribe una nota de una línea (qué viste o qué decidiste).');
  if (clean.length > 200) throw new AdsDecisionError('La nota es de una línea: como mucho 200 caracteres.');
  const level = acc.clientId ? ((await clientLevels(tenantId)).get(acc.clientId) ?? null) : null;
  const next = nextReviewDate(today(now), level);
  await fs.insertReview({ tenantId, accountId, reviewedBy: user.id, note: clean, reviewedAt: now, nextReviewOn: next });
  return { next };
}

export type ProvisionalPreview =
  | { ok: true; clientId: string; cpl: number; monthly: number; conversions: number; cost: number; from: string; to: string; accounts: number; currency: string | null }
  | { ok: false; error: string };

/**
 * Lo que fijaría «Fijar objetivo provisional» para un cliente, sin escribir nada (alta en bloque, 11 dic 2026): las mismas
 * comprobaciones y la misma regla que `setProvisionalGoal`, que la usa. `extraAccountIds`: cuentas que aún no están
 * vinculadas a ese cliente pero lo estarán al aplicar (cuentan para el cálculo, como lo harán después de vincularlas).
 */
export async function provisionalGoalPreview(tenantId: string, clientId: string, opts: { extraAccountIds?: string[]; now?: Date } = {}): Promise<ProvisionalPreview> {
  const now = opts.now ?? new Date();
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'sim') return { ok: false, error: 'Con datos simulados no se fijan objetivos.' };
  const level = (await clientLevels(tenantId)).get(clientId) ?? null;
  if (level === 'A') return { ok: false, error: 'Un cliente de nivel A necesita un objetivo acordado: baja el nivel a B en Ajustes si quieres fijar uno provisional.' };
  const existing = await fs.latestGoal(tenantId, clientId);
  if (existing) return { ok: false, error: existing.kind === 'provisional' ? 'Ya tiene un objetivo provisional congelado.' : 'Ya tiene un objetivo acordado con el cliente.' };
  const own = await fs.accountsOfClient(tenantId, clientId);
  const extra: NonNullable<Awaited<ReturnType<typeof getAccount>>>[] = [];
  for (const id of opts.extraAccountIds ?? []) {
    if (own.some((a) => a.id === id) || extra.some((a) => a.id === id)) continue;
    const a = await getAccount(tenantId, id);
    if (a) extra.push(a);
  }
  const accounts = [...own, ...extra].filter((a) => !a.simulated);
  if (!accounts.length) return { ok: false, error: 'El cliente no tiene cuentas reales vinculadas.' };
  const currencies = [...new Set(accounts.map((a) => a.currency).filter(Boolean))];
  if (currencies.length > 1) return { ok: false, error: `Las cuentas de este cliente usan monedas distintas (${currencies.join(', ')}): no se pueden sumar.` };
  const t = today(now);
  // Sin los 90 días descargados y completos (histórico aún bajando, huecos), el supuesto quedaría congelado y sesgado.
  const winTo = addDays(t, -8);
  const winFrom = addDays(winTo, -89);
  const cov = await fs.coveredDaysByAccount(accounts.map((a) => a.id), winFrom, winTo, tenantId);
  const short = accounts.filter((a) => (cov.get(a.id)?.size ?? 0) < 85);
  if (short.length) return { ok: false, error: `Faltan días descargados y completos de los 90 que se usan (${short.map((a) => a.name ?? a.customerId).join(', ')}): espera a que termine el histórico.` };
  const rows = await fs.dailyTotalsByAccount(accounts.map((a) => a.id), addDays(t, -100), t, tenantId);
  const g = provisionalGoal(rows, t);
  if (!g.ok) return { ok: false, error: g.error };
  return { ok: true, clientId, cpl: g.cpl, monthly: g.monthly, conversions: g.conversions, cost: g.cost, from: g.from, to: g.to, accounts: accounts.length, currency: currencies[0] ?? null };
}

/**
 * «Fijar objetivo provisional» (por cliente, congelado): coste / conversiones primarias de los 90 días previos sin los 7
 * últimos, de todas las cuentas del cliente (misma moneda). Con menos de 15 conversiones no se fija. Un cliente de nivel
 * A no puede tener objetivo provisional (necesita uno acordado). La regla vive en `provisionalGoalPreview`.
 */
export async function setProvisionalGoal(tenantId: string, user: Who, accountId: string, now: Date = new Date()): Promise<{ cpl: number; monthly: number; conversions: number; currency: string | null }> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) throw new AdsDecisionError('Esa cuenta no existe.');
  if (acc.simulated) throw new AdsDecisionError('Las cuentas simuladas no tienen cliente: el objetivo es del cliente.');
  if (!acc.clientId) throw new AdsDecisionError('Vincula antes la cuenta con su cliente (Ajustes de Google Ads).');
  const g = await provisionalGoalPreview(tenantId, acc.clientId, { now });
  if (!g.ok) throw new AdsDecisionError(g.error);
  const t = today(now);
  await fs.insertGoal({
    tenantId,
    clientId: acc.clientId,
    version: 1,
    kind: 'provisional',
    cplMax: g.cpl.toFixed(2),
    budgetUsual: g.monthly.toFixed(2),
    validFrom: t,
    frozenBaselineFrom: g.from,
    frozenBaselineTo: g.to,
    dataQuality: { conversions: g.conversions, cost: g.cost, accounts: g.accounts, excluded: 'últimos 7 días (conversiones aún por madurar)', currency: g.currency },
    notes: 'Supuesto: línea base de los 90 días previos (coste total / conversiones primarias). No es un objetivo de negocio: sustituir por el acordado con el cliente.',
    agreedBy: null,
    createdBy: user.id
  });
  return { cpl: g.cpl, monthly: g.monthly, conversions: g.conversions, currency: g.currency };
}

