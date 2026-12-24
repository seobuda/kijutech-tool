// Google Ads v2 · páginas caídas que se vuelven a comprobar aunque no estén entre las de más gasto, y captura del
// identificador con la dirección sin marcas de Google. Con base de datos; nunca sale a internet.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsFindings, adsLandingUrls, adsLeadClients } from '@/lib/db/schema';
import { downLandingsToRecheck, LANDING_RECHECK_MAX, landingToCheck } from '@/lib/ads/findings-store';
import { checkCaptureLandings } from '@/lib/ads/lead-store';
import { agenciaFicticia, cuentaFicticia, type FixtureV2 } from './ads-v2-fixture';

describe('Páginas de destino: volver a comprobar las caídas', () => {
  let fx: FixtureV2;
  let cuenta: Awaited<ReturnType<typeof cuentaFicticia>>;
  let otra: Awaited<ReturnType<typeof cuentaFicticia>>;
  beforeAll(async () => {
    fx = await agenciaFicticia('recheck');
    cuenta = await cuentaFicticia(fx.tenantId, { nombre: 'Web Inventada', dias: 0 });
    otra = await cuentaFicticia(fx.tenantId, { nombre: 'Otra Inventada', dias: 0 });
  });
  afterAll(async () => { await fx.borrar(); });

  const pagina = async (accountId: string, path: string, o: Partial<typeof adsLandingUrls.$inferInsert> = {}) => {
    const url = `https://web.example/${path}`;
    const [r] = await db.insert(adsLandingUrls).values({ tenantId: fx.tenantId, accountId, url, urlNormalized: url, cost7d: '1', lastCheckOk: false, consecutiveFailures: 3, lastCheckAt: new Date('2026-12-20T10:00:00Z'), ...o }).returning();
    return r;
  };
  const aviso = (accountId: string, url: string, o: Partial<typeof adsFindings.$inferInsert> = {}) =>
    db.insert(adsFindings).values({ tenantId: fx.tenantId, accountId, kind: 'landing_caida', causeKey: `landing:${accountId}:${url}`.slice(0, 300), channel: 'interrupcion', title: 'Página caída', ...o });

  it('solo las caídas con su aviso vivo y gasto, sin repetir las de más gasto, con tope y rotación', async () => {
    const top = [];
    for (let i = 0; i < 20; i++) top.push(await pagina(cuenta.id, `top-${i}`, { cost7d: String(100 + i), lastCheckOk: i !== 0 }));
    await aviso(cuenta.id, top[0].urlNormalized);
    const larga = await pagina(cuenta.id, `larga-${'x'.repeat(400)}`, { lastCheckAt: new Date('2026-12-19T10:00:00Z') });
    await aviso(cuenta.id, larga.urlNormalized, { status: 'silenciado' });
    const esperadas = [larga.id];
    for (let i = 0; i < 6; i++) {
      const p = await pagina(cuenta.id, `vieja-${i}`, { lastCheckAt: new Date(Date.UTC(2026, 11, 20, 10 + i)) });
      await aviso(cuenta.id, p.urlNormalized);
      esperadas.push(p.id);
    }
    const old = new Date('2026-12-01T10:00:00Z');
    await pagina(cuenta.id, 'sin-aviso', { lastCheckAt: old });
    await aviso(cuenta.id, (await pagina(cuenta.id, 'aviso-cerrado', { lastCheckAt: old })).urlNormalized, { status: 'resuelto' });
    await aviso(cuenta.id, (await pagina(cuenta.id, 'sana', { lastCheckAt: old, lastCheckOk: true })).urlNormalized);
    await aviso(cuenta.id, (await pagina(cuenta.id, 'sin-gasto', { lastCheckAt: old, cost7d: '0' })).urlNormalized);
    // Mismo aviso, pero de formulario o de otra cuenta: no cuenta.
    const form = await pagina(cuenta.id, 'formulario', { lastCheckAt: old });
    await aviso(cuenta.id, form.urlNormalized, { causeKey: `formulario:${cuenta.id}:${form.urlNormalized}` });
    await aviso(otra.id, (await pagina(otra.id, 'ajena', { lastCheckAt: old })).urlNormalized);

    const ids = (await landingToCheck(cuenta.id)).map((r) => r.id);
    expect(new Set(ids)).toEqual(new Set(top.map((r) => r.id)));
    const extra = await downLandingsToRecheck(fx.tenantId, cuenta.id, ids);
    expect(LANDING_RECHECK_MAX).toBe(5);
    expect(extra.map((r) => r.id)).toEqual(esperadas.slice(0, 5));
    // Comprobadas esas cinco, la pasada siguiente empieza por las que faltaban.
    for (const r of extra) await db.update(adsLandingUrls).set({ lastCheckAt: new Date('2026-12-24T10:00:00Z') }).where(eq(adsLandingUrls.id, r.id));
    expect((await downLandingsToRecheck(fx.tenantId, cuenta.id, ids)).slice(0, 2).map((r) => r.id)).toEqual(esperadas.slice(5));
  });

  it('captura del identificador: pide la dirección limpia; la no comprobable no se pide ni se da por buena o mala', async () => {
    await pagina(otra.id, 'pollo%7Bignore%7D', { cost7d: '50' });
    await pagina(otra.id, '{keyword}', { cost7d: '40' });
    await db.delete(adsLandingUrls).where(eq(adsLandingUrls.url, 'https://web.example/ajena'));
    const fetcher = vi.fn(async (_u: string) => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: '<html></html>', bytes: 13, ms: 1 }));
    expect(await checkCaptureLandings(fx.tenantId, otra.clienteId!, fetcher)).toMatchObject({ checked: 1, carrying: 1 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toMatch(/^https:\/\/web\.example\/pollo\?gclid=KJTESTMED15/);
    const [fila] = await db.select().from(adsLeadClients).where(eq(adsLeadClients.clientId, otra.clienteId!));
    expect(fila.captureCheck).toMatchObject({ results: [{ url: 'https://web.example/pollo', carries: true }, { url: 'https://web.example/{keyword}', carries: null, script: null, note: expect.stringMatching(/^No comprobable/) }] });
  });
});
