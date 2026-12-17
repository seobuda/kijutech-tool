// Google Ads · acuerdo de objetivos (U20, tanda 6): qué campos obligatorios faltan, para pintarlos en rojo y decirlo en una
// frase antes de «Pactar y activar». Puro (sin importaciones de servidor): lo usa el formulario del navegador. El servidor
// sigue validando con `agreementProblem` y `agreementCpl` (lib/ads/revision-rules.ts): esto solo ayuda a encontrar el campo.
import type { AgreementForm } from '@/lib/ads/revision-rules';

const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const pctOk = (v: number | null | undefined) => finite(v) && v > 0 && v <= 1;

/** Claves de los campos que faltan o no valen (p. ej. «budgetUsual», «svc.0.ticket», «reason»), con su nombre para la frase. */
export function missingAgreementFields(f: AgreementForm, opts: { needsReason: boolean; reason: string }): Map<string, string> {
  const out = new Map<string, string>();
  f.services.forEach((s, i) => {
    const who = s.name.trim() ? `«${s.name.trim()}»` : `el servicio ${i + 1}`;
    if (!s.name.trim()) out.set(`svc.${i}.name`, `nombre del servicio ${i + 1}`);
    if (!finite(s.ticket) || s.ticket <= 0) out.set(`svc.${i}.ticket`, `ticket medio de ${who}`);
    if (!pctOk(s.margin)) out.set(`svc.${i}.margin`, `margen de ${who}`);
    if (!pctOk(s.closeRate)) out.set(`svc.${i}.closeRate`, `tasa de cierre de ${who}`);
  });
  if (!pctOk(f.investShare)) out.set('investShare', '% del margen que se invierte');
  if (!finite(f.budgetUsual) || f.budgetUsual <= 0) out.set('budgetUsual', 'presupuesto habitual al mes');
  if (!f.agreedWith.trim()) out.set('agreedWith', 'con quién se pactó');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.agreedOn)) out.set('agreedOn', 'fecha del acuerdo');
  if (opts.needsReason && opts.reason.trim().length < 3) out.set('reason', 'por qué cambia el acuerdo');
  return out;
}

/** «Faltan: a, b y c.» (o null si no falta nada). */
export function missingSentence(m: Map<string, string>): string | null {
  const xs = [...m.values()];
  if (!xs.length) return null;
  const list = xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
  return `Falta${xs.length === 1 ? '' : 'n'}: ${list}. Están marcados en rojo.`;
}

/** ADS-17-PLAN: grupos plegables del formulario, en su orden. */
export const AGREEMENT_GROUPS = ['compra', 'economia', 'inversion', 'calendario', 'reglas', 'pacto'] as const;
export type AgreementGroup = (typeof AGREEMENT_GROUPS)[number];

/** Grupo al que pertenece un campo de `missingAgreementFields` (para abrirlo y marcarlo si falta algo). */
export function groupOfField(key: string): AgreementGroup {
  if (key.startsWith('svc.')) return 'economia';
  if (key === 'investShare' || key === 'budgetUsual') return 'inversion';
  return 'pacto';
}

/** Grupos con algún campo que falta. */
export const groupsWithMissing = (m: Map<string, string>): Set<AgreementGroup> => new Set([...m.keys()].map(groupOfField));

/** Borrador guardado en este navegador (por cuenta). */
export type AgreementDraft = { at: string; form: AgreementForm; reason: string };
export const draftKey = (accountId: string) => `kiju-ads-acuerdo-borrador:${accountId}`;

/** Lee el borrador; con algo roto o de otra forma, null (nunca rompe el formulario). */
export function parseDraft(raw: string | null): AgreementDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<AgreementDraft>;
    if (typeof d?.at !== 'string' || !d.form || typeof d.form !== 'object' || !Array.isArray((d.form as AgreementForm).services) || !Array.isArray((d.form as AgreementForm).calendar)) return null;
    return { at: d.at, form: d.form as AgreementForm, reason: typeof d.reason === 'string' ? d.reason : '' };
  } catch {
    return null;
  }
}
