// Google Ads v2 · la espera de ayer con base de datos (24 dic 2026): el ciclo entero de `evaluateAccount` con el reloj inyectado
// en fechas fijas, sin depender de la hora real. Dos cuentas propias, con un hallazgo vivo cada una:
//  - A, medición rota: las conversiones de ayer no cuentan hasta las 15:00, así que de madrugada se evalúa igual, hasta anteayer;
//  - B, lanzamiento que no arranca: la regla se evalúa, pero esa causa se queda sin mirar (PARCIAL).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsConversionActions, adsDailyCampaign, adsDailyConversion, adsDailyCoverage, adsFindings, adsRuleRuns, adsSyncState, tenants } from '@/lib/db/schema';
import { evaluateAccount } from '@/lib/ads/findings';
import { addDays, localToUtc } from '@/lib/ads/rules';
import { saveCredentials, saveGeneral } from '@/lib/ads/settings';

const SLUG = 'ads-test-espera-ayer';
const D = '2026-03-10'; // martes, sin cambio de hora cerca
const a = (dia: string, hora: string) => localToUtc(`${dia} ${hora}:00`, 'Europe/Madrid')!;
type Cuenta = { id: string; campaignId: string; clicks: number; impressions: number };

describe('la espera de ayer: ciclo de vida de los hallazgos (base de datos, hora inyectada)', () => {
  let tid = '';
  let A: Cuenta, B: Cuenta;
  const limpia = async () => { await db.delete(tenants).where(eq(tenants.slug, SLUG)); };

  const bajaDia = async (c: Cuenta, dias: string[]) => {
    await db.insert(adsDailyCampaign).values(dias.map((day) => ({ tenantId: tid, accountId: c.id, campaignId: c.campaignId, day, cost: '10', impressions: c.impressions, clicks: c.clicks, conversions: '0' })));
    await db.insert(adsDailyCoverage).values(dias.map((day) => ({ tenantId: tid, accountId: c.id, day, complete: true })));
  };
  const cuenta = async (customerId: string, startDate: string, clicks: number, impressions: number): Promise<Cuenta> => {
    const [acc] = await db.insert(adsAccounts).values({ tenantId: tid, customerId, name: `Espera ${customerId}`, currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', tracked: true, simulated: true }).returning();
    const [c] = await db.insert(adsCampaigns).values({ tenantId: tid, accountId: acc.id, nativeId: customerId.slice(-4), name: 'Campaña', channelType: 'SEARCH', status: 'ENABLED', servingStatus: 'SERVING', startDate }).returning();
    return { id: acc.id, campaignId: c.id, clicks, impressions };
  };
  /** Última descarga buena de métricas; las demás fuentes, recién descargadas. */
  const fuentes = async (metricas: Date, ahora: Date) => {
    for (const c of [A, B]) {
      for (const [source, cada] of [['estructura', 1440], ['metricas', 480], ['cambios', 360], ['latido', 60], ['landing', 60]] as const) {
        const lastOkAt = source === 'metricas' ? metricas : new Date(ahora.getTime() - 5 * 60_000);
        const v = { lastOkAt, lastAttemptAt: lastOkAt, consecutiveFailures: 0, expectedEveryMinutes: cada };
        await db.insert(adsSyncState).values({ tenantId: tid, scopeKey: c.id, accountId: c.id, source, ...v }).onConflictDoUpdate({ target: [adsSyncState.tenantId, adsSyncState.scopeKey, adsSyncState.source], set: v });
      }
    }
  };
  const evalua = async (ahora: Date, metricas: Date) => {
    await fuentes(metricas, ahora);
    return { A: await evaluateAccount(tid, A.id, { now: ahora }), B: await evaluateAccount(tid, B.id, { now: ahora }) };
  };
  /** El único hallazgo de esa clase en la cuenta: si se duplicara o cerrara y volviera a abrir, habría más de uno. */
  const unico = async (c: Cuenta, kind: string) => {
    const f = await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.accountId, c.id), eq(adsFindings.kind, kind)));
    expect(f).toHaveLength(1);
    return f[0];
  };
  const estado = async () => ({ medicion: await unico(A, 'medicion_rota'), lanzamiento: await unico(B, 'lanzamiento') });
  const regla = async (c: Cuenta, rule: string) => (await db.select().from(adsRuleRuns).where(and(eq(adsRuleRuns.accountId, c.id), eq(adsRuleRuns.rule, rule))))[0];

  beforeAll(async () => {
    await limpia();
    const [t] = await db.insert(tenants).values({ name: 'Prueba espera de ayer', slug: SLUG }).returning();
    tid = t.id;
    await saveCredentials(tid, 'SIM', 'prueba');
    await saveGeneral(tid, { syncEnabled: false }, 'prueba'); // nadie descarga: los datos los pone la prueba
    A = await cuenta('9990000081', '2025-01-01', 50, 1000);
    B = await cuenta('9990000082', addDays(D, -6), 0, 2);
    const dias = Array.from({ length: 75 }, (_, i) => addDays(D, -1 - i));
    await bajaDia(A, dias);
    await bajaDia(B, dias.slice(0, 6));
    // A contaba 3 conversiones al día y lleva 5 días a cero con los clics de siempre.
    const accion = 'customers/9990000081/conversionActions/1';
    await db.insert(adsConversionActions).values({ tenantId: tid, accountId: A.id, resourceName: accion, name: 'Formulario', type: 'WEBPAGE', category: 'SUBMIT_LEAD_FORM', status: 'ENABLED', primaryForGoal: true, includeInConversions: true });
    await db.insert(adsDailyConversion).values(dias.slice(5).map((day) => ({ tenantId: tid, accountId: A.id, campaignId: A.campaignId, conversionAction: accion, day, conversions: '3', conversionsByConvDate: '3' })));
  }, 60_000);
  afterAll(limpia);

  it('conserva durante la espera, actualiza al llegar ayer, vuelve a «sin comprobar» al vencer y se recupera', async () => {
    // Tarde del día D, con todo descargado: se abren los dos.
    await evalua(a(D, '19:10'), a(D, '19:00'));
    const tarde = await estado();
    for (const f of Object.values(tarde)) expect(f).toMatchObject({ status: 'abierto', uncheckedSince: null });

    // Madrugada: D aún no ha llegado. Dos evaluaciones (los latidos evalúan cada hora) y no cambia nada.
    const manana = addDays(D, 1);
    for (const hora of ['00:30', '06:20']) {
      const r = await evalua(a(manana, hora), a(D, '19:00'));
      expect(r.A).toMatchObject({ opened: 0, resolved: 0, evaluated: expect.arrayContaining(['medicion_rota']) });
      expect(r.B).toMatchObject({ opened: 0, resolved: 0, evaluated: expect.arrayContaining(['lanzamiento']) });
      const noche = await estado();
      expect(noche.lanzamiento).toEqual(tarde.lanzamiento);
      expect(noche.medicion).toMatchObject({ id: tarde.medicion.id, title: tarde.medicion.title, status: 'abierto', uncheckedSince: null, evidence: { data: { run: 5 } } });
      expect(await regla(A, 'medicion_rota')).toMatchObject({ outcome: 'hallazgo', evaluatedAt: a(manana, hora) });
    }

    // 06:32: llega D. Los mismos hallazgos, puestos al día.
    await bajaDia(A, [D]);
    await bajaDia(B, [D]);
    await evalua(a(manana, '06:35'), a(manana, '06:32'));
    let conDatos = await estado();
    for (const k of ['medicion', 'lanzamiento'] as const) {
      expect(conDatos[k]).toMatchObject({ id: tarde[k].id, status: 'abierto', uncheckedSince: null });
      expect(conDatos[k].lastSeenAt.getTime()).toBe(a(manana, '06:35').getTime());
    }
    const run = () => (conDatos.medicion.evidence as { data: { run: number } }).data.run;
    expect(run()).toBe(5); // las conversiones de D aún están llegando
    await evalua(a(manana, '15:05'), a(manana, '13:02'));
    conDatos = await estado();
    expect(run()).toBe(6);

    // Noche siguiente: se conserva otra vez y la descarga de las 06:30 no llega. A las 16 h de la última buena, se acaba.
    const pasado = addDays(D, 2);
    await evalua(a(pasado, '00:30'), a(manana, '19:00'));
    const otraNoche = await estado();
    expect(otraNoche.lanzamiento).toEqual(conDatos.lanzamiento);
    expect(otraNoche.medicion).toMatchObject({ id: tarde.medicion.id, status: 'abierto', uncheckedSince: null });
    await evalua(a(pasado, '11:05'), a(manana, '19:00'));
    const vencida = await estado();
    for (const k of ['medicion', 'lanzamiento'] as const) {
      expect(vencida[k]).toMatchObject({ id: tarde[k].id, status: 'abierto' });
      expect(vencida[k].uncheckedSince?.getTime()).toBe(a(pasado, '11:05').getTime());
    }
    expect((await regla(A, 'medicion_rota')).outcome).toBe('no_comprobado');
    expect((await regla(B, 'lanzamiento')).outcome).toBe('no_comprobado');

    // La de las 13:00 entra: se recupera sola, sin abrir otro.
    await bajaDia(A, [manana]);
    await bajaDia(B, [manana]);
    await evalua(a(pasado, '13:05'), a(pasado, '13:02'));
    const alFinal = await estado();
    for (const k of ['medicion', 'lanzamiento'] as const) expect(alFinal[k]).toMatchObject({ id: tarde[k].id, status: 'abierto', uncheckedSince: null });
  }, 120_000);

  it('una descarga posterior al cierre que no trae ayer acaba la espera en el acto', async () => {
    const dia = addDays(D, 3);
    await evalua(a(dia, '00:30'), a(addDays(D, 2), '19:00'));
    for (const f of Object.values(await estado())) expect(f.uncheckedSince).toBeNull();
    await evalua(a(dia, '06:35'), a(dia, '06:32'));
    expect((await estado()).lanzamiento).toMatchObject({ status: 'abierto', uncheckedSince: a(dia, '06:35') });
    // La medición no necesita ayer hasta las 15:00: entonces sí falta.
    expect((await estado()).medicion.uncheckedSince).toBeNull();
    await evalua(a(dia, '15:05'), a(dia, '06:32'));
    expect((await estado()).medicion).toMatchObject({ status: 'abierto', uncheckedSince: a(dia, '15:05') });
  }, 60_000);
});
