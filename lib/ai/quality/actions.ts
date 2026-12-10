'use server';

// Calidad de la IA (agencia autónoma, fase 2): acciones de Equipo → Agentes de IA → Calidad. Cada una con su guard.
//  - Rúbricas, «Revisar ahora», «el juez se equivoca», preparar y comprobar arreglos, descartar problemas: admin.
//  - Juez de OTRO proveedor (datos de clientes fuera de Anthropic, M8): solo super_admin.
//  - Aplicar un arreglo de prompt: solo super_admin (igual que guardar un prompt); descartarlo, admin.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { checkPermission, requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { activateRubric, disputeReview, qualitySettings, reviewDeliverable, saveRubric } from '@/lib/ai/quality/judge';
import { advanceFix, applyFix, discardIssue, prepareFix, rejectFix } from '@/lib/ai/quality/mechanic';
import { ensureQualitySchedule } from '@/lib/ai/quality/sampler';
import { deliverableType } from '@/lib/ai/quality/registry';

const PATH = '/dashboard/agentes/calidad';
type Res = { ok: true; message?: string } | { ok: false; error: string };
const fail = (e: unknown, fallback: string): Res => ({ ok: false, error: publicError(e, fallback) });

const rubricSchema = z.object({
  typeKey: z.string().regex(/^[a-z_]{2,60}$/),
  title: z.string().max(200).nullable().optional(),
  criteria: z.array(z.object({ key: z.string(), label: z.string(), weight: z.number(), kind: z.enum(['codigo', 'ia']), must: z.boolean().optional() })).min(1).max(12),
  passScore: z.number().min(0.01).max(1),
  mode: z.enum(['apagado', 'sombra', 'previo', 'muestreo', 'ambos']),
  samplePct: z.number().int().min(0).max(100),
  judgeProvider: z.enum(['anthropic', 'openai', 'gemini', 'deepseek']).nullable().optional(),
  judgeModel: z.string().max(100).nullable().optional(),
  activate: z.boolean()
});

export async function saveRubricAction(input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const p = rubricSchema.safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    // M8: mandar entregables (con datos de clientes) a otro proveedor lo decide el super_admin, no cualquier admin.
    if (p.data.judgeProvider && p.data.judgeProvider !== 'anthropic') {
      const su = await checkPermission('users');
      if (!su.ok) return { ok: false, error: 'Un juez de otro proveedor solo lo puede elegir un super_admin.' };
    }
    const r = await saveRubric(user.tenantId, user.id, p.data.typeKey, p.data);
    if (!r.ok) return r;
    if (p.data.activate && p.data.mode !== 'apagado') await ensureQualitySchedule(user.tenantId);
    revalidatePath(PATH);
    return { ok: true, message: p.data.activate ? `Rúbrica v${r.version} guardada y activa.` : `Borrador v${r.version} guardado (no está activo).` };
  } catch (e) {
    return fail(e, 'No se pudo guardar la rúbrica');
  }
}

export async function activateRubricAction(rubricId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!z.string().uuid().safeParse(rubricId).success) return { ok: false, error: 'Datos no válidos' };
    if (!(await activateRubric(user.tenantId, rubricId))) return { ok: false, error: 'La rúbrica no existe.' };
    await ensureQualitySchedule(user.tenantId);
    revalidatePath(PATH);
    return { ok: true, message: 'Rúbrica activada.' };
  } catch (e) {
    return fail(e, 'No se pudo activar');
  }
}

export async function reviewNowAction(typeKey: string, refId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!/^[a-z_]{2,60}$/.test(typeKey) || !/^[\w:-]{1,64}$/.test(refId)) return { ok: false, error: 'Datos no válidos' };
    if (!deliverableType(typeKey)) return { ok: false, error: 'Tipo de entregable desconocido.' };
    if (!(await qualitySettings(user.tenantId)).on) return { ok: false, error: 'Enciende «Agencia: juez de calidad y mecánico» en Sistema → Automatizaciones.' };
    const r = await reviewDeliverable(user.tenantId, typeKey, refId, 'manual');
    revalidatePath(PATH);
    if (!r) return { ok: false, error: 'Ese elemento ya no existe o está vacío.' };
    if (r.status !== 'hecha') return { ok: false, error: r.error ?? 'El juez no pudo revisarlo.' };
    return { ok: true, message: `Revisado: nota ${Math.round(Number(r.score) * 100)} %, ${r.passed ? 'cumple' : 'no cumple'}.` };
  } catch (e) {
    return fail(e, 'No se pudo revisar');
  }
}

export async function reviewLatestAction(typeKey: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const t = deliverableType(typeKey);
    if (!t) return { ok: false, error: 'Tipo de entregable desconocido.' };
    if (!(await qualitySettings(user.tenantId)).on) return { ok: false, error: 'Enciende «Agencia: juez de calidad y mecánico» en Sistema → Automatizaciones.' };
    const [id] = await t.recent(user.tenantId, new Date(Date.now() - 30 * 86_400_000), 1);
    if (!id) return { ok: false, error: 'No hay ningún entregable de este tipo en los últimos 30 días.' };
    const r = await reviewDeliverable(user.tenantId, typeKey, id, 'manual');
    revalidatePath(PATH);
    if (!r) return { ok: false, error: 'El último entregable está vacío.' };
    if (r.status !== 'hecha') return { ok: false, error: r.error ?? 'El juez no pudo revisarlo.' };
    return { ok: true, message: `Revisado el último: nota ${Math.round(Number(r.score) * 100)} %, ${r.passed ? 'cumple' : 'no cumple'}.` };
  } catch (e) {
    return fail(e, 'No se pudo revisar');
  }
}

export async function disputeReviewAction(reviewId: string, disputed: boolean): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!z.string().uuid().safeParse(reviewId).success) return { ok: false, error: 'Datos no válidos' };
    if (!(await disputeReview(user.tenantId, reviewId, Boolean(disputed)))) return { ok: false, error: 'La revisión no existe.' };
    revalidatePath(PATH);
    return { ok: true, message: disputed ? 'Anotado: el juez se equivocó (cuenta para su calibración).' : 'Quitada la marca.' };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function prepareFixAction(issueId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!z.string().uuid().safeParse(issueId).success) return { ok: false, error: 'Datos no válidos' };
    if (!(await qualitySettings(user.tenantId)).on) return { ok: false, error: 'Enciende «Agencia: juez de calidad y mecánico» en Sistema → Automatizaciones.' };
    const r = await prepareFix(user.tenantId, issueId, user.id);
    if (r.ok) await ensureQualitySchedule(user.tenantId);
    revalidatePath(PATH);
    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
  } catch (e) {
    return fail(e, 'No se pudo preparar el arreglo');
  }
}

export async function checkFixAction(proposalId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!z.string().uuid().safeParse(proposalId).success) return { ok: false, error: 'Datos no válidos' };
    const p = await advanceFix(user.tenantId, proposalId, user.id);
    revalidatePath(PATH);
    if (!p) return { ok: false, error: 'El arreglo no existe.' };
    return { ok: true, message: p.status === 'preparando' ? 'Sigue examinándose: vuelve a comprobarlo en unos minutos.' : p.status === 'propuesta' ? 'Listo para decidir.' : `Estado: ${p.status}.` };
  } catch (e) {
    return fail(e, 'No se pudo comprobar');
  }
}

export async function decideFixAction(proposalId: string, decision: 'aplicar' | 'descartar'): Promise<Res> {
  try {
    // Aplicar cambia un prompt activo: solo super_admin, como guardar un prompt. Descartar no cambia nada: basta admin.
    const user = await requirePermission(decision === 'aplicar' ? 'users' : 'admin');
    if (!z.string().uuid().safeParse(proposalId).success || !['aplicar', 'descartar'].includes(decision)) return { ok: false, error: 'Datos no válidos' };
    const r = decision === 'aplicar' ? await applyFix(user.tenantId, proposalId, user.id) : await rejectFix(user.tenantId, proposalId, user.id);
    revalidatePath(PATH);
    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
  } catch (e) {
    return fail(e, 'No se pudo decidir');
  }
}

export async function discardIssueAction(issueId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!z.string().uuid().safeParse(issueId).success) return { ok: false, error: 'Datos no válidos' };
    if (!(await discardIssue(user.tenantId, issueId))) return { ok: false, error: 'El problema no existe.' };
    revalidatePath(PATH);
    return { ok: true, message: 'Problema descartado.' };
  } catch (e) {
    return fail(e, 'No se pudo descartar');
  }
}
