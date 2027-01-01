// SEO · Competencia: reglas PURAS (Hito 2, 24 nov 2026; docs/DISENO-TECNICO-HITO2.md §1). Sin IA.
// A partir de los resultados de Google de las búsquedas semilla: quién sale (orgánico y paquete local), cuántas veces y
// en qué posición. Un dominio que sale en al menos 3 búsquedas (o 2 si hay pocas) es candidato; los directorios y
// marketplaces conocidos se marcan «agregador» (compiten por el clic, pero no son la competencia del negocio).
import type { SerpResult } from '@/lib/core/capabilities';
import { tokens } from '@/lib/seo/mapa/rules';

/** Directorios, marketplaces, redes y medios generalistas habituales en España (ampliable). */
export const AGGREGATORS = [
  'habitissimo.es', 'cronoshare.com', 'paginasamarillas.es', 'tripadvisor.es', 'tripadvisor.com', 'google.com', 'youtube.com', 'facebook.com',
  'instagram.com', 'linkedin.com', 'wikipedia.org', 'es.wikipedia.org', 'amazon.es', 'idealista.com', 'fotocasa.es', 'milanuncios.com',
  'wallapop.com', 'doctoralia.es', 'topdoctors.es', 'infojobs.net', 'indeed.com', 'yelp.es', 'starofservice.es', 'homify.es', 'houzz.es',
  'cylex.es', 'infoisinfo.es', 'einforma.com', 'axesor.es', 'empresite.eleconomista.es', 'reddit.com', 'pinterest.com', 'tiktok.com', 'x.com',
  'elmundo.es', 'elpais.com', 'abc.es', 'lavanguardia.com', '20minutos.es', 'elconfidencial.com', 'xataka.com', 'ocu.org', 'rankia.com'
];
const AGG = new Set(AGGREGATORS);

export function rootDomain(d: string): string {
  return d.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}
export function isAggregator(d: string): boolean {
  const x = rootDomain(d);
  return AGG.has(x) || [...AGG].some((a) => x.endsWith(`.${a}`));
}

/** Los bloques del propio Google (mapas, imágenes) no son una web que compita. */
const DE_GOOGLE = /(^|\.)google\.[a-z.]+$/;

export type CompetitorCandidate = {
  domain: string;
  kind: 'directo' | 'agregador';
  appearances: number;
  avgPosition: number | null;
  queries: string[];
  inLocalPack: number;
  localName: string | null;
  rating: number | null;
  reviews: number | null;
};

/**
 * Candidatos a competencia. «own» = dominios del cliente (se excluyen). Orden: más apariciones y mejor posición primero.
 */
export function rankCompetitors(results: { query: string; serp: SerpResult }[], own: string[], minAppearances?: number, opts: { /** Una web de temas no compite con los negocios del mapa. */ sinMapa?: boolean } = {}): CompetitorCandidate[] {
  const ownSet = new Set(own.map(rootDomain));
  const by = new Map<string, { pos: number[]; queries: Set<string>; local: number; localName: string | null; rating: number | null; reviews: number | null }>();
  const get = (d: string) => {
    if (!by.has(d)) by.set(d, { pos: [], queries: new Set(), local: 0, localName: null, rating: null, reviews: null });
    return by.get(d)!;
  };
  for (const { query, serp } of results) {
    const seen = new Set<string>();
    for (const o of serp.organic.slice(0, 20)) {
      const d = rootDomain(o.domain);
      if (!d || ownSet.has(d) || seen.has(d) || DE_GOOGLE.test(d)) continue;
      seen.add(d);
      const x = get(d);
      x.pos.push(o.rank);
      x.queries.add(query);
    }
    for (const l of opts.sinMapa ? [] : serp.localPack) {
      if (!l.domain) continue;
      const d = rootDomain(l.domain);
      if (ownSet.has(d) || DE_GOOGLE.test(d)) continue;
      const x = get(d);
      x.local++;
      x.queries.add(query);
      x.localName ??= l.title || null;
      if (l.rating != null) x.rating = l.rating;
      if (l.reviews != null) x.reviews = l.reviews;
    }
  }
  const todos = [...by.entries()]
    .map(([domain, x]) => ({
      domain,
      kind: (isAggregator(domain) ? 'agregador' : 'directo') as CompetitorCandidate['kind'],
      appearances: x.queries.size,
      avgPosition: x.pos.length ? Math.round((x.pos.reduce((s, p) => s + p, 0) / x.pos.length) * 10) / 10 : null,
      queries: [...x.queries].slice(0, 10),
      inLocalPack: x.local,
      localName: x.localName,
      rating: x.rating,
      reviews: x.reviews
    }))
    .sort((a, b) => b.appearances - a.appearances || (a.avgPosition ?? 99) - (b.avgPosition ?? 99));
  const con = (min: number) => todos.filter((c) => c.appearances >= min || c.inLocalPack >= 2);
  if (minAppearances || results.length < 6) return con(minAppearances ?? 2).slice(0, 25);
  // Con temas muy distintos entre sí casi nadie sale en tres búsquedas: si quedan pocos directos, valen dos.
  const firmes = con(3);
  return (firmes.filter((c) => c.kind === 'directo').length >= MIN_DIRECTOS ? firmes : con(2)).slice(0, 25);
}
/** Con menos competidores que estos no hay con quién comparar. */
const MIN_DIRECTOS = 3;
/** Las webs que más salen, sin filtro: lo que se enseña cuando ninguna se repite lo bastante. */
export function masVistos(results: { query: string; serp: SerpResult }[], own: string[], max = 5): string[] {
  return rankCompetitors(results, own, 1, { sinMapa: true }).slice(0, max).map((c) => c.domain);
}

/**
 * Para una web de temas, su nombre suelto («Interiorismo») trae de todo. Por cada tema, sus búsquedas reales más buscadas,
 * por turnos para que ninguno se quede fuera. Sin ideas de demanda, los temas tal cual.
 */
export function busquedasDeTemas(temas: string[], ideas: { keyword: string; volume: number | null }[], max = 15): string[] {
  const orden = [...ideas].filter((i) => /\s/.test(i.keyword.trim())).sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
  const colas = temas.map((t) => {
    const propias = [...tokens(t)];
    const suyas = orden.filter((i) => { const k = tokens(i.keyword); return propias.some((w) => k.has(w)); }).map((i) => i.keyword);
    return suyas.length ? suyas : [t];
  });
  const out: string[] = [];
  for (let v = 0; out.length < max && colas.some((c) => c.length > v); v++) for (const c of colas) if (c[v] && !out.includes(c[v]) && out.length < max) out.push(c[v]);
  return out;
}

/**
 * Con los temas ya ordenados por Brain: la búsqueda más buscada de cada uno, los temas con más demanda primero. Lo que no es
 * para esa web no se busca: traía a la competencia de otros negocios.
 */
export function busquedasDeGrupos(grupos: { claves: string[]; encaja: boolean }[], ideas: { clave: string; keyword: string; volume: number | null }[], max = 15): string[] {
  const por = new Map(ideas.map((i) => [i.clave, i]));
  return grupos
    .filter((g) => g.encaja)
    .flatMap((g) => {
      const suyas = g.claves.flatMap((k) => por.get(k) ?? []).sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
      // Una palabra suelta trae de todo.
      const mejor = suyas.find((i) => /\s/.test(i.keyword.trim()));
      return mejor ? [{ q: mejor.keyword, total: suyas.reduce((s, i) => s + (i.volume ?? 0), 0) }] : [];
    })
    .sort((a, b) => b.total - a.total)
    .slice(0, max)
    .map((x) => x.q);
}

type Guardado = { domain: string | null; status: string; source: string; projectId: string | null; evidence: unknown };
const pruebas = (c: Guardado) => (c.evidence ?? {}) as { proyecto?: string; retirada?: boolean };
/** La quitó Brain, no una persona: si vuelve a salir, se vuelve a proponer. */
export const laRetiroBrain = (c: Guardado): boolean => c.status === 'descartado' && pruebas(c).retirada === true;
/** Propuestas de una búsqueda anterior de esa misma web que ya no salen. Lo que decidió o añadió una persona no se toca. */
export function aRetirar<T extends Guardado>(guardados: T[], salen: string[], projectId: string): T[] {
  const hoy = new Set(salen.map(rootDomain));
  return guardados.filter((c) => c.status === 'propuesto' && ['serp', 'local'].includes(c.source) && (pruebas(c).proyecto ?? c.projectId) === projectId && !(c.domain && hoy.has(rootDomain(c.domain.replace(/^https?:\/\//, '').split('/')[0]))));
}

/** Búsquedas semilla: los temas que más se ven (sin los de marca) y «servicio + población» de la ficha. Sin repetir. */
export function seedQueries(input: { topics: { name: string; isBrand: boolean; impressions: number }[]; services: string[]; city: string | null }, max = 15): string[] {
  const out: string[] = [];
  const add = (q: string) => {
    const k = q.trim().toLowerCase();
    if (k && !out.some((x) => x.toLowerCase() === k)) out.push(q.trim());
  };
  for (const s of input.services.slice(0, 5)) add(input.city ? `${s} ${input.city}` : s);
  for (const t of [...input.topics].filter((t) => !t.isBrand).sort((a, b) => b.impressions - a.impressions)) {
    if (out.length >= max) break;
    add(t.name);
  }
  return out.slice(0, max);
}

/** Varias búsquedas a la vez. Un fallo suelto no tira el resto; con menos de la mitad, la lista engañaría («no sale» sería «no se miró»). */
export async function porLotes<T, R>(todas: T[], aLaVez: number, hacer: (x: T) => Promise<R>, out: R[] = []): Promise<R[]> {
  let fallo: { error: unknown } | null = null;
  for (let i = 0; i < todas.length; i += aLaVez) {
    const lote = await Promise.allSettled(todas.slice(i, i + aLaVez).map(hacer));
    for (const r of lote) {
      if (r.status === 'fulfilled') out.push(r.value);
      else fallo = { error: r.reason };
    }
    // Falla el lote entero: el proveedor no responde y no se insiste.
    if (lote.every((r) => r.status === 'rejected')) break;
  }
  if (fallo && out.length * 2 < todas.length) throw fallo.error;
  return out;
}
