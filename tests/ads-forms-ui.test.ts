// ADS-17-GHLUI (17 dic 2026): pantalla del reparto de formularios de GoHighLevel en Leads de un cliente.
//  - Reglas puras de la vista (borrador, filtros, avisos de compartido / ambiguo, enlace exacto a la conexión).
//  - Pintado con datos sintéticos (sin base de datos, sin GoHighLevel, sin Google): plegado, permisos por rol, estados.
//  - Ejemplo simulado: funciona sin conexión y no llama a ninguna acción del servidor.
//  - Fuente: sin fetch directo, sin la tienda server-only, sin token ni subcuenta en la pantalla.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  getAdsGhlConfigAction: vi.fn(),
  refreshAdsGhlFormsAction: vi.fn(),
  saveAdsGhlMappingsAction: vi.fn(),
  simulateAdsGhlDeliveriesAction: vi.fn()
}));
vi.mock('@/lib/ads/ghl/actions', () => actions);
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads/leads',
  useSearchParams: () => new URLSearchParams()
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown } & Record<string, unknown>) => React.createElement('a', { href: String(href), ...rest }, children)
  };
});

import {
  GhlView,
  baseDraft,
  connectionHref,
  draftMappings,
  effectiveDraft,
  exampleGhlView,
  isDirty,
  localSimulate,
  matchForm,
  rowWarnings,
  visibleRows,
  type GhlInitial
} from '@/app/(dashboard)/dashboard/ads/leads/[clientId]/ghl-view';
import { validateMappings, type AdsGhlView } from '@/lib/ads/ghl';

const CLIENT = '00000000-0000-4000-8000-0000000000c1';
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';

const view = (over: Partial<AdsGhlView> = {}): AdsGhlView => ({
  state: 'configurado',
  connection: { status: 'ok', lastSyncAt: '2026-12-16T10:00:00.000Z', lastError: null, formsTruncated: false },
  forms: [
    { id: 'f-uno', name: 'Contacto', mapped: true, accountId: A, campaignNativeId: '1111111111' },
    { id: 'f-dos', name: 'Presupuesto', mapped: true, accountId: null, campaignNativeId: null },
    { id: 'f-tres', name: 'Presupuesto', mapped: false, accountId: null, campaignNativeId: null }
  ],
  orphanMappings: [],
  accounts: [
    { id: A, name: 'Cuenta A', customerId: '111-111-1111' },
    { id: B, name: 'Cuenta B', customerId: '222-222-2222' }
  ],
  campaigns: [
    { accountId: A, nativeId: '1111111111', name: 'Marca' },
    { accountId: B, nativeId: '2222222222', name: 'Local' }
  ],
  version: 3,
  updatedAt: '2026-12-16T11:00:00.000Z',
  updatedBy: 'Persona de pruebas',
  ...over
});

const render = (initial: GhlInitial, canEdit = true, isAdmin = true) => renderToStaticMarkup(createElement(GhlView, { clientId: CLIENT, initial, canEdit, isAdmin }));

describe('reglas puras de la vista', () => {
  it('enlaza exactamente a la conexión segura de la ficha y codifica el id', () => {
    expect(connectionHref(CLIENT)).toBe(`/dashboard/clientes/${CLIENT}?tab=webs#conexiones-t`);
    expect(connectionHref('a/b?c')).toBe('/dashboard/clientes/a%2Fb%3Fc?tab=webs#conexiones-t');
  });

  it('el borrador incluye huérfanos, quita la campaña sin cuenta y sale ordenado', () => {
    const v = view({ orphanMappings: [{ formId: 'f-viejo', accountId: null, campaignNativeId: '1111111111' }] });
    const d = baseDraft(v);
    expect(d['f-viejo']).toEqual({ on: true, a: null, c: null });
    expect(draftMappings(d)).toEqual([
      { formId: 'f-dos', accountId: null, campaignNativeId: null },
      { formId: 'f-uno', accountId: A, campaignNativeId: '1111111111' },
      { formId: 'f-viejo', accountId: null, campaignNativeId: null }
    ]);
    expect(draftMappings({ x: { on: true, a: null, c: '999' } })).toEqual([{ formId: 'x', accountId: null, campaignNativeId: null }]);
  });

  it('una edición de un formulario ajeno a la subcuenta no entra en el borrador', () => {
    const base = baseDraft(view());
    const eff = effectiveDraft(base, { 'f-de-otro-cliente': { on: true, a: A, c: null }, 'f-tres': { on: true, a: B, c: null } });
    expect(eff['f-de-otro-cliente']).toBeUndefined();
    expect(eff['f-tres']).toEqual({ on: true, a: B, c: null });
  });

  it('cambios sin guardar: solo si cambia lo que se mandaría', () => {
    const base = baseDraft(view());
    expect(isDirty(base, {})).toBe(false);
    expect(isDirty(base, { 'f-tres': { on: false, a: A, c: null } })).toBe(false);
    expect(isDirty(base, { 'f-tres': { on: true, a: null, c: null } })).toBe(true);
    expect(isDirty(base, { 'f-uno': { on: true, a: A, c: null } })).toBe(true);
  });

  it('busca por nombre sin tildes ni mayúsculas y por id', () => {
    const f = { id: 'AbC_123', name: 'Solicitud de Información' };
    expect(matchForm(f, 'informacion')).toBe(true);
    expect(matchForm(f, 'abc_1')).toBe(true);
    expect(matchForm(f, '   ')).toBe(true);
    expect(matchForm(f, 'presupuesto')).toBe(false);
  });

  it('avisa de formulario compartido entre cuentas, nombre ambiguo, campaña compartida y huérfano', () => {
    const v = view({
      forms: [...view().forms, { id: 'f-cuatro', name: 'Otro', mapped: true, accountId: A, campaignNativeId: '1111111111' }],
      orphanMappings: [{ formId: 'f-viejo', accountId: A, campaignNativeId: null }]
    });
    const w = rowWarnings(v, baseDraft(v));
    const kinds = (id: string) => (w.get(id) ?? []).map((x) => x.kind).sort();
    expect(kinds('f-dos')).toEqual(['compartido', 'nombre_repetido']);
    expect(kinds('f-tres')).toEqual(['nombre_repetido']);
    expect(kinds('f-uno')).toEqual(['campana_compartida']);
    expect(kinds('f-cuatro')).toEqual(['campana_compartida']);
    expect(kinds('f-viejo')).toEqual(['huerfano']);
  });

  it('con una sola cuenta, sin cuenta fija no es compartido', () => {
    const v = view({ accounts: [view().accounts[0]], forms: [{ id: 'f-dos', name: 'Único', mapped: true, accountId: null, campaignNativeId: null }] });
    expect(rowWarnings(v, baseDraft(v)).get('f-dos')).toBeUndefined();
  });

  it('filtra por búsqueda y por estado en Ads', () => {
    const v = view();
    const d = baseDraft(v);
    expect(visibleRows(v, d, '', 'en_ads').map((r) => r.id)).toEqual(['f-uno', 'f-dos']);
    expect(visibleRows(v, d, '', 'fuera').map((r) => r.id)).toEqual(['f-tres']);
    expect(visibleRows(v, d, 'presu', 'todos').map((r) => r.id)).toEqual(['f-dos', 'f-tres']);
    expect(visibleRows(v, d, 'nada-coincide', 'todos')).toEqual([]);
  });
});

describe('ejemplo simulado', () => {
  it('usa solo datos sintéticos y su reparto pasa la misma validación del servidor', () => {
    const ex = exampleGhlView();
    expect(ex.forms.every((f) => f.id.startsWith('sim-'))).toBe(true);
    const mappings = draftMappings(baseDraft(ex));
    const v = validateMappings(mappings, { formIds: new Set(ex.forms.map((f) => f.id)), keepFormIds: new Set(), accounts: ex.accounts, campaigns: ex.campaigns });
    expect(v.ok).toBe(true);
  });

  it('simula en memoria sin llamar a ninguna acción y sin devolver identificadores de clic', () => {
    const ex = exampleGhlView();
    const r = localSimulate(ex, draftMappings(baseDraft(ex)), new Date('2026-12-17T10:00:00Z'));
    expect(r.mode).toBe('propuesto');
    expect(r.totals.duplicates).toBeGreaterThan(0);
    expect(r.totals.byReason.formulario_no_asignado).toBeGreaterThan(0);
    expect(r.totals.byReason.sin_formulario).toBe(1);
    expect(r.rows.some((x) => x.decision.campaignBy === 'form' || x.decision.campaignBy === 'id')).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/SIMGCLID/);
    for (const fn of Object.values(actions)) expect(fn).not.toHaveBeenCalled();
  });

  it('con un reparto vacío entra todo (modo «todos»)', () => {
    const r = localSimulate(exampleGhlView(), []);
    expect(r.totals.skipped).toBe(0);
    expect(r.totals.byReason.sin_configurar).toBe(r.totals.ingested);
  });
});

describe('pintado', () => {
  it('va plegado por defecto con el estado en el resumen', () => {
    const html = render({ ok: true, view: view() });
    expect(html).toMatch(/<details[^>]*>/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html).toContain('Por formulario');
    expect(html).toContain('2 de 3 en Ads');
  });

  it('admin: guarda de forma explícita (desactivado sin cambios) y puede actualizar formularios', () => {
    const html = render({ ok: true, view: view() });
    expect(html).toContain('Guardar reparto');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Guardar reparto/s);
    expect(html).toContain('Actualizar formularios');
    expect(html).toContain('Probar el reparto');
    expect(html).toContain('Compartido entre 2 cuentas');
    expect(html).toContain('Nombre repetido en 2 formularios');
  });

  it('lector: sin guardar ni actualizar, solo probar', () => {
    const html = render({ ok: true, view: view() }, false, false);
    expect(html).not.toContain('Guardar reparto');
    expect(html).not.toContain('Actualizar formularios');
    expect(html).toContain('Guardar: solo admin.');
    expect(html).toContain('Probar el reparto');
  });

  it('editor no admin: actualiza formularios pero no guarda', () => {
    const html = render({ ok: true, view: view() }, true, false);
    expect(html).toContain('Actualizar formularios');
    expect(html).not.toContain('Guardar reparto');
  });

  it('sin conexión: enlace exacto a la ficha y ejemplo simulado, sin pedir token ni subcuenta', () => {
    const html = render({ ok: true, view: view({ state: 'desconectado', connection: { status: null, lastSyncAt: null, lastError: null, formsTruncated: false }, forms: [], accounts: [], campaigns: [], version: 0 }) });
    expect(html).toContain(`href="/dashboard/clientes/${CLIENT}?tab=webs#conexiones-t"`);
    expect(html).toContain('Ver un ejemplo simulado');
    expect(html).toContain('SIMULADO.');
    expect(html).toContain('Ejemplo: no se guarda.');
    expect(html).not.toContain('Guardar reparto');
    expect(html).not.toMatch(/type="password"/);
    expect(html).not.toMatch(/token|locationId|subcuenta id/i);
  });

  it('sin conexión y sin ser admin: no enlaza a conectar', () => {
    const html = render({ ok: true, view: view({ state: 'desconectado', forms: [], accounts: [], campaigns: [] }) }, true, false);
    expect(html).not.toContain('Conectar en la ficha');
    expect(html).toContain('Conectar: solo admin.');
  });

  it('conexión con error: muestra el motivo y el enlace para revisarla', () => {
    const html = render({ ok: true, view: view({ state: 'error', connection: { status: 'error', lastSyncAt: null, lastError: 'El token ya no es válido.', formsTruncated: false } }) });
    expect(html).toContain('Con error');
    expect(html).toContain('Revisar la conexión');
    expect(html).toContain('ya no es válido');
  });

  it('error al leer: mensaje genérico en una alerta', () => {
    const html = render({ ok: false, error: 'Cliente no encontrado' });
    expect(html).toMatch(/role="alert"[^>]*>Cliente no encontrado/);
  });

  it('sin formularios, sin cuentas y lista truncada: lo dice', () => {
    const html = render({ ok: true, view: view({ state: 'sin_configurar', forms: [], accounts: [], campaigns: [], connection: { status: 'ok', lastSyncAt: null, lastError: null, formsTruncated: true } }) });
    expect(html).toContain('Sin formularios leídos todavía.');
    expect(html).toContain('Sin cuentas de Google Ads vinculadas');
    expect(html).toContain('más formularios de los que se listan');
  });

  it('muchos formularios: lista con alto máximo y desplazamiento, filas responsivas', () => {
    const forms = Array.from({ length: 80 }, (_, i) => ({ id: `f-${i}`, name: `Formulario ${i}`, mapped: i % 3 === 0, accountId: i % 3 === 0 ? A : null, campaignNativeId: null }));
    const html = render({ ok: true, view: view({ forms }) });
    expect(html).toMatch(/<ul class="[^"]*max-h-\[28rem\][^"]*overflow-y-auto/);
    expect((html.match(/data-form="/g) ?? []).length).toBe(80);
    expect(html).toContain('sm:grid-cols-[minmax(0,1fr)_12rem_12rem]');
  });

  it('la campaña se elige solo dentro de la cuenta del formulario', () => {
    const html = render({ ok: true, view: view() });
    const row = html.split('data-form="f-uno"')[1].split('</li>')[0];
    expect(row).toContain('Marca');
    expect(row).not.toContain('>Local<');
  });
});

describe('fuente', () => {
  const dir = join(process.cwd(), 'app/(dashboard)/dashboard/ads/leads/[clientId]');
  const src = readFileSync(join(dir, 'ghl-view.tsx'), 'utf8');
  const page = readFileSync(join(dir, 'page.tsx'), 'utf8');

  it('solo usa las acciones de lib/ads/ghl/actions y nunca la tienda server-only ni fetch', () => {
    expect(src).toMatch(/from '@\/lib\/ads\/ghl\/actions'/);
    expect(src).not.toMatch(/ghl\/store|lib\/core\/connections|lib\/db|fetch\(/);
    expect(src.startsWith("'use client'")).toBe(true);
  });

  it('cambios reales sin guardar marcan data-sin-guardar (ViewTabs avisa); el ejemplo y sin cambios, no', () => {
    expect(src).toContain("data-sin-guardar={dirty && !demo ? '' : undefined}");
    expect(render({ ok: true, view: view() })).not.toContain('data-sin-guardar');
    expect(render({ ok: true, view: view({ state: 'desconectado' }) })).not.toContain('data-sin-guardar');
  });

  it('sin tamaños de letra a medida ni campos de secreto', () => {
    expect(src).not.toMatch(/text-\[\d+px\]/);
    expect(src).not.toMatch(/type="password"|locationId|secret/i);
  });

  it('la página carga con la acción (permiso en el servidor) solo en la vista Formularios', () => {
    // ADS-17-UXNAV: vistas exclusivas; el id ya validado y en minúsculas; la acción vuelve a comprobar tenant y cliente.
    expect(page).toContain('getAdsGhlConfigAction(clientId)');
    expect(page).toContain('<GhlView');
    expect(page).toContain('requirePagePermission');
    expect(page).toContain("{ key: 'formularios', label: 'Formularios'");
    expect(page).not.toContain('href={`#${');
  });
});
