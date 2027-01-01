import 'server-only';

// Estrategia SEO · temas reales para cada apuesta (26 dic 2026). Salen de lo que Brain ya sabe (servicios confirmados, mapa de
// contenidos, hallazgos, ficha, enlaces), sin llamadas externas. No se repite lo que ya tiene brief, artículo aprobado,
// propuesta en Arreglos o sitio en la estrategia en marcha.
import { and, asc, desc, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { findings, seoArticles, seoBriefs, seoContentPages, seoCycles, seoCycleSlots, seoDemand, seoLinkSnapshots, seoLinkSuggestions, seoPlanItems, seoTopics } from '@/lib/db/schema';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { getLocalView } from '@/lib/seo/local/view';
import { reviewsBehind } from '@/lib/seo/local/ficha-rules';
import { FOUNDATIONS } from '@/lib/seo/estrategia/caso-rules';
import type { PoolTopic, Pools } from '@/lib/seo/estrategia/propuesta-rules';

const nf = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pathOf = (u: string) => u.replace(/^https?:\/\/[^/]+/, '') || '/';
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Páginas del mapa de contenidos con lo que hace falta para elegir. */
export const contentPages = (tenantId: string, projectId: string) =>
  db.select().from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true))).orderBy(desc(sql`coalesce(${seoContentPages.clicks}, 0)`), asc(seoContentPages.urlHash)).limit(3000);
type Page = Awaited<ReturnType<typeof contentPages>>[number];

/** Servicios confirmados sin página para contratar. Sin mapa de contenidos no se afirma nada. */
export const servicesMissing = (services: string[], pages: Page[]) => (pages.length ? services.filter((s) => !pages.some((p) => (p.pageType === 'transaccional' || p.role === 'servicio') && p.service === s && p.indexable)) : []);
export const servicePages = (pages: Page[]) => pages.filter((p) => p.pageType === 'transaccional' && p.service && p.indexable && (p.clicks ?? 0) > 0);

type Idea = { keyword: string; volume: number | null };
/** Búsquedas sacadas de sus servicios o de sus temas que nadie ha descartado. */
export const ideasConDemanda = (tenantId: string, projectId: string): Promise<Idea[]> =>
  db.select({ keyword: seoDemand.keyword, volume: seoDemand.volume }).from(seoDemand).where(and(eq(seoDemand.tenantId, tenantId), eq(seoDemand.projectId, projectId), eq(seoDemand.origin, 'idea'), inArray(seoDemand.status, ['nueva', 'seguida']), gte(seoDemand.volume, 20))).orderBy(desc(seoDemand.volume)).limit(300);
/** Las que ninguna página responde: ni el título, ni el H1, ni su búsqueda principal llevan todas sus palabras. */
export function demandaSinPagina(ideas: Idea[], pages: Pick<Page, 'title' | 'h1' | 'mainQuery'>[], max = 40): Idea[] {
  if (!pages.length) return [];
  const textos = pages.map((p) => new Set(keywordKey([p.title, p.h1, p.mainQuery].filter(Boolean).join(' ')).split(' ')));
  return ideas.filter((i) => { const ps = keywordKey(i.keyword).split(' ').filter(Boolean); return ps.length > 1 && !textos.some((t) => ps.every((w) => t.has(w))); }).slice(0, max);
}

/** Destinos con enlaces internos propuestos, el más prioritario primero. */
export async function linkTargetsOf(tenantId: string, projectId: string): Promise<{ id: string; url: string; title: string | null; n: number }[]> {
  return db
    .select({ id: seoContentPages.id, url: seoContentPages.url, title: seoContentPages.title, n: sql<number>`count(*)::int` })
    .from(seoLinkSuggestions)
    .innerJoin(seoContentPages, eq(seoContentPages.id, seoLinkSuggestions.toPage))
    .where(and(eq(seoLinkSuggestions.tenantId, tenantId), eq(seoLinkSuggestions.projectId, projectId), eq(seoLinkSuggestions.status, 'propuesto'), eq(seoContentPages.active, true)))
    .groupBy(seoContentPages.id)
    .orderBy(asc(sql`min(${seoLinkSuggestions.priority})`), desc(sql`count(*)`), asc(seoContentPages.urlHash))
    .limit(60);
}

export type ProfileInfo = { gaps: { key: string; label: string; title: string }[]; votes: number | null; rivalVotes: number | null };
/** Lo que le falta a la ficha según la última lectura. Nulo: sin ficha confirmada o sin lectura. */
export async function profileOf(tenantId: string, projectId: string): Promise<ProfileInfo | null> {
  const v = await getLocalView(tenantId, projectId).catch(() => null);
  const s = v?.client?.snap;
  if (!s) return null;
  const gaps = [
    ...(s.isClaimed === false ? [{ key: 'reclamar', label: 'reclamarla', title: 'Reclamar la ficha de Google' }] : []),
    ...(!s.category ? [{ key: 'categoria', label: 'categoría principal', title: 'Poner la categoría principal de la ficha' }] : []),
    ...(!s.phone ? [{ key: 'telefono', label: 'teléfono', title: 'Poner el teléfono en la ficha' }] : []),
    ...(!s.domain ? [{ key: 'web', label: 'enlace a la web', title: 'Enlazar la web desde la ficha' }] : []),
    ...(!s.hours || !Object.keys(s.hours).length ? [{ key: 'horario', label: 'horario', title: 'Poner el horario en la ficha' }] : []),
    ...(!s.additionalCategories.length ? [{ key: 'categorias', label: 'categorías secundarias', title: 'Añadir las categorías secundarias de la ficha' }] : [])
  ];
  const pt = (x: { rating: number | null; votes: number | null; takenAt: string }) => ({ rating: x.rating, votes: x.votes, takenAt: x.takenAt });
  return { gaps, votes: s.votes, rivalVotes: reviewsBehind(pt(s), v!.competitors.flatMap((c) => (c.snap ? [pt(c.snap)] : []))).medianVotes };
}

export type PoolInput = {
  services: string[];
  zone: string | null;
  profile: ProfileInfo | null;
  /** Claves de cimientos que hacen falta, por orden. */
  foundations: string[];
  /** ¿Incluir en los cimientos lo grave e importante que espera en Arreglos? */
  withPlanItems: boolean;
  /** Líneas que continúan: sus trabajos aún sin empezar no cuentan como ocupados. */
  carryLines?: string[];
  /** Temas quitados al revisar, por su clave o por su título. */
  excludeTopics?: string[];
};

export async function loadPools(tenantId: string, projectId: string, i: PoolInput): Promise<Pools> {
  const [pages, open, briefs, articles, plan, reserved, topics, demand, targets, [snap]] = await Promise.all([
    contentPages(tenantId, projectId),
    db.select({ id: findings.id, kind: findings.kind, url: findings.url, query: findings.query, evidence: findings.evidence }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), eq(findings.status, 'abierto'), inArray(findings.kind, ['seo.striking_distance', 'seo.content_decay', 'seo.zone_page_missing', 'seo.service_page_missing']))).orderBy(asc(findings.id)),
    db.select({ k: seoBriefs.keyword, url: seoBriefs.targetUrl }).from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.projectId, projectId), ne(seoBriefs.status, 'archivado'))),
    db.select().from(seoArticles).where(and(eq(seoArticles.tenantId, tenantId), eq(seoArticles.projectId, projectId), ne(seoArticles.decision, 'descartada'))).orderBy(desc(seoArticles.value), asc(seoArticles.id)),
    db.select().from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), inArray(seoPlanItems.status, ['pendiente', 'aprobada']))).orderBy(asc(seoPlanItems.priority), desc(seoPlanItems.score)),
    db
      .select({ lineId: seoCycleSlots.lineId, status: seoCycleSlots.status, keyword: seoCycleSlots.keyword, url: seoCycleSlots.targetUrl, topicKey: seoCycleSlots.topicKey })
      .from(seoCycleSlots)
      .innerJoin(seoCycles, eq(seoCycles.id, seoCycleSlots.cycleId))
      .where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.projectId, projectId), eq(seoCycles.status, 'activo'), ne(seoCycleSlots.status, 'saltado'))),
    db.select().from(seoTopics).where(and(eq(seoTopics.tenantId, tenantId), eq(seoTopics.projectId, projectId), eq(seoTopics.status, 'activo'), isNull(seoTopics.url))).orderBy(desc(sql`coalesce((${seoTopics.metrics}->>'valor')::float, 1) * greatest(coalesce((${seoTopics.metrics}->>'impresiones')::float, 0), coalesce((${seoTopics.metrics}->>'volumen')::float, 0))`), asc(seoTopics.topicKey)).limit(80),
    db.select({ key: seoDemand.keywordKey, volume: seoDemand.volume }).from(seoDemand).where(and(eq(seoDemand.tenantId, tenantId), eq(seoDemand.projectId, projectId))).limit(3000),
    linkTargetsOf(tenantId, projectId),
    db.select({ gap: seoLinkSnapshots.gap }).from(seoLinkSnapshots).where(and(eq(seoLinkSnapshots.tenantId, tenantId), eq(seoLinkSnapshots.projectId, projectId), eq(seoLinkSnapshots.isClient, true))).orderBy(desc(seoLinkSnapshots.month)).limit(1)
  ]);
  const ideas = await ideasConDemanda(tenantId, projectId);
  const volume = new Map(demand.map((d) => [d.key, d.volume]));
  const busy = reserved.filter((r) => !(i.carryLines ?? []).includes(r.lineId) || ['encargado', 'hecho'].includes(r.status));
  // Ocupado: búsquedas por su clave y páginas por su dirección.
  const takenK = new Set([...briefs.map((b) => keywordKey(b.k)), ...articles.filter((a) => a.decision === 'aprobada').map((a) => a.dedupeKey), ...busy.flatMap((r) => (r.keyword ? [keywordKey(r.keyword)] : []))]);
  const takenU = new Set([...briefs, ...busy].flatMap((x) => (x.url ? [x.url] : [])));
  const takenT = new Set([...busy.flatMap((r) => (r.topicKey ? [r.topicKey] : [])), ...(i.excludeTopics ?? [])]);
  // Un hallazgo ya aprobado en Arreglos tiene su camino; lo pendiente se puede adelantar aquí.
  const takenF = new Set(plan.filter((p) => p.status === 'aprobada').flatMap((p) => p.findingIds));
  const make = (t: Partial<PoolTopic> & Pick<PoolTopic, 'key' | 'title' | 'why'>): PoolTopic => ({ keyword: null, topicKey: null, targetUrl: null, findingIds: [], week: null, ...t, title: t.title.slice(0, 280) });
  const free = (t: PoolTopic) => !takenT.has(t.key) && !takenT.has(t.title) && !(t.topicKey && takenT.has(t.topicKey)) && !(t.keyword && takenK.has(keywordKey(t.keyword))) && !(t.targetUrl && takenU.has(t.targetUrl)) && !t.findingIds.some((f) => takenF.has(f));
  const byKind = (k: string) => open.filter((f) => f.kind === k);
  const vol = (k: string) => volume.get(keywordKey(k)) ?? null;
  const volWhy = (k: string) => (vol(k) ? ` ${nf(vol(k)!)} búsquedas al mes.` : '');

  const missing = servicesMissing(i.services, pages);
  const servicio = missing.map((s) => make({ key: `servicio:${keywordKey(s)}`, title: `Página de ${s}`, keyword: s, findingIds: byKind('seo.service_page_missing').filter((f) => f.query === s).map((f) => f.id), why: `Es un servicio confirmado y no tiene página propia.${volWhy(s)}`, volume: vol(s) }));

  const strike = new Map<string, PoolTopic>();
  for (const f of [...byKind('seo.striking_distance')].sort((a, b) => (num((b.evidence as Record<string, unknown>).clicsMes) ?? 0) - (num((a.evidence as Record<string, unknown>).clicsMes) ?? 0))) {
    if (!f.url || !f.query) continue;
    const e = f.evidence as Record<string, unknown>;
    const old = strike.get(f.url);
    if (old) old.findingIds.push(f.id);
    else strike.set(f.url, make({ key: `refuerzo:${f.url}`.slice(0, 300), title: `Reforzar ${pathOf(f.url)} para «${f.query}»`, keyword: f.query, targetUrl: f.url, findingIds: [f.id], why: `Está en el puesto ${nf(num(e.posicion) ?? 0)}, con ${nf(num(e.impresiones) ?? 0)} apariciones en 90 días.`, impressions90: num(e.impresiones), position: num(e.posicion) }));
  }

  const zona = byKind('seo.zone_page_missing').flatMap((f) => {
    const e = f.evidence as Record<string, unknown>;
    const kw = String(f.query ?? e.keyword ?? '').trim();
    return kw.length < 3 ? [] : [make({ key: `zona:${keywordKey(kw)}`, title: `Página de «${kw}»`, keyword: kw, findingIds: [f.id], why: `Se busca${e.town ? ` en ${String(e.town)}` : ''} y no hay página que responda.${volWhy(kw)}`, volume: vol(kw) })];
  });

  const recupera = byKind('seo.content_decay').flatMap((f) => {
    if (!f.url) return [];
    const e = f.evidence as Record<string, unknown>;
    const page = pages.find((p) => p.url === f.url);
    const kw = (page?.mainQuery ?? page?.h1 ?? page?.title ?? '').trim();
    return kw.length < 3 ? [] : [make({ key: `recuperar:${f.url}`.slice(0, 300), title: `Poner al día ${pathOf(f.url)}`, keyword: kw.slice(0, 200), targetUrl: f.url, findingIds: [f.id], why: `Ha pasado de ${nf(num(e.antes) ?? 0)} a ${nf(num(e.ahora) ?? 0)} visitas en 90 días.`, position: page?.position ?? null, impressions90: page?.impressions ?? null })];
  });

  const seen = new Set<string>();
  const contenido = [
    ...articles.filter((a) => a.decision === 'propuesta' && a.kind === 'nuevo').map((a) => make({ key: `articulo:${a.dedupeKey}`, title: a.title, keyword: a.keyword, topicKey: a.topicKey, why: a.why, volume: vol(a.keyword) })),
    ...topics.filter((t) => !(t.metrics as Record<string, unknown>).esMarca).map((t) => make({ key: `tema:${t.topicKey}`, title: capital(t.name), keyword: t.name, topicKey: t.topicKey, why: num(t.metrics.impresiones) ? `${nf(num(t.metrics.impresiones)!)} apariciones en 90 días y ninguna página propia.` : `Nadie en la web responde a esto.${volWhy(t.name)}`, volume: vol(t.name) ?? num(t.metrics.volumen) })),
    ...demandaSinPagina(ideas, pages).map((d) => make({ key: `idea:${keywordKey(d.keyword)}`.slice(0, 300), title: capital(d.keyword), keyword: d.keyword, why: `Se busca ${nf(d.volume ?? 0)} veces al mes y ninguna página lo responde.`, volume: d.volume }))
  ].filter((t) => {
    const k = keywordKey(t.keyword!);
    return !seen.has(k) && Boolean(seen.add(k));
  });

  const ficha = i.profile?.gaps.length
    ? [...i.profile.gaps.map((g) => make({ key: `ficha:${g.key}`, title: g.title, why: 'Falta en la última lectura de la ficha.' })), make({ key: 'ficha:servicios', title: 'Repasar servicios y descripción de la ficha', why: 'Tienen que decir lo mismo que la web.' }), make({ key: 'ficha:fotos', title: 'Poner fotos recientes en la ficha', why: 'Es lo primero que se mira al elegir.' })]
    : [];
  const enlaces = targets.map((t) => make({ key: `enlaces:${t.id}`, title: `Enlaces hacia ${pathOf(t.url)}`, targetUrl: t.url, why: `${t.n} ${t.n === 1 ? 'página propia puede' : 'páginas propias pueden'} enlazarla y no lo hacen.` }));
  const conversion = servicePages(pages).map((p) => make({ key: `conversion:${p.id}`, title: `Revisar el contacto en ${pathOf(p.url)}`, targetUrl: p.url, why: `Recibe ${nf(p.clicks ?? 0)} visitas en 90 días.` }));
  const autoridad = [...(snap?.gap ?? [])].sort((a, b) => b.linksTo.length - a.linksTo.length || (b.rank ?? 0) - (a.rank ?? 0)).slice(0, 40).map((g) => make({ key: `enlace:${g.domain}`.slice(0, 80), title: `Conseguir un enlace de ${g.domain}`, why: `Enlaza a ${g.linksTo.length === 1 ? 'un competidor' : `${g.linksTo.length} competidores`}.` }));
  const base = [
    ...i.foundations.map((k) => make({ key: k, title: FOUNDATIONS[k].title, why: FOUNDATIONS[k].why })),
    ...(i.withPlanItems ? plan.filter((p) => p.status === 'pendiente' && p.origin === 'reglas' && p.priority <= 2).map((p) => make({ key: `plan:${p.id}`, title: p.title, targetUrl: p.urls.length === 1 ? p.urls[0] : null, why: p.priority === 1 ? 'Es lo más urgente de Arreglos.' : 'Es importante y espera en Arreglos.', hours: Number(p.estHours) })) : [])
  ];
  return { cimientos: base.filter((t) => !takenT.has(t.key) && !takenT.has(t.title)), paginas_servicio: servicio.filter(free), refuerzo_al_alcance: [...strike.values()].filter(free), enlazado_interno: enlaces.filter(free), local_ficha_resenas: ficha.filter(free), paginas_servicio_zona: zona.filter(free), recuperacion_contenido: recupera.filter(free), conversion: conversion.filter(free), contenido_cadencia: contenido.filter(free), autoridad_enlaces: autoridad.filter(free) };
}
