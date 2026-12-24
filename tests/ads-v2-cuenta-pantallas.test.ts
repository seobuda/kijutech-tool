// Ads v2 · las pantallas de cuenta y Búsquedas, pintadas contra la base de datos de pruebas con una cuenta propia (se borra
// al terminar): las consultas nuevas funcionan, un lector no ve los botones de decidir y sin datos no sale ningún cero falso.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsDailyCampaign, adsDailyCoverage, adsHourlyCampaign, adsTermBatches, adsTermDaily, adsTermProposals, adsTerms, clients, tenants, users } from '@/lib/db/schema';
import { addDays, zonedParts } from '@/lib/ads/rules';

const descarga = vi.hoisted(() => ({ avance: null as unknown }));
vi.mock('@/lib/ads/avance-descarga', () => ({ avanceDescarga: async () => descarga.avance }));
const quien = vi.hoisted(() => ({ tenantId: '', id: 0, nivel: 'view' as 'view' | 'edit' | 'admin' }));
vi.mock('@/lib/auth/permissions', async (original) => {
  const orden = ['view', 'edit', 'admin', 'users'];
  const puede = (p: string) => orden.indexOf(p) <= orden.indexOf(quien.nivel);
  return { ...(await original<object>()), requirePagePermission: async () => ({ id: quien.id, tenantId: quien.tenantId, name: 'Prueba' }), checkPermission: async (p: string) => ({ ok: puede(p) }), requirePermission: async (p: string) => { if (!puede(p)) throw new Error('Sin permiso'); return { id: quien.id, tenantId: quien.tenantId }; } };
});
vi.mock('next/cache', async (original) => ({ ...(await original<object>()), revalidatePath: () => {} }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh() {}, replace() {}, push() {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams(),
  notFound: () => { throw new Error('NOT_FOUND'); }, redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }
}));

const grupo = { count: 0, cost: 0, items: [] };
const RESUMEN = { groups: [], info: { protegido: grupo, dudoso: grupo, vigilar: grupo }, reviewedCost: 0, reviewedTerms: 0, hidden: null, blocked: [], skipped: 0, cpl: { value: null, source: null, note: '' }, judge: { mode: 'apagado', reason: null, asked: 0, cached: 0, calls: 0, failed: 0, wanted: 0, capped: 0 }, embeddings: { used: false, simHigh: null, error: null, embedded: 0 }, measurementBroken: false, stat: { enabled: false, reason: null, threshold: null, falsePositive: null }, sources: {} };
const SLUG = 'prueba-ads-v2-cuenta';
const hoy = zonedParts(new Date(), 'Europe/Madrid').date;
let llena = '';
let vacia = '';
let dolares = '';
let estrena = '';
let lote = '';
const ids = { vende: '', cae: '' };

const cleanup = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (!t) return;
  await db.delete(users).where(eq(users.tenantId, t.id));
  await db.delete(tenants).where(eq(tenants.id, t.id));
};
beforeAll(async () => {
  await cleanup();
  const [t] = await db.insert(tenants).values({ name: 'Prueba v2', slug: SLUG }).returning();
  quien.tenantId = t.id;
  const [u] = await db.insert(users).values({ tenantId: t.id, email: `v2-${Date.now()}@pruebas.kijutech.invalid`, passwordHash: 'x', name: 'Prueba' }).returning();
  quien.id = u.id;
  const [cli] = await db.insert(clients).values({ tenantId: t.id, name: 'Marcanis' }).returning();
  const cuenta = async (customerId: string, name: string, accountType: 'tienda' | 'contactos' | null, clientId: string | null, currency = 'EUR') => (await db.insert(adsAccounts).values({ tenantId: t.id, clientId, customerId, name, tracked: true, currency, accountType }).returning())[0].id;
  llena = await cuenta('9990009911', 'Tienda de prueba', 'tienda', cli.id);
  vacia = await cuenta('9990009912', 'Cuenta vacía', null, null);
  const [c] = await db.insert(adsCampaigns).values({ tenantId: t.id, accountId: llena, nativeId: '77', name: 'Búsqueda de prueba', channelType: 'SEARCH', status: 'ENABLED' }).returning();
  const dias = Array.from({ length: 62 }, (_, i) => addDays(hoy, -1 - i));
  await db.insert(adsDailyCampaign).values(dias.map((day) => ({ tenantId: t.id, accountId: llena, campaignId: c.id, day, impressions: 1000, clicks: 40, cost: '30', conversions: '1' })));
  await db.insert(adsDailyCoverage).values(dias.map((day) => ({ tenantId: t.id, accountId: llena, day, complete: true })));
  const d = addDays(hoy, -5);
  const fila = (term: string, clicks: number, cost: string, conversions = '0') => ({ tenantId: t.id, accountId: llena, campaignNativeId: '77', term, termNorm: term, day: d, clicks, cost, conversions });
  await db.insert(adsTermDaily).values([fila('casera con diarrea', 11, '0.39'), fila('comida casera para perros', 25, '10.94', '1'), fila('pienso natural', 75, '102'), fila('pienso ya excluido', 80, '200'), fila('marcanis perros', 9, '12', '2'), fila('100%_gratis', 3, '1')]);
  await db.insert(adsTerms).values({ tenantId: t.id, accountId: llena, termNorm: 'pienso ya excluido', excluded: true });
  const [b] = await db.insert(adsTermBatches).values({ tenantId: t.id, accountId: llena, periodFrom: addDays(hoy, -32), periodTo: addDays(hoy, -3), summary: RESUMEN }).returning();
  const p = { tenantId: t.id, batchId: b.id, accountId: llena, matchType: 'PHRASE', campaignNativeId: '77', currency: 'EUR' };
  const puestas = await db.insert(adsTermProposals).values([
    { ...p, motive: 'gratis', text: 'casera', termNorms: ['casera con diarrea'], cost: '0.39', clicks: 11, evidence: { reason: 'busca algo gratis o casero («casera»)' } },
    { ...p, motive: 'no_ofrece', text: '100%_gratis', termNorms: ['100%_gratis'], cost: '1', clicks: 3, evidence: { reason: '«100%_gratis» está en la lista de lo que no ofrece' } }
  ]).returning({ id: adsTermProposals.id });
  ids.vende = (await db.select({ id: adsTermProposals.id, text: adsTermProposals.text }).from(adsTermProposals).where(eq(adsTermProposals.batchId, b.id))).find((x) => x.text === 'casera')!.id;
  expect(puestas).toHaveLength(2);
  // Otra moneda: el coste se dobla en el último mes y una familia con clics de sobra no da nada. Su lote solo tiene esa propuesta.
  dolares = await cuenta('9990009913', 'Cuenta en dólares', 'contactos', null, 'USD');
  const [cd] = await db.insert(adsCampaigns).values({ tenantId: t.id, accountId: dolares, nativeId: '88', name: 'Campaña cara', channelType: 'SEARCH', status: 'ENABLED' }).returning();
  await db.insert(adsDailyCampaign).values(dias.map((day, i) => ({ tenantId: t.id, accountId: dolares, campaignId: cd.id, day, impressions: 1000, clicks: 40, cost: i < 31 ? '60' : '30', conversions: '2' })));
  await db.insert(adsDailyCoverage).values(dias.map((day) => ({ tenantId: t.id, accountId: dolares, day, complete: true })));
  await db.insert(adsTermDaily).values([['semillas gratis', 60, '50'], ['semillas grandes', 70, '90']].map(([term, clicks, cost]) => ({ tenantId: t.id, accountId: dolares, campaignNativeId: '88', term: String(term), termNorm: String(term), day: d, clicks: Number(clicks), cost: String(cost), conversions: '0' })));
  const [bd] = await db.insert(adsTermBatches).values({ tenantId: t.id, accountId: dolares, periodFrom: addDays(hoy, -32), periodTo: addDays(hoy, -3), summary: RESUMEN }).returning();
  lote = bd.id;
  ids.cae = (await db.insert(adsTermProposals).values({ ...p, batchId: bd.id, accountId: dolares, campaignNativeId: '88', currency: 'USD', motive: 'gratis', text: 'gratis', termNorms: ['semillas gratis'], cost: '50', clicks: 60, evidence: { reason: 'busca algo gratis («gratis»)' } }).returning())[0].id;
  estrena = await cuenta('9990009914', 'Cuenta que estrena', 'contactos', null);
  const [ce] = await db.insert(adsCampaigns).values({ tenantId: t.id, accountId: estrena, nativeId: '89', name: 'Campaña nueva', channelType: 'SEARCH', status: 'ENABLED' }).returning();
  await db.insert(adsDailyCampaign).values(dias.map((day, i) => ({ tenantId: t.id, accountId: estrena, campaignId: ce.id, day, impressions: 1000, clicks: 40, cost: '30', conversions: i < 31 ? '2' : '0' })));
  await db.insert(adsDailyCoverage).values(dias.map((day) => ({ tenantId: t.id, accountId: estrena, day, complete: true })));
}, 60_000);
afterAll(cleanup);

async function pinta(el: ReactElement): Promise<string> {
  const { prerender } = await import('react-dom/static');
  const errores: unknown[] = [];
  const { prelude } = await prerender(el, { onError: (e) => void errores.push(e) });
  const html = await new Response(prelude as unknown as BodyInit).text();
  if (errores.length) throw errores[0];
  return html.replace(/<!-- -->/g, '').replace(/ /g, ' ');
}
type Pagina = (p: { params: Promise<{ accountId: string }>; searchParams: Promise<Record<string, string>> }) => Promise<ReactElement>;
const abre = async (mod: { default: unknown }, accountId: string, q: Record<string, string> = {}) => pinta(createElement(mod.default as never, { params: Promise.resolve({ accountId }), searchParams: Promise.resolve(q) } as never));
const PAGINAS: [string, () => Promise<{ default: unknown }>][] = [
  ['Resumen', () => import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/page')],
  ['Por qué', () => import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/porque/page')],
  ['Campañas', () => import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/campanas/page')],
  ['Búsquedas', () => import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/busquedas/page')],
  ['Revisión', () => import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/revision/page')]
];

describe('Ads v2 · pantallas de cuenta con base de datos', () => {
  for (const [nombre, mod] of PAGINAS) {
    it(`${nombre}: se pinta con datos y también en una cuenta sin nada ni tipo`, async () => {
      expect(await abre(await mod(), llena)).toContain('Tienda de prueba');
      const html = await abre(await mod(), vacia);
      expect(html).toContain('Cuenta vacía');
      expect(html).not.toMatch(/NaN|undefined|Infinity/);
      if (nombre === 'Resumen') expect(html).not.toContain('0 € gastados');
      // Revisión y Búsquedas llevan plegado el guion o el lote de antes, con sus textos de siempre.
      if (!['Revisión', 'Búsquedas'].includes(nombre)) expect(html.replace(/<[^>]+>/g, ' ')).not.toMatch(/\b(leads?|ventas?)\b/i);
    }, 60_000);
  }
  it('Campañas: los demás niveles y las pausadas', async () => {
    const mod = await PAGINAS[2][1]();
    for (const nivel of ['grupos', 'palabras', 'anuncios', 'dispositivos']) expect(await abre(mod, llena, { nivel })).toContain('Campañas');
    const html = await abre(mod, llena, { pausadas: '1' });
    for (const x of ['30 → 30', 'Aguanta.', 'Con el nombre de la marca', 'marcanis perros']) expect(html).toContain(x);
  }, 60_000);
  it('Búsquedas: la familia vende y se recomienda no excluir; lo excluido no sale como gasto perdido', async () => {
    const mod = await PAGINAS[3][1]();
    quien.nivel = 'view';
    const lector = await abre(mod, llena);
    expect(lector).toContain('Recomendado: no excluir');
    expect(lector).toContain('pienso natural');
    expect(lector).toContain('Con el nombre de «Marcanis»');
    expect(lector).not.toContain('1 ventas');
    expect(lector).not.toContain('pienso ya excluido');
    expect(lector).not.toContain('Dejar como está');
    quien.nivel = 'edit';
    const editor = await abre(mod, llena);
    expect(editor).toContain('Dejar como está');
    expect(editor).not.toContain('Excluir de todas formas');
    quien.nivel = 'admin';
    // Vende 1: ni siquiera administración puede anotar su exclusión.
    const admin = await abre(mod, llena);
    expect(admin).toContain('Dejar como está');
    expect(admin).not.toMatch(/Excluir de todas formas|>Excluir /);
    expect(await abre(mod, dolares)).toMatch(/>Excluir /);
    quien.nivel = 'view';
    for (const vista of ['todas', 'excluidas', 'explorar', 'listas', 'lote']) expect(await abre(mod, llena, { vista })).toContain('Búsquedas');
    expect(await abre(mod, llena, { vista: 'excluidas' })).toContain('pienso ya excluido');
  }, 60_000);
  it('Búsquedas de todas: dice dónde está el dinero y qué cuentas no tienen datos', async () => {
    const mod = await import('@/app/(dashboard)/dashboard/ads/busquedas/page');
    const html = await pinta(createElement(mod.default as never));
    expect(html).toContain('En Tienda de prueba, 1 búsqueda general suma');
    expect(html).toContain('Recomendado: no excluir');
    expect(html).toContain('Sin búsquedas descargadas');
  }, 60_000);
  it('Búsquedas de todas: cada moneda va en su grupo y tiene su propia cuenta destacada', async () => {
    const mod = await import('@/app/(dashboard)/dashboard/ads/busquedas/page');
    const html = await pinta(createElement(mod.default as never));
    for (const x of ['En Tienda de prueba, ', 'En Cuenta en dólares, ', 'Cuentas en EUR', 'Cuentas en USD']) expect(html).toContain(x);
  }, 60_000);
  it('Por qué, explicando el coste: enseña qué lo encarece, con gasto y leads, y no barras de resultados', async () => {
    const mod = await PAGINAS[1][1]();
    const html = await abre(mod, dolares, { m: 'cpl' });
    for (const x of ['Lo que más restó', 'Campaña cara', 'Cada clic cuesta más.']) expect(html).toContain(x);
    expect(html).toMatch(/gasto [^<]+ → [^<]+ · leads /);
    expect(html).not.toMatch(/· conversiones /);
  }, 60_000);
  it('Por qué, explicando el coste, no se cae si el periodo anterior tiene 0 resultados', async () => {
    expect(await abre(await PAGINAS[1][1](), estrena, { m: 'cpl' })).toContain('No se puede repartir el cambio');
    expect(await abre(await PAGINAS[1][1](), estrena)).toContain('Lectura:');
  }, 60_000);
  it('Resumen: sin comprobar no dice «hoy no hay tareas»', async () => {
    const html = await abre(await PAGINAS[0][1](), vacia);
    expect(html).toContain('Sin comprobar: no se sabe si hay algo que hacer');
    expect(html).not.toContain('Hoy no hay tareas');
  }, 60_000);
  it('Revisión: un solo formulario de cierre, detrás de los 4 pasos', async () => {
    quien.nivel = 'edit';
    const html = await abre(await PAGINAS[4][1](), llena);
    quien.nivel = 'view';
    expect(html).toContain('Se termina arriba, al completar los 4 pasos.');
  }, 60_000);
  it('Búsquedas: el lote plegado no repite las pestañas antiguas; su pantalla propia sí las tiene', async () => {
    expect(await abre(await PAGINAS[3][1](), llena, { vista: 'lote' })).not.toContain('Vistas del lote de términos');
    expect(await abre(await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/page'), llena)).toContain('Vistas del lote de términos');
  }, 60_000);
  it('decidir una familia: el servidor no excluye la que vende ni acepta a quien no administra, y deshacer reabre el lote', async () => {
    const { decidirFamiliaAction, deshacerFamiliaAction } = await import('@/lib/ads/familia-actions');
    const ver = async (id: string) => (await db.select().from(adsTermProposals).where(eq(adsTermProposals.id, id)))[0].decision;
    const estado = async () => (await db.select().from(adsTermBatches).where(eq(adsTermBatches.id, lote)))[0].status;
    quien.nivel = 'admin';
    expect(await decidirFamiliaAction(llena, [ids.vende], 'excluir')).toMatchObject({ ok: false, error: expect.stringContaining('No se excluye') });
    expect(await ver(ids.vende)).toBe('pendiente');
    quien.nivel = 'edit';
    expect((await decidirFamiliaAction(dolares, [ids.cae], 'excluir')).ok).toBe(false);
    expect(await ver(ids.cae)).toBe('pendiente');
    expect(await decidirFamiliaAction(dolares, [ids.cae], 'dejar')).toEqual({ ok: true });
    expect([await ver(ids.cae), await estado()]).toEqual(['excluida', 'cerrado']);
    expect(await deshacerFamiliaAction([ids.cae])).toEqual({ ok: true });
    expect([await ver(ids.cae), await estado()]).toEqual(['pendiente', 'abierto']);
    quien.nivel = 'admin';
    expect(await decidirFamiliaAction(dolares, [ids.cae], 'excluir')).toEqual({ ok: true });
    expect(await ver(ids.cae)).toBe('aprobada');
    // Con un lote más nuevo ya no se reabre el anterior.
    await db.update(adsTermBatches).set({ status: 'cerrado' }).where(eq(adsTermBatches.id, lote));
    const [nuevo] = await db.insert(adsTermBatches).values({ tenantId: quien.tenantId, accountId: dolares, periodFrom: addDays(hoy, -32), periodTo: addDays(hoy, -3), summary: RESUMEN }).returning();
    expect((await deshacerFamiliaAction([ids.cae])).ok).toBe(false);
    expect(await ver(ids.cae)).toBe('aprobada');
    await db.delete(adsTermBatches).where(eq(adsTermBatches.id, nuevo.id));
    quien.nivel = 'view';
  }, 60_000);
  it('Resumen: hoy es la suma de las horas de Datos, con su misma hora, y ayer sin cerrar enseña sus cifras', async () => {
    const [c] = await db.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, llena));
    const hora = { tenantId: quien.tenantId, accountId: llena, campaignId: c.id, day: hoy, impressions: 100 };
    await db.insert(adsHourlyCampaign).values([{ ...hora, hour: 0, clicks: 9, cost: '4.10', conversions: '1' }, { ...hora, hour: 1, clicks: 5, cost: '2.10', conversions: null }]);
    const ayer = and(eq(adsDailyCoverage.accountId, llena), eq(adsDailyCoverage.day, addDays(hoy, -1)));
    await db.update(adsDailyCoverage).set({ complete: false }).where(ayer);
    try {
      const { datosView } = await import('@/lib/ads/datos-views');
      const datos = (await datosView(quien.tenantId, llena, { vista: 'horas', dia: hoy } as never))!;
      const { hoyDeCuenta, hoyDeCartera } = await import('@/lib/ads/cuenta-v2-datos');
      const mio = await hoyDeCuenta(quien.tenantId, { id: llena, timeZone: null });
      const st = datos.hourly!.state;
      expect(st.ok && { gasto: st.totals.cost, clics: st.totals.clicks, resultados: st.totals.conversions }).toEqual(mio.cifras);
      expect(mio.cifras).toEqual({ gasto: 6.2, clics: 14, resultados: 1 });
      expect(datos.hourly!.lectura?.at).toBe(mio.at);
      expect(mio.at).not.toBeNull();
      expect(await hoyDeCartera(quien.tenantId, [{ id: llena, currency: 'EUR', accountType: 'tienda', timeZone: null, lecturaAt: mio.at }, { id: vacia, currency: 'EUR', accountType: null, timeZone: null, lecturaAt: null }])).toEqual([{ moneda: 'EUR', tipo: 'tienda', at: mio.at, cifras: mio.cifras }]);
      const html = await abre(await PAGINAS[0][1](), llena);
      const t = html.replace(/<[^>]+>/g, ' ').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ');
      expect(t).toContain('Hoy 6,20 € · 14 clics · 1 venta');
      expect(t).toMatch(/Ayer · 30 € · 40 clics · 1 venta · sin cerrar/);
      expect(html).toContain(`data-dias="${[-2, -1, 0].map((n) => addDays(hoy, n)).join(' ')}"`);
      expect(html).toContain(`vista=horas&amp;dia=${hoy}`);
      const horas = await abre(await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/datos/page'), llena, { vista: 'horas', dia: hoy });
      expect(horas).toContain('Suma de las horas');
      if (st.ok && st.partial) expect(horas).toMatch(/Leído a las \d\d:\d\d; horas completas hasta las \d\d:59/);
      expect(horas).not.toContain('provisional');
    } finally {
      await db.delete(adsHourlyCampaign).where(eq(adsHourlyCampaign.accountId, llena));
      await db.update(adsDailyCoverage).set({ complete: true }).where(ayer);
    }
  }, 60_000);
  it('Resumen de una cuenta nueva: el avance ocupa el sitio del veredicto hasta que hay campañas', async () => {
    const paso = (p: string) => ({ paso: p, estado: 'descargando', hecho: 1, objetivo: 14 });
    const avance = { pasos: ['campanas', 'busquedas', 'detalle', 'cambios', 'revision'].map(paso), hechos: 0, campanasListas: false, terminado: false };
    const mod = await PAGINAS[0][1]();
    try {
      descarga.avance = avance;
      const html = await abre(mod, vacia);
      expect(html).toContain('Poniendo al día la cuenta · 0 de 5');
      expect(html).not.toMatch(/Faltan días por descargar|Sin objetivo fiable|no ha podido comprobar esta cuenta|Nunca se ha hecho/);
      descarga.avance = { ...avance, campanasListas: true };
      const conCifras = await abre(mod, llena);
      expect(conCifras).toContain('Poniendo al día la cuenta');
      expect(conCifras).toContain('Sin objetivo fiable');
      descarga.avance = { ...avance, terminado: true };
      expect(await abre(mod, llena)).not.toContain('Poniendo al día');
    } finally {
      descarga.avance = null;
    }
  }, 60_000);
  it('hace un año: dos periodos con cobertura entera, 364 días antes', async () => {
    const { haceUnAno } = await import('@/lib/ads/ano-pasado-datos');
    const r = { from: addDays(hoy, 364 - 10), to: addDays(hoy, 364 - 4), prevFrom: addDays(hoy, 364 - 17), prevTo: addDays(hoy, 364 - 11) };
    const m = await haceUnAno(quien.tenantId, new Map([[llena, r], [vacia, r]]));
    expect(m.get(llena)).toEqual({ cur: { conversions: 7 }, prev: { conversions: 7 }, gapCur: 0, gapPrev: 0 });
    expect(m.get(vacia)).toMatchObject({ gapCur: 7, gapPrev: 7 });
  }, 60_000);
  it('Resumen: una vista antigua lleva a su sitio', async () => {
    const mod = await PAGINAS[0][1]();
    await expect((mod.default as Pagina)({ params: Promise.resolve({ accountId: llena }), searchParams: Promise.resolve({ vista: 'revision' }) })).rejects.toThrow(/REDIRECT .*\/revision/);
  });
});
