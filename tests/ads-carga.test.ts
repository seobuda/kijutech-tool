// Google Ads · prueba de carga (lote 6C, R10 de docs/ads/PLAN-HASTA-CUENTA-REAL.md §1): 25 cuentas simuladas (las 5 de
// siempre y 20 de relleno del modo de carga de lib/ads/sim.ts) con 13 meses de histórico. Mide, con la base de datos real y
// el código de las pantallas (sin red), lo que tarda:
//   - la descarga completa de las 25 (informativo: va por la cola, de noche);
//   - la evaluación de toda la agencia (tiene que caber en su ventana: cada cuenta muy por debajo de los 180 s de su
//     trabajo y la agencia entera muy por debajo de la media hora entre la descarga de las 06:30 y el parte);
//   - Hoy, Cartera y la ficha de una cuenta (objetivo del plan: menos de 800 ms cada una);
//   - lo que hace el bucle de avisos cada 30 s aunque no haya nada (directorio del equipo y hallazgos, R10).
// Las cifras salen por consola («[carga] …») para el documento de sesión. Cuenta de prueba propia que se borra al terminar.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsDailyCampaign, tenants } from '@/lib/db/schema';
import { simSetLoadAccounts } from '@/lib/ads/sim';

const SLUG = 'prueba-ads-carga-25';
const SCREEN_MS = 800;
/** Ventana de la evaluación de toda la agencia: muy por debajo de los 30 min entre la descarga de las 06:30 y el parte. */
const AGENCY_EVAL_MS = 5 * 60_000;
/** Cada cuenta, muy por debajo del tiempo máximo de su trabajo «ads.evaluar» (180 s). */
const ACCOUNT_EVAL_MS = 30_000;

const ms = (t0: number) => Math.round(performance.now() - t0);
async function timed<T>(label: string, fn: () => Promise<T>): Promise<{ v: T; t: number }> {
  const t0 = performance.now();
  const v = await fn();
  const t = ms(t0);
  console.log(`[carga] ${label}: ${t} ms`);
  return { v, t };
}
/** Mediana de 3 pasadas (la primera calienta conexiones y planes de consulta). */
async function median3(label: string, fn: () => Promise<unknown>): Promise<number> {
  const ts: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    await fn();
    ts.push(ms(t0));
  }
  const m = [...ts].sort((a, b) => a - b)[1];
  console.log(`[carga] ${label}: mediana ${m} ms (${ts.join(' / ')})`);
  return m;
}

describe('Google Ads · carga con 25 cuentas simuladas', () => {
  let tid = '';
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    simSetLoadAccounts(20);
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads carga', slug: SLUG }).returning();
    tid = t.id;
  });
  afterAll(async () => {
    simSetLoadAccounts(0);
    await cleanup();
  });

  it('descarga y evaluación de toda la agencia dentro de su ventana; Hoy, Cartera y ficha en menos de 800 ms', async () => {
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync } = await import('@/lib/ads/sync');
    const { evaluateAll } = await import('@/lib/ads/findings');
    const { todayView, portfolioView, accountDetail } = await import('@/lib/ads/views');
    const { routingContext } = await import('@/lib/ads/avisos');
    const { listFindings, pendingInterruptions } = await import('@/lib/ads/findings-store');
    await saveCredentials(tid, 'SIM', 'prueba');
    // Sin encender la descarga: el trabajador de la app local no recoge trabajos de esta cuenta mientras corre la prueba.
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 13, dailyOpsBudget: 15_000, historyOpsPerDay: 5_000, agencyEmailDomains: ['kijutech.com'] }, 'prueba');

    const sync = await timed('descarga completa (25 cuentas, 13 meses)', () => runFullSync(tid));
    expect(sync.v.errors).toEqual([]);
    const tracked = (await db.select().from(adsAccounts).where(eq(adsAccounts.tenantId, tid))).filter((a) => a.tracked);
    expect(tracked).toHaveLength(25);
    // Cuánto histórico hay de verdad (para que las cifras de abajo digan con qué volumen se midieron).
    const [vol] = await db.select({ rows: sql<number>`count(*)::int`, from: sql<string>`min(${adsDailyCampaign.day})::text`, to: sql<string>`max(${adsDailyCampaign.day})::text` }).from(adsDailyCampaign).where(eq(adsDailyCampaign.tenantId, tid));
    console.log(`[carga] volumen: ${vol.rows} filas diarias de campaña, del ${vol.from} al ${vol.to}`);
    expect(vol.rows).toBeGreaterThan(25 * 2 * 300);

    // Evaluación de la agencia: todas las reglas de las 25 cuentas, una tras otra (como si la cola las hiciera seguidas).
    const per: number[] = [];
    const { evaluateAccount } = await import('@/lib/ads/findings');
    const t0 = performance.now();
    for (const a of tracked) {
      const t1 = performance.now();
      await evaluateAccount(tid, a.id, { mode: 'todas' });
      per.push(ms(t1));
    }
    const agency = ms(t0);
    const worst = Math.max(...per);
    console.log(`[carga] evaluación de las 25 cuentas: ${agency} ms en total; por cuenta mediana ${[...per].sort((x, y) => x - y)[12]} ms, la peor ${worst} ms`);
    expect(agency).toBeLessThan(AGENCY_EVAL_MS);
    expect(worst).toBeLessThan(ACCOUNT_EVAL_MS);
    // Y evaluateAll (con la regla de la agencia) devuelve las 25.
    const all = await timed('evaluateAll (agencia + 25 cuentas)', () => evaluateAll(tid, { mode: 'todas' }));
    expect(all.v).toHaveLength(25);

    const hoy = await median3('Hoy', () => todayView(tid));
    const cartera = await median3('Cartera', () => portfolioView(tid));
    const ficha = await median3('ficha de una cuenta', () => accountDetail(tid, tracked[0].id));
    expect(hoy).toBeLessThan(SCREEN_MS);
    expect(cartera).toBeLessThan(SCREEN_MS);
    expect(ficha).toBeLessThan(SCREEN_MS);
    // Piloto PA-PRES-01 (CA14, informativo, sin umbral): la cabecera persistente de la cuenta (layout). Fuera de una petición
    // de Next, `cache()` no guarda nada: esta cifra es la de la cabecera sola, sin aprovechar la consulta de la página.
    const { accountHeaderView } = await import('@/lib/ads/account-header');
    await median3('cabecera de la cuenta (accountHeaderView, sin caché)', () => accountHeaderView(tid, tracked[0].id));
    // Resumen: lo que pide ahora la vista «Estado» frente a lo que pedía la ficha entera (hoy, la vista «Revisión»).
    const { visibilityView } = await import('@/lib/ads/share-views');
    const { listGoldenCases, accountSignalsView } = await import('@/lib/ads/signals');
    const { auditView } = await import('@/lib/ads/audit-views');
    const { marginView } = await import('@/lib/ads/plan-views');
    const { scriptView } = await import('@/lib/ads/revision-views');
    const acc0 = tracked[0].id;
    await median3('Resumen · vista Estado (detalle + campañas + casos de oro)', async () => {
      await accountDetail(tid, acc0);
      await Promise.all([visibilityView(tid, acc0), listGoldenCases(tid, { accountId: acc0, limit: 20 })]);
    });
    await median3('Resumen · ficha entera de antes = vista Revisión (detalle + auditoría + señales + margen + guion + visibilidad)', async () => {
      const det = await accountDetail(tid, acc0);
      await Promise.all([auditView(tid, acc0), accountSignalsView(tid, acc0), marginView(tid, acc0), visibilityView(tid, acc0), det ? scriptView(tid, acc0, det) : null]);
    });

    // Pestaña Datos (29 nov): por días con comparación (90 y el tope de 400 días, que lee 800 con el anterior), por campaña
    // y por acción de conversión. Mismo objetivo que las demás pantallas.
    const { datosView } = await import('@/lib/ads/datos-views');
    const datos90 = await median3('Datos: 90 días por días, con comparación', () => datosView(tid, tracked[0].id, { p: '90' }));
    const datos400 = await median3('Datos: 400 días por días, con comparación', () => datosView(tid, tracked[0].id, { desde: '2000-01-01', hasta: '2100-01-01' }));
    const datosCamp = await median3('Datos: por campaña, 400 días', () => datosView(tid, tracked[0].id, { desde: '2000-01-01', hasta: '2100-01-01', vista: 'campanas' }));
    const datosConv = await median3('Datos: por acción de conversión, 90 días', () => datosView(tid, tracked[0].id, { p: '90', vista: 'conversiones' }));
    for (const t of [datos90, datos400, datosCamp, datosConv]) expect(t).toBeLessThan(SCREEN_MS);

    // R10: lo que el bucle de avisos hace cada 30 s aunque no haya nada que enviar (informativo; en simulado no envía).
    // Ojo: en el proceso de pruebas el directorio del equipo no está conectado (wireApp no corre), así que routingContext
    // mide solo la configuración de reparto; el directorio real (fichas del equipo) no entra en esta cifra.
    await median3('bucle de avisos: directorio del equipo (routingContext)', () => routingContext(tid));
    await median3('bucle de avisos: hallazgos (listFindings + pendientes)', async () => {
      await listFindings(tid);
      await pendingInterruptions(tid);
    });
  }, 1_500_000);
});
