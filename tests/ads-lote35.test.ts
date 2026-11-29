// Módulo Google Ads · lote 3.5 «antes de conectar» (docs/ads/REVISION-FABLE-TANDA3.md, B2, B3, B4 y P1-4; diseño:
// «Tanda 3.5: bloqueantes de la revisión experta» en DISENO-TECNICO-ADS.md). B1, E6 y E7 se prueban en
// ads-calibracion.test.ts; la línea del parte (B3) y los códigos de credencial (B2), en ads-avisos-llegan.test.ts.
//  - Reglas puras: alcance del error de credencial, «todas ciegas» con 2 cuentas, el parte del dueño nunca en «Nada» y la
//    cifra del parte en sombra.
//  - Con la base de datos (un tenant de prueba propio que se borra al terminar): la regla 15 desde el planificador sin
//    descarga encolada (B4) y Salud con una cuenta desvinculada frente a todas (B2). Sin red: no se llama a Google.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindings, adsRuleRuns, adsSettings, adsSyncState, tenants } from '@/lib/db/schema';
import { credentialScope, isHalfBlind, isKeyError, parteChannels, shadowCountsLine } from '@/lib/ads/avisos-rules';
import { CORE_SOURCES } from '@/lib/ads/rules';

const PERM = 'La cuenta de servicio no tiene acceso a esa cuenta. [authorizationError.USER_PERMISSION_DENIED]';

describe('B2 · alcance del error de credencial y «todas ciegas»', () => {
  it('la clave o el token frente a un permiso de una cuenta', () => {
    expect(isKeyError('[authenticationError.OAUTH_TOKEN_REVOKED]')).toBe(true);
    expect(isKeyError('[oauth.invalid_grant]')).toBe(true);
    expect(isKeyError('[authenticationError.CUSTOMER_NOT_FOUND]')).toBe(false);
    expect(isKeyError(PERM)).toBe(false);
  });

  it('una cuenta desvinculada de 2 no es global; las 2, la MCC o el token, sí', () => {
    const acc = (name: string, ...errors: (string | null)[]) => ({ name, errors });
    expect(credentialScope({ mccError: null, accounts: [acc('A', PERM), acc('B', null)], total: 2 })).toEqual({ global: false, accounts: ['A'] });
    expect(credentialScope({ mccError: null, accounts: [acc('A', PERM), acc('B', PERM)], total: 2 })?.global).toBe(true);
    expect(credentialScope({ mccError: PERM, accounts: [acc('A', null), acc('B', null)], total: 2 })?.global).toBe(true);
    expect(credentialScope({ mccError: null, accounts: [acc('A', '[oauth.invalid_grant]'), acc('B', null)], total: 2 })?.global).toBe(true);
    // Con 25 cuentas, 12 desvinculadas no son media cartera; 13, sí.
    const many = (n: number) => Array.from({ length: 25 }, (_, i) => acc(`C${i}`, i < n ? PERM : null));
    expect(credentialScope({ mccError: null, accounts: many(12), total: 25 })?.global).toBe(false);
    expect(credentialScope({ mccError: null, accounts: many(13), total: 25 })?.global).toBe(true);
    expect(credentialScope({ mccError: null, accounts: [acc('A', '[queryError.X]')], total: 1 })).toBeNull();
  });

  it('con 2 cuentas, las 2 ciegas es crítico; 1 de 2 no; con 4 o más, la mitad', () => {
    expect(isHalfBlind(2, 2)).toBe(true);
    expect(isHalfBlind(2, 1)).toBe(false);
    expect(isHalfBlind(3, 3)).toBe(true);
    expect(isHalfBlind(3, 2)).toBe(false);
    expect(isHalfBlind(1, 1)).toBe(false);
    expect(isHalfBlind(4, 2)).toBe(true);
    expect(isHalfBlind(25, 12)).toBe(false);
    expect(isHalfBlind(25, 13)).toBe(true);
  });
});

describe('B3 y P1-4 · el parte del dueño', () => {
  it('el dueño con «Nada» recibe el parte por Telegram (lleva el estado de la herramienta); una persona, no', () => {
    expect(parteChannels('dueno', [{ target: 'dueno', parteChannels: '' }])).toEqual({ telegram: true, email: false });
    expect(parteChannels('dueno', [{ target: 'dueno', parteChannels: 'email' }])).toEqual({ telegram: false, email: true });
    expect(parteChannels('p:x', [{ target: 'p:x', parteChannels: '' }])).toEqual({ telegram: false, email: false });
  });

  it('en sombra: hallazgos nuevos de las últimas 24 h y cuántos habrían interrumpido', () => {
    const now = new Date('2026-11-30T08:00:00Z');
    const h = (hoursAgo: number, channel: string) => ({ episodeStartedAt: new Date(now.getTime() - hoursAgo * 3_600_000), channel });
    expect(shadowCountsLine([h(2, 'parte'), h(5, 'interrupcion'), h(23, 'parte'), h(30, 'interrupcion')], now)).toBe('En las últimas 24 h: 3 hallazgos nuevos en Hoy; 1 habría sido interrupción.');
    expect(shadowCountsLine([h(30, 'parte')], now)).toBe('En las últimas 24 h no salió ningún hallazgo nuevo.');
  });
});

describe('B4 y B2 con la base de datos', () => {
  const SLUG = 'prueba-ads-lote35';
  let tid = '';
  const ids: Record<string, string> = {};
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  const fresh = async (accountId: string, over: { lastOkAt?: Date | null; consecutiveFailures?: number; lastError?: string | null } = {}) => {
    for (const source of CORE_SOURCES) {
      await db
        .insert(adsSyncState)
        .values({ tenantId: tid, scopeKey: accountId, accountId, source, lastOkAt: over.lastOkAt === undefined ? new Date() : over.lastOkAt, consecutiveFailures: over.consecutiveFailures ?? 0, lastError: over.lastError ?? null, expectedEveryMinutes: 360 })
        .onConflictDoUpdate({ target: [adsSyncState.tenantId, adsSyncState.scopeKey, adsSyncState.source], set: { lastOkAt: over.lastOkAt === undefined ? new Date() : over.lastOkAt, consecutiveFailures: over.consecutiveFailures ?? 0, lastError: over.lastError ?? null } });
    }
  };

  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba lote 3.5', slug: SLUG }).returning();
    tid = t.id;
    await db.insert(adsSettings).values({ tenantId: tid, authMode: 'service_account', alertsEnabled: false, syncEnabled: true });
    for (const n of [1, 2]) {
      const [a] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: `99900035${String(n).padStart(2, '0')}`, name: `Lote35 ${n}`, tracked: true, firstSeenAt: new Date(Date.now() - 3 * 86_400_000) }).returning();
      ids[`a${n}`] = a.id;
    }
  }, 60_000);

  afterAll(async () => {
    await cleanup();
  });

  it('B4: la regla 15 se evalúa desde el planificador sin descarga encolada, y se resuelve cuando vuelven los datos', async () => {
    const { evaluateSourceHealth } = await import('@/lib/ads/findings');
    await fresh(ids.a1);
    // La cuenta 2 no tiene ninguna descarga (procesos parados): nadie encolaría su evaluación.
    expect(await evaluateSourceHealth(tid)).toEqual({ accounts: 2, findings: 1 });
    const open = await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.kind, 'fuente_sin_datos')));
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ accountId: ids.a2, causeKey: `fuente:${ids.a2}`, status: 'abierto', channel: 'interrupcion', recipient: 'tecnico' });
    const runs = await db.select().from(adsRuleRuns).where(and(eq(adsRuleRuns.tenantId, tid), eq(adsRuleRuns.rule, 'fuente_sin_datos')));
    expect(runs.map((r) => r.outcome).sort()).toEqual(['hallazgo', 'ok']);
    // Vuelven los datos: se resuelve.
    await fresh(ids.a2);
    expect(await evaluateSourceHealth(tid)).toEqual({ accounts: 2, findings: 0 });
    const [after] = await db.select().from(adsFindings).where(eq(adsFindings.id, open[0].id));
    expect(after.status).toBe('resuelto');
  }, 60_000);

  it('B2: en Salud, una cuenta desvinculada es «aviso» con su nombre; las dos, «crítico» y «afecta a todas»', async () => {
    const { adsHealth } = await import('@/lib/ads/health');
    const old = new Date(Date.now() - 3 * 86_400_000);
    await fresh(ids.a1);
    await fresh(ids.a2, { lastOkAt: old, consecutiveFailures: 3, lastError: PERM });
    let main = (await adsHealth(tid)).find((c) => c.key === 'ads')!;
    expect(main.status).toBe('aviso');
    expect(main.detail).toMatch(/La cuenta Lote35 2 ya no es accesible desde la MCC/);
    expect(main.detail).not.toMatch(/afecta a todas/);
    await fresh(ids.a1, { lastOkAt: old, consecutiveFailures: 3, lastError: PERM });
    main = (await adsHealth(tid)).find((c) => c.key === 'ads')!;
    expect(main.status).toBe('critico');
    expect(main.detail).toMatch(/afecta a todas las cuentas/);
    expect(main.detail).toMatch(/Ninguna cuenta se está comprobando/);
  }, 60_000);

  it('B2: con 2 cuentas atrasadas (sin error de credencial), las dos ciegas ya es crítico', async () => {
    const { adsHealth } = await import('@/lib/ads/health');
    const old = new Date(Date.now() - 3 * 86_400_000);
    await fresh(ids.a1, { lastOkAt: old });
    await fresh(ids.a2, { lastOkAt: old });
    const main = (await adsHealth(tid)).find((c) => c.key === 'ads')!;
    expect(main.status).toBe('critico');
    // Una sola atrasada: aviso.
    await fresh(ids.a1);
    expect((await adsHealth(tid)).find((c) => c.key === 'ads')!.status).toBe('aviso');
  }, 60_000);
});
