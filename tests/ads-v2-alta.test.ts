import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts } from '@/lib/db/schema';
import { esperandoAlta, pasosAlta, type EstadoAlta } from '@/lib/ads/alta-v2';
import { loginAs } from './fixtures';
import { agenciaFicticia, cuentaFicticia, pinta, type FixtureV2 } from './ads-v2-fixture';

vi.mock('next/cache', async (original) => ({ ...(await original<typeof import('next/cache')>()), revalidatePath: () => {} }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));

const estado = (o: Partial<EstadoAlta> = {}): EstadoAlta => ({ clientId: null, tipo: null, mideBien: null, objetivo: null, reglas: false, revisada: false, ...o });

describe('Alta: pasos', () => {
  it('sin nada, toca el primero; lo desconocido no cuenta como hecho', () => {
    expect(pasosAlta(estado())).toMatchObject({ hechos: 0, toca: 1 });
    expect(pasosAlta(estado({ clientId: 'c', tipo: 'tienda' }))).toMatchObject({ hechos: 2, toca: 3 });
    expect(pasosAlta(estado({ clientId: 'c', tipo: 'tienda', mideBien: true, objetivo: 'provisional' }))).toMatchObject({ hechos: 3, toca: 4 });
  });
  it('un paso posterior hecho no salta el que falta', () => {
    expect(pasosAlta(estado({ clientId: 'c', revisada: true }))).toMatchObject({ hechos: 2, toca: 2 });
    expect(pasosAlta(estado({ clientId: 'c', tipo: 'contactos', mideBien: true, objetivo: 'acordado', reglas: true, revisada: true })).toca).toBeNull();
  });
  it('espera el alta quien no tiene cliente o tipo', () => {
    expect(esperandoAlta([{ id: 'a', clientId: null, accountType: 'tienda' }, { id: 'b', clientId: 'c', accountType: null }, { id: 'd', clientId: 'c', accountType: 'tienda' }]).map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('Alta: pantalla y permisos', () => {
  let fx: FixtureV2;
  let otra: FixtureV2;
  let nueva: Awaited<ReturnType<typeof cuentaFicticia>>;
  beforeAll(async () => {
    fx = await agenciaFicticia('alta');
    otra = await agenciaFicticia('alta-otra');
    nueva = await cuentaFicticia(fx.tenantId, { nombre: 'Cuenta Nueva Inventada', tipo: null });
    await cuentaFicticia(fx.tenantId, { nombre: 'Taller Completo Inventado', tipo: 'contactos' });
  });
  afterAll(async () => { await loginAs(null); await fx.borrar(); await otra.borrar(); });
  const abre = async (sp: Record<string, string> = {}) => pinta((await import('@/app/(dashboard)/dashboard/ads/alta/page')).default({ searchParams: Promise.resolve(sp) }));
  const tipo = async () => (await db.select({ t: adsAccounts.accountType }).from(adsAccounts).where(eq(adsAccounts.id, nueva.id)))[0].t;

  it('ni el junior ni quien solo mira entran', async () => {
    for (const rol of ['editor', 'lector'] as const) {
      await loginAs(fx.users[rol]);
      await expect(abre()).rejects.toThrow();
    }
  });
  it('abre la que espera y ningún tipo viene marcado', async () => {
    await loginAs(fx.users.admin);
    const { texto, html } = await abre();
    expect(texto).toContain('Cuenta Nueva Inventada');
    expect(texto).toContain('1 de 6');
    expect(texto).toContain('Cuentas esperando alta · 1');
    expect(texto).toContain('Completar varias cuentas a la vez');
    expect(html).not.toMatch(/type="radio"[^>]*checked=""/);
  });
  it('guardar el tipo es solo del responsable y de su agencia', async () => {
    const { setAdsAccountTypeAction } = await import('@/lib/ads/alta-cuenta-actions');
    for (const u of [fx.users.lector, fx.users.editor]) {
      await loginAs(u);
      expect(await setAdsAccountTypeAction(nueva.id, 'tienda')).toEqual({ ok: false, error: 'No tienes permiso para hacer esto' });
    }
    await loginAs(otra.users.admin);
    expect((await setAdsAccountTypeAction(nueva.id, 'tienda')).ok).toBe(false);
    await loginAs(fx.users.admin);
    expect((await setAdsAccountTypeAction(nueva.id, 'otra cosa')).ok).toBe(false);
    expect(await tipo()).toBeNull();
    expect(await setAdsAccountTypeAction(nueva.id, 'tienda')).toEqual({ ok: true });
    expect(await tipo()).toBe('tienda');
    const { texto } = await abre({ cuenta: nueva.id });
    expect(texto).toContain('2 de 6');
    expect(texto).toContain('Comprobar que se cuentan las ventas');
    expect(texto).toContain('Cuentas esperando alta · 0');
  });
});
