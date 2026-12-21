// Módulo Google Ads · D1 · R9: qué hallazgos vivos dejan de tener sentido cuando la cuenta es de tipo «tienda» (una tienda
// no tiene formulario). Puro (sin base de datos ni red). Solo dos casos inequívocos, y cualquier dato que falte o no
// encaje deja el hallazgo como está (falla cerrado):
//   1. landing_caida con causeKey `formulario:<accountId>:…` y evidence.data.branch 'sin_formulario' o 'destino'.
//   2. medicion_rota con causeKey `medicion:<accountId>:…`, evidence.data.branch 'cero', evidence.data.level 'sospecha'
//      y evidence.data.secondSignals no vacío con SOLO señales de formulario ('formulario_cambiado', 'prueba_formulario').
// Nunca: páginas caídas, etiquetas, CRM, señales mixtas, lead_no_llega (usa el cero real del CRM) ni datos malformados.

export const FORM_NOT_APPLICABLE_REASON = 'no_aplica_por_tipo';

const FORM_ONLY_SIGNALS: ReadonlySet<string> = new Set(['formulario_cambiado', 'prueba_formulario']);
const LANDING_FORM_BRANCHES: ReadonlySet<string> = new Set(['sin_formulario', 'destino']);

export type FormFindingLike = { kind: unknown; causeKey: unknown; evidence: unknown };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** ¿Este hallazgo trata SOLO del formulario físico (y por tanto no aplica en una tienda)? */
export function isFormOnlyFinding(f: FormFindingLike, accountId: string): boolean {
  if (typeof accountId !== 'string' || !accountId) return false;
  if (typeof f.causeKey !== 'string' || !isRecord(f.evidence)) return false;
  const data = f.evidence.data;
  if (!isRecord(data)) return false;
  if (f.kind === 'landing_caida') {
    return f.causeKey.startsWith(`formulario:${accountId}:`) && typeof data.branch === 'string' && LANDING_FORM_BRANCHES.has(data.branch);
  }
  if (f.kind === 'medicion_rota') {
    if (!f.causeKey.startsWith(`medicion:${accountId}:`)) return false;
    if (data.branch !== 'cero' || data.level !== 'sospecha') return false;
    const signals = data.secondSignals;
    return Array.isArray(signals) && signals.length > 0 && signals.every((s) => typeof s === 'string' && FORM_ONLY_SIGNALS.has(s));
  }
  return false;
}

/** La evidencia original intacta, con el motivo de la resolución por tipo en un campo aparte. */
export function withNotApplicableEvidence(evidence: unknown, now: Date): Record<string, unknown> {
  const base = isRecord(evidence) ? evidence : {};
  return { ...base, notApplicable: { reason: FORM_NOT_APPLICABLE_REASON, accountType: 'tienda', at: now.toISOString() } };
}

// --- Adaptación de la presentación al tipo «tienda» (avisos que siguen vivos: CRM y medición mixta) ---------------------
//
// No cierra nada ni crea evidencia nueva: quita solo lo que atribuye el problema a un formulario físico y guarda la copia
// íntegra anterior (título y evidencia, sin su propio historial) en `evidence.accountTypeHistory`. Idempotente: tras
// adaptarse ya no quedan rama ni señales de formulario y devuelve null. Datos malformados u otra cuenta: null.

export const ACCOUNT_TYPE_ADAPTATION_REASON = 'adaptado_por_tipo';

export type PresentableFinding = FormFindingLike & { title: string };

const LEAD_FORM_BRANCHES: ReadonlySet<string> = new Set(['formulario', 'entrega']);
const CRM_ZERO_FORM_LINE = 'El CRM tampoco recibió ningún lead en esos días: puede ser el formulario o la entrega (hallazgo 5).';
const CRM_ZERO_NEUTRAL_LINE = 'El CRM tampoco recibió ningún lead en esos días.';
const CRM_RECOMMENDATION = 'Revisa la conexión con el CRM (integración o webhook) y el correo de avisos (spam) antes de tocar las campañas.';

const stringLines = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null);
/** Línea de measurementSignals que atribuye la medición rota al formulario físico (MED-16 / MED-18). */
const isPhysicalFormLine = (l: string): boolean =>
  (l.startsWith('El formulario de ') && l.includes('(MED-16)')) || (l.startsWith('La prueba sin envío falla') && l.includes('(MED-18)'));

function withHistory(f: PresentableFinding, evidence: Record<string, unknown>, now: Date): Record<string, unknown> {
  const original = f.evidence as Record<string, unknown>;
  const { accountTypeHistory: prev, ...snapshot } = original;
  const history = Array.isArray(prev) ? prev : [];
  return {
    ...evidence,
    accountTypeHistory: [...history, { at: now.toISOString(), accountType: 'tienda', reason: ACCOUNT_TYPE_ADAPTATION_REASON, title: f.title, evidence: snapshot }]
  };
}

/**
 * D1 · R9: presentación de un aviso vivo adaptada a una tienda, o null si no hay nada que adaptar.
 * - lead_no_llega `entrega:<id>:latido` con rama formulario/entrega: título neutro de CRM, líneas de datos originales
 *   («Ningún lead…», «Lo normal…») más una recomendación de integración/CRM; `data` íntegro con `branch: 'crm'`.
 *   La conciliación (`entrega:<id>:google`) no se toca.
 * - medicion_rota no exclusiva de formulario con señales de formulario: se retiran esas señales y sus líneas conocidas;
 *   la del CRM a cero que sugiere el formulario pasa a neutra. Título, nivel, CRM, etiquetas y demás líneas se conservan.
 */
export function storeFindingPresentation(f: PresentableFinding, accountId: string, now: Date): { title: string; evidence: Record<string, unknown> } | null {
  if (typeof accountId !== 'string' || !accountId || typeof f.title !== 'string') return null;
  if (typeof f.causeKey !== 'string' || !isRecord(f.evidence)) return null;
  const data = f.evidence.data;
  const lines = stringLines(f.evidence.lines);
  if (!isRecord(data) || !lines) return null;

  if (f.kind === 'lead_no_llega') {
    if (f.causeKey !== `entrega:${accountId}:latido`) return null;
    if (typeof data.branch !== 'string' || !LEAD_FORM_BRANCHES.has(data.branch)) return null;
    if (typeof data.runFrom !== 'string' || typeof data.run !== 'number' || !Number.isFinite(data.run)) return null;
    const kept = lines.filter((l) => l.startsWith('Ningún lead') || l.startsWith('Lo normal'));
    const title = `El CRM no recibe ningún lead desde el ${data.runFrom} (${data.run} días seguidos)`.slice(0, 300);
    return { title, evidence: withHistory(f, { ...f.evidence, lines: [...kept, CRM_RECOMMENDATION], data: { ...data, branch: 'crm' } }, now) };
  }

  if (f.kind === 'medicion_rota') {
    if (!f.causeKey.startsWith(`medicion:${accountId}:`)) return null;
    if (isFormOnlyFinding(f, accountId)) return null; // se resuelve con el otro helper, no se transforma
    const signals = data.secondSignals;
    if (!Array.isArray(signals) || !signals.every((s) => typeof s === 'string')) return null;
    // También sin señales de formulario si quedan sus líneas (p. ej. una alarma sin segunda señal). Idempotente: sin
    // señales ni líneas de formulario no hay nada que adaptar.
    const formSignal = signals.some((s) => FORM_ONLY_SIGNALS.has(s));
    const formLine = lines.some((l) => isPhysicalFormLine(l) || l === CRM_ZERO_FORM_LINE);
    if (!formSignal && !formLine) return null;
    const nextLines = lines.filter((l) => !isPhysicalFormLine(l)).map((l) => (l === CRM_ZERO_FORM_LINE ? CRM_ZERO_NEUTRAL_LINE : l));
    return {
      title: f.title,
      evidence: withHistory(f, { ...f.evidence, lines: nextLines, data: { ...data, secondSignals: signals.filter((s) => !FORM_ONLY_SIGNALS.has(s)) } }, now)
    };
  }
  return null;
}
