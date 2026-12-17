// ADS-17-OPPUI (17 dic 2026): oportunidades del CRM en Leads de un cliente (vista y acción de lectura).
//  - Reglas puras de la vista: fuentes por permiso, mapeo (sugerencias sin pisar, etapas desconocidas, ids inventados),
//    petición (GoHighLevel sin aceptación no lleva optIn), fecha exacta frente a cota, curvas y cierre.
//  - Pintado con datos sintéticos: estados, etapa actual y calidad de la fecha, sin ids de contacto ni datos personales.
//  - Acción: permiso por fuente (lector, editor, admin + aceptación), tenant de la sesión, cliente validado, mapa saneado,
//    lista blanca de lo que sale y errores genéricos. El adaptador se sustituye por un doble (sin base de datos ni red).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TENANT = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CLIENT = '11111111-2222-4333-8444-555555555555';

const perms = vi.hoisted(() => ({ role: 'lector' as 'lector' | 'editor' | 'admin', asked: [] as string[] }));
const load = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/permissions', () => {
  class PermissionError extends Error {
    constructor(message = 'No tienes permiso para hacer esto') {
      super(message);
      this.name = 'PermissionError';
    }
  }
  const allowed: Record<string, string[]> = { lector: ['view'], editor: ['view', 'edit'], admin: ['view', 'edit', 'admin'] };
  return {
    PermissionError,
    requirePermission: async (p: string) => {
      perms.asked.push(p);
      if (!allowed[perms.role].includes(p)) throw new PermissionError();
      return { id: 7, tenantId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', email: 'no-sale@ejemplo.test', passwordHash: 'x' };
    }
  };
});
vi.mock('@/lib/ads/opportunities/source', () => ({ loadOpportunitySnapshot: load, OPPORTUNITIES_ENABLED_BY_DEFAULT: false }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads/leads',
  useSearchParams: () => new URLSearchParams()
}));

import { buildOpportunitySnapshot, emptySnapshot, simulatedOpportunities, type OppRecord, type LagCurve, type OpportunitySnapshot, type PublicStage } from '@/lib/ads/opportunities';
import * as uiActions from '@/lib/ads/opportunities/ui-actions';
import { readOpportunitiesAction } from '@/lib/ads/opportunities/ui-actions';
import {
  allowedSources,
  buildRequest,
  cleanDraft,
  closeLine,
  dateText,
  headline,
  lagLine,
  mapFromStages,
  OpportunitiesView,
  OpportunityPanel,
  sameMap,
  StageMapper,
  unknownStages,
  withSuggestions
} from '@/app/(dashboard)/dashboard/ads/leads/[clientId]/opportunities-view';

const NOW = new Date('2026-12-17T10:00:00Z');
const DAY = 86_400_000;
const ROOT = process.cwd();
const paint = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/[  ]/g, ' ');

/**
 * Por cada <select> pintado, si lleva el ATRIBUTO disabled. Se vacían antes los valores entre comillas para que una
 * clase como `disabled:opacity-50` o el nombre de una etapa del cliente no cuenten como atributo.
 */
const selectDisabled = (html: string): boolean[] =>
  [...html.matchAll(/<select\b([^>]*)>/g)].map((m) => /\sdisabled(?:=|\s|$)/.test(m[1].replace(/"[^"]*"/g, '""')));

function simSnapshot(): OpportunitySnapshot {
  const s = simulatedOpportunities(NOW);
  return buildOpportunitySnapshot({ source: 'simulado', records: s.records, submissions: s.submissions, stageMap: s.stageMap, stageLabels: s.stageLabels, now: NOW });
}

function rec(i: number, patch: Partial<OppRecord> = {}): OppRecord {
  const createdAt = new Date(NOW.getTime() - (20 + i) * DAY);
  return { key: `ext-op-${i}`, contactKey: `ext-contact-${i}`, pipelineId: 'pl', stageId: 'st-raro', stageLabel: null, status: 'abierta', createdAt, stageEnteredAt: new Date(createdAt.getTime() + DAY), statusChangedAt: null, submissionRef: null, value: null, ...patch };
}

/** Embudo propio con una etapa que nadie reconoce («Bandeja Z»), otra sugerible y sin mapa confirmado. */
function rawSnapshot(): OpportunitySnapshot {
  const labels = { 'st-raro': 'Bandeja Z', 'st-cual': 'Cita agendada', 'st-nuevo': 'Nuevo' };
  const records = [rec(1), rec(2, { stageId: 'st-cual' }), rec(3, { stageId: 'st-nuevo' }), rec(4, { stageId: 'st-cual', status: 'ganada', statusChangedAt: new Date(NOW.getTime() - 2 * DAY) })];
  return buildOpportunitySnapshot({ source: 'csv', records, submissions: null, stageMap: {}, stageLabels: labels, now: NOW });
}

const curve = (p: Partial<LagCurve>): LagCurve => ({ kind: 'cualificado', enough: true, reason: null, exactEvents: 12, boundedEvents: 0, unknownEvents: 0, medianDays: 4, p80Days: 9, horizons: [], waitDays: 14, cohorts: [], ...p });

beforeEach(() => {
  perms.role = 'lector';
  perms.asked = [];
  load.mockReset();
  load.mockImplementation(async () => simSnapshot());
});

describe('ADS-17-OPPUI · reglas de la vista', () => {
  it('fuentes: el lector solo el ejemplo; el editor, CSV y GoHighLevel además', () => {
    expect(allowedSources(false)).toEqual(['simulado']);
    expect(allowedSources(true)).toEqual(['simulado', 'csv', 'ghl']);
  });

  it('mapeo: parte de lo mapeado, las sugerencias no pisan lo elegido y las desconocidas se señalan', () => {
    const s = rawSnapshot();
    const base = mapFromStages(s.stages);
    expect(base).toEqual({});
    const unknown = unknownStages(s.stages, base).map((x) => x.label);
    expect(unknown).toEqual(['Bandeja Z']);
    const sug = withSuggestions(s.stages, { 'st-nuevo': 'valido' });
    expect(sug['st-nuevo']).toBe('valido'); // lo elegido se respeta
    expect(sug['st-cual']).toBe('cualificado'); // «Cita agendada» → sugerencia
    expect(sug['st-raro']).toBeUndefined();
    // Una vez mapeada a mano, deja de ser desconocida.
    expect(unknownStages(s.stages, { 'st-raro': 'nuevo' })).toEqual([]);
  });

  it('el borrador solo manda etapas que existen y etapas de Kijutech válidas', () => {
    const stages: PublicStage[] = [{ stageId: 'a', label: 'A', mappedTo: null, suggested: null, count: 1 }];
    const bad = { a: 'venta', inventada: 'venta', a2: 'hackeo' } as unknown as Record<string, 'venta'>;
    expect(cleanDraft(stages, bad)).toEqual({ a: 'venta' });
    expect(sameMap({ a: 'venta' }, { a: 'venta' })).toBe(true);
    expect(sameMap({ a: 'venta' }, { a: 'nuevo' })).toBe(false);
    expect(sameMap({}, { a: 'nuevo' })).toBe(false);
  });

  it('petición: GoHighLevel sin aceptación lleva optIn false; el CSV lleva su texto; el ejemplo sin mapa manda null', () => {
    const base = { map: {}, optIn: false, csvText: 'ref;alta', dateOrder: null, crossWithForms: true } as const;
    expect(buildRequest('ghl', base)).toEqual({ source: 'ghl', stageMap: {}, optIn: false, crossWithForms: true });
    expect(buildRequest('ghl', { ...base, optIn: true }).optIn).toBe(true);
    expect(buildRequest('csv', base)).toEqual({ source: 'csv', stageMap: {}, csvText: 'ref;alta', dateOrder: null });
    expect(buildRequest('simulado', base)).toEqual({ source: 'simulado', stageMap: null });
    expect(buildRequest('csv', base)).not.toHaveProperty('optIn');
  });

  it('fecha: exacta, «antes del» (cota) o «sin fecha»; nunca se presenta una cota como exacta', () => {
    expect(dateText({ date: '2026-11-03', quality: 'exacta' })).not.toMatch(/antes/);
    expect(dateText({ date: '2026-11-03', quality: 'cota' })).toMatch(/^antes del /);
    expect(dateText({ date: null, quality: 'desconocida' })).toBe('sin fecha');
    expect(dateText({ date: '2026-11-03', quality: 'desconocida' })).toBe('sin fecha');
    expect(dateText(null)).toBe('—');
  });

  it('curvas: con datos, mitad y 80 %; sin datos, el motivo; lo que no tiene fecha exacta se cuenta aparte', () => {
    expect(lagLine(curve({}))).toMatch(/^Cualificado: la mitad a los 4 días, el 80 % a los 9; esperar 14 días para juzgar \(12 con fecha exacta\)\.$/);
    const no = lagLine(curve({ enough: false, reason: 'Falta confirmar qué etapa del embudo es «cualificado».', exactEvents: 0, boundedEvents: 3, unknownEvents: 2 }));
    expect(no).toContain('sin curva');
    expect(no).toContain('Falta confirmar');
    expect(no).toContain('5 sin fecha exacta, fuera.');
    expect(lagLine(null)).toBe('');
  });

  it('cierre: sin mapa no hay dato; una caída con el trimestre inmaduro no se afirma', () => {
    expect(closeLine(rawSnapshot()).tone).toBe('muted');
    const s = simSnapshot();
    const cr = s.closeRate!;
    const immature: OpportunitySnapshot = { ...s, closeRate: { ...cr, enough: true, drop: true, dropTrusted: false, currentImmature: true } };
    expect(closeLine(immature).text).toContain('aún no ha madurado');
    const trusted: OpportunitySnapshot = { ...s, closeRate: { ...cr, enough: true, drop: true, dropTrusted: true, currentImmature: false } };
    expect(closeLine(trusted)).toMatchObject({ tone: 'warn' });
    expect(headline(s)).toHaveLength(4);
  });
});

describe('ADS-17-OPPUI · lo que se pinta', () => {
  it('con el ejemplo: agregados, etapa actual con fecha exacta y «antes de», sin ids de contacto ni datos personales', () => {
    const html = paint(createElement(OpportunityPanel, { snapshot: simSnapshot() }));
    expect(html).toContain('data-opp-state="ok"');
    expect(html).toContain('Oportunidades');
    expect(html).toContain('Fecha exacta');
    expect(html).toContain('Antes de esta fecha');
    expect(html).toContain('Leads del negocio por mes');
    expect(html).not.toMatch(/sim-[ocs]-|sim-pl-/);
    expect(html).not.toMatch(/[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}/i);
    expect(html).not.toMatch(/\d{9,}/);
    expect(JSON.stringify(simSnapshot())).not.toMatch(/sim-[ocs]-|contactKey/);
  });

  it('etapas sin mapear: la tabla las marca y el mapeador señala la desconocida; el lector no puede cambiarla', () => {
    const s = rawSnapshot();
    expect(paint(createElement(OpportunityPanel, { snapshot: s }))).toContain('Sin mapear');
    const reader = paint(createElement(StageMapper, { stages: s.stages, draft: {}, canEdit: false }));
    expect(reader).toContain('Desconocida');
    expect(reader).toContain('Sugerida: Cualificado');
    expect(reader).toContain('data-stage-state="desconocida"');
    // Una lista por etapa, todas bloqueadas para el lector y todas abiertas para el editor.
    expect(selectDisabled(reader)).toEqual(s.stages.map(() => true));
    const editor = paint(createElement(StageMapper, { stages: s.stages, draft: { 'st-raro': 'nuevo' }, canEdit: true }));
    expect(editor).not.toContain('Desconocida');
    expect(selectDisabled(editor)).toEqual(s.stages.map(() => false));
    // El ayudante distingue el atributo de una clase o un texto con la palabra.
    expect(selectDisabled('<select class="disabled:opacity-50" aria-label="Etapa disabled"><option>x</option></select>')).toEqual([false]);
    expect(selectDisabled('<select class="x" disabled=""></select>')).toEqual([true]);
    expect(paint(createElement(StageMapper, { stages: [], draft: {}, canEdit: true }))).toContain('Sin etapas leídas.');
  });

  it('estados sin datos: apagado como estado; error y sin permiso como alerta', () => {
    expect(paint(createElement(OpportunityPanel, { snapshot: emptySnapshot('apagado', 'Apagado.') }))).toContain('role="status"');
    for (const st of ['error', 'sin_permiso'] as const) {
      const html = paint(createElement(OpportunityPanel, { snapshot: emptySnapshot(st, 'Algo falló.', 'ghl') }));
      expect(html).toContain('role="alert"');
      expect(html).toContain('Algo falló.');
    }
  });

  it('la sección: el lector solo ve «Ejemplo»; el editor ve CSV y GoHighLevel; pintar no llama al servidor', () => {
    const reader = paint(createElement(OpportunitiesView, { clientId: CLIENT, canEdit: false }));
    expect(reader).toContain('aria-label="Origen de las oportunidades"');
    expect(reader).toContain('Ejemplo');
    expect(reader).not.toContain('>CSV<');
    expect(reader).not.toContain('GoHighLevel<');
    const editor = paint(createElement(OpportunitiesView, { clientId: CLIENT, canEdit: true }));
    expect(editor).toContain('>CSV<');
    expect(editor).toContain('GoHighLevel');
    expect(load).not.toHaveBeenCalled();
    expect(perms.asked).toEqual([]);
  });
});

describe('ADS-17-OPPUI · acción de lectura: permisos, aislamiento y lo que sale', () => {
  it('ejemplo con lector: pide «view», usa el tenant de la sesión y el cliente pedido', async () => {
    const r = await readOpportunitiesAction(CLIENT, { source: 'simulado', tenantId: 'otro-tenant' } as never);
    expect(r.ok).toBe(true);
    expect(perms.asked).toEqual(['view']);
    expect(load).toHaveBeenCalledTimes(1);
    const [tenant, client, opts] = load.mock.calls[0];
    expect(tenant).toBe(TENANT);
    expect(client).toBe(CLIENT);
    expect(opts).toMatchObject({ enabled: true, source: 'simulado', stageMap: undefined });
    expect(JSON.stringify(r)).not.toMatch(/no-sale@|passwordHash|tenantId/);
  });

  it('CSV: el lector no puede (y no se lee nada); el editor sí, sin texto o demasiado grande se rechaza', async () => {
    const denied = await readOpportunitiesAction(CLIENT, { source: 'csv', csvText: 'ref;alta' });
    expect(denied).toEqual({ ok: false, error: 'No tienes permiso para hacer esto' });
    expect(load).not.toHaveBeenCalled();
    perms.role = 'editor';
    expect(await readOpportunitiesAction(CLIENT, { source: 'csv', csvText: '   ' })).toMatchObject({ ok: false });
    expect(await readOpportunitiesAction(CLIENT, { source: 'csv', csvText: 'x'.repeat(5_000_001) })).toEqual({ ok: false, error: 'El CSV es demasiado grande.' });
    expect(load).not.toHaveBeenCalled();
    const ok = await readOpportunitiesAction(CLIENT, { source: 'csv', csvText: 'ref;alta\nA1;2026-11-02', dateOrder: 'dmy' });
    expect(ok.ok).toBe(true);
    expect(load.mock.calls[0][2]).toMatchObject({ source: 'csv', csvText: 'ref;alta\nA1;2026-11-02', dateOrder: 'dmy', crossWithForms: false, pipelineId: null });
  });

  it('GoHighLevel: el editor no puede; el admin sin aceptación obtiene «apagado» sin leer; con aceptación lee', async () => {
    perms.role = 'editor';
    expect(await readOpportunitiesAction(CLIENT, { source: 'ghl', optIn: true })).toMatchObject({ ok: false });
    expect(load).not.toHaveBeenCalled();
    perms.role = 'admin';
    const off = await readOpportunitiesAction(CLIENT, { source: 'ghl' });
    expect(off.ok && off.snapshot.state).toBe('apagado');
    const truthy = await readOpportunitiesAction(CLIENT, { source: 'ghl', optIn: 'true' as unknown as boolean });
    expect(truthy.ok && truthy.snapshot.state).toBe('apagado');
    expect(load).not.toHaveBeenCalled();
    perms.asked = [];
    await readOpportunitiesAction(CLIENT, { source: 'ghl', optIn: true, crossWithForms: true, pipelineId: 'pl-1' });
    expect(perms.asked).toEqual(['admin']);
    expect(load.mock.calls[0][2]).toMatchObject({ enabled: true, source: 'ghl', crossWithForms: true, pipelineId: 'pl-1' });
  });

  it('entrada mala: cliente no válido, fuente desconocida y mapa con basura', async () => {
    expect(await readOpportunitiesAction('../otro', { source: 'simulado' })).toEqual({ ok: false, error: 'Cliente no encontrado.' });
    expect(await readOpportunitiesAction(CLIENT, { source: 'sql' as never })).toEqual({ ok: false, error: 'Fuente no válida.' });
    expect(await readOpportunitiesAction(CLIENT, null as never)).toEqual({ ok: false, error: 'Fuente no válida.' });
    expect(load).not.toHaveBeenCalled();
    perms.role = 'admin';
    const big: Record<string, string> = { 'st-ok': 'venta', 'st bad': 'venta', 'st-x': 'jefe', __proto__x: 'nuevo' };
    for (let i = 0; i < 300; i++) big[`k${i}`] = 'nuevo';
    await readOpportunitiesAction(CLIENT, { source: 'ghl', optIn: true, stageMap: big as never, pipelineId: 'a b;drop', months: 2.5 });
    const opts = load.mock.calls[0][2];
    expect(opts.stageMap['st-ok']).toBe('venta');
    expect(opts.stageMap['st bad']).toBeUndefined();
    expect(opts.stageMap['st-x']).toBeUndefined();
    expect(Object.keys(opts.stageMap).length).toBeLessThanOrEqual(200);
    expect(opts.pipelineId).toBeNull();
    expect(opts.months).toBeUndefined();
  });

  it('lista blanca: lo que se cuela del adaptador (contacto, correos, teléfonos, campos de más) no sale', async () => {
    const s = simSnapshot();
    const poisoned = {
      ...s,
      token: 'secreto',
      locationId: 'loc-123',
      message: 'Escribe a persona@cliente.es',
      rows: s.rows.slice(0, 3).map((r, i) => ({ ...r, contactKey: `ext-contact-${i}`, key: `ext-op-${i}`, ref: i === 0 ? 'ext-op-0' : r.ref, stageLabel: i === 1 ? 'Llamar al 612 345 678' : r.stageLabel })),
      stages: [...s.stages, { stageId: 'id con espacios', label: 'x', mappedTo: null, suggested: null, count: 1 }],
      warnings: ['Fila de juan@correo.com', 'Lectura del 2026-11-03 completa.']
    } as unknown as OpportunitySnapshot;
    load.mockImplementationOnce(async () => poisoned);
    const r = await readOpportunitiesAction(CLIENT, { source: 'simulado' });
    expect(r.ok).toBe(true);
    const out = JSON.stringify(r);
    expect(out).not.toMatch(/secreto|loc-123|ext-contact|ext-op|@cliente\.es|juan@|612 345 678|id con espacios/);
    if (!r.ok) throw new Error('esperaba ok');
    expect(r.snapshot.rows[0].ref).toBe('O1');
    expect(Object.keys(r.snapshot.rows[0]).sort()).toEqual(['cohortMonth', 'leadDate', 'leadDateFrom', 'match', 'qualifiedAt', 'ref', 'stage', 'stageLabel', 'stageSince', 'status', 'value', 'wonAt']);
    // Una fecha ISO no se confunde con un teléfono.
    expect(r.snapshot.warnings).toContain('Lectura del 2026-11-03 completa.');
  });

  it('un fallo del adaptador: mensaje genérico, sin detalle técnico', async () => {
    load.mockImplementationOnce(async () => {
      throw new Error('failed query: select secret_encrypted from client_connections');
    });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await readOpportunitiesAction(CLIENT, { source: 'simulado' });
    err.mockRestore();
    expect(r).toEqual({ ok: false, error: 'No se pudieron leer las oportunidades' });
  });
});

describe('ADS-17-OPPUI · código: una sola acción de lectura, sin servidor en el cliente', () => {
  const view = readFileSync(join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]', 'opportunities-view.tsx'), 'utf8');
  const actions = readFileSync(join(ROOT, 'lib', 'ads', 'opportunities', 'ui-actions.ts'), 'utf8');

  it('la vista solo importa la acción de lectura y nada de base de datos, server-only, el adaptador ni otros módulos', () => {
    const imports = [...view.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.some((i) => /lib\/db|server-only|opportunities\/(source|ghl)|operaciones|seo|lib\/core/.test(i))).toBe(false);
    expect(view.match(/import \{([^}]+)\} from '@\/lib\/ads\/opportunities\/ui-actions'/)?.[1].trim()).toBe('readOpportunitiesAction');
    expect(view).not.toMatch(/\bconfirm\(|tenantId|\.toFixed\(|new Intl\.|contactKey/);
    expect(view).toMatch(/export function OpportunitiesView\(\{ clientId, canEdit \}: \{ clientId: string; canEdit: boolean \}\)/);
  });

  it('la acción es «use server», exporta una sola función y pide permiso; no escribe ni enciende nada', () => {
    expect(actions.slice(0, 20)).toContain("'use server'");
    // Lo que de verdad expone el módulo (cada export es un endpoint) y, en el texto, una sola declaración exportada a
    // principio de línea: los comentarios que mencionan «export» no cuentan.
    expect(Object.keys(uiActions).filter((k) => k !== '__esModule')).toEqual(['readOpportunitiesAction']);
    expect(actions.match(/^[ \t]*export\b/gm)?.length).toBe(1);
    expect(actions).toMatch(/export async function readOpportunitiesAction[\s\S]*requirePermission\(/);
    expect(actions).toMatch(/ghl: 'admin'/);
    expect(actions).not.toMatch(/\.insert\(|\.update\(|\.delete\(|db\.execute|fetch\(/);
  });
});
