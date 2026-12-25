// Google Ads v2 · páginas caídas que se vuelven a comprobar aunque no estén entre las de más gasto, y captura del
// identificador con la dirección sin marcas de Google. Con base de datos; nunca sale a internet.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindings, adsLandingUrls, adsLeadClients } from '@/lib/db/schema';
import { applyRuleResults } from '@/lib/ads/findings';
import { ruleLandingDown, type LandingIn } from '@/lib/ads/finding-rules';
import { getAccount } from '@/lib/ads/store';
import { input } from './ads-senales-fixture';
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
    // El aviso de formulario cuenta aunque la página cargue: si no, no se cerraría nunca. El de otra cuenta, no.
    const form = await pagina(cuenta.id, 'formulario', { lastCheckAt: old, lastCheckOk: true, formStatus: 'no_comprobable' });
    esperadas.unshift(form.id);
    await aviso(cuenta.id, form.urlNormalized, { causeKey: `formulario:${cuenta.id}:${form.urlNormalized}` });
    await aviso(otra.id, (await pagina(otra.id, 'ajena', { lastCheckAt: old })).urlNormalized);

    const ids = (await landingToCheck(cuenta.id)).map((r) => r.id);
    expect(new Set(ids)).toEqual(new Set(top.map((r) => r.id)));
    const extra = await downLandingsToRecheck(fx.tenantId, cuenta.id, ids);
    expect(LANDING_RECHECK_MAX).toBe(5);
    expect(extra.map((r) => r.id)).toEqual(esperadas.slice(0, 5));
    // Comprobadas esas cinco, la pasada siguiente empieza por las que faltaban.
    for (const r of extra) await db.update(adsLandingUrls).set({ lastCheckAt: new Date('2026-12-24T10:00:00Z') }).where(eq(adsLandingUrls.id, r.id));
    expect((await downLandingsToRecheck(fx.tenantId, cuenta.id, ids)).slice(0, 3).map((r) => r.id)).toEqual(esperadas.slice(5));
  });

  it('un aviso de página caída o de formulario solo se cierra si se comprobó; en una tienda, el de formulario se retira', async () => {
    const url = 'https://web.example/oferta';
    const NOW = new Date('2026-12-24T12:00:00Z');
    const base: LandingIn = { url, urlNormalized: url, cost7d: 70, clicks7d: 20, lastCheckAt: NOW, lastCheckStatus: '200', lastCheckOk: true, consecutiveFailures: 0, campaignNativeIds: ['1'], formStatus: 'con_formulario', formSeenAt: NOW, formFailures: 0, formSummary: { endpointOk: true } };
    const caso = async (tipo: 'contactos' | 'tienda', l: Partial<LandingIn>) => {
      const c = await cuentaFicticia(fx.tenantId, { nombre: 'Cierre Inventado', dias: 0 });
      await db.update(adsAccounts).set({ accountType: tipo }).where(eq(adsAccounts.id, c.id));
      await aviso(c.id, url);
      await aviso(c.id, url, { causeKey: `formulario:${c.id}:${url}`, evidence: { lines: [], data: { branch: 'sin_formulario' } } });
      const acc = (await getAccount(fx.tenantId, c.id))!;
      await applyRuleResults(fx.tenantId, acc, new Map([['landing_caida' as const, ruleLandingDown(input({ accountId: c.id, accountType: tipo, landing: [{ ...base, ...l }] }))]]), NOW);
      const rows = await db.select().from(adsFindings).where(eq(adsFindings.accountId, c.id));
      const de = (k: string) => { const f = rows.find((r) => r.causeKey.startsWith(k))!; return `${f.status}${f.uncheckedSince ? ' sin comprobar' : ''}`; };
      return [de('landing:'), de('formulario:')];
    };
    const no: Partial<LandingIn> = { lastCheckOk: null, lastCheckStatus: 'no comprobable: marca', formStatus: 'no_comprobable' };
    expect(await caso('contactos', no)).toEqual(['abierto sin comprobar', 'abierto sin comprobar']);
    expect(await caso('contactos', { lastCheckOk: false, consecutiveFailures: 1 })).toEqual(['abierto sin comprobar', 'resuelto']);
    expect(await caso('contactos', {})).toEqual(['resuelto', 'resuelto']);
    expect(await caso('contactos', { ...no, cost7d: 0 })).toEqual(['resuelto', 'resuelto']);
    expect(await caso('tienda', no)).toEqual(['abierto sin comprobar', 'resuelto']);
    expect(await caso('tienda', { formStatus: 'no_comprobable' })).toEqual(['resuelto', 'resuelto']);
  }, 60_000);

  it('una página que dejó de poder comprobarse se vuelve a pedir mientras su aviso siga vivo', async () => {
    const c = await cuentaFicticia(fx.tenantId, { nombre: 'Bloqueada Inventada', dias: 0 });
    const p = await pagina(c.id, 'bloqueada', { lastCheckOk: null, consecutiveFailures: 0 });
    expect(await downLandingsToRecheck(fx.tenantId, c.id, [])).toEqual([]);
    await aviso(c.id, p.urlNormalized);
    expect((await downLandingsToRecheck(fx.tenantId, c.id, [])).map((r) => r.id)).toEqual([p.id]);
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
