import 'server-only';

// SEO · lo que SEO sabe y Brain necesita al trabajar en una página: qué persigue la estrategia, con qué búsquedas llega gente y
// qué otras páginas tratan lo mismo. Viaja dentro del encargo. Si algo falta, el encargo sale igual.
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlPages, crawlRuns, seoCycles } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { currentDoc } from '@/lib/seo/estrategia/versiones';

export type ContextoBrain = { estrategia: string | null; paginas: Record<string, { busquedas: { q: string; clics: number; impresiones: number; posicion: number }[]; vecinas: { url: string; titulo: string }[] }> };
const VACIAS = new Set(['para', 'como', 'desde', 'entre', 'sobre', 'todo', 'toda', 'todos', 'todas', 'nuestro', 'nuestra', 'nuestros', 'nuestras', 'empresa', 'servicio', 'servicios', 'mejor', 'mejores']);
const palabras = (s: string) => new Set((s.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').match(/[a-zñ]{4,}/g) ?? []).filter((w) => !VACIAS.has(w)).map((w) => w.slice(0, 6)));

/** Las páginas que comparten más de un tema con esta, de más a menos. PURO. */
export function vecinasDe(url: string, titulo: string, todas: { url: string; titulo: string }[], max = 12): { url: string; titulo: string }[] {
  const mias = palabras(titulo);
  if (!mias.size) return [];
  return todas.filter((p) => p.url !== url).map((p) => ({ p, n: [...palabras(p.titulo)].filter((w) => mias.has(w)).length })).filter((x) => x.n >= Math.min(2, mias.size)).sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.p);
}

async function estrategiaDe(tenantId: string, projectId: string): Promise<string | null> {
  const [c] = await db.select({ id: seoCycles.id }).from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).orderBy(desc(seoCycles.seq)).limit(1);
  const doc = c ? (await currentDoc(tenantId, c.id))?.doc : null;
  return doc ? [doc.goal && !doc.goal.provisional ? `Objetivo: ${doc.goal.title}` : '', doc.summary].filter(Boolean).join('. ').slice(0, 1500) || null : null;
}
async function busquedasDe(tenantId: string, projectId: string, urls: string[]): Promise<Map<string, ContextoBrain['paginas'][string]['busquedas']>> {
  const out = new Map<string, ContextoBrain['paginas'][string]['busquedas']>();
  const props = (await gscPropertiesForProject(tenantId, projectId)).map((p) => p.id);
  if (!props.length || !urls.length) return out;
  const de = new Map(urls.map((u) => [sha1(u), u]));
  const rows = (await db.execute(sql`
    SELECT * FROM (
      SELECT p.url_hash, q.query, sum(d.clicks)::int AS clics, sum(d.impressions)::int AS impresiones, sum(d.pos_sum) / nullif(sum(d.impressions), 0) AS posicion,
             row_number() OVER (PARTITION BY p.url_hash ORDER BY sum(d.clicks) DESC, sum(d.impressions) DESC) AS n
      FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id JOIN gsc_queries q ON q.id = d.query_id
      WHERE d.property_id IN (${sql.join(props.map((x) => sql`${x}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 93
        AND p.url_hash IN (${sql.join([...de.keys()].map((x) => sql`${x}`), sql`, `)})
      GROUP BY p.url_hash, q.query
    ) t WHERE n <= 15 ORDER BY n`)) as unknown as { url_hash: string; query: string; clics: number; impresiones: number; posicion: number | null }[];
  for (const r of rows) out.set(de.get(r.url_hash)!, [...(out.get(de.get(r.url_hash)!) ?? []), { q: r.query, clics: Number(r.clics), impresiones: Number(r.impresiones), posicion: Math.round(Number(r.posicion ?? 0) * 10) / 10 }]);
  return out;
}

const seguro = async <T>(que: string, p: Promise<T>, si: T): Promise<T> => p.catch((e) => { console.error(`[seo] contexto para Brain, ${que}:`, e instanceof Error ? e.message : e); return si; });
/** Nunca lanza. `urls`: las páginas en las que se va a escribir. */
export async function contextoBrain(tenantId: string, projectId: string, urls: string[]): Promise<ContextoBrain> {
  const unicas = [...new Set(urls)].slice(0, 200);
  const [estrategia, busquedas, titulos] = await Promise.all([
    seguro('estrategia', estrategiaDe(tenantId, projectId), null),
    seguro('búsquedas', busquedasDe(tenantId, projectId, unicas), new Map()),
    seguro('páginas', (async () => {
      const [run] = await db.select({ id: crawlRuns.id }).from(crawlRuns).where(and(eq(crawlRuns.tenantId, tenantId), eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'))).orderBy(desc(crawlRuns.finishedAt)).limit(1);
      return run ? (await db.select({ url: crawlPages.url, titulo: crawlPages.title }).from(crawlPages).where(and(eq(crawlPages.runId, run.id), eq(crawlPages.statusCode, 200))).limit(3000)).flatMap((p) => (p.titulo ? [{ url: p.url, titulo: p.titulo }] : [])) : [];
    })(), [] as { url: string; titulo: string }[])
  ]);
  const titulo = new Map(titulos.map((t) => [t.url, t.titulo]));
  return { estrategia, paginas: Object.fromEntries(unicas.map((u) => [u, { busquedas: busquedas.get(u) ?? [], vecinas: titulo.has(u) ? vecinasDe(u, titulo.get(u)!, titulos) : [] }])) };
}
