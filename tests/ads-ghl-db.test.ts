// ADS-17-GHL (17 dic 2026): GoHighLevel multiformulario con la base de datos real del contenedor (dos cuentas de prueba
// sintéticas que se borran al terminar). `fetch` se sustituye por uno falso: si algo intentara salir a otra dirección, la
// prueba falla; ninguna petición sale de verdad. Cubre: conexión con varios formularios paginados, vista sin secretos,
// aislamiento entre cuentas y clientes, guardado con pertenencia y versión, descarga que no pisa el reparto, sumidero que
// filtra Ads sin perder leads del núcleo, idempotencia, rotación de token, formularios huérfanos y desconexión.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsLeadClients, adsLeadLinks, adsLeadSettings, clientConnections, clientLeads, clients, tenants } from '@/lib/db/schema';
import { connectGoHighLevel, deleteConnection, ghlFormRouting, syncClientLeads } from '@/lib/core/connections';
import { registerLeadSink } from '@/lib/core/capabilities';
import { adsLeadSink } from '@/lib/ads/lead-store';
import { AdsGhlError, adsGhlIngest, getAdsGhlView, refreshAdsGhlForms, saveAdsGhlMappings, simulateAdsGhl } from '@/lib/ads/ghl/store';

const SLUG_A = 'prueba-ads-ghl-a';
const SLUG_B = 'prueba-ads-ghl-b';
const LOCATION = 'LOCSINTETICO01';
const TOKEN = 'token-sintetico-de-prueba-0001';
const GHL_HOST = 'https://services.leadconnectorhq.com';

// --- GoHighLevel falso ------------------------------------------------------------------------------------------------
let ghlForms: { id: string; name: string }[] = [];
let ghlSubs: unknown[] = [];
const calls: string[] = [];
function fakeFetch(input: unknown): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  calls.push(url);
  if (!url.startsWith(`${GHL_HOST}/`)) throw new Error(`Petición inesperada fuera de GoHighLevel: ${url}`);
  const u = new URL(url);
  const json = (b: unknown) => Promise.resolve(new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } }));
  if (u.pathname === '/forms/') {
    const skip = Number(u.searchParams.get('skip') ?? 0);
    const limit = Number(u.searchParams.get('limit') ?? 50);
    return json({ forms: ghlForms.slice(skip, skip + limit), total: ghlForms.length });
  }
  if (u.pathname === '/forms/submissions') return json({ submissions: ghlSubs, meta: { nextPage: null } });
  return Promise.resolve(new Response('{}', { status: 404 }));
}

const sub = (id: string, formId: string | null, extra: Record<string, unknown> = {}) => ({
  id,
  ...(formId ? { formId } : {}),
  contactId: `contacto-${id}`,
  name: 'Persona Sintética',
  email: 'sintetica@correo.test',
  createdAt: new Date(Date.now() - 3_600_000).toISOString(),
  others: { kj_consent: 'granted', eventData: { source: 'Paid Search', url_params: { utm_source: 'google', utm_medium: 'cpc' }, page: { url: 'https://web.ejemplo/landing' } }, ...extra }
});

describe('GoHighLevel multiformulario en Ads (base de datos)', () => {
  let tA = '';
  let tB = '';
  let cA = '';
  let cA2 = '';
  let cB = '';
  let acc1 = '';
  let accOther = '';
  let accB = '';

  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG_A));
    await db.delete(tenants).where(eq(tenants.slug, SLUG_B));
  };

  beforeAll(async () => {
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    await cleanup();
    tA = (await db.insert(tenants).values({ name: 'Prueba Ads GHL A', slug: SLUG_A }).returning())[0].id;
    tB = (await db.insert(tenants).values({ name: 'Prueba Ads GHL B', slug: SLUG_B }).returning())[0].id;
    cA = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente GHL A' }).returning())[0].id;
    cA2 = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente GHL A2' }).returning())[0].id;
    cB = (await db.insert(clients).values({ tenantId: tB, name: 'Cliente GHL B' }).returning())[0].id;
    acc1 = (await db.insert(adsAccounts).values({ tenantId: tA, customerId: '9000000001', name: 'Cuenta A', clientId: cA }).returning())[0].id;
    accOther = (await db.insert(adsAccounts).values({ tenantId: tA, customerId: '9000000002', name: 'Cuenta de otro cliente', clientId: cA2 }).returning())[0].id;
    accB = (await db.insert(adsAccounts).values({ tenantId: tB, customerId: '9000000003', name: 'Cuenta B', clientId: cB }).returning())[0].id;
    await db.insert(adsCampaigns).values([
      { tenantId: tA, accountId: acc1, nativeId: '7710001', name: 'Baños' },
      { tenantId: tA, accountId: acc1, nativeId: '7710002', name: 'Cocinas' },
      { tenantId: tA, accountId: accOther, nativeId: '7720001', name: 'Ajena' },
      { tenantId: tB, accountId: accB, nativeId: '7730001', name: 'Otra cuenta' }
    ]);
    await db.insert(adsLeadSettings).values({ tenantId: tA, legalDone: true });
    await db.insert(adsLeadClients).values({ tenantId: tA, clientId: cA, authorized: true, sensitive: false });
    registerLeadSink('ads', adsLeadSink);
    ghlForms = Array.from({ length: 60 }, (_, i) => ({ id: `ghlform${i}`, name: `Formulario ${i}` }));
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await cleanup();
  });

  it('sin conexión: «desconectado», el sumidero sigue como antes y no se puede guardar', async () => {
    const v = await getAdsGhlView(tA, cA);
    expect(v.state).toBe('desconectado');
    expect(v.forms).toEqual([]);
    expect((await adsGhlIngest(tA, cA)).cfg.mode).toBe('todos');
    await expect(saveAdsGhlMappings(tA, cA, [], 0, 'prueba')).rejects.toBeInstanceOf(AdsGhlError);
  });

  it('conectar lista todos los formularios paginados; la vista no lleva token ni subcuenta', async () => {
    const r = await connectGoHighLevel(tA, cA, { locationId: LOCATION, token: TOKEN }, 'prueba');
    expect(r.forms).toBe(60);
    expect(calls.filter((c) => c.includes('/forms/?')).length).toBe(2);
    const v = await getAdsGhlView(tA, cA);
    expect(v.state).toBe('sin_configurar');
    expect(v.forms).toHaveLength(60);
    expect(v.accounts.map((a) => a.id)).toEqual([acc1]);
    expect(v.campaigns.map((c) => c.nativeId).sort()).toEqual(['7710001', '7710002']);
    const out = JSON.stringify(v);
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain(LOCATION);
  });

  it('aislamiento: otra cuenta no ve ni toca el cliente; otro cliente de la misma cuenta no ve su conexión', async () => {
    await expect(getAdsGhlView(tB, cA)).rejects.toMatchObject({ userMessage: 'Cliente no encontrado.' });
    await expect(saveAdsGhlMappings(tB, cA, [{ formId: 'ghlform0' }], 0, 'intruso')).rejects.toBeInstanceOf(AdsGhlError);
    expect((await getAdsGhlView(tA, cA2)).state).toBe('desconectado');
    await expect(getAdsGhlView(tA, 'no-es-uuid')).rejects.toBeInstanceOf(AdsGhlError);
  });

  it('guardar comprueba pertenencia (formulario, cuenta y campaña) en el servidor', async () => {
    const bad = async (m: unknown) => {
      try {
        await saveAdsGhlMappings(tA, cA, m, 0, 'prueba');
        return null;
      } catch (e) {
        return e as AdsGhlError;
      }
    };
    expect((await bad([{ formId: 'inventado' }]))?.errors[0]?.formId).toBe('inventado');
    expect((await bad([{ formId: 'ghlform0', accountId: accOther }]))?.userMessage).toMatch(/no está vinculada/);
    expect((await bad([{ formId: 'ghlform0', accountId: accB }]))?.userMessage).toMatch(/no está vinculada/);
    expect((await bad([{ formId: 'ghlform0', accountId: acc1, campaignNativeId: '7720001' }]))?.userMessage).toMatch(/no es de la cuenta/);
    expect((await ghlFormRouting(tA, cA, 'ads'))?.version).toBe(0);
  });

  it('guarda con versión y no pisa un cambio ajeno', async () => {
    const r = await saveAdsGhlMappings(tA, cA, [{ formId: 'ghlform0', accountId: acc1, campaignNativeId: '7710001' }, { formId: 'ghlform1', accountId: acc1 }], 0, 'Ana');
    expect(r).toEqual({ version: 1, mapped: 2 });
    await expect(saveAdsGhlMappings(tA, cA, [], 0, 'Luis')).rejects.toMatchObject({ userMessage: expect.stringMatching(/recarga/) });
    const v = await getAdsGhlView(tA, cA);
    expect(v.state).toBe('configurado');
    expect(v.version).toBe(1);
    expect(v.updatedBy).toBe('Ana');
    expect(v.forms.filter((f) => f.mapped).map((f) => f.id)).toEqual(['ghlform0', 'ghlform1']);
  });

  it('alta contextual con filtro desde la primera lectura y sin sustituir la conexión de otro servicio', async () => {
    const create = (id:string) => connectGoHighLevel(tA,cA2,{locationId:LOCATION,token:TOKEN},'prueba',{
      consumer:'ads',routes:{[id]:{a:accOther,c:null}}
    });
    await expect(create('desconocido')).rejects.toThrow();
    expect((await getAdsGhlView(tA,cA2)).state).toBe('desconectado');
    await create('ghlform0');
    await expect(create('ghlform1')).rejects.toThrow();
    const view = await getAdsGhlView(tA,cA2);
    expect(view.version).toBe(1);
    expect(view.forms.filter(f=>f.mapped).map(f=>[f.id,f.accountId])).toEqual([['ghlform0',accOther]]);
    await deleteConnection(tA,cA2,'gohighlevel');
  });

  it('la descarga guarda TODOS los envíos en el núcleo, Ads solo los asignados, y no pisa el reparto', async () => {
    ghlSubs = [
      sub('s-asig-pago', 'ghlform0', { gclid: 'Cj0KCQ_sintetico1' }),
      sub('s-asig-org', 'ghlform1'),
      sub('s-no-asig', 'ghlform5', { gclid: 'Cj0KCQ_sintetico2' }),
      sub('s-sin-form', null)
    ];
    (ghlSubs[1] as { others: Record<string, unknown> }).others = { eventData: { source: 'Organic Search' } };
    await syncClientLeads(tA, cA);
    const core = await db.select().from(clientLeads).where(eq(clientLeads.clientId, cA));
    expect(core.map((l) => l.externalId).sort()).toEqual(['s-asig-org', 's-asig-pago', 's-no-asig', 's-sin-form']);
    const links = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.clientId, cA));
    const byExt = new Map(core.map((l) => [l.id, l.externalId]));
    expect(links.map((l) => byExt.get(l.leadId)).sort()).toEqual(['s-asig-org', 's-asig-pago']);
    const paid = links.find((l) => byExt.get(l.leadId) === 's-asig-pago');
    expect(paid).toMatchObject({ accountId: acc1, campaignNativeId: '7710001', campaignBy: 'form', gclid: 'Cj0KCQ_sintetico1' });
    const org = links.find((l) => byExt.get(l.leadId) === 's-asig-org');
    expect(org).toMatchObject({ accountId: acc1, campaignNativeId: null, campaignBy: null });
    // Ningún dato del contacto llega a la base.
    expect(JSON.stringify(core)).not.toMatch(/sintetica@correo|Persona Sintética|contacto-s-/);
    // El reparto sigue intacto tras la descarga (la lista de formularios se fusiona).
    expect((await ghlFormRouting(tA, cA, 'ads'))?.version).toBe(1);
  });

  it('idempotente: repetir la descarga no duplica nada', async () => {
    await syncClientLeads(tA, cA);
    expect(await db.select().from(clientLeads).where(eq(clientLeads.clientId, cA))).toHaveLength(4);
    expect(await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.clientId, cA))).toHaveLength(2);
  });

  it('el simulador no escribe nada ni llama a GoHighLevel, y acepta un reparto propuesto', async () => {
    const before = calls.length;
    const linksBefore = (await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.tenantId, tA))).length;
    const r = await simulateAdsGhl(tA, cA);
    expect(r.mode).toBe('guardado');
    expect(r.totals.ingested).toBeGreaterThan(0);
    const p = await simulateAdsGhl(tA, cA, { proposed: [{ formId: 'ghlform2', accountId: acc1 }] });
    expect(p.mode).toBe('propuesto');
    expect(p.rows.filter((x) => x.decision.ingest && !x.duplicate).every((x) => x.formId === 'ghlform2')).toBe(true);
    await expect(simulateAdsGhl(tA, cA, { proposed: [{ formId: 'ghlform2', accountId: accB }] })).rejects.toBeInstanceOf(AdsGhlError);
    await expect(simulateAdsGhl(tA, cA, { submissions: Array.from({ length: 201 }, () => ({})) })).rejects.toBeInstanceOf(AdsGhlError);
    expect(calls.length).toBe(before);
    expect((await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.tenantId, tA))).length).toBe(linksBefore);
    expect((await ghlFormRouting(tA, cA, 'ads'))?.version).toBe(1);
  });

  it('un formulario que desaparece de GoHighLevel queda como huérfano y sigue asignado', async () => {
    ghlForms = ghlForms.filter((f) => f.id !== 'ghlform1');
    expect((await refreshAdsGhlForms(tA, cA)).forms).toBe(59);
    const v = await getAdsGhlView(tA, cA);
    expect(v.orphanMappings.map((m) => m.formId)).toEqual(['ghlform1']);
    // Se puede volver a guardar con el huérfano dentro (estaba asignado), pero no añadir uno que nunca existió.
    expect((await saveAdsGhlMappings(tA, cA, [{ formId: 'ghlform0', accountId: acc1 }, { formId: 'ghlform1', accountId: acc1 }], 1, 'Ana')).version).toBe(2);
  });

  it('rotar el token de la misma subcuenta conserva el reparto; cambiar de subcuenta lo descarta', async () => {
    await connectGoHighLevel(tA, cA, { locationId: LOCATION, token: 'token-sintetico-rotado-0002' }, 'prueba');
    expect((await ghlFormRouting(tA, cA, 'ads'))?.version).toBe(2);
    await connectGoHighLevel(tA, cA, { locationId: 'LOCSINTETICO02', token: 'token-sintetico-otra-0003' }, 'prueba');
    expect((await ghlFormRouting(tA, cA, 'ads'))?.version).toBe(0);
    expect((await getAdsGhlView(tA, cA)).state).toBe('sin_configurar');
  });

  it('desconectar borra el reparto con la conexión; los leads del núcleo y de Ads se quedan', async () => {
    await deleteConnection(tA, cA, 'gohighlevel');
    expect(await db.select().from(clientConnections).where(and(eq(clientConnections.tenantId, tA), eq(clientConnections.clientId, cA)))).toHaveLength(0);
    expect((await getAdsGhlView(tA, cA)).state).toBe('desconectado');
    expect(await ghlFormRouting(tA, cA, 'ads')).toBeNull();
    expect((await adsGhlIngest(tA, cA)).cfg.mode).toBe('todos');
    expect(await db.select().from(clientLeads).where(eq(clientLeads.clientId, cA))).toHaveLength(4);
    expect(await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.clientId, cA))).toHaveLength(2);
    await expect(refreshAdsGhlForms(tA, cA)).rejects.toBeInstanceOf(AdsGhlError);
  });

  it('todas las peticiones fueron a GoHighLevel falso y de solo lectura', () => {
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.startsWith(`${GHL_HOST}/forms/`))).toBe(true);
  });
});
