'use server';

// Google Ads · paso 7: acciones de la revisión (guion, acuerdo de objetivos, cierre de mes, informe al cliente, avisos,
// pendientes del cliente y minutos por cuenta). Todas comprueban el permiso en el servidor: edición, salvo pactar el acuerdo y
// cerrar el mes, que son del responsable. Nada escribe en Google Ads y nada sale hacia un cliente: el informe y los
// avisos quedan pendientes de aprobación en las comunicaciones del núcleo.
import { revalidatePath } from 'next/cache';
import { checkPermission, requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsDecisionError, reviewAccount } from '@/lib/ads/decisions';
import { addPending, AdsRevisionError, closeMonthFinal, editPending, logTime, markReadOnReview, refreshNow, saveAgreement, saveReportDraft, sendNoticeToApproval, sendReportToApproval, setPendingStatus } from '@/lib/ads/revision';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({
  ok: false,
  error: e instanceof AdsRevisionError || e instanceof AdsDecisionError ? e.userMessage : publicError(e, fallback)
});
const refresh = (accountId?: string) => {
  revalidatePath('/dashboard/ads');
  revalidatePath('/dashboard/ads/cartera');
  if (accountId && /^[0-9a-f-]{36}$/i.test(accountId)) {
    revalidatePath(`/dashboard/ads/cuentas/${accountId}`);
    revalidatePath(`/dashboard/ads/cuentas/${accountId}/acuerdo`);
    revalidatePath(`/dashboard/ads/cuentas/${accountId}/mes`);
    revalidatePath(`/dashboard/ads/cuentas/${accountId}/informe`);
    revalidatePath(`/dashboard/ads/cuentas/${accountId}/objetivo`);
  }
};
/**
 * Ads v2: pactar el objetivo y cerrar el mes no se deshacen y son del responsable. El reparto es PROVISIONAL (§11.4): si
 * Enric lo cambia, se cambia aquí y en los botones de Mes y Objetivo.
 */
const PACTAR_Y_CERRAR = 'admin' as const;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Guardar una versión nueva del acuerdo de objetivos (NEG-01). La cuota de agencia solo la cambia un administrador. */
export async function saveAdsAgreementAction(accountId: string, form: unknown, reason: string | null, baseVersion?: number | null): Promise<Ok<{ version: number; cplMax: number }>> {
  try {
    const user = await requirePermission(PACTAR_Y_CERRAR);
    const isAdmin = (await checkPermission('admin')).ok;
    if (JSON.stringify(form ?? null).length > 40_000) return { ok: false, error: 'El formulario es demasiado grande.' };
    const r = await saveAgreement(user.tenantId, user, str(accountId, 40), form, { isAdmin, reason: reason === null ? null : str(reason, 300), baseVersion: baseVersion == null ? baseVersion : Number(baseVersion) });
    refresh(String(accountId));
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo guardar el acuerdo');
  }
}

/** «Cerrar el mes» (INF-07): congela el cierre con la factura opcional y una nota. */
export async function closeAdsMonthAction(accountId: string, month: string, invoice: number | null, notes: string | null): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission(PACTAR_Y_CERRAR);
    const r = await closeMonthFinal(user.tenantId, user, str(accountId, 40), str(month, 10), { invoice: invoice === null || invoice === undefined ? null : Number(invoice), notes: notes === null ? null : str(notes, 500) });
    refresh(String(accountId));
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo cerrar el mes');
  }
}

/** «Recalcular ahora»: cierres, previsiones y borrador del informe (sin red; lo editado no se toca). */
export async function refreshAdsRevisionAction(accountId: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const r = await refreshNow(user.tenantId, str(accountId, 40));
    refresh(String(accountId));
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo recalcular');
  }
}

/** Guardar el borrador del informe editado. */
export async function saveAdsReportAction(accountId: string, month: string, subject: string, body: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await saveReportDraft(user.tenantId, user, str(accountId, 40), str(month, 10), str(subject, 300), str(body, 20_000));
    refresh(String(accountId));
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar el borrador');
  }
}

/** «Pasar a aprobación»: el informe entra en las comunicaciones del cliente con aprobación forzada (no sale solo). */
export async function sendAdsReportAction(accountId: string, month: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const r = await sendReportToApproval(user.tenantId, user, str(accountId, 40), str(month, 10));
    refresh(String(accountId));
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo pasar a aprobación');
  }
}

/** Aviso proactivo al cliente (INF-04) desde un hallazgo: queda pendiente de aprobación. */
export async function sendAdsNoticeAction(findingId: string, body: string | null): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const r = await sendNoticeToApproval(user.tenantId, user, str(findingId, 40), body === null ? null : str(body, 20_000));
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo preparar el aviso');
  }
}

/** Anotar algo que se pidió al cliente (7.7). */
export async function addAdsPendingAction(accountId: string, input: { kind: string; title: string; askedTo?: string | null; dueOn?: string | null }): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await addPending(user.tenantId, user, str(accountId, 40), { kind: str(input?.kind, 20), title: str(input?.title, 300), askedTo: input?.askedTo ? str(input.askedTo, 120) : null, dueOn: input?.dueOn ? str(input.dueOn, 10) : null });
    refresh(String(accountId));
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo anotar el pendiente');
  }
}

/** U24 (tanda 6): cambiar lo que se pidió al cliente (qué, a quién y para cuándo). */
export async function updateAdsPendingAction(pendingId: string, input: { kind: string; title: string; askedTo?: string | null; dueOn?: string | null }): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    const r = await editPending(user.tenantId, str(pendingId, 40), { kind: str(input?.kind, 20), title: str(input?.title, 300), askedTo: input?.askedTo ? str(input.askedTo, 120) : null, dueOn: input?.dueOn ? str(input.dueOn, 10) : null });
    refresh(r.accountId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo cambiar el pendiente');
  }
}

export async function setAdsPendingStatusAction(pendingId: string, status: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await setPendingStatus(user.tenantId, str(pendingId, 40), str(status, 12));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo cambiar el pendiente');
  }
}

/** Registrar minutos dedicados a la cuenta (AGE-01/AGE-04). */
export async function logAdsTimeAction(accountId: string, minutes: number, kind: string, note: string | null): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await logTime(user.tenantId, user, str(accountId, 40), Number(minutes), str(kind, 12), note === null ? null : str(note, 200));
    refresh(String(accountId));
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo registrar el tiempo');
  }
}

/** Punto 7 del guion: «revisada», nota de una línea, próxima fecha y, si se dice, los minutos que llevó. */
export async function closeAdsReviewAction(accountId: string, note: string, minutes: number | null, alsoMarkRead = false): Promise<Ok<{ next: string; marked: { audit: boolean; plan: boolean } }>> {
  try {
    const user = await requirePermission('edit');
    const id = str(accountId, 40);
    const m = minutes === null || minutes === undefined || Number(minutes) === 0 ? null : Number(minutes);
    if (m !== null && (!Number.isFinite(m) || m < 1 || m > 600)) return { ok: false, error: 'Los minutos van de 1 a 600 (o déjalo vacío).' };
    const r = await reviewAccount(user.tenantId, user, id, str(note, 200));
    if (m !== null) await logTime(user.tenantId, user, id, m, 'revision', str(note, 200));
    // U14: una sola forma de decir «ya lo he mirado»: la revisión da también por leídas auditoría y planificación.
    let marked = { audit: false, plan: false };
    if (alsoMarkRead === true) {
      try {
        marked = await markReadOnReview(user.tenantId, user, id);
      } catch (e) {
        // La revisión ya está guardada: reintentar duplicaría la nota y los minutos. Se registra y se sigue.
        console.error('[ads] Marcar revisada: no se pudieron dar por leídas la auditoría y la planificación:', e);
      }
    }
    refresh(id);
    if (marked.plan && /^[0-9a-f-]{36}$/i.test(id)) for (const ruta of ['planificacion', 'tecnicas']) revalidatePath(`/dashboard/ads/cuentas/${id}/${ruta}`);
    return { ok: true, next: r.next, marked };
  } catch (e) {
    return fail(e, 'No se pudo cerrar la revisión');
  }
}
