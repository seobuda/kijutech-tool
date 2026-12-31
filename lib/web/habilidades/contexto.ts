import 'server-only';

// Módulo Web · lo que Brain sabe antes de escribir: el negocio, lo que persigue la estrategia, por qué búsquedas llega gente a
// esa página, con cuáles comparte tema y qué le han corregido antes en esa web. Lo de SEO llega en el encargo: este módulo no lo lee.
import { and, asc, desc, eq, inArray, isNotNull, notLike } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientLocations, clients, webSkillNotes, type WebRun } from '@/lib/db/schema';

const corta = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const linea = (que: string, v: unknown, max = 1200) => { const x = corta(v, max); return x ? `${que}: ${x}` : ''; };

export type Contexto = { /** Para la IA. */ negocio: string; /** Datos ciertos: lo que se escriba con ellos no es inventado. */ conocido: string };
export async function contextoNegocio(run: Pick<WebRun, 'tenantId' | 'clientId' | 'siteId' | 'recipe' | 'input'>, env: Record<string, unknown> | null = null): Promise<Contexto> {
  // Un cliente puede tener varias webs con marcas distintas: en cada una se escribe con la suya.
  const marca = corta(env?.nombre, 100);
  const [c] = run.clientId ? await db.select().from(clients).where(and(eq(clients.id, run.clientId), eq(clients.tenantId, run.tenantId))).limit(1) : [];
  const locales = c ? await db.select().from(clientLocations).where(and(eq(clientLocations.clientId, c.id), eq(clientLocations.tenantId, run.tenantId))).orderBy(desc(clientLocations.isPrimary), asc(clientLocations.createdAt)).limit(10) : [];
  const donde = locales.map((l) => [l.name, l.address, l.postalCode, l.city, l.region, l.phone, l.hours].filter(Boolean).join(', '));
  // Elegir otra de las propuestas no es una corrección: ese título gustó.
  const notas = await db.select({ note: webSkillNotes.note }).from(webSkillNotes).where(and(eq(webSkillNotes.tenantId, run.tenantId), eq(webSkillNotes.siteId, run.siteId), eq(webSkillNotes.skill, run.recipe), inArray(webSkillNotes.kind, ['corregido', 'deshecho']), isNotNull(webSkillNotes.note), notLike(webSkillNotes.note, 'Título exacto:%'))).orderBy(desc(webSkillNotes.createdAt)).limit(8);
  const ctx = (run.input.contexto ?? {}) as { estrategia?: unknown };
  const negocio = [
    c && linea('Negocio', c.name), linea('Título de esta web. Si lleva una marca distinta del nombre del negocio, en sus textos se usa la marca', marca), c && linea('A qué se dedica', c.business), c && linea('Servicios y productos', c.offerings), c && linea('Zona', c.area), c && linea('A quién se dirige', c.audience),
    c && linea('Por qué elegirlo', c.valueProposition), c && linea('Tono', c.brandTone, 600), donde.length ? `Locales: ${donde.join(' · ').slice(0, 1500)}` : '', linea('Lo que persigue la estrategia', ctx.estrategia, 1500),
    notas.length ? `Correcciones que ha pedido el equipo en esta web, no las repitas:\n${notas.map((n) => `- ${corta(n.note, 300)}`).join('\n')}` : ''
  ].filter(Boolean).join('\n');
  return { negocio, conocido: c ? JSON.stringify([c.name, c.business, c.offerings, c.area, c.valueProposition, donde, marca]) : '' };
}

/** Lo que se sabe de una página concreta: por qué búsquedas aparece y qué otras páginas tratan lo mismo. */
export function contextoPagina(input: Record<string, unknown>, url: string): string {
  const paginas = (input.contexto as { paginas?: Record<string, unknown> } | undefined)?.paginas;
  const p = paginas && Object.hasOwn(paginas, url) ? (paginas[url] as { busquedas?: unknown; vecinas?: unknown }) : null;
  if (!p) return '';
  const lista = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const b = lista(p.busquedas).slice(0, 15).map((x) => `- ${corta(x.q, 120)} (${Number(x.clics) || 0} clics, ${Number(x.impresiones) || 0} veces vista, puesto ${Math.round(Number(x.posicion) || 0)})`);
  const v = lista(p.vecinas).slice(0, 12).map((x) => `- ${corta(x.titulo, 120)} (${corta(x.url, 200)})`);
  return [b.length ? `Búsquedas reales de Google con las que llega gente a esta página, últimos 90 días:\n${b.join('\n')}` : '', v.length ? `Otras páginas de la web sobre temas cercanos, para no repetirlas:\n${v.join('\n')}` : ''].filter(Boolean).join('\n');
}
