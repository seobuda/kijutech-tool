import 'server-only';

// SEO · Vista de la metodología y cifras del Resumen (docs/seo/DISENO-PANEL-METODOLOGIA-2026-12-13.md, 13 dic 2026).
// - Las fases se calculan SIEMPRE, también con el análisis inicial completado (antes el Resumen dejaba de enseñar el
//   proceso al terminar). Reutiliza los Facts del análisis inicial (solo tablas propias y la cola: ninguna llamada externa).
// - Las cifras salen de Search Console (núcleo) y de los leads de GoHighLevel (núcleo): 28 días hasta el último día
//   descargado, frente a los 28 anteriores.
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientCompetitors, clients, projects, seoBriefs, seoCycles, seoDemand, seoDossierFacts, seoMasterPlans, seoSetupRuns } from '@/lib/db/schema';
import { gscPeriodTotals, gscPropertiesForProject } from '@/lib/core/gsc';
import { leadsSummary } from '@/lib/core/connections';
import { serviciosDe } from '@/lib/seo/expediente/servicios-rules';
import { gatherFacts, getSetupView, type SetupView } from '@/lib/seo/arranque/arranque';
import type { Facts } from '@/lib/seo/arranque/rules';
import { buildDemoBrief, evaluatePhases, phaseProgress, type PhaseExtras, type PhaseRow } from '@/lib/seo/metodologia/rules';

export type MethodologyView = {
  facts: Facts;
  extras: PhaseExtras;
  phases: PhaseRow[];
  progress: ReturnType<typeof phaseProgress>;
  /** Ejecución del análisis inicial con sus etapas (para las acciones de siempre: avanzar, continuar sin esto). */
  setup: SetupView;
  started: boolean;
};

const PLAN_RANK: Record<string, number> = { sombra: 1, propuesto: 2, aprobado: 3 };

export async function getMethodologyView(tenantId: string, projectId: string, positionsMeasured: boolean): Promise<MethodologyView> {
  const [run] = await db.select({ status: seoSetupRuns.status, skipped: seoSetupRuns.skipped }).from(seoSetupRuns).where(and(eq(seoSetupRuns.projectId, projectId), eq(seoSetupRuns.tenantId, tenantId))).orderBy(desc(seoSetupRuns.startedAt)).limit(1);
  const [facts, setup, plans, cycles, briefs] = await Promise.all([
    gatherFacts(tenantId, projectId, run?.skipped.map((s) => s.key) ?? []),
    getSetupView(tenantId, projectId),
    db.select({ status: seoMasterPlans.status }).from(seoMasterPlans).where(and(eq(seoMasterPlans.projectId, projectId), eq(seoMasterPlans.tenantId, tenantId))),
    db.select({ status: seoCycles.status }).from(seoCycles).where(and(eq(seoCycles.projectId, projectId), eq(seoCycles.tenantId, tenantId), inArray(seoCycles.status, ['propuesto', 'activo']))),
    db.select({ n: sql<number>`count(*)::int` }).from(seoBriefs).where(and(eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId), inArray(seoBriefs.status, ['borrador', 'listo', 'usado'])))
  ]);
  const best = plans.reduce<string>((b, p) => ((PLAN_RANK[p.status] ?? 0) > (PLAN_RANK[b] ?? 0) ? p.status : b), 'ninguno');
  const extras: PhaseExtras = {
    plan: best as PhaseExtras['plan'],
    cycle: cycles.some((c) => c.status === 'activo') ? 'activo' : cycles.length ? 'propuesto' : 'ninguno',
    briefs: Number(briefs[0]?.n ?? 0),
    positionsMeasured
  };
  const phases = evaluatePhases(facts, extras);
  return { facts, extras, phases, progress: phaseProgress(phases), setup, started: Boolean(run) };
}

export type HeadlineFigures = {
  gsc: { clicks: number; impressions: number; prevClicks: number | null; prevImpressions: number | null; position: number | null; from: string; to: string } | null;
  leads: { connected: boolean; thisMonth: number; prevMonth: number } | null;
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => ymd(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000));

/** Clics e impresiones de 28 días (hasta el último día descargado) frente a los 28 anteriores, y leads del mes. */
export async function getHeadlineFigures(tenantId: string, projectId: string): Promise<HeadlineFigures> {
  const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  const props = await gscPropertiesForProject(tenantId, projectId).catch(() => []);
  const prop = [...props].sort((a, b) => Number(b.kind === 'dominio') - Number(a.kind === 'dominio'))[0] ?? null;
  let gsc: HeadlineFigures['gsc'] = null;
  if (prop?.lastDate) {
    const to = String(prop.lastDate).slice(0, 10);
    const from = addDays(to, -27);
    const [cur, prev] = await Promise.all([gscPeriodTotals(prop.id, from, to), gscPeriodTotals(prop.id, addDays(from, -28), addDays(from, -1))]);
    // Si el historial no cubre entero el periodo anterior, no hay comparación (si no, «+200 %» por falta de días).
    const prevComplete = !prop.firstDate || String(prop.firstDate).slice(0, 10) <= addDays(from, -28);
    gsc = { clicks: cur.clicks, impressions: cur.impressions, prevClicks: prevComplete ? prev.clicks : null, prevImpressions: prevComplete ? prev.impressions : null, position: cur.position, from, to };
  }
  const leads = p?.clientId ? await leadsSummary(tenantId, p.clientId, 2).then((l) => ({ connected: l.connected, thisMonth: l.thisMonth, prevMonth: l.prevMonth })).catch(() => null) : null;
  return { gsc, leads };
}

const asText = (v: unknown): string | null => (typeof v === 'string' ? v.trim() || null : v && typeof v === 'object' && 'name' in v ? String((v as { name: unknown }).name ?? '').trim() || null : null);

/** Brief de la web demo de un proyecto sin web, con lo que ya sabe el proyecto (solo lectura, sin IA). */
export async function getDemoBrief(tenantId: string, projectId: string): Promise<string | null> {
  const [p] = await db.select({ name: projects.name, clientId: projects.clientId, clientName: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return null;
  const [facts, comps, demand] = await Promise.all([
    db.select({ field: seoDossierFacts.field, value: seoDossierFacts.value, status: seoDossierFacts.status }).from(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.tenantId, tenantId))),
    p.clientId ? db.select({ name: clientCompetitors.name, domain: clientCompetitors.domain }).from(clientCompetitors).where(and(eq(clientCompetitors.clientId, p.clientId), eq(clientCompetitors.tenantId, tenantId), eq(clientCompetitors.status, 'confirmado'))).limit(6) : Promise.resolve([]),
    db.select({ keyword: seoDemand.keyword, volume: seoDemand.volume }).from(seoDemand).where(and(eq(seoDemand.projectId, projectId), eq(seoDemand.tenantId, tenantId), ne(seoDemand.status, 'descartada'))).orderBy(desc(sql`coalesce(${seoDemand.volume}, 0)`)).limit(15)
  ]);
  // Primero lo confirmado; si no, cualquier propuesta no descartada.
  const fact = (k: string) => (facts.find((f) => f.field === k && f.status === 'confirmado') ?? facts.find((f) => f.field === k && f.status !== 'descartado'))?.value;
  const list = fact('servicios');
  return buildDemoBrief({
    name: p.clientName ?? p.name,
    negocio: asText(fact('negocio')),
    servicios: Array.isArray(list) ? serviciosDe(list.map(asText)) : [],
    zona: asText(fact('zona')),
    publico: asText(fact('publico')),
    telefono: asText(fact('telefono')),
    competidores: comps,
    busquedas: demand
  });
}
