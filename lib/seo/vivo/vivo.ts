import 'server-only';

// SEO · Panel en vivo e informe mensual (parte 12, 27 nov 2026; docs/DISENO-SEO-CIERRE.md §D con la auditoría Opus).
// - El panel solo lee tablas propias (leads del núcleo, Search Console descargada, intervenciones, posiciones y panel de
//   IA): ninguna llamada externa al pintar.
// - El informe es un BORRADOR determinista que entra en la bandeja de mensajes al cliente SIEMPRE con aprobación
//   (forceApproval, auditoría grave 1) y una sola vez por proyecto y mes (dedupeKey). Nunca se envía solo.
import { and, desc, eq, gte, inArray, notExists, notInArray, notLike, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, interventions, projects, seoPlanItems, seoTasks } from '@/lib/db/schema';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { leadsSummary, type LeadsSummary } from '@/lib/core/connections';
import { createClientMessage } from '@/lib/core/comms';
import { kpiProvider } from '@/lib/core/capabilities';
import { techniqueLabel } from '@/lib/core/techniques';
import { getPositionsView } from '@/lib/seo/posiciones/view';
import { getAiPanelView } from '@/lib/seo/panel-ia/panel';
import { REMINDER_KEY } from '@/lib/seo/resenas/programa-rules';
import { madridToday } from '@/lib/seo/tareas/rules';
import { projectWebUrl } from '@/lib/core/project-web';
import { hechoParaCliente, hechoPorPagina, vieneParaCliente } from '@/lib/seo/vivo/para-cliente';
import { monthlyReportText } from '@/lib/seo/vivo/report-rules';
import { countableProperties, cubre, monthsWithData, type Cobertura } from '@/lib/seo/vivo/month-rules';

export type LiveView = {
  clientId: string | null;
  clientName: string;
  leads: LeadsSummary | null;
  gscMonthly: { month: string; clicks: number; impressions: number }[];
  /** Días que cubre Search Console en todas sus propiedades: fuera de ahí un mes puede estar a medias. */
  gscCobertura: Cobertura;
  pageClicks: Record<string, number>;
  work: { technique: string; title: string; doneAt: string | null; verdict: string | null; urls: string[] }[];
  positions: { top3: number; top10: number; tracked: number; /** Día de la última consulta. */ asOf: string | null } | null;
  ai: { share: number | null; answers: number } | null;
};

const normUrl = (u: string) => u.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');

export async function getLiveView(tenantId: string, projectId: string): Promise<LiveView | null> {
  const [p] = await db.select({ clientId: projects.clientId, clientName: clients.name, name: projects.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return null;
  const props = await gscPropertiesForProject(tenantId, projectId).catch(() => []);
  // La propiedad de dominio ya incluye las de prefijo: sumarlas contaba dos veces los mismos clics (SEO v2, 26 dic 2026).
  const ids = countableProperties(props).map((x) => x.id);
  const [leads, monthly, dias, pages, work, pos, ai] = await Promise.all([
    p.clientId ? leadsSummary(tenantId, p.clientId, 12).catch(() => null) : Promise.resolve(null),
    ids.length
      ? (db.execute(sql`SELECT to_char(date, 'YYYY-MM') AS month, sum(clicks)::int AS clicks, sum(impressions)::int AS impressions FROM gsc_daily_totals
          WHERE property_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND search_type = 1 AND date >= (date_trunc('month', now()) - interval '12 months')::date
          GROUP BY 1 ORDER BY 1`) as unknown as Promise<{ month: string; clicks: number; impressions: number }[]>)
      : Promise.resolve([]),
    // Los días anteriores al alta se guardan como 0: el primero que cuenta es el primero con impresiones. Con varias, la más corta.
    ids.length
      ? (db.execute(sql`SELECT max(a)::text AS desde, min(b)::text AS hasta FROM (SELECT min(date) FILTER (WHERE impressions > 0) AS a, max(date) AS b FROM gsc_daily_totals
          WHERE property_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND search_type = 1 GROUP BY property_id) t WHERE a IS NOT NULL`) as unknown as Promise<Cobertura[]>)
      : Promise.resolve([]),
    ids.length
      ? (db.execute(sql`SELECT pg.url, sum(d.clicks)::int AS clicks FROM gsc_daily d JOIN gsc_pages pg ON pg.id = d.page_id
          WHERE d.property_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 90
          GROUP BY pg.url ORDER BY 2 DESC LIMIT 300`) as unknown as Promise<{ url: string; clicks: number }[]>)
      : Promise.resolve([]),
    db
      .select({ technique: interventions.technique, doneAt: interventions.doneAt, outcome: interventions.outcome, urls: interventions.urls })
      .from(interventions)
      .where(and(eq(interventions.projectId, projectId), eq(interventions.tenantId, tenantId), eq(interventions.status, 'hecha'), gte(interventions.doneAt, new Date(Date.now() - 120 * 86_400_000))))
      .orderBy(desc(interventions.doneAt))
      .limit(200),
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
    gscCobertura: dias[0] ?? { desde: null, hasta: null },
    pageClicks,
    work: work.map((w) => ({ technique: w.technique, urls: w.urls ?? [], title: techniqueLabel(w.technique), doneAt: w.doneAt?.toISOString() ?? null, verdict: ((w.outcome ?? {}) as { verdict?: string }).verdict ?? (w.outcome ? null : 'pendiente') })),
    positions: pos ? { top3: pos.summary.top3, top10: pos.summary.top10, tracked: pos.summary.tracked, asOf: pos.lastCheck ? madridToday(new Date(pos.lastCheck)) : null } : null,
    ai: aiOut
  };
}

/** Clics de Search Console de una página (para cruzar con los leads): por URL normalizada. */
export function clicksFor(view: LiveView, url: string): number | null {
  const v = view.pageClicks[normUrl(url)];
  return v === undefined ? null : v;
}

/** «Lo siguiente», con palabras de cliente: lo que sigue por hacer, primero lo ya aprobado. El recordatorio de reseñas es interno: el cliente no lo ve. */
export async function nextWork(tenantId: string, projectId: string): Promise<string[]> {
  const rows = await db
    .select({ title: seoPlanItems.title, technique: seoPlanItems.technique })
    .from(seoPlanItems)
    .where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), inArray(seoPlanItems.status, ['aprobada', 'pendiente']), notLike(seoPlanItems.planKey, `${REMINDER_KEY}%`), notExists(db.select({ x: sql`1` }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.origin, 'plan'), eq(seoTasks.originRef, sql`${seoPlanItems.id}::text`), notInArray(seoTasks.status, ['pendiente', 'esperando']))))))
    .orderBy(sql`${seoPlanItems.status} = 'aprobada' DESC`, seoPlanItems.priority)
    .limit(30);
  return vieneParaCliente(rows).slice(0, 5);
}

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const mesAtras = (now: Date, n: number) => new Date(now.getFullYear(), now.getMonth() - n, 15);
/** Uno por proyecto y mes, lo pida una persona o salga solo. */
export const reportKey = (projectId: string, now: Date) => `informe:${projectId}:${ym(mesAtras(now, 1))}`;

export type Tramo = { from: string; to: string };
/**
 * Una cifra de Rendimiento (por el núcleo) en un periodo y en el anterior. Cada uno, nulo si la fuente no lo cubre entero:
 * tiene que llegar al último día y tener datos del primero, o del mes de antes.
 */
export async function kpiPeriodos(tenantId: string, clientId: string, kpi: string, ahora: Tramo, antes: Tramo): Promise<[number | null, number | null]> {
  const k = kpiProvider();
  const last = await k?.lastDay(tenantId, clientId, kpi);
  if (!k || !last || last < ahora.to) return [null, null];
  const previo = (t: Tramo): Tramo => ({ from: new Date(Date.parse(t.from) - 31 * 86_400_000).toISOString().slice(0, 10), to: t.from });
  const [a, b, haciaA, haciaB] = await k.values(tenantId, clientId, kpi, [ahora, antes, previo(ahora), previo(antes)]);
  return [haciaA == null ? null : a, haciaB == null ? null : b];
}
/** ¿Se han descargado los contactos después del último día? Si no, faltan los de los días finales. */
export const contactosHasta = (l: LeadsSummary | null, hasta: string): boolean => Boolean(l?.connected && l.lastSyncAt && madridToday(new Date(l.lastSyncAt)) > hasta);
const mesEntero = (d: Date): Tramo => ({ from: `${ym(d)}-01`, to: `${ym(d)}-${String(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()).padStart(2, '0')}` });

/** Prepara el borrador del informe del mes pasado y lo deja en la bandeja con aprobación obligatoria. Solo, no escribe uno vacío. */
export async function draftMonthlyReport(tenantId: string, projectId: string, by: { name: string; userId: number | null } | 'sistema', now = new Date()): Promise<{ ok: true; created: boolean } | { ok: false; error: string }> {
  const v = await getLiveView(tenantId, projectId);
  if (!v || !v.clientId) return { ok: false, error: 'El proyecto no tiene cliente.' };
  const [ref, prev] = [mesAtras(now, 1), mesAtras(now, 2)];
  const monthLabel = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(ref);
  const [mes, anterior] = [mesEntero(ref), mesEntero(prev)];
  const contactos = contactosHasta(v.leads, mes.to);
  const m = contactos ? v.leads?.byMonth.find((x) => x.month === ym(ref)) : undefined;
  // Solo se compara si ya llegaban contactos antes de que empezase el mes anterior: si no, puede estar a medias.
  const primero = v.leads?.byMonth[0]?.month;
  const mp = primero && primero < ym(prev) ? (v.leads?.byMonth.find((x) => x.month === ym(prev))?.total ?? 0) : null;
  // Un mes a medias no se cuenta como entero.
  const g = cubre(v.gscCobertura, mes.from, mes.to) ? v.gscMonthly.find((x) => x.month === ym(ref)) : undefined;
  const gp = cubre(v.gscCobertura, anterior.from, mes.to) ? v.gscMonthly.find((x) => x.month === ym(prev)) : undefined;
  const work = v.work.filter((w) => w.doneAt && w.doneAt.slice(0, 7) === ym(ref));
  if (by === 'sistema' && !g && !m && !work.length) return { ok: false, error: `Sin datos ni trabajos de ${monthLabel}: no se prepara.` };
  const [next, calls] = await Promise.all([nextWork(tenantId, projectId).catch(() => [] as string[]), kpiPeriodos(tenantId, v.clientId, 'gbp_calls', mes, anterior).catch(() => [null, null])]);
  const text = monthlyReportText({
    clientName: v.clientName,
    monthLabel,
    leads: { connected: contactos, month: m?.total ?? 0, prev: mp, organic: m?.organico ?? 0, topPages: (v.leads?.byPage ?? []).slice(0, 3).map((p) => ({ url: p.url.replace(/^https?:\/\//, ''), n: p.n })) },
    gsc: { clicks: g?.clicks ?? null, prevClicks: gp?.clicks ?? null, impressions: g?.impressions ?? null },
    calls: { month: calls[0], prev: calls[1] },
    positions: v.positions,
    ai: v.ai,
    work: hechoParaCliente(work),
    pages: hechoPorPagina(work, await projectWebUrl(tenantId, projectId).catch(() => null)),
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

