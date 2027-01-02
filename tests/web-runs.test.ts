import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs, clients, jobs, projects, tenants, users, webRunItems, webRuns, webSettings, webSites, webSkillNotes, type WebSite } from '@/lib/db/schema';
import { EXEC_OPEN, onExecution, type ExecEvent } from '@/lib/core/executions';
import { seal } from '@/lib/web/store';
import { aceptar, aprobar, avanzar, corregir, crearRun, deEstreno, cancelar, deshacerTodo, deshacerUno, leerItems, leerRun, huecoPiloto, muestraDe, pasada, seguir, webLista, type Deps } from '@/lib/web/runs/motor';
import { buscarAncla, cola, datosInventados, deformada, elegirDestino, arranqueVisto, forma, hayQueParar, huellaPlan, mismaUrl, PASOS, rota, soloVisibles, validarEdiciones, validarMeta } from '@/lib/web/runs/rules';
import { codigoDe, comprobarConexion, marcarSinWordPress, prepararConexion } from '@/lib/web/runs/conectar';
import { pareceWordPress } from '@/lib/web/runs/detectar';
import { refrescarViejas } from '@/lib/web/runs/entorno';
import { disponible } from '@/lib/web/runs/register';
import { RECETAS } from '@/lib/web/runs/recetas';
import { LO_PIDE_EL_PILOTO } from '@/lib/seo/piloto/rules';
import { enSuSitio } from '@/lib/web/runs/borrador';
import { deleteSite } from '@/lib/web/store';
import { contextoNegocio } from '@/lib/web/habilidades/contexto';
import { WebFalsa } from './web-runs-sim';

const ia = vi.hoisted(() => ({ elegir: vi.fn(), meta: vi.fn(), mejoras: vi.fn(), repasar: vi.fn() }));
const todoVale = async (_q: unknown, _h: string, _e: string, _p: unknown, piezas: { id: string }[]) => ({ usd: 0.01, valor: new Map(piezas.map((x) => [x.id, { veredicto: 'vale', motivo: '' }])) });
vi.mock('@/lib/web/runs/ia', () => ({ elegirSitio: ia.elegir, escribirMeta: ia.meta, proponerMejoras: ia.mejoras, describirImagenes: vi.fn(), repasar: ia.repasar }));

const SLUG = 'webruns-test';
const O = 'https://ejemplo.test';
let tenantId: string;
let site: WebSite;
let by: { userId: number; name: string };
let web: WebFalsa;
const eventos: ExecEvent[] = [];
const deps = (): Deps => ({ http: web.http, fetcher: web.fetcher, origen: O });
const limpiar = async () => { await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`)); await db.delete(tenants).where(eq(tenants.slug, SLUG)); };

beforeAll(async () => {
  await limpiar();
  const [t] = await db.insert(tenants).values({ name: 'Trabajos en webs (prueba)', slug: SLUG }).returning();
  tenantId = t.id;
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId }).returning();
  by = { userId: u.id, name: 'Prueba' };
  await db.insert(webSettings).values({ tenantId, enabled: true, mode: 'real' });
  [site] = await db.insert(webSites).values({ tenantId, name: 'Ejemplo', kind: 'wordpress', ownership: 'propia', domain: 'ejemplo.test', status: 'activa', connectorKeyId: 'kid', connectorSecret: seal('s'.repeat(43)) }).returning();
  onExecution('panel', async (e) => void eventos.push(e));
});
afterAll(limpiar);
beforeEach(async () => {
  await db.delete(webRuns).where(eq(webRuns.tenantId, tenantId));
  await db.delete(jobs).where(eq(jobs.tenantId, tenantId));
  await db.update(webSites).set({ execEnabled: true, recipesOff: [], status: 'activa' }).where(eq(webSites.id, site.id));
  web = new WebFalsa();
  eventos.length = 0;
  Object.values(ia).forEach((f) => f.mockReset());
  ia.repasar.mockImplementation(todoVale);
});

const relleno = 'Trabajamos en toda la comarca con equipo propio y materiales de primera. Contamos con muchos años en el oficio y cuidamos cada detalle de la obra de principio a fin para que quede bien rematada y dure muchos años sin dar ningún problema a nadie de la casa.';
const conAncla = (n: number) => { for (let i = 1; i <= n; i++) web.pagina(`/p${i}/`, [`Hacemos reformas de baños en tu casa número ${i}.`, relleno]); web.pagina('/banos/', [relleno]); };
const enlaces = (n: number, anchor = 'reformas de banos') => ({ to: `${O}/banos/`, links: Array.from({ length: n }, (_, i) => ({ url: `${O}/p${i + 1}/`, anchor })) });
const nuevo = (recipe: string, input: Record<string, unknown>) => crearRun(tenantId, { siteId: site.id, projectId: null, clientId: null, recipe, title: 'Prueba', origin: { kind: 'panel', ref: null }, input, by });
const hasta = async (id: string, max = 30) => { let r = { sigue: true, estado: '' }; for (let i = 0; i < max && r.sigue; i++) r = await avanzar(tenantId, id, deps()); return (await leerRun(tenantId, id))!; };
const estados = async (id: string) => (await leerItems(id)).map((i) => i.status);

describe('reglas de los trabajos', () => {
  it('ningún paso lleva a un estado desconocido y los terminados no vuelven solos', () => {
    for (const [de, a] of Object.entries(PASOS)) for (const x of a) expect(PASOS, `${de}→${x}`).toHaveProperty(x);
    expect(PASOS.cancelada).toEqual([]);
    for (const s of EXEC_OPEN) expect(PASOS[s].length, s).toBeGreaterThan(0);
  });
  it('encuentra el texto sin fijarse en tildes ni mayúsculas y devuelve el que está escrito', () => {
    const s = (html: string, extra = {}) => ({ ref: 'c:0', tipo: 'p', html, texto: '', hash: 'h', enlazable: true, editable: true, ...extra });
    expect(buscarAncla([s('Hacemos Reformas de baños.')], 'reformas de banos')).toMatchObject({ ancla: 'Reformas de baños', n: 1 });
    expect(buscarAncla([s('<a href="/x">reformas</a> y reformas')], 'reformas')).toMatchObject({ n: 1 });
    expect(buscarAncla([s('Más &amp; más piscinas')], 'más & más')).toMatchObject({ ancla: 'Más & más' });
    expect(buscarAncla([s('Las reformasteis')], 'reformas')).toBeNull();
    // El trozo que se enseña empieza y acaba en palabra entera.
    expect(buscarAncla([s(`${'abcdefgh '.repeat(30)}reformas ${'abcdefgh '.repeat(30)}`)], 'reformas')?.contexto).toMatch(/^…(abcdefgh )+reformas( abcdefgh)+…$/);
    expect(buscarAncla([s(`${'abcdefgh '.repeat(30)}reformas en Reus.`)], 'reformas')?.contexto).toMatch(/reformas en Reus\.$/);
    expect(cola('uno importante descanso', 14)).toBe('…descanso');
    expect(cola('corto', 14)).toBe('corto');
    expect(buscarAncla([s('reformas', { enlazable: false })], 'reformas')).toBeNull();
  });
  it('para con tres fallos seguidos o dos de las cinco primeras', () => {
    expect(hayQueParar(['bien', 'falta', 'bien', 'bien'])).toBeNull();
    expect(hayQueParar(['falta', 'bien', 'falta', 'bien', 'bien'])).toBeTruthy();
    expect(hayQueParar(['bien', 'bien', 'bien', 'bien', 'bien', 'falta', 'falta', 'falta'])).toBeTruthy();
  });
  it('nota una página rota, aunque conteste 200', () => {
    expect(rota(500, null, 100, 0)).toBeTruthy();
    expect(rota(200, 'Ha habido un error crítico en esta web', 100, 9)).toBeTruthy();
    expect(rota(200, 'x', 100, 60)).toContain('desaparecido');
    expect(rota(200, 'x', 100, 95)).toBeNull();
    const buena = forma('<link rel="stylesheet" href="a"><link rel="stylesheet" href="b"><nav></nav><form></form><footer></footer>');
    expect(deformada(buena, buena)).toBeNull();
    expect(deformada(buena, forma('<nav></nav><form></form><footer></footer>'))).toContain('diseño');
    expect(deformada(buena, forma('<style></style><nav></nav><footer></footer>'))).toContain('formulario');
    expect(deformada(buena, forma('<style></style><form></form><footer></footer>'))).toContain('menú');
    expect(deformada(null, buena)).toBeNull();
  });
  it('deja fuera lo que la página no enseña, salvo que casi nada coincida', () => {
    const s = (texto: string) => ({ texto });
    const html = '<style>oculto de verdad</style><p>Reformas de ba&ntilde;os &#8220;a medida&#8221; en Sabadell</p><p>Llama al 600 000 000 para pedir cita en la tienda</p>';
    const [a, b, c] = [s('Reformas de baños "a medida" en Sabadell'), s('Llama al [telefono] para pedir cita en la tienda'), s('Oculto de verdad')];
    expect(soloVisibles([a, b, c], html)).toEqual([a, b]);
    expect(soloVisibles([c, s('Otro que no está')], html)).toHaveLength(2);
    expect(soloVisibles([c], null)).toEqual([c]);
  });
  it('no deja pasar datos que no están en la web', () => {
    expect(datosInventados('Más de 25 años y 300 €', 'Llevamos 25 años')).toHaveLength(1);
    expect(datosInventados('Llama al 666 777 888', 'Tel. 666777888')).toEqual([]);
    expect(datosInventados('Te garantizamos 3 años', 'nada')).toHaveLength(1);
    expect(validarMeta({ titulo: 'x'.repeat(80) }, '').titulo).toBeNull();
    const pagina = { segmentos: [{ ref: 'a', html: 'Texto <a href="/x">con enlace</a>', editable: true }, { ref: 'b', html: 'Texto', editable: true }] } as never;
    const v = validarEdiciones({ cambios: [{ ref: 'a', accion: 'sustituir', texto: 'Otro' }, { ref: 'b', accion: 'sustituir', texto: 'Mejor <script>' }, { ref: 'zz', texto: 'x' }] }, pagina, '');
    expect(v.buenas).toEqual([]);
  });
  it('misma dirección con o sin www, barra o http', () => {
    expect(mismaUrl('http://www.a.com/x', 'https://a.com/x/')).toBe(true);
    expect(mismaUrl('https://a.com/x', 'https://a.com/y')).toBe(false);
  });
});

describe('lo que pide el piloto', () => {
  const piloto = (x: Record<string, unknown>) => ({ ...x, verAntes: true, piloto: true });
  const meta = (...rutas: string[]) => ({ pages: rutas.map((r) => ({ url: `${O}${r}`, titulo: true })) });
  it('todo lo suyo existe, y nada llega a la web sin una persona', async () => {
    for (const k of LO_PIDE_EL_PILOTO) expect(RECETAS, k).toHaveProperty(k);
    conAncla(2);
    const antes = web.html('/p1/');
    const run = await nuevo('enlaces', piloto(enlaces(2)));
    expect(run).toMatchObject({ status: 'preparando', approvedByUserId: null });
    expect((await hasta(run.id)).status).toBe('lista');
    expect(web.html('/p1/')).toBe(antes);
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
    expect(web.html('/p1/')).not.toBe(antes);
  });
  it('de uno en uno, y nunca sobre una página que ya espera otro cambio', async () => {
    conAncla(2);
    expect(await huecoPiloto(tenantId, site.id, 'meta', meta('/p1/'))).toBeNull();
    const run = await nuevo('enlaces', piloto(enlaces(2)));
    expect(await huecoPiloto(tenantId, site.id, 'meta', meta('/otra/'))).toMatchObject({ parar: true });
    await hasta(run.id);
    expect(await huecoPiloto(tenantId, site.id, 'meta', meta('/p1'))).toMatchObject({ error: expect.stringContaining('otro cambio') });
    expect(await huecoPiloto(tenantId, site.id, 'meta', meta('/otra/'))).toBeNull();
  });
  it('tiene su propia reserva de IA', async () => {
    await db.insert(webRuns).values({ tenantId, siteId: site.id, recipe: 'meta', originKind: 'panel', title: 'x', status: 'aceptada', requestedBy: 'x', costUsd: '4.2', input: { piloto: true } });
    expect(await huecoPiloto(tenantId, site.id, 'meta', meta('/p1/'))).toMatchObject({ error: expect.stringContaining('hoy') });
    expect(await huecoPiloto(tenantId, site.id, 'nofollow', { pages: [{ url: `${O}/p1/`, to: [`${O}/banos/`] }] })).toBeNull();
  });
  it('si nadie lo aprueba en siete días, caduca; lo que pidió una persona, no', async () => {
    const viejo = new Date(Date.now() - 8 * 86_400_000);
    const [suyo, mio] = await db.insert(webRuns).values([{ piloto: true }, {}].map((input) => ({ tenantId, siteId: site.id, recipe: 'meta', originKind: 'panel' as const, title: 'x', status: 'lista' as const, requestedBy: 'x', updatedAt: viejo, input }))).returning();
    await pasada(tenantId, deps());
    expect((await leerRun(tenantId, suyo.id))!.status).toBe('cancelada');
    expect((await leerRun(tenantId, mio.id))!.status).toBe('lista');
  });
});

describe('un trabajo de principio a fin', () => {
  it('pone los enlaces, los comprueba, exige mirar la muestra y se acepta', async () => {
    conAncla(8);
    const run = await nuevo('enlaces', enlaces(8));
    expect(run.status).toBe('aplicando');
    const fin = await hasta(run.id);
    expect(fin.status).toBe('por_revisar');
    expect(web.html('/p1/')).toContain('<a href="https://ejemplo.test/banos/">reformas de baños</a>');
    const items = await leerItems(run.id);
    expect(items.every((i) => i.status === 'comprobado' && i.verify?.ok)).toBe(true);
    const muestra = muestraDe(run, items);
    expect(muestra).toHaveLength(5);
    await expect(aceptar(tenantId, run.id, muestra.slice(1), by)).rejects.toThrow();
    await aceptar(tenantId, run.id, muestra, by);
    expect((await leerRun(tenantId, run.id))!.status).toBe('aceptada');
    expect(eventos.at(-1)).toMatchObject({ state: 'aceptada', pendientes: [], by });
    expect(eventos.at(-1)!.urls).toHaveLength(8);
  });
  it('lo que ya estaba no se toca y lo que no encaja queda para una persona', async () => {
    web.pagina('/p1/', [`Mira <a href="${O}/banos/">baños</a>.`, relleno]);
    web.pagina('/p2/', ['Nada que ver.', relleno]);
    web.pagina('/banos/', [relleno]);
    ia.elegir.mockResolvedValue({ valor: null, usd: 0.001 });
    const run = await nuevo('enlaces', { to: `${O}/banos/`, links: [...enlaces(2).links, { url: `${O}/no-existe/`, anchor: 'x x x' }] });
    const fin = await hasta(run.id);
    expect(await estados(run.id)).toEqual(['comprobado', 'manual', 'manual']);
    expect(web.escrituras).toBe(0);
    expect(Number(fin.costUsd)).toBeCloseTo(0.001);
    await aceptar(tenantId, run.id, [], by);
    expect(eventos.at(-1)!.pendientes).toHaveLength(2);
  });
  it('si las palabras elegidas no sirven, lo intenta una segunda vez diciendo qué falló, y ninguna más', async () => {
    web.pagina('/banos/', [relleno]);
    web.pagina('/p1/', ['Cambiamos baños en tu casa sin obras.', relleno]);
    web.pagina('/p2/', ['Nada que ver.', relleno]);
    ia.elegir.mockReset();
    ia.elegir.mockImplementation(async (_q, p, _d, _a, nota) => ({ valor: { ref: p.segmentos[0].ref, ancla: nota && p.url.includes('/p1/') ? 'baños en tu casa' : 'sin obras' }, usd: 0.001 }));
    const run = await nuevo('enlaces', { to: `${O}/banos/`, links: [{ url: `${O}/p1/`, anchor: 'x x x' }, { url: `${O}/p2/`, anchor: 'x x x' }] });
    await hasta(run.id);
    expect(await estados(run.id)).toEqual(['comprobado', 'manual']);
    expect(web.html('/p1/')).toContain('>baños en tu casa</a>');
    expect(ia.elegir).toHaveBeenCalledTimes(4);
    expect(ia.elegir.mock.calls.filter((c) => /no describen la página de destino/.test(String(c[4])))).toHaveLength(2);
  });
  it('a una página de muestra sin terminar ni se la enlaza ni se la retoca a trozos, y no se gasta IA', async () => {
    conAncla(1);
    web.pagina('/banos/', ['China Palace', 'Hamburg (Germany)']);
    web.pinta = (path, html) => ({ status: 200, html: path === '/banos/' ? '<html lang="es"><head><title>Baños</title></head><body><h1>Restaurant Finder</h1><p>All Types All Regions China Palace Hamburg Germany Schnitzel Restaurant Berlin Germany Pizzeria New York</p></body></html>' : html });
    const enlazar = await nuevo('enlaces', enlaces(1));
    await hasta(enlazar.id);
    const retocar = await nuevo('mejorar', { pages: [{ url: `${O}/banos/`, encargo: 'mejorar' }] });
    await hasta(retocar.id);
    for (const r of [enlazar, retocar]) expect((await leerItems(r.id))[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('muestra') });
    expect(web.escrituras).toBe(0);
    web.pinta = null;
  });
  it('si se corta justo después de escribir, repetir no escribe dos veces', async () => {
    conAncla(1);
    let una = true;
    web.cortaTras = (r) => r === '/operar' && una && !(una = false);
    const run = await nuevo('enlaces', enlaces(1));
    expect((await avanzar(tenantId, run.id, deps())).estado).toBe('reintento');
    expect((await hasta(run.id)).status).toBe('por_revisar');
    expect(web.escrituras).toBe(1);
    expect(web.html('/p1/').match(/<a /g)).toHaveLength(1);
  });
  it('si la página se rompe, la deja como estaba y se para', async () => {
    conAncla(4);
    const antes = web.html('/p1/');
    web.pinta = (p, html) => (p === '/p1/' && html.includes('<a ') ? { status: 500, html: '' } : { status: 200, html });
    const run = await nuevo('enlaces', enlaces(4));
    const fin = await hasta(run.id);
    expect(fin.status).toBe('pausada');
    expect(fin.error).toContain('se rompió');
    expect(web.html('/p1/')).toBe(antes);
    expect(await estados(run.id)).toEqual(['falta', 'pendiente', 'pendiente', 'pendiente']);
    await seguir(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
  });
  it('si la web no contesta tres veces, se para y no pierde nada', async () => {
    conAncla(2);
    web.averia = () => ({ status: 403, body: '<html>Cloudflare</html>' });
    const run = await nuevo('enlaces', enlaces(2));
    const fin = await hasta(run.id);
    expect(fin.status).toBe('pausada');
    expect(fin.error).toContain('cortafuegos');
    web.averia = null;
    await seguir(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
  });
  it('deshacer deja todas las páginas igual que antes; lo que otro editó se dice', async () => {
    conAncla(3);
    const antes = ['/p1/', '/p2/'].map((p) => web.html(p));
    const run = await nuevo('enlaces', enlaces(3));
    await hasta(run.id);
    web.paginas.get('/p3/')!.trozos[0].html += ' Editado por otra persona.';
    await deshacerTodo(tenantId, run.id, by);
    const fin = await hasta(run.id);
    expect(fin.status).toBe('deshecha');
    expect(fin.error).toContain('no se ha podido deshacer');
    expect(['/p1/', '/p2/'].map((p) => web.html(p))).toEqual(antes);
    expect(web.html('/p3/')).toContain('Editado por otra persona');
  });
  it('se puede deshacer o repetir una sola página con una indicación', async () => {
    conAncla(2);
    const run = await nuevo('enlaces', enlaces(2));
    await hasta(run.id);
    const [a, b] = await leerItems(run.id);
    expect(await deshacerUno(tenantId, run.id, a.id, by, deps())).toBe(true);
    expect(web.html('/p1/')).not.toContain('<a ');
    ia.elegir.mockImplementation(async (_q, p) => ({ valor: { ref: p.segmentos[0].ref, ancla: 'baños en tu casa' }, usd: 0 }));
    await corregir(tenantId, run.id, b.id, 'usa otras palabras', by, deps());
    await hasta(run.id);
    expect(web.html('/p2/')).toContain('>baños en tu casa</a>');
  });
});

describe('un solo H1', () => {
  const h1 = (t: string) => ({ tipo: 'h1', html: t });
  const conTema = (texto: string) => { web.pinta = (_p, html) => ({ status: 200, html: html.replace('<main>', `<h1>${texto}</h1><main>`) }); };
  const una = async () => { const run = await nuevo('encabezados', { pages: [{ url: `${O}/a/` }] }); await hasta(run.id); return (await leerItems(run.id))[0]; };
  it('si el tema ya pinta el título, baja el que hay dentro de la página y se puede deshacer', async () => {
    web.pagina('/a/', [h1('Fuertes y seguros'), relleno], { titulo: 'Centros' });
    conTema('Centros');
    const it = await una();
    expect(it.status).toBe('comprobado');
    expect(web.html('/a/')).toContain('<h2>Fuertes y seguros</h2>');
  });
  it('sin H1 del tema se queda el primero', async () => {
    web.pagina('/a/', [h1('Uno'), relleno, h1('Dos')]);
    expect((await una()).status).toBe('comprobado');
    expect(web.html('/a/')).toContain('<h1>Uno</h1>');
    expect(web.html('/a/')).toContain('<h2>Dos</h2>');
  });
  it('sin ningún H1 sube la primera cabecera si habla de la página; si no, pregunta', async () => {
    web.pagina('/a/', [{ tipo: 'h2', html: 'Reformando oficinas desde 1985' }, relleno, { tipo: 'h2', html: 'Clientes' }], { titulo: 'Reformas de oficinas' });
    expect((await una()).status).toBe('comprobado');
    expect(web.html('/a/')).toContain('<h1>Reformando oficinas desde 1985</h1>');
    expect(web.html('/a/')).toContain('<h2>Clientes</h2>');
    for (const html of ['Síguenos', '¿Por qué elegirnos en Madrid?']) {
      web.pagina('/a/', [{ tipo: 'h2', html }, relleno], { titulo: 'Reformas de oficinas en Madrid' });
      expect(await una()).toMatchObject({ status: 'manual', reason: expect.stringContaining('no dice de qué trata') });
    }
  });
  it('un H1 ajeno que no es el título nunca hace bajar el bueno', async () => {
    web.pagina('/a/', [h1('Piel seca'), relleno], { titulo: 'Piel seca' });
    conTema('0 comentarios');
    const it = await una();
    expect(it.status).toBe('manual');
    expect(it.reason).toContain('0 comentarios');
    expect(web.escrituras).toBe(0);
  });
  it('si ya hay uno solo, no toca nada', async () => {
    web.pagina('/a/', [h1('Piel seca'), relleno]);
    expect((await una()).status).toBe('comprobado');
    expect(web.escrituras).toBe(0);
  });
});

it('una página de otro editor se deja a una persona sin gastar IA', async () => {
  conAncla(1);
  const http = web.http;
  web.http = async (r) => { const x = await http(r); return r.url.includes('leer') ? { ...x, body: JSON.stringify({ ...JSON.parse(x.body), editable: false, motivo: 'editor_sin_soporte' }) } : x; };
  const run = await nuevo('enlaces', enlaces(1, 'un texto que no está'));
  await hasta(run.id);
  const [i] = await leerItems(run.id);
  expect(i.status).toBe('manual');
  expect(i.reason).toContain('otro editor');
  expect(ia.elegir).not.toHaveBeenCalled();
});

describe('cuando algo se corta a medias', () => {
  const enPausa = async () => {
    conAncla(6);
    const run = await nuevo('enlaces', enlaces(6));
    // Dos hechas y la web deja de contestar.
    web.averia = () => (web.escrituras >= 2 ? { status: 403, body: '<html>Cloudflare</html>' } : null);
    expect((await hasta(run.id)).status).toBe('pausada');
    return run;
  };
  it('«Seguir» tras un «Deshacer todo» cortado sigue deshaciendo: nunca publica lo que quedaba', async () => {
    const run = await enPausa();
    await deshacerTodo(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('pausada');
    web.averia = null;
    await seguir(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('deshecha');
    expect(web.escrituras).toBe(2);
    for (let i = 1; i <= 6; i++) expect(web.html(`/p${i}/`)).not.toContain('<a ');
  });
  it('si el plugin no deja deshacer, se para y se puede repetir', async () => {
    conAncla(2);
    const run = await nuevo('enlaces', enlaces(2));
    await hasta(run.id);
    web.averia = (r) => (r === '/deshacer' ? { status: 403, body: JSON.stringify({ code: 'kiju_solo_lectura', message: 'x' }) } : null);
    await deshacerTodo(tenantId, run.id, by);
    const p = await hasta(run.id);
    expect(p.status).toBe('pausada');
    expect(p.error).toContain('solo lectura');
    web.averia = (r) => (r === '/deshacer' ? { status: 422, body: JSON.stringify({ code: 'kiju_no_editable', message: 'x' }) } : null);
    await seguir(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('pausada');
    web.averia = null;
    await seguir(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('deshecha');
    expect(web.html('/p1/')).not.toContain('<a ');
  });
  it('con la página abierta en WordPress, al hacer y al deshacer dice cuál es y se puede seguir', async () => {
    const abierta = (donde: string) => (r: string) => (r === donde ? { status: 409, body: JSON.stringify({ code: 'kiju_ocupada', message: 'x' }) } : null);
    conAncla(1);
    const run = await nuevo('enlaces', enlaces(1));
    web.averia = abierta('/operar');
    const p = await hasta(run.id);
    expect(p.status).toBe('pausada');
    expect(p.error).toContain('WordPress está ocupado con «/p1/»');
    web.averia = null;
    await seguir(tenantId, run.id, by);
    await hasta(run.id);
    expect(web.html('/p1/')).toContain('<a ');
    web.averia = abierta('/deshacer');
    await deshacerTodo(tenantId, run.id, by);
    const d = await hasta(run.id);
    expect(d.status).toBe('pausada');
    expect(d.error).toContain('WordPress está ocupado con «/p1/»');
    web.averia = null;
    await seguir(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('deshecha');
  });
  it('si queda algo a medias en la web, se para y lo dice', async () => {
    conAncla(3);
    const run = await nuevo('enlaces', enlaces(3));
    web.averia = (r) => (r === '/operar' ? { status: 500, body: JSON.stringify({ code: 'kiju_a_medias', message: 'x' }) } : null);
    const p = await hasta(run.id);
    web.averia = null;
    // Se para en la primera: las demás no se tocan hasta que alguien lo mire.
    expect(p.status).toBe('pausada');
    expect(p.error).toContain('a medias');
    const filas = await db.select().from(webRunItems).where(eq(webRunItems.runId, run.id));
    expect(filas.filter((i) => i.status === 'falta').map((i) => i.reason)).toEqual([p.error]);
    expect(web.escrituras).toBe(0);
    await seguir(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
    expect(web.escrituras).toBe(2);
  });
  it('una página que se cortó al escribir se enseña, cuenta como pendiente y se puede deshacer', async () => {
    conAncla(1);
    web.cortaTras = (r) => r === '/operar';
    const run = await nuevo('enlaces', enlaces(1));
    for (let i = 0; i < 4 && (await leerRun(tenantId, run.id))!.status !== 'pausada'; i++) await avanzar(tenantId, run.id, deps());
    expect((await leerRun(tenantId, run.id))!.status).toBe('pausada');
    await cancelar(tenantId, run.id, by);
    expect((await leerItems(run.id))[0]).toMatchObject({ status: 'falta', payload: { aMedias: true } });
    expect(eventos.at(-1)).toMatchObject({ state: 'por_revisar', pendientes: [`${O}/p1/`] });
    web.cortaTras = null;
    await deshacerTodo(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('deshecha');
    expect(web.html('/p1/')).not.toContain('<a ');
  });
  it('si la IA falla en una página, se aparta y sigue con las demás', async () => {
    web.pagina('/p1/', ['Nada que ver.', relleno]);
    web.pagina('/p2/', ['Hacemos reformas de baños.', relleno]);
    web.pagina('/banos/', [relleno]);
    ia.elegir.mockRejectedValue(new Error('imagen no válida'));
    const run = await nuevo('enlaces', enlaces(2));
    expect((await hasta(run.id)).status).toBe('por_revisar');
    expect(await estados(run.id)).toEqual(['falta', 'comprobado']);
  });
  it('una web con un trabajo abierto no se borra', async () => {
    conAncla(1);
    await nuevo('enlaces', enlaces(1));
    await expect(deleteSite(tenantId, site.id)).rejects.toThrow();
  });
});

describe('lo que sabe hacer el plugin', () => {
  it('si se actualiza o le encienden un permiso, Brain se entera al encargar y también solo', async () => {
    const [c] = await db.insert(clients).values({ tenantId, name: 'Cliente permisos' }).returning();
    const [p] = await db.insert(projects).values({ tenantId, name: 'Permisos', clientId: c.id, createdBy: by.userId }).returning();
    const q = { projectId: p.id, clientId: null, webUrl: 'https://ejemplo.test', recipe: 'enlaces' };
    const leida = async () => (await db.select().from(webSites).where(eq(webSites.id, site.id)))[0];
    const antes = await leida();
    try {
      const viejo = { version: '2.0.0', capacidades: ['meta'], diagnostico: '2026-12-30T00:00:00.000Z' };
      await db.update(webSites).set({ checkedAt: new Date(), env: viejo }).where(eq(webSites.id, site.id));
      expect(await disponible(tenantId, q)).toMatchObject({ ok: false, reason: 'no_sabe' });
      expect(await disponible(tenantId, q, { http: web.http })).toMatchObject({ ok: true });
      expect((await leida()).env).toMatchObject({ diagnostico: viejo.diagnostico, capacidades: web.capacidades });
      expect(await refrescarViejas(tenantId, web.http)).toBe(0);
      // Si la web no contesta, no se olvida lo que sabía.
      await db.update(webSites).set({ env: { ...viejo, vistoAt: '2026-01-01T00:00:00.000Z' } }).where(eq(webSites.id, site.id));
      expect(await refrescarViejas(tenantId, async () => { throw new Error('caída'); })).toBe(1);
      expect((await leida()).env).toMatchObject({ capacidades: ['meta'] });
      expect(await refrescarViejas(tenantId, web.http)).toBe(0);
    } finally {
      await db.update(webSites).set({ checkedAt: antes.checkedAt, env: antes.env }).where(eq(webSites.id, site.id));
      await db.delete(projects).where(eq(projects.id, p.id));
    }
  });
});

describe('qué webs hay que conectar', () => {
  it('sin web o con una que no es WordPress no se pide conectar nada', async () => {
    const q = { projectId: '22222222-2222-4222-8222-222222222222', clientId: null, recipe: 'enlaces' };
    expect(await disponible(tenantId, { ...q, webUrl: null })).toMatchObject({ ok: false, reason: 'sin_web' });
    const [astro] = await db.insert(webSites).values({ tenantId, name: 'Astro', kind: 'astro', ownership: 'propia', domain: 'astro.test', status: 'activa' }).returning();
    expect(await disponible(tenantId, { ...q, webUrl: 'https://astro.test' })).toMatchObject({ ok: false, reason: 'sin_web' });
    await db.delete(webSites).where(eq(webSites.id, astro.id));
    expect(await disponible(tenantId, { ...q, webUrl: 'https://no-existe-kiju.test' })).toMatchObject({ ok: false, reason: 'sin_conectar' });
  });
  it('una persona puede decir que no es WordPress, y generar un código lo deja sin efecto', async () => {
    const [c] = await db.insert(clients).values({ tenantId, name: 'Cliente raro' }).returning();
    const [p] = await db.insert(projects).values({ tenantId, name: 'Rara', clientId: c.id, createdBy: by.userId }).returning();
    const q = { projectId: p.id, clientId: c.id, recipe: 'enlaces', webUrl: 'https://rara-kiju.test' };
    await marcarSinWordPress(tenantId, p.id, q.webUrl, 'Prueba');
    expect(await disponible(tenantId, q)).toMatchObject({ reason: 'sin_web', enlace: 'Ver la conexión' });
    await marcarSinWordPress(tenantId, p.id, q.webUrl, 'Prueba', false);
    expect(await disponible(tenantId, q)).toMatchObject({ reason: 'sin_conectar' });
    await marcarSinWordPress(tenantId, p.id, q.webUrl, 'Prueba');
    await prepararConexion(tenantId, p.id, q.webUrl, 'Prueba');
    expect(await disponible(tenantId, q)).toMatchObject({ reason: 'sin_conectar' });
    await db.delete(projects).where(eq(projects.id, p.id));
  });
  it('reconoce WordPress por su portada', () => {
    expect(pareceWordPress('<img src="https://otra.com/wp-content/a.jpg">', 'https://a.es')).toBe(false);
    expect(pareceWordPress('<link href="/wp-content/x.css">', 'https://a.es')).toBe(true);
    expect(pareceWordPress('<link href="https://www.a.es/wp-content/themes/x.css">', 'https://a.es')).toBe(true);
    expect(pareceWordPress('<meta name="generator" content="WordPress 6.9">', 'https://a.es')).toBe(true);
    expect(pareceWordPress('<script src="https://cdn.shopify.com/x.js"></script>', 'https://a.es')).toBe(false);
  });
});

describe('lo que se aprueba antes', () => {
  it('no publica hasta el visto bueno y publica justo lo que se enseñó', async () => {
    web.pagina('/vieja/', [relleno]);
    web.pagina('/otra/', [relleno]);
    web.pagina('/nueva/', [relleno]);
    const run = await nuevo('redirigir', { pairs: [{ from: `${O}/vieja/`, to: `${O}/nueva/` }, { from: `${O}/otra/`, to: `${O}/nueva/` }] });
    expect(run.status).toBe('preparando');
    expect((await hasta(run.id)).status).toBe('lista');
    expect(web.escrituras).toBe(0);
    const items = await leerItems(run.id);
    await expect(aprobar(tenantId, run.id, 'otra-huella', [], by)).rejects.toThrow();
    await aprobar(tenantId, run.id, huellaPlan(items), [items[1].id], by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
    expect(web.redir.get('/vieja/')).toBe(`${O}/nueva/`);
    expect(web.paginas.get('/vieja/')!.estado).toBe('draft');
    expect(web.paginas.get('/otra/')!.estado).toBe('publish');
    await deshacerTodo(tenantId, run.id, by);
    await hasta(run.id);
    expect(web.redir.size).toBe(0);
    expect(web.paginas.get('/vieja/')!.estado).toBe('publish');
  });
  it('si la caché sigue enseñando el error de antes, lo dice y no lo da por visto', async () => {
    web.pagina('/nueva/', [relleno]);
    web.guardadas.add('/vieja/');
    const run = await nuevo('redirigir', { pairs: [{ from: `${O}/vieja/`, to: `${O}/nueva/` }, { from: `${O}/otra/`, to: `${O}/nueva/` }] });
    await hasta(run.id);
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    web.guardadas.clear();
    const [vieja, otra] = await leerItems(run.id);
    expect(vieja).toMatchObject({ status: 'comprobado', doubtful: true, reason: expect.stringContaining('caché') });
    expect(otra).toMatchObject({ status: 'comprobado', doubtful: false });
    await deshacerTodo(tenantId, run.id, by);
    await hasta(run.id);
  });
  it('si alguien edita la página tras el visto bueno, no la pisa', async () => {
    web.pagina('/p1/', ['Hacemos piscinas.', relleno]);
    ia.mejoras.mockResolvedValue({ valor: { cambios: [{ ref: 'c:0', accion: 'sustituir', texto: 'Construimos piscinas de obra.', motivo: 'Más claro' }] }, usd: 0 });
    const run = await nuevo('mejorar', { pages: [{ url: `${O}/p1/`, encargo: 'mejorar' }] });
    await hasta(run.id);
    web.paginas.get('/p1/')!.trozos[0].html = 'Hacemos piscinas y spas.';
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    expect((await leerItems(run.id))[0]).toMatchObject({ status: 'falta' });
    expect(web.html('/p1/')).toContain('Hacemos piscinas y spas.');
  });
});

describe('cambiar la dirección de una página', () => {
  const dePruebas = (testSite: boolean) => db.update(webSites).set({ testSite }).where(eq(webSites.id, site.id));
  beforeAll(async () => void (await dePruebas(true)));
  afterAll(async () => void (await dePruebas(false)));
  const montar = () => {
    web.pagina('/reforma/', [`Más en <a href="${O}/reforma/">esta página</a>.`, relleno]);
    web.pagina('/a/', [`Mira <a href="${O}/reforma/?x=1#precio">la reforma</a> y <a href="${O}/b/">b</a>.`, relleno]);
    web.pagina('/b/', [relleno]);
  };
  const mudar = async (slug = 'reformas-de-banos', url = '/reforma/', desde = ['/a/', '/b/', '/reforma/']) => { const run = await nuevo('mudar', { pages: [{ url: O + url, slug, desde: desde.map((x) => O + x) }] }); await hasta(run.id); return { run, it: (await leerItems(run.id))[0] }; };
  it('se ve antes, la antigua lleva a la nueva, los enlaces van directos y se deshace entero', async () => {
    montar();
    const antes = [web.html('/reforma/'), web.html('/a/')];
    const { run, it } = await mudar();
    expect(it.status).toBe('preparado');
    expect(web.escrituras).toBe(0);
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
    expect((await leerItems(run.id))[0]).toMatchObject({ status: 'comprobado', doubtful: false });
    expect(web.redir.get('/reforma/')).toBe(`${O}/reformas-de-banos/`);
    expect(web.html('/a/')).toContain(`href="${O}/reformas-de-banos/?x=1#precio"`);
    expect(web.html('/reformas-de-banos/')).toContain(`href="${O}/reformas-de-banos/"`);
    expect(eventos.at(-1)).toMatchObject({ state: 'por_revisar', movidas: [{ de: `${O}/reforma/`, a: `${O}/reformas-de-banos/`, deshecha: false }] });
    expect(await deshacerUno(tenantId, run.id, it.id, by, deps())).toBe(true);
    expect(eventos.at(-1)?.movidas).toEqual([{ de: `${O}/reforma/`, a: `${O}/reformas-de-banos/`, deshecha: true }]);
    expect(web.redir.size).toBe(0);
    expect([web.html('/reforma/'), web.html('/a/')]).toEqual(antes);
  });
  it('al repetir con una indicación, avisa de que la página ha vuelto a su dirección', async () => {
    montar();
    const { run, it } = await mudar();
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    const n = eventos.length;
    await corregir(tenantId, run.id, it.id, 'Más corta', by, deps());
    expect(eventos[n].movidas).toEqual([{ de: `${O}/reforma/`, a: `${O}/reformas-de-banos/`, deshecha: true }]);
    expect(web.redir.size).toBe(0);
  });
  it('si un enlace no se puede devolver, dice que ha quedado llevando a una dirección que no existe', async () => {
    montar();
    const { run, it } = await mudar();
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    web.divergen.add('enlace.editar');
    expect(await deshacerUno(tenantId, run.id, it.id, by, deps())).toBe(false);
    web.divergen.clear();
    expect((await leerItems(run.id))[0].reason).toContain('ya no existe');
  });
  it('para si la dirección está mal escrita u ocupada, o es la portada o una de gracias', async () => {
    montar();
    web.pagina('/', [relleno]);
    web.pagina('/gracias/', [relleno]);
    for (const [slug, url, que] of [['Con Espacios', '/reforma/', 'minúsculas'], ['b', '/reforma/', 'ya la usa'], ['x', '/', 'portada'], ['x', '/gracias/', 'gracias']] as const) {
      const { it } = await mudar(slug, url, []);
      expect(it, slug).toMatchObject({ status: 'manual' });
      expect(it.reason).toContain(que);
    }
    expect((await mudar('reforma')).it.status).toBe('comprobado');
    expect(web.escrituras).toBe(0);
  });
  it('si entre medias alguien la ha cambiado, no toca nada', async () => {
    montar();
    const { run } = await mudar();
    web.paginas.get('/reforma/')!.estado = 'draft';
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    expect(web.escrituras).toBe(0);
    expect(web.redir.size).toBe(0);
  });
});

describe('quitar el «nofollow»', () => {
  const nofollow = async (to = [`${O}/banos/`]) => { const run = await nuevo('nofollow', { pages: [{ url: `${O}/a/`, to }] }); await hasta(run.id); return { run, it: (await leerItems(run.id))[0] }; };
  it('solo toca los enlaces hacia esas páginas, conserva el resto del rel y se deshace', async () => {
    web.pagina('/banos/', [relleno]);
    web.pagina('/a/', [`Mira <a href="${O}/banos/" rel="noopener nofollow">baños</a> y <a href="/banos/" rel="nofollow">más</a>.`, `Lee el <a href="${O}/aviso-legal/" rel="nofollow">aviso legal</a>.`, relleno]);
    const antes = web.html('/a/');
    const { run, it } = await nofollow();
    expect(it).toMatchObject({ status: 'comprobado', doubtful: false });
    expect(web.html('/a/')).toContain(`<a href="${O}/banos/" rel="noopener">baños</a> y <a href="/banos/">más</a>`);
    expect(web.html('/a/')).toContain(`<a href="${O}/aviso-legal/" rel="nofollow">`);
    await deshacerTodo(tenantId, run.id, by);
    await hasta(run.id);
    expect(web.html('/a/')).toBe(antes);
  });
  it('lo del menú queda para una persona; si hay de los dos, arregla el del texto y avisa', async () => {
    const menu = () => { web.pinta = (_p, html) => ({ status: 200, html: html.replace('<main>', `<nav><a href="${O}/banos/" rel="nofollow">Baños</a></nav><main>`) }); };
    web.pagina('/a/', [relleno]);
    menu();
    const { it: solo } = await nofollow();
    expect(solo.status).toBe('manual');
    expect(solo.reason).toContain('menú');
    expect(web.escrituras).toBe(0);
    web.pagina('/a/', [`Mira <a href="${O}/banos/" rel="nofollow">baños</a>.`, relleno]);
    const { it: dos } = await nofollow();
    expect(dos).toMatchObject({ status: 'comprobado', doubtful: true });
    expect(web.html('/a/')).not.toContain('nofollow');
  });
  it('si ya no lo lleva, no toca nada', async () => {
    web.pagina('/a/', [`Mira <a href="${O}/banos/">baños</a>.`, relleno]);
    expect((await nofollow()).it.status).toBe('comprobado');
    expect(web.escrituras).toBe(0);
  });
});

describe('direcciones rotas', () => {
  beforeEach(async () => void (await db.update(webSites).set({ env: { ...site.env, capacidades: web.capacidades } }).where(eq(webSites.id, site.id))));
  afterAll(async () => void (await db.update(webSites).set({ env: site.env }).where(eq(webSites.id, site.id))));
  const c = (path: string, titulo = '') => ({ url: O + path, titulo });
  const elige = (path: string, cs: ReturnType<typeof c>[], titulo: string | null = null) => { const d = elegirDestino(O + path, titulo, cs); return typeof d === 'string' ? d : new URL(d.url).pathname; };
  it('elige la página que trata lo mismo, por dirección o por título', () => {
    expect(elige('/servicios/reforma-de-bano/', [c('/'), c('/reformas-banos/'), c('/cocinas/')])).toBe('/reformas-banos/');
    expect(elige('/reformas-banos.html', [c('/que-hacemos/', 'Reformas de baños')])).toBe('/que-hacemos/');
    expect(elige('/reformas-banos-sabadell/', [c('/reformas-banos/')])).toBe('/reformas-banos/');
    expect(elegirDestino(`${O}/reformas-banos-sabadell/`, null, [c('/reformas-banos/')])).toMatchObject({ exacta: false });
    // Se pierde la carpeta: puede ser otra cosa, así que se avisa.
    expect(elegirDestino(`${O}/banos/precios/`, null, [c('/precios/')])).toMatchObject({ exacta: false });
    expect(elegirDestino(`${O}/reformas-de-banos/`, null, [c('/reforma-bano/')])).toMatchObject({ exacta: true });
  });
  it('sin una clara no se inventa', () => {
    expect(elige('/precios-antiguos/', [c('/', 'Precios antiguos'), c('/contacto/')])).toBe('ninguna');
    expect(elige('/reformas-integrales-banos-sabadell/', [c('/reformas-integrales-banos-terrassa/')])).toBe('ninguna');
    expect(elige('/sabadell/reformas-banos/', [c('/terrassa/reformas-banos/')])).toBe('ninguna');
    expect(elige('/silla-roja-10/', [c('/silla-roja-20/')])).toBe('ninguna');
    expect(elige('/ca/contacte/', [c('/contacte/')])).toBe('ninguna');
    expect(elige('/reformas-banos/', [c('/reformas-banos-sabadell/'), c('/reformas-banos-terrassa/')])).toBe('varias');
  });
  it('enseña el destino antes de publicar, no toca lo que no es un 404 y se deshace', async () => {
    web.pagina('/reformas-banos/', [relleno]);
    web.pagina('/viva/', [relleno]);
    web.pagina('/borrador-reformas-cocina/', [relleno], { estado: 'draft', titulo: 'Reformas cocina' });
    web.redir.set('/vieja/', `${O}/perdida/`);
    const run = await nuevo('rotas', { pages: ['/servicios/reformas-banos/', '/viva/', '/reformas-cocina/', '/vieja/', '/foto.jpg'].map((p) => ({ url: O + p })) });
    expect((await hasta(run.id)).status).toBe('lista');
    expect(web.escrituras).toBe(0);
    const items = await leerItems(run.id);
    // Un borrador no vale como destino: la de cocinas se queda sin página.
    expect(items.map((i) => i.status)).toEqual(['preparado', 'comprobado', 'manual', 'manual', 'manual']);
    expect(items[0].payload).toMatchObject({ vista: [{ antes: '/servicios/reformas-banos/', despues: '/reformas-banos/' }] });
    await aprobar(tenantId, run.id, huellaPlan(items), [], by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
    expect((await leerItems(run.id))[0].status).toBe('comprobado');
    expect(web.redir.get('/servicios/reformas-banos/')).toBe(`${O}/reformas-banos/`);
    await deshacerTodo(tenantId, run.id, by);
    await hasta(run.id);
    expect(web.redir.has('/servicios/reformas-banos/')).toBe(false);
    expect(web.redir.has('/vieja/')).toBe(true);
  });
  it('quien revisa puede escribir el destino, solo de esta web', async () => {
    web.pagina('/contacto/', [relleno]);
    const run = await nuevo('rotas', { pages: [{ url: `${O}/zzz-antigua/` }] });
    expect((await hasta(run.id)).status).toBe('por_revisar');
    const [it1] = await leerItems(run.id);
    expect(it1.status).toBe('manual');
    await corregir(tenantId, run.id, it1.id, 'llévala a https://otra-web.es/contacto/', by, deps());
    await hasta(run.id);
    expect((await leerItems(run.id))[0].status).toBe('manual');
    await corregir(tenantId, run.id, it1.id, 'Llévala a /contacto/.', by, deps());
    expect((await hasta(run.id)).status).toBe('lista');
    expect((await leerItems(run.id))[0].payload).toMatchObject({ vista: [{ antes: '/zzz-antigua/', despues: '/contacto/' }] });
    expect(web.redir.has('/zzz-antigua/')).toBe(false);
  });
  const conEnlaces = `<p>${'Texto de relleno sobre la casa. '.repeat(20)}Mira <a href="${O}/zzz-limpieza/">nuestra limpieza</a> y <a href="${O}/qqq-pintura/">la pintura</a> hoy.</p>`;
  const sinDestino = [{ url: `${O}/zzz-limpieza/`, desde: [`${O}/blog-uno/`, `${O}/blog-uno/?v=2`] }, { url: `${O}/qqq-pintura/`, desde: [`${O}/blog-uno/`] }];
  it('sin nada parecido quita los enlaces que llevan a ella; con sección propia, la lleva a su sección', async () => {
    web.pagina('/blog-uno/', [conEnlaces]);
    web.pagina('/consejos/', [relleno]);
    const run = await nuevo('rotas', { pages: [...sinDestino, { url: `${O}/consejos/xyzw/` }] });
    expect((await hasta(run.id)).status).toBe('lista');
    const items = await leerItems(run.id);
    expect(items.map((i) => i.status)).toEqual(['preparado', 'preparado', 'preparado']);
    expect(items[0].payload).toMatchObject({ vista: [{ etiqueta: 'Se quita 1 enlace y queda su texto' }, { etiqueta: '/blog-uno/', url: `${O}/blog-uno/`, despues: 'nuestra limpieza' }] });
    expect(items[2].payload).toMatchObject({ vista: [{ despues: '/consejos/' }] });
    await aprobar(tenantId, run.id, huellaPlan(items), [], by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
    expect((await leerItems(run.id)).map((i) => i.status)).toEqual(['comprobado', 'comprobado', 'comprobado']);
    await deshacerTodo(tenantId, run.id, by);
    await hasta(run.id);
    expect((await leerItems(run.id)).map((i) => i.status)).toEqual(['deshecho', 'deshecho', 'deshecho']);
  });
  it('si el enlace era la frase entera, avisa: sin él no dice nada', async () => {
    web.pagina('/blog-dos/', [relleno, `<a href="${O}/zzz-limpieza/">Ver todas las ventas y contactar.</a>`]);
    const run = await nuevo('rotas', { pages: [{ url: `${O}/zzz-limpieza/`, desde: [`${O}/blog-dos/`] }] });
    await hasta(run.id);
    expect(JSON.stringify((await leerItems(run.id))[0])).toContain('Algún texto se queda suelto');
  });
  it('si la recuperan antes del visto bueno, no quita sus enlaces; lo que WordPress guarda sin publicar lo decide una persona', async () => {
    web.pagina('/blog-uno/', [conEnlaces]);
    web.pagina('/qqq-pintura/', [relleno], { estado: 'draft' });
    const run = await nuevo('rotas', { pages: sinDestino });
    await hasta(run.id);
    expect(await estados(run.id)).toEqual(['preparado', 'manual']);
    web.pagina('/zzz-limpieza/', [relleno]);
    const antes = web.escrituras;
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    expect((await leerItems(run.id))[0]).toMatchObject({ status: 'comprobado', payload: { ya: true } });
    expect(web.escrituras).toBe(antes);
  });
  it('un enlace que se ha movido de sitio se encuentra por su contenido', () => {
    const op = { op: 'enlace.editar', ref: 'post_content:a1', hash: 'b', quitar: true };
    expect(enSuSitio([op], [{ ref: 'post_content:a0', hash: 'b' }])).toEqual([{ ...op, ref: 'post_content:a0' }]);
    expect(enSuSitio([op], [{ ref: 'post_content:a1', hash: 'otro' }])).toEqual([op]);
    expect(enSuSitio([op, { ...op, ref: 'post_content:a2' }], [{ ref: 'post_content:a0', hash: 'b' }, { ref: 'post_content:a1', hash: 'b' }]).map((o) => o.ref)).toEqual(['post_content:a1', 'post_content:a0']);
  });
  it('si la página vuelve a existir antes del visto bueno, no se toca', async () => {
    web.pagina('/reformas-banos/', [relleno]);
    const run = await nuevo('rotas', { pages: [{ url: `${O}/servicios/reformas-banos/` }] });
    expect((await hasta(run.id)).status).toBe('lista');
    web.pagina('/servicios/reformas-banos/', [relleno]);
    await aprobar(tenantId, run.id, huellaPlan(await leerItems(run.id)), [], by);
    await hasta(run.id);
    expect((await leerItems(run.id))[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('no hacía falta'), payload: { ya: true } });
    expect(web.redir.has('/servicios/reformas-banos/')).toBe(false);
  });
});

describe('habilidades', () => {
  it('en cada web se escribe con su marca, no solo con el nombre del cliente', async () => {
    const [c] = await db.insert(clients).values({ tenantId, name: 'Grupo Prueba' }).returning();
    const run = { tenantId, clientId: c.id, siteId: site.id, recipe: 'meta', input: {} };
    const con = await contextoNegocio(run, { nombre: 'Revista | Marca\nPropia' });
    expect(con.negocio).toMatch(/^Negocio: Grupo Prueba\nTítulo de esta web\.[^\n]+: Revista \| Marca Propia$/m);
    expect(JSON.parse(con.conocido)[0]).toBe('Grupo Prueba');
    expect(con.conocido).toContain('Marca Propia');
    expect((await contextoNegocio(run, {})).negocio).toBe('Negocio: Grupo Prueba');
  });
  const TITULO = 'Reformas de baños en toda la comarca';
  const pide = { pages: [{ url: `${O}/p1/`, titulo: true }] };
  const conMeta = () => { conAncla(1); ia.meta.mockResolvedValue({ usd: 0.02, valor: { titulo: TITULO, otros: ['Baños reformados en tu casa, comarca', 'Con 40 años de garantía total en baños'] } }); };
  it('lo que se escribe pasa por una segunda mirada: se corrige una vez o se descarta', async () => {
    conMeta();
    ia.repasar.mockResolvedValueOnce({ usd: 0.01, valor: new Map([['titulo', { veredicto: 'corregir', texto: 'Reformas de baños en la comarca', motivo: 'sobra' }]]) });
    const a = await hasta((await nuevo('meta', pide)).id);
    expect(web.paginas.get('/p1/')!.titulo).toBe('Reformas de baños en la comarca');
    expect(Number(a.costUsd)).toBeCloseTo(0.03, 5);
    await db.delete(webRuns).where(eq(webRuns.tenantId, tenantId));
    ia.repasar.mockResolvedValue({ usd: 0.01, valor: new Map([['titulo', { veredicto: 'descartar', motivo: 'no dice nada' }]]) });
    const b = await hasta((await nuevo('meta', pide)).id);
    expect((await leerItems(b.id))[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('no dice nada') });
  });
  it('si no se puede repasar, se publica pero alguien tiene que mirarlo', async () => {
    conMeta();
    ia.repasar.mockResolvedValue({ usd: 0, valor: null });
    const r = await hasta((await nuevo('meta', pide)).id);
    expect((await leerItems(r.id))[0]).toMatchObject({ status: 'comprobado', doubtful: true });
  });
  it('una corrección con un dato inventado no se publica', async () => {
    conMeta();
    ia.repasar.mockResolvedValue({ usd: 0, valor: new Map([['titulo', { veredicto: 'corregir', texto: 'Reformas de baños desde 990 €', motivo: 'más claro' }]]) });
    const r = await hasta((await nuevo('meta', pide)).id);
    expect((await leerItems(r.id))[0].status).toBe('manual');
    expect(web.escrituras).toBe(0);
  });
  it('enseña otros títulos válidos y se cambia con uno de ellos sin volver a escribir', async () => {
    conMeta();
    const r = await hasta((await nuevo('meta', pide)).id);
    const [i] = await leerItems(r.id);
    expect(i.payload.vista).toEqual([expect.objectContaining({ otras: ['Baños reformados en tu casa, comarca'] })]);
    await corregir(tenantId, r.id, i.id, 'Título exacto: Baños reformados en tu casa, comarca', by, deps());
    await hasta(r.id);
    expect(web.paginas.get('/p1/')!.titulo).toBe('Baños reformados en tu casa, comarca');
    expect(ia.meta).toHaveBeenCalledTimes(1);
  });
  it('al elegir otro título, la descripción que ya estaba escrita se queda', async () => {
    const descripcion = 'Reformamos baños completos en la comarca, con una sola persona al cargo de la obra de principio a fin.';
    conAncla(1);
    ia.meta.mockResolvedValue({ usd: 0.001, valor: { titulo: 'Reformas de baños en la comarca', otros: ['Baños reformados en tu casa, comarca'], descripcion } });
    const r = await hasta((await nuevo('meta', { pages: [{ url: `${O}/p1/`, titulo: true, descripcion: true }] })).id);
    const [i] = await leerItems(r.id);
    await corregir(tenantId, r.id, i.id, `Título exacto: Baños reformados en tu casa, comarca || Descripción exacta: ${descripcion} || Otros: ${JSON.stringify(['Reformas de baños en la comarca | Reformas Pérez'])}`, by, deps());
    await hasta(r.id);
    expect(web.paginas.get('/p1/')).toMatchObject({ titulo: 'Baños reformados en tu casa, comarca', descripcion });
    // Las demás siguen ahí, enteras: la barra que separa la marca no parte un título en dos.
    expect((await leerItems(r.id))[0].payload.vista).toEqual([expect.objectContaining({ etiqueta: 'Título', otras: ['Reformas de baños en la comarca | Reformas Pérez'] }), expect.objectContaining({ etiqueta: 'Descripción' })]);
  });
  describe('descripciones que empiezan igual', () => {
    const D = (x: string) => `${x} en tu casa, con equipo propio, materiales de primera y cada detalle cuidado hasta el final.`;
    const di = (...xs: string[]) => xs.forEach((x) => ia.meta.mockResolvedValueOnce({ usd: 0.02, valor: { descripcion: x } }));
    const lanza = async (n: number) => leerItems((await hasta((await nuevo('meta', { pages: Array.from({ length: n }, (_, i) => ({ url: `${O}/p${i + 1}/`, descripcion: true })) })).id)).id);
    const puesta = (n: number) => web.paginas.get(`/p${n}/`)!.descripcion;
    beforeEach(() => conAncla(2));
    it('reconoce el verbo de relleno y las dos primeras palabras de otra', () => {
      for (const x of ['¡Descubre los baños', 'Conoce a', 'Explora', 'Encuentra tu', 'Descobreix els', 'Coneix el']) expect(arranqueVisto(x, []), x).toContain('empieza por');
      expect(arranqueVisto('Reformás de cocinas', ['Reformas, de baños'])).toContain('reformas de');
      expect(arranqueVisto('Reformas en Reus', ['Reformas de baños'])).toBeNull();
      expect(arranqueVisto('Conocemos cada obra', [])).toBeNull();
    });
    it('reintenta una vez y se queda con la que empieza por lo suyo', async () => {
      di(D('Descubre las reformas'), D('Baños nuevos'), D('Baños nuevos'), D('Duchas y bañeras'));
      expect((await lanza(2)).map((i) => i.status)).toEqual(['comprobado', 'comprobado']);
      expect([puesta(1), puesta(2)]).toEqual([D('Baños nuevos'), D('Duchas y bañeras')]);
      expect(ia.meta.mock.calls[1][2].nota).toContain('«descubre»');
      expect(ia.meta.mock.calls[3][2].nota).toContain('«banos nuevos»');
    });
    it('si sigue igual, o el segundo intento no vale, se da por buena', async () => {
      di(D('Descubre las reformas'), D('Conoce las reformas'), D('Explora las reformas'), 'Corta.');
      expect((await lanza(2)).map((i) => i.status)).toEqual(['comprobado', 'comprobado']);
      expect([puesta(1), puesta(2)]).toEqual([D('Conoce las reformas'), D('Explora las reformas')]);
      expect(ia.meta).toHaveBeenCalledTimes(4);
    });
  });
  it('si no da con un texto, la persona contesta, su dato vale y se repite', async () => {
    conAncla(1);
    const con = 'Reformas de baños con 12 años de garantía';
    ia.meta.mockResolvedValue({ usd: 0.02, valor: { titulo: con, otros: [] } });
    const r = await hasta((await nuevo('meta', pide)).id);
    const [i] = await leerItems(r.id);
    expect(i).toMatchObject({ status: 'manual', payload: { elige: true }, reason: expect.stringContaining('Escribe qué hay que destacar') });
    await corregir(tenantId, r.id, i.id, 'Damos 12 años de garantía', by, deps());
    await hasta(r.id);
    expect(web.paginas.get('/p1/')!.titulo).toBe(con);
  });
  it('sabe del negocio, de la página y de lo que ya le han corregido en esa web, y de ninguna otra', async () => {
    const [c] = await db.insert(clients).values({ tenantId, name: 'Baños Pérez', business: 'Reformas', brandTone: 'Cercano', monthlyFee: '777' }).returning();
    const [otra] = await db.insert(webSites).values({ tenantId, name: 'Otra', kind: 'wordpress', ownership: 'propia', domain: 'otra.test', status: 'activa' }).returning();
    await db.insert(webSkillNotes).values([{ tenantId, siteId: site.id, skill: 'meta', kind: 'corregido', note: 'No digas barato', byName: 'Jesús' }, { tenantId, siteId: site.id, skill: 'meta', kind: 'corregido', note: 'Título exacto: El que gustó', byName: 'Jesús' }, { tenantId, siteId: otra.id, skill: 'meta', kind: 'corregido', note: 'Secreto de otro cliente', byName: 'Jesús' }]);
    conMeta();
    const input = { ...pide, contexto: { estrategia: 'Crecer en baños', paginas: { [`${O}/p1/`]: { busquedas: [{ q: 'reforma baño comarca', clics: 3, impresiones: 90, posicion: 7.2 }] } } } };
    const run = await crearRun(tenantId, { siteId: site.id, projectId: null, clientId: c.id, recipe: 'meta', title: 'Prueba', origin: { kind: 'panel', ref: null }, input, by });
    await hasta(run.id);
    const { contexto: sabe, alrededor } = ia.meta.mock.calls[0][0] as { contexto: string; alrededor: string };
    for (const x of ['Baños Pérez', 'Cercano', 'Crecer en baños', 'No digas barato']) expect(sabe).toContain(x);
    // Lo de Google es dato de fuera: no viaja como cosa de la agencia.
    expect(alrededor).toContain('reforma baño comarca');
    expect(sabe).not.toMatch(/777|Secreto|reforma baño comarca|Título exacto/);
    await db.delete(webSkillNotes).where(eq(webSkillNotes.tenantId, tenantId));
    await db.delete(webSites).where(eq(webSites.id, otra.id));
    await db.delete(clients).where(eq(clients.id, c.id));
  });
  it('guarda lo que dice cada persona, con la versión de la habilidad', async () => {
    conMeta();
    const r = await hasta((await nuevo('meta', pide)).id);
    const [i] = await leerItems(r.id);
    await corregir(tenantId, r.id, i.id, 'Más corto', by, deps());
    await hasta(r.id);
    const [j] = await leerItems(r.id);
    await aceptar(tenantId, r.id, [j.id], by);
    await deshacerTodo(tenantId, r.id, by);
    const notas = await db.select().from(webSkillNotes).where(eq(webSkillNotes.tenantId, tenantId)).orderBy(webSkillNotes.createdAt);
    expect(notas.map((n) => n.kind)).toEqual(['corregido', 'aprobado', 'deshecho']);
    expect(notas[0]).toMatchObject({ skill: 'meta', skillVersion: RECETAS.meta.version, note: 'Más corto', proposed: TITULO, byName: 'Prueba' });
    expect(r.skillHash).toMatch(/^[0-9a-f]{12}$/);
    await db.delete(webSkillNotes).where(eq(webSkillNotes.tenantId, tenantId));
  });
  it('sin su prueba real, una habilidad solo trabaja en las webs de prueba', async () => {
    const era = RECETAS.meta.fase;
    RECETAS.meta.fase = 'en_prueba';
    try {
      expect(await webLista(tenantId, site, 'meta')).toContain('aprendiendo');
      expect(await webLista(tenantId, { ...site, testSite: true }, 'meta')).toBeNull();
    } finally { RECETAS.meta.fase = era; }
  });
  it('recién estrenada, enseña antes los tres primeros trabajos', async () => {
    conMeta();
    RECETAS.meta.estreno = true;
    try {
      for (let n = 0; n < 3; n++) {
        const r = await hasta((await nuevo('meta', pide)).id);
        expect(r.status).toBe('lista');
        await db.update(webRuns).set({ status: 'aceptada' }).where(eq(webRuns.id, r.id));
      }
      expect((await hasta((await nuevo('meta', pide)).id)).status).toBe('por_revisar');
    } finally { delete RECETAS.meta.estreno; }
  });
  it('el estreno se cuenta en cada web: lo aceptado en una no vale para otra', async () => {
    RECETAS.meta.estreno = true;
    try {
      for (let n = 0; n < 3; n++) await db.insert(webRuns).values({ tenantId, siteId: site.id, recipe: 'meta', originKind: 'panel', title: `Aceptado ${n}`, status: 'aceptada', requestedBy: 'x' });
      expect(await deEstreno(tenantId, site.id, RECETAS.meta)).toBe(false);
      expect(await deEstreno(tenantId, randomUUID(), RECETAS.meta)).toBe(true);
    } finally { delete RECETAS.meta.estreno; }
  });
  it('lo que es solo para webs de pruebas se para si la web deja de serlo', async () => {
    conMeta();
    const run = await nuevo('meta', { ...pide, soloPruebas: true });
    expect(await hasta(run.id)).toMatchObject({ status: 'pausada', error: expect.stringContaining('webs de pruebas') });
    expect(web.escrituras).toBe(0);
  });
  it('al llegar al tope se para, y seguir le da otro tanto', async () => {
    conAncla(2);
    ia.meta.mockResolvedValue({ usd: 6, valor: { titulo: TITULO } });
    const run = await nuevo('meta', { pages: [1, 2].map((n) => ({ url: `${O}/p${n}/`, titulo: true })) });
    const a = await hasta(run.id);
    expect(a).toMatchObject({ status: 'pausada', error: expect.stringContaining('tope') });
    expect((await estados(run.id))[0]).toBe('comprobado');
    ia.meta.mockResolvedValue({ usd: 0, valor: { titulo: TITULO } });
    await seguir(tenantId, run.id, by);
    expect((await hasta(run.id)).status).toBe('por_revisar');
  });
  it('un tope de IA no para lo que se hace con código', async () => {
    conAncla(1);
    // Lo caro del mes pasado no cuenta, aunque se revise hoy.
    await db.insert(webRuns).values({ tenantId, siteId: site.id, recipe: 'meta', originKind: 'panel', title: 'Cara', status: 'aceptada', requestedBy: 'x', costUsd: '95' });
    const viejo = { tenantId, function: 'web_hacer_meta', estimatedCost: '95' };
    await db.insert(aiJobs).values({ ...viejo, createdAt: new Date(Date.now() - 40 * 86_400_000) });
    expect((await hasta((await nuevo('meta', pide)).id)).status).toBe('por_revisar');
    await db.insert(aiJobs).values(viejo);
    expect((await hasta((await nuevo('meta', pide)).id)).status).toBe('pausada');
    await db.delete(aiJobs).where(eq(aiJobs.tenantId, tenantId));
    web.pagina('/v/', [{ tipo: 'h1', html: 'Uno' }, { tipo: 'h1', html: 'Dos' }]);
    expect((await hasta((await nuevo('encabezados', { pages: [{ url: `${O}/v/` }] })).id)).status).toBe('por_revisar');
  });
  it('dos trabajos de la misma web nunca van a la vez, y el segundo arranca al acabar el primero', async () => {
    conAncla(2);
    const a = await nuevo('enlaces', enlaces(1));
    const b = await nuevo('enlaces', { ...enlaces(2), links: enlaces(2).links.slice(1) });
    const r = await Promise.all([avanzar(tenantId, a.id, deps()), avanzar(tenantId, b.id, deps())]);
    expect(r.filter((x) => x.estado === 'ocupado')).toHaveLength(1);
    const libre = r[0].estado === 'ocupado' ? a.id : b.id;
    const cola = await db.select().from(jobs).where(eq(jobs.tenantId, tenantId));
    expect(cola.filter((j) => (j.payload as { runId?: string }).runId === libre).length).toBeGreaterThan(0);
  });
});

describe('copia antes de escribir', () => {
  const con = (caps: string[]) => db.update(webSites).set({ env: { ...site.env, capacidades: caps } }).where(eq(webSites.id, site.id));
  it('con cinco páginas o más se hace una sola copia, y antes del primer cambio', async () => {
    conAncla(6);
    await con([...web.capacidades, 'copia.crear']);
    const r = await hasta((await nuevo('enlaces', enlaces(6))).id);
    expect(r.status).toBe('por_revisar');
    expect(web.copias).toEqual([0]);
    expect(r.input.copia).toMatchObject({ at: expect.any(String) });
    await hasta((await nuevo('enlaces', enlaces(2))).id);
    expect(web.copias).toHaveLength(1);
  });
  it('una copia que no termina no deja el trabajo parado si no era obligada', async () => {
    conAncla(6);
    await con([...web.capacidades, 'copia.crear']);
    let cortes = 0;
    web.averia = (_, x) => { if (!JSON.stringify(x).includes('copia.crear')) return null; cortes++; throw new Error('se cortó la red'); };
    const r = await hasta((await nuevo('enlaces', enlaces(6))).id);
    web.averia = null;
    expect(cortes).toBe(2);
    expect(r.input.copia).toMatchObject({ fallo: true });
    expect(web.escrituras).toBeGreaterThan(0);
  });
  it('lo que se ve en toda la web no se toca sin copia', async () => {
    conAncla(1);
    RECETAS.enlaces.alcance = 'web';
    try {
      await con(web.capacidades);
      expect(await hasta((await nuevo('enlaces', enlaces(1))).id)).toMatchObject({ status: 'pausada', error: expect.stringContaining('enciende «Copias»') });
      expect(web.escrituras).toBe(0);
    } finally { delete RECETAS.enlaces.alcance; }
  });
});

describe('frenos', () => {
  it('con la web apagada no trabaja, aunque ya estuviera pedido', async () => {
    conAncla(2);
    const run = await nuevo('enlaces', enlaces(2));
    await db.update(webSites).set({ execEnabled: false }).where(eq(webSites.id, site.id));
    expect((await hasta(run.id)).status).toBe('pausada');
    expect(web.escrituras).toBe(0);
  });
  it('dos a la vez en la misma web: el segundo espera', async () => {
    conAncla(1);
    const uno = await nuevo('enlaces', enlaces(1));
    const dos = await nuevo('retirar', { pages: [{ url: `${O}/p1/` }] });
    await db.update(webRuns).set({ leaseToken: 'x', leaseUntil: new Date(Date.now() + 60_000) }).where(eq(webRuns.id, uno.id));
    expect((await avanzar(tenantId, dos.id, deps())).estado).toBe('ocupado');
  });
  it('lo aprobado no espera a que termine de prepararse otro', async () => {
    conAncla(5);
    const largo = await nuevo('enlaces', { ...enlaces(4), verAntes: true });
    expect(largo.status).toBe('preparando');
    const aprobado = await nuevo('retirar', { pages: [{ url: `${O}/p5/` }] });
    await db.update(webRuns).set({ status: 'aplicando' }).where(eq(webRuns.id, aprobado.id));
    const pendientes = async () => (await estados(largo.id)).filter((x) => x === 'pendiente').length;
    const suyos = async () => (await db.select().from(jobs).where(eq(jobs.tenantId, tenantId))).filter((x) => (x.payload as { runId?: string }).runId === aprobado.id).length;
    await db.delete(jobs).where(eq(jobs.tenantId, tenantId));
    // Hace una página, cede el turno y llama al aprobado.
    expect(await avanzar(tenantId, largo.id, deps())).toEqual({ sigue: true, estado: 'cede' });
    expect(await pendientes()).toBe(3);
    expect(await suyos()).toBe(1);
    // Si el aprobado ya está en la cola, no hace falta ceder.
    await avanzar(tenantId, largo.id, deps());
    expect(await pendientes()).toBe(0);
    expect(await suyos()).toBe(1);
  });
  it('un trabajo atascado se retoma en la pasada y nadie ve los de otra cuenta', async () => {
    conAncla(1);
    const run = await nuevo('enlaces', enlaces(1));
    await db.delete(jobs).where(eq(jobs.tenantId, tenantId));
    await db.update(webRuns).set({ updatedAt: new Date(Date.now() - 600_000) }).where(eq(webRuns.id, run.id));
    expect((await pasada(tenantId, deps())).arrancados).toBe(1);
    expect(await db.select().from(jobs).where(eq(jobs.tenantId, tenantId))).not.toHaveLength(0);
    expect(await leerRun('00000000-0000-4000-8000-000000000000', run.id)).toBeNull();
  });
  it('no acepta más de lo razonable ni páginas repetidas', async () => {
    await expect(nuevo('enlaces', enlaces(201))).rejects.toThrow();
    const run = await nuevo('retirar', { pages: [{ url: `${O}/a/` }, { url: `${O}/a/` }] });
    expect(await db.select().from(webRunItems).where(eq(webRunItems.runId, run.id))).toHaveLength(1);
  });
});

describe('conectar', () => {
  it('guarda lo que sabe hacer el plugin; uno antiguo no vale', async () => {
    expect(JSON.parse(Buffer.from(codigoDe({ keyId: 'a', secret: 'b' }, O).slice(6), 'base64url').toString())).toEqual({ k: 'a', s: 'b', o: O });
    await comprobarConexion(tenantId, site.id, 'Prueba', { http: web.http, origen: O });
    const [s] = await db.select().from(webSites).where(eq(webSites.id, site.id));
    expect(s.checkedAt).not.toBeNull();
    expect(s.env.capacidades).toContain('meta');
    web.averia = () => ({ status: 404, body: '{"code":"rest_no_route"}' });
    await expect(comprobarConexion(tenantId, site.id, 'Prueba', { http: web.http, origen: O })).rejects.toThrow();
  });
});
