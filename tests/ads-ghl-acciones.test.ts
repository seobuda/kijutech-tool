// ADS-17-GHL (17 dic 2026): permisos de las acciones de GoHighLevel multiformulario. El guard y el almacén se sustituyen
// por dobles: se comprueba que cada acción pide su nivel ANTES de tocar nada, que con el permiso denegado no llama al
// almacén, que valida el id del cliente, que el simulador rechaza cuerpos enormes y que los errores no filtran detalles.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ allowed: new Set<string>(), asked: [] as string[] }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth/permissions', () => {
  class PermissionError extends Error {}
  return {
    PermissionError,
    requirePermission: vi.fn(async (p: string) => {
      h.asked.push(p);
      if (!h.allowed.has(p)) throw new PermissionError('No tienes permiso para esta acción');
      return { id: 1, tenantId: 'tenant-sintetico', name: 'Persona de prueba', email: 'prueba@kijutech.test' };
    })
  };
});
vi.mock('@/lib/ads/ghl/store', () => {
  class AdsGhlError extends Error {
    constructor(
      public userMessage: string,
      public errors: { formId: string | null; error: string }[] = []
    ) {
      super(userMessage);
    }
  }
  return {
    AdsGhlError,
    getAdsGhlView: vi.fn(async () => ({ state: 'sin_configurar' })),
    refreshAdsGhlForms: vi.fn(async () => ({ forms: 3, truncated: false })),
    saveAdsGhlMappings: vi.fn(async () => {
      throw new AdsGhlError('La cuenta no está vinculada a este cliente.', [{ formId: 'f1', error: 'La cuenta no está vinculada a este cliente.' }]);
    }),
    simulateAdsGhl: vi.fn(async () => {
      throw new Error('failed query: select * from relation "ads_secreta"');
    })
  };
});

import * as store from '@/lib/ads/ghl/store';
import { connectAccountFormsAction, saveAccountFormsAction } from '@/lib/ads/ghl/actions';
import { getAdsGhlConfigAction, refreshAdsGhlFormsAction, saveAdsGhlMappingsAction, simulateAdsGhlDeliveriesAction } from '@/lib/ads/ghl/actions';

const CID = '44444444-4444-4444-8444-444444444444';

beforeEach(() => {
  h.allowed.clear();
  h.asked.length = 0;
  vi.clearAllMocks();
});

describe('acciones de GoHighLevel en Ads: permisos', () => {
  it('el piloto sin administración no conecta ni reasigna', async () => {
    h.allowed.add('edit');
    expect((await connectAccountFormsAction(CID,CID,'','','')).ok).toBe(false);
    expect((await saveAccountFormsAction(CID,CID,1,[])).ok).toBe(false);
    expect(h.asked).toEqual(['admin','admin']);
    expect(store.getAdsGhlView).not.toHaveBeenCalled();
  });
  it('cada acción pide su nivel: ver, editar (leer formularios) y administrar (guardar)', async () => {
    await getAdsGhlConfigAction(CID);
    await simulateAdsGhlDeliveriesAction(CID);
    await refreshAdsGhlFormsAction(CID);
    await saveAdsGhlMappingsAction(CID, [], 0);
    expect(h.asked).toEqual(['view', 'view', 'edit', 'admin']);
  });

  it('sin permiso no llega al almacén', async () => {
    for (const r of [await getAdsGhlConfigAction(CID), await refreshAdsGhlFormsAction(CID), await saveAdsGhlMappingsAction(CID, [], 0), await simulateAdsGhlDeliveriesAction(CID)]) expect(r.ok).toBe(false);
    expect(store.getAdsGhlView).not.toHaveBeenCalled();
    expect(store.refreshAdsGhlForms).not.toHaveBeenCalled();
    expect(store.saveAdsGhlMappings).not.toHaveBeenCalled();
    expect(store.simulateAdsGhl).not.toHaveBeenCalled();
  });

  it('un editor no puede guardar el reparto', async () => {
    h.allowed = new Set(['view', 'edit']);
    expect((await saveAdsGhlMappingsAction(CID, [], 0)).ok).toBe(false);
    expect(store.saveAdsGhlMappings).not.toHaveBeenCalled();
    expect((await refreshAdsGhlFormsAction(CID)).ok).toBe(true);
  });

  it('valida el id del cliente y el tamaño del simulador antes de tocar datos', async () => {
    h.allowed = new Set(['view', 'edit', 'admin']);
    expect(await getAdsGhlConfigAction('../otro')).toEqual({ ok: false, error: 'Cliente no encontrado' });
    expect((await saveAdsGhlMappingsAction('x', [], 0)).ok).toBe(false);
    expect(await simulateAdsGhlDeliveriesAction(CID, { submissions: [{ id: 'x'.repeat(310_000) }] })).toEqual({ ok: false, error: 'Demasiados datos para el simulador' });
    expect(store.getAdsGhlView).not.toHaveBeenCalled();
    expect(store.saveAdsGhlMappings).not.toHaveBeenCalled();
    expect(store.simulateAdsGhl).not.toHaveBeenCalled();
  });

  it('los errores de negocio llegan con su detalle por formulario; los internos, genéricos', async () => {
    h.allowed = new Set(['view', 'edit', 'admin']);
    const s = await saveAdsGhlMappingsAction(CID, [{ formId: 'f1', accountId: 'x' }], 0);
    expect(s).toEqual({ ok: false, error: 'La cuenta no está vinculada a este cliente.', errors: [{ formId: 'f1', error: 'La cuenta no está vinculada a este cliente.' }] });
    const sim = await simulateAdsGhlDeliveriesAction(CID);
    expect(sim.ok).toBe(false);
    if (!sim.ok) expect(sim.error).toBe('No se pudo simular');
    expect(store.saveAdsGhlMappings).toHaveBeenCalledWith('tenant-sintetico', CID, [{ formId: 'f1', accountId: 'x' }], 0, 'Persona de prueba');
  });
});
