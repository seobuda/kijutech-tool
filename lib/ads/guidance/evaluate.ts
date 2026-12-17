// Google Ads · la guía del manual cruzada con la revisión de Planificación (ADS-17-GUIA). Para cada técnica dice si la
// revisión vigente trae evidencia (y si hay algo que mirar), si la regla está apagada por volumen, si no hay elemento o si
// la técnica vive en otro panel o fuera de la herramienta. Solo lee los elementos que ya recibe la pantalla: no añade datos
// al navegador ni consulta nada. Puro y determinista.
import { BLOCK_LABEL, CADENCE_LABEL, STATE_LABEL, TECHNIQUES, type GuideBlock, type GuideCadence, type GuideState, type Technique } from '@/lib/ads/guidance/catalog';
import { TARGET_LABEL, isAccountId, targetHref } from '@/lib/ads/guidance/links';
import { PLAN_VISTA_SECTIONS, planHref, type PlanVista } from '@/lib/ads/vistas';

/** Lo mínimo de un elemento de la revisión (estructural: vale `PlanItemView`). */
export type GuideItem = {
  id: string;
  capability: string;
  section: string;
  status: string;
  kind: string;
  title: string;
  response: string | null;
  appliedAt: string | null;
};

/**
 * Estado de la técnica en esta cuenta:
 * - `mirar`: un elemento de su regla está mal y sin responder.
 * - `revisado`: la revisión la evaluó (bien, información, ya respondido o aplicado).
 * - `sin_comprobar`: la regla salió sin datos suficientes.
 * - `apagada`: la regla está apagada por volumen en esta cuenta.
 * - `sin_elemento`: hay regla, pero esta revisión no trajo elemento suyo.
 * - `sin_revision`: hay regla, pero la cuenta aún no tiene revisión.
 * - `otro_panel`: la evidencia está en otra pantalla (Hoy, Resumen, Términos, Leads…).
 * - `manual`: la herramienta no lo hace; se sigue a mano.
 */
export type GuideStatus = 'mirar' | 'revisado' | 'sin_comprobar' | 'apagada' | 'sin_elemento' | 'sin_revision' | 'otro_panel' | 'manual';

export const GUIDE_STATUS_LABEL: Record<GuideStatus, string> = {
  mirar: 'a mirar',
  revisado: 'revisada',
  sin_comprobar: 'sin comprobar',
  apagada: 'apagada por volumen',
  sin_elemento: 'sin elemento',
  sin_revision: 'sin revisión',
  otro_panel: 'en otro panel',
  manual: 'a mano'
};

export type GuideEvidence = { itemId: string; title: string; status: string; href: string | null };
export type GuideLink = { label: string; href: string };

export type GuideRow = {
  id: string;
  name: string;
  block: GuideBlock;
  blockLabel: string;
  state: GuideState;
  stateLabel: string;
  risk: string;
  cadence: GuideCadence;
  cadenceLabel: string;
  status: GuideStatus;
  statusLabel: string;
  /** Elementos que mirar (mal y sin responder). */
  pending: number;
  evidence: GuideEvidence[];
  links: GuideLink[];
  audit: readonly string[];
  steps: readonly string[];
  check: string;
  rollback: string;
  manual: string | null;
  prep: string;
};

export const EVIDENCE_MAX = 3;

const isOpen = (i: GuideItem) => i.status === 'mal' && !i.response && !i.appliedAt;

function vistaOf(section: string): PlanVista | null {
  for (const [vista, secs] of Object.entries(PLAN_VISTA_SECTIONS) as [PlanVista, readonly string[]][]) if (secs.includes(section)) return vista;
  return null;
}

/** Enlace al bloque de la sección donde vive el elemento (el ancla `sec-…` existe siempre; la fila puede estar plegada). */
function evidenceHref(accountId: string, section: string): string | null {
  const vista = vistaOf(section);
  if (!vista || !isAccountId(accountId)) return null;
  return `${planHref(accountId, vista)}#sec-${section}`;
}

function statusFor(t: Technique, items: GuideItem[], hasReview: boolean): GuideStatus {
  const byHand = t.state === 'manual' || t.state === 'falta';
  if (!t.caps.length) return byHand ? 'manual' : 'otro_panel';
  if (!hasReview) return byHand ? 'manual' : 'sin_revision';
  if (!items.length) return byHand ? 'manual' : 'sin_elemento';
  if (items.some(isOpen)) return 'mirar';
  if (items.every((i) => i.status === 'apagada')) return 'apagada';
  if (items.every((i) => i.status === 'no_comprobado' || i.status === 'apagada')) return 'sin_comprobar';
  return 'revisado';
}

/** Texto plano para copiar: la preparación manual de la técnica. Sin nombres de cliente, campañas ni cifras. */
export function prepText(t: Technique): string {
  const lines = [
    `${t.id} · ${t.name}`,
    `Riesgo: ${t.risk} · Cadencia: ${CADENCE_LABEL[t.cadence]} · Estado en la herramienta: ${STATE_LABEL[t.state]}`,
    '',
    'Pasos:',
    ...t.steps.map((s, k) => `[ ] ${k + 1}. ${s}`),
    '',
    `Comprobar: ${t.check}`,
    `Vuelta atrás: ${t.rollback}`
  ];
  if (t.manual) lines.push(`Fuera de la herramienta: ${t.manual}`);
  lines.push('Fecha: ____ · Responsable: ____ · Próxima revisión: ____', 'Nada de esto se aplica solo: cada cambio se hace a mano en Google Ads.');
  return lines.join('\n');
}

/**
 * Las 54 técnicas cruzadas con los elementos de la revisión vigente. `items` deben ser los de esta cuenta (los da
 * `planView(tenantId, accountId)`); los elementos de una capacidad desconocida se ignoran.
 */
export function buildGuidance(input: { accountId: string; hasReview: boolean; items: readonly GuideItem[] }): GuideRow[] {
  const byCap = new Map<string, GuideItem[]>();
  for (const i of input.items ?? []) {
    if (!i || typeof i.capability !== 'string' || typeof i.id !== 'string') continue;
    const list = byCap.get(i.capability) ?? [];
    list.push(i);
    byCap.set(i.capability, list);
  }
  return TECHNIQUES.map((t) => {
    const items = t.caps.flatMap((c) => byCap.get(c) ?? []);
    const status = statusFor(t, items, input.hasReview);
    const ordered = [...items.filter(isOpen), ...items.filter((i) => !isOpen(i))];
    const links = t.go.flatMap((g) => {
      const href = targetHref(g, input.accountId);
      return href ? [{ label: TARGET_LABEL[g], href }] : [];
    });
    return {
      id: t.id,
      name: t.name,
      block: t.block,
      blockLabel: BLOCK_LABEL[t.block],
      state: t.state,
      stateLabel: STATE_LABEL[t.state],
      risk: t.risk,
      cadence: t.cadence,
      cadenceLabel: CADENCE_LABEL[t.cadence],
      status,
      statusLabel: GUIDE_STATUS_LABEL[status],
      pending: items.filter(isOpen).length,
      evidence: ordered.slice(0, EVIDENCE_MAX).map((i) => ({ itemId: i.id, title: i.title, status: i.status, href: evidenceHref(input.accountId, i.section) })),
      links,
      audit: t.audit,
      steps: t.steps,
      check: t.check,
      rollback: t.rollback,
      manual: t.manual ?? null,
      prep: prepText(t)
    };
  });
}

/** Filtros de la lista: todas, con algo que mirar, con evidencia de la revisión, o a mano / en otro panel. */
export type GuideFilter = 'todas' | 'mirar' | 'evidencia' | 'manual';
export const GUIDE_FILTER_LABEL: Record<GuideFilter, string> = { todas: 'Todas', mirar: 'A mirar', evidencia: 'Con evidencia', manual: 'A mano o en otro panel' };

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function filterGuidance(rows: readonly GuideRow[], f: { filter?: GuideFilter; block?: GuideBlock | ''; q?: string }): GuideRow[] {
  const q = fold((f.q ?? '').trim()).slice(0, 80);
  return rows.filter((r) => {
    if (f.block && r.block !== f.block) return false;
    if (f.filter === 'mirar' && r.status !== 'mirar') return false;
    if (f.filter === 'evidencia' && r.evidence.length === 0) return false;
    if (f.filter === 'manual' && r.status !== 'manual' && r.status !== 'otro_panel' && !r.manual) return false;
    if (q && !fold(`${r.id} ${r.name} ${r.blockLabel}`).includes(q)) return false;
    return true;
  });
}

/** Recuento para el resumen plegado. */
export function guidanceCounts(rows: readonly GuideRow[]): { total: number; mirar: number; conEvidencia: number; manual: number } {
  return {
    total: rows.length,
    mirar: rows.filter((r) => r.status === 'mirar').length,
    conEvidencia: rows.filter((r) => r.evidence.length > 0).length,
    manual: rows.filter((r) => r.status === 'manual' || r.status === 'otro_panel').length
  };
}
