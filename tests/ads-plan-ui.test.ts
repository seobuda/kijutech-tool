// ADS-17-PLAN (17 dic 2026): Planificación como lista compacta, Acuerdo con lectura del vigente y grupos plegables, y Mes
// con el cierre a la vista y lo demás plegado.
//  - Reglas puras de cada fila (plan-rows.ts): siguiente acción, riesgo, impacto, orden, respuestas agrupadas.
//  - Pintado con 50 filas sintéticas (sin base de datos ni Google): cada fila enseña impacto, riesgo, estado y siguiente
//    acción; la lista tiene alto máximo y cabecera fija; el detalle va dentro de la fila; quien edita ve las respuestas en
//    tres grupos y el lector ninguna; no hay botón «Ejecutar» (nada se aplica en Google Ads desde aquí).
//  - Acuerdo: grupos del formulario, cerrados con acuerdo vigente y abiertos sin él; guardado en barra fija.
//  - Mes: reunión, valor y origen son plegados con su ancla; el histórico de previsiones, plegado.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PlanItemView, PlanView } from '@/lib/ads/plan-views';
import { PLAN_RESPONSES, PLAN_RESPONSE_LABEL } from '@/lib/ads/plan-labels';
import { emptyAgreement } from '@/lib/ads/revision-rules';
import { canExperiment, canRespond, impactOf, isPending, nextStep, responseGroups, responseOptions, riskOf, sortRows } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-rows';
import { ItemDetail } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-section';
import { PlanBar, PlanVistaView } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-view';
import { AGREEMENT_GROUPS, groupOfField, groupsWithMissing, missingAgreementFields } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/acuerdo/agreement-check';
import { AgreementFormView } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/acuerdo/agreement-form';
import { historySummary } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/mes-view';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown } & Record<string, unknown>) => React.createElement('a', { href: String(href), ...rest }, children)
  };
});

const ACC = '00000000-0000-4000-8000-0000000000aa';
const item = (k: number, over: Partial<PlanItemView> = {}): PlanItemView => ({
  id: `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`,
  capability: 'EST-03',
  capLabel: 'Estructura',
  section: 'dinero',
  kind: 'recomendacion',
  status: 'mal',
  risk: 'R2',
  title: `Elemento ${k}`,
  lines: ['Evidencia de prueba'],
  todo: ['Cambiarlo a mano en Google Ads'],
  exposure: 100 + k,
  currency: 'EUR',
  prediction: null,
  blockedUntil: null,
  campaignCount: 1,
  response: null,
  responseLabel: null,
  responseReason: null,
  respondedBy: null,
  respondedAt: null,
  appliedAt: null,
  appliedEvent: null,
  draft: null,
  priority: k,
  ...over
});

function planView(items: PlanItemView[]): PlanView {
  return {
    account: { id: ACC, name: 'Cuenta de prueba', simulated: true, currency: 'EUR' },
    review: { id: '00000000-0000-4000-8000-0000000000bb', createdAt: '2026-12-15T10:00:00Z', createdBy: null, readAt: null, readBy: null, periodFrom: '2026-11-15', periodTo: '2026-12-14' },
    summary: { quarterly: '' } as unknown as PlanView['summary'],
    items,
    top: [],
    counts: { mal: items.length, info: 0, bien: 0, noComprobado: 0, apagada: 0 },
    settings: { leadQuality: null, lowVolumeOn: [], sectorKey: null, separation: {}, nextReviewOn: null, lastError: null, leadsMonth: 10, leadsMin: 20 },
    lowVolume: [],
    adGroups: [],
    campaigns: [],
    data: [],
    outcomes: [],
    experiments: []
  };
}

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasButton = (html: string, label: string) => new RegExp(`<button[^>]*>(?:(?!</button>)[\\s\\S])*?${esc(label)}(?:(?!</button>)[\\s\\S])*?</button>`).test(html);

describe('ADS-17-PLAN · reglas de cada fila de Planificación', () => {
  it('siguiente acción: respondido, aplicado, bloqueado, borrador, cliente y pendiente', () => {
    // Revisión visual a 1440: R1 y R3 decían lo mismo. Ahora el riesgo cambia la acción y el alto pide consultar antes.
    expect(nextStep(item(1)).label).toBe('Aplicar a mano y medir');
    expect(nextStep(item(1, { risk: 'R1' })).label).toBe('Aplicar a mano');
    expect(nextStep(item(1, { risk: 'R3' })).label).toBe('Consultar antes de aplicar');
    expect(nextStep(item(1, { risk: 'R3' })).tone).toBe('danger');
    expect(nextStep(item(1, { risk: 'R3', status: 'info', kind: 'propuesta' })).label).toBe('Consultar antes de aplicar');
    expect(nextStep(item(1, { risk: 'R3', response: 'mas_tarde' })).label).toBe('Aplazado');
    expect(new Set(['R0', 'R1', 'R2', 'R3'].map((risk) => nextStep(item(1, { risk })).label)).size).toBe(3);
    expect(nextStep(item(1)).decide).toBe(true);
    expect(nextStep(item(1, { response: 'hecho' })).decide).toBe(false);
    expect(nextStep(item(1, { todo: [] })).label).toBe('Revisar');
    expect(nextStep(item(1, { kind: 'borrador' })).label).toBe('Revisar el borrador');
    expect(nextStep(item(1, { risk: 'RC' })).label).toBe('Hablarlo con el cliente');
    // Sin fechas AAAA-MM-DD a la vista.
    expect(nextStep(item(1, { blockedUntil: '2026-12-20' })).label).toBe('Esperar al 20 dic');
    expect(nextStep(item(1, { response: 'mas_tarde' })).label).toBe('Aplazado');
    expect(nextStep(item(1, { response: 'hecho' })).label).toBe('Registrado como hecho');
    expect(nextStep(item(1, { response: 'no_aplica' })).label).toBe('Descartado con motivo');
    expect(nextStep(item(1, { appliedAt: '2026-12-10T00:00:00Z' })).label).toBe('Revisar historial');
    expect(nextStep(item(1, { changedSincePlan: true }))).toMatchObject({ label: 'Revisar historial', decide: true });
    expect(isPending(item(1, { appliedAt: '2026-12-10T00:00:00Z' }))).toBe(true);
    expect(nextStep(item(1, { status: 'bien' })).label).toBe('Nada');
    expect(nextStep(item(1, { status: 'no_comprobado' })).label).toBe('Faltan datos');
    // Ninguna siguiente acción promete ejecutar en Google Ads.
    for (const s of ['mal', 'info', 'bien', 'apagada', 'no_comprobado']) expect(nextStep(item(1, { status: s })).label).not.toMatch(/ejecut/i);
  });

  it('riesgo con tono, impacto solo si está mal, y orden: pendiente y con más dinero primero', () => {
    expect(riskOf(item(1, { risk: 'R3' }))).toEqual({ label: 'alto', tone: 'danger' });
    expect(riskOf(item(1, { risk: 'R1' })).label).toBe('bajo');
    expect(riskOf(item(1, { risk: 'RC' })).label).toBe('cliente');
    expect(impactOf(item(1, { exposure: 50 }))).toBe(50);
    expect(impactOf(item(1, { exposure: 50, status: 'info' }))).toBeNull();
    const rows = sortRows([item(1, { exposure: 10 }), item(2, { response: 'hecho', exposure: 999 }), item(3, { exposure: 300 }), item(4, { status: 'info', kind: 'argumento', exposure: null })]);
    expect(rows.map((r) => r.title)).toEqual(['Elemento 3', 'Elemento 1', 'Elemento 4', 'Elemento 2']);
    expect(isPending(item(2, { response: 'hecho' }))).toBe(false);
  });

  it('respuestas agrupadas en registrar hecho, aplazar y descartar, con la misma regla de siempre', () => {
    const groups = (i: PlanItemView) => responseGroups(responseOptions(i, PLAN_RESPONSES)).map((g) => `${g.key}:${g.options.join('+')}`);
    expect(groups(item(1))).toEqual(['hecho:hecho', 'aplazar:mas_tarde', 'descartar:cliente_lo_quiere+no_aplica']);
    expect(groups(item(1, { kind: 'borrador' }))).toEqual(['hecho:aprobado', 'descartar:descartado']);
    // La evidencia no se «hace»: solo se aplaza o se descarta.
    expect(groups(item(1, { kind: 'evidencia' }))).toEqual(['aplazar:mas_tarde', 'descartar:cliente_lo_quiere+no_aplica']);
    expect(canRespond(item(1, { kind: 'evidencia', status: 'info' }))).toBe(false);
    expect(canRespond(item(1, { status: 'bien' }))).toBe(false);
    expect(canExperiment(item(1, { risk: 'R1', campaignCount: 4 }))).toBe(true);
    expect(canExperiment(item(1, { risk: 'R2', campaignCount: 9 }))).toBe(false);
  });
});

describe('ADS-17-PLAN · Planificación pintada con 50 filas', () => {
  const items = Array.from({ length: 50 }, (_, k) => item(k + 1, k % 7 === 0 ? { kind: 'borrador', risk: 'R1' } : k % 5 === 0 ? { risk: 'RC', kind: 'argumento', status: 'info', exposure: null } : {}));
  const render = (canEdit: boolean) => renderToStaticMarkup(createElement(PlanVistaView, { v: planView(items), canEdit, vista: 'dinero' }));

  it('cada fila enseña impacto, riesgo, estado y siguiente acción, y el detalle va dentro de la fila', () => {
    const html = render(true);
    expect(html.match(/<li id="elemento-/g)?.length).toBe(50);
    for (const label of ['Impacto', 'Riesgo', 'Estado', 'Siguiente acción']) expect(html.match(new RegExp(`<span class="sr-only">${label}: </span>`, 'g'))?.length, label).toBe(50);
    // Lista acotada con cabecera fija (patrón de Rendimiento).
    expect(html).toContain('max-h-[70vh] overflow-auto rounded-lg border');
    expect(html).toContain('sticky top-0');
    // Detalle bajo demanda: cada fila es un plegado nativo que se abre en su sitio.
    expect(html.match(/<details><summary/g)?.length).toBe(50);
    expect(html).toContain('Cambiarlo a mano en Google Ads');
    // Bloque y ancla de la vista intactos.
    expect(html).toContain('data-bloque="sec-dinero"');
    expect(html).toContain(`/dashboard/ads/cuentas/${ACC}/rendimiento?nivel=palabras`);
  });

  it('quien edita ve las respuestas en tres grupos; el lector, ninguna; nadie ve «Ejecutar»', () => {
    const editor = render(true);
    for (const g of ['Registrar como hecho', 'Aplazar', 'Descartar']) expect(editor).toContain(`aria-label="${g}"`);
    expect(hasButton(editor, PLAN_RESPONSE_LABEL.hecho)).toBe(true);
    expect(hasButton(editor, PLAN_RESPONSE_LABEL.mas_tarde)).toBe(true);
    expect(hasButton(editor, PLAN_RESPONSE_LABEL.aprobado)).toBe(true);
    const lector = render(false);
    for (const l of [...Object.values(PLAN_RESPONSE_LABEL), 'Probar en la mitad']) expect(hasButton(lector, l), l).toBe(false);
    for (const html of [editor, lector]) expect(hasButton(html, 'Ejecutar')).toBe(false);
  });
});

describe('ADS-17-PLAN · Margen: las decisiones antes que el contexto', () => {
  const summary = {
    leadsMonth: 12,
    leadsWeek: 3,
    spend30: 900,
    cpl30: 75,
    cplMax: { value: 80, source: 'acuerdo', note: 'del acuerdo' },
    lights: { medicion: { state: 'verde', why: 'Conversiones medidas' }, calidad: { state: 'gris', why: 'Sin dato del cliente' }, capacidad: { state: 'ambar', why: 'Cerca del tope' }, green: false },
    curve: { b: 0.5, bLow: 0.4, bHigh: 0.6, source: 'simulador', note: 'curva de prueba' },
    curveNote: '',
    marginalCpl: 110,
    scenarios: [
      { delta: 0, spend: 900, leadsLow: 11, leadsHigh: 13, marginalCpl: null, overCapacity: false },
      { delta: 0.2, spend: 1080, leadsLow: 12, leadsHigh: 15, marginalCpl: 120, overCapacity: true }
    ],
    brandSpend30: 50,
    quarterly: 'Guion'
  } as unknown as PlanView['summary'];
  const items = [item(1, { section: 'margen', risk: 'R1', title: 'Bajo' }), item(2, { section: 'margen', risk: 'R3', title: 'Alto' }), item(3, { section: 'planificacion', blockedUntil: '2026-12-20' })];
  const v = { ...planView(items), summary, settings: { ...planView([]).settings, nextReviewOn: '2026-12-29' } };
  const html = renderToStaticMarkup(createElement(PlanVistaView, { v, canEdit: true, vista: 'margen' }));
  const bar = renderToStaticMarkup(createElement(PlanBar, { v, canEdit: true, vista: 'margen' }));

  it('las secciones con decisiones van antes que semáforo, cifras y escenarios; los escenarios, plegados', () => {
    const blocks = [...html.matchAll(/data-bloque="([^"]+)"/g)].map((m) => m[1]);
    expect(blocks).toEqual(['sec-margen', 'sec-planificacion', 'semaforo', 'cifras', 'escenarios']);
    expect(html).toMatch(/<details id="escenarios" data-plegado="" data-bloque="escenarios"/);
    expect(html).not.toMatch(/<details[^>]*id="escenarios"[^>]*open/);
    // El contexto va en una columna lateral en escritorio y debajo en móvil.
    expect(html).toContain('xl:grid-cols-[minmax(0,1fr)_18rem]');
    expect(html).toContain('<aside aria-label="Contexto para escalar"');
    // Ninguna cifra destacada compite con las decisiones.
    expect(html).not.toContain('text-2xl');
  });

  it('la siguiente acción es un control por fila, distinta según el riesgo, y el alto avisa de consultar', () => {
    expect(html).toContain('Aplicar a mano<');
    expect(html).toContain('Consultar antes de aplicar');
    expect(html).toContain('Riesgo alto: consúltalo antes de aplicar el cambio.');
    expect(html.match(/inline-flex h-7 max-w-full items-center/g)?.length).toBe(2);
    // El control abre el detalle (el propio summary); no hay un botón que simule ejecutar.
    expect(hasButton(html, 'Aplicar a mano')).toBe(false);
    expect(hasButton(html, 'Ejecutar')).toBe(false);
  });

  it('sin fechas AAAA-MM-DD en la barra ni en las filas', () => {
    for (const h of [html, bar]) expect(h.replace(/id="[^"]*"/g, '')).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    expect(bar).toContain('15 nov → 14 dic');
    expect(bar).toContain('próxima 29 dic');
    expect(html).toContain('Esperar al 20 dic');
  });
});

describe('ADS-17-PLAN · Acuerdo con grupos plegables', () => {
  it('cada campo que falta cae en su grupo', () => {
    const f = emptyAgreement('2026-12-17');
    const missing = missingAgreementFields(f, { needsReason: true, reason: '' });
    for (const k of missing.keys()) expect(AGREEMENT_GROUPS).toContain(groupOfField(k));
    expect(groupOfField('svc.0.ticket')).toBe('economia');
    expect(groupOfField('budgetUsual')).toBe('inversion');
    expect(groupOfField('reason')).toBe('pacto');
    expect([...groupsWithMissing(missing)].sort()).toEqual(['economia', 'inversion', 'pacto']);
  });

  it('con acuerdo vigente los grupos arrancan cerrados; sin él, abiertos; el guardado va en barra fija', () => {
    const props = { accountId: ACC, initial: emptyAgreement('2026-12-17'), currency: 'EUR', leadsPerMonth: 10, canSave: true, cannotSave: null, feeHidden: true, needsReason: true, baseVersion: 1, storedCplMax: 40 };
    const closed = renderToStaticMarkup(createElement(AgreementFormView, { ...props, collapsed: true }));
    const open = renderToStaticMarkup(createElement(AgreementFormView, { ...props, collapsed: false }));
    expect(closed.match(/<details class="group rounded-lg border">/g)?.length).toBe(AGREEMENT_GROUPS.length);
    expect(open.match(/<details open="" class="group rounded-lg border">/g)?.length).toBe(AGREEMENT_GROUPS.length);
    for (const html of [closed, open]) {
      expect(html).toContain('sticky bottom-0');
      expect(hasButton(html, 'Guardar borrador')).toBe(true);
      expect(hasButton(html, 'Pactar y activar')).toBe(true);
      // Todos los campos siguen ahí aunque el grupo esté cerrado.
      expect(html).toContain('Ticket medio');
      expect(html).toContain('Por qué cambia el acuerdo');
    }
  });

  it('la página enseña la lectura compacta del vigente y el lector no ve el formulario', () => {
    const page = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'acuerdo', 'page.tsx'), 'utf8');
    expect(page).toContain('<dl id="vigente"');
    expect(page).toContain('collapsed={v.hasCurrent}');
    expect(page).toMatch(/canEdit \? \(\s*<AgreementFormView/);
  });
});

describe('ADS-17-PLAN · Mes: cierre a la vista, lo demás plegado', () => {
  it('reunión, valor y origen son plegados con su ancla, y el histórico de previsiones se pliega', () => {
    const src = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'mes', 'mes-view.tsx'), 'utf8');
    for (const id of ['reunion', 'valor', 'origen']) expect(src).toContain(`<Fold id="${id}" block`);
    for (const id of ['cifras', 'cierre', 'prevision', 'informe']) expect(src).toContain(`<Block id="${id}">`);
    expect(src).toContain('{historySummary(v.forecastHistory)}');
  });

  it('el resumen del histórico dice cuántas previsiones y cuántas cayeron dentro', () => {
    const f = (inRange: boolean | null) => ({ month: '2026-10-01', label: 'oct', p10: 1, p50: 2, p90: 3, actual: 2, inRange, errorPct: 0, retro: false }) as unknown as Parameters<typeof historySummary>[0][number];
    expect(historySummary([f(true), f(false), f(null)])).toBe('Previsiones anteriores (3) · 1 de 2 dentro del rango');
    expect(historySummary([f(null)])).toBe('Previsiones anteriores (1)');
  });
});

it('la recomendación distingue práctica de cambio y oculta el enlace real sin permisos o con incidencias',()=>{
  const render=(canEdit:boolean,id:number,over:Partial<PlanItemView>={},simulated=false)=>renderToStaticMarkup(createElement(ItemDetail,{simulated,account:{id:ACC,name:'Cuenta',simulated,currency:'EUR'},
    canEdit,i:item(1,{kind:'propuesta',operations:[{id,title:'Horario',guard:'Comprobar',check:'Verificar',practiceHref:`/dashboard/ads/cuentas/${ACC}/planificacion?vista=margen&practica=${id}#practica`}],...over})
  }));
  expect(render(true,1)).toContain('Preparar mejora · Horario');
  expect(render(true,1)).toContain('practica=1#practica');
  expect(render(false,1)).not.toContain('Preparar mejora · Horario');
  expect(render(true,1,{},true)).not.toContain('Preparar mejora · Horario');
  expect(render(true,4)).toContain('Preparar mejora · Horario');
  expect(render(true,17)).not.toContain('Preparar mejora · Horario');
  expect(render(true,1,{measurementIssue:true})).not.toContain('Preparar mejora · Horario');
  expect(render(true,1,{changedSincePlan:true})).not.toContain('Preparar mejora · Horario');
});
