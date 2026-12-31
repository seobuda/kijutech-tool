import 'server-only';

// SEO · lo que Brain necesita para crear una página, unir dos o poner datos para Google: de qué trata, cómo le va a cada una y
// quién es el negocio. Sale de los hallazgos, de Search Console y del último rastreo. El módulo Web no lo puede preguntar.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlLinks, crawlRuns, findings, projects, type SeoPlanItem } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { projectWebUrl } from '@/lib/core/project-web';
import { comoObjeto, datosNegocio } from '@/lib/seo/salud/negocio';
import { busquedaDelTexto } from '@/lib/seo/tareas/comprobar-rules';

export type Encargo = { input: Record<string, unknown>; paginas: number };
/** Las que dejan un borrador: aceptarlas no cierra la tarea, porque la página todavía no está publicada. */
export const DEJA_BORRADOR = new Set(['pagina_servicio', 'pagina_zona', 'traducir']);
export const DE_PAGINA = new Set([...DEJA_BORRADOR, 'unir', 'negocio', 'servicio', 'respuesta']);
const MAX = 20;

export type Hallado = { kind: string; url: string | null; query: string | null; evidence: Record<string, unknown> };
async function hallados(item: SeoPlanItem): Promise<Hallado[]> {
  if (!item.findingIds.length) return [];
  const rows = await db.select({ kind: findings.kind, url: findings.url, query: findings.query, evidence: findings.evidence }).from(findings).where(and(eq(findings.tenantId, item.tenantId), eq(findings.projectId, item.projectId), inArray(findings.id, item.findingIds)));
  return rows.map((r) => ({ ...r, evidence: (r.evidence ?? {}) as Record<string, unknown> }));
}
const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const textos = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((x) => texto(x) ?? []) : []);

export type Nueva = { tema: string; busqueda: string | null; busquedas: string[]; zona?: string; encargo?: string };
/** Las páginas que faltan. PURO. */
export function nuevasDe(receta: string, item: { title: string; description: string }, hs: Hallado[]): Nueva[] {
  const out = hs.flatMap((h): Nueva[] => {
    const e = h.evidence;
    if (receta === 'pagina_zona') {
      const [tema, zona] = [texto(e.keyword) ?? h.query, texto(e.town)];
      return h.kind === 'seo.zone_page_missing' && tema && zona ? [{ tema, busqueda: tema, busquedas: [tema], zona }] : [];
    }
    // El nombre de un servicio de la ficha no es una búsqueda: nadie ha dicho que se busque así.
    if (h.kind === 'seo.service_page_missing') { const tema = texto(e.servicio) ?? h.query; return tema ? [{ tema, busqueda: null, busquedas: [] }] : []; }
    if (h.kind !== 'seo.topic_new_page' && h.kind !== 'seo.demand_no_page') return [];
    const tema = texto(e.tema) ?? h.query;
    return tema ? [{ tema, busqueda: textos(e.busquedas)[0] ?? h.query, busquedas: [...new Set([...textos(e.busquedas), ...(h.query ? [h.query] : [])])] }] : [];
  });
  const busqueda = busquedaDelTexto(item.description);
  // De la estrategia: no hay hallazgo, pero el encargo dice la búsqueda.
  if (!hs.length && receta === 'pagina_servicio' && busqueda) out.push({ tema: busqueda, busqueda, busquedas: [busqueda], encargo: `${item.title}\n${item.description}`.slice(0, 4000) });
  return [...new Map(out.map((n) => [n.tema.toLowerCase(), n])).values()].slice(0, MAX);
}
/** Las páginas que compiten entre sí. Las de zona casi iguales no entran: ahí se escribe algo propio, no se unen. PURO. */
export function gruposDe(urls: string[], hs: Hallado[]): { paginas: string[]; busqueda: string | null }[] {
  const de = hs.map((h) => {
    const e = h.evidence;
    const paginas = h.kind === 'seo.cannibalization' || h.kind === 'seo.serp_same_intent' ? textos(e.paginas) : h.kind === 'seo.duplicate_content' ? textos(e.urls) : h.kind === 'seo.near_duplicate' ? textos([h.url, e.other]) : [];
    return { paginas: [...new Set(paginas)], busqueda: h.query };
  });
  if (!hs.length && urls.length <= 4) de.push({ paginas: urls, busqueda: null });
  // Una página que ya sale en otro grupo no se retira dos veces.
  const vistas = new Set<string>();
  return de.filter((g) => {
    if (g.paginas.length < 2 || g.paginas.length > 6 || g.paginas.some((p) => vistas.has(p))) return false;
    g.paginas.forEach((p) => vistas.add(p));
    return true;
  }).slice(0, MAX);
}

export type ComoVa = { url: string; clics: number; impresiones: number; posicion: number | null; enlaces: number };
/** Clics, apariciones y puesto de los últimos 90 días, y desde cuántas páginas de la web se enlaza cada una. */
export async function comoVan(tenantId: string, projectId: string, urls: string[]): Promise<Map<string, ComoVa>> {
  const out = new Map(urls.map((url): [string, ComoVa] => [url, { url, clics: 0, impresiones: 0, posicion: null, enlaces: 0 }]));
  if (!urls.length) return out;
  const de = new Map(urls.map((u) => [sha1(u), u]));
  const claves = [...de.keys()];
  const props = (await gscPropertiesForProject(tenantId, projectId)).map((p) => p.id);
  const en = (xs: (string | number)[]) => sql.join(xs.map((x) => sql`${x}`), sql`, `);
  const rows = props.length ? ((await db.execute(sql`
    SELECT p.url_hash, sum(d.clicks)::int AS clics, sum(d.impressions)::int AS impresiones, sum(d.pos_sum) / nullif(sum(d.impressions), 0) AS posicion
    FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id
    WHERE d.property_id IN (${en(props)}) AND d.search_type = 1 AND d.date >= current_date - 93 AND p.url_hash IN (${en(claves)})
    GROUP BY p.url_hash`)) as unknown as { url_hash: string; clics: number; impresiones: number; posicion: number | null }[]) : [];
  for (const r of rows) Object.assign(out.get(de.get(r.url_hash)!)!, { clics: Number(r.clics), impresiones: Number(r.impresiones), posicion: r.posicion == null ? null : Math.round(Number(r.posicion) * 10) / 10 });
  const [run] = await db.select({ id: crawlRuns.id }).from(crawlRuns).where(and(eq(crawlRuns.tenantId, tenantId), eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'))).orderBy(desc(crawlRuns.finishedAt)).limit(1);
  if (run) {
    const ls = await db.select({ to: crawlLinks.toHash, n: sql<number>`count(distinct ${crawlLinks.fromHash})::int` }).from(crawlLinks).where(and(eq(crawlLinks.runId, run.id), inArray(crawlLinks.toHash, claves), sql`${crawlLinks.fromHash} <> ${crawlLinks.toHash}`)).groupBy(crawlLinks.toHash);
    for (const l of ls) out.get(de.get(l.to)!)!.enlaces = Number(l.n);
  }
  return out;
}

/** El encargo para esa habilidad, o null si no hay nada que darle. `urls`: las que nadie ha marcado como hechas. */
export async function encargoDePagina(receta: string, item: SeoPlanItem, urls: string[]): Promise<Encargo | null> {
  if (receta === 'traducir') {
    const pages = (await hallados(item)).flatMap((h) => (h.kind === 'web.sin_traducir' && h.url && urls.includes(h.url) ? textos(h.evidence.faltan).map((idioma) => ({ url: h.url!, idioma })) : [])).slice(0, MAX);
    return pages.length ? { input: { pages }, paginas: pages.length } : null;
  }
  if (DEJA_BORRADOR.has(receta)) {
    const nuevas = nuevasDe(receta, item, await hallados(item));
    return nuevas.length ? { input: { nuevas }, paginas: nuevas.length } : null;
  }
  if (!urls.length) return null;
  if (receta === 'unir') {
    const grupos = gruposDe(urls, await hallados(item));
    const van = await comoVan(item.tenantId, item.projectId, [...new Set(grupos.flatMap((g) => g.paginas))]);
    return grupos.length ? { input: { grupos: grupos.map((g) => ({ busqueda: g.busqueda, paginas: g.paginas.map((u) => van.get(u)!) })) }, paginas: grupos.reduce((n, g) => n + g.paginas.length - 1, 0) } : null;
  }
  if (receta === 'respuesta') {
    const de = new Map((await hallados(item)).map((h) => [h.url, h.query]));
    return { input: { pages: urls.map((url) => ({ url, busqueda: de.get(url) ?? busquedaDelTexto(item.description) })) }, paginas: urls.length };
  }
  const [[p], web] = await Promise.all([db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, item.projectId), eq(projects.tenantId, item.tenantId))).limit(1), projectWebUrl(item.tenantId, item.projectId)]);
  const n = await datosNegocio(item.tenantId, item.projectId, p?.clientId ?? null, web);
  const jsonld = comoObjeto(n.jsonld);
  if (!jsonld || !web) return null;
  if (receta === 'servicio') return { input: { pages: urls.map((url) => ({ url, negocio: (jsonld['@graph'] as unknown[] | undefined)?.[0] ?? null, zona: n.zona })) }, paginas: urls.length };
  // Los del negocio van una sola vez, en la portada.
  const portada = urls.find((u) => URL.canParse(u) && new URL(u).pathname === '/') ?? new URL('/', web).href;
  return { input: { pages: [{ url: portada, jsonld }] }, paginas: 1 };
}
