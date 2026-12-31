// Módulo Web · el diagnóstico contra la base de datos: qué da por arreglado y qué no.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlPages, crawlRuns, findings, projects, tenants, webSites } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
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
  contenedor: async () => null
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
});
