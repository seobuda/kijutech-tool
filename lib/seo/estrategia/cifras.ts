import 'server-only';

// Estrategia SEO · cifras (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §6). Única fuente del punto de partida, del
// seguimiento y del cierre: siempre 28 días y las mismas claves. Lo que no se sabe va nulo («sin dato»), nunca 0.
import { and, desc, eq, gt, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientLeads, clients, projects, seoReviewReadings, type StrategyFigure } from '@/lib/db/schema';
import { kpiProvider } from '@/lib/core/capabilities';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { brandTokens, host, isBrandQuery } from '@/lib/seo/expediente/rules';
import { ownBrand } from '@/lib/seo/inventario/rules';
import { getLocalView } from '@/lib/seo/local/view';
import { confirmedFacts } from '@/lib/seo/posiciones/posiciones';
import { projectWebUrl } from '@/lib/seo/salud/audit';
import { StrategyError } from '@/lib/seo/estrategia/contrato';

const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const back = (day: string, n: number) => ymd(new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY));

export type Traffic = {
  /** Último día con datos, y primero (para saber si la web es nueva en Search Console). */
  to: string;
  from: string | null;
  propertyId: number;
  clicks: number;
  prevClicks: number | null;
  /** Los mismos 28 días de hace un año y los 28 anteriores (364 días, para que cuadren los días de la semana). */
  lastYear: { clicks: number; prev: number } | null;
  impressions: number;
  position: number | null;
  /** ¿Se han podido quitar las búsquedas de marca? Si no, `clicks` lleva la marca dentro. */
  brandSplit: boolean;
};

/** Clics de Google de 28 días sin las búsquedas con el nombre del cliente. Nulo: sin Search Console o sin datos. */
export async function searchTraffic(tenantId: string, projectId: string, now = new Date()): Promise<Traffic | null> {
  const today = ymd(now);
  const props = (await gscPropertiesForProject(tenantId, projectId)).filter((p) => p.status !== 'inactiva' && p.lastDate);
  const prop = props.sort((a, b) => Number(b.kind === 'dominio') - Number(a.kind === 'dominio') || (b.lastDate ?? '').localeCompare(a.lastDate ?? '') || a.id - b.id)[0];
  if (!prop) return null;
  const to = prop.lastDate! < today ? prop.lastDate! : today;
  // Con la descarga parada más de 10 días, la cifra no es de ahora: mejor «sin dato» que una vieja.
  if (to < back(today, 10)) return null;
  const [p] = await db.select({ name: clients.name, aliases: clients.aliases }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  const [facts, web] = await Promise.all([confirmedFacts(projectId), projectWebUrl(tenantId, projectId)]);
  const domain = (host(web) ?? '').replace(/^www\./, '').split('.')[0];
  const tokens = ownBrand(brandTokens([p?.name ?? '', ...((p?.aliases as string[] | null) ?? []), domain]), facts.services);
  /** Los 28 días que acaban en `end` y los 28 anteriores, sin la marca. */
  const windows = async (end: string) => {
    const mid = back(end, 28);
    const start = back(end, 56);
    const [t] = (await db.execute(sql`
      SELECT coalesce(sum(clicks) FILTER (WHERE date > ${mid}), 0)::int AS cur, coalesce(sum(clicks) FILTER (WHERE date <= ${mid}), 0)::int AS prev,
        coalesce(sum(impressions) FILTER (WHERE date > ${mid}), 0)::int AS imp, sum(pos_sum) FILTER (WHERE date > ${mid}) AS pos, count(*)::int AS days
      FROM gsc_daily_totals WHERE property_id = ${prop.id} AND search_type = 1 AND date > ${start} AND date <= ${end}`)) as unknown as { cur: number; prev: number; imp: number; pos: number | null; days: number }[];
    if (!Number(t?.days)) return null;
    const rows = (await db.execute(sql`
      SELECT q.query, bool_or(coalesce(q.branded, false)) AS branded, coalesce(sum(d.clicks) FILTER (WHERE d.date > ${mid}), 0)::int AS cur, coalesce(sum(d.clicks) FILTER (WHERE d.date <= ${mid}), 0)::int AS prev
      FROM gsc_daily d JOIN gsc_queries q ON q.id = d.query_id
      WHERE d.property_id = ${prop.id} AND d.search_type = 1 AND d.date > ${start} AND d.date <= ${end} AND d.clicks > 0
      GROUP BY q.query`)) as unknown as { query: string; branded: boolean; cur: number; prev: number }[];
    const brand = [...rows].filter((r) => r.branded || isBrandQuery(r.query, tokens));
    const sum = (k: 'cur' | 'prev') => Math.max(0, Number(t[k]) - brand.reduce((a, r) => a + Number(r[k]), 0));
    return { t, clicks: sum('cur'), prev: sum('prev'), branded: brand.length > 0 };
  };
  const now28 = await windows(to);
  if (!now28) return null;
  const { t } = now28;
  const year = prop.firstDate && prop.firstDate <= back(to, 364 + 55) ? await windows(back(to, 364)) : null;
  const imp = Number(t.imp);
  return {
    to,
    from: prop.firstDate,
    propertyId: prop.id,
    clicks: now28.clicks,
    prevClicks: prop.firstDate && prop.firstDate <= back(to, 55) ? now28.prev : null,
    lastYear: year && { clicks: year.clicks, prev: year.prev },
    impressions: imp,
    position: imp > 0 && t.pos != null ? Math.round((Number(t.pos) / imp) * 10) / 10 : null,
    brandSplit: tokens.length > 0 || now28.branded
  };
}

export type Contacts = { value: number; asOf: string; source: string };
/** Contactos de 28 días: solicitudes de formularios desde Google; si no, conversiones de Analytics; si no, llamadas de la ficha. */
export async function contacts28(tenantId: string, clientId: string | null, now = new Date()): Promise<Contacts | null> {
  if (!clientId) return null;
  const today = ymd(now);
  const mine = and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), lte(clientLeads.submittedAt, now));
  const [l] = await db
    .select({ total: sql<number>`count(*)::int`, n: sql<number>`(count(*) filter (where ${clientLeads.channel} = 'organico' and ${clientLeads.submittedAt} > ${new Date(now.getTime() - 28 * DAY).toISOString()}::timestamp))::int` })
    .from(clientLeads)
    .where(and(mine, gt(clientLeads.submittedAt, new Date(now.getTime() - 90 * DAY))));
  if (Number(l?.total)) return { value: Number(l.n), asOf: today, source: 'Formularios que llegan desde Google' };
  const kpi = kpiProvider();
  if (!kpi) return null;
  for (const [key, source] of [['ga4_keyEvents', 'Conversiones de Analytics, de todos los canales'], ['gbp_calls', 'Llamadas desde la ficha de Google']] as const) {
    const last = await kpi.lastDay(tenantId, clientId, key).catch(() => null);
    if (!last) continue;
    const to = last < today ? last : today;
    const [cur, quarter] = await kpi.values(tenantId, clientId, key, [{ from: back(to, 27), to }, { from: back(to, 89), to }]).catch(() => [null, null]);
    // Cero en 90 días casi siempre es que no está configurado: no es una medición fiable.
    if (cur != null && Number(quarter) > 0) return { value: Math.round(cur), asOf: to, source };
  }
  return null;
}

/** Reseñas de la ficha: la lectura más reciente, sea automática o apuntada a mano. */
async function reviews(tenantId: string, projectId: string, now: Date): Promise<{ votes: number; asOf: string } | null> {
  const [local, [manual]] = await Promise.all([
    getLocalView(tenantId, projectId).catch(() => null),
    db.select({ votes: seoReviewReadings.votes, on: seoReviewReadings.takenOn }).from(seoReviewReadings).where(and(eq(seoReviewReadings.tenantId, tenantId), eq(seoReviewReadings.projectId, projectId), lte(seoReviewReadings.takenOn, ymd(now)))).orderBy(desc(seoReviewReadings.takenOn)).limit(1)
  ]);
  const s = local?.client?.snap;
  const auto = s?.votes != null ? { votes: s.votes, asOf: s.takenAt.slice(0, 10) } : null;
  const hand = manual ? { votes: manual.votes, asOf: manual.on } : null;
  return auto && hand ? (hand.asOf > auto.asOf ? hand : auto) : (auto ?? hand);
}

/** Las cuatro cifras de la estrategia. Con ficha de Google, las reseñas ocupan el sitio de las impresiones. */
export async function strategyFigures(tenantId: string, projectId: string, now = new Date()): Promise<StrategyFigure[]> {
  const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
  const [t, c, r, [place]] = await Promise.all([
    searchTraffic(tenantId, projectId, now),
    contacts28(tenantId, p.clientId, now),
    reviews(tenantId, projectId, now),
    p.clientId ? (db.execute(sql`SELECT 1 AS ok FROM seo_local_places WHERE tenant_id = ${tenantId} AND client_id = ${p.clientId} AND role = 'cliente' AND status = 'confirmada' LIMIT 1`) as unknown as Promise<{ ok: number }[]>) : Promise.resolve([] as { ok: number }[])
  ]);
  const gsc = t ? null : 'Search Console sin conectar o sin datos recientes';
  const clicks: StrategyFigure = { key: 'clics', label: 'Visitas desde Google al mes', value: t?.clicks ?? null, unit: 'clics', asOf: t?.to ?? null, note: gsc ?? (t!.brandSplit ? 'Sin contar la marca' : 'Con la marca: no se ha podido separar') };
  const position: StrategyFigure = { key: 'posicion', label: 'Posición media', value: t?.position ?? null, unit: 'posicion', asOf: t?.to ?? null, note: gsc };
  const contacts: StrategyFigure = { key: 'contactos', label: 'Contactos al mes', value: c?.value ?? null, unit: 'contactos', asOf: c?.asOf ?? null, note: c?.source ?? 'No se miden contactos' };
  if (place || r) return [clicks, position, contacts, { key: 'resenas', label: 'Reseñas en Google', value: r?.votes ?? null, unit: 'resenas', asOf: r?.asOf ?? null, note: r ? null : 'Sin lectura de la ficha' }];
  return [clicks, { key: 'impresiones', label: 'Veces que sales en Google al mes', value: t?.impressions ?? null, unit: 'impresiones', asOf: t?.to ?? null, note: gsc }, position, contacts];
}
