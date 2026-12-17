// Google Ads · Recorrido de la medición: lo detectado frente a lo probado (ADS-17-TAGS). PURO y apto para el navegador.
//  - «Detectado»: lo que dice un control actual de la auditoría (configuración leída por la herramienta, no un disparo).
//  - «Probado»: lo que el gestor vio a mano con Tag Assistant y apunta aquí, sin datos personales.
//  - «Sin comprobar»: ni lo uno ni lo otro. Nunca se convierte en «bien».
// La evidencia manual no se guarda ni se envía: vive en la pantalla y se puede copiar ya limpia.
import { isTraceStage, TRACE_STAGE_LABEL, TRACE_STAGE_TECHNIQUE, TRACE_STAGES, type TraceStage } from '@/lib/ads/trace/model';
import type { SimResult } from '@/lib/ads/trace/simulate';

/** T04 es trimestral: una prueba a mano de más de 90 días ya no cuenta como probada. */
export const TRACE_EVIDENCE_MAX_DAYS = 90;
export const TRACE_NOTE_MAX = 200;
export const TRACE_FIRES_MAX = 9;

/** Controles actuales de la auditoría que informan una etapa. Se amplía aquí, con su motivo. */
export const TRACE_CONTROL_STAGE: Record<string, TraceStage> = {
  // `conversiones` (EST-01): acciones de conversión de entrada configuradas y activas. Es configuración, no disparo.
  conversiones: 'conversion_ads'
};

export type TraceSignal = { accountId: string; stage: TraceStage; ok: boolean | null; source: string; checkedAt: string | null };
/** Lo mínimo de un elemento de la auditoría (encaja con AuditItemView sin importar el módulo de servidor). */
export type TraceAuditItem = { control: string; status: 'bien' | 'mal' | 'no_comprobado'; title: string; checkedAt: string; uncheckedReason?: string | null; reason?: string | null };

export type ManualResult = 'visto' | 'no_visto' | 'no_aplica';
export const MANUAL_RESULTS: ManualResult[] = ['visto', 'no_visto', 'no_aplica'];
export const MANUAL_RESULT_LABEL: Record<ManualResult, string> = { visto: 'Visto', no_visto: 'No visto', no_aplica: 'No aplica' };
export type ManualEvidence = { stage: TraceStage; result: ManualResult; fires: number | null; note: string; checkedOn: string };

export type StageState = 'probado' | 'detectado' | 'sin_comprobar';
export const STAGE_STATE_LABEL: Record<StageState, string> = { probado: 'probado a mano', detectado: 'detectado', sin_comprobar: 'sin comprobar' };
export type StageStatus = { stage: TraceStage; label: string; technique: string; state: StageState; ok: boolean | null; detail: string; conflict: boolean; stale: boolean };

// --- Limpieza de la nota: sin datos personales, identificadores ni secretos -------------------------------------------

const REDACTIONS: { what: string; re: RegExp; to: string }[] = [
  { what: 'parámetros de URL', re: /(https?:\/\/[^\s?#]+)[?#]\S*/gi, to: '$1' },
  { what: 'identificador de clic', re: /\b(gclid|gbraid|wbraid|fbclid|msclkid|_gl|client_id|cid)\s*[=:]\s*[\w.\-~%]+/gi, to: '$1=[quitado]' },
  { what: 'correo', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, to: '[correo quitado]' },
  { what: 'IP', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, to: '[IP quitada]' },
  { what: 'documento', re: /\b(?:\d{8}|[XYZ]\d{7})[A-Z]\b/gi, to: '[documento quitado]' },
  { what: 'teléfono', re: /\+?\d(?:[\s().-]?\d){8,}/g, to: '[teléfono quitado]' },
  { what: 'identificador largo', re: /\b[\w-]{24,}\b/g, to: '[identificador quitado]' }
];

export function sanitizeEvidenceNote(raw: unknown): { text: string; removed: string[] } {
  let text = typeof raw === 'string' ? raw : '';
  text = text.replace(/[\u0000-\u001f\u007f]+/g, ' ');
  const removed: string[] = [];
  for (const r of REDACTIONS) {
    const next = text.replace(r.re, r.to);
    if (next !== text) removed.push(r.what);
    text = next;
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > TRACE_NOTE_MAX) text = `${text.slice(0, TRACE_NOTE_MAX - 1)}…`;
  return { text, removed };
}

// --- Fechas -------------------------------------------------------------------------------------------------------

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
function dayNumber(iso: string): number | null {
  if (!ISO_DAY.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
  return Math.round(t / 86_400_000);
}
export function evidenceAgeDays(checkedOn: string, today: string): number | null {
  const a = dayNumber(checkedOn);
  const b = dayNumber(today);
  return a === null || b === null ? null : b - a;
}

// --- Evidencia manual ----------------------------------------------------------------------------------------------

export function validateManualEvidence(raw: unknown, today: string): { ok: true; evidence: ManualEvidence; removed: string[] } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Evidencia vacía.' };
  const o = raw as Record<string, unknown>;
  if (!isTraceStage(o.stage)) return { ok: false, error: 'Etapa desconocida.' };
  if (typeof o.result !== 'string' || !(MANUAL_RESULTS as string[]).includes(o.result)) return { ok: false, error: 'Elige qué viste.' };
  const result = o.result as ManualResult;
  if (typeof o.checkedOn !== 'string') return { ok: false, error: 'Falta la fecha de la prueba.' };
  const age = evidenceAgeDays(o.checkedOn, today);
  if (age === null) return { ok: false, error: 'Fecha no válida.' };
  if (age < 0) return { ok: false, error: 'La fecha no puede ser futura.' };
  let fires: number | null = null;
  if (o.fires !== undefined && o.fires !== null && o.fires !== '') {
    if (o.stage !== 'conversion_ads') return { ok: false, error: 'Los disparos solo se apuntan en la conversión.' };
    const n = typeof o.fires === 'string' ? Number(o.fires) : o.fires;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > TRACE_FIRES_MAX) return { ok: false, error: `Disparos: un número de 0 a ${TRACE_FIRES_MAX}.` };
    fires = n;
  }
  if (result === 'visto' && fires === 0) return { ok: false, error: '«Visto» con 0 disparos no cuadra.' };
  if (result === 'no_visto' && fires !== null && fires > 0) return { ok: false, error: '«No visto» con disparos no cuadra.' };
  const { text, removed } = sanitizeEvidenceNote(o.note);
  return { ok: true, evidence: { stage: o.stage, result, fires, note: text, checkedOn: o.checkedOn }, removed };
}

/** ¿La prueba a mano dice que la etapa funciona? `null` si no aplica. Dos disparos o más = duplicado = no funciona. */
export function manualOk(e: ManualEvidence): boolean | null {
  if (e.result === 'no_aplica') return null;
  if (e.result === 'no_visto') return false;
  return !(e.stage === 'conversion_ads' && e.fires !== null && e.fires > 1);
}

// --- Señales de los controles actuales ------------------------------------------------------------------------------

export function signalsFromAudit(accountId: string, items: readonly TraceAuditItem[]): TraceSignal[] {
  const out: TraceSignal[] = [];
  for (const i of items) {
    const stage = TRACE_CONTROL_STAGE[i.control];
    if (!stage) continue;
    out.push({
      accountId,
      stage,
      ok: i.status === 'bien' ? true : i.status === 'mal' ? false : null,
      source: i.status === 'no_comprobado' ? `Auditoría sin comprobar${i.uncheckedReason ? `: ${i.uncheckedReason}` : ''}` : `Auditoría: ${i.title}`,
      checkedAt: i.checkedAt
    });
  }
  return out;
}

// --- Estado por etapa -----------------------------------------------------------------------------------------------

export function traceStatus(input: { accountId: string; signals: readonly TraceSignal[]; manual: readonly ManualEvidence[]; today: string }): { stages: StageStatus[]; counts: Record<StageState, number>; conflicts: number; ignoredForeign: number } {
  const own = input.signals.filter((s) => s.accountId === input.accountId);
  const ignoredForeign = input.signals.length - own.length;
  const stages = TRACE_STAGES.map((stage): StageStatus => {
    const base = { stage, label: TRACE_STAGE_LABEL[stage], technique: TRACE_STAGE_TECHNIQUE[stage] };
    const sigs = own.filter((s) => s.stage === stage);
    const sig = [...sigs].reverse().find((s) => s.ok !== null) ?? null;
    const unchecked = sigs.find((s) => s.ok === null) ?? null;
    const man = [...input.manual].reverse().find((m) => m.stage === stage) ?? null;
    const age = man ? evidenceAgeDays(man.checkedOn, input.today) : null;
    const stale = !!man && (age === null || age > TRACE_EVIDENCE_MAX_DAYS);
    if (man && !stale) {
      const ok = manualOk(man);
      const conflict = !!sig && ok !== null && sig.ok !== ok;
      const fires = man.fires !== null ? ` · ${man.fires} disparo${man.fires === 1 ? '' : 's'}` : '';
      return { ...base, state: 'probado', ok, conflict, stale: false, detail: `Tag Assistant ${man.checkedOn}: ${MANUAL_RESULT_LABEL[man.result].toLowerCase()}${fires}${man.note ? ` · ${sanitizeEvidenceNote(man.note).text}` : ''}` };
    }
    if (sig) return { ...base, state: 'detectado', ok: sig.ok, conflict: false, stale, detail: `${sig.source}. Es configuración; no prueba que dispare.` };
    const why = stale ? `Prueba a mano de hace más de ${TRACE_EVIDENCE_MAX_DAYS} días.` : unchecked ? unchecked.source : 'Ningún control lo mira: hace falta Tag Assistant.';
    return { ...base, state: 'sin_comprobar', ok: null, conflict: false, stale, detail: why };
  });
  const counts: Record<StageState, number> = { probado: 0, detectado: 0, sin_comprobar: 0 };
  for (const s of stages) counts[s.state] += 1;
  return { stages, counts, conflicts: stages.filter((s) => s.conflict).length, ignoredForeign };
}

// --- Simulación frente a evidencia manual ---------------------------------------------------------------------------

/** Diferencias entre lo que espera el escenario simulado y lo que el gestor vio. Solo etapas con resultado claro. */
export function compareWithSimulation(sim: SimResult, manual: readonly ManualEvidence[], today: string): string[] {
  const out: string[] = [];
  for (const stage of TRACE_STAGES) {
    const man = [...manual].reverse().find((m) => m.stage === stage);
    if (!man) continue;
    const age = evidenceAgeDays(man.checkedOn, today);
    if (age === null || age > TRACE_EVIDENCE_MAX_DAYS) continue;
    const ok = manualOk(man);
    if (ok === null) continue;
    const step = sim.steps.find((s) => s.stage === stage)!;
    if (stage === 'conversion_ads' && man.fires !== null && sim.ads.kind === 'observada' && man.fires !== sim.ads.count) {
      out.push(`${TRACE_STAGE_LABEL[stage]}: la simulación espera ${sim.ads.count}; Tag Assistant vio ${man.fires}.`);
      continue;
    }
    if (step.outcome === 'ok' && !ok) out.push(`${TRACE_STAGE_LABEL[stage]}: la simulación lo da por bueno; a mano no.`);
    else if (step.outcome === 'roto' && ok) out.push(`${TRACE_STAGE_LABEL[stage]}: la simulación lo rompe; a mano funciona.`);
  }
  return out;
}

/** Texto para copiar en la tarea. Sin nombre de cliente ni de cuenta; la nota se limpia otra vez por si acaso. */
export function evidenceText(stages: readonly StageStatus[], manual: readonly ManualEvidence[]): string {
  const lines = ['Recorrido de la medición · evidencia a mano con Tag Assistant (sin datos personales)'];
  for (const s of stages) {
    const man = [...manual].reverse().find((m) => m.stage === s.stage);
    const head = `- ${s.label}: ${STAGE_STATE_LABEL[s.state]}${s.ok === true ? ' · bien' : s.ok === false ? ' · a corregir' : ''}${s.conflict ? ' · no coincide con lo detectado' : ''}`;
    lines.push(man ? `${head} · ${man.checkedOn} · ${MANUAL_RESULT_LABEL[man.result].toLowerCase()}${man.fires !== null ? ` (${man.fires})` : ''}${man.note ? ` · ${sanitizeEvidenceNote(man.note).text}` : ''}` : head);
  }
  return lines.join('\n');
}
