import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  account: null as Record<string, unknown> | null,
  updates: [] as { id: string; patch: Record<string, unknown> }[],
  safeFetcher: vi.fn(),
  resolvesPublic: vi.fn(async () => true),
  simLandingHtml: vi.fn((_url: string, _past: boolean) => '<html><body><form action="/enviar" method="post"><input name="email"><button type="submit">Enviar</button></form></body></html>')
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/ads/findings-store', () => ({
  landingToCheck: vi.fn(async () => h.rows),
  updateLanding: vi.fn(async (id: string, patch: Record<string, unknown>) => void h.updates.push({ id, patch }))
}));
vi.mock('@/lib/ads/store', () => ({ getAccount: vi.fn(async () => h.account), markSyncOk: vi.fn(async () => undefined), markSyncFail: vi.fn(async () => undefined) }));
vi.mock('@/lib/core/crawler', () => ({ safeFetcher: h.safeFetcher }));
vi.mock('@/lib/core/net', () => ({ resolvesPublic: h.resolvesPublic }));
vi.mock('@/lib/ads/sim', () => ({ simLandingHtml: h.simLandingHtml }));

import { checkableLandingUrl } from '@/lib/ads/landing-url';
import { checkLandings } from '@/lib/ads/landing';

type LandingRow = Awaited<ReturnType<typeof import('@/lib/ads/findings-store').landingToCheck>>[number];
const NOW = new Date('2026-12-21T11:00:00Z');
const MARK = /[{}]|%7B|%7D/i;

const res = (status: number, body: string | null = null, location: string | null = null) => ({
  status, location, contentType: body ? 'text/html; charset=utf-8' : null, xRobots: null, body, bytes: body?.length ?? 0, ms: 1
});
const row = (p: Partial<LandingRow> = {}): LandingRow =>
  ({
    id: 'l1', accountId: 'acc1', url: 'https://shop.example/promo', urlNormalized: 'shop.example/promo',
    lastCheckAt: null, lastCheckStatus: null, lastCheckOk: null, consecutiveFailures: 0,
    formStatus: null, formFingerprint: null, formSummary: null, formCheckedAt: null, formSeenAt: null, formChangedAt: null, formFailures: 0, ...p
  }) as unknown as LandingRow;
const FORM_HTML = '<html><head><script async src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC123"></script></head><body><form action="/enviar" method="post"><input name="nombre"><input name="email" type="email"><button type="submit">Enviar</button></form></body></html>';

describe('checkableLandingUrl (D1)', () => {
  it('URL normal: igual, con parámetros funcionales y fragmento', () => {
    const u = 'https://shop.example/p/x?product=17&lang=es&id=3#ficha';
    expect(checkableLandingUrl(u)).toEqual({ ok: true, url: u });
  });
  it('{ignore} literal o codificado en frontera de query: conserva lo previo y el fragmento, quita lo posterior', () => {
    expect(checkableLandingUrl('https://shop.example/p?product=17&{ignore}&utm_source=g&kw={keyword}#ficha')).toEqual({ ok: true, url: 'https://shop.example/p?product=17#ficha' });
    expect(checkableLandingUrl('https://shop.example/p?lang=es&%7Bignore%7D&campaignid=%7Bcampaignid%7D')).toEqual({ ok: true, url: 'https://shop.example/p?lang=es' });
    expect(checkableLandingUrl('https://shop.example/p?%7BIGNORE%7D&x={keyword}')).toEqual({ ok: true, url: 'https://shop.example/p' });
    expect(checkableLandingUrl('https://shop.example/p?id=1&{ignore}utm_campaign={campaignid}')).toEqual({ ok: true, url: 'https://shop.example/p?id=1' });
  });
  it('macro en parámetro de seguimiento conocido se quita; los funcionales quedan', () => {
    expect(checkableLandingUrl('https://shop.example/p?product=9&utm_campaign={campaignid}&id=2&lang=es&gclid={gclid}')).toEqual({ ok: true, url: 'https://shop.example/p?product=9&id=2&lang=es' });
  });
  it.each([
    ['nombre arbitrario con macro sin ignore', 'https://shop.example/p?campaignid={campaignid}'],
    ['parámetro funcional con macro', 'https://shop.example/p?product={keyword}'],
    ['macro en ruta', 'https://shop.example/{keyword}/oferta'],
    ['macro en host', 'https://{lpurl}.example/p'],
    ['llave codificada en ruta', 'https://shop.example/%7Bkeyword%7D'],
    ['doble codificada en parámetro funcional', 'https://shop.example/p?product=%257Bkeyword%257D'],
    ['credenciales', 'https://user:pass@shop.example/p'],
    ['javascript', 'javascript:alert(1)'],
    ['ignore dentro de valor', 'https://shop.example/p?product={ignore}17'],
    ['ignore en valor tras barra', 'https://shop.example/p?next={ignore}/oferta'],
    ['ignore anidado en URL codificada', 'https://shop.example/r?to=https%3A%2F%2Fx.example%2F%3Fa%3D1%26%7Bignore%7D'],
    ['ignore en ruta', 'https://shop.example/p{ignore}?a=1'],
    ['ignore en fragmento', 'https://shop.example/p#{ignore}']
    , ['ruta SPA en fragmento con macro literal', 'https://shop.example/#/producto/{keyword}']
    , ['ruta SPA en fragmento con macro codificada', 'https://shop.example/#/producto/%7Bkeyword%7D']
    , ['ruta SPA en fragmento con macro doble codificada', 'https://shop.example/p?id=1#/producto/%257Bkeyword%257D']
    , ['fragmento con macro tras ignore válido', 'https://shop.example/p?id=1&{ignore}&utm_source=g#/cat/{keyword}']
  ])('no comprobable: %s', (_n, u) => {
    const r = checkableLandingUrl(u);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
  });
});

describe('checkLandings con URL comprobable (D1)', () => {
  beforeEach(() => {
    h.updates.length = 0;
    h.rows = [];
    h.account = { id: 'acc1', simulated: false, timeZone: 'Europe/Madrid' };
    h.safeFetcher.mockReset();
    h.resolvesPublic.mockClear();
    h.simLandingHtml.mockClear();
  });
  const allPatchKeys = () => h.updates.flatMap((x) => Object.keys(x.patch));

  it('pide solo la URL limpia, sigue la redirección relativa sobre ella y nunca guarda url/urlNormalized', async () => {
    const orig = 'https://shop.example/promo/landing?lang=es&{ignore}&utm_campaign={campaignid}';
    h.rows = [row({ url: orig, urlNormalized: 'shop.example/promo/landing' })];
    const before = structuredClone(h.rows);
    const fetcher = vi.fn().mockResolvedValueOnce(res(302, null, 'paso2')).mockResolvedValueOnce(res(200, FORM_HTML));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(fetcher.mock.calls[0][0]).toBe('https://shop.example/promo/landing?lang=es');
    expect(fetcher).toHaveBeenCalledTimes(2);
    const second = fetcher.mock.calls[1][0] as string;
    expect(second).toMatch(/^https:\/\/shop\.example\/promo\/paso2/);
    for (const [u] of fetcher.mock.calls) expect(u).not.toMatch(MARK);
    expect(out).toMatchObject({ checked: 1, down: 0, forms: 1 });
    const form = h.updates.find((x) => 'formStatus' in x.patch)!.patch;
    expect(form.formStatus).toBe('con_formulario');
    const summary = form.formSummary as Record<string, unknown>;
    expect(summary.finalUrl).toBe(second);
    expect(summary.actionHosts).toEqual(['shop.example']);
    expect(summary.endpointOk).toBe(true);
    expect(JSON.stringify(summary.tags)).toContain('GTM-ABC123');
    expect(h.resolvesPublic).not.toHaveBeenCalled();
    expect(allPatchKeys()).not.toContain('url');
    expect(allPatchKeys()).not.toContain('urlNormalized');
    expect(h.rows).toEqual(before);
  });

  it.each([
    ['ruta con macro', 'https://shop.example/{keyword}/oferta'],
    ['fragmento SPA con macro literal', 'https://shop.example/#/producto/{keyword}'],
    ['fragmento SPA con macro codificada', 'https://shop.example/#/producto/%7Bkeyword%7D']
  ])('irresoluble (%s): cero peticiones, sin contar, y el formulario antiguo deja de ser evidencia sin borrar historia', async (_n, url) => {
    const seen = new Date('2026-12-01T10:00:00Z');
    h.rows = [row({ url, lastCheckOk: false, consecutiveFailures: 3, lastCheckAt: new Date(NOW.getTime() - 3_600_000), formStatus: 'sin_formulario', formSeenAt: seen, formFingerprint: 'fp-viejo', formFailures: 4 })];
    const fetcher = vi.fn();
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(fetcher).not.toHaveBeenCalled();
    expect(h.safeFetcher).not.toHaveBeenCalled();
    expect(out).toEqual({ checked: 0, down: 0, forms: 0 });
    expect(h.updates).toHaveLength(1);
    const p = h.updates[0].patch;
    expect(p).toMatchObject({ lastCheckAt: NOW, lastCheckOk: null, consecutiveFailures: 0, formStatus: 'no_comprobable' });
    expect(String(p.lastCheckStatus).length).toBeLessThanOrEqual(40);
    for (const k of ['formSeenAt', 'formFingerprint', 'formSummary', 'formFailures', 'url', 'urlNormalized']) expect(p).not.toHaveProperty(k);
    expect(h.rows[0].formSeenAt).toBe(seen);
  });

  it('cortafuegos o página sin HTML no la vuelven caída', async () => {
    h.rows = [row({ id: 'a', url: 'https://shop.example/a?{ignore}&x=1' }), row({ id: 'b', url: 'https://shop.example/b' })];
    const fetcher = vi.fn(async (u: string) => (u.endsWith('/a') ? res(403) : res(200, null)));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(['https://shop.example/a', 'https://shop.example/b']);
    expect(out.down).toBe(0);
    expect(h.updates.some((x) => x.patch.lastCheckOk === false)).toBe(false);
    expect(h.updates.find((x) => x.id === 'a')!.patch.lastCheckOk).toBeNull();
  });

  it('404 real en segunda lectura a ≥10 min sigue contando como caída', async () => {
    h.rows = [row({ url: 'https://shop.example/p?{ignore}&utm_source=g', lastCheckOk: false, consecutiveFailures: 1, lastCheckAt: new Date(NOW.getTime() - 11 * 60_000), formCheckedAt: NOW })];
    const fetcher = vi.fn(async () => res(404));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(fetcher).toHaveBeenCalledWith('https://shop.example/p');
    expect(out).toMatchObject({ checked: 1, down: 1 });
    expect(h.updates[0].patch).toMatchObject({ lastCheckOk: false, consecutiveFailures: 2 });
  });

  it('sin opts.fetcher, cuenta real usa safeFetcher con la URL comprobable', async () => {
    h.rows = [row({ url: 'https://shop.example/p?id=4&%7Bignore%7D&gclid={gclid}', formCheckedAt: NOW })];
    h.safeFetcher.mockResolvedValue(res(200, FORM_HTML));
    await checkLandings('t1', 'acc1', { now: NOW, force: true });
    expect(h.safeFetcher).toHaveBeenCalledWith('https://shop.example/p?id=4');
  });

  it('cuenta simulada: solo simLandingHtml, nunca red, y el bootstrap no envía la URL con marcas', async () => {
    h.account = { id: 'acc1', simulated: true, timeZone: 'Europe/Madrid' };
    h.rows = [row({ url: 'https://shop.example/p?lang=es&{ignore}&utm_campaign={campaignid}' }), row({ id: 'l2', url: 'https://shop.example/{keyword}' })];
    const fetcher = vi.fn();
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(fetcher).not.toHaveBeenCalled();
    expect(h.safeFetcher).not.toHaveBeenCalled();
    expect(h.resolvesPublic).not.toHaveBeenCalled();
    expect(h.simLandingHtml).toHaveBeenCalled();
    for (const [u] of h.simLandingHtml.mock.calls) expect(u).toBe('https://shop.example/p?lang=es');
    expect(out.checked).toBe(1);
    expect(h.updates.filter((x) => x.id === 'l2').map((x) => x.patch.formStatus)).toEqual(['no_comprobable']);
  });
});
