// Módulo Web · el diagnóstico contra la base de datos: qué da por arreglado y qué no.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, crawlLinks, crawlPages, crawlRuns, findings, gscPages, gscProperties, gscQueries, projectAssets, projects, seoPlanItems, seoTasks, tenants, webRunItems, webRuns, webSites } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { ensureGscPartition } from '@/lib/core/gsc';
import { diagnosticarWeb, registerWebDiagnostico, revisarAhora } from '@/lib/web/diagnostico/motor';
import { getSaludView } from '@/lib/seo/salud/view';
import { registerTaskChecks } from '@/lib/seo/tareas/comprobar';
import { markPoint, syncTasks } from '@/lib/seo/tareas/tareas';
import { DEL_PLUGIN } from '@/lib/web/diagnostico/reglas';
import type { Consulta } from '@/lib/web/diagnostico/seguridad';
import { turno } from '@/lib/web/diagnostico/agotados';
import type { LeerJson } from '@/lib/web/diagnostico/catalogo';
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
  it('plugins con fallo: si la fuente no contesta no cambia nada; al actualizar se cierra', async () => {
    const plugins = [{ archivo: 'uno/u.php', nombre: 'Uno', version: '1.0', disponible: '2.0' }, { archivo: 'dos/d.php', nombre: 'Dos', version: '1.0', disponible: null }];
    const http = async () => ({ status: 200, body: JSON.stringify({ plugins }) });
    const pasa = (seguridad: Consulta) => diagnosticarWeb(b.tenantId, { ...site, env: { ...(site.env ?? {}), version: '2.6.0' } }, { fetcher: async () => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: BIEN, bytes: 0, ms: 1 }), contenedor: async () => null, http, seguridad, pausa: 0 });
    const quedan = async () => (await db.select({ e: findings.evidence }).from(findings).where(and(eq(findings.projectId, site.projectId!), eq(findings.kind, 'web.plugin_con_fallo'), eq(findings.status, 'abierto')))).map((f) => (f.e as { nombre: string }).nombre).sort();
    const rango = [{ desde: null, desdeOp: null, hasta: '2.0', hastaOp: 'lt', nota: 9.8, cuenta: false, pica: false }];
    await pasa(async () => rango);
    expect(await quedan()).toEqual(['Dos', 'Uno']);
    await pasa(async () => { throw new Error('caída'); });
    expect(await quedan()).toEqual(['Dos', 'Uno']);
    plugins[0].version = '2.0';
    await pasa(async (n) => (n === 'uno' ? rango : null));
    expect(await quedan()).toEqual(['Dos']);
    plugins.pop();
    await pasa(async () => rango);
    expect(await quedan()).toEqual([]);
  });
  it('detrás del cartel de «Próximamente» nada se da por arreglado; al abrir la tienda, el cartel se cierra', async () => {
    const CARTEL = `<html><head><meta name='woo-coming-soon-page' content='yes'></head><body>Muy pronto</body></html>`;
    const cartel = async () => (await kinds('web.tienda_cerrada')).length;
    await pasada((r) => ({ status: 200, html: r === '/a/' ? RELLENO : BIEN }));
    expect([DEL_PLUGIN.has('web.plugins_antiguos'), DEL_PLUGIN.has('web.sin_llamada')]).toEqual([true, false]);
    for (const cerrada of [['/a/'], RUTAS]) {
      await pasada((r) => ({ status: 200, html: cerrada.includes(r) ? CARTEL : BIEN }));
      expect([await abiertos(), await cartel()]).toEqual([['/a/'], 1]);
    }
    await pasada(() => ({ status: 200, html: BIEN }));
    expect([await abiertos(), await cartel()]).toEqual([[], 0]);
  });
  it('tienda: manda el catálogo entero; si no contesta, ni abre ni cierra', async () => {
    const TIENDA = '<link href="/wp-content/plugins/woocommerce/x.css"><h1>Tienda</h1><a href="/contacto/">Contacto</a>';
    const FICHA = '<body class="single-product"><h1>Foco</h1><div id="tab-description">Bonito</div><a href="/contacto/">Contacto</a></body>';
    const todo = `<p>${'palabra '.repeat(60)}</p>`;
    const uno = (id: number, description: string) => ({ id, name: `Foco modelo ${id}`, permalink: `${O}/product/f${id}/`, type: 'simple', sku: `R${id}`, global_unique_id: '8', images: [{}], description, short_description: '', is_purchasable: true });
    let conTexto: (r: string) => boolean = () => false;
    const va = (json: LeerJson) => diagnosticarWeb(b.tenantId, site, {
      fetcher: async (u) => { const r = new URL(u).pathname; return { status: 200, location: null, contentType: 'text/html', xRobots: null, body: conTexto(r) ? FICHA.replace('Bonito', `<p>${`${r} lleva su propio texto `.repeat(15)}</p>`) : r === '/a/' ? FICHA : TIENDA, bytes: 0, ms: 1 }; }, contenedor: async () => null, pausa: 0, json
    });
    const de = (...ps: unknown[]) => async (u: string) => ({ status: 200, total: null, datos: u.includes('categories') ? [] : ps });
    const hay = async () => (await db.select({ kind: findings.kind, url: findings.url }).from(findings).where(and(eq(findings.projectId, site.projectId!), eq(findings.status, 'abierto'), sql`${findings.kind} LIKE 'web.producto%'`))).map((f) => `${f.kind.slice(4)} ${f.url && new URL(f.url).pathname}`).sort();
    // La ficha de /a/ se abre y parece vacía, pero el catálogo no la tiene: no se avisa dos veces de lo mismo.
    await va(de(uno(1, ''), uno(2, todo), uno(3, '')));
    expect(await hay()).toEqual(['producto_sin_texto /product/f1/', 'producto_sin_texto /product/f3/']);
    // No contesta: se abre lo que se ve en la página, y nada se da por arreglado.
    await va(async () => null);
    expect(await hay()).toEqual(['producto_sin_texto /a/', 'producto_sin_texto /product/f1/', 'producto_sin_texto /product/f3/']);
    // El texto está en la página, hecho con el maquetador: se cierran las que se abren y lo llevan, no las demás.
    conTexto = (r) => r === '/product/f1/' || r === '/product/f3/';
    await va(de(uno(1, ''), uno(2, todo), uno(3, '')));
    expect(await hay()).toEqual(['producto_sin_texto /a/']);
    conTexto = () => false;
    await va(de(uno(1, todo), uno(2, todo.replace('palabra', 'otra')), uno(3, '')));
    expect(await hay()).toEqual(['producto_sin_texto /product/f3/']);
    // Una tienda que no enseña el catálogo se mira como antes, página a página.
    await va(async () => ({ status: 404, total: null, datos: null }));
    expect(await hay()).toContain('producto_sin_texto /a/');
    await va(de(uno(1, todo)));
    expect(await hay()).toEqual([]);
    // Un producto sin precio sigue avisado aunque otros muchos dejen de venderse.
    const caro = (id: number, vende: boolean) => ({ ...uno(id, `<p>${`modelo${id} `.repeat(50)}</p>`), is_purchasable: vende });
    await va(de(...[1, 2, 3, 4, 5, 6].map((i) => caro(i, i !== 1))));
    expect(await hay()).toEqual(['producto_incompleto /product/f1/']);
    await va(de(...[1, 2, 3, 4, 5, 6].map((i) => caro(i, i > 3))));
    expect(await hay()).toEqual(['producto_incompleto /product/f1/']);
    await va(de(...[1, 2, 3, 4, 5, 6].map((i) => caro(i, true))));
    expect(await hay()).toEqual([]);
  });
  it('tienda: avisa si Google lee el precio sin IVA, y solo lo cierra al comprobarlo', async () => {
    const todos = [1, 2, 3].map((id) => ({ id, name: `Foco modelo ${id}`, permalink: `${O}/product/f${id}/`, type: 'simple', sku: `R${id}`, global_unique_id: '8', images: [{}], description: `<p>${`modelo${id} `.repeat(50)}</p>`, short_description: '', is_purchasable: true, prices: { price: '2420', currency_minor_unit: 2 } }));
    const va = (precio: string | null) => diagnosticarWeb(b.tenantId, site, {
      fetcher: async (u) => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: `<link href="/wp-content/plugins/woocommerce/x.css"><h1>Tienda</h1><a href="/contacto/">Contacto</a>${precio && u.includes('/product/') ? `<script type="application/ld+json">{"@type":"Product","name":"${u}","offers":{"price":"${precio}"}}</script>` : ''}`, bytes: 0, ms: 1 }),
      contenedor: async () => null, pausa: 0, json: async (u) => ({ status: 200, total: null, datos: u.includes('categories') ? [] : todos })
    });
    const hay = async () => (await db.select({ e: findings.evidence }).from(findings).where(and(eq(findings.projectId, site.projectId!), eq(findings.status, 'abierto'), eq(findings.kind, 'web.precio_sin_iva')))).map((f) => (f.e as { detalle: string }).detalle);
    await va('20.00');
    expect(await hay()).toEqual(['En «Foco modelo 1» el cliente ve 24,20 € y Google lee 20,00 €']);
    // Sin datos en la ficha no se sabe: sigue abierto.
    await va(null);
    expect(await hay()).toHaveLength(1);
    await va('24.20');
    expect(await hay()).toEqual([]);
  });
  it('de la tienda a la tarea: se ve en Salud web, lleva nombre y fecha, y lo arreglado se marca solo', async () => {
    const P = site.projectId!;
    const ficha = (id: number, foto: boolean) => ({ id, name: `Foco modelo ${id}`, permalink: `${O}/product/f${id}/`, type: 'simple', sku: `R${id}`, global_unique_id: '8', images: foto ? [{}] : [], description: `<p>${`modelo${id} `.repeat(50)}</p>`, short_description: '', is_purchasable: true });
    const va = (...fotos: boolean[]) => diagnosticarWeb(b.tenantId, site, {
      fetcher: async () => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: '<link href="/wp-content/plugins/woocommerce/x.css"><h1>Tienda</h1><a href="/contacto/">Contacto</a>', bytes: 0, ms: 1 }),
      contenedor: async () => null, pausa: 0,
      json: async (u) => ({ status: 200, total: null, datos: u.includes('categories') ? [] : fotos.map((f, i) => ficha(i + 1, f)) })
    });
    await va(false, false, true);
    const fs = await db.select().from(findings).where(and(eq(findings.projectId, P), eq(findings.kind, 'web.producto_incompleto'), eq(findings.status, 'abierto')));
    expect(fs).toHaveLength(2);
    expect((await getSaludView(b.tenantId, P, null))!.open.find((f) => f.kind === 'web.producto_incompleto')).toMatchObject({ tipo: { title: expect.stringMatching(/^[A-Z]/) }, evidence: { nombre: expect.stringContaining('Foco modelo') } });
    await db.insert(seoPlanItems).values({ tenantId: b.tenantId, projectId: P, planKey: 'datos_tienda:p', title: 'Revisar los datos de 2 productos', description: 'x', technique: 'datos_tienda', findingIds: fs.map((f) => f.id), urls: fs.map((f) => f.url!), estHours: '1.0', status: 'aprobada', evidence: { fecha: '2027-01-04' } });
    const tarea = async () => { await syncTasks(b.tenantId, P); return (await db.select().from(seoTasks).where(and(eq(seoTasks.projectId, P), sql`${seoTasks.title} LIKE '%datos%'`)))[0]; };
    const t = await tarea();
    expect(t).toMatchObject({ dueOn: '2027-01-04', marks: {} });
    expect(t.points.map((p) => p.text).sort()).toEqual(['Foco modelo 1', 'Foco modelo 2']);
    const [otra] = await db.insert(seoPlanItems).values({ tenantId: b.tenantId, projectId: P, planKey: 'producto_descrito:p', title: 'Describir 2 productos de la tienda', description: 'x', technique: 'producto_descrito', findingIds: fs.map((f) => f.id), urls: fs.map((f) => f.url!), estHours: '1.0', status: 'aprobada' }).returning();
    await tarea();
    const [s] = await db.select().from(seoTasks).where(eq(seoTasks.originRef, otra.id));
    expect(s.points.map((p) => p.text).sort()).toEqual(['Foco modelo 1', 'Foco modelo 2']);
    // Al acabar la revisión, la tarea ya está al día: nadie tiene que pulsar «Actualizar tareas».
    await db.update(projects).set({ service: 'seo', status: 'active' }).where(eq(projects.id, P));
    registerTaskChecks();
    await va(true, false, true);
    const marcas = Object.entries((await db.select().from(seoTasks).where(eq(seoTasks.id, t.id)))[0].marks);
    expect(marcas).toMatchObject([[expect.stringMatching(/f1$/), { by: 'Brain', sola: true }]]);
    await va(false, false, true);
    expect((await tarea()).marks).toEqual({});
    // Si una persona quita la marca de Brain, no se vuelve a poner sola.
    await va(true, false, true);
    const [clave] = Object.keys((await tarea()).marks);
    await markPoint(b.tenantId, t.id, clave, false, { name: 'Jesús' });
    expect((await tarea()).marks[clave]).toMatchObject({ by: 'Jesús', falta: expect.stringContaining('sigue pendiente') });
  });
  it('«Revisar la web»: sin proyecto no; si ya está en marcha, no se encola otra vez', async () => {
    await expect(revisarAhora(b.tenantId, '00000000-0000-4000-8000-000000000000', 'Yo')).rejects.toThrow('no existe');
    const quien = async (d: object) => db.update(webSites).set(d).where(eq(webSites.id, site.id));
    await quien({ projectId: null });
    await expect(revisarAhora(b.tenantId, site.id, 'Yo')).rejects.toThrow('proyecto');
    await quien({ projectId: site.projectId, checkedAt: new Date() });
    expect(await revisarAhora(b.tenantId, site.id, 'Yo')).toContain('historial');
    expect(await revisarAhora(b.tenantId, site.id, 'Yo')).toContain('Ya la está');
  });
  it('si la portada manda a /es/, esa es la portada', async () => {
    const r = await pasada((x) => (x === '/' ? { status: 302, a: '/es/' } : { status: 200, html: x === '/a/' ? RELLENO : BIEN }));
    expect(r?.paginas).toBe(RUTAS.length);
    expect(await abiertos()).toEqual(['/a/']);
    // A otra web no se la sigue.
    expect(await pasada((x) => (x === '/' ? { status: 301, a: 'https://otra-web.example/' } : { status: 200, html: BIEN }))).toMatchObject({ paginas: 0 });
    expect(await abiertos()).toEqual(['/a/']);
  });
  it('cookies: si el conector no contesta, ni abre ni cierra el aviso', async () => {
    const MIDE = `${BIEN}<script src="https://www.googletagmanager.com/gtag/js?id=G-ABC1234567"></script>`;
    const ver = async (html: string, conConector: boolean) => {
      let llamadas = 0;
      await diagnosticarWeb(b.tenantId, conConector ? { ...site, env: { ...site.env, version: '2.1.0' } } : site, {
        fetcher: async () => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: html, bytes: 0, ms: 1 }),
        http: async () => { llamadas++; throw new Error('corte'); },
        contenedor: async () => null, pausa: 0
      });
      expect(llamadas > 0).toBe(conConector);
      return (await kinds('web.medir_sin_permiso')).length;
    };
    expect(await ver(MIDE, true)).toBe(0);
    expect(await ver(MIDE, false)).toBe(1);
    expect(await ver(BIEN, true)).toBe(1);
    expect(await ver(BIEN, false)).toBe(0);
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
  describe('productos agotados', () => {
    const HAY = '<button class="single_add_to_cart_button">Añadir</button>';
    const NO = '<p class="stock out-of-stock">Agotado</p>';
    const AVISO = '<p>Este producto está agotado. Puedes mirar <a href="/a/">otro</a>.</p>';
    const prod = (html: string, clase = 'single-product') => `<html><body class="${clase}"><main><h1>Mesa</h1>${html}</main></body></html>`;
    /** Lo que Brain hizo en un producto, y cuándo. */
    const hizo = async (ruta: string, quita: boolean, hace: number, status = 'aceptado') => {
      const createdAt = new Date(Date.now() - hace * 86_400_000);
      const [run] = await db.insert(webRuns).values({ tenantId: b.tenantId, siteId: site.id, recipe: 'agotados', originKind: 'panel', title: 'Prueba', status: 'aceptada', requestedBy: 'Prueba', createdAt }).returning();
      return (await db.insert(webRunItems).values({ runId: run.id, tenantId: b.tenantId, targetKey: ruta, url: `${O}${ruta}`, status, payload: { espera: quita ? { quita: true } : { frase: 'x' } }, createdAt }).returning())[0].id;
    };
    const con = (extra: Record<string, string | number>, base = BIEN) => pasada((r) => {
      const x = extra[r];
      return r.endsWith('.txt') || r.endsWith('.xml') ? { status: 404 } : typeof x === 'number' ? { status: x } : { status: 200, html: x ?? base };
    });
    const rutas = async (kind: string) => (await kinds(kind)).map((f) => new URL(f.url!).pathname).sort();
    const DE_MAS = 'web.aviso_agotado_de_mas';
    it('avisa si vuelve a haber y el aviso sigue; un corte no lo cierra, quitarlo sí, y repuesto otra vez avisa de nuevo', async () => {
      await hizo('/p1/', false, 10);
      await con({ '/p1/': prod(NO + AVISO) });
      expect(await rutas(DE_MAS)).toEqual([]);
      await con({ '/p1/': prod(HAY + AVISO) });
      expect(await rutas(DE_MAS)).toEqual(['/p1/']);
      for (const x of [503, prod(HAY + NO + AVISO)]) { await con({ '/p1/': x }); expect(await rutas(DE_MAS)).toEqual(['/p1/']); }
      // Quitado a mano.
      await con({ '/p1/': prod(HAY) });
      expect(await rutas(DE_MAS)).toEqual([]);
      await con({ '/p1/': prod(HAY + AVISO) });
      // Quitado por Brain: ni se abre la página.
      await hizo('/p1/', true, 5);
      await con({ '/p1/': prod(HAY + AVISO) });
      expect(await rutas(DE_MAS)).toEqual([]);
      const otro = await hizo('/p1/', false, 1);
      await con({ '/p1/': prod(HAY + AVISO) });
      expect(await rutas(DE_MAS)).toEqual(['/p1/']);
      const todos = await db.select({ key: findings.dedupeKey, status: findings.status }).from(findings).where(and(eq(findings.projectId, site.projectId!), eq(findings.kind, DE_MAS)));
      expect(todos).toHaveLength(2);
      expect(todos.find((f) => f.status === 'abierto')!.key).toBe(`${DE_MAS}:${otro}`);
      // Lo que no llegó a la web no cuenta.
      await hizo('/p2/', false, 1, 'falta');
      await con({ '/p1/': prod(NO + AVISO), '/p2/': prod(HAY + AVISO) });
      expect(await rutas(DE_MAS)).toEqual([]);
    });
    it('sus páginas no cambian lo que se deduce de la web', async () => {
      const SIN = '<h1>Servicio</h1><p>Hacemos reformas.</p>';
      await con({}, SIN);
      const antes = await rutas('web.sin_llamada');
      expect(antes.length).toBeGreaterThan(0);
      const muchas = Array.from({ length: 9 }, (_, i) => `/m${i}/`);
      for (const m of muchas) await hizo(m, false, 1);
      // Nueve artículos harían de la web un blog; nueve cortes, una pasada poco fiable.
      await con(Object.fromEntries(muchas.map((m) => [m, prod('', 'single-post')])), SIN);
      expect(await rutas('web.sin_llamada')).toEqual(antes);
      await con(Object.fromEntries(muchas.map((m) => [m, 503])));
      expect(await rutas('web.sin_llamada')).toEqual([]);
      await db.delete(webRuns).where(eq(webRuns.tenantId, b.tenantId));
    });
    it('en Google: agotado y sin proponer otro; sin Search Console no se cierra', async () => {
      const EN_GOOGLE = 'web.agotado_en_google';
      const [run] = await db.select().from(crawlRuns).where(eq(crawlRuns.projectId, site.projectId!)).orderBy(desc(crawlRuns.finishedAt)).limit(1);
      const fila = (r: string, mas: Partial<typeof crawlPages.$inferInsert> = {}) => ({ runId: run.id, url: `${O}${r}`, urlHash: sha1(`${O}${r}`), statusCode: 200, title: r, wordCount: 5, depth: 9, jsonld: [{ '@type': 'Product', offers: { availability: 'https://schema.org/OutOfStock' } }], ...mas });
      await db.insert(crawlPages).values([fila('/g1/'), fila('/g2/'), fila('/g3/', { robotsMeta: 'noindex' }), fila('/g4/', { canonical: `${O}/g1/` }), fila('/g5/'), fila('/g6/')]);
      const [cliente] = await db.select({ c: projects.clientId }).from(projects).where(eq(projects.id, site.projectId!));
      const [a] = await db.insert(clientAssets).values({ tenantId: b.tenantId, clientId: cliente.c!, kind: 'search_console', label: 'GSC 2', value: `${O}/2` }).returning();
      await db.insert(projectAssets).values({ projectId: site.projectId!, clientAssetId: a.id });
      const dia = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
      const [prop] = await db.insert(gscProperties).values({ tenantId: b.tenantId, siteUrl: `${O}/2/`, kind: 'prefijo', clientAssetId: a.id, lastDate: dia }).returning();
      try {
        await ensureGscPartition(dia);
        const [q] = await db.insert(gscQueries).values({ propertyId: prop.id, query: 'mesa', queryHash: sha1('mesa'), firstSeen: dia }).returning();
        for (const [r, n] of [['/g1/', 50], ['/g2/', 40], ['/g3/', 40], ['/g4/', 40], ['/g5/', 9], ['/g6/', 30]] as const) {
          const [p] = await db.insert(gscPages).values({ propertyId: prop.id, url: `${O}${r}`, urlHash: sha1(`${O}${r}`), firstSeen: dia }).returning();
          await db.execute(sql`INSERT INTO gsc_daily (property_id, date, search_type, device, query_id, page_id, clicks, impressions, pos_sum) VALUES (${prop.id}, ${dia}, 1, 1, ${q.id}, ${p.id}, 0, ${n}, 100)`);
        }
        const todas = Object.fromEntries(['/g1/', '/g3/', '/g4/', '/g5/'].map((r) => [r, prod(NO)]));
        // El 2 ya propone otro; el 6 es un listado, no un producto.
        await con({ ...todas, '/g2/': prod(NO + AVISO), '/g6/': prod(NO, 'archive') });
        expect(await kinds(EN_GOOGLE)).toMatchObject([{ url: `${O}/g1/`, evidence: { impresiones: 50 } }]);
        await db.update(gscProperties).set({ lastDate: null }).where(eq(gscProperties.id, prop.id));
        await con({ '/g1/': prod(NO + AVISO) });
        expect(await rutas(EN_GOOGLE)).toEqual(['/g1/']);
        await db.update(gscProperties).set({ lastDate: dia }).where(eq(gscProperties.id, prop.id));
        await con({ '/g1/': 503 });
        expect(await rutas(EN_GOOGLE)).toEqual(['/g1/']);
        // Aunque ya no salga en el repaso, se vuelve a mirar y se cierra.
        await db.update(crawlPages).set({ jsonld: null }).where(and(eq(crawlPages.runId, run.id), eq(crawlPages.url, `${O}/g1/`)));
        await con({ '/g1/': prod(HAY) });
        expect(await rutas(EN_GOOGLE)).toEqual([]);
      } finally {
        await db.execute(sql`DELETE FROM gsc_daily WHERE property_id = ${prop.id}`);
        await db.delete(gscProperties).where(eq(gscProperties.id, prop.id));
        await db.delete(crawlPages).where(and(eq(crawlPages.runId, run.id), sql`${crawlPages.url} ~ '/g[0-9]/$'`));
      }
    });
    it('con más de veinte, cada semana le toca a las siguientes', () => {
      const xs = Array.from({ length: 45 }, (_, i) => i);
      const vistos = new Set([0, 1, 2].flatMap((s) => turno(xs, new Date(s * 7 * 86_400_000))));
      expect(vistos.size).toBe(45);
      expect(turno(xs, new Date())).toHaveLength(20);
    });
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
  it('sin traducir: el aviso solo se cierra cuando la página tiene su traducción', async () => {
    const [run] = await db.select().from(crawlRuns).where(eq(crawlRuns.projectId, site.projectId!)).orderBy(desc(crawlRuns.finishedAt)).limit(1);
    const con = async (traducidas: string[]) => {
      for (const r of RUTAS) await db.update(crawlPages).set({ lang: 'es', hreflang: traducidas.includes(r) ? [{ lang: 'es', url: `${O}${r}` }, { lang: 'ca', url: `${O}/ca${r}` }] : [] }).where(and(eq(crawlPages.runId, run.id), eq(crawlPages.url, `${O}${r}`)));
      await pasada((r) => (r.endsWith('.txt') || r.endsWith('.xml') ? { status: 404 } : { status: 200, html: BIEN }));
      return (await kinds('web.sin_traducir')).map((f) => new URL(f.url!).pathname);
    };
    expect(await con(['/', '/a/', '/b/', '/c/', '/d/'])).toEqual(['/e/']);
    // Ahora faltan casi todas: no se avisa de más, pero la de antes sigue sin arreglar.
    expect(await con(['/', '/a/'])).toEqual(['/e/']);
    expect(await con([])).toEqual(['/e/']);
    expect(await con(RUTAS)).toEqual([]);
    // Sale del rastreo: si se abre, sigue sin traducir; si ya no existe, se cierra.
    await con(['/', '/a/', '/b/', '/c/', '/d/']);
    await db.update(crawlPages).set({ url: `${O}/otra/` }).where(and(eq(crawlPages.runId, run.id), eq(crawlPages.url, `${O}/e/`)));
    try {
      expect(await con(['/', '/a/', '/b/', '/c/', '/d/'])).toContain('/e/');
      await pasada((r) => (r === '/e/' || r.endsWith('.txt') || r.endsWith('.xml') ? { status: 404 } : { status: 200, html: BIEN }));
      expect((await kinds('web.sin_traducir')).map((f) => new URL(f.url!).pathname)).not.toContain('/e/');
    } finally { await db.update(crawlPages).set({ url: `${O}/e/` }).where(and(eq(crawlPages.runId, run.id), eq(crawlPages.url, `${O}/otra/`))); }
  });
});
