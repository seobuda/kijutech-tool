import 'server-only';
// Módulo Google Ads · rediseño E9a (2 dic 2026; docs/ads/REDISENO-ADS.md §10.3): monta el paquete del experto para UNA
// cuenta. La cuenta la decide quien llama (la página abierta, con su empresa y permiso ya comprobados); el modelo nunca la
// elige ni ve otra. Lee lo mismo que las pantallas (sin consultas propias ni llamadas a Google).
import { getAccount } from '@/lib/ads/store';
import { liveFindings } from '@/lib/ads/findings-store';
import { FINDING_GUIDE } from '@/lib/ads/finding-guide';
import type { FindingKind } from '@/lib/ads/finding-rules';
import { perfView } from '@/lib/ads/perf-views';
import { termBatchView } from '@/lib/ads/term-views';
import { whyData } from '@/lib/ads/why-data';
import type { ExpertPackage } from '@/lib/ads/expert-package';
import type { ExpertContext, ExpertViewKey } from '@/lib/ads/expert-questions';
import { findingsExpertPackage, perfExpertPackage, termsExpertPackage, whyExpertPackage, type ExpertMeta } from '@/lib/ads/expert-select';

const PERF_LEVEL: Partial<Record<ExpertViewKey, 'campanas' | 'grupos' | 'palabras' | 'anuncios'>> = {
  campanas: 'campanas',
  cuota_perdida: 'campanas',
  kw_sin_convertir: 'palabras',
  kw_cpl_alto: 'palabras',
  calidad_baja: 'palabras',
  grupos_peores: 'grupos',
  anuncios_flojos: 'anuncios'
};

/** El paquete de una vista para una cuenta, o null si la cuenta no es de esta empresa. */
export async function buildExpertPackage(tenantId: string, accountId: string, view: ExpertViewKey, ctx: ExpertContext, now: Date = new Date()): Promise<ExpertPackage | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const meta: ExpertMeta = { accountName: acc.name ?? 'Cuenta sin nombre', accountId: acc.id, currency: acc.currency ?? null };
  const accountHref = `/dashboard/ads/cuentas/${acc.id}`;

  if (view === 'why_conversiones' || view === 'why_cpl') {
    const metric = view === 'why_cpl' ? 'cpl' : 'conversiones';
    return whyExpertPackage(metric, await whyData(tenantId, acc.id, metric, ctx.days, now), meta);
  }
  if (view === 'pendientes') {
    const rows = await liveFindings(tenantId, acc.id);
    const findings = rows.map((f) => ({ kind: f.kind, severity: f.severity, title: f.title, status: f.status, firstSeenAt: f.firstSeenAt, guide: FINDING_GUIDE[f.kind as FindingKind] ?? null }));
    return findingsExpertPackage(findings, meta, accountHref);
  }
  if (view === 'terminos') {
    const tv = await termBatchView(tenantId, acc.id);
    const proposals = (tv?.groups ?? []).flatMap((g) => g.proposals.map((p) => ({ text: p.text, motive: p.motive, motiveLabel: g.label, cost: p.cost, clicks: p.clicks, conversions: p.conversions, decision: p.decision, reason: p.reason, campaignName: p.campaignName })));
    return termsExpertPackage(tv?.batch ?? null, proposals, meta, acc.currency ?? null, `${accountHref}/terminos`);
  }
  const level = view === 'fila' ? (ctx.row?.level ?? 'campanas') : (PERF_LEVEL[view] ?? 'campanas');
  const pv = await perfView(tenantId, acc.id, { level, days: ctx.days }, now);
  if (!pv) return null;
  return perfExpertPackage(view, pv, meta, ctx);
}
