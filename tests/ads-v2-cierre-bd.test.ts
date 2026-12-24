// Google Ads v2 · cierre de ayer y estado cada 3 horas con base de datos (24 dic 2026), en modo simulado y con el reloj fijo.
// La fecha es futura a propósito: el planificador de la app local anota sus pasadas con la fecha real, siempre anterior.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsAdGroupPolicyDaily, adsCampaigns, adsSettings, adsSyncState, jobs, tenants } from '@/lib/db/schema';
import { enqueueCloseAndStatus } from '@/lib/ads/cierre';
import { localToUtc } from '@/lib/ads/rules';
import { saveCredentials, saveGeneral } from '@/lib/ads/settings';
import { syncStatus } from '@/lib/ads/sync';

const SLUG = 'ads-test-cierre';
const at = (hora: string, tz = 'Europe/Madrid') => localToUtc(`2030-03-13 ${hora}:00`, tz)!;

describe('cierre y estado (base de datos)', () => {
  let tid = '';
  const id: Record<string, string> = {};
  const limpia = async () => { await db.delete(tenants).where(eq(tenants.slug, SLUG)); };
  const cierres = async (cuenta: string) =>
    (await db.select({ payload: jobs.payload }).from(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.kind, 'ads.sincronizar'), eq(jobs.scopeId, id[cuenta]))))
      .map((j) => (j.payload as { cierre?: string }).cierre)
      .filter((d) => d === '2030-03-12');

  beforeAll(async () => {
    await limpia();
    const [t] = await db.insert(tenants).values({ name: 'Prueba cierre', slug: SLUG }).returning();
    tid = t.id;
    await saveCredentials(tid, 'SIM', 'prueba');
    await saveGeneral(tid, { syncEnabled: false }, 'prueba'); // el estado se pide a mano; nadie más descarga
    // Fontanería simulada (tiene un grupo con los anuncios y una palabra rechazados) y otra cuenta en Nueva York.
    for (const [k, customerId, timeZone] of [['madrid', '9990000002', 'Europe/Madrid'], ['ny', '9990000001', 'America/New_York']] as const) {
      const [a] = await db.insert(adsAccounts).values({ tenantId: tid, customerId, name: `Cierre ${k}`, currency: 'EUR', timeZone, status: 'ENABLED', tracked: true, simulated: true }).returning();
      id[k] = a.id;
    }
  }, 60_000);
  afterAll(limpia);

  it('el estado guarda anuncios y palabras rechazados, y no mueve la marca ni los datos de estructura', async () => {
    const now = at('11:02');
    const [antes] = await db.insert(adsCampaigns).values({ tenantId: tid, accountId: id.madrid, nativeId: '2200001', name: 'Nombre de la estructura', status: 'PAUSED', budgetNativeId: 'b-1', startDate: '2025-01-01' })
      .onConflictDoUpdate({ target: [adsCampaigns.accountId, adsCampaigns.nativeId], set: { name: 'Nombre de la estructura', status: 'PAUSED', budgetNativeId: 'b-1', startDate: '2025-01-01' } }).returning();
    const estructura = () => db.select().from(adsSyncState).where(and(eq(adsSyncState.accountId, id.madrid), eq(adsSyncState.source, 'estructura')));
    const marca = await estructura();
    await syncStatus(tid, id.madrid, { now });
    await syncStatus(tid, id.madrid, { now: at('14:02') });
    const [c] = await db.select().from(adsCampaigns).where(eq(adsCampaigns.id, antes.id));
    expect(c).toMatchObject({ status: 'ENABLED', name: 'Nombre de la estructura', budgetNativeId: 'b-1', startDate: '2025-01-01' });
    expect(await estructura()).toEqual(marca);
    // La segunda pasada no pide las palabras y las de la primera siguen ahí.
    const rotos = await db.select().from(adsAdGroupPolicyDaily).where(and(eq(adsAdGroupPolicyDaily.accountId, id.madrid), eq(adsAdGroupPolicyDaily.day, '2030-03-13'), eq(adsAdGroupPolicyDaily.adGroupNativeId, '22000012')));
    expect(rotos[0]).toMatchObject({ adsApproved: 0, adsDisapproved: 3, keywordsDisapproved: 1 });
  }, 60_000);

  it('cada cuenta cierra a su hora, una sola vez, y queda anotado', async () => {
    await saveGeneral(tid, { syncEnabled: true }, 'prueba');
    await enqueueCloseAndStatus(tid, at('03:05'));
    expect(await cierres('madrid')).toEqual([]);
    await enqueueCloseAndStatus(tid, at('03:12'));
    await enqueueCloseAndStatus(tid, at('03:13'));
    expect(await cierres('madrid')).toHaveLength(1);
    expect(await cierres('ny')).toEqual([]);
    const [s] = await db.select({ state: adsSettings.state }).from(adsSettings).where(eq(adsSettings.tenantId, tid));
    expect((s.state as { cierres: Record<string, string> }).cierres[id.madrid]).toBeDefined();
    await enqueueCloseAndStatus(tid, at('03:12', 'America/New_York'));
    expect(await cierres('ny')).toHaveLength(1);
  }, 60_000);
});
