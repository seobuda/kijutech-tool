// ADS-17-UXNAV (17 dic 2026): Leads de un cliente con tres vistas exclusivas (`?vista=`): Seguimiento, Embudo y Formularios.
//  - Pintado en el servidor con datos sintéticos: pestañas, la activa, una sola vista a la vez, sin anclas apiladas.
//  - Cada vista pide solo sus datos (nada de la lista de 90 días fuera de Seguimiento; GoHighLevel solo en Formularios).
//  - Permisos por rol, aislamiento de tenant y cliente, y excepciones (id mal formado, cliente ajeno, vista desconocida).
// Sin base de datos, sin GoHighLevel y sin Google: todo lo que toca el servidor está simulado.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  roles: new Set<string>(['view']),
  requirePagePermission: vi.fn(),
  checkPermission: vi.fn(),
  clientLeadsView: vi.fn(),
  clientNames: vi.fn(),
  getAdsGhlConfigAction: vi.fn(),
  refreshAdsGhlFormsAction: vi.fn(),
  saveAdsGhlMappingsAction: vi.fn(),
  simulateAdsGhlDeliveriesAction: vi.fn(),
  props: {} as Record<string, Record<string, unknown>>
}));

vi.mock('@/lib/auth/permissions', () => ({ requirePagePermission: m.requirePagePermission, checkPermission: m.checkPermission }));
vi.mock('@/lib/ads/lead-views', () => ({ clientLeadsView: m.clientLeadsView }));
vi.mock('@/lib/ads/store', () => ({ clientNames: m.clientNames }));
vi.mock('@/lib/ads/ghl/actions', () => ({
  getAdsGhlConfigAction: m.getAdsGhlConfigAction,
  refreshAdsGhlFormsAction: m.refreshAdsGhlFormsAction,
  saveAdsGhlMappingsAction: m.saveAdsGhlMappingsAction,
  simulateAdsGhlDeliveriesAction: m.simulateAdsGhlDeliveriesAction
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads/leads',
  useSearchParams: () => new URLSearchParams()
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, scroll: _s, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown; scroll?: unknown } & Record<string, unknown>) =>
      React.createElement('a', { href: String(href), ...rest }, children)
  };
});
vi.mock('@/app/(dashboard)/dashboard/ads/ads-section', async () => {
  const React = await import('react');
  return {
    PageHeader: ({ title, actions }: { title: string; actions?: React.ReactNode }) => React.createElement('header', null, React.createElement('h1', null, title), actions)
  };
});

// Las piezas de cada vista se sustituyen por marcadores que guardan lo que reciben (sus propias pruebas las pintan).
const stub = vi.hoisted(() => (name: string) => async () => {
  const React = await import('react');
  return {
    [name]: (p: Record<string, unknown>) => {
      m.props[name] = p;
      return React.createElement('section', { 'data-pieza': name });
    }
  };
});
vi.mock('@/app/(dashboard)/dashboard/ads/leads/[clientId]/client-leads', () => stub('ClientLeads')());
vi.mock('@/app/(dashboard)/dashboard/ads/leads/[clientId]/stages-view', () => stub('StagesView')());
vi.mock('@/app/(dashboard)/dashboard/ads/leads/[clientId]/opportunities-view', () => stub('OpportunitiesView')());
vi.mock('@/app/(dashboard)/dashboard/ads/leads/[clientId]/ghl-view', () => stub('GhlView')());

import AdsClientLeadsPage from '@/app/(dashboard)/dashboard/ads/leads/[clientId]/page';

const TENANT = '00000000-0000-4000-8000-00000000aaaa';
const CLIENT = '00000000-0000-4000-8000-0000000000c1';
const OTHER = '00000000-0000-4000-8000-0000000000c9';
const BASE = `/dashboard/ads/leads/${CLIENT}`;

// Datos sintéticos: el nombre es inventado y el lead lleva un correo y un gclid ficticios que nunca deben salir pintados.
const leadsView = { client: { id: CLIENT, name: 'Clínica Sintética' }, leads: [{ email: 'persona@ejemplo.invalid', gclid: 'SIMGCLID-123' }] };

function setRoles(...r: string[]) {
  m.roles = new Set(['view', ...r]);
}

async function render(vista?: string | string[], clientId = CLIENT) {
  const el = await AdsClientLeadsPage({ params: Promise.resolve({ clientId }), searchParams: Promise.resolve(vista === undefined ? {} : { vista }) });
  return renderToStaticMarkup(el);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.props = {};
  setRoles();
  m.requirePagePermission.mockResolvedValue({ id: 7, tenantId: TENANT });
  m.checkPermission.mockImplementation(async (p: string) => (m.roles.has(p) ? { ok: true } : { ok: false, error: 'Sin permiso' }));
  m.clientLeadsView.mockImplementation(async (t: string, c: string) => (t === TENANT && c === CLIENT ? leadsView : null));
  m.clientNames.mockImplementation(async (t: string, ids: string[]) => {
    const own: [string, string][] = t === TENANT && ids.includes(CLIENT) ? [[CLIENT, 'Clínica Sintética']] : [];
    return new Map<string, string>(own);
  });
  m.getAdsGhlConfigAction.mockResolvedValue({ ok: true, view: { state: 'sin_configurar', forms: [] } });
});

const activeTab = (html: string) => html.match(/<a [^>]*aria-current="true"[^>]*>([^<]*)/)?.[1] ?? null;

describe('navegación por vistas', () => {
  it('pinta las tres pestañas con su dirección; la primera sin parámetro', async () => {
    const html = await render();
    expect(html).toContain('aria-label="Vistas de los leads del cliente"');
    expect(html).toContain(`href="${BASE}"`);
    expect(html).toContain(`href="${BASE}?vista=embudo"`);
    expect(html).toContain(`href="${BASE}?vista=formularios"`);
    expect((html.match(/data-vistas=""/g) ?? []).length).toBe(1);
  });

  it.each([
    [undefined, 'Seguimiento', ['ClientLeads']],
    ['seguimiento', 'Seguimiento', ['ClientLeads']],
    ['embudo', 'Embudo', ['StagesView', 'OpportunitiesView']],
    ['formularios', 'Formularios', ['GhlView']]
  ] as const)('?vista=%s → activa «%s» y solo sus piezas', async (vista, label, pieces) => {
    const html = await render(vista);
    expect(activeTab(html)).toBe(label);
    expect((html.match(/aria-current="true"/g) ?? []).length).toBe(1);
    const shown = [...html.matchAll(/data-pieza="(\w+)"/g)].map((x) => x[1]);
    expect(shown).toEqual([...pieces]);
    expect(html).toContain(`<h2 class="sr-only">${label}</h2>`);
  });

  it('una vista desconocida o repetida cae en Seguimiento', async () => {
    expect(activeTab(await render('nada'))).toBe('Seguimiento');
    expect(activeTab(await render(['embudo', 'formularios']))).toBe('Embudo');
    expect(activeTab(await render(''))).toBe('Seguimiento');
  });

  it('sin anclas apiladas ni el salto «Ir a» anterior', async () => {
    for (const v of ['seguimiento', 'embudo', 'formularios']) {
      const html = await render(v);
      expect(html).not.toContain('aria-label="Ir a"');
      expect(html).not.toMatch(/href="#leads-/);
      expect((html.match(/id="leads-/g) ?? []).length).toBe(1);
    }
  });

  it('cabecera con el nombre y vuelta a la lista en todas las vistas', async () => {
    for (const v of ['seguimiento', 'embudo', 'formularios']) {
      const html = await render(v);
      expect(html).toContain('Leads · Clínica Sintética');
      expect(html).toContain('href="/dashboard/ads/leads"');
    }
  });
});

describe('solo los datos de la vista', () => {
  it('Seguimiento: la lista de leads, sin nombre aparte ni GoHighLevel', async () => {
    await render('seguimiento');
    expect(m.clientLeadsView).toHaveBeenCalledWith(TENANT, CLIENT, false);
    expect(m.clientNames).not.toHaveBeenCalled();
    expect(m.getAdsGhlConfigAction).not.toHaveBeenCalled();
  });

  it('Embudo: solo el nombre del cliente de su tenant', async () => {
    await render('embudo');
    expect(m.clientNames).toHaveBeenCalledWith(TENANT, [CLIENT]);
    expect(m.clientLeadsView).not.toHaveBeenCalled();
    expect(m.getAdsGhlConfigAction).not.toHaveBeenCalled();
  });

  it('Formularios: el nombre y la configuración por la acción con permiso', async () => {
    await render('formularios');
    expect(m.clientLeadsView).not.toHaveBeenCalled();
    expect(m.getAdsGhlConfigAction).toHaveBeenCalledTimes(1);
    expect(m.getAdsGhlConfigAction).toHaveBeenCalledWith(CLIENT);
    expect(m.props.GhlView.initial).toEqual({ ok: true, view: { state: 'sin_configurar', forms: [] } });
  });

  it('Formularios con error de lectura: pasa solo el mensaje genérico', async () => {
    m.getAdsGhlConfigAction.mockResolvedValue({ ok: false, error: 'No se pudo leer', detail: 'stack interno' });
    await render('formularios');
    expect(m.props.GhlView.initial).toEqual({ ok: false, error: 'No se pudo leer' });
  });

  it('nunca muta: ni guarda, ni actualiza, ni simula al pintarse', async () => {
    setRoles('edit', 'admin', 'users');
    for (const v of ['seguimiento', 'embudo', 'formularios']) await render(v);
    expect(m.refreshAdsGhlFormsAction).not.toHaveBeenCalled();
    expect(m.saveAdsGhlMappingsAction).not.toHaveBeenCalled();
    expect(m.simulateAdsGhlDeliveriesAction).not.toHaveBeenCalled();
  });
});

describe('permisos por rol', () => {
  it('exige permiso de lectura antes de nada', async () => {
    m.requirePagePermission.mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(render('embudo')).rejects.toThrow('NEXT_REDIRECT');
    expect(m.requirePagePermission).toHaveBeenCalledWith('view');
    expect(m.clientNames).not.toHaveBeenCalled();
    expect(m.clientLeadsView).not.toHaveBeenCalled();
    expect(m.getAdsGhlConfigAction).not.toHaveBeenCalled();
  });

  it('lector: todo en solo lectura', async () => {
    await render('seguimiento');
    expect(m.props.ClientLeads).toMatchObject({ canEdit: false, isSuper: false });
    await render('embudo');
    expect(m.props.StagesView).toMatchObject({ isAdmin: false });
    expect(m.props.OpportunitiesView).toMatchObject({ canEdit: false });
    await render('formularios');
    expect(m.props.GhlView).toMatchObject({ canEdit: false, isAdmin: false });
  });

  it('editor no admin: edita pero no administra', async () => {
    setRoles('edit');
    await render('embudo');
    expect(m.props.StagesView).toMatchObject({ isAdmin: false });
    expect(m.props.OpportunitiesView).toMatchObject({ canEdit: true });
    await render('formularios');
    expect(m.props.GhlView).toMatchObject({ canEdit: true, isAdmin: false });
  });

  it('admin: la lista de leads se pide con vista de administración', async () => {
    setRoles('edit', 'admin');
    await render('seguimiento');
    expect(m.clientLeadsView).toHaveBeenCalledWith(TENANT, CLIENT, true);
    expect(m.props.ClientLeads).toMatchObject({ canEdit: true, isSuper: false });
  });
});

describe('aislamiento y excepciones', () => {
  it.each(['embudo', 'formularios', 'seguimiento'])('cliente de otro tenant en %s: no encontrado y sin pedir nada más', async (v) => {
    await expect(render(v, OTHER)).rejects.toThrow('NEXT_NOT_FOUND');
    expect(m.getAdsGhlConfigAction).not.toHaveBeenCalled();
    expect(m.props).toEqual({});
  });

  it.each(['no-es-un-id', `${CLIENT}x`, '../../ajustes', `${CLIENT.slice(0, 35)}?`])('id mal formado «%s»: no encontrado sin tocar la base', async (id) => {
    await expect(render('embudo', id)).rejects.toThrow('NEXT_NOT_FOUND');
    expect(m.clientNames).not.toHaveBeenCalled();
    expect(m.clientLeadsView).not.toHaveBeenCalled();
  });

  it('un id en mayúsculas se normaliza antes de consultar y en los enlaces', async () => {
    const html = await render('embudo', CLIENT.toUpperCase());
    expect(m.clientNames).toHaveBeenCalledWith(TENANT, [CLIENT]);
    expect(html).toContain(`href="${BASE}?vista=formularios"`);
  });

  it('las piezas reciben el id del cliente, nunca el tenant', async () => {
    await render('embudo');
    await render('formularios');
    for (const p of [m.props.StagesView, m.props.OpportunitiesView, m.props.GhlView]) {
      expect(p.clientId).toBe(CLIENT);
      expect(Object.keys(p)).not.toContain('tenantId');
      expect(JSON.stringify(p)).not.toContain(TENANT);
    }
  });

  it('el HTML no lleva datos personales ni identificadores de clic del ejemplo', async () => {
    for (const v of ['seguimiento', 'embudo', 'formularios']) {
      const html = await render(v);
      expect(html).not.toContain('persona@ejemplo.invalid');
      expect(html).not.toContain('SIMGCLID');
      expect(html).not.toContain(TENANT);
    }
  });
});

describe('fuente de la página', () => {
  const page = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/leads/[clientId]/page.tsx'), 'utf8');

  it('usa ViewTabs y parseVista, sin exports extra ni texto de secretos', () => {
    expect(page).toMatch(/import \{ ViewTabs, type ViewTab \} from '\.\.\/\.\.\/view-tabs'/);
    expect(page).toContain('parseVista(LEADS_VISTAS');
    expect(page.match(/^export /gm)).toEqual(['export ', 'export ']);
    expect(page).not.toMatch(/secret|token|password/i);
    expect(page).not.toMatch(/fetch\(|lib\/db|text-\[\d+px\]/);
  });
});
