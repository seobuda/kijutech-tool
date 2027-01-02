import 'server-only';

// SEO · Proceso «seo.indexacion» (cada día): pregunta a Google por unas pocas páginas, guarda el motivo y la fecha, y
// abre el trabajo que toca. Solo lee de Search Console. Un fallo de Google no guarda ni cierra nada.
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { findings, gscInspections, interventions, seoContentPages, type GscInspection } from '@/lib/db/schema';
import { metricSources, type UrlInspection } from '@/lib/core/capabilities';
import { syncFindings } from '@/lib/core/findings';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { esDeApoyo } from '@/lib/seo/inventario/rules';
import { KIND_TECHNIQUE } from '@/lib/seo/plan/rules';
import { latestProjectCrawl } from '@/lib/seo/salud/audit';
import { avisosDe, claveDe, DATOS_KIND, datosArreglados, erroresRicos, fallosDeMapas, fuera, INDEXACION_KINDS, INDEXACION_SOURCE, MAPA_KIND, motivoDe, paraHoy, resuelto, resumenDe, type Candidata, type Mirada, type Motivo, type Resumen } from '@/lib/seo/indexacion/rules';

const A_LA_VEZ = 4;
const TECNICAS_CONTENIDO = new Set(['contenido_ampliado', 'contenido_duplicado', 'contenido_actualizado', 'producto_descrito', 'categoria_presentada', 'canibalizacion_resuelta', 'unificar_o_diferenciar', 'corregir_soft_404']);
const TECNICAS_ENLACES = new Set(['enlazado_interno', 'sitemap_corregido']);
const ESPERA_MEJORA_MS = 60 * 86_400_000;

const enPropiedad = (url: string, site: string): boolean => {
  if (!site.startsWith('sc-domain:')) return url.startsWith(site);
  try {
    const [h, d] = [new URL(url).hostname.toLowerCase(), site.slice('sc-domain:'.length).toLowerCase()];
    return h === d || h.endsWith(`.${d}`);
  } catch {
    return false;
  }
};

export async function propiedadDe(tenantId: string, projectId: string) {
  const props = (await gscPropertiesForProject(tenantId, projectId)).filter((p) => p.status === 'activa' && p.lastDate);
  return props.sort((a, b) => Number(b.kind === 'dominio') - Number(a.kind === 'dominio'))[0] ?? null;
}

/** Las páginas que deberían salir en Google: las del inventario que se abren, se pueden guardar y dicen algo. */
async function candidatas(tenantId: string, projectId: string, site: string): Promise<Candidata[]> {
  const rows = await db
    .select({ url: seoContentPages.url, hash: seoContentPages.urlHash, clicks: seoContentPages.clicks, publicada: seoContentPages.publishedOn })
    .from(seoContentPages)
    .where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true)));
  const utiles = rows.filter((r) => enPropiedad(r.url, site) && !new URL(r.url).search && !esDeApoyo(r.url));
  const top = new Set([...utiles].filter((r) => (r.clicks ?? 0) > 0).sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0)).slice(0, 7).map((r) => r.hash));
  return utiles.map((r) => ({ url: r.url, hash: r.hash, publicada: r.publicada, importante: top.has(r.hash) || new URL(r.url).pathname === '/' }));
}

const mirada = (r: GscInspection): Mirada => ({ hash: r.urlHash, motivo: r.reason as Motivo, miradaEl: r.checkedAt, malDesde: r.badSince, ultimoRastreo: r.lastCrawl });
async function miradasDe(propertyId: number): Promise<Map<string, Mirada>> {
  return new Map((await db.select().from(gscInspections).where(eq(gscInspections.propertyId, propertyId))).map((r) => [r.urlHash, mirada(r)]));
}

async function guardar(propertyId: number, c: Candidata, r: UrlInspection, antes: Mirada | undefined, ahora: Date): Promise<Mirada> {
  const motivo = motivoDe(c.url, r);
  const fila = {
    url: c.url,
    reason: motivo,
    verdict: r.verdict?.slice(0, 24) ?? null,
    coverage: r.coverage?.slice(0, 200) ?? null,
    robots: r.robots?.slice(0, 40) ?? null,
    indexing: r.indexing?.slice(0, 40) ?? null,
    fetchState: r.fetch?.slice(0, 40) ?? null,
    googleCanonical: r.canonical,
    userCanonical: r.userCanonical ?? null,
    lastCrawl: r.lastCrawl,
    rich: r.rich ?? null,
    badSince: fuera(motivo) ? (antes?.malDesde ?? ahora) : null,
    checkedAt: ahora
  };
  await db.insert(gscInspections).values({ propertyId, urlHash: c.hash, ...fila }).onConflictDoUpdate({ target: [gscInspections.propertyId, gscInspections.urlHash], set: fila });
  return { hash: c.hash, motivo, miradaEl: ahora, malDesde: fila.badSince, ultimoRastreo: r.lastCrawl };
}

export async function runIndexacion(tenantId: string, projectId: string, heartbeat: () => Promise<void> = async () => undefined, ahora = new Date()): Promise<{ status: 'ok' | 'aviso' | 'omitido'; summary: string }> {
  const prop = await propiedadDe(tenantId, projectId);
  if (!prop) return { status: 'omitido', summary: 'El proyecto no tiene Search Console con datos.' };
  const src = metricSources().find((s) => s.inspectUrl && s.kinds.some((k) => k.source === 'gsc'));
  if (!src?.inspectUrl || !(await src.isConnected(tenantId).catch(() => false))) return { status: 'omitido', summary: 'La cuenta de Google no está conectada.' };
  const todas = await candidatas(tenantId, projectId, prop.siteUrl);
  if (!todas.length) return { status: 'omitido', summary: 'Aún no hay inventario de páginas.' };

  const miradas = await miradasDe(prop.id);
  const hoy = paraHoy(todas, miradas, ahora);
  let bien = 0;
  let fallos = 0;
  for (let i = 0; i < hoy.length; i += A_LA_VEZ) {
    await heartbeat();
    await Promise.all(hoy.slice(i, i + A_LA_VEZ).map(async (c) => {
      const r = await src.inspectUrl!(tenantId, 'gsc', prop.siteUrl, c.url).catch(() => null);
      if (!r?.verdict) {
        fallos++;
        return;
      }
      miradas.set(c.hash, await guardar(prop.id, c, r, miradas.get(c.hash), ahora));
      bien++;
    }));
    // Google no contesta o se ha acabado el cupo: se sigue mañana.
    if (fallos >= 8 && fallos > bien) break;
  }
  if (hoy.length && !bien) return { status: 'aviso', summary: 'Google no ha contestado a ninguna consulta. Se repite mañana.' };

  const [abiertos, hechas, crawl, vivas] = await Promise.all([
    db.select({ url: findings.url, kind: findings.kind, source: findings.source, evidence: findings.evidence }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), eq(findings.status, 'abierto'), sql`${findings.url} IS NOT NULL`)),
    db.select({ urls: interventions.urls, doneAt: interventions.doneAt }).from(interventions).where(and(eq(interventions.tenantId, tenantId), eq(interventions.projectId, projectId), inArray(interventions.status, ['hecha']), gte(interventions.doneAt, new Date(ahora.getTime() - ESPERA_MEJORA_MS)))),
    latestProjectCrawl(projectId),
    db.select({ url: seoContentPages.url }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true)))
  ]);
  // Una página con su bloqueo abierto no abre además otro aviso.
  const con = (t: Set<string>) => new Set(abiertos.filter((f) => (f.source === INDEXACION_SOURCE ? f.kind === 'seo.not_indexed' : t.has(KIND_TECHNIQUE[f.kind] ?? ''))).map((f) => claveDe(f.url!)));
  const mejoradas = new Map<string, string>();
  for (const h of hechas) for (const u of h.urls) {
    const d = h.doneAt!.toISOString().slice(0, 10);
    if ((mejoradas.get(claveDe(u)) ?? '') < d) mejoradas.set(claveDe(u), d);
  }
  const avisos = avisosDe(todas.flatMap((c) => { const m = miradas.get(c.hash); return m ? [{ c, m }] : []; }), {
    ahora,
    leidaEl: crawl?.status === 'hecho' ? (crawl.finishedAt?.toISOString().slice(0, 10) ?? null) : null,
    mejoradas,
    conContenido: con(TECNICAS_CONTENIDO),
    conEnlaces: con(TECNICAS_ENLACES)
  });
  const porClave = new Map(todas.map((c) => [claveDe(c.url), c.hash]));
  const enLaWeb = new Set(vivas.map((v) => claveDe(v.url)));
  const motivoAbierto = new Map(abiertos.filter((f) => f.source === INDEXACION_SOURCE).map((f) => [`${f.kind} ${f.url}`, (f.evidence as { motivo?: unknown } | null)?.motivo]));
  await syncFindings(tenantId, projectId, INDEXACION_SOURCE, avisos, INDEXACION_KINDS, (f) => {
    const hash = porClave.get(claveDe(f.url ?? ''));
    return resuelto({ kind: f.kind, motivo: motivoAbierto.get(`${f.kind} ${f.url}`) }, Boolean(hash), hash ? miradas.get(hash) : undefined, enLaWeb.has(claveDe(f.url ?? '')));
  });
  await datosYMapas(tenantId, projectId, prop, src.sitemaps, todas, ahora).catch((e) => console.error('[seo] datos y mapas en Google:', e instanceof Error ? e.message : e));
  const r = resumenDe(todas, miradas, ahora);
  return { status: avisos.length ? 'aviso' : 'ok', summary: `${bien} página${bien === 1 ? ' consultada' : 's consultadas'} a Google. Están en Google ${r.dentro} de las ${r.miradas} miradas este mes (${r.total} en total). ${avisos.length} por arreglar${fallos ? `; ${fallos} sin respuesta` : ''}.` };
}

/** Datos con error y mapas del sitio. Cada uno solo se toca si se ha podido mirar. */
async function datosYMapas(tenantId: string, projectId: string, prop: { id: number; siteUrl: string }, sitemaps: NonNullable<ReturnType<typeof metricSources>[number]>['sitemaps'], todas: Candidata[], ahora: Date): Promise<void> {
  const filas = await db.select({ hash: gscInspections.urlHash, url: gscInspections.url, reason: gscInspections.reason, rich: gscInspections.rich }).from(gscInspections).where(and(eq(gscInspections.propertyId, prop.id), gte(gscInspections.checkedAt, new Date(ahora.getTime() - 45 * 86_400_000))));
  const mias = new Set(todas.map((c) => c.hash));
  const deAqui = filas.filter((f) => mias.has(f.hash));
  const candidatasDe = new Set(todas.map((c) => claveDe(c.url)));
  const motivos = new Map(deAqui.map((f) => [claveDe(f.url), f.reason]));
  const abiertos = await db.select({ clave: findings.dedupeKey, evidence: findings.evidence }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), eq(findings.kind, DATOS_KIND), eq(findings.status, 'abierto')));
  const paginas = new Map(abiertos.map((f) => [f.clave, (f.evidence as { urls?: unknown } | null)?.urls]));
  await syncFindings(tenantId, projectId, INDEXACION_SOURCE, erroresRicos(deAqui), [DATOS_KIND], (f) => datosArreglados(paginas.get(f.dedupeKey), (u) => candidatasDe.has(claveDe(u)), (u) => motivos.get(claveDe(u))));
  const mapas = await sitemaps?.(tenantId, 'gsc', prop.siteUrl).catch(() => null);
  if (!mapas) return;
  // Reenviado y sin leer todavía: aún no se sabe si está bien.
  const pendientes = new Set(mapas.filter((m) => m.pendiente).map((m) => m.url));
  await syncFindings(tenantId, projectId, INDEXACION_SOURCE, fallosDeMapas(mapas, ahora), [MAPA_KIND], (f) => !pendientes.has(f.url ?? ''));
}

/** Para Salud web: null si aún no se ha mirado nada. */
export async function resumenIndexacion(tenantId: string, projectId: string): Promise<Resumen | null> {
  const prop = await propiedadDe(tenantId, projectId);
  if (!prop) return null;
  const miradas = await miradasDe(prop.id);
  if (!miradas.size) return null;
  const [todas, avisos] = await Promise.all([
    candidatas(tenantId, projectId, prop.siteUrl),
    db.select({ url: findings.url }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), eq(findings.status, 'abierto'), inArray(findings.kind, INDEXACION_KINDS)))
  ]);
  const r = resumenDe(todas, miradas, new Date(), new Set(avisos.map((f) => claveDe(f.url ?? ''))));
  return r.miradas ? r : null;
}
