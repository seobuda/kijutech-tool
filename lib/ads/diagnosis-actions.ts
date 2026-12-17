'use server';

// Acciones web del diagnóstico de Google Ads (paso 6). Todas comprueban el permiso en el servidor antes de hacer nada:
// puntuar un diagnóstico y apuntar cosas en el calendario es «edit»; encender el hallazgo 13, diagnosticar ahora y
// aplicar el umbral que propone la calibración es «admin». Ninguna escribe en Google Ads.
import { revalidatePath } from 'next/cache';
import { checkPermission, requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { checkEvidence, readPacket } from '@/lib/ads/diagnostic-evidence';
import { isYmd, zonedParts } from '@/lib/ads/rules';
import { AdsSettingsError, saveAlertSettings } from '@/lib/ads/settings';
import { getAccount, getSettingsRow } from '@/lib/ads/store';
import * as ds from '@/lib/ads/diagnosis-store';
import { diagnosisState, runDiagnosis, setDiagnosisEnabled } from '@/lib/ads/diagnostics';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AdsSettingsError ? e.userMessage : publicError(e, fallback) });
const who = (u: { name: string | null; email: string }) => (u.name || u.email).slice(0, 120);
const refresh = (id?: string) => {
  revalidatePath('/dashboard/ads');
  revalidatePath('/dashboard/ads/hallazgos');
  if (id) revalidatePath(`/dashboard/ads/hallazgos/${id}`);
};
const SCORES = ['acertado', 'no_acertado', 'no_se'] as const;
const KINDS = ['plataforma', 'festivo', 'cierre', 'marketing', 'precio', 'otro'] as const;

/** «Acertado / no acertado / no sé» (con nota opcional): una puntuación por persona y diagnóstico; la última manda. */
export async function scoreAdsDiagnosisAction(diagnosisId: string, score: string, note: string | null = null): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    if (!SCORES.includes(score as (typeof SCORES)[number])) return { ok: false, error: 'Puntuación no válida.' };
    const d = await ds.getDiagnosis(user.tenantId, String(diagnosisId ?? ''));
    if (!d) return { ok: false, error: 'Ese diagnóstico no existe.' };
    const text = note ? String(note).trim().slice(0, 500) : null;
    if (score === 'no_acertado' && !text) return { ok: false, error: 'Di en una frase qué era en realidad: es lo que sirve para mejorar el diagnóstico.' };
    await ds.upsertScore(user.tenantId, d.id, user.id, score, text);
    refresh(d.id);
    return { ok: true, message: 'Guardado. Cuenta para la tasa de acierto de la sombra; no cambia ningún umbral por sí sola.' };
  } catch (e) {
    return fail(e, 'No se pudo guardar la puntuación');
  }
}

/** Apunta algo en el calendario del diagnóstico: de una cuenta (cierre, festivo local, negocio del cliente) o de todas. */
export async function addAdsDiagEventAction(input: { accountId?: string | null; kind: string; day: string; endDay?: string | null; title: string; measuredForLeads?: boolean }): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const kind = String(input?.kind ?? '');
    if (!KINDS.includes(kind as (typeof KINDS)[number])) return { ok: false, error: 'Tipo no válido.' };
    const day = String(input?.day ?? '');
    const endDay = input?.endDay ? String(input.endDay) : null;
    if (!isYmd(day) || (endDay && (!isYmd(endDay) || endDay < day))) return { ok: false, error: 'Fechas no válidas (AAAA-MM-DD; el fin no puede ir antes del inicio).' };
    const title = String(input?.title ?? '').trim().slice(0, 300);
    if (title.length < 3) return { ok: false, error: 'Escribe qué pasó (al menos 3 letras).' };
    let accountId: string | null = null;
    if (input?.accountId) {
      const acc = await getAccount(user.tenantId, String(input.accountId));
      if (!acc) return { ok: false, error: 'Esa cuenta no existe.' };
      accountId = acc.id;
    }
    if (!accountId && kind !== 'plataforma' && kind !== 'festivo') return { ok: false, error: 'Los cierres y lo del negocio del cliente van en una cuenta.' };
    await ds.insertEvent({ tenantId: user.tenantId, accountId, kind, day, endDay, title, measuredForLeads: kind === 'plataforma' ? Boolean(input?.measuredForLeads) : false, createdBy: user.id });
    refresh();
    return { ok: true, message: 'Apuntado: el diagnóstico lo tendrá en cuenta desde la próxima pasada.' };
  } catch (e) {
    return fail(e, 'No se pudo apuntar');
  }
}

export async function removeAdsDiagEventAction(id: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    if (!(await ds.deleteEvent(user.tenantId, String(id ?? ''), (await checkPermission('admin')).ok))) return { ok: false, error: 'Esa entrada ya no existe.' };
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo quitar');
  }
}

/** Interruptor del hallazgo 13 (admin): encendido, el diagnóstico pasa de la sombra a Hoy como hallazgo normal. */
export async function setAdsDiagnosisEnabledAction(on: boolean): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    const row = await getSettingsRow(user.tenantId);
    if (!row || row.authMode === 'none') return { ok: false, error: 'Conecta antes Google Ads.' };
    await setDiagnosisEnabled(user.tenantId, Boolean(on), who(user));
    refresh();
    return { ok: true, message: on ? 'Encendido: desde la próxima pasada, las caídas con su porqué salen en Hoy como hallazgo 13.' : 'Apagado: vuelve a la sombra y los hallazgos 13 abiertos se cierran.' };
  } catch (e) {
    return fail(e, 'No se pudo cambiar el interruptor');
  }
}

/** «Diagnosticar ahora» (admin): rehace el de hoy de todas las cuentas y la calibración (sin llamadas a Google salvo la curva semanal). */
export async function runAdsDiagnosisNowAction(): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    const r = await runDiagnosis(user.tenantId, { force: true, calibrate: true });
    refresh();
    if (r.skipped) return { ok: false, error: r.skipped };
    return { ok: true, message: `${r.accounts} cuenta${r.accounts === 1 ? '' : 's'} diagnosticada${r.accounts === 1 ? '' : 's'}: ${r.wouldAlert} habría${r.wouldAlert === 1 ? '' : 'n'} avisado${r.findings ? `; ${r.findings} en Hoy` : ''}.` };
  } catch (e) {
    return fail(e, 'No se pudo diagnosticar');
  }
}

/** Aplica el umbral que propone la calibración (admin, APR-07: lo aprueba una persona; nunca es automático). */
export async function applyAdsDiagCalibrationAction(): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    const row = await getSettingsRow(user.tenantId);
    const p = diagnosisState(row).calibration?.proposal;
    if (!p) return { ok: false, error: 'No hay ninguna propuesta de umbral pendiente.' };
    await saveAlertSettings(user.tenantId, { thresholds: { diagAlfa: p.alfa, diagZ: p.z } }, who(user));
    refresh();
    return { ok: true, message: `Umbral aplicado: α = ${p.alfa} y z = ${p.z}. La próxima calibración lo tomará como el actual.` };
  } catch (e) {
    return fail(e, 'No se pudo aplicar el umbral');
  }
}

/** El archivo aporta contadores, nunca permisos ni la cuenta de destino. */
export async function saveAdsEvidenceAction(accountId: string, raw: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    const acc = await getAccount(user.tenantId, accountId);
    const settings = await getSettingsRow(user.tenantId);
    if (!acc?.tracked || !settings || settings.authMode === 'none' || acc.simulated !== (settings.authMode === 'sim'))
      return {ok:false, error:'Cuenta no disponible en este modo.'};
    const today = zonedParts(new Date(), acc.timeZone || 'Europe/Madrid').date;
    const packet = readPacket(raw, acc.id, acc.simulated, today);
    if (!packet) return {ok:false, error:'Comprueba cuenta, modo, formato y fecha de los últimos siete días.'};
    const {day, evidence} = packet;
    const hit = checkEvidence(evidence);
    await ds.insertEvent({tenantId:user.tenantId, accountId:acc.id, day, kind:'otro', evidence,
      title: hit?.title ?? 'Contraste sin indicios suficientes', createdBy:user.id});
    refresh();
    return {ok:true, message:'Guardado para el próximo diagnóstico. Puedes quitarlo del calendario.'};
  } catch (e) {
    return fail(e, 'No se pudo guardar el contraste');
  }
}
