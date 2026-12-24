import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  recheck: vi.fn(async (..._a: unknown[]) => [] as Record<string, unknown>[]),
  account: null as Record<string, unknown> | null,
  updates: [] as { id: string; patch: Record<string, unknown> }[],
  safeFetcher: vi.fn(),
  resolvesPublic: vi.fn(async () => true),
  simLandingHtml: vi.fn((_url: string, _past: boolean) => '<html><body><form action="/enviar" method="post"><input name="email"><button type="submit">Enviar</button></form></body></html>'),
  // Espía sobre la detección REAL (se le pone la implementación original en el mock de form-check).
  detectForms: vi.fn()
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/ads/findings-store', () => ({
  landingToCheck: vi.fn(async () => h.rows),
  downLandingsToRecheck: h.recheck,
  updateLanding: vi.fn(async (id: string, patch: Record<string, unknown>) => void h.updates.push({ id, patch }))
}));
vi.mock('@/lib/ads/store', () => ({ getAccount: vi.fn(async () => h.account), markSyncOk: vi.fn(async () => undefined), markSyncFail: vi.fn(async () => undefined) }));
vi.mock('@/lib/core/crawler', () => ({ safeFetcher: h.safeFetcher }));
vi.mock('@/lib/core/net', () => ({ resolvesPublic: h.resolvesPublic }));
vi.mock('@/lib/ads/sim', () => ({ simLandingHtml: h.simLandingHtml }));
vi.mock('@/lib/ads/form-check', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ads/form-check')>();
  h.detectForms.mockImplementation(real.detectForms);
  return { ...real, detectForms: h.detectForms };
});

import { checkableLandingUrl } from '@/lib/ads/landing-url';
import { checkLandings, FORM_REASON_NOT_APPLICABLE } from '@/lib/ads/landing';
import { extractTagIds, readTagHistory, updateTagHistory } from '@/lib/ads/tag-check';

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
    ['https://flippo.es/products/pollo%7Bignore%7D', 'https://flippo.es/products/pollo'],
    ['https://flippo.es/products/pollo%7bIgnore%7d', 'https://flippo.es/products/pollo'],
    ['https://flippo.es/products/pollo{ignore}', 'https://flippo.es/products/pollo'],
    ['https://flippo.es/products/pollo{ignore}/', 'https://flippo.es/products/pollo/'],
    ['https://flippo.es/{ignore}', 'https://flippo.es/'],
    ['https://shop.example/p{ignore}?a=1', 'https://shop.example/p?a=1'],
    ['https://shop.example/p{ignore}?variant=7&utm_term={keyword}&campaignid={campaignid}#ficha', 'https://shop.example/p?variant=7#ficha'],
    ['https://shop.example/p{ignore}?{ignore}&kw={keyword}', 'https://shop.example/p']
  ])('{ignore} al final de la ruta desaparece, como al servir el anuncio: %s', (u, limpia) => {
    expect(checkableLandingUrl(u)).toEqual({ ok: true, url: limpia });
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
    ['ignore en mitad de la ruta', 'https://shop.example/p{ignore}/x'],
    ['ignore en el dominio', 'https://shop.example{ignore}'],
    ['ignore en el dominio, con ruta', 'https://shop.example{ignore}/p'],
    ['ignore final con otra marca en la ruta', 'https://shop.example/{keyword}/p{ignore}'],
    ['ignore final con marca en el fragmento', 'https://shop.example/p{ignore}#/cat/{keyword}'],
    ['ignore doble codificado en la ruta', 'https://shop.example/p%257Bignore%257D'],
    ['lpurl como dirección entera', '{lpurl}?utm_source=google'],
    ['lpurl en parámetro funcional', 'https://track.example/r?url={lpurl}'],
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

  it('{ignore} en la ruta: una fila ya dada por caída se pide limpia y vuelve a sana; un 404 real sigue siendo caída', async () => {
    const url = 'https://flippo.es/products/pollo%7Bignore%7D';
    const caida = { url, urlNormalized: 'flippo.es/products/pollo%7Bignore%7D', lastCheckOk: false, consecutiveFailures: 5, lastCheckStatus: '404', lastCheckAt: new Date(NOW.getTime() - 3_600_000), formCheckedAt: NOW };
    h.rows = [row(caida)];
    const bien = vi.fn(async () => res(200, FORM_HTML));
    expect(await checkLandings('t1', 'acc1', { fetcher: bien, now: NOW, force: true })).toMatchObject({ checked: 1, down: 0 });
    expect(bien).toHaveBeenCalledWith('https://flippo.es/products/pollo');
    expect(h.updates[0].patch).toMatchObject({ lastCheckOk: true, consecutiveFailures: 0 });
    expect(allPatchKeys()).not.toContain('url');
    expect(allPatchKeys()).not.toContain('urlNormalized');
    h.updates.length = 0;
    expect(await checkLandings('t1', 'acc1', { fetcher: vi.fn(async () => res(404)), now: NOW, force: true })).toMatchObject({ checked: 1, down: 1 });
    expect(h.updates[0].patch).toMatchObject({ lastCheckOk: false, consecutiveFailures: 6 });
  });

  it('una caída con aviso vivo fuera de las de más gasto se vuelve a pedir una vez y puede ponerse sana', async () => {
    h.rows = [row({ id: 'top', formCheckedAt: NOW })];
    h.recheck.mockResolvedValueOnce([row({ id: 'vieja', url: 'https://shop.example/vieja', lastCheckOk: false, consecutiveFailures: 9, lastCheckAt: new Date(NOW.getTime() - 86_400_000), formCheckedAt: NOW })]);
    const fetcher = vi.fn(async (_u: string) => res(200, FORM_HTML));
    expect(await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true })).toMatchObject({ checked: 2, down: 0 });
    expect(h.recheck).toHaveBeenLastCalledWith('t1', 'acc1', ['top']);
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(['https://shop.example/promo', 'https://shop.example/vieja']);
    expect(h.updates.find((x) => x.id === 'vieja')!.patch).toMatchObject({ lastCheckOk: true, consecutiveFailures: 0 });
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

describe('checkLandings según el tipo de cuenta (D1 · R9)', () => {
  // Formulario con destino EXTERNO: en contactos obliga a resolver su DNS; en tienda no debe mirarse.
  const EXT_FORM_HTML =
    '<html><head><script async src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC123"></script></head><body><form action="https://forms.external.example/submit" method="post"><input name="nombre"><input name="email" type="email"><button type="submit">Enviar</button></form></body></html>';
  const HOUR = 3_600_000;
  const SEEN = new Date('2026-12-01T10:00:00Z');
  const CHANGED = new Date('2026-12-05T10:00:00Z');
  const formPatches = (id?: string) => h.updates.filter((x) => 'formSummary' in x.patch && (!id || x.id === id)).map((x) => x.patch);
  const summaryOf = (p: Record<string, unknown>) => p.formSummary as Record<string, unknown>;

  beforeEach(() => {
    h.updates.length = 0;
    h.rows = [];
    h.account = { id: 'acc1', simulated: false, timeZone: 'Europe/Madrid', accountType: 'tienda' };
    h.safeFetcher.mockReset();
    h.resolvesPublic.mockClear();
    h.simLandingHtml.mockClear();
    h.detectForms.mockClear();
  });

  it('tienda: pide la página y lee etiquetas, pero no detecta formulario ni resuelve DNS, y conserva la historia', async () => {
    const oldSummary = { forms: 1, fields: 2, providers: [], actionHosts: ['forms.external.example'], tel: false, endpointOk: true, finalUrl: null };
    h.rows = [row({ formStatus: 'sin_formulario', formFingerprint: 'fp-hist', formSeenAt: SEEN, formChangedAt: CHANGED, formFailures: 3, formSummary: oldSummary })];
    const fetcher = vi.fn(async () => res(200, EXT_FORM_HTML));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(out).toEqual({ checked: 1, down: 0, forms: 0 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('https://shop.example/promo');
    expect(h.safeFetcher).not.toHaveBeenCalled();
    expect(h.detectForms).not.toHaveBeenCalled();
    expect(h.resolvesPublic).not.toHaveBeenCalled();
    expect(h.updates.find((x) => x.patch.lastCheckOk === true)).toBeDefined();
    const [p] = formPatches();
    expect(p).toMatchObject({ formStatus: 'no_comprobable', formFailures: 0, formCheckedAt: NOW });
    for (const k of ['formFingerprint', 'formSeenAt', 'formChangedAt', 'url', 'urlNormalized']) expect(p).not.toHaveProperty(k);
    const s = summaryOf(p);
    expect(s.reason).toBe(FORM_REASON_NOT_APPLICABLE);
    expect(s).toMatchObject(oldSummary);
    expect(JSON.stringify(s.tags)).toContain('GTM-ABC123');
  });

  it('tienda simulada: el arranque nunca detecta formulario ni sale a la red, pero sí reproduce etiquetas', async () => {
    h.account = { id: 'acc1', simulated: true, timeZone: 'Europe/Madrid', accountType: 'tienda' };
    h.rows = [row({ url: 'https://shop.example/p' })];
    const original = h.simLandingHtml.getMockImplementation()!;
    h.simLandingHtml.mockImplementation(() => EXT_FORM_HTML);
    try {
      const fetcher = vi.fn();
      const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
      expect(out).toMatchObject({ checked: 1, forms: 0 });
      expect(fetcher).not.toHaveBeenCalled();
      expect(h.safeFetcher).not.toHaveBeenCalled();
      expect(h.resolvesPublic).not.toHaveBeenCalled();
      expect(h.detectForms).not.toHaveBeenCalled();
      expect(h.simLandingHtml).toHaveBeenCalled();
      const ps = formPatches();
      expect(ps.length).toBeGreaterThan(1);
      expect(ps.some((p) => (p.formCheckedAt as Date).getTime() < NOW.getTime())).toBe(true);
      for (const p of ps) {
        expect(p.formStatus).toBe('no_comprobable');
        expect(summaryOf(p).reason).toBe(FORM_REASON_NOT_APPLICABLE);
        expect(JSON.stringify(summaryOf(p).tags)).toContain('GTM-ABC123');
      }
    } finally {
      h.simLandingHtml.mockImplementation(original);
    }
  });

  it('tienda: un 404 real en segunda lectura a ≥10 min sigue siendo página caída', async () => {
    h.rows = [row({ lastCheckOk: false, consecutiveFailures: 1, lastCheckAt: new Date(NOW.getTime() - 11 * 60_000) })];
    const fetcher = vi.fn(async () => res(404));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(out).toEqual({ checked: 1, down: 1, forms: 0 });
    expect(h.updates[0].patch).toMatchObject({ lastCheckOk: false, consecutiveFailures: 2 });
    expect(h.detectForms).not.toHaveBeenCalled();
  });

  it.each([['contactos'], [null]])('tipo %s: detecta el formulario y resuelve el DNS del destino externo como antes', async (accountType) => {
    h.account = { id: 'acc1', simulated: false, timeZone: 'Europe/Madrid', accountType };
    h.rows = [row()];
    const fetcher = vi.fn(async () => res(200, EXT_FORM_HTML));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(out).toEqual({ checked: 1, down: 0, forms: 1 });
    expect(h.detectForms).toHaveBeenCalled();
    expect(h.resolvesPublic).toHaveBeenCalledWith('https://forms.external.example/');
    const [p] = formPatches();
    expect(p).toMatchObject({ formStatus: 'con_formulario', formSeenAt: NOW, formFailures: 0 });
    expect(summaryOf(p)).not.toHaveProperty('reason');
    expect(summaryOf(p)).toMatchObject({ endpointOk: true, actionHosts: ['forms.external.example'] });
  });

  it('de tienda a contactos: el marcador obliga a comprobar ya aunque la última pasada sea reciente, y se limpia', async () => {
    h.account = { id: 'acc1', simulated: false, timeZone: 'Europe/Madrid', accountType: 'contactos' };
    const recent = new Date(NOW.getTime() - HOUR);
    h.rows = [
      row({ id: 'marcada', formStatus: 'no_comprobable', formCheckedAt: recent, formSummary: { reason: FORM_REASON_NOT_APPLICABLE } }),
      row({ id: 'normal', url: 'https://shop.example/otra', formStatus: 'con_formulario', formCheckedAt: recent, formSummary: { forms: 1 } })
    ];
    const fetcher = vi.fn(async () => res(200, EXT_FORM_HTML));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(out).toMatchObject({ checked: 2, forms: 1 });
    const [p] = formPatches('marcada');
    expect(p.formStatus).toBe('con_formulario');
    expect(summaryOf(p)).not.toHaveProperty('reason');
    // Sin marcador, la cadencia de siempre: comprobada hace una hora sin fallos, no toca.
    expect(formPatches('normal')).toHaveLength(0);
  });

  it('de contactos a tienda: se marca enseguida aunque la última prueba sea reciente y deja de contar fallos', async () => {
    const seenHtml = 'fp-contactos';
    h.rows = [row({ formStatus: 'sin_formulario', formFailures: 3, formCheckedAt: new Date(NOW.getTime() - HOUR), formSeenAt: SEEN, formFingerprint: seenHtml, formSummary: { forms: 0, actionHosts: [] } })];
    const fetcher = vi.fn(async () => res(200, EXT_FORM_HTML));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(out.forms).toBe(0);
    expect(h.detectForms).not.toHaveBeenCalled();
    const [p] = formPatches();
    expect(p).toMatchObject({ formStatus: 'no_comprobable', formFailures: 0, formCheckedAt: NOW });
    expect(summaryOf(p).reason).toBe(FORM_REASON_NOT_APPLICABLE);
    expect(p).not.toHaveProperty('formSeenAt');
    expect(p).not.toHaveProperty('formFingerprint');
  });

  it('tienda ya marcada: cadencia diaria de etiquetas (reciente no repite; pasado el día, sí) y la página se pide igual', async () => {
    const marked = { reason: FORM_REASON_NOT_APPLICABLE };
    h.rows = [
      row({ id: 'reciente', formStatus: 'no_comprobable', formCheckedAt: new Date(NOW.getTime() - HOUR), formSummary: marked }),
      row({ id: 'vieja', url: 'https://shop.example/otra', formStatus: 'no_comprobable', formCheckedAt: new Date(NOW.getTime() - 21 * HOUR), formSummary: marked })
    ];
    const fetcher = vi.fn(async () => res(200, EXT_FORM_HTML));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(out).toEqual({ checked: 2, down: 0, forms: 0 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(formPatches('reciente')).toHaveLength(0);
    expect(formPatches('vieja')).toHaveLength(1);
    expect(h.detectForms).not.toHaveBeenCalled();
  });

  it('tienda sin HTML que leer: conserva el historial de etiquetas y el resto del resumen', async () => {
    const tags = updateTagHistory(readTagHistory(null), extractTagIds(EXT_FORM_HTML), new Date(NOW.getTime() - 9 * 24 * HOUR));
    h.rows = [row({ formStatus: 'no_comprobable', formSummary: { reason: FORM_REASON_NOT_APPLICABLE, forms: 1, actionHosts: ['forms.external.example'], tags } })];
    const fetcher = vi.fn(async () => res(200, null));
    const out = await checkLandings('t1', 'acc1', { fetcher, now: NOW, force: true });
    expect(out).toEqual({ checked: 1, down: 0, forms: 0 });
    expect(h.detectForms).not.toHaveBeenCalled();
    const [p] = formPatches();
    const s = summaryOf(p);
    expect(s).toMatchObject({ reason: FORM_REASON_NOT_APPLICABLE, forms: 1, actionHosts: ['forms.external.example'] });
    expect(JSON.stringify(s.tags)).toContain('GTM-ABC123');
  });
});
