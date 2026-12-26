import 'server-only';

// SEO v2 · simulador de DataForSEO para la cuenta DEMO (26 dic 2026, auditoría G5). Cumple el mismo contrato que la fuente
// real (lib/core/capabilities.ts, SerpSource), con coste 0 y sin salir a internet. Solo contesta a la cuenta DEMO: lo decide el
// envoltorio por cuenta del núcleo y, por si alguien lo llama directamente, cada función lo vuelve a comprobar.
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { registerDemoSerp, type SerpSource } from '@/lib/core/capabilities';
import { demoEnabled, demoMode } from '@/lib/core/demo';
import { providerUnavailable } from '@/lib/core/provider-errors';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoGeogridPoints, seoGeogridRuns, seoRankChecks, seoRankKeywords } from '@/lib/db/schema';
import { between, failureOf, ideasFor, linksOf, localPackFor, monthlyFor, organicFor, rankOnMap, RIVALS, rnd, volumeFor, type Own } from '@/lib/seo/demo/reglas';

type Site = { domain: string; title: string };
async function guard(tenantId: string, text = ''): Promise<'vacio' | null> {
  if ((await demoMode(tenantId)) !== 'demo') throw new Error('El simulador solo contesta a la cuenta DEMO');
  const f = failureOf(text);
  if (f === 'saldo') throw providerUnavailable('dataforseo', 'DataForSEO en pausa: sin saldo (simulado)', null);
  if (f === 'error') throw new Error('DataForSEO: error simulado');
  return f;
}
const sites = async (tenantId: string): Promise<Site[]> => {
  const rows = await db.select({ domain: projects.domain, name: projects.name, client: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.tenantId, tenantId), eq(projects.status, 'active')));
  return rows.flatMap((r) => (r.domain ? [{ domain: r.domain.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''), title: r.client ?? r.name }] : []));
};
/** De qué cliente es la búsqueda: el que la sigue; si nadie la sigue, el que más encaje por un reparto estable. */
async function siteFor(tenantId: string, keyword: string, projectId?: string): Promise<Site | null> {
  const all = await sites(tenantId);
  if (!all.length) return null;
  const [p] = projectId
    ? await db.select({ domain: projects.domain }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1)
    : await db.select({ domain: projects.domain }).from(seoRankKeywords).innerJoin(projects, eq(projects.id, seoRankKeywords.projectId)).where(and(eq(seoRankKeywords.tenantId, tenantId), sql`lower(${seoRankKeywords.keyword}) = ${keyword.toLowerCase()}`)).limit(1);
  return all.find((s) => p?.domain?.includes(s.domain)) ?? all[Math.floor(rnd(keyword) * all.length)];
}
const own = (s: Site | null, keyword: string): Own => (s ? { domain: s.domain, url: `https://${s.domain}/${keyword.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}/` } : null);

export const demoSerpSource: SerpSource = {
  isConnected: async (t) => (await demoMode(t)) === 'demo',
  search: async (t, q) => {
    if (await guard(t, q.keyword)) return { organic: [], localPack: [], costUsd: 0 };
    const s = await siteFor(t, q.keyword);
    const now = new Date();
    return { organic: organicFor(q.keyword, own(s, q.keyword), now, q.depth ?? 10), localPack: localPackFor(q.keyword, s, now).map(({ paid: _p, ...x }) => x), costUsd: 0 };
  },
  // La tarea es solo un identificador: al recogerla se busca su búsqueda en la base, así sobrevive a un reinicio.
  postTasks: async (t, tasks) => {
    await guard(t, '');
    return tasks.map((x) => (failureOf(x.keyword) === 'error' ? { tag: x.tag, id: null, costUsd: 0, error: 'Error simulado' } : { tag: x.tag, id: `demo-${randomUUID()}`, costUsd: 0, error: null }));
  },
  getTask: async (t, id) => {
    await guard(t, '');
    const [r] = await db.select({ keyword: seoRankKeywords.keyword, projectId: seoRankKeywords.projectId }).from(seoRankChecks).innerJoin(seoRankKeywords, eq(seoRankKeywords.id, seoRankChecks.keywordId)).where(and(eq(seoRankChecks.taskId, id), eq(seoRankChecks.tenantId, t))).limit(1);
    if (!r) return { status: 'error', error: 'Tarea simulada desconocida' };
    if (failureOf(r.keyword) === 'vacio') return { status: 'hecha', organic: [], localPack: [], aio: { present: false, domains: [] }, features: [] };
    const now = new Date();
    const s = await siteFor(t, r.keyword, r.projectId);
    const organic = organicFor(r.keyword, own(s, r.keyword), now, 100).map(({ rank, domain, url }) => ({ rank, domain, url }));
    const aio = rnd(`aio|${r.keyword}`) > 0.55;
    return { status: 'hecha', organic, localPack: localPackFor(r.keyword, s, now).map(({ rank, title, domain, paid }) => ({ rank, title, domain, paid })), aio: { present: aio, domains: aio ? organic.slice(0, 3).map((o) => o.domain) : [] }, features: aio ? ['ai_overview', 'people_also_ask'] : ['people_also_ask'] };
  },
  locations: async (t) => {
    await guard(t);
    return [{ name: 'Spain', type: 'Country' }, { name: 'Zaragoza,Aragon,Spain', type: 'City' }, { name: 'Girona,Catalonia,Spain', type: 'City' }, { name: 'Santander,Cantabria,Spain', type: 'City' }, { name: 'Valladolid,Castile and Leon,Spain', type: 'City' }];
  },
  postMapsTasks: async (t, tasks) => {
    await guard(t, '');
    return tasks.map((x) => ({ tag: x.tag, id: `demo-${randomUUID()}`, costUsd: 0, error: null }));
  },
  getMapsTask: async (t, id) => {
    await guard(t, '');
    const [r] = await db.select({ keyword: seoGeogridRuns.keyword, projectId: seoGeogridRuns.projectId, lat: seoGeogridPoints.lat, lng: seoGeogridPoints.lng, cid: sql<string | null>`(SELECT cid FROM seo_local_places p WHERE p.id = ${seoGeogridRuns.placeRowId})` }).from(seoGeogridPoints).innerJoin(seoGeogridRuns, eq(seoGeogridRuns.id, seoGeogridPoints.runId)).where(and(eq(seoGeogridPoints.taskId, id), eq(seoGeogridPoints.tenantId, t))).limit(1);
    if (!r) return { status: 'error', error: 'Tarea simulada desconocida' };
    const s = await siteFor(t, r.keyword, r.projectId);
    const mine = rankOnMap(r.keyword, `${r.lat},${r.lng}`, new Date());
    return {
      status: 'hecha',
      items: Array.from({ length: 20 }, (_, i) =>
        s && i + 1 === mine
          ? { rank: i + 1, cid: r.cid, placeId: null, title: s.title, domain: s.domain, rating: 4.6, votes: 84, category: 'Negocio (DEMO)' }
          : { rank: i + 1, cid: `9000${between(`${r.keyword}${i}`, 1000, 9999)}${i}`, placeId: null, title: `Negocio inventado ${between(`${r.keyword}${i}`, 1, 90)}`, domain: RIVALS[i % RIVALS.length], rating: between(`g${i}${r.keyword}`, 36, 50) / 10, votes: between(`h${i}${r.keyword}`, 4, 400), category: 'Negocio (DEMO)' }
      )
    };
  },
  volumes: async (t, keywords) => {
    const empty = await guard(t, keywords.join(' '));
    return { volumes: new Map(keywords.map((k) => [k, empty ? null : volumeFor(k)])), costUsd: 0 };
  },
  keywordIdeas: async (t, seeds) => {
    if (await guard(t, seeds.join(' '))) return { ideas: [], costUsd: 0 };
    const now = new Date();
    return { ideas: ideasFor(seeds).map((keyword) => ({ keyword, volume: volumeFor(keyword), cpc: between(`c|${keyword}`, 20, 380) / 100, competition: ['LOW', 'MEDIUM', 'HIGH'][between(`p|${keyword}`, 0, 2)], monthly: monthlyFor(keyword, now) })), costUsd: 0 };
  },
  aiAnswer: async (t, q) => {
    if (await guard(t, q.question)) return { text: '', sources: [], brands: [], costUsd: 0 };
    const s = await siteFor(t, q.question);
    const named = Boolean(s && rnd(`${q.assistant}|${q.question}`) > 0.5);
    const brands = [...(named ? [s!.title] : []), 'Negocio inventado 7', 'Negocio inventado 21'];
    return { text: `Respuesta simulada (DEMO). Opciones que se suelen citar: ${brands.join(', ')}.`, sources: [...(named ? [`https://${s!.domain}/`] : []), `https://${RIVALS[between(q.question, 0, 8)]}/guia`], brands, costUsd: 0 };
  },
  links: {
    summary: async (t, domain) => ((await guard(t, domain)) ? { summary: { backlinks: 0, referringDomains: 0, rank: null, spamScore: null }, costUsd: 0 } : { summary: linksOf(domain), costUsd: 0 }),
    intersection: async (t, targets, _exclude, limit) => {
      await guard(t, targets.join(' '));
      return { domains: Array.from({ length: Math.min(limit, 14) }, (_, i) => ({ domain: `medio-inventado-${i + 1}.example`, rank: between(`m${i}`, 80, 460), linksTo: targets.filter((x) => rnd(`${x}${i}`) > 0.4) })).filter((d) => d.linksTo.length > 0), costUsd: 0 };
    },
    newLost: async (t, domain, fromYmd) => {
      await guard(t, domain);
      const from = new Date(`${fromYmd.slice(0, 7)}-01T00:00:00Z`);
      const now = new Date();
      const months: { month: string; newDomains: number; lostDomains: number }[] = [];
      for (const d = from; d <= now && months.length < 24; d.setUTCMonth(d.getUTCMonth() + 1)) {
        const month = d.toISOString().slice(0, 7);
        months.push({ month, newDomains: between(`n${domain}${month}`, 0, 9), lostDomains: between(`l${domain}${month}`, 0, 5) });
      }
      return { months, costUsd: 0 };
    },
    referringDomains: async (t, domain, limit) => {
      await guard(t, domain);
      const total = linksOf(domain).referringDomains;
      return { domains: Array.from({ length: Math.min(limit, total) }, (_, i) => `medio-inventado-${i + 1}.example`), total, costUsd: 0 };
    }
  }
};

/** Solo con SEO_DEMO=1. En producción no se registra y la fuente real queda como siempre. */
export function registerDemo(): void {
  if (demoEnabled()) registerDemoSerp({ modeOf: demoMode, source: demoSerpSource });
}
