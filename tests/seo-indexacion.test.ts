// SEO · Qué dice Google de cada página (1 ene 2027): motivo, rotación, avisos y el proceso entero con Google simulado.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, findings, gscInspections, gscProperties, interventions, projectAssets, projects, seoContentPages, seoPlanItems, tenants, users } from '@/lib/db/schema';
import { registerMetricSource, type SitemapState, type UrlInspection } from '@/lib/core/capabilities';
import { registerFindingKind, syncFindings } from '@/lib/core/findings';
import { SEO_KINDS, VIGILANCIA_KINDS } from '@/lib/seo/salud/kinds';
import { resumenIndexacion, runIndexacion } from '@/lib/seo/indexacion/indexacion';
import { claveRepaso, REPASO_KIND, repasos, type Hecho } from '@/lib/seo/medir/repaso';
import { detallesDePaginas } from '@/lib/seo/tareas/rules';
import { runRepaso } from '@/lib/seo/vigilancia/vigilancia';
import { avisosDe, cupo, DATOS_KIND, erroresRicos, ESPERA, fallosDeMapas, MAPA_KIND, motivoDe, paraHoy, resuelto, resumenDe, type Candidata, type Contexto, type Mirada, type Motivo } from '@/lib/seo/indexacion/rules';

const U = 'https://web.example/servicio/';
const r = (x: Partial<UrlInspection>): UrlInspection => ({ lastCrawl: '2026-12-20', verdict: 'NEUTRAL', coverage: null, indexing: 'INDEXING_ALLOWED', robots: 'ALLOWED', canonical: null, fetch: 'SUCCESSFUL', ...x });
const AHORA = new Date('2027-01-01T10:00:00Z');
const hace = (d: number) => new Date(AHORA.getTime() - d * 86_400_000);

describe('motivo de cada página', () => {
  it.each<[string, Partial<UrlInspection>, Motivo]>([
    ['está en Google', { verdict: 'PASS' }, 'indexada'],
    ['noindex', { indexing: 'BLOCKED_BY_META_TAG' }, 'noindex'],
    ['noindex en la cabecera', { indexing: 'BLOCKED_BY_HTTP_HEADER' }, 'noindex'],
    ['robots.txt', { robots: 'DISALLOWED', lastCrawl: null }, 'robots'],
    ['falso 404', { fetch: 'SOFT_404' }, 'falso_404'],
    ['error', { verdict: 'FAIL', fetch: 'SERVER_ERROR' }, 'error'],
    ['leída y no guardada', {}, 'sin_indexar'],
    ['desconocida', { lastCrawl: null, fetch: 'PAGE_FETCH_STATE_UNSPECIFIED' }, 'sin_rastrear'],
    ['otra dirección', { canonical: 'https://web.example/otra/' }, 'otra'],
    ['duplicada sin decir cuál', { coverage: 'Duplicada: el usuario no ha indicado ninguna versión canónica' }, 'otra'],
    ['redirige', { coverage: 'Página con redirección' }, 'redirige'],
    ['sin aclarar', { verdict: 'VERDICT_UNSPECIFIED' }, 'otro']
  ])('%s', (_n, x, m) => expect(motivoDe(U, r(x))).toBe(m));
  it('www, barra final y protocolo no hacen otra dirección', () => {
    expect(motivoDe(U, r({ canonical: 'http://www.web.example/servicio' }))).toBe('sin_indexar');
  });
});

const c = (hash: string, x: Partial<Candidata> = {}): Candidata => ({ url: `https://web.example/${hash}/`, hash, importante: false, publicada: null, ...x });
const m = (hash: string, motivo: Motivo, x: Partial<Mirada> = {}): Mirada => ({ hash, motivo, miradaEl: hace(1), malDesde: null, ultimoRastreo: '2026-12-20', ...x });

describe('qué se mira hoy', () => {
  it('primero las nunca miradas, con las importantes y las recién publicadas delante; luego las que toca repetir', () => {
    const todas = [c('bien'), c('mal'), c('nueva'), c('articulo', { publicada: '2026-12-30' }), c('portada', { importante: true }), c('bienvieja')];
    const miradas = new Map([m('bien', 'indexada', { miradaEl: hace(20) }), m('mal', 'sin_indexar', { miradaEl: hace(15) }), m('bienvieja', 'indexada', { miradaEl: hace(40) })].map((x) => [x.hash, x]));
    expect(paraHoy(todas, miradas, AHORA).map((x) => x.hash)).toEqual(['portada', 'articulo', 'nueva', 'bienvieja', 'mal']);
    expect(paraHoy(todas, miradas, AHORA, 2)).toHaveLength(2);
  });
  it('el cupo da la vuelta a la web en menos de un mes, sin pasar de 200', () => {
    expect([cupo(10), cupo(600), cupo(2000), cupo(50_000)]).toEqual([30, 30, 100, 200]);
  });
});

describe('avisos', () => {
  const x = (p: Partial<Contexto> = {}): Contexto => ({ ahora: AHORA, leidaEl: '2026-12-15', mejoradas: new Map(), conContenido: new Set(), conEnlaces: new Set(), ...p });
  const uno = (motivo: Motivo, mm: Partial<Mirada> = {}, cc: Partial<Candidata> = {}, p: Partial<Contexto> = {}) => avisosDe([{ c: c('a', cc), m: m('a', motivo, mm) }], x(p)).map((f) => f.kind);
  const vieja = { malDesde: hace(ESPERA) };

  it('leída y sin guardar va a contenido; sin leer, a enlaces; y antes de tres semanas no se avisa', () => {
    expect(uno('sin_indexar', vieja)).toEqual(['seo.google_sin_indexar']);
    expect(uno('sin_rastrear', { ...vieja, ultimoRastreo: null })).toEqual(['seo.google_sin_rastrear']);
    expect(uno('sin_indexar', { malDesde: hace(ESPERA - 1) })).toEqual([]);
    expect(uno('sin_indexar', { malDesde: hace(1) }, { importante: true })).toEqual(['seo.google_sin_indexar']);
  });
  it('la espera es para páginas nuevas: una antigua avisa el primer día que Brain la mira', () => {
    const hoy = { malDesde: AHORA };
    expect(uno('sin_rastrear', { ...hoy, ultimoRastreo: null }, { publicada: '2021-06-01' })).toEqual(['seo.google_sin_rastrear']);
    expect(uno('sin_indexar', { ...hoy, ultimoRastreo: '2026-09-01' })).toEqual(['seo.google_sin_indexar']);
    expect(uno('sin_rastrear', { ...hoy, ultimoRastreo: null }, { publicada: hace(5).toISOString().slice(0, 10) })).toEqual([]);
    expect(uno('sin_rastrear', { ...hoy, ultimoRastreo: null })).toEqual([]);
  });
  it('lo que está bien así no avisa', () => {
    for (const k of ['indexada', 'otra', 'redirige', 'otro'] as Motivo[]) expect(uno(k, vieja, { importante: true })).toEqual([]);
  });
  it('un bloqueo solo cuenta si Google pasó después que Brain', () => {
    expect(uno('noindex')).toEqual(['seo.not_indexed']);
    expect(uno('noindex', { ultimoRastreo: '2026-12-01' })).toEqual([]);
    expect(uno('error', {}, {}, { leidaEl: null })).toEqual([]);
    expect(uno('robots', { ultimoRastreo: null })).toEqual(['seo.not_indexed']);
  });
  it('no repite un trabajo abierto ni mete prisa tras una mejora', () => {
    const k = 'web.example/a';
    expect(uno('sin_indexar', vieja, {}, { conContenido: new Set([k]) })).toEqual([]);
    expect(uno('sin_indexar', vieja, {}, { conEnlaces: new Set([k]) })).toHaveLength(1);
    expect(uno('sin_indexar', vieja, {}, { mejoradas: new Map([[k, '2026-12-25']]) })).toEqual([]);
    expect(uno('sin_indexar', vieja, {}, { mejoradas: new Map([[k, '2026-12-01']]) })).toHaveLength(1);
  });
  it('callar un aviso no es darlo por resuelto', () => {
    const f = { kind: 'seo.google_sin_indexar' };
    expect(resuelto(f, true, undefined)).toBe(false);
    expect(resuelto(f, true, m('a', 'sin_indexar'))).toBe(false);
    expect(resuelto(f, true, m('a', 'otro'))).toBe(false);
    expect(resuelto(f, true, m('a', 'indexada'))).toBe(true);
    expect(resuelto(f, false, undefined)).toBe(true);
    // Sigue en la web y ya no puede salir: el bloqueo continúa.
    expect(resuelto({ kind: 'seo.not_indexed', motivo: 'error' }, false, undefined, true)).toBe(false);
    expect(resuelto({ kind: 'seo.not_indexed', motivo: 'error' }, false, undefined, false)).toBe(true);
    expect(resuelto({ kind: 'seo.google_sin_rastrear' }, true, m('a', 'sin_indexar'))).toBe(true);
    // Quitado el «noindex», ese aviso se cierra; uno de antes, sin motivo, espera a que Google la tenga.
    expect(resuelto({ kind: 'seo.not_indexed', motivo: 'noindex' }, true, m('a', 'sin_indexar'))).toBe(true);
    expect(resuelto({ kind: 'seo.not_indexed', motivo: 'noindex' }, true, m('a', 'noindex'))).toBe(false);
    expect(resuelto({ kind: 'seo.not_indexed' }, true, m('a', 'sin_indexar'))).toBe(false);
  });
  it('el resumen solo cuenta lo mirado en 30 días', () => {
    const miradas = new Map([m('a', 'indexada'), m('b', 'otra'), m('d', 'indexada', { miradaEl: hace(31) })].map((z) => [z.hash, z]));
    expect(resumenDe([c('a'), c('b'), c('d'), c('e')], miradas, AHORA)).toEqual({ total: 4, miradas: 2, dentro: 1, fuera: [], totalFuera: 0, bienAsi: 1, sinAclarar: 0 });
    const fuera = new Map([m('a', 'sin_indexar'), m('b', 'noindex')].map((z) => [z.hash, z]));
    expect(resumenDe([c('a'), c('b')], fuera, AHORA, new Set(['web.example/b'])).fuera.map((f) => [f.url, f.avisada])).toEqual([['https://web.example/b/', true], ['https://web.example/a/', false]]);
  });
});

describe('datos con error y mapas del sitio', () => {
  it('un aviso por tipo de dato, con las páginas; los consejos no cuentan', () => {
    const malo = [{ tipo: 'Producto', errores: ['Falta el precio'], avisos: ['Falta la marca'] }, { tipo: 'Migas', errores: [], avisos: ['x'] }];
    expect(erroresRicos([{ url: U, rich: malo }, { url: `${U}b/`, rich: malo }, { url: `${U}c/`, rich: null }])).toMatchObject([{ evidence: { nombre: 'Producto', urls: [U, `${U}b/`], detalle: 'Google dice: Falta el precio. En 2 páginas, como /servicio/' } }]);
  });
  it('la tarea lleva un punto por página, con lo que le pasa', () => {
    const malo = [{ tipo: 'Producto', errores: ['Falta el precio'], avisos: [] }];
    const [f] = erroresRicos([{ url: U, rich: malo }, { url: `${U}b/`, rich: malo }]);
    expect(detallesDePaginas(null, f.evidence!)).toEqual([{ url: U, detalle: 'Producto. Google dice: Falta el precio. Pasa en estas 2 páginas' }, { url: `${U}b/`, detalle: 'Producto' }]);
    expect(detallesDePaginas(U, f.evidence!)).toEqual([{ url: U, detalle: 'Producto. Google dice: Falta el precio' }]);
    expect(detallesDePaginas(U, { nombre: 'x', detalle: 'y' } as object)).toBeNull();
  });
  it('mapas: da errores o está olvidado; el recién enviado se espera', () => {
    const mapa = (z: object) => ({ url: `${U}mapa.xml`, leidoEl: '2026-12-30', pendiente: false, errores: 0, avisos: 3, ...z });
    const dice = (ms: Parameters<typeof fallosDeMapas>[0]) => fallosDeMapas(ms, AHORA).map((f) => f.evidence!.detalle);
    expect([dice([]), dice([mapa({})])]).toEqual([[], []]);
    expect(dice([mapa({ errores: 1 }), mapa({ leidoEl: '2026-10-01' }), mapa({ pendiente: true, errores: 2 })])).toEqual(['Google encuentra 1 error al leerlo', 'Google no lo lee desde el 01/10/2026']);
  });
});

describe('repasar un cambio que no ha ido bien', () => {
  const h = (id: string, x: Partial<Hecho> = {}, p: object = {}): Hecho => ({ id, technique: 'titulo_reescrito', urls: [U], doneAt: hace(70), outcome: { checkpoints: [{ days: 28, verdict: 'funciono' }, { days: 56, verdict: 'no_funciono', effectPct: -32.4, valid: true, confounders: [], metric: 'clics', ...p }] }, ...x });
  const n = (...x: Hecho[]) => repasos(x, AHORA).length;
  it('dice qué cambio fue, cuánto y cuándo', () => {
    expect(repasos([h('a')], AHORA)).toMatchObject([{ kind: REPASO_KIND, url: U, evidence: { detalle: expect.stringMatching(/^32 % peor que el resto de la web en clics, a los 56 días\. Hecho el 23\/10\/2026$/) } }]);
  });
  it('sin datos firmes, con otro cambio a la vez o pronto, calla', () => {
    expect([n(h('a', {}, { verdict: 'no_concluyente' })), n(h('a', {}, { days: 28 })), n(h('a', {}, { valid: false })), n(h('a', {}, { confounders: ['b'] }))]).toEqual([0, 0, 0, 0]);
  });
  it('se cierra al volver a trabajar la página, al repasar ese cambio o si una medición limpia lo desmiente', () => {
    expect(n(h('a'), h('b', { doneAt: hace(2), outcome: null }))).toBe(0);
    expect(n(h('a'), h('b', { urls: [`${U}otra/`], doneAt: hace(2), outcome: null }))).toBe(1);
    expect(repasos([h('a'), h('b', { urls: [`${U}otra/`] })], AHORA, new Set(['a'])).map((f) => f.url)).toEqual([`${U}otra/`]);
    // Tener el repaso encargado, o hecho en otra página, no lo cierra.
    expect(n(h('a'), h('b', { technique: 'repasar_cambio', doneAt: hace(1), outcome: null }))).toBe(1);
    const con90 = (p: object) => h('a', { doneAt: hace(100), outcome: { checkpoints: [{ days: 56, verdict: 'no_funciono', effectPct: -32, valid: true, confounders: [] }, { days: 90, ...p }] } });
    expect([n(con90({ verdict: 'no_concluyente', valid: false })), n(con90({ verdict: 'no_concluyente', valid: true, confounders: ['b'] })), n(con90({ verdict: 'no_concluyente', valid: true, confounders: [] }))]).toEqual([1, 1, 0]);
  });
});

describe('el proceso entero (base de datos, Google simulado)', () => {
  const T = crypto.randomUUID();
  const P = crypto.randomUUID();
  const W = 'https://indexacion-prueba.example';
  const sha = (u: string) => createHash('sha1').update(u).digest('hex');
  let google: (url: string) => UrlInspection | null = () => r({ verdict: 'PASS' });
  let prop = 0;
  let cliente = '';
  let mapas: SitemapState[] | null = null;
  const pedidas: string[] = [];
  const abiertos = async () => (await db.select().from(findings).where(and(eq(findings.projectId, P), eq(findings.status, 'abierto')))).map((f) => `${f.kind} ${new URL(f.url!).pathname}`).sort();

  beforeAll(async () => {
    [...SEO_KINDS, ...VIGILANCIA_KINDS].forEach(registerFindingKind);
    registerMetricSource({
      provider: 'aaa-prueba-indexacion',
      kinds: [{ assetKind: 'search_console', source: 'gsc', label: 'GSC', historyDays: 486, lagDays: 2, chunkDays: 120, monthlyTop: false }],
      isConnected: async () => true,
      normalize: (_s, v) => v,
      fetchDaily: async () => [],
      inspectUrl: async (_t, _s, _p, u) => {
        pedidas.push(new URL(u).pathname);
        return google(u);
      },
      sitemaps: async () => mapas
    });
    await db.insert(tenants).values({ id: T, name: 'Prueba indexación', slug: `idx-${T.slice(0, 8)}` });
    const [cl] = await db.insert(clients).values({ tenantId: T, name: 'Cliente' }).returning();
    cliente = cl.id;
    const [us] = await db.insert(users).values({ tenantId: T, email: `idx-${T}@prueba.local`, passwordHash: 'x', role: 'admin' }).returning();
    await db.insert(projects).values({ id: P, createdBy: us.id, tenantId: T, name: 'SEO', clientId: cl.id, service: 'seo', status: 'active' });
    const [a] = await db.insert(clientAssets).values({ tenantId: T, clientId: cl.id, kind: 'search_console', value: 'sc-domain:indexacion-prueba.example' }).returning();
    await db.insert(projectAssets).values({ projectId: P, clientAssetId: a.id });
    const [g] = await db.insert(gscProperties).values({ tenantId: T, clientAssetId: a.id, siteUrl: 'sc-domain:indexacion-prueba.example', kind: 'dominio', lastDate: '2026-12-30' }).returning();
    prop = g.id;
    const pagina = (ruta: string, d: object = {}) => ({ tenantId: T, projectId: P, url: `${W}${ruta}`, urlHash: sha(`${W}${ruta}`), ...d });
    await db.insert(seoContentPages).values([pagina('/'), pagina('/reformas/'), pagina('/aviso-legal/'), pagina('/oculta/', { indexable: false }), pagina('/tag/x/'), pagina('/ida/', { active: false })]);
  });
  afterAll(async () => {
    await db.delete(projects).where(eq(projects.id, P));
    await db.delete(users).where(eq(users.tenantId, T));
    await db.delete(tenants).where(eq(tenants.id, T));
  });

  it('mira solo lo que debe salir, guarda el motivo y avisa de la portada', async () => {
    google = () => r({ rich: [{ tipo: 'Breadcrumbs', errores: [], avisos: [] }] });
    expect((await runIndexacion(T, P, undefined, AHORA)).summary).toContain('0 de las 2 miradas');
    expect(pedidas.sort()).toEqual(['/', '/reformas/']);
    expect(await abiertos()).toEqual(['seo.google_sin_indexar /']);
    expect((await db.select().from(gscInspections).where(eq(gscInspections.propertyId, prop)))[0]).toMatchObject({ reason: 'sin_indexar', lastCrawl: '2026-12-20', badSince: AHORA });
    // El mismo día no se vuelve a preguntar.
    pedidas.length = 0;
    await runIndexacion(T, P, undefined, AHORA);
    expect(pedidas).toEqual([]);
  });
  it('un fallo de Google no guarda ni cierra nada', async () => {
    google = () => null;
    const r1 = await runIndexacion(T, P, undefined, new Date(AHORA.getTime() + 15 * 86_400_000));
    expect(r1).toMatchObject({ status: 'aviso' });
    expect(await abiertos()).toEqual(['seo.google_sin_indexar /']);
  });
  it('tras la espera avisa del resto; y al entrar en Google se cierra solo', async () => {
    const luego = new Date(AHORA.getTime() + 22 * 86_400_000);
    google = (u) => r(new URL(u).pathname === '/' ? { verdict: 'PASS' } : {});
    await runIndexacion(T, P, undefined, luego);
    expect(await abiertos()).toEqual(['seo.google_sin_indexar /reformas/']);
    expect((await db.select().from(gscInspections).where(eq(gscInspections.urlHash, sha(`${W}/reformas/`))))[0].badSince).toEqual(AHORA);
    expect(await resumenIndexacion(T, P)).toMatchObject({ total: 2, dentro: 1 });
  });
  it('si SEO ya tiene el trabajo de esa página, no abre otro; y lo ya abierto no se da por arreglado', async () => {
    await syncFindings(T, P, 'seo.salud:rastreo', [{ kind: 'seo.thin_content', dedupeKey: 'thin:reformas', url: `${W}/reformas/` }]);
    await runIndexacion(T, P, undefined, new Date(AHORA.getTime() + 23 * 86_400_000));
    expect(await abiertos()).toEqual(['seo.google_sin_indexar /reformas/', 'seo.thin_content /reformas/']);
    // Sin su consulta guardada (por ejemplo, al cambiar de propiedad) tampoco se cierra.
    google = () => null;
    await db.delete(gscInspections).where(eq(gscInspections.urlHash, sha(`${W}/reformas/`)));
    await runIndexacion(T, P, undefined, new Date(AHORA.getTime() + 50 * 86_400_000));
    expect((await abiertos())[0]).toBe('seo.google_sin_indexar /reformas/');
    // Cerrado el de SEO y resuelto el propio, uno nuevo no se abre si ya hay otro trabajo.
    await db.update(findings).set({ status: 'resuelto' }).where(and(eq(findings.projectId, P), eq(findings.kind, 'seo.google_sin_indexar')));
    google = () => r({});
    await runIndexacion(T, P, undefined, new Date(AHORA.getTime() + 80 * 86_400_000));
    await runIndexacion(T, P, undefined, new Date(AHORA.getTime() + 102 * 86_400_000));
    expect((await abiertos()).filter((x) => x.includes('reformas'))).toEqual(['seo.thin_content /reformas/']);
  });
  it('datos con error y mapas: solo se cierran cuando se ha visto que están bien', async () => {
    const dia = (d: number) => new Date(AHORA.getTime() + d * 86_400_000);
    const estan = async () => (await db.select({ k: findings.kind }).from(findings).where(and(eq(findings.projectId, P), eq(findings.status, 'abierto')))).map((f) => f.k).filter((k) => [DATOS_KIND, MAPA_KIND].includes(k)).sort();
    const mapa = (x: object) => [{ url: `${W}/mapa.xml`, leidoEl: '2027-06-01', pendiente: false, errores: 0, avisos: 0, ...x }];
    const malo = [{ tipo: 'Producto', errores: ['Falta el precio'], avisos: [] }];
    google = () => r({ verdict: 'PASS', rich: malo });
    mapas = mapa({ errores: 2 });
    await runIndexacion(T, P, undefined, dia(150));
    expect(await estan()).toEqual([DATOS_KIND, MAPA_KIND]);
    // Fuera de Google no trae datos, y el mapa reenviado está sin leer: nada de eso es un arreglo.
    google = () => r({});
    mapas = mapa({ pendiente: true });
    await runIndexacion(T, P, undefined, dia(180));
    expect(await estan()).toEqual([DATOS_KIND, MAPA_KIND]);
    google = () => null;
    mapas = null;
    await runIndexacion(T, P, undefined, dia(200));
    expect(await estan()).toEqual([DATOS_KIND, MAPA_KIND]);
    google = () => r({ verdict: 'PASS' });
    mapas = mapa({ leidoEl: '2027-08-01' });
    await runIndexacion(T, P, undefined, dia(220));
    expect(await estan()).toEqual([]);
  });
  it('un repaso hecho cierra solo el cambio que se ha repasado', async () => {
    const hecho = (id: string, url: string) => ({ id, tenantId: T, clientId: cliente, projectId: P, domain: 'seo', technique: 'titulo_reescrito', urls: [url], source: 'prueba', sourceRef: id, status: 'hecha', doneAt: new Date(Date.now() - 70 * 86_400_000), outcome: { checkpoints: [{ days: 56, verdict: 'no_funciono', effectPct: -30, valid: true, confounders: [] }] } });
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    await db.insert(interventions).values([hecho(a, `${W}/a/`), hecho(b, `${W}/b/`)]);
    expect(await runRepaso(T, P)).toBe(2);
    const [f] = await db.select().from(findings).where(and(eq(findings.projectId, P), eq(findings.dedupeKey, claveRepaso(a))));
    await db.insert(seoPlanItems).values({ tenantId: T, projectId: P, technique: 'repasar_cambio', planKey: 'repaso', title: 'x', description: 'x', priority: 2, estHours: '0.5', hypothesis: {}, status: 'hecha', findingIds: [f.id] });
    expect(await runRepaso(T, P)).toBe(1);
    expect((await abiertos()).filter((x) => x.startsWith(REPASO_KIND))).toEqual([`${REPASO_KIND} /b/`]);
  });
});
