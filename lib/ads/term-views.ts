import 'server-only';

// Módulo Google Ads · datos de la pantalla «Lote de términos» (paso 4; diseño §14.8). Sin llamadas a Google: todo sale de
// lo guardado. Nada sensible al navegador (solo textos, cifras y fechas).
import * as store from '@/lib/ads/store';
import * as ts from '@/lib/ads/term-store';
import { editorCsv, pasteText, type OutputItem } from '@/lib/ads/term-rules';
import { isByHand, MOTIVE_INFO, TERM_MOTIVES, type TermMotive } from '@/lib/ads/term-labels';
import type { BatchSummary } from '@/lib/ads/terms';
import type { Calibration } from '@/lib/ads/term-stats';
import { adsDeepLink } from '@/lib/ads/links';
import { fragmentTable, type FragmentTable } from '@/lib/ads/term-fragments';

export type ProposalView = {
  id: string;
  kind: string;
  motive: TermMotive;
  risk: string;
  text: string;
  matchType: string;
  campaignName: string | null;
  cost: number;
  clicks: number;
  conversions: number;
  decision: string;
  decidedBy: string | null;
  decisionReason: string | null;
  appliedAt: string | null;
  appliedBy: string | null;
  /** Lote final: marcada «a mano, sin verificar» (el historial de cambios aún no la ha visto). */
  byHand: boolean;
  reviewOn: string | null;
  reason: string;
  terms: { term: string; cost: number; clicks: number; conv: number; reason: string; judge?: { reason: string; confidence: number } | null }[];
};

export type TermBatchView = {
  account: { id: string; name: string; customerIdLabel: string; simulated: boolean; currency: string | null; level: string | null };
  source: { lastOkAt: string | null; lastError: string | null; extraErrors: Record<string, string>; historyFrom: string | null; nextBatchOn: string | null; lastBatchAt: string | null };
  batch: { id: string; status: string; createdAt: string; periodFrom: string; periodTo: string; auto: boolean; summary: BatchSummary } | null;
  groups: { motive: TermMotive; label: string; hint: string; proposals: ProposalView[]; pending: number; cost: number }[];
  calibration: Calibration | null;
  output: { count: number; paste: string; csv: string };
  lists: { id: string; kind: string; value: string }[];
  googleAdsUrl: string;
  /** Lote 6A (G6): fragmentos de 1 y 2 palabras del periodo del lote (null sin lote). */
  fragments: (FragmentTable & { from: string; to: string }) | null;
  /** Lote 6A (U13): lo que se aplicaría con un clic, campaña por campaña (para la confirmación de «Aplicar»). */
  applyBreakdown: { campaign: string; count: number; texts: string[] }[];
};

const label = (id: string) => (id.length === 10 ? `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}` : id);

export async function termBatchView(tenantId: string, accountId: string): Promise<TermBatchView | null> {
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) return null;
  const level = acc.clientId ? ((await store.clientLevels(tenantId)).get(acc.clientId) ?? null) : null;
  const st = await ts.termAccount(tenantId, acc.id);
  const batch = (await ts.openBatch(tenantId, acc.id)) ?? (await ts.lastBatch(tenantId, acc.id));
  const props = batch ? await ts.batchProposals(tenantId, batch.id) : [];
  const views: ProposalView[] = props.map((p) => {
    const ev = (p.evidence ?? {}) as { reason?: string; terms?: ProposalView['terms']; campaignName?: string | null };
    return {
      id: p.id,
      kind: p.kind,
      motive: p.motive as TermMotive,
      risk: p.risk,
      text: p.text,
      matchType: p.matchType,
      campaignName: ev.campaignName ?? p.campaignNativeId,
      cost: Number(p.cost),
      clicks: p.clicks,
      conversions: Number(p.conversions),
      decision: p.decision,
      decidedBy: p.decidedByName ?? null,
      decisionReason: p.decisionReason,
      appliedAt: p.appliedAt?.toISOString() ?? null,
      appliedBy: p.appliedByEmail,
      byHand: Boolean(p.appliedAt) && isByHand(p.appliedEvent),
      reviewOn: p.reviewOn,
      reason: ev.reason ?? '',
      terms: (ev.terms ?? []).slice(0, 30).map((t) => ({ term: t.term, cost: t.cost, clicks: t.clicks, conv: t.conv, reason: t.reason, judge: t.judge ? { reason: t.judge.reason, confidence: t.judge.confidence } : null }))
    };
  });
  const groups = TERM_MOTIVES.map((m) => {
    const list = views.filter((v) => v.motive === m);
    return { motive: m, label: MOTIVE_INFO[m].label, hint: MOTIVE_INFO[m].hint, proposals: list, pending: list.filter((v) => v.decision === 'pendiente').length, cost: Math.round(list.reduce((s, v) => s + v.cost, 0) * 100) / 100 };
  }).filter((g) => g.proposals.length);
  // Salida: lo aprobado y aún sin aplicar (las «revisar negativa» aprobadas = mantener: no se pegan).
  const out: OutputItem[] = views.filter((v) => v.decision === 'aprobada' && !v.appliedAt && v.kind === 'negativa').map((v) => ({ text: v.text, matchType: v.matchType, campaignNativeId: null, campaignName: v.campaignName }));
  const rules = await ts.termRules(tenantId, acc.id);
  // Lote 6A (G6): fragmentos del periodo del lote, de lo guardado (una consulta agrupada; sin Google).
  const fragments = batch ? { ...fragmentTable(await ts.termTotals(tenantId, acc.id, batch.periodFrom, batch.periodTo), rules), from: batch.periodFrom, to: batch.periodTo } : null;
  // Lote 6A (U13): desglose por campaña de lo que se aplicaría con un clic (las de riesgo R2/R3 se pegan a mano).
  const byCampaign = new Map<string, string[]>();
  for (const v of views) {
    if (v.kind !== 'negativa' || v.decision !== 'aprobada' || v.appliedAt || v.risk === 'R2' || v.risk === 'R3') continue;
    const k = v.campaignName ?? 'campaña sin nombre';
    byCampaign.set(k, [...(byCampaign.get(k) ?? []), v.text]);
  }
  const applyBreakdown = [...byCampaign.entries()].map(([campaign, texts]) => ({ campaign, count: texts.length, texts: texts.slice(0, 20) })).sort((a, b) => b.count - a.count || a.campaign.localeCompare(b.campaign, 'es'));
  return {
    account: { id: acc.id, name: acc.name ?? label(acc.customerId), customerIdLabel: label(acc.customerId), simulated: acc.simulated, currency: acc.currency, level },
    source: { lastOkAt: st?.lastOkAt?.toISOString() ?? null, lastError: st?.lastError ?? null, extraErrors: st?.extraErrors ?? {}, historyFrom: st?.historyFrom ?? null, nextBatchOn: st?.nextBatchOn ?? null, lastBatchAt: st?.lastBatchAt?.toISOString() ?? null },
    batch: batch ? { id: batch.id, status: batch.status, createdAt: batch.createdAt.toISOString(), periodFrom: batch.periodFrom, periodTo: batch.periodTo, auto: batch.createdBy === null, summary: batch.summary as unknown as BatchSummary } : null,
    groups,
    calibration: st?.calibratedAt ? (st.calibration as unknown as Calibration) : null,
    output: { count: out.length, paste: pasteText(out), csv: editorCsv(out) },
    lists: rules.map((r) => ({ id: r.id, kind: r.kind, value: r.value })),
    // G4: el enlace sale de lib/ads/links.ts (único sitio). Sin verificar con una sesión real, Google abre la ÚLTIMA cuenta
    // usada: la pantalla pide comprobar el número arriba y lo deja copiable (U5).
    googleAdsUrl: adsDeepLink({ customerId: acc.customerId, view: 'negativas' }).url,
    fragments,
    applyBreakdown
  };
}

/** Lotes abiertos con propuestas pendientes (para Hoy). */
export async function openBatchesForToday(tenantId: string, simulatedMode: boolean): Promise<{ accountId: string; name: string; pending: number; createdAt: string }[]> {
  const map = await ts.openBatchesSummary(tenantId);
  const accounts = await store.listAccounts(tenantId, { simulated: simulatedMode });
  return accounts
    .filter((a) => a.tracked && (map.get(a.id)?.pending ?? 0) > 0)
    .map((a) => ({ accountId: a.id, name: a.name ?? label(a.customerId), pending: map.get(a.id)!.pending, createdAt: map.get(a.id)!.createdAt.toISOString() }))
    .sort((x, y) => y.pending - x.pending);
}
