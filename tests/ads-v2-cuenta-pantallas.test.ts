// Ads v2 · las pantallas de cuenta y Búsquedas, pintadas contra la base de datos de pruebas con una cuenta propia (se borra
// al terminar): las consultas nuevas funcionan, un lector no ve los botones de decidir y sin datos no sale ningún cero falso.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsDailyCampaign, adsDailyCoverage, adsTermBatches, adsTermDaily, adsTermProposals, adsTerms, clients, tenants, users } from '@/lib/db/schema';
import { addDays, zonedParts } from '@/lib/ads/rules';

const quien = vi.hoisted(() => ({ tenantId: '', id: 0, nivel: 'view' as 'view' | 'edit' | 'admin' }));
vi.mock('@/lib/auth/permissions', async (original) => {
  const orden = ['view', 'edit', 'admin', 'users'];
  const puede = (p: string) => orden.indexOf(p) <= orden.indexOf(quien.nivel);
  return { ...(await original<object>()), requirePagePermission: async () => ({ id: quien.id, tenantId: quien.tenantId, name: 'Prueba' }), checkPermission: async (p: string) => ({ ok: puede(p) }) };
});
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
  const cuenta = async (customerId: string, name: string, accountType: 'tienda' | null, clientId: string | null) => (await db.insert(adsAccounts).values({ tenantId: t.id, clientId, customerId, name, tracked: true, currency: 'EUR', accountType }).returning())[0].id;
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
  await db.insert(adsTermProposals).values([
    { ...p, motive: 'gratis', text: 'casera', termNorms: ['casera con diarrea'], cost: '0.39', clicks: 11, evidence: { reason: 'busca algo gratis o casero («casera»)' } },
    { ...p, motive: 'no_ofrece', text: '100%_gratis', termNorms: ['100%_gratis'], cost: '1', clicks: 3, evidence: { reason: '«100%_gratis» está en la lista de lo que no ofrece' } }
  ]);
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
    expect(await abre(mod, llena)).toContain('Excluir de todas formas');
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
  it('Resumen: una vista antigua lleva a su sitio', async () => {
    const mod = await PAGINAS[0][1]();
    await expect((mod.default as Pagina)({ params: Promise.resolve({ accountId: llena }), searchParams: Promise.resolve({ vista: 'revision' }) })).rejects.toThrow(/REDIRECT .*\/revision/);
  });
});
