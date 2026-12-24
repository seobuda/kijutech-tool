// Google Ads v2 · cierre de ayer y estado cada 3 horas con base de datos (24 dic 2026), en modo simulado y con el reloj fijo.
// La fecha es futura a propósito: el planificador de la app local anota sus pasadas con la fecha real, siempre anterior.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsAdGroupPolicyDaily, adsApiUsage, adsCampaigns, adsSettings, adsSyncState, jobs, tenants } from '@/lib/db/schema';
import { enqueueCloseAndStatus } from '@/lib/ads/cierre';
import { quotaDayBounds } from '@/lib/ads/quota';
import { localToUtc, pacificDay } from '@/lib/ads/rules';
import { getUsage } from '@/lib/ads/store';
import { saveCredentials, saveGeneral } from '@/lib/ads/settings';
import { syncClose, syncStatus } from '@/lib/ads/sync';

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

  it('sin cupo, el cierre se repite una sola vez tras el reinicio: entero o solo las horas', async () => {
    const now = at('03:12');
    const dia = '2030-03-12';
    const reinicio = quotaDayBounds(now).end.getTime();
    await saveGeneral(tid, { dailyOpsBudget: 2500 }, 'prueba');
    const clave = eq(jobs.dedupeKey, `ads.sincronizar:${id.madrid}:cierre:${dia}:aplazado`);
    const aplazados = () => db.select().from(jobs).where(and(eq(jobs.tenantId, tid), clave));
    const gastadas = async () => (await getUsage(tid, pacificDay(now))).operations;
    const poner = (operations: number) => db.update(adsApiUsage).set({ operations }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, pacificDay(now))));

    // La primera descarga de la cuenta pide además lo que solo se pide una vez: el coste se mide en la segunda.
    await syncClose(tid, id.madrid, dia, { now });
    const antes = await gastadas();
    expect((await syncClose(tid, id.madrid, dia, { now })).horas).toEqual(expect.any(Number));
    const cuesta = (await gastadas()) - antes;
    expect(await aplazados()).toHaveLength(0);

    await poner(2500);
    expect(await syncClose(tid, id.madrid, dia, { now })).toHaveProperty('skipped');
    const [todo] = await aplazados();
    expect(todo.payload).toMatchObject({ cierre: dia, repesca: 'todo' });
    expect(todo.runAt.getTime()).toBeGreaterThanOrEqual(reinicio + 10 * 60_000);
    expect(todo.runAt.getTime()).toBeLessThan(reinicio + 30 * 60_000);
    await db.delete(jobs).where(and(eq(jobs.tenantId, tid), clave));
    await syncClose(tid, id.madrid, dia, { now, repesca: 'todo' });
    expect(await aplazados()).toHaveLength(0); // la repesca no se vuelve a aplazar

    // Caben las métricas y no las horas.
    await poner(2500 - (cuesta - 1));
    expect(await syncClose(tid, id.madrid, dia, { now })).toMatchObject({ cierre: dia, horas: null });
    expect((await aplazados())[0].payload).toMatchObject({ cierre: dia, repesca: 'horas' });
    await poner(0);
    expect((await syncClose(tid, id.madrid, dia, { now, repesca: 'horas' })).horas).toEqual(expect.any(Number));
    expect(await gastadas()).toBe(1);
  }, 60_000);
});
