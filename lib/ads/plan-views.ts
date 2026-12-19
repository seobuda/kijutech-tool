import 'server-only';
import { pilotChecks } from '@/lib/ads/pilot-checks-store';
import type { BusinessPoint } from '@/lib/ads/pilot-checks-store';
import { accountObservations,coverage } from '@/lib/ads/preview/observations';
import { nightContext } from '@/lib/ads/execution/night-context';
import { money as formatAmount } from '@/lib/ads/format';
import { relatedActions } from '@/lib/ads/execution/guidance';
import { reviewGuide } from '@/lib/ads/execution/review-guide';

// Módulo Google Ads · datos de las pantallas de planificación y aprendizaje (paso 10 y paso final). Funciones internas (no
// se exportan desde 'use server'): quien las llama ya comprobó el permiso. Sin llamadas a Google. La cuota de agencia
// (AGE-01) solo sale con `isAdmin`.
import { inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, users } from '@/lib/db/schema';
import * as ps from '@/lib/ads/plan-store';
import { getAccount, getSettingsRow, listAccounts } from '@/lib/ads/store';
import { CAP_LABEL, LOW_VOLUME_CAPS, marginTop, type PlanSummary } from '@/lib/ads/plan-rules';
import { learningMemory } from '@/lib/ads/plan-stats';
import { PLAN_RESPONSE_LABEL, type PlanResponse } from '@/lib/ads/plan-labels';
import { PLAN_DATA_KINDS } from '@/lib/ads/plan';
import { thresholdsOf } from '@/lib/ads/findings';
import { workSource } from '@/lib/core/capabilities';
import type { AdRow } from '@/lib/ads/plan-queries';
import type { PlanPrediction } from '@/lib/ads/plan-rules';

export type PlanItemView = {
  id: string;
  capability: string;
  capLabel: string;
  section: string;
  kind: string;
  status: string;
  risk: string;
  title: string;
  lines: string[];
  todo: string[];
  measurementIssue?: boolean;
  reviewGuide?: string;
  changedSincePlan?: boolean;
  operations?: (ReturnType<typeof relatedActions>[number] & {practiceHref?:string; context?:string})[];
  exposure: number | null;
  currency: string | null;
  prediction: PlanPrediction | null;
  blockedUntil: string | null;
  campaignId?: string;
  campaignCount: number;
  response: string | null;
  responseLabel: string | null;
  responseReason: string | null;
  respondedBy: string | null;
  respondedAt: string | null;
  appliedAt: string | null;
  appliedEvent: string | null;
  draft: { headlines: { text: string; issues: string[] }[]; descriptions: { text: string; issues: string[] }[] } | null;
  priority: number;
};

export type PlanView = {
  checks?: {options: ReturnType<typeof coverage>; measurementIssue:boolean} | null;
  account: { id: string; clientId?:string|null; name: string; simulated: boolean; currency: string | null };
  review: { id: string; createdAt: string; createdBy: string | null; readAt: string | null; readBy: string | null; periodFrom: string; periodTo: string } | null;
  summary: PlanSummary | null;
  items: PlanItemView[];
  top: PlanItemView[];
  counts: { mal: number; info: number; bien: number; noComprobado: number; apagada: number };
  settings: { leadQuality: { status: string; note: string | null; by: string | null; at: string } | null; lowVolumeOn: string[]; sectorKey: string | null; separation: Record<string, string>; nextReviewOn: string | null; lastError: string | null; leadsMonth: number; leadsMin: number };
  lowVolume: { cap: string; label: string; on: boolean }[];
  adGroups: { id: string; name: string }[];
  campaigns: { id: string; name: string }[];
  data: { kind: string; ok: boolean; error: string | null; syncedAt: string }[];
  checksFailed?:boolean; reviewer?:boolean;
  outcomes: { scope?:number; reviewNote?:string; points?:BusinessPoint[]; id: string; title: string; capability: string; appliedOn: string; evalOn: string; status: string; verdict: string | null; note: string | null }[];
  experiments: { id: string; title: string; status: string; treated: string[]; control: string[]; startsOn: string; endsOn: string; verdict: string | null; note: string | null }[];
};

const str = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

export async function planView(tenantId: string, accountId: string, includeEvidence=false, includeChecks=false,reviewer=false,selected?:string): Promise<PlanView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) return null;
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const t = thresholdsOf(await getSettingsRow(tenantId));
  const review = await ps.currentReview(tenantId, accountId);
  const rows = review ? await ps.listItems(tenantId, review.id) : [];
  const changes = review ? await ps.changedCampaigns(tenantId,accountId,review.createdAt) : new Map<string|null,Date>();
  const ids = [...new Set([...rows.map((r) => r.respondedBy), review?.createdBy, review?.readBy].filter((x): x is number => typeof x === 'number'))];
  const names = new Map(ids.length ? (await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, ids))).map((u) => [u.id, u.name || u.email]) : []);
  const planData = await ps.planDataRows(tenantId, accountId);
  const segments=planData.find(d=>d.kind==='segmentos'&&d.ok&&d.syncedAt.getTime()<=Date.now()&&
    d.syncedAt.getTime()>=Date.now()-7*86400000&&d.dataFrom&&d.dataTo);
  const source = includeEvidence && !acc.simulated
    ? await accountObservations(tenantId,accountId).catch(()=>null) : null;
  const observed=source?coverage(source.rows):[];
  const items: PlanItemView[] = rows.map((r) => {
    const ev = (r.evidence ?? {}) as Record<string, unknown>;
    const data = (ev.data ?? {}) as Record<string, unknown>;
    const ids=str(ev.campaignNativeIds);
    const changedSincePlan=r.kind==='propuesta' && !r.response && (!!r.appliedAt ||
      (changes.get(null)?.getTime()??0)>r.createdAt.getTime() ||
      ids.some(id=>(changes.get(id)?.getTime()??0)>r.createdAt.getTime()) ||
      (!ids.length && [...changes.values()].some(at=>at>r.createdAt)));
    const night=source&&ev.actionKey==='programacion_horaria'&&ids.length===1&&segments
      ? nightContext(segments.data,ids[0]) : null;
    const nightDetail=night&&segments?`Campaña · ${segments.dataFrom} a ${segments.dataTo} · 00–07 h · ${night.clicks} clics · ${formatAmount(night.cost,acc.currency)} · ${night.conversions>0?'Hay conversiones. Revisa la propuesta.':'Contrasta los formularios antes de excluir.'}`:null;
    return {
      id: r.id,
      campaignId: ids.length===1 && /^\d+$/.test(ids[0]) ? ids[0] : undefined,
      capability: r.capability,
      capLabel: CAP_LABEL[r.capability] ?? r.capability,
      section: r.section,
      kind: r.kind,
      status: r.status,
      risk: r.risk,
      title: r.title,
      lines: str(ev.lines),
      todo: str(ev.todo),
      measurementIssue: includeEvidence && !acc.simulated && (!source || source.measurementIssue) && r.kind==='propuesta',
      changedSincePlan,
      reviewGuide: r.status==='mal' && r.kind==='propuesta' && !r.response ? reviewGuide(ev.actionKey) : undefined,
      operations: r.status === 'mal' && r.kind === 'propuesta' && !r.response && !changedSincePlan ? relatedActions(ev.actionKey,r.entityKey).map(op=>({
        ...op,practiceHref:`/dashboard/ads/cuentas/${acc.id}/planificacion?vista=${r.section==='dinero'?'dinero':'margen'}&practica=${op.id}#practica`,context:!includeEvidence||acc.simulated?undefined:!source?'Datos de la cuenta no disponibles.':
          nightDetail || observed.find(x=>x.id===op.id)?.observations.map(o=>'Cuenta · '+o.detail).join(' · ') || 'Sin datos recientes para contrastar la propuesta.'
      })) : [],
      exposure: r.exposure === null ? null : Number(r.exposure),
      currency: r.currency,
      prediction: (r.prediction as PlanPrediction | null) ?? null,
      blockedUntil: typeof ev.blockedUntil === 'string' ? ev.blockedUntil : null,
      campaignCount: str(ev.campaignNativeIds).length,
      response: r.response,
      responseLabel: r.response ? (PLAN_RESPONSE_LABEL[r.response as PlanResponse] ?? r.response) : null,
      responseReason: r.responseReason,
      respondedBy: r.respondedBy ? (names.get(r.respondedBy) ?? null) : null,
      respondedAt: r.respondedAt?.toISOString() ?? null,
      appliedAt: r.appliedAt?.toISOString() ?? null,
      appliedEvent: r.appliedEvent,
      draft: r.kind === 'borrador' ? { headlines: (data.headlines as { text: string; issues: string[] }[]) ?? [], descriptions: (data.descriptions as { text: string; issues: string[] }[]) ?? [] } : null,
      priority: r.priority
    };
  });
  const pa = await ps.getPlanAccount(tenantId, accountId);
  const ads = (planData.find((d) => d.kind === 'anuncios' && d.ok)?.data ?? []) as AdRow[];
  const summary = (review?.summary ?? null) as PlanSummary | null;
  const leads = summary?.leadsMonth ?? 0;
  const outcomes = await ps.listOutcomes(tenantId, accountId,selected);
  const points=includeChecks ? await pilotChecks(acc,outcomes).catch(()=>null) : undefined;
  const experiments = await ps.listExperiments(tenantId, accountId);
  const camps = await ps.campaignsOf(tenantId, accountId);
  return {
    checks:source?{options:observed,measurementIssue:source.measurementIssue}:null,
    checksFailed:points===null,reviewer,
    account: { id: acc.id, clientId:acc.clientId, name: acc.name ?? acc.customerId, simulated: acc.simulated, currency: acc.currency },
    review: review ? { id: review.id, createdAt: review.createdAt.toISOString(), createdBy: review.createdBy ? (names.get(review.createdBy) ?? null) : null, readAt: review.readAt?.toISOString() ?? null, readBy: review.readBy ? (names.get(review.readBy) ?? null) : null, periodFrom: review.periodFrom, periodTo: review.periodTo } : null,
    summary,
    items,
    top: marginTop(items),
    counts: { mal: items.filter((i) => i.status === 'mal').length, info: items.filter((i) => i.status === 'info').length, bien: items.filter((i) => i.status === 'bien').length, noComprobado: items.filter((i) => i.status === 'no_comprobado').length, apagada: items.filter((i) => i.status === 'apagada').length },
    settings: { leadQuality: pa?.leadQuality ?? null, lowVolumeOn: pa?.lowVolumeOn ?? [], sectorKey: pa?.sectorKey ?? null, separation: pa?.separationReasons ?? {}, nextReviewOn: pa?.nextReviewOn ?? null, lastError: pa?.lastError ?? null, leadsMonth: leads, leadsMin: t.planLeadsMesMin },
    lowVolume: LOW_VOLUME_CAPS.map((cap) => ({ cap, label: cap === 'DIA-02%' ? 'Porcentajes de la descomposición (DIA-02)' : (CAP_LABEL[cap] ?? cap), on: (pa?.lowVolumeOn ?? []).includes(cap) })),
    adGroups: [...new Map(ads.map((a) => [a.adGroupNativeId, { id: a.adGroupNativeId, name: a.adGroupName ?? a.adGroupNativeId }])).values()],
    campaigns: camps.filter((c) => c.status === 'ENABLED').map((c) => ({ id: c.nativeId, name: c.name ?? c.nativeId })),
    data: planData.filter((d) => d.kind in PLAN_DATA_KINDS).map((d) => ({ kind: d.kind, ok: d.ok, error: d.error, syncedAt: d.syncedAt.toISOString() })),
    outcomes: outcomes.map((o) => ({ scope:o.campaignNativeIds.length, reviewNote:reviewer ? (o.measured?.pilotReview as {note?:string}|undefined)?.note : undefined, points:points?.get(o.id), id: o.id, title: o.title, capability: o.capability, appliedOn: o.appliedOn, evalOn: o.evalOn, status: o.status, verdict: o.verdict, note: ((o.measured ?? {}) as { note?: string }).note ?? null })),
    experiments: experiments.map((e) => ({ id: e.id, title: e.title, status: e.status, treated: e.treated, control: e.control, startsOn: e.startsOn, endsOn: e.endsOn, verdict: ((e.result ?? {}) as { verdict?: string }).verdict ?? null, note: ((e.result ?? {}) as { note?: string }).note ?? null }))
  };
}

// --- Agencia y aprendizaje -----------------------------------------------------------------------------------------------

export type AgencyView = {
  memory: { actionKey: string; funciono: number; no_concluyente: number; perjudico: number; total: number }[];
  outcomes: { id: string; account: string; title: string; capability: string; appliedOn: string; evalOn: string; status: string; verdict: string | null; controlKind: string | null; note: string | null }[];
  experiments: { id: string; account: string; title: string; status: string; startsOn: string; endsOn: string; verdict: string | null; note: string | null }[];
  sectors: { sector: string; campaignType: string; nAccounts: number; cpc: number | null; ctr: number | null; cr: number | null; cpl: number | null; prior: { mu: number; m: number } | null; computedAt: string }[];
  sectorCounts: Record<string, number>;
  simulated: boolean;
  /** AGE-01, solo administradores: cuota del contrato y horas del mes por cliente con cuenta de Ads. */
  profitability: { client: string; fee: number | null; hoursMonth: number | null; perHour: number | null }[] | null;
};

export async function agencyView(tenantId: string, isAdmin: boolean, now: Date = new Date()): Promise<AgencyView> {
  const settings = await getSettingsRow(tenantId);
  const simulated = settings?.authMode === 'sim';
  const accounts = await listAccounts(tenantId, { trackedOnly: true, simulated });
  const accName = new Map(accounts.map((a) => [a.id, a.name ?? a.customerId]));
  const outcomes = (await ps.listOutcomes(tenantId)).filter((o) => accName.has(o.accountId));
  const mem = learningMemory(await ps.measuredHistory(tenantId,simulated,now), now);
  const refs = await ps.listSectorReference(tenantId, simulated);
  let profitability: AgencyView['profitability'] = null;
  if (isAdmin) {
    const clientIds = [...new Set(accounts.map((a) => a.clientId).filter((x): x is string => Boolean(x)))];
    const rows = clientIds.length ? await db.select({ id: clients.id, name: clients.name, fee: clients.monthlyFee, tenantId: clients.tenantId }).from(clients).where(inArray(clients.id, clientIds)) : [];
    const ws = workSource();
    profitability = [];
    for (const c of rows.filter((r) => r.tenantId === tenantId)) {
      const w = ws ? await ws.workload(tenantId, c.id).catch(() => null) : null;
      const fee = c.fee === null ? null : Number(c.fee);
      const hours = w?.hoursMonth ?? null;
      profitability.push({ client: c.name, fee, hoursMonth: hours, perHour: fee !== null && hours ? Math.round((fee / hours) * 100) / 100 : null });
    }
  }
  return {
    memory: [...mem].map(([actionKey, m]) => ({ actionKey, ...m })).sort((a, b) => b.total - a.total),
    outcomes: outcomes.slice(0, 100).map((o) => ({ id: o.id, account: accName.get(o.accountId) ?? '—', title: o.title, capability: o.capability, appliedOn: o.appliedOn, evalOn: o.evalOn, status: o.status, verdict: o.verdict, controlKind: o.controlKind, note: ((o.measured ?? {}) as { note?: string }).note ?? null })),
    experiments: (await ps.listExperiments(tenantId)).filter((e) => accName.has(e.accountId)).map((e) => ({ id: e.id, account: accName.get(e.accountId) ?? '—', title: e.title, status: e.status, startsOn: e.startsOn, endsOn: e.endsOn, verdict: ((e.result ?? {}) as { verdict?: string }).verdict ?? null, note: ((e.result ?? {}) as { note?: string }).note ?? null })),
    sectors: refs.map((r) => {
      const m = r.medians as { cpc?: number | null; ctr?: number | null; cr?: number | null; cpl?: number | null };
      const p = r.prior as { mu?: number; m?: number };
      return { sector: r.sectorKey, campaignType: r.campaignType, nAccounts: r.nAccounts, cpc: m.cpc ?? null, ctr: m.ctr ?? null, cr: m.cr ?? null, cpl: m.cpl ?? null, prior: p.mu && p.m ? { mu: p.mu, m: p.m } : null, computedAt: r.computedAt.toISOString() };
    }),
    sectorCounts: Object.fromEntries(Object.entries(((settings?.state ?? {}) as { planSectorCounts?: Record<string, number> }).planSectorCounts ?? {}).filter(([k]) => k.startsWith(simulated ? 'sim:' : 'real:')).map(([k, v]) => [k.split(':')[1], v])),
    simulated,
    profitability
  };
}

/** «5 · ¿Dónde hay margen?» del expediente de la cuenta: los 3 primeros y si hay revisión. */
export async function marginView(tenantId: string, accountId: string): Promise<{ reviewAt: string | null; reviewReadAt: string | null; top: PlanItemView[]; lights: PlanSummary['lights'] | null; counts: PlanView['counts'] } | null> {
  const v = await planView(tenantId, accountId, true);
  if (!v) return null;
  return { reviewAt: v.review?.createdAt ?? null, reviewReadAt: v.review?.readAt ?? null, top: v.top, lights: v.summary?.lights ?? null, counts: v.counts };
}
