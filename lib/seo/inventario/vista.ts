// SEO v2 · mapa de contenidos: textos y reparto de la pantalla (26 dic 2026). PURO y sin dependencias de servidor: lo usan
// componentes de cliente.
import type { ArticleView, LinkView, OverlapView, PageView } from '@/lib/seo/inventario/inventario';

export const TYPE_LABEL: Record<string, string> = { transaccional: 'Servicio o producto', articulo: 'Artículo', otra: 'Otra' };
export const ROLE_LABEL: Record<string, string> = { servicio: 'Página de servicio', pilar: 'Pilar', satelite: 'Satélite', suelta: 'Suelta' };
export const INTENT_LABEL: Record<string, string> = { transaccional: 'Contratar', informacional: 'Informarse', local: 'Cerca de mí', mixta: 'Mixta' };
export const KIND_CHIP: Record<string, { label: string; tono: 'info' | 'aviso' | 'mal' }> = { nuevo: { label: 'Nuevo', tono: 'info' }, actualizar: { label: 'Actualizar', tono: 'aviso' }, fusionar: { label: 'Unir', tono: 'mal' } };
export const valueLabel = (v: number) => (v >= 70 ? 'Alto' : v >= 45 ? 'Medio' : 'Bajo');

const nf = (n: number, d = 0) => n.toLocaleString('es-ES', { maximumFractionDigits: d });
export const count = (n: number, one: string, many: string) => `${nf(n)} ${n === 1 ? one : many}`;
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return decodeURI(u.pathname + u.search) || '/';
  } catch {
    return url;
  }
}
export const pageName = (p: Pick<PageView, 'title' | 'h1' | 'url'>) => (p.title ?? '').split(/\s+[|·–—-]\s+/)[0].trim() || p.h1 || shortUrl(p.url);
/** «Posición 7,2 · 74 clics», o lo que falte dicho con sus palabras. */
export const pageStats = (p: Pick<PageView, 'position' | 'clicks'>) => (p.clicks === null ? 'Sin datos de Search Console' : p.position === null ? 'Sin impresiones' : `Posición ${nf(p.position, 1)} · ${count(p.clicks, 'clic', 'clics')}`);

export type Satellite = { page: PageView; overlaps: boolean; missingLink: boolean };
export type Cluster = { key: string; name: string; service: PageView | null; pillar: PageView | null; satellites: Satellite[]; gaps: ArticleView[]; missingLinks: number };

/** Un grupo por servicio o pilar, con sus satélites y sus huecos. Los servicios sin nada alrededor van aparte. */
export function clusters(d: { pages: PageView[]; links: LinkView[]; overlaps: OverlapView[]; proposals: ArticleView[] }): { groups: Cluster[]; bare: PageView[]; loose: number } {
  const by = new Map(d.pages.map((p) => [p.id, p]));
  const open = new Set(d.overlaps.filter((o) => o.status === 'abierto').flatMap((o) => [o.keep.id, o.drop.id]));
  const pending = d.links.filter((l) => l.status === 'propuesto');
  const lacks = new Set(pending.filter((l) => l.kind !== 'a_satelite').map((l) => l.from.id));
  const groups = new Map<string, Cluster>();
  const group = (key: string, name: string, service: PageView | null, pillar: PageView | null) => {
    const g = groups.get(key) ?? { key, name, service, pillar, satellites: [], gaps: [], missingLinks: 0 };
    groups.set(key, g);
    return g;
  };
  // Cada pilar abre su grupo; dos pilares del mismo servicio son dos grupos.
  for (const p of d.pages) if (p.role === 'pilar') group(p.id, by.get(p.parentId ?? '')?.service ?? p.service ?? p.topic ?? pageName(p), by.get(p.parentId ?? '') ?? null, p);
  for (const p of d.pages) {
    const parent = p.role === 'satelite' ? by.get(p.parentId ?? '') : null;
    if (!parent) continue;
    const g = groups.get(parent.id) ?? group(parent.id, parent.service ?? pageName(parent), parent, null);
    g.satellites.push({ page: p, overlaps: open.has(p.id), missingLink: lacks.has(p.id) });
  }
  for (const a of d.proposals) {
    if (a.kind !== 'nuevo') continue;
    const service = by.get(a.servicePageId ?? '');
    const g = groups.get(a.pillarPageId ?? '') ?? [...groups.values()].find((x) => service && x.service?.id === service.id) ?? (service ? group(service.id, service.service ?? pageName(service), service, null) : null);
    g?.gaps.push(a);
  }
  for (const g of groups.values()) {
    const ids = new Set([g.service?.id, g.pillar?.id, ...g.satellites.map((s) => s.page.id)]);
    g.missingLinks = pending.filter((l) => ids.has(l.from.id) && ids.has(l.to.id)).length;
  }
  const size = (g: Cluster) => g.satellites.length + g.gaps.length + (g.pillar ? 1 : 0);
  const used = new Set([...groups.values()].map((g) => g.service?.id));
  return {
    groups: [...groups.values()].sort((a, b) => Number(Boolean(b.service)) - Number(Boolean(a.service)) || size(b) - size(a) || a.name.localeCompare(b.name, 'es')),
    bare: d.pages.filter((p) => p.role === 'servicio' && !used.has(p.id)),
    loose: d.pages.filter((p) => p.role === 'suelta' && p.pageType === 'articulo').length
  };
}
/** «Reformas de baños» → «reformas-de-banos». */
export const comoDireccion = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 120).replace(/^-+|-+$/g, '');
