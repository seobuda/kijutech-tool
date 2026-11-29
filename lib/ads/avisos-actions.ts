'use server';

// Acciones web de Avisos y tareas de Google Ads (29 nov 2026). Todas comprueban el permiso en el servidor antes de hacer
// nada: el reparto y la prueba son «admin»; aprobar o descartar una tarea, el dueño o un administrador.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { teamDirectory } from '@/lib/core/capabilities';
import { autoBlockedReason, isChannelsText, isKind, isPersonTarget, isTarget, isTaskMode, TECH_KINDS, type ChannelsText } from '@/lib/ads/avisos-rules';
import { saveRouting, type RoutingConfig } from '@/lib/ads/avisos-store';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { canApproveAdsTasks } from '@/lib/ads/avisos-views';
import { approveProposal, discardProposal } from '@/lib/ads/avisos-tasks';
import { sendSelfTest } from '@/lib/ads/alerts';
import { AdsDecisionError } from '@/lib/ads/decisions';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AdsDecisionError ? e.userMessage : publicError(e, fallback) });
const who = (u: { name: string | null; email: string }) => (u.name || u.email).slice(0, 120);
const refresh = () => ['/dashboard/ads', '/dashboard/ads/ajustes/avisos', '/dashboard/para-ti'].forEach((p) => revalidatePath(p));
const NOT_ALLOWED = 'Aprobar tareas es solo de quien lleva las operaciones o de un administrador.';

export type AdsRoutingInput = {
  routes: { kind: string; target: string; channels: string }[];
  people: { target: string; parteChannels: string }[];
  tasks: { kind: string; mode: string; assignee: string | null; dueDays: number | null }[];
  /** Personas (p:<ficha>) que reciben el parte también sin nada que decidir. */
  emptyParte?: string[];
};

/** Guarda el reparto entero (matriz de avisos, parte por persona y tareas). Solo admin. */
export async function saveAdsRoutingAction(input: AdsRoutingInput): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const people = new Set((await teamDirectory()?.people(user.tenantId).catch(() => []))?.map((p) => `p:${p.profileId}`) ?? []);
    const known = (t: string) => t === 'dueno' || t === 'gestor' || people.has(t);
    const cfg: RoutingConfig = { routes: [], people: [], tasks: [] };
    const seen = new Set<string>();
    for (const r of Array.isArray(input?.routes) ? input.routes.slice(0, 2000) : []) {
      if (!isKind(r?.kind) || !isTarget(r?.target) || !isChannelsText(r?.channels)) return { ok: false, error: 'Hay una casilla del reparto que no es válida.' };
      if (!known(r.target)) return { ok: false, error: 'Una persona del reparto ya no tiene ficha activa: recarga la página.' };
      if (seen.has(`${r.kind}|${r.target}`)) continue;
      seen.add(`${r.kind}|${r.target}`);
      cfg.routes.push({ kind: r.kind, target: r.target, channels: r.channels as ChannelsText });
    }
    for (const p of Array.isArray(input?.people) ? input.people.slice(0, 200) : []) {
      if (!isPersonTarget(p?.target) || !isChannelsText(p?.parteChannels) || !known(p.target)) return { ok: false, error: 'El parte de una persona no es válido.' };
      if (cfg.people.some((x) => x.target === p.target)) continue;
      cfg.people.push({ target: p.target, parteChannels: p.parteChannels });
    }
    for (const t of Array.isArray(input?.tasks) ? input.tasks.slice(0, 100) : []) {
      if (!isKind(t?.kind) || !isTaskMode(t?.mode)) return { ok: false, error: 'Hay una regla de tarea que no es válida.' };
      if ((TECH_KINDS as string[]).includes(t.kind) && t.mode !== 'no') return { ok: false, error: '«Nuestra fuente sin datos» es técnico: nunca crea tarea.' };
      if (t.mode === 'automatica' && autoBlockedReason(t.kind)) return { ok: false, error: `Tarea automática no disponible para ese tipo: ${autoBlockedReason(t.kind)}` };
      const assignee = t.assignee ? String(t.assignee) : null;
      if (assignee && (!(assignee === 'gestor' || assignee === 'dueno' || isPersonTarget(assignee)) || !known(assignee))) return { ok: false, error: 'El responsable de una tarea no es válido.' };
      const due = t.dueDays === null || t.dueDays === undefined || String(t.dueDays) === '' ? null : Number(t.dueDays);
      if (due !== null && (!Number.isInteger(due) || due < 1 || due > 60)) return { ok: false, error: 'El plazo de una tarea va de 1 a 60 días.' };
      if (cfg.tasks.some((x) => x.kind === t.kind)) continue;
      cfg.tasks.push({ kind: t.kind, mode: t.mode, assignee, dueDays: due });
    }
    const emptyParte: string[] = [];
    for (const t of Array.isArray(input?.emptyParte) ? input.emptyParte.slice(0, 200) : []) {
      if (typeof t !== 'string' || !t.startsWith('p:') || !isPersonTarget(t) || !known(t)) return { ok: false, error: 'El parte de una persona no es válido.' };
      if (!emptyParte.includes(t)) emptyParte.push(t);
    }
    await saveRouting(user.tenantId, cfg, who(user));
    // Un cliente antiguo que no manda la lista no borra la que había.
    if (Array.isArray(input?.emptyParte)) await patchSettingsState(user.tenantId, { avisosParteVacio: emptyParte });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar el reparto');
  }
}

/** «Enviarme una prueba»: solo al propio usuario, por los canales que tenga. Solo admin (está en su pantalla). */
export async function sendAdsSelfTestAction(): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    const r = await sendSelfTest(user.tenantId, user.id).catch((e) => {
      if (e instanceof Error && e.message === 'sin ficha') throw new AdsDecisionError('Tu usuario no tiene ficha de equipo enlazada: enlázala en Equipo para recibir avisos.');
      throw e;
    });
    const parts = [r.telegram === null ? 'Telegram: no lo tienes vinculado' : r.telegram ? 'Telegram: enviado' : 'Telegram: no se pudo', r.email === null ? 'correo: no tienes correo' : r.email ? 'correo: enviado' : 'correo: no se pudo (mira el buzón del agente)'];
    return { ok: true, message: `Prueba para ${r.name}. ${parts.join(' · ')}.` };
  } catch (e) {
    return fail(e, 'No se pudo enviar la prueba');
  }
}

/** Aprobar una propuesta de tarea (con la lista, el responsable y la fecha elegidos). Dueño o admin. */
export async function approveAdsTaskAction(id: string, input: { listId?: string | null; assigneeId?: string | null; dueDate?: string | null; via?: string } = {}): Promise<Ok<{ message: string; taskUrl: string | null }>> {
  try {
    const user = await requirePermission('edit');
    if (!(await canApproveAdsTasks(user))) return { ok: false, error: NOT_ALLOWED };
    const overrides = {
      ...(input?.listId ? { listId: String(input.listId).slice(0, 50) } : {}),
      ...(input && 'assigneeId' in input ? { assigneeId: input.assigneeId ? String(input.assigneeId).slice(0, 50) : null } : {}),
      ...(input?.dueDate ? { dueDate: String(input.dueDate).slice(0, 10) } : {})
    };
    const r = await approveProposal(user.tenantId, String(id ?? ''), { id: user.id, name: user.name, email: user.email }, input?.via === 'para_ti' ? 'para_ti' : 'web', overrides);
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo crear la tarea');
  }
}

/** Descartar una propuesta de tarea. Dueño o admin. */
export async function discardAdsTaskAction(id: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    if (!(await canApproveAdsTasks(user))) return { ok: false, error: NOT_ALLOWED };
    await discardProposal(user.tenantId, String(id ?? ''), { id: user.id, name: user.name, email: user.email }, 'web');
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo descartar');
  }
}
