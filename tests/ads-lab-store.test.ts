// ADS-17-LAB (17 dic 2026) · laboratorio de Google Ads, parte de servidor (tenant de prueba propio que se borra al terminar;
// cuentas simuladas y sin seguimiento; sin llamadas a Google; datos sintéticos):
//  - Almacén en `ads_plan_data` con tipos «lab_*»: no pisa los tipos de la planificación, separa por cliente y aguanta
//    escrituras a la vez (bloqueo de fila).
//  - Aislamiento: otro tenant no ve ni escribe la cuenta; al enlazar la cuenta a otro cliente, lo anterior no se enseña.
//  - API para la interfaz: informe de subastas, experimentos (ciclo completo), simulación, vista previa y rentabilidad.
//  - Fuente: cada acción comprueba el permiso (view / edit), nada habla con Google, todo por «@/…» y server-only.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsPlanData, clients, tenants } from '@/lib/db/schema';
import { AdsLabError } from '@/lib/ads/lab/errors';
import {
  cancelLabExperimentFor,
  createLabExperimentFor,
  finishLabExperimentFor,
  importAuctionReport,
  labAuctionImport,
  labPayloadFor,
  labView,
  LAB_STORE_LIMITS,
  recordLabArmsFor,
  recordLabWeekFor,
  saveServiceEconomicsFor,
  simulateLabExperimentFor,
  startLabExperimentFor,
  updateLabExperimentDraft
} from '@/lib/ads/lab/service';
import { LAB_KINDS, labClientKey } from '@/lib/ads/lab/store';

const SLUG = 'prueba-ads-lab-17';
const SLUG2 = 'prueba-ads-lab-17-otro';
const NOW = new Date('2026-12-17T10:00:00Z');
const LATER = new Date('2027-03-01T10:00:00Z');

const ES = [
  'Semana;Dominio de la URL visible;Cuota de impresiones;Porcentaje de coincidencia;Tasa de posición superior',
  '01/12/2026;Tú;55,00 %;--;--',
  '01/12/2026;rival-uno.es;20,00 %;30,00 %;40,00 %',
  '08/12/2026;Tú;40,00 %;--;--',
  '08/12/2026;rival-uno.es;35,00 %;45,00 %;60,00 %'
].join('\n');
const EN = ['Display URL domain,Impression share,Overlap rate', 'You,50%,--', 'rival-uno.es,30%,40%'].join('\n');
const VARIANT = { headlines: ['Fontanero urgente', 'Llega en 30 minutos', 'Presupuesto gratis'], descriptions: ['Fontaneros en toda la ciudad.', 'Llama y te damos precio cerrado.'], finalUrl: 'https://ejemplo.es/' };

let tid = '';
let tid2 = '';
let accId = '';
let accId2 = '';
let clientX = '';
let clientY = '';

const rejects = async (p: Promise<unknown>, re: RegExp) => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AdsLabError);
    expect((e as AdsLabError).userMessage).toMatch(re);
    return;
  }
  throw new Error('No lanzó');
};

describe('laboratorio · servidor y aislamiento', () => {
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
    await db.delete(tenants).where(eq(tenants.slug, SLUG2));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba laboratorio Ads', slug: SLUG }).returning();
    const [t2] = await db.insert(tenants).values({ name: 'Prueba laboratorio Ads (otro)', slug: SLUG2 }).returning();
    tid = t.id;
    tid2 = t2.id;
    const [cx] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente X de prueba' }).returning();
    const [cy] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente Y de prueba' }).returning();
    clientX = cx.id;
    clientY = cy.id;
    const [acc] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9990017101', name: 'Lab', currency: 'EUR', timeZone: 'UTC', status: 'ENABLED', simulated: true, tracked: false, clientId: clientX }).returning();
    const [acc2] = await db.insert(adsAccounts).values({ tenantId: tid2, customerId: '9990017102', name: 'Lab otro', currency: 'EUR', timeZone: 'UTC', status: 'ENABLED', simulated: true, tracked: false }).returning();
    accId = acc.id;
    accId2 = acc2.id;
    await db.insert(adsCampaigns).values([
      { tenantId: tid, accountId: accId, nativeId: '111', name: 'Marca', channelType: 'SEARCH', status: 'ENABLED' },
      { tenantId: tid, accountId: accId, nativeId: '222', name: 'Genérica', channelType: 'SEARCH', status: 'ENABLED' },
      { tenantId: tid2, accountId: accId2, nativeId: '333', name: 'Ajena', channelType: 'SEARCH', status: 'ENABLED' }
    ]);
    // Un dato de la planificación que el laboratorio no debe tocar.
    await db.insert(adsPlanData).values({ tenantId: tid, accountId: accId, kind: 'anuncios', ok: true, data: [{ adGroupNativeId: '1' }] });
  });
  afterAll(cleanup);

  it('vista vacía con las campañas de la cuenta (solo las suyas)', async () => {
    const v = await labView(tid, accId, NOW);
    expect(v.today).toBe('2026-12-17');
    expect(v.simulated).toBe(true);
    expect(v.auctions.latest).toBeNull();
    expect(v.experiments).toEqual([]);
    expect(v.services).toEqual({ set: null, analysis: null });
    expect(v.campaigns.map((c) => c.nativeId).sort()).toEqual(['111', '222']);
  });

  it('otro tenant no ve ni escribe la cuenta; ids raros se rechazan', async () => {
    await rejects(labView(tid2, accId, NOW), /no existe/);
    await rejects(importAuctionReport(tid2, 1, accId, { text: EN }, NOW), /no existe/);
    // Datos válidos en todo lo demás: el único motivo de rechazo es la cuenta ajena (la validación va aparte, abajo).
    const valid = { kind: 'semanas_alternas', title: 'Apagar marca', startsOn: '2026-12-21', campaignIds: ['111'] } as const;
    await rejects(createLabExperimentFor(tid2, 1, accId, { ...valid }, NOW), /no existe/);
    // Ni con la campaña de su propia cuenta (333) llega a la nuestra.
    await rejects(createLabExperimentFor(tid2, 1, accId, { ...valid, campaignIds: ['333'] }, NOW), /no existe/);
    await rejects(saveServiceEconomicsFor(tid2, 1, accId, { services: [] }, NOW), /no existe/);
    await rejects(labView(tid, "x' OR 1=1 --", NOW), /Cuenta no válida/);
    // La campaña de otra cuenta no se acepta en esta.
    await rejects(createLabExperimentFor(tid, 1, accId, { ...valid, campaignIds: ['333'] }, NOW), /no es de esta cuenta/);
    const rows = await db.select().from(adsPlanData).where(eq(adsPlanData.accountId, accId));
    expect(rows.every((r) => r.tenantId === tid)).toBe(true);
    // Nada de lo rechazado dejó experimentos ni filas en el otro tenant.
    expect((await labView(tid, accId, NOW)).experiments).toEqual([]);
    expect(await db.select().from(adsPlanData).where(eq(adsPlanData.tenantId, tid2))).toEqual([]);
  });

  it('validación del borrador en la cuenta propia, por separado: título corto o vacío se rechaza y no guarda nada', async () => {
    const base = { kind: 'semanas_alternas', startsOn: '2026-12-21', campaignIds: ['111'] } as const;
    for (const title of ['X', '', '  ab  ', null, 42]) await rejects(createLabExperimentFor(tid, 1, accId, { ...base, title }, NOW), /título/);
    expect((await labView(tid, accId, NOW)).experiments).toEqual([]);
  });

  it('T19: importa, analiza, guarda la más reciente primero y abre una concreta por campaña', async () => {
    await rejects(importAuctionReport(tid, 1, accId, { text: 'a,b\n1,2' }, NOW), /dominio/);
    await rejects(importAuctionReport(tid, 1, accId, { text: 42 }, NOW), /Pega o sube/);
    const first = await importAuctionReport(tid, 1, accId, { text: ES, scope: 'general', label: '  Diciembre  ' }, NOW);
    expect(first.label).toBe('Diciembre');
    expect(first.locale).toBe('es');
    expect(first.analysis.signals.map((s) => s.key)).toEqual(expect.arrayContaining(['cuota_propia_baja', 'competidor_crece', 'te_supera']));
    const second = await importAuctionReport(tid, 1, accId, { text: EN, scope: 'marca' }, NOW);
    expect(second.analysis.signals.map((s) => s.key)).toContain('pujan_marca');
    const v = await labView(tid, accId, NOW);
    expect(v.auctions.history.map((h) => h.id)).toEqual([second.id, first.id]);
    expect(v.auctions.latest!.id).toBe(second.id);
    const again = await labAuctionImport(tid, accId, first.id);
    expect(again.analysis.comparedWith).toBe('periodos');
    await rejects(labAuctionImport(tid, accId, first.id, 'No existe'), /no está en el informe/);
    await rejects(labAuctionImport(tid2, accId, first.id), /no existe/);
    // Nada personal hacia el navegador: ni quién importó.
    expect(JSON.stringify(v)).not.toMatch(/importedBy|createdBy|updatedBy/);
  });

  it(`T19: se guardan las ${LAB_STORE_LIMITS.auctionImports} últimas importaciones`, async () => {
    for (let i = 0; i < LAB_STORE_LIMITS.auctionImports; i++) await importAuctionReport(tid, 1, accId, { text: EN, label: `n${i}` }, NOW);
    const v = await labView(tid, accId, NOW);
    expect(v.auctions.history).toHaveLength(LAB_STORE_LIMITS.auctionImports);
    expect(v.auctions.history[0].label).toBe(`n${LAB_STORE_LIMITS.auctionImports - 1}`);
  });

  it('T48: ciclo completo por la API (borrador, editar, empezar, apuntar, no editar empezado, cerrar)', async () => {
    const created = await createLabExperimentFor(tid, 1, accId, { kind: 'semanas_alternas', title: 'Apagar marca', startsOn: '2026-12-21', campaignIds: ['111'], weeks: 4, subject: 'marca', firstOn: true }, NOW);
    expect(created.status).toBe('borrador');
    expect(created.campaignNames).toEqual(['Marca']);
    expect(created.calendar).toHaveLength(4);
    expect(created).not.toHaveProperty('createdBy');
    const edited = await updateLabExperimentDraft(tid, accId, created.id, { kind: 'semanas_alternas', title: 'Apagar marca (editado)', startsOn: '2026-12-21', campaignIds: ['111'], weeks: 4, subject: 'marca', firstOn: true }, NOW);
    expect(edited.title).toBe('Apagar marca (editado)');
    expect(edited.createdAt).toBe(created.createdAt);
    const started = await startLabExperimentFor(tid, accId, created.id, NOW);
    expect(started.status).toBe('en_curso');
    await rejects(updateLabExperimentDraft(tid, accId, created.id, { kind: 'semanas_alternas', title: 'Otro', startsOn: '2026-12-21', campaignIds: ['111'] }, NOW), /Solo se edita un borrador/);
    await rejects(recordLabWeekFor(tid, accId, created.id, { weekStart: '2026-12-21', leads: 30 }, NOW), /aún no ha terminado/);
    const leads = [31, 20, 30, 21];
    let last = started;
    for (let i = 0; i < started.weeks.length; i++) last = await recordLabWeekFor(tid, accId, created.id, { weekStart: started.weeks[i].weekStart, leads: leads[i] }, LATER);
    expect(last.evaluationNow.verdict).not.toBe('esperar');
    const done = await finishLabExperimentFor(tid, accId, created.id, LATER);
    expect(done.status).toBe('terminado');
    expect(done.evaluationNow).toEqual(done.evaluation);
    await rejects(cancelLabExperimentFor(tid, accId, created.id, 'tarde', LATER), /ya está cerrado/);
    await rejects(startLabExperimentFor(tid2, accId, created.id, NOW), /no existe/);
    await rejects(startLabExperimentFor(tid, accId, '00000000-0000-4000-8000-000000000000', NOW), /no existe/);
  });

  it('T42 y T50: cifras por brazo, simulación sin guardar y vista previa con la cuenta (nunca enviable)', async () => {
    const ads = await createLabExperimentFor(tid, 1, accId, { kind: 'anuncios', title: 'Anuncio con precio', startsOn: '2026-12-21', campaignIds: ['222'], adGroupId: '555', baseline: 1, impressionsPerWeek: 20000, variant: VARIANT }, NOW);
    const payload = await labPayloadFor(tid, accId, ads.id);
    expect(payload!.sendable).toBe(false);
    expect(JSON.stringify(payload)).toContain('customers/9990017101/adGroups/555');
    await rejects(labPayloadFor(tid2, accId, ads.id), /no existe/);
    const before = await db.select().from(adsPlanData).where(and(eq(adsPlanData.accountId, accId), eq(adsPlanData.kind, LAB_KINDS.experiments)));
    const sim = await simulateLabExperimentFor(tid, accId, ads.id, { runs: 40 });
    expect(sim.runs).toBe(40);
    const after = await db.select().from(adsPlanData).where(and(eq(adsPlanData.accountId, accId), eq(adsPlanData.kind, LAB_KINDS.experiments)));
    expect(after[0].syncedAt.getTime()).toBe(before[0].syncedAt.getTime());
    await rejects(recordLabArmsFor(tid, accId, ads.id, { control: { impressions: 1, clicks: 0, conversions: 0, cost: 0 }, test: { impressions: 1, clicks: 0, conversions: 0, cost: 0 } }, NOW), /en curso/);
    await startLabExperimentFor(tid, accId, ads.id, NOW);
    const recorded = await recordLabArmsFor(tid, accId, ads.id, { control: { impressions: '10.000', clicks: 500, conversions: '50', cost: '400,50' }, test: { impressions: 10000, clicks: 600, conversions: 120, cost: 420 } }, NOW);
    expect(recorded.arms!.control.cost).toBe(400.5);
    expect(recorded.evaluationNow.verdict).toBe('esperar');
    const nat = await createLabExperimentFor(tid, 1, accId, { kind: 'nativo', title: 'Probar CPA objetivo', startsOn: '2026-12-21', campaignIds: ['222'], nativeType: 'puja', baseline: 300, split: 50 }, NOW);
    const np = await labPayloadFor(tid, accId, nat.id);
    expect(np!.steps).toHaveLength(3);
    const cancelled = await cancelLabExperimentFor(tid, accId, nat.id, 'el cliente prefiere esperar', NOW);
    expect(cancelled.status).toBe('cancelado');
  });

  it('escrituras a la vez no se pisan (bloqueo de fila)', async () => {
    const before = (await labView(tid, accId, NOW)).experiments.length;
    await Promise.all(Array.from({ length: 5 }, (_, i) => createLabExperimentFor(tid, 1, accId, { kind: 'semanas_alternas', title: `Paralelo ${i}`, startsOn: '2026-12-21', campaignIds: ['111'] }, NOW)));
    const v = await labView(tid, accId, NOW);
    expect(v.experiments.length).toBe(before + 5);
  });

  it('T26: guarda la tabla, analiza, rechaza lo inválido sin tocar lo guardado', async () => {
    const saved = await saveServiceEconomicsFor(tid, 1, accId, { reservePct: '30', services: [{ name: 'Reforma', ticket: '1.000', marginPct: 40, closePct: 25, leadsMonth: 20, spendMonth: 1000, campaignIds: ['222'] }] }, NOW);
    expect(saved.analysis!.services[0]).toMatchObject({ valuePerLead: 100, targetCpl: 70, verdict: 'rentable' });
    expect(saved.set).not.toHaveProperty('updatedBy');
    await rejects(saveServiceEconomicsFor(tid, 1, accId, { services: [{ name: 'Mal', ticket: 1, marginPct: 500, closePct: 1 }] }, NOW), /fuera de rango/);
    await rejects(saveServiceEconomicsFor(tid, 1, accId, { services: [{ name: 'Ajena', ticket: 1, marginPct: 1, closePct: 1, campaignIds: ['333'] }] }, NOW), /no es de esta cuenta/);
    const v = await labView(tid, accId, NOW);
    expect(v.services.set!.services.map((s) => s.name)).toEqual(['Reforma']);
  });

  it('aislamiento por cliente: al enlazar la cuenta a otro cliente no se enseña lo anterior, y vuelve al deshacerlo', async () => {
    await db.update(adsAccounts).set({ clientId: clientY }).where(eq(adsAccounts.id, accId));
    const other = await labView(tid, accId, NOW);
    expect(other.auctions.latest).toBeNull();
    expect(other.experiments).toEqual([]);
    expect(other.services.set).toBeNull();
    await saveServiceEconomicsFor(tid, 1, accId, { services: [{ name: 'Servicio de Y', ticket: 10, marginPct: 10, closePct: 10 }] }, NOW);
    await db.update(adsAccounts).set({ clientId: clientX }).where(eq(adsAccounts.id, accId));
    const back = await labView(tid, accId, NOW);
    expect(back.services.set!.services.map((s) => s.name)).toEqual(['Reforma']);
    expect(back.experiments.length).toBeGreaterThan(0);
    const [row] = await db.select().from(adsPlanData).where(and(eq(adsPlanData.accountId, accId), eq(adsPlanData.kind, LAB_KINDS.services)));
    expect(Object.keys((row.data as { byClient: Record<string, unknown> }).byClient).sort()).toEqual([labClientKey(clientX), labClientKey(clientY)].sort());
  });

  it('no pisa los datos de la planificación de la misma cuenta', async () => {
    const [plan] = await db.select().from(adsPlanData).where(and(eq(adsPlanData.accountId, accId), eq(adsPlanData.kind, 'anuncios')));
    expect(plan.data).toEqual([{ adGroupNativeId: '1' }]);
    const kinds = (await db.select({ kind: adsPlanData.kind }).from(adsPlanData).where(eq(adsPlanData.accountId, accId))).map((r) => r.kind).sort();
    expect(kinds).toEqual(['anuncios', 'lab_experimentos', 'lab_rentabilidad', 'lab_subastas']);
    // El otro tenant no tiene ninguna fila del laboratorio.
    expect(await db.select().from(adsPlanData).where(eq(adsPlanData.tenantId, tid2))).toEqual([]);
  });
});

describe('laboratorio · fuente', () => {
  const ROOT = process.cwd();
  const DIR = join(ROOT, 'lib', 'ads', 'lab');
  const files = readdirSync(DIR).filter((f) => f.endsWith('.ts'));
  const src = (f: string) => readFileSync(join(DIR, f), 'utf8');

  it('cada acción comprueba el permiso: leer, simular y ver la vista previa con «view»; el resto con «edit»', () => {
    const actions = src('actions.ts').replace(/\r\n/g, '\n');
    expect(actions.startsWith("'use server';")).toBe(true);
    const blocks = actions.split(/(?=export async function )/).slice(1);
    expect(blocks.length).toBeGreaterThanOrEqual(13);
    const VIEW = new Set(['getAdsLabViewAction', 'getAdsAuctionImportAction', 'simulateAdsLabExperimentAction', 'getAdsLabPayloadAction']);
    for (const b of blocks) {
      const name = /export async function (\w+)/.exec(b)![1];
      const perms = [...b.matchAll(/requirePermission\('(\w+)'\)/g)].map((m) => m[1]);
      expect(perms, name).toEqual([VIEW.has(name) ? 'view' : 'edit']);
    }
    expect(actions).not.toMatch(/^export (type|const|\{)/m);
  });

  it('nada habla con Google ni escribe en Google Ads; importaciones por «@/…»; servidor con server-only', () => {
    for (const f of files) {
      const s = src(f);
      expect(s, f).not.toMatch(/googleapis|fetch\(|runQuery|executeConfirmed|createWritePlan|lib\/ads\/(client|writes|write-actions|settings|oauth)'/);
      expect([...s.matchAll(/from '(\.[^']*)'/g)], f).toEqual([]);
    }
    for (const f of ['store.ts', 'service.ts']) expect(src(f).startsWith("import 'server-only';"), f).toBe(true);
    for (const f of ['auctions.ts', 'experiments.ts', 'service-economics.ts', 'stats.ts', 'errors.ts', 'index.ts']) expect(src(f), f).not.toMatch(/server-only|@\/lib\/db/);
  });
});
