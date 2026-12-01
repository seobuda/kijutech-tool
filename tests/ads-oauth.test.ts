// Módulo Google Ads · «Conectar con Google» (OAuth) y descubrimiento de cuentas (30 nov 2026; diseño «Conexión OAuth y
// bloqueo de escrituras»).
//  - Reglas puras: rutas de acceso deterministas (gestora de arriba, después id menor, acceso directo al final), cuentas
//    canceladas y de prueba fuera; estado firmado sin valor de reserva; PKCE; dirección de Google sin
//    include_granted_scopes; correo del id_token; destinos permitidos del cliente.
//  - Integraciones de Agentes (G1): rechazan un token con el permiso de Google Ads y ya no piden include_granted_scopes.
//  - Con la base de datos real en modo simulado (sin salir a internet): conectar, descubrir, elegir cuentas, una MCC que
//    deja de dar acceso (se prueba la ruta siguiente y se recuerda), código caducado y desconectar.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsOauthDiscovery, adsSettings, tenants } from '@/lib/db/schema';
import { mainManager, planDiscovery } from '@/lib/ads/oauth-rules';
import { adsAuthUrl, grantedAdwords, oauthErrorCode, pkcePair, sameOrigin, signAdsState, verifyAdsState } from '@/lib/ads/oauth';
import { ADS_ALLOWED_DESTINATIONS, emailFromIdToken } from '@/lib/ads/client';
import { googleAuthUrl, hasForbiddenScope } from '@/lib/agentes/integrations';
import type { ClientAccount } from '@/lib/ads/queries';

const acc = (id: string, level: number, extra: Partial<ClientAccount> = {}): ClientAccount => ({ customerId: id, name: `C${id.slice(-2)}`, currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', manager: false, test: false, level, ...extra });

describe('Google Ads · OAuth: reglas puras', () => {
  it('la CSP deja que el formulario de «Conectar con Google» redirija al consentimiento de Google (y a nada más)', async () => {
    const { readFileSync } = await import('node:fs');
    const cfg = readFileSync(new URL('../next.config.ts', import.meta.url), 'utf8');
    const formAction = /value: "[^"]*form-action ([^;"]+)/.exec(cfg)?.[1].trim();
    expect(formAction).toBe("'self' https://accounts.google.com");
  });

  it('rutas deterministas: la gestora de arriba primero, después id menor, el acceso directo al final; canceladas y de prueba fuera', () => {
    const A = '1000000000'; // MCC de arriba
    const B = '2000000000'; // sub-MCC (cuelga de A) también con acceso directo
    const C = '0500000000'; // otra MCC de arriba con id menor
    const trees = new Map<string, ClientAccount[]>([
      [A, [acc(A, 0, { manager: true }), acc(B, 1, { manager: true }), acc('1111111111', 1), acc('2222222222', 2), acc('3333333333', 1, { status: 'CANCELED' }), acc('4444444444', 1, { test: true })]],
      [B, [acc(B, 0, { manager: true }), acc('2222222222', 1)]],
      [C, [acc(C, 0, { manager: true }), acc('1111111111', 1)]],
      ['5555555555', [acc('5555555555', 0)]],
      ['1111111111', [acc('1111111111', 0)]]
    ]);
    const r = planDiscovery([B, A, '5555555555', C, '1111111111'], trees);
    const by = new Map(r.accounts.map((a) => [a.customerId, a]));
    expect([...by.keys()].sort()).toEqual(['1111111111', '2222222222', '5555555555']);
    // Dos gestoras de arriba (C y A): la de id menor primero; el acceso directo al final.
    expect(by.get('1111111111')!.routes).toEqual([C, A, '1111111111']);
    expect(by.get('2222222222')!.routes).toEqual([A, B]);
    expect(by.get('5555555555')!.routes).toEqual(['5555555555']);
    expect(r.hidden.map((h) => h.why).sort()).toEqual(['cuenta canceled', 'cuenta de prueba']);
    expect(r.managers.find((m) => m.customerId === B)?.top).toBe(false);
    expect(mainManager(r)).toBe(A);
    // Mismo resultado con otro orden de entrada.
    expect(planDiscovery([A, C, '1111111111', B, '5555555555'], trees).accounts.map((a) => a.routes)).toEqual(r.accounts.map((a) => a.routes));
  });

  it('estado firmado con AUTH_SECRET (sin valor de reserva), ligado a cuenta y persona, 10 minutos', () => {
    const prev = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'secreto-de-prueba-largo-123456';
    try {
      const s = signAdsState('t1', 7, 1_000_000);
      expect(verifyAdsState(s, 1_000_000 + 60_000)).toEqual({ tenantId: 't1', userId: 7 });
      expect(verifyAdsState(s, 1_000_000 + 11 * 60_000)).toBeNull();
      expect(verifyAdsState(`${s}x`, 1_000_000)).toBeNull();
      const [b64, sig] = s.split('.');
      const forged = Buffer.from(Buffer.from(b64, 'base64url').toString().replace('t1', 't2')).toString('base64url');
      expect(verifyAdsState(`${forged}.${sig}`, 1_000_000)).toBeNull();
      delete process.env.AUTH_SECRET;
      expect(() => signAdsState('t1', 7)).toThrow();
    } finally {
      if (prev === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prev;
    }
  });

  it('PKCE S256, permisos de Google Ads + correo, sin include_granted_scopes; errores traducidos', () => {
    const { verifier, challenge } = pkcePair();
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    const url = new URL(adsAuthUrl('abc.apps.googleusercontent.com', 'st', challenge, { redirectUri: 'https://x.test/api/ads/google/callback' }));
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/adwords openid email');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.has('include_granted_scopes')).toBe(false);
    expect(grantedAdwords(['openid', 'email'])).toBe(false);
    expect(grantedAdwords(['https://www.googleapis.com/auth/adwords'])).toBe(true);
    expect(oauthErrorCode('redirect_uri_mismatch')).toBe('redirect_uri_mismatch');
    expect(oauthErrorCode('<script>')).toBe('error');
  });

  it('correo del id_token; el cliente solo deja salir a cuatro destinos', () => {
    const tok = `x.${Buffer.from(JSON.stringify({ email: 'Enric@Kijutech.com', email_verified: true })).toString('base64url')}.y`;
    expect(emailFromIdToken(tok)).toEqual({ email: 'enric@kijutech.com', verified: true });
    expect(emailFromIdToken('basura')).toEqual({ email: null, verified: false });
    expect(ADS_ALLOWED_DESTINATIONS).toHaveLength(4);
    expect(ADS_ALLOWED_DESTINATIONS.join(' ')).toMatch(/googleAds:searchStream/);
    expect(ADS_ALLOWED_DESTINATIONS.join(' ')).toMatch(/GET .*listAccessibleCustomers/);
    expect(ADS_ALLOWED_DESTINATIONS.join(' ')).toMatch(/googleAds:mutate/);
    expect(ADS_ALLOWED_DESTINATIONS.join(' ')).toMatch(/oauth2/);
  });

  it('G1: Integraciones de Agentes rechaza el permiso de Google Ads y no pide include_granted_scopes', () => {
    expect(hasForbiddenScope('https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/adwords')).toBe(true);
    expect(hasForbiddenScope('https://www.googleapis.com/auth/webmasters.readonly')).toBe(false);
    expect(new URL(googleAuthUrl('id', 'st')).searchParams.has('include_granted_scopes')).toBe(false);
  });

  it('«Conectar con Google» solo arranca desde el propio panel (mismo origen), nunca desde un enlace externo', () => {
    const req = (h: Record<string, string>) => new Request('https://panel.test/api/ads/google/conectar', { method: 'POST', headers: h });
    expect(sameOrigin(req({ 'sec-fetch-site': 'same-origin' }), 'https://panel.test')).toBe(true);
    expect(sameOrigin(req({ 'sec-fetch-site': 'cross-site' }), 'https://panel.test')).toBe(false);
    expect(sameOrigin(req({ origin: 'https://panel.test' }), 'https://panel.test')).toBe(true);
    expect(sameOrigin(req({ origin: 'https://malo.test' }), 'https://panel.test')).toBe(false);
    expect(sameOrigin(req({}), 'https://panel.test')).toBe(false);
  });
});

describe('Google Ads · OAuth con la base de datos (modo simulado, sin internet)', () => {
  const SLUG = 'prueba-ads-oauth';
  let tid = '';
  const user = { id: 0, name: 'Prueba', email: 'prueba@kijutech.com' };
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads OAuth', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    user.id = Number(u?.id ?? 0);
  }, 60_000);
  afterAll(async () => {
    const { simDenyLogin } = await import('@/lib/ads/sim');
    simDenyLogin(null);
    await cleanup();
  });
  const fetchSpy = vi.spyOn(globalThis, 'fetch');

  it('conectar, descubrir, elegir cuentas, ruta de reserva, código caducado y desconectar', async () => {
    const { saveCredentials, completeOAuth, connectionFor, disconnectOAuth, loadPublicSettings } = await import('@/lib/ads/settings');
    const { discoverOAuthAccounts, oauthPickerView, saveAccountChoice } = await import('@/lib/ads/oauth-discovery');
    const { runQuery } = await import('@/lib/ads/client');
    const { Q } = await import('@/lib/ads/queries');
    const { SIM_MCC, SIM_OAUTH_EMAIL, SIM_SUB_MCC, simDenyLogin } = await import('@/lib/ads/sim');
    fetchSpy.mockClear();
    await saveCredentials(tid, 'SIM', 'prueba');
    // Código que no vale: no conecta.
    expect((await completeOAuth(tid, user, 'otro', 'v')).code).toBe('invalid_grant');
    const r = await completeOAuth(tid, user, 'sim', 'v');
    expect(r).toMatchObject({ code: 'ok', email: SIM_OAUTH_EMAIL });
    const pub = await loadPublicSettings(tid);
    expect(pub.oauth).toMatchObject({ connected: true, email: SIM_OAUTH_EMAIL });
    expect(JSON.stringify(pub)).not.toMatch(/sim-refresh-token|RefreshToken|oauthClientSecret/);

    const d = await discoverOAuthAccounts(tid);
    // Las cinco cuentas activas (la sexta está cancelada; la cuenta cancelada y la de prueba de la MCC, fuera).
    expect(d.visible).toBe(5);
    const rows = await db.select().from(adsOauthDiscovery).where(eq(adsOauthDiscovery.tenantId, tid));
    const route = new Map(rows.map((x) => [x.customerId, x.loginRoutes]));
    expect(route.get('9990000001')).toEqual([SIM_MCC, '9990000001']);
    expect(route.get('9990000002')).toEqual([SIM_MCC, SIM_SUB_MCC]);
    expect(route.get('9990000003')).toEqual([SIM_MCC]);
    expect(route.has('9990000006')).toBe(false);
    expect(route.has('9990000097')).toBe(false);

    // «Guardar conexión» con dos: se siguen con su ruta; las demás no se dan de alta.
    const c = await saveAccountChoice(tid, ['999-000-0001', '9990000002']);
    expect(c).toMatchObject({ followed: 2 });
    const saved = await db.select().from(adsAccounts).where(eq(adsAccounts.tenantId, tid));
    expect(saved.filter((a) => a.tracked).map((a) => a.customerId).sort()).toEqual(['9990000001', '9990000002']);
    expect(saved.find((a) => a.customerId === '9990000002')!.loginCustomerId).toBe(SIM_MCC);
    expect((await oauthPickerView(tid)).rows.filter((x) => x.tracked)).toHaveLength(2);

    // La MCC principal deja de dar acceso: se prueba la ruta siguiente (la sub-MCC) y se recuerda.
    simDenyLogin(SIM_MCC);
    const { conn } = await connectionFor(tid);
    expect((await runQuery(conn!, '9990000002', Q.customer())).length).toBeGreaterThan(0);
    simDenyLogin(null);
    const [after] = await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, '9990000002')));
    expect(after.loginCustomerId).toBe(SIM_SUB_MCC);
    expect(after.loginRoutes).toEqual([SIM_SUB_MCC, SIM_MCC]);

    // 1 dic 2026: si Google no deja leer NINGUNA de las cuentas que ve el correo (nivel de prueba del proyecto), se para y
    // se dice por qué, en vez de guardar una lista de números sin nombre; lo descubierto antes se queda.
    const before = (await db.select().from(adsOauthDiscovery).where(eq(adsOauthDiscovery.tenantId, tid))).length;
    const { simAccessibleCustomers } = await import('@/lib/ads/sim');
    for (const id of simAccessibleCustomers()) simDenyLogin(id);
    await expect(discoverOAuthAccounts(tid)).rejects.toThrow(/no leer ninguna/);
    simDenyLogin(null);
    expect((await db.select().from(adsOauthDiscovery).where(eq(adsOauthDiscovery.tenantId, tid))).length).toBe(before);
    // Si solo falla una, se sigue con el resto y se dice el motivo.
    simDenyLogin(SIM_SUB_MCC);
    const partial = await discoverOAuthAccounts(tid);
    simDenyLogin(null);
    expect(partial.failed).toHaveLength(1);
    expect(partial.failedReason).toMatch(/acceso/);

    // Desconectar borra el permiso (en simulado no sale a internet).
    await disconnectOAuth(tid, 'prueba');
    const [row] = await db.select().from(adsSettings).where(eq(adsSettings.tenantId, tid));
    expect(row.connectionKind).toBeNull();
    expect(row.oauthRefreshTokenEncrypted).toBeNull();
    expect(row.oauthEmail).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 120_000);
});
