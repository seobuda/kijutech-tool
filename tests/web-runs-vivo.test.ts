// Brain contra un WordPress de verdad, en local (integrations/wordpress-connector/tests/integracion/montar.sh). Se salta si no
// se pide: KIJU_WP_TEST=<ruta de wp-test.json>. La IA se sustituye: aquí se prueba que lo escrito llega bien y se deshace entero.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { tenants, users, webSettings, webSites, type WebSite } from '@/lib/db/schema';
import type { Fetcher } from '@/lib/core/crawler';
import type { HttpFn } from '@/lib/web/http';
import { seal } from '@/lib/web/store';
import { comprobarConexion } from '@/lib/web/runs/conectar';
import { aprobar, avanzar, crearRun, deshacerTodo, leerItems, leerRun, type Deps } from '@/lib/web/runs/motor';
import { leer, resolver, type Leido } from '@/lib/web/runs/protocolo';
import { huellaPlan } from '@/lib/web/runs/rules';

const ia = vi.hoisted(() => ({ meta: vi.fn(), mejoras: vi.fn(), alt: vi.fn(), elegir: vi.fn() }));
vi.mock('@/lib/web/runs/ia', () => ({ elegirSitio: ia.elegir, escribirMeta: ia.meta, proponerMejoras: ia.mejoras, describirImagenes: ia.alt, repasar: (async (_q: unknown, _h: string, _e: string, _p: unknown, piezas: { id: string }[]) => ({ usd: 0.01, valor: new Map(piezas.map((x) => [x.id, { veredicto: 'vale', motivo: '' }])) })) }));

const RUTA = process.env.KIJU_WP_TEST;
type Prueba = { origin: string; origin_red?: string; keyId: string; secret: string; urls: Record<string, string> };
const w: Prueba = RUTA ? JSON.parse(readFileSync(RUTA, 'utf8')) : { origin: 'http://x', keyId: '', secret: '', urls: {} };
const RED = process.env.KIJU_WP_RED ?? 'host.docker.internal:8099';
const SLUG = 'webvivo-test';

/** Pide a la web local desde dentro del contenedor, con el nombre por el que se conoce ella misma. */
function pide(method: string, url: string, headers: Record<string, string> = {}, body?: string): Promise<{ status: number; body: string; location: string | null; tipo: string | null }> {
  const u = new URL(url);
  const [host, port] = RED.split(':');
  return new Promise((ok, mal) => {
    const r = http.request({ host, port, method, path: u.pathname + u.search, headers: { ...headers, Host: u.host, ...(body ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}) } }, (res) => {
      const t: Buffer[] = [];
      res.on('data', (c) => t.push(c)).on('end', () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(t).toString('utf8'), location: res.headers.location ?? null, tipo: res.headers['content-type'] ?? null }));
    });
    r.on('error', mal).end(body);
  });
}
const conector: HttpFn = async (q) => { const r = await pide(q.method, q.url, q.headers, q.body); return { status: r.status, body: r.body }; };
const visita: Fetcher = async (url) => { const r = await pide('GET', url); return { status: r.status, location: r.location, contentType: r.tipo, xRobots: null, body: r.body, bytes: r.body.length, ms: 1 }; };
const deps: Deps = { http: conector, fetcher: visita, origen: w.origin };
const sitio = { origin: w.origin, keyId: w.keyId, secret: w.secret };

let tenantId: string;
let site: WebSite;
let by: { userId: number; name: string };
const limpiar = async () => { await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`)); await db.delete(tenants).where(eq(tenants.slug, SLUG)); };
const lee = async (url: string): Promise<Leido> => { const [r] = await resolver(conector, sitio, [url]); if (!r?.objeto) throw new Error(`No resuelve ${url}: ${r?.motivo}`); return leer(conector, sitio, r.objeto); };
const hasta = async (id: string) => { let r = { sigue: true, estado: '' }; for (let i = 0; i < 40 && r.sigue; i++) r = await avanzar(tenantId, id, deps); return (await leerRun(tenantId, id))!; };
const nuevo = (recipe: string, input: Record<string, unknown>) => crearRun(tenantId, { siteId: site.id, projectId: null, clientId: null, recipe, title: `Vivo ${recipe}`, origin: { kind: 'panel', ref: null }, input, by });
const motivos = async (id: string) => (await leerItems(id)).map((i) => `${i.status}: ${i.reason ?? ''}`).join(' | ');
/** Un trozo de texto de la página, de tres palabras, en el que se puede poner un enlace. */
function ancla(p: Leido): string {
  for (const s of p.segmentos) {
    if (!s.enlazable || !s.editable || /<a\b/i.test(s.html)) continue;
    const m = s.html.split(/<[^>]*>/).map((t) => t.trim()).find((t) => /^[^&\\]*$/.test(t) && t.split(/\s+/).length >= 4);
    if (m) return m.split(/\s+/).slice(1, 4).join(' ').replace(/[.,;:]+$/, '');
  }
  throw new Error(`Sin texto enlazable en ${p.url} (${p.editor})`);
}
const EDITORES = Object.entries(w.urls).filter(([, u]) => typeof u === 'string');

describe.skipIf(!RUTA)('Brain contra un WordPress de verdad', () => {
  beforeAll(async () => {
    await limpiar();
    tenantId = (await db.insert(tenants).values({ name: 'Web de verdad (prueba)', slug: SLUG }).returning())[0].id;
    const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId }).returning();
    by = { userId: u.id, name: 'Prueba' };
    await db.insert(webSettings).values({ tenantId, enabled: true, mode: 'real' });
    [site] = await db.insert(webSites).values({ tenantId, name: 'Local', kind: 'wordpress', ownership: 'propia', domain: 'wp.test', status: 'activa', connectorKeyId: w.keyId, connectorSecret: seal(w.secret) }).returning();
  });
  afterAll(limpiar);

  it('se conecta y dice qué sabe hacer', async () => {
    const e = await comprobarConexion(tenantId, site.id, 'Prueba', { http: conector, origen: w.origin });
    expect(e.capacidades.join(' ')).toMatch(/texto\.enlace@gutenberg/);
  });

  it.each(EDITORES)('%s: pone un enlace, se ve desde fuera y al deshacer queda idéntica', async (_editor, url) => {
    const antes = await lee(url);
    const destino = EDITORES.map(([, u]) => u).find((u) => u !== url && !antes.enlaces.some((l) => l.url.replace(/\/$/, '').endsWith(new URL(u).pathname.replace(/\/$/, ''))))!;
    const run = await nuevo('enlaces', { to: destino, links: [{ url, anchor: ancla(antes) }] });
    const fin = await hasta(run.id);
    expect(fin.status, await motivos(run.id)).toBe('por_revisar');
    expect((await leerItems(run.id))[0], await motivos(run.id)).toMatchObject({ status: 'comprobado', reason: null });
    expect((await lee(url)).enlaces.length).toBe(antes.enlaces.length + 1);
    await deshacerTodo(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('deshecha');
    expect((await lee(url)).huella).toBe(antes.huella);
  });

  it.each(EDITORES)('%s: cambia título y descripción y los repone', async (_editor, url) => {
    const antes = await lee(url);
    ia.meta.mockResolvedValue({ valor: { titulo: 'Escaleras y barandillas a medida', descripcion: 'Fabricamos y montamos escaleras y barandillas a medida para interior y exterior, con equipo propio y trato cercano.' }, usd: 0 });
    const run = await nuevo('meta', { pages: [{ url, titulo: true, descripcion: true }] });
    await hasta(run.id);
    expect((await leerItems(run.id))[0], await motivos(run.id)).toMatchObject({ status: 'comprobado' });
    await deshacerTodo(tenantId, run.id, by);
    await hasta(run.id);
    expect((await lee(url)).meta.hash).toBe(antes.meta.hash);
  });

  it.each(EDITORES)('%s: reescribe un párrafo, añade una sección con el visto bueno y lo deja igual al deshacer', async (_editor, url) => {
    const antes = await lee(url);
    const p = antes.segmentos.find((s) => s.tipo === 'p' && s.editable && !/<(a|img|span)\b/i.test(s.html) && s.texto.split(/\s+/).length > 5)!;
    ia.mejoras.mockResolvedValue({ valor: { cambios: [{ ref: p.ref, accion: 'insertar', bloques: [{ tipo: 'h2', texto: 'Cómo trabajamos' }, { tipo: 'p', texto: 'Medimos, fabricamos & montamos con equipo propio.' }, { tipo: 'ul', items: ['Visita', 'Montaje'] }], motivo: 'Sección nueva' }] }, usd: 0 });
    const run = await nuevo('mejorar', { pages: [{ url, encargo: 'Explicar cómo trabajamos' }] });
    expect((await hasta(run.id)).status, await motivos(run.id)).toBe('lista');
    expect((await lee(url)).huella).toBe(antes.huella);
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    expect((await leerItems(run.id))[0], await motivos(run.id)).toMatchObject({ status: 'comprobado' });
    await deshacerTodo(tenantId, run.id, by);
    await hasta(run.id);
    expect((await lee(url)).huella).toBe(antes.huella);
  });

  it('redirige una página y la deja como estaba', async () => {
    const [[, de], [, a]] = EDITORES;
    const run = await nuevo('redirigir', { pairs: [{ from: de, to: a }] });
    await hasta(run.id);
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    expect((await leerItems(run.id))[0], await motivos(run.id)).toMatchObject({ status: 'comprobado' });
    await deshacerTodo(tenantId, run.id, by);
    await hasta(run.id);
    expect((await visita(de)).status).toBe(200);
  });
});
