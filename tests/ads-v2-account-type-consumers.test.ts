import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// R9 · D1: consumidores del tipo de cuenta contra la BD aislada. Tenants propios (borrados al final), cuentas reales no
// simuladas sin cliente (no hay CRM que leer). Nada sale a la red: si algo lo intentara, estos mocks lanzan.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/core/crawler', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core/crawler')>()),
  safeFetcher: vi.fn(async () => {
    throw new Error('red prohibida en esta prueba');
  })
}));
vi.mock('@/lib/core/net', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/core/net')>()),
  resolvesPublic: vi.fn(async () => {
    throw new Error('DNS prohibido en esta prueba');
  })
}));
vi.mock('@/lib/ads/sync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/sync')>()),
  syncSchedules: vi.fn(async () => {
    throw new Error('programación prohibida en esta prueba');
  })
}));

import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsLandingUrls, tenants, type AdsAccount } from '@/lib/db/schema';
import { detectCommercial } from '@/lib/ads/detect-commercial';
import { resumenPanel } from '@/lib/ads/resumen-panel';
import { landingCard } from '@/lib/ads/resumen-panel-rules';
import { accountSignalsView } from '@/lib/ads/signals';
import { buildAccountInput } from '@/lib/ads/findings';
import { replayHistory } from '@/lib/ads/replay';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/finding-rules';

const ISOLATED_DB = /^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/;
const NOW = new Date('2026-12-21T11:00:00Z');
const SEEN = new Date('2026-12-01T10:00:00Z');
const FORM_URL = 'https://shop.example/form';
const DOWN_URL = 'https://shop.example/caida';

type Type = 'contactos' | 'tienda' | null;
type Case = { name: string; type: Type; seen: Date | null; eligible: boolean };
const CASES: Case[] = [
  { name: 'contactos con formulario visto', type: 'contactos', seen: SEEN, eligible: true },
  { name: 'contactos sin formulario visto', type: 'contactos', seen: null, eligible: true },
  { name: 'tienda con formulario visto', type: 'tienda', seen: SEEN, eligible: false },
  { name: 'sin tipo con formulario visto', type: null, seen: SEEN, eligible: true },
  { name: 'sin tipo sin formulario visto', type: null, seen: null, eligible: false }
];

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('ads · consumidores del tipo de cuenta (D1 · R9)', () => {
  const created: string[] = [];
  const accounts = new Map<string, AdsAccount>();
  let tenantA = '';
  let tenantB = '';
  let seq = 0;

  async function newAccount(type: Type, seen: Date | null): Promise<AdsAccount> {
    const [acc] = await db
      .insert(adsAccounts)
      .values({ tenantId: tenantA, customerId: String(9100000000 + ++seq), name: `Cuenta ficticia ${seq}`, status: 'ENABLED', tracked: true, simulated: false, isTest: false, clientId: null, currency: 'EUR', timeZone: 'Europe/Madrid', accountType: type })
      .returning();
    const common = { tenantId: tenantA, accountId: acc.id, clicks7d: 30, lastSeenAt: NOW, lastCheckAt: NOW, campaignNativeIds: ['1'] };
    await db.insert(adsLandingUrls).values([
      { ...common, url: FORM_URL, urlNormalized: 'shop.example/form', cost7d: '70', lastCheckOk: true, lastCheckStatus: '200', consecutiveFailures: 0, formStatus: 'sin_formulario', formFailures: 3, formCheckedAt: NOW, formSeenAt: seen, formSummary: { forms: 0, actionHosts: [] } },
      { ...common, url: DOWN_URL, urlNormalized: 'shop.example/caida', cost7d: '50', lastCheckOk: false, lastCheckStatus: '404', consecutiveFailures: 2 }
    ]);
    return acc;
  }

  const formRow = async (accountId: string) =>
    (await db.select().from(adsLandingUrls).where(and(eq(adsLandingUrls.accountId, accountId), eq(adsLandingUrls.url, FORM_URL))).limit(1))[0];

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !ISOLATED_DB.test(new URL(url).pathname)) throw new Error('ads-v2-account-type-consumers: POSTGRES_URL no apunta a una BD aislada de pruebas; no se escribe nada.');
    for (const tag of ['a', 'b']) {
      const [t] = await db.insert(tenants).values({ name: `Tenant ficticio consumidores ${tag}`, slug: `test-tipo-cons-${tag}-${crypto.randomUUID()}` }).returning();
      created.push(t.id);
    }
    [tenantA, tenantB] = created;
    for (const c of CASES) accounts.set(c.name, await newAccount(c.type, c.seen));
  });

  afterAll(async () => {
    for (const id of created) await db.delete(tenants).where(eq(tenants.id, id));
  });

  it.each(CASES)('detectCommercial ($name): fallos de formulario solo si son evidencia elegible; la página caída siempre', async (c) => {
    const ops = (await detectCommercial(tenantA, accounts.get(c.name)!.id, NOW)).flatMap((d) => d.ops);
    expect(ops).toContain(57);
    expect(ops.includes(56)).toBe(c.eligible);
  });

  it.each(CASES)('resumenPanel ($name): la página caída siempre es problema; el formulario solo si es elegible', async (c) => {
    const panel = await resumenPanel(tenantA, accounts.get(c.name)!.id, NOW);
    expect(panel.landings).not.toBeNull();
    const rows = panel.landings!;
    const form = rows.find((r) => r.url === FORM_URL)!;
    const down = rows.find((r) => r.url === DOWN_URL)!;
    expect(down).toMatchObject({ ok: false, failures: 2 });
    if (c.eligible) expect(form).toMatchObject({ formStatus: 'sin_formulario', formFailures: 3 });
    else expect(form).toMatchObject({ formStatus: 'no_comprobable', formFailures: 0, endpointOk: null });
    expect(landingCard(rows, NOW).problems).toHaveLength(c.eligible ? 2 : 1);
  });

  it.each(CASES)('accountSignalsView ($name): tienda sin formularios; ausencia solo con evidencia elegible', async (c) => {
    const view = await accountSignalsView(tenantA, accounts.get(c.name)!.id, NOW);
    expect(view).not.toBeNull();
    if (c.type === 'tienda') return expect(view!.forms).toEqual([]);
    const f = view!.forms.find((x) => x.url === 'shop.example/form')!;
    if (c.eligible) expect(f).toMatchObject({ status: 'sin_formulario', failures: 3 });
    else expect(f).toMatchObject({ status: 'no_comprobable', failures: 0, changedAt: null });
  });

  it('las lecturas no cambian lo guardado', async () => {
    for (const c of CASES) {
      const r = await formRow(accounts.get(c.name)!.id);
      expect(r).toMatchObject({ formStatus: 'sin_formulario', formFailures: 3 });
      expect(r.formSeenAt?.getTime() ?? null).toBe(c.seen?.getTime() ?? null);
    }
  });

  it('otro tenant no ve la cuenta', async () => {
    const id = accounts.get(CASES[0].name)!.id;
    expect(await accountSignalsView(tenantB, id, NOW)).toBeNull();
    expect(await detectCommercial(tenantB, id, NOW)).toEqual([]);
  });

  it('buildAccountInput y replayHistory propagan el tipo de cuenta', async () => {
    const acc = accounts.get('tienda con formulario visto')!;
    const input = await buildAccountInput(tenantA, acc, NOW, null, []);
    expect(input.accountType).toBe('tienda');
    expect(input.accountId).toBe(acc.id);
    const { h } = await replayHistory(tenantA, acc, NOW, { ...DEFAULT_THRESHOLDS });
    expect(h.accountType).toBe('tienda');
    const unknown = accounts.get('sin tipo sin formulario visto')!;
    expect((await buildAccountInput(tenantA, unknown, NOW, null, [])).accountType).toBeNull();
  });
});
