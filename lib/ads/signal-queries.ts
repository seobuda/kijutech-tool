// Módulo Google Ads · consultas GAQL del paso 5 (diseño §15.2) y su traducción (puro). Solo lectura.
//
// Aisladas como las de la auditoría: las dos usan recursos SIN PROBAR contra la v26 (investigación 3.C y MED-13). Si
// Google rechaza una, solo esa parte queda «no comprobada» con su error literal; nada más se para.
//  - `call_view` (detalle de llamadas de los anuncios con número de Google): estado, duración, hora de inicio y campaña.
//    NUNCA se piden el prefijo ni el país de quien llama: no hacen falta para medir (RGPD).
//  - `lead_form_submission_data` (formularios de Google): solo la fecha y la campaña de cada envío. NUNCA los campos del
//    formulario (nombre, teléfono, correo): se cuenta, no se lee.
import { idFromResource, num } from '@/lib/ads/rules';
import { sigq, type AdsQuery, type ApiRow } from '@/lib/ads/queries';
import type { CallRowIn } from '@/lib/ads/signal-rules';

const assertDateTime = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)) throw new Error(`Fecha y hora no válida para GAQL: ${v}`);
  return v;
};

export const SQ = {
  /** [no verificado en v26] Llamadas desde `from` (hora local de la cuenta, «AAAA-MM-DD hh:mm:ss»). */
  calls: (from: string, to: string): AdsQuery =>
    sigq(
      'signal_calls',
      `SELECT call_view.call_status, call_view.call_duration_seconds, call_view.start_call_date_time, campaign.id
       FROM call_view WHERE call_view.start_call_date_time >= '${assertDateTime(from)}' AND call_view.start_call_date_time <= '${assertDateTime(to)}'`,
      { from, to }
    ),
  /** [no verificado en v26] Envíos de formularios de Google: solo fecha y campaña. */
  leadForms: (from: string, to: string): AdsQuery =>
    sigq(
      'signal_lead_forms',
      `SELECT lead_form_submission_data.submission_date_time, lead_form_submission_data.campaign
       FROM lead_form_submission_data WHERE lead_form_submission_data.submission_date_time >= '${assertDateTime(from)}' AND lead_form_submission_data.submission_date_time <= '${assertDateTime(to)}'`,
      { from, to }
    )
};

/** «2026-11-20 10:31:05» (hora local de la cuenta) → día y hora. */
function localDayHour(v: unknown): { day: string; hour: number } | null {
  const m = String(v ?? '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):/);
  return m ? { day: m[1], hour: Number(m[2]) } : null;
}

/** Llamadas agregadas por día, hora, campaña y estado. «Larga» = 60 s o más (el umbral por defecto de Google, MED-08). */
export function parseCalls(rows: ApiRow[]): CallRowIn[] {
  const agg = new Map<string, CallRowIn>();
  for (const r of rows) {
    const cv = (r.callView ?? {}) as Record<string, unknown>;
    const at = localDayHour(cv.startCallDateTime);
    if (!at) continue;
    const camp = (r.campaign ?? {}) as Record<string, unknown>;
    const campaignNativeId = camp.id ? String(camp.id) : null;
    // Solo RECEIVED y MISSED cuentan; UNKNOWN o UNSPECIFIED no son «perdidas» (revisor, 29 nov): fuera.
    const raw = String(cv.callStatus ?? '').toUpperCase();
    if (raw !== 'RECEIVED' && raw !== 'MISSED') continue;
    const status: CallRowIn['status'] = raw === 'RECEIVED' ? 'atendida' : 'perdida';
    const dur = num(cv.callDurationSeconds) ?? 0;
    const key = `${at.day}|${at.hour}|${campaignNativeId ?? ''}|${status}`;
    const cur = agg.get(key) ?? { day: at.day, hour: at.hour, campaignNativeId, status, n: 0, long: 0, durSum: 0 };
    cur.n++;
    if (status === 'atendida') {
      cur.durSum += dur;
      if (dur >= 60) cur.long++;
    }
    agg.set(key, cur);
  }
  return [...agg.values()].sort((a, b) => a.day.localeCompare(b.day) || a.hour - b.hour);
}

/** Envíos de formularios de Google por día y campaña. */
export function parseLeadForms(rows: ApiRow[]): { day: string; campaignNativeId: string | null; n: number }[] {
  const agg = new Map<string, { day: string; campaignNativeId: string | null; n: number }>();
  for (const r of rows) {
    const d = (r.leadFormSubmissionData ?? {}) as Record<string, unknown>;
    const at = localDayHour(d.submissionDateTime);
    if (!at) continue;
    const campaignNativeId = idFromResource(String(d.campaign ?? '')) ?? null;
    const key = `${at.day}|${campaignNativeId ?? ''}`;
    const cur = agg.get(key) ?? { day: at.day, campaignNativeId, n: 0 };
    cur.n++;
    agg.set(key, cur);
  }
  return [...agg.values()].sort((a, b) => a.day.localeCompare(b.day));
}
