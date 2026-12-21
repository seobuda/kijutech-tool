import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Tipo de cuenta (R9 · ADS-V2-D1-TIPO). Pruebas contra la BD aislada: tenants propios creados aquí y borrados al final.
// Solo se evitan efectos ajenos (programación de descargas y cierre de hallazgos); store y db son los reales.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/ads/sync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/sync')>()),
  syncSchedules: vi.fn(async () => undefined)
}));
vi.mock('@/lib/ads/findings-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/findings-store')>()),
  closeAccountFindings: vi.fn(async () => undefined)
}));

import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, clients, tenants, type AdsAccount } from '@/lib/db/schema';
import { setAccountType } from '@/lib/ads/account-setup';
import { updateAccount, upsertAccount } from '@/lib/ads/store';

const ISOLATED_DB = /^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/;

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('ads · tipo de cuenta (contactos | tienda | sin elegir)', () => {
  const createdTenantIds: string[] = [];
  let tenantA = '';
  let tenantB = '';
  let clientA = '';
  let seq = 0;
  const fakeCustomerId = () => String(9000000000 + ++seq);

  async function newAccount(tenantId: string, extra: Partial<typeof adsAccounts.$inferInsert> = {}): Promise<AdsAccount> {
    const [row] = await db
      .insert(adsAccounts)
      .values({ tenantId, customerId: fakeCustomerId(), ...extra })
      .returning();
    return row;
  }

  async function readRow(id: string): Promise<AdsAccount> {
    const [row] = await db.select().from(adsAccounts).where(eq(adsAccounts.id, id)).limit(1);
    return row;
  }

  async function pgErrorCode(run: () => Promise<unknown>): Promise<string | null> {
    try {
      await run();
      return null;
    } catch (e) {
      const err = e as { code?: string; cause?: { code?: string } };
      return err.code ?? err.cause?.code ?? 'sin-codigo';
    }
  }

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !ISOLATED_DB.test(new URL(url).pathname)) {
      throw new Error('ads-v2-account-type: POSTGRES_URL no apunta a una BD aislada de pruebas; no se escribe nada.');
    }
    const [a] = await db.insert(tenants).values({ name: 'Tenant ficticio tipo A', slug: `test-tipo-a-${crypto.randomUUID()}` }).returning();
    createdTenantIds.push(a.id);
    const [b] = await db.insert(tenants).values({ name: 'Tenant ficticio tipo B', slug: `test-tipo-b-${crypto.randomUUID()}` }).returning();
    createdTenantIds.push(b.id);
    tenantA = a.id;
    tenantB = b.id;
    const [c] = await db.insert(clients).values({ tenantId: tenantA, name: 'Cliente ficticio' }).returning();
    clientA = c.id;
  });

  afterAll(async () => {
    for (const id of createdTenantIds) await db.delete(tenants).where(eq(tenants.id, id));
  });

  it('una cuenta nueva nace sin tipo (null), sin valor por defecto', async () => {
    const acc = await newAccount(tenantA);
    expect(acc.accountType).toBeNull();
    expect((await readRow(acc.id)).accountType).toBeNull();
  });

  it('la sincronización da de alta cuentas nuevas sin tipo, aunque el nombre sugiera uno', async () => {
    for (const name of ['Tienda online ficticia', 'Contactos ficticios', null]) {
      const { account, created } = await upsertAccount(tenantA, {
        customerId: fakeCustomerId(), name, currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: false
      });
      expect(created).toBe(true);
      expect(account.accountType).toBeNull();
    }
  });

  it('el setter guarda contactos, tienda y vuelve a sin elegir con null', async () => {
    const acc = await newAccount(tenantA);
    expect(await setAccountType(tenantA, acc.id, 'contactos')).toEqual({ ok: true });
    expect((await readRow(acc.id)).accountType).toBe('contactos');
    expect(await setAccountType(tenantA, acc.id, 'tienda')).toEqual({ ok: true });
    expect((await readRow(acc.id)).accountType).toBe('tienda');
    expect(await setAccountType(tenantA, acc.id, null)).toEqual({ ok: true });
    expect((await readRow(acc.id)).accountType).toBeNull();
  });

  it('rechaza cualquier otro valor y no toca la fila', async () => {
    const acc = await newAccount(tenantA);
    await setAccountType(tenantA, acc.id, 'contactos');
    const before = await readRow(acc.id);
    const invalid: unknown[] = ['Tienda', 'TIENDA', ' tienda', 'tienda ', '', 'ventas', 'leads', undefined, 0, 1, true, false, {}, ['tienda'], { value: 'tienda' }];
    for (const value of invalid) {
      const res = await setAccountType(tenantA, acc.id, value);
      expect(res.ok, `valor ${JSON.stringify(value)}`).toBe(false);
      if (!res.ok) expect(res.error).toEqual(expect.any(String));
    }
    expect(await readRow(acc.id)).toEqual(before);
  });

  it('no cambia una cuenta de otro tenant', async () => {
    const acc = await newAccount(tenantA);
    await setAccountType(tenantA, acc.id, 'contactos');
    const before = await readRow(acc.id);
    const res = await setAccountType(tenantB, acc.id, 'tienda');
    expect(res.ok).toBe(false);
    expect(await readRow(acc.id)).toEqual(before);
  });

  it('rechaza cuentas inexistentes o ids mal formados sin alterar las demás', async () => {
    const acc = await newAccount(tenantA);
    const before = await readRow(acc.id);
    for (const id of [crypto.randomUUID(), 'no-es-un-uuid', '', `${acc.id}x`]) {
      const res = await setAccountType(tenantA, id, 'tienda');
      expect(res.ok, `id ${id}`).toBe(false);
    }
    expect(await readRow(acc.id)).toEqual(before);
  });

  it('updateAccount con el tipo solo actúa dentro del tenant y no afecta a otras cuentas', async () => {
    const acc = await newAccount(tenantA);
    const sibling = await newAccount(tenantA);
    const before = await readRow(acc.id);
    await updateAccount(tenantB, acc.id, { accountType: 'tienda' });
    expect(await readRow(acc.id)).toEqual(before);
    await updateAccount(tenantA, acc.id, { accountType: 'tienda' });
    expect((await readRow(acc.id)).accountType).toBe('tienda');
    expect((await readRow(sibling.id)).accountType).toBeNull();
  });

  it('refrescar desde Google conserva el tipo elegido a mano y los datos manuales', async () => {
    const acc = await newAccount(tenantA, {
      name: 'Nombre antiguo ficticio', status: 'ENABLED', currency: 'EUR', timeZone: 'Europe/Madrid',
      tracked: true, clientId: clientA, linkedBy: 'manual', linkNote: 'nota ficticia'
    });
    await setAccountType(tenantA, acc.id, 'tienda');
    const { account, created } = await upsertAccount(tenantA, {
      customerId: acc.customerId, name: 'Nombre nuevo ficticio', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: false
    });
    expect(created).toBe(false);
    expect(account.id).toBe(acc.id);
    const after = await readRow(acc.id);
    expect(after.accountType).toBe('tienda');
    expect(after.name).toBe('Nombre nuevo ficticio');
    expect(after).toMatchObject({ tenantId: tenantA, customerId: acc.customerId, tracked: true, clientId: clientA, linkedBy: 'manual', linkNote: 'nota ficticia' });
  });

  it('fijar el tipo no cambia cliente, seguimiento ni identidad de la cuenta', async () => {
    const acc = await newAccount(tenantA, {
      name: 'Cuenta ficticia', status: 'ENABLED', currency: 'EUR', timeZone: 'Europe/Madrid',
      tracked: true, clientId: clientA, linkedBy: 'manual', linkNote: 'nota ficticia', autoTagging: true
    });
    const { accountType: _t0, updatedAt: _u0, ...stableBefore } = await readRow(acc.id);
    expect(await setAccountType(tenantA, acc.id, 'contactos')).toEqual({ ok: true });
    const { accountType, updatedAt: _u1, ...stableAfter } = await readRow(acc.id);
    expect(accountType).toBe('contactos');
    expect(stableAfter).toEqual(stableBefore);
  });

  it('la BD rechaza un tipo inválido escrito con SQL crudo (CHECK, SQLSTATE 23514)', async () => {
    const acc = await newAccount(tenantA);
    await setAccountType(tenantA, acc.id, 'contactos');
    const before = await readRow(acc.id);
    for (const bad of ['otro', 'Tienda', '']) {
      const code = await pgErrorCode(() => db.execute(sql`UPDATE ads_accounts SET account_type = ${bad} WHERE id = ${acc.id}`));
      expect(code, `update con ${JSON.stringify(bad)}`).toBe('23514');
    }
    const insertCode = await pgErrorCode(() =>
      db.execute(sql`INSERT INTO ads_accounts (tenant_id, customer_id, account_type) VALUES (${tenantA}, ${fakeCustomerId()}, 'ventas')`)
    );
    expect(insertCode).toBe('23514');
    expect(await readRow(acc.id)).toEqual(before);
    // La conexión sigue utilizable tras los rechazos (no hay transacción abortada compartida).
    expect(await setAccountType(tenantA, acc.id, 'tienda')).toEqual({ ok: true });
    expect((await readRow(acc.id)).accountType).toBe('tienda');
  });
});
