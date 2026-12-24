// Proveedores externos en pausa (2 dic 2026), errores del panel:
//  - DataForSEO sin saldo (402): el 28 nov la pasada de Demanda anotó 40 errores iguales. Ahora el primer 402 bloquea el
//    proveedor 6 h para la cuenta (escritura atómica), las llamadas siguientes no salen a la red y
//    «Probar» se salta el bloqueo y lo quita. «Sin saldo» no va al registro de errores: es un aviso de Salud (24 dic 2026).
//  - Palabras clave que Google Ads no admite: se limpian antes de pedir y el mapa va por la búsqueda original.
//  - Directorio de Google: Business Profile sin cuota no se vuelve a pedir en cada clic.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { agtIntegrations, tenants } from '@/lib/db/schema';
import { cleanKeyword, keywordInError, keywordIssue } from '@/lib/agentes/keyword-rules';
import { isPausedMessage, isProviderUnavailable, providerUnavailable } from '@/lib/core/provider-errors';

describe('palabras clave para Google Ads (puro)', () => {
  it('limpia los símbolos y aparta las que no caben', () => {
    expect(cleanKeyword('reforma integral de oficinas (página principal).')).toBe('reforma integral de oficinas página principal');
    expect(cleanKeyword('¿cuánto cuesta un abogado?')).toBe('cuánto cuesta un abogado');
    expect(cleanKeyword("l'hospitalet - fontanero 24h & urgencias")).toBe("l'hospitalet fontanero 24h urgencias");
    expect(cleanKeyword('h&m rebajas')).toBe('h&m rebajas');
    expect(cleanKeyword('🔥 oferta')).toBe('oferta');
    expect(keywordIssue(cleanKeyword('qué pintura me sirve para una escalera de fierro que está afuera'))).toMatch(/10 palabras/);
    expect(keywordIssue('a'.repeat(81))).toMatch(/80 caracteres/);
    expect(keywordIssue(cleanKeyword('!!!'))).toBe('vacía');
    expect(keywordIssue('fontanero barcelona')).toBeNull();
  });
  it('lee la búsqueda citada en un 40501', () => {
    expect(keywordInError("Invalid Field: 'keywords'. Keyword text has invalid characters or symbols: 'reforma integral de oficinas (página principal).'.")).toBe('reforma integral de oficinas (página principal).');
    expect(keywordInError('Otro error')).toBeNull();
  });
  it('el error de proveedor en pausa se reconoce por código y por su marca de texto', () => {
    const e = providerUnavailable('dataforseo', 'sin saldo');
    expect(isProviderUnavailable(e)).toBe(true);
    expect(isProviderUnavailable(new Error('sin saldo'))).toBe(false);
    expect(isPausedMessage(e.message)).toBe(true);
    expect(isPausedMessage('DataForSEO (500)')).toBe(false);
  });
});

describe('directorio de Google: pausa por tipo (puro)', () => {
  it('403 «desactivada» y 429 pausan; otros fallos no', async () => {
    const { googleDirectoryPause } = await import('@/lib/agentes/register');
    const now = 1_000_000;
    expect(googleDirectoryPause('Google (403): My Business Account Management API has not been used in project 1 before or it is disabled.', now)?.until).toBe(now + 6 * 3_600_000);
    expect(googleDirectoryPause("Google (429): Quota exceeded for quota metric 'Requests'", now)?.until).toBe(now + 3_600_000);
    expect(googleDirectoryPause("Google (429): Quota exceeded", now, 'search_console')).toBeNull();
    expect(googleDirectoryPause('Google (500): backend error', now)).toBeNull();
    expect(googleDirectoryPause('Google (403): The caller does not have permission', now)).toBeNull();
  });
  it('tras el fallo, Business Profile no se vuelve a pedir; Search Console y Analytics sí', async () => {
    const { listGoogleDirectory, _resetGoogleDirectoryPause } = await import('@/lib/agentes/register');
    _resetGoogleDirectoryPause();
    const calls = { gsc: 0, ga: 0, gbp: 0 };
    const fns = {
      search_console: async () => (calls.gsc++, []),
      analytics: async () => (calls.ga++, []),
      business_profile: async () => {
        calls.gbp++;
        throw new Error("Google (429): Quota exceeded for quota metric 'Requests' and limit 'Requests per minute'");
      }
    };
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const a = await listGoogleDirectory('t-dir', fns);
    const b = await listGoogleDirectory('t-dir', fns);
    const logged = err.mock.calls.length;
    err.mockRestore();
    expect(calls).toEqual({ gsc: 2, ga: 2, gbp: 1 });
    expect(a.okKinds).toEqual(['search_console', 'analytics']);
    expect(b.errors[0]).toMatch(/^Business Profile: en pausa hasta las/);
    expect(logged).toBe(1);
    _resetGoogleDirectoryPause();
  });
});

describe('DataForSEO sin saldo: cortacircuitos (con la base)', () => {
  const SLUG = 'prueba-proveedores-pausa';
  let T = '';
  const realFetch = globalThis.fetch;
  beforeAll(async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
    const [t] = await db.insert(tenants).values({ name: 'Prueba proveedores en pausa', slug: SLUG }).returning();
    T = t.id;
    const { saveIntegration } = await import('@/lib/agentes/integrations');
    await saveIntegration(T, 'dataforseo', { login: 'prueba', password: 'prueba' }, { status: 'conectada' });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  });
  const row = async () => (await db.select().from(agtIntegrations).where(and(eq(agtIntegrations.tenantId, T), eq(agtIntegrations.provider, 'dataforseo'))))[0];

  it('el primer 402 bloquea (sin ir al registro de errores), la segunda llamada no sale a la red, «Probar» lo quita', async () => {
    const { dataForSeoHealth, dataForSeoVolumes, testDataForSeo } = await import('@/lib/agentes/integrations');
    expect((await dataForSeoHealth(T))[0].status).toBe('ok');
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response('{}', { status: 402 });
    }) as typeof fetch;
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const first = await dataForSeoVolumes(T, ['fontanero barcelona'], 'Spain', 'es').catch((e) => e);
    const second = await dataForSeoVolumes(T, ['fontanero barcelona'], 'Spain', 'es').catch((e) => e);
    const about = (m: { mock: { calls: unknown[][] } }) => m.mock.calls.filter((c) => String(c[0]).includes('DataForSEO')).length;
    const logged = { registro: about(err) + about(warn), info: about(info) };
    err.mockRestore();
    warn.mockRestore();
    info.mockRestore();
    expect(isProviderUnavailable(first)).toBe(true);
    expect(isProviderUnavailable(second)).toBe(true);
    expect(calls).toBe(1);
    expect(logged).toEqual({ registro: 0, info: 1 });
    const r = await row();
    expect(r.status).toBe('error');
    expect((r.config as { blockedUntil?: string }).blockedUntil).toBeTruthy();
    expect(r.lastError).toMatch(/sin saldo/);
    expect((await dataForSeoHealth(T))[0]).toMatchObject({ key: 'dataforseo', status: 'aviso', detail: expect.stringMatching(/sin saldo/) });
    // Vencida la pausa sin saldo nuevo, el aviso sigue abierto (no se cierra y se vuelve a abrir cada 6 h).
    await db.update(agtIntegrations).set({ config: { ...(r.config as object), blockedUntil: new Date(Date.now() - 1000).toISOString() } }).where(eq(agtIntegrations.id, r.id));
    expect((await dataForSeoHealth(T))[0].status).toBe('aviso');

    // «Probar» (sin cuenta) sale a la red aunque esté bloqueado; si va bien, guardar como conectada quita el bloqueo.
    globalThis.fetch = (async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ money: { balance: 12.5 } }] }] }), { status: 200 })) as typeof fetch;
    expect((await testDataForSeo({ login: 'prueba', password: 'prueba' })).ok).toBe(true);
    const { saveIntegration } = await import('@/lib/agentes/integrations');
    await saveIntegration(T, 'dataforseo', { login: 'prueba', password: 'prueba' }, { status: 'conectada' });
    expect((((await row()).config ?? {}) as { blockedUntil?: string }).blockedUntil).toBeUndefined();
  });

  it('unas credenciales no válidas (401) sí van al registro de errores', async () => {
    const { dataForSeoHealth, dataForSeoVolumes, saveIntegration } = await import('@/lib/agentes/integrations');
    globalThis.fetch = (async () => new Response('{}', { status: 401 })) as typeof fetch;
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await dataForSeoVolumes(T, ['fontanero barcelona'], 'Spain', 'es').catch((x) => x);
    const logged = err.mock.calls.filter((c) => String(c[0]).includes('credenciales no válidas')).length;
    err.mockRestore();
    expect(logged).toBe(1);
    expect((await dataForSeoHealth(T))[0].status).toBe('aviso');
    await saveIntegration(T, 'dataforseo', { login: 'prueba', password: 'prueba' }, { status: 'conectada' });
    expect((await dataForSeoHealth(T))[0].status).toBe('ok');
  });

  it('un 403 NO bloquea (puede ser una API no contratada)', async () => {
    const { dataForSeoVolumes } = await import('@/lib/agentes/integrations');
    globalThis.fetch = (async () => new Response('{}', { status: 403 })) as typeof fetch;
    const e = await dataForSeoVolumes(T, ['fontanero barcelona'], 'Spain', 'es').catch((x) => x);
    expect(isProviderUnavailable(e)).toBe(false);
    expect((((await row()).config ?? {}) as { blockedUntil?: string }).blockedUntil).toBeUndefined();
  });

  it('volumen: pide la búsqueda limpia, devuelve por la original y quita la que DataForSEO rechaza', async () => {
    const { dataForSeoVolumes } = await import('@/lib/agentes/integrations');
    const sent: string[][] = [];
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const kws = (JSON.parse(String(init?.body))[0] as { keywords: string[] }).keywords;
      sent.push(kws);
      if (kws.includes('palabra mala')) return new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 40501, status_message: "Invalid Field: 'keywords'. Keyword text has invalid characters or symbols: 'palabra mala'." }] }), { status: 200 });
      return new Response(JSON.stringify({ status_code: 20000, cost: 0.05, tasks: [{ status_code: 20000, result: kws.map((k) => ({ keyword: k, search_volume: 90 })) }] }), { status: 200 });
    }) as typeof fetch;
    const r = await dataForSeoVolumes(T, ['Reforma integral de oficinas (página principal).', 'palabra mala', 'qué pintura me sirve para una escalera de fierro que está afuera'], 'Spain', 'es');
    expect(sent).toHaveLength(2);
    expect(sent[0]).toEqual(['Reforma integral de oficinas página principal', 'palabra mala']);
    expect(r.volumes.get('reforma integral de oficinas (página principal).')).toBe(90);
    expect(r.volumes.has('palabra mala')).toBe(false);
    expect(r.volumes.has('qué pintura me sirve para una escalera de fierro que está afuera')).toBe(false);
  });
});
