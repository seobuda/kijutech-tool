// ADS-17-COHORTUI (17 dic 2026): cohortes del CRM en Leads de un cliente, junto a Calidad.
//  - Lo compacto a la vista (curva, aviso de madurez, árbitro) y lo demás plegado.
//  - Fuente: solo formularios o todas las fuentes (con llamadas y WhatsApp), con sus estados «sin importación», «faltan»
//    y canibalización.
//  - Demo con datos sintéticos; con los leads apagados, solo la demo.
//  - Permisos: la importación solo la ve un editor (el servidor vuelve a pedir «edit»); un lector no.
//  - Sin datos de personas ni claves de lead en el HTML; solo acciones de lectura; el hueco del selector de GoHighLevel.
// Datos inventados; las acciones del servidor se sustituyen por dobles (sin base de datos).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ get: vi.fn(), preview: vi.fn(), sim: vi.fn() }));
vi.mock('@/lib/ads/cohorts/actions', () => ({
  getCrmCohortsAction: calls.get,
  previewCrmCohortImportAction: calls.preview,
  simulateCrmCohortsAction: calls.sim
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads/leads',
  useSearchParams: () => new URLSearchParams()
}));

import { buildCohortView, parseAggregateImport, simBusinessMonths, simCohortLeads, simCohortView, type CohortLead } from '@/lib/ads/cohorts';
import { arbiterLine, CohortPanel, CohortSection, curveLine, immatureMonths, maturityWarning } from '@/app/(dashboard)/dashboard/ads/leads/[clientId]/cohort-view';

const NOW = new Date('2026-12-17T10:00:00Z');
const DAY = 86_400_000;
const ROOT = process.cwd();
const DIR = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]');
const src = (f: string) => readFileSync(join(DIR, f), 'utf8');
const paint = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/[  ]/g, ' ');
const CLIENT = '11111111-2222-3333-4444-555555555555';

const sim = () => simCohortView(NOW, undefined, { withImport: true });
const simNoImport = () => simCohortView(NOW, undefined, { withImport: false });
const empty = () => buildCohortView([], [], null, NOW);

describe('ADS-17-COHORTUI · lo que se ve de la curva y la madurez', () => {
  it('con datos sintéticos, las dos curvas dicen la mitad y el 95 % en días', () => {
    const v = sim();
    expect(v.curves.cualificado.enough).toBe(true);
    expect(curveLine(v.curves.cualificado)).toMatch(/^Cualificado: la mitad a los [\d,]+ días; 95 % a los \d+ días \(\d+ eventos\)\.$/);
    expect(curveLine(v.curves.venta)).toMatch(/^Venta: /);
  });

  it('sin leads: sin curva (con el recuento), sin aviso de madurez y la tabla dice que no hay leads', () => {
    const v = empty();
    expect(curveLine(v.curves.cualificado)).toBe('Cualificado: sin curva (0 de 10 eventos con fecha en meses viejos).');
    expect(maturityWarning(v)).toBeNull();
    const html = paint(createElement(CohortPanel, { view: v, source: 'formularios', canImport: true }));
    expect(html).toContain('Sin leads en los últimos meses.');
    expect(html).not.toContain('role="note"');
  });

  it('el mes en curso queda abierto y el aviso de madurez sale a la vista', () => {
    const v = sim();
    expect(immatureMonths(v, 'cualificado')).toContain('2026-12');
    const w = maturityWarning(v);
    expect(w).toMatch(/^Resultado aún abierto: /);
    const html = paint(createElement(CohortPanel, { view: v, source: 'formularios', canImport: false }));
    expect(html).toContain('role="note"');
    expect(html).toContain(w!);
  });

  it('meses viejos son «Madura»; uno de pocos leads, «Pocos leads» y sin tasa', () => {
    const old = new Date(NOW.getTime() - 210 * DAY); // 21 may: los tres en el mismo mes
    const few: CohortLead[] = [0, 1, 2].map((i) => ({ dedupKey: `k${i}`, submittedAt: new Date(old.getTime() + i * DAY), stage: 'cualificado', stageAt: new Date(old.getTime() + (i + 3) * DAY) }));
    const v = buildCohortView(few, [], null, NOW);
    const row = v.cohorts[0];
    expect(row.events.cualificado.status).toBe('pocos_leads');
    expect(row.events.cualificado.rate).toBeNull();
    const html = paint(createElement(CohortPanel, { view: v, source: 'formularios', canImport: false }));
    expect(html).toContain('Pocos leads');
    expect(sim().cohorts.some((r) => r.events.cualificado.status === 'madura')).toBe(true);
  });
});

describe('ADS-17-COHORTUI · fuente: formularios o todas las fuentes', () => {
  it('formularios: canibalización con su detalle; todas las fuentes con la importación: también, con «leads totales»', () => {
    const v = sim();
    const forms = arbiterLine(v, 'formularios', true);
    expect(forms.tone).toBe('warn');
    expect(forms.text).toContain('formularios recibidos por todas las vías');
    const all = arbiterLine(v, 'todas', true);
    expect(all.tone).toBe('warn');
    expect(all.text).toContain('leads totales (formularios, llamadas y WhatsApp)');
  });

  it('sin importación: el editor sabe dónde pegarla; el lector, que la pega un editor', () => {
    const v = simNoImport();
    expect(arbiterLine(v, 'todas', true).text).toContain('Pégalos en «Llamadas y WhatsApp»');
    expect(arbiterLine(v, 'todas', false).text).toContain('los pega un editor');
    expect(arbiterLine(v, 'todas', false).tone).toBe('muted');
  });

  it('un canal declarado con meses sin dato: «sin comprobar» y qué falta (como mucho 3 nombrados)', () => {
    const imp = parseAggregateImport('2026-11;llamada;5', NOW);
    expect(imp.errors).toEqual([]);
    const v = buildCohortView(simCohortLeads(NOW), simBusinessMonths(NOW), imp, NOW);
    const line = arbiterLine(v, 'todas', true);
    expect(line.tone).toBe('warn');
    expect(line.text).toMatch(/^Todas las fuentes: sin comprobar\. Faltan Llamadas de 2026-06, Llamadas de 2026-07, Llamadas de 2026-08 y 2 más\.$/);
    const html = paint(createElement(CohortPanel, { view: v, source: 'todas', canImport: true }));
    expect(html).toContain('Todas las fuentes por mes');
    expect(html).toContain('sin dato');
  });

  it('la tabla por fuente solo aparece con «Todas las fuentes»', () => {
    const v = sim();
    expect(paint(createElement(CohortPanel, { view: v, source: 'formularios', canImport: true }))).not.toContain('Todas las fuentes por mes');
    expect(paint(createElement(CohortPanel, { view: v, source: 'todas', canImport: true }))).toContain('Llamadas');
  });

  it('una importación con datos personales se rechaza y su error se ve (sin la fila ofensiva)', () => {
    const imp = parseAggregateImport('2026-11;llamada;612345678', NOW);
    expect(imp.rows).toEqual([]);
    const v = buildCohortView([], simBusinessMonths(NOW), imp, NOW);
    const html = paint(createElement(CohortPanel, { view: v, source: 'todas', canImport: true }));
    expect(html).toContain('Parece llevar correos o teléfonos');
    expect(html).not.toContain('612345678');
    expect(arbiterLine(v, 'todas', true).text).toContain('faltan llamadas y WhatsApp');
  });
});

describe('ADS-17-COHORTUI · privacidad, demo y permisos', () => {
  it('el HTML no lleva claves de lead ni nada con forma de correo o teléfono', () => {
    for (const source of ['formularios', 'todas'] as const) {
      const html = paint(createElement(CohortPanel, { view: sim(), source, canImport: true }));
      expect(html).not.toMatch(/sim-\d|sim-dup|sim-prueba/);
      expect(html).not.toMatch(/[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}/i);
      expect(html).not.toMatch(/\d{9,}/);
    }
    expect(JSON.stringify(sim())).not.toMatch(/sim-\d|"lags"|dedupKey/);
  });

  it('la vista de demo se marca como demo', () => {
    expect(paint(createElement(CohortPanel, { view: sim(), source: 'formularios', canImport: false }))).toContain('data-cohort-mode="demo"');
    expect(paint(createElement(CohortPanel, { view: empty(), source: 'formularios', canImport: false }))).toContain('data-cohort-mode="real"');
  });

  it('leads apagados: el motivo, solo «Ver demo» y nada de importar; pintar no llama al servidor', () => {
    const html = paint(createElement(CohortSection, { clientId: CLIENT, enabled: false, disabledReason: 'El cliente no ha autorizado el tratamiento (contrato de encargo).', canEdit: true }));
    expect(html).toContain('El cliente no ha autorizado el tratamiento');
    expect(html).toContain('Ver demo');
    expect(html).not.toContain('Volver a los datos reales');
    expect(html).not.toContain('Llamadas y WhatsApp');
    expect(calls.get).not.toHaveBeenCalled();
    expect(calls.preview).not.toHaveBeenCalled();
    expect(calls.sim).not.toHaveBeenCalled();
  });

  it('editor: puede probar llamadas y WhatsApp (dice que no se guarda); lector: no', () => {
    const editor = paint(createElement(CohortSection, { clientId: CLIENT, enabled: true, canEdit: true }));
    expect(editor).toContain('Llamadas y WhatsApp');
    expect(editor).toContain('no se guardan');
    expect(editor).toMatch(/maxlength="20000"/i);
    const reader = paint(createElement(CohortSection, { clientId: CLIENT, enabled: true, canEdit: false }));
    expect(reader).not.toContain('Llamadas y WhatsApp');
    expect(reader).toContain('Leer las cohortes');
    expect(reader).toContain('aria-label="Fuente de leads"');
  });

  it('el hueco del selector de GoHighLevel se pinta en la cabecera de la sección', () => {
    const slot = createElement('span', { 'data-testid': 'ghl-slot' }, 'Origen');
    const html = paint(createElement(CohortSection, { clientId: CLIENT, enabled: true, canEdit: false, sourceSlot: slot, reloadKey: 'ghl-a' }));
    expect(html).toContain('data-testid="ghl-slot"');
  });
});

describe('ADS-17-COHORTUI · código: solo lectura, sin servidor en el cliente, en su sitio', () => {
  const view = src('cohort-view.tsx');
  const page = src('client-leads.tsx');

  it('cohort-view solo usa las tres acciones de lectura y no importa base de datos, server-only ni otros módulos', () => {
    const imports = [...view.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports).not.toContain('@/lib/ads/cohorts/data');
    expect(imports.some((i) => /lib\/db|server-only|lead-actions|operaciones|seo/.test(i))).toBe(false);
    const fromActions = view.match(/import \{([^}]+)\} from '@\/lib\/ads\/cohorts\/actions'/)?.[1].split(',').map((s) => s.trim()).filter(Boolean);
    expect(fromActions?.sort()).toEqual(['getCrmCohortsAction', 'previewCrmCohortImportAction', 'simulateCrmCohortsAction']);
    expect(view).not.toMatch(/\bconfirm\(|tenantId|\.toFixed\(|new Intl\./);
  });

  it('las acciones de cohortes piden permiso en el servidor (la importación, «edit»)', () => {
    const actions = readFileSync(join(ROOT, 'lib', 'ads', 'cohorts', 'actions.ts'), 'utf8');
    expect(actions.match(/export async function/g)?.length).toBe(3);
    expect(actions).toMatch(/previewCrmCohortImportAction[\s\S]{0,200}requirePermission\('edit'\)/);
    expect(actions.match(/requirePermission\(/g)?.length).toBe(3);
  });

  it('en la página va justo después de Calidad y antes de la subida, con el cliente y los permisos de la página', () => {
    const q = page.indexOf('<QualityPanel');
    const c = page.indexOf('<CohortSection');
    const u = page.indexOf('<UploadSection view');
    expect(q).toBeGreaterThan(0);
    expect(c).toBeGreaterThan(q);
    expect(u).toBeGreaterThan(c);
    expect(page).toMatch(/<CohortSection clientId=\{id\} enabled=\{view\.gate\.quality && sw\.authorized\}[^>]*canEdit=\{canEdit\}/);
  });
});
