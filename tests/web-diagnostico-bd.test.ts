// Módulo Web · el diagnóstico contra la base de datos: qué da por arreglado y qué no.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, crawlLinks, crawlPages, crawlRuns, findings, gscPages, gscProperties, gscQueries, projectAssets, projects, tenants, webSites } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { ensureGscPartition } from '@/lib/core/gsc';
import { diagnosticarWeb, registerWebDiagnostico } from '@/lib/web/diagnostico/motor';
import { banco, O } from './web-hab-banco';

const b = banco('webdiag-bd-test');
const RELLENO = '<h1>Servicio</h1><p>Lorem ipsum dolor sit amet.</p><a href="/contacto/">Pide presupuesto</a>';
const BIEN = '<h1>Servicio</h1><p>Hacemos reformas.</p><a href="/contacto/">Pide presupuesto</a>';
const RUTAS = ['/', '/a/', '/b/', '/c/', '/d/', '/e/'];
/** El proyecto sujeta al usuario y al cliente: va primero. */
const limpiar = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, 'webdiag-bd-test'));
  if (t) await db.delete(projects).where(eq(projects.tenantId, t.id));
  await b.limpiar();
};
let site: typeof webSites.$inferSelect;
beforeAll(async () => {
  registerWebDiagnostico();
  await limpiar();
  await b.montar();
  const [c] = await db.insert(clients).values({ tenantId: b.tenantId, name: 'Cliente (prueba)' }).returning();
  const [p] = await db.insert(projects).values({ tenantId: b.tenantId, name: 'Diagnóstico (prueba)', clientId: c.id, createdBy: b.by.userId, service: 'seo' }).returning();
  [site] = await db.update(webSites).set({ projectId: p.id }).where(eq(webSites.id, b.site.id)).returning();
  const [run] = await db.insert(crawlRuns).values({ tenantId: b.tenantId, projectId: p.id, rootUrl: `${O}/`, status: 'hecho', finishedAt: new Date() }).returning();
  await db.insert(crawlPages).values(RUTAS.map((r) => ({ runId: run.id, url: `${O}${r}`, urlHash: sha1(`${O}${r}`), statusCode: 200, title: r, wordCount: 300, depth: 1 })));
});
afterAll(limpiar);
const pasada = (estado: (ruta: string) => { status: number; html?: string; a?: string }) => diagnosticarWeb(b.tenantId, site, {
  fetcher: async (u) => { const x = estado(new URL(u).pathname); return { status: x.status, location: x.a ?? null, contentType: 'text/html', xRobots: null, body: x.html ?? null, bytes: 0, ms: 1 }; },
  contenedor: async () => null,
  pausa: 0
});
const abiertos = async () => (await db.select({ url: findings.url }).from(findings).where(and(eq(findings.projectId, site.projectId!), eq(findings.kind, 'web.texto_de_relleno'), eq(findings.status, 'abierto')))).map((f) => new URL(f.url!).pathname).sort();
const MALAS = ['/a/', '/b/', '/c/'];

describe('diagnóstico con la base de datos', { timeout: 60_000 }, () => {
  it('si la web contesta a medias no se da nada por arreglado; si las páginas se borran, sí', async () => {
    await pasada((r) => ({ status: 200, html: MALAS.includes(r) ? RELLENO : BIEN }));
    expect(await abiertos()).toEqual(MALAS);
    await pasada((r) => (r === '/' ? { status: 200, html: BIEN } : { status: 503 }));
    expect(await abiertos()).toEqual(MALAS);
    // Sin portada, tampoco: es la que dice qué se repite en toda la web.
    await pasada((r) => (r === '/' ? { status: 503 } : { status: 200, html: BIEN }));
    expect(await abiertos()).toEqual(MALAS);
    await pasada((r) => (MALAS.includes(r) ? { status: 404 } : { status: 200, html: BIEN }));
    expect(await abiertos()).toEqual([]);
  });
  it('si la portada manda a /es/, esa es la portada', async () => {
    const r = await pasada((x) => (x === '/' ? { status: 302, a: '/es/' } : { status: 200, html: x === '/a/' ? RELLENO : BIEN }));
    expect(r?.paginas).toBe(RUTAS.length);
    expect(await abiertos()).toEqual(['/a/']);
    // A otra web no se la sigue.
    expect(await pasada((x) => (x === '/' ? { status: 301, a: 'https://otra-web.example/' } : { status: 200, html: BIEN }))).toMatchObject({ paginas: 0 });
    expect(await abiertos()).toEqual(['/a/']);
  });
  const kinds = async (kind: string) => (await db.select({ url: findings.url, evidence: findings.evidence }).from(findings).where(and(eq(findings.projectId, site.projectId!), eq(findings.kind, kind), eq(findings.status, 'abierto'))));
  it('mapa: abre un aviso por cada parte que no está; un corte no lo cierra', async () => {
    const con = (parte: { status: number; html?: string }, robots = 200) => pasada((r) => {
      if (r === '/robots.txt') return { status: robots, html: `Sitemap: ${O}/mapa.xml` };
      if (r === '/mapa.xml') return { status: 200, html: `<sitemapindex><sitemap><loc>${O}/bien.xml</loc></sitemap><sitemap><loc>${O}/parte.xml</loc></sitemap></sitemapindex>` };
      if (r === '/bien.xml') return { status: 200, html: `<urlset><url><loc>${O}/a/</loc></url></urlset>` };
      return r === '/parte.xml' ? parte : { status: 200, html: BIEN };
    });
    const hay = async () => (await kinds('web.mapa_roto')).map((f) => f.url);
    await con({ status: 404 });
    expect(await hay()).toEqual([`${O}/parte.xml`]);
    await con({ status: 404 }, 503);
    expect(await hay()).toEqual([`${O}/parte.xml`]);
    await con({ status: 503 });
    expect(await hay()).toEqual([`${O}/parte.xml`]);
    await con({ status: 200, html: '<urlset></urlset>' });
    expect(await hay()).toEqual([]);
  });
  it('preguntas: salen de Search Console; al responderlas, el aviso se cierra', async () => {
    const P = '<p>Estamos en el centro y te atendemos con gusto todos los días de la semana, por la mañana y también por la tarde.</p>'.repeat(3);
    const ver = (html: string) => pasada((r) => (r.endsWith('.txt') ? { status: 404 } : { status: 200, html: r === '/b/' ? html : BIEN }));
    const dia = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
    const [a] = await db.insert(clientAssets).values({ tenantId: b.tenantId, clientId: (await db.select({ c: projects.clientId }).from(projects).where(eq(projects.id, site.projectId!)))[0].c!, kind: 'search_console', label: 'GSC', value: O }).returning();
    await db.insert(projectAssets).values({ projectId: site.projectId!, clientAssetId: a.id });
    const [prop] = await db.insert(gscProperties).values({ tenantId: b.tenantId, siteUrl: `${O}/`, kind: 'prefijo', clientAssetId: a.id, lastDate: dia }).returning();
    await ensureGscPartition(dia);
    const [q] = await db.insert(gscQueries).values({ propertyId: prop.id, query: 'cuánto cuesta reformar un baño', queryHash: sha1('q'), firstSeen: dia }).returning();
    const [p] = await db.insert(gscPages).values({ propertyId: prop.id, url: `${O}/b/`, urlHash: sha1(`${O}/b/`), firstSeen: dia }).returning();
    await db.execute(sql`INSERT INTO gsc_daily (property_id, date, search_type, device, query_id, page_id, clicks, impressions, pos_sum) VALUES (${prop.id}, ${dia}, 1, 1, ${q.id}, ${p.id}, 3, 200, 1600)`);
    try {
      await ver(BIEN + P);
      expect(await kinds('web.pregunta_sin_respuesta')).toMatchObject([{ url: `${O}/b/`, evidence: { impresiones: 200, posicion: 8 } }]);
      await ver(`${BIEN}<h2>Cuánto vale reformar un baño</h2>${P}`);
      expect(await kinds('web.pregunta_sin_respuesta')).toEqual([]);
    } finally {
      await db.execute(sql`DELETE FROM gsc_daily WHERE property_id = ${prop.id}`);
      await db.delete(gscProperties).where(eq(gscProperties.id, prop.id));
    }
  });
  it('idiomas: saca los pares del selector que vio el último repaso', async () => {
    const [run] = await db.select().from(crawlRuns).where(eq(crawlRuns.projectId, site.projectId!)).orderBy(desc(crawlRuns.finishedAt)).limit(1);
    await db.update(crawlPages).set({ lang: 'es' }).where(eq(crawlPages.runId, run.id));
    await db.insert(crawlPages).values(['/ca/', '/ca/a/', '/ca/b/'].map((r) => ({ runId: run.id, url: `${O}${r}`, urlHash: sha1(`${O}${r}`), statusCode: 200, title: r, wordCount: 300, depth: 2, lang: 'ca' })));
    const une = (de: string, a: string, anchor: string) => ({ runId: run.id, fromHash: sha1(`${O}${de}`), toHash: sha1(`${O}${a}`), anchor, nofollow: false });
    await db.insert(crawlLinks).values([une('/a/', '/ca/a/', 'Català'), une('/ca/a/', '/a/', 'ES')]);
    await pasada((r) => (r.endsWith('.txt') || r.endsWith('.xml') ? { status: 404 } : { status: 200, html: BIEN }));
    expect((await kinds('web.idiomas_sin_unir'))[0].evidence).toMatchObject({ idiomas: ['es', 'ca'], grupos: [{ idiomas: [{ codigo: 'es', url: `${O}/a/` }, { codigo: 'ca', url: `${O}/ca/a/` }] }] });
  });
});
