import 'server-only';

// SEO · Panel en vivo e informe mensual (parte 12, 27 nov 2026; docs/DISENO-SEO-CIERRE.md §D con la auditoría Opus).
// - El panel solo lee tablas propias (leads del núcleo, Search Console descargada, intervenciones, posiciones y panel de
//   IA): ninguna llamada externa al pintar.
// - El informe es un BORRADOR determinista que entra en la bandeja de mensajes al cliente SIEMPRE con aprobación
//   (forceApproval, auditoría grave 1) y una sola vez por proyecto y mes (dedupeKey). Nunca se envía solo.
import { and, desc, eq, gte, inArray, notLike, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, interventions, projects, seoPlanItems } from '@/lib/db/schema';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { leadsSummary, type LeadsSummary } from '@/lib/core/connections';
import { createClientMessage } from '@/lib/core/comms';
import { kpiProvider } from '@/lib/core/capabilities';
import { techniqueLabel } from '@/lib/core/techniques';
import { getPositionsView } from '@/lib/seo/posiciones/view';
import { getAiPanelView } from '@/lib/seo/panel-ia/panel';
import { REMINDER_KEY } from '@/lib/seo/resenas/programa-rules';
import { monthlyReportText } from '@/lib/seo/vivo/report-rules';
import { countableProperties, monthsWithData } from '@/lib/seo/vivo/month-rules';

export type LiveView = {
  clientId: string | null;
  clientName: string;
  leads: LeadsSummary | null;
  gscMonthly: { month: string; clicks: number; impressions: number }[];
  pageClicks: Record<string, number>;
  work: { title: string; doneAt: string | null; verdict: string | null }[];
  positions: { top3: number; top10: number; tracked: number } | null;
  ai: { share: number | null; answers: number } | null;
};

const normUrl = (u: string) => u.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');

export async function getLiveView(tenantId: string, projectId: string): Promise<LiveView | null> {
  const [p] = await db.select({ clientId: projects.clientId, clientName: clients.name, name: projects.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return null;
  const props = await gscPropertiesForProject(tenantId, projectId).catch(() => []);
  // La propiedad de dominio ya incluye las de prefijo: sumarlas contaba dos veces los mismos clics (SEO v2, 26 dic 2026).
  const ids = countableProperties(props).map((x) => x.id);
  const [leads, monthly, pages, work, pos, ai] = await Promise.all([
    p.clientId ? leadsSummary(tenantId, p.clientId, 12).catch(() => null) : Promise.resolve(null),
    ids.length
      ? (db.execute(sql`SELECT to_char(date, 'YYYY-MM') AS month, sum(clicks)::int AS clicks, sum(impressions)::int AS impressions FROM gsc_daily_totals
          WHERE property_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND search_type = 1 AND date >= (date_trunc('month', now()) - interval '12 months')::date
          GROUP BY 1 ORDER BY 1`) as unknown as Promise<{ month: string; clicks: number; impressions: number }[]>)
      : Promise.resolve([]),
    ids.length
      ? (db.execute(sql`SELECT pg.url, sum(d.clicks)::int AS clicks FROM gsc_daily d JOIN gsc_pages pg ON pg.id = d.page_id
          WHERE d.property_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 90
          GROUP BY pg.url ORDER BY 2 DESC LIMIT 300`) as unknown as Promise<{ url: string; clicks: number }[]>)
      : Promise.resolve([]),
    db
      .select({ technique: interventions.technique, doneAt: interventions.doneAt, outcome: interventions.outcome })
      .from(interventions)
      .where(and(eq(interventions.projectId, projectId), eq(interventions.tenantId, tenantId), eq(interventions.status, 'hecha'), gte(interventions.doneAt, new Date(Date.now() - 120 * 86_400_000))))
      .orderBy(desc(interventions.doneAt))
      .limit(20),
    getPositionsView(tenantId, projectId).catch(() => null),
    getAiPanelView(tenantId, projectId).catch(() => null)
  ]);
  const pageClicks: Record<string, number> = {};
  for (const r of pages) pageClicks[normUrl(r.url)] = (pageClicks[normUrl(r.url)] ?? 0) + Number(r.clicks);
  let aiOut: LiveView['ai'] = null;
  if (ai && ai.months[0]) {
    const m = ai.months[0];
    const cells = Object.values(ai.grid).flatMap((byMonth) => Object.values(byMonth[m] ?? {}));
    const n = cells.reduce((a, c) => a + c.n, 0);
    aiOut = { share: n ? cells.reduce((a, c) => a + c.client, 0) / n : null, answers: n };
  }
  return {
    clientId: p.clientId,
    clientName: p.clientName ?? p.name,
    leads,
    gscMonthly: monthsWithData(monthly.map((r) => ({ month: r.month, clicks: Number(r.clicks), impressions: Number(r.impressions) }))),
    pageClicks,
    work: work.map((w) => ({ title: techniqueLabel(w.technique), doneAt: w.doneAt?.toISOString() ?? null, verdict: ((w.outcome ?? {}) as { verdict?: string }).verdict ?? (w.outcome ? null : 'pendiente') })),
    positions: pos ? { top3: pos.summary.top3, top10: pos.summary.top10, tracked: pos.summary.tracked } : null,
    ai: aiOut
  };
}

/** Clics de Search Console de una página (para cruzar con los leads): por URL normalizada. */
export function clicksFor(view: LiveView, url: string): number | null {
  const v = view.pageClicks[normUrl(url)];
  return v === undefined ? null : v;
}

/** «Lo siguiente» del informe. El recordatorio de reseñas es interno: el cliente no lo ve. */
export async function nextWork(tenantId: string, projectId: string): Promise<string[]> {
  const rows = await db
    .select({ title: seoPlanItems.title })
    .from(seoPlanItems)
    .where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), inArray(seoPlanItems.status, ['aprobada', 'pendiente']), notLike(seoPlanItems.planKey, `${REMINDER_KEY}%`)))
    .orderBy(seoPlanItems.priority)
    .limit(5);
  return rows.map((r) => r.title);
}

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const mesAtras = (now: Date, n: number) => new Date(now.getFullYear(), now.getMonth() - n, 15);
/** Uno por proyecto y mes, lo pida una persona o salga solo. */
export const reportKey = (projectId: string, now: Date) => `informe:${projectId}:${ym(mesAtras(now, 1))}`;

/** Llamadas desde la ficha de Google: las descarga Rendimiento y llegan por el núcleo. Nulo si el mes no está completo. */
async function fichaCalls(tenantId: string, clientId: string, months: Date[]): Promise<(number | null)[]> {
  const k = kpiProvider();
  const ranges = months.map((d) => ({ from: `${ym(d)}-01`, to: `${ym(d)}-${String(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()).padStart(2, '0')}` }));
  const last = await k?.lastDay(tenantId, clientId, 'gbp_calls');
  return k && last && last >= ranges[0].to ? k.values(tenantId, clientId, 'gbp_calls', ranges) : months.map(() => null);
}

/** Prepara el borrador del informe del mes pasado y lo deja en la bandeja con aprobación obligatoria. Solo, no escribe uno vacío. */
export async function draftMonthlyReport(tenantId: string, projectId: string, by: { name: string; userId: number | null } | 'sistema', now = new Date()): Promise<{ ok: true; created: boolean } | { ok: false; error: string }> {
  const v = await getLiveView(tenantId, projectId);
  if (!v || !v.clientId) return { ok: false, error: 'El proyecto no tiene cliente.' };
  const [ref, prev] = [mesAtras(now, 1), mesAtras(now, 2)];
  const monthLabel = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(ref);
  const m = v.leads?.byMonth.find((x) => x.month === ym(ref));
  const mp = v.leads?.byMonth.find((x) => x.month === ym(prev));
  const g = v.gscMonthly.find((x) => x.month === ym(ref));
  const gp = v.gscMonthly.find((x) => x.month === ym(prev));
  const work = v.work.filter((w) => w.doneAt && w.doneAt.slice(0, 7) === ym(ref));
  if (by === 'sistema' && !g && !m && !work.length) return { ok: false, error: `Sin datos ni trabajos de ${monthLabel}: no se prepara.` };
  const [next, calls] = await Promise.all([nextWork(tenantId, projectId).catch(() => [] as string[]), fichaCalls(tenantId, v.clientId, [ref, prev]).catch(() => [null, null])]);
  const text = monthlyReportText({
    clientName: v.clientName,
    monthLabel,
    leads: { connected: Boolean(v.leads?.connected), month: m?.total ?? 0, prev: mp?.total ?? 0, organic: m?.organico ?? 0, topPages: (v.leads?.byPage ?? []).slice(0, 3).map((p) => ({ url: p.url.replace(/^https?:\/\//, ''), n: p.n })) },
    gsc: { clicks: g?.clicks ?? null, prevClicks: gp?.clicks ?? null, impressions: g?.impressions ?? null },
    calls: { month: calls[0], prev: calls[1] },
    positions: v.positions,
    ai: v.ai,
    work: work.map((w) => ({ title: w.title.charAt(0).toUpperCase() + w.title.slice(1), verdict: w.verdict })),
    next
  });
  const r = await createClientMessage({
    tenantId,
    clientId: v.clientId,
    projectId,
    kind: 'informes',
    subject: text.subject,
    body: text.body,
    author: by === 'sistema' ? { kind: 'sistema', name: 'Brain' } : { kind: 'persona', name: by.name, userId: by.userId },
    dedupeKey: `informe:${projectId}:${ym(ref)}`,
    forceApproval: true
  });
  if (!r.ok) return r.reason === 'duplicado' ? { ok: true, created: false } : { ok: false, error: r.detail };
  return { ok: true, created: true };
}

