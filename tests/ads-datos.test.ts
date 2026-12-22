// Módulo Google Ads · pestaña «Datos» de una cuenta (29 nov 2026).
//  - Puro, con valores a mano: periodo de la URL, totales, CTR, CPC, CPL, cuota ponderada por elegibles, comparación con el
//    periodo anterior, «sin datos» frente a 0, por acción (principal, retraso de importadas y subidas), por horas, enlace
//    desde un hallazgo y CSV.
//  - Base de datos en modo simulado (tenant de prueba propio que se borra al terminar): las cuatro vistas, el filtro de
//    campaña, los días sin datos frente a los días a cero, las horas, el enlace de los hallazgos y que otra cuenta no ve nada.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsChangeEvents, adsDailyCampaign, adsDailyCoverage, adsHourlyCampaign, tenants } from '@/lib/db/schema';
import {
  actionLag,
  actionPivot,
  buildDays,
  changeActorLabel,
  compareTotals,
  datosHref,
  deltaOf,
  derive,
  findingDatosHref,
  hourlyDay,
  parsePeriod,
  shareOf,
  totalsOf,
  ZERO_SUMS,
  type Sums
} from '@/lib/ads/datos';
import { csvCell, shareShort, sortByMetric, toCsv } from '@/lib/ads/datos-csv';
import type { DatosReady, DatosView } from '@/lib/ads/datos-views';
import { SHARE_FLOOR } from '@/lib/ads/share';
import { addDays, zonedParts } from '@/lib/ads/rules';

const TODAY = '2026-11-29';
const close = (a: number | null | undefined, b: number, eps = 1e-6) => {
  expect(a).not.toBeNull();
  expect(Math.abs((a as number) - b)).toBeLessThan(eps);
};
const S = (o: Partial<Sums>): Sums => ({ ...ZERO_SUMS, ...o });

/** La carga tiene que traer cifras maduras: si no hay vista o está pendiente, la prueba falla aquí y lo dice. */
function assertReady(v: DatosView | null): asserts v is DatosReady {
  if (!v) throw new Error('datosView no devolvió nada');
  if (v.status !== 'ready') throw new Error(`Se esperaban cifras maduras y la vista está en «${v.status}»`);
}

describe('Datos · periodo de la URL', () => {
  it('sin nada: los últimos 14 días cerrados (acaban ayer) y el periodo anterior de la misma duración', () => {
    const p = parsePeriod({}, TODAY);
    expect(p).toMatchObject({ from: '2026-11-15', to: '2026-11-28', days: 14, preset: 14, compare: true, prevFrom: '2026-11-01', prevTo: '2026-11-14', notice: null });
  });
  it('7, 30 y 90; un valor raro vuelve a 14; comparar=0 quita la comparación', () => {
    expect(parsePeriod({ p: '7' }, TODAY)).toMatchObject({ from: '2026-11-22', to: '2026-11-28', days: 7 });
    expect(parsePeriod({ p: '90' }, TODAY).days).toBe(90);
    expect(parsePeriod({ p: '45' }, TODAY).days).toBe(14);
    expect(parsePeriod({ p: '30', comparar: '0' }, TODAY).compare).toBe(false);
  });
  it('desde/hasta: al revés se dan la vuelta, el futuro se corta en hoy y más de 400 días se recortan', () => {
    expect(parsePeriod({ desde: '2026-11-10', hasta: '2026-11-01' }, TODAY)).toMatchObject({ from: '2026-11-01', to: '2026-11-10', days: 10, preset: null, prevFrom: '2026-10-22', prevTo: '2026-10-31' });
    expect(parsePeriod({ desde: '2026-11-20', hasta: '2026-12-31' }, TODAY)).toMatchObject({ to: TODAY, days: 10 });
    const big = parsePeriod({ desde: '2023-01-01', hasta: '2026-11-28' }, TODAY);
    expect(big.days).toBe(400);
    expect(big.from).toBe(addDays('2026-11-28', -399));
    expect(big.notice).toMatch(/400/);
    expect(parsePeriod({ desde: 'basura', hasta: '2026-11-20' }, TODAY)).toMatchObject({ to: '2026-11-20', days: 14 });
  });
  it('revisor: un 31 de febrero no llega a la consulta; el formulario con las fechas del periodo rápido sigue siendo «últimos N»', () => {
    expect(parsePeriod({ desde: '2026-02-31', hasta: '2026-03-05' }, TODAY)).toMatchObject({ to: '2026-03-05', from: '2026-02-20' });
    expect(parsePeriod({ p: '14', desde: '2026-11-15', hasta: '2026-11-28' }, TODAY)).toMatchObject({ preset: 14, days: 14 });
    expect(parsePeriod({ p: '14', desde: '2026-11-10', hasta: '2026-11-28' }, TODAY)).toMatchObject({ preset: null, days: 19 });
  });
  it('enlace con solo lo que no es por defecto', () => {
    expect(datosHref('a')).toBe('/dashboard/ads/cuentas/a/datos');
    expect(datosHref('a', { preset: 30, campaign: '123', compare: false, vista: 'campanas' })).toBe('/dashboard/ads/cuentas/a/datos?vista=campanas&p=30&campana=123&comparar=0');
    expect(datosHref('a', { from: '2026-11-01', to: '2026-11-05' })).toBe('/dashboard/ads/cuentas/a/datos?desde=2026-11-01&hasta=2026-11-05');
  });
});

describe('Datos · cifras con valores a mano', () => {
  it('CTR, CPC y CPL se calculan sobre lo sumado; sin conversiones no hay CPL (ni 0 ni infinito)', () => {
    const m = derive(S({ cost: 150, impressions: 2000, clicks: 100, conversions: 6 }));
    close(m.ctr, 0.05);
    close(m.cpc, 1.5);
    close(m.cpl, 25);
    expect(derive(S({ cost: 40, impressions: 100, clicks: 10 })).cpl).toBeNull();
    expect(derive(ZERO_SUMS)).toMatchObject({ ctr: null, cpc: null, cpl: null, cost: 0 });
  });

  const days = buildDays({
    from: '2026-11-24',
    to: TODAY,
    today: TODAY,
    sums: new Map([
      ['2026-11-24', S({ cost: 100, impressions: 1000, clicks: 50, conversions: 2 })],
      ['2026-11-25', S({ cost: 60, impressions: 500, clicks: 30, conversions: 4 })],
      ['2026-11-27', S({ cost: 10, impressions: 100, clicks: 5 })],
      [TODAY, S({ cost: 5, impressions: 40, clicks: 2 })]
    ]),
    shareRows: [
      { campaignNativeId: '1', day: '2026-11-24', impressions: 900, is: 0.9, budgetLost: 0.05, rankLost: 0.05 },
      { campaignNativeId: '1', day: '2026-11-25', impressions: 100, is: 0.2, budgetLost: 0.7, rankLost: 0.1 }
    ],
    // 24 y 25 confirmados; 26 confirmado sin filas (0 de verdad); 27 a medias; 28 sin descargar.
    coverage: new Map([
      ['2026-11-24', true],
      ['2026-11-25', true],
      ['2026-11-26', true],
      ['2026-11-27', false]
    ]),
    events: [{ day: '2026-11-25', endDay: null, kind: 'festivo', title: 'Festivo de prueba' }],
    changes: [{ day: '2026-11-25', actor: 'cliente', n: 2 }]
  });

  it('«sin datos» frente a 0: confirmado sin filas = 0; sin descargar = null; a medias sin filas no es 0; hoy, en curso', () => {
    const by = Object.fromEntries(days.map((d) => [d.day, d]));
    expect(by['2026-11-26']).toMatchObject({ status: 'completo', m: { cost: 0, clicks: 0, conversions: 0 } });
    expect(by['2026-11-28']).toMatchObject({ status: 'sin_datos', m: null });
    expect(by['2026-11-27'].status).toBe('incompleto');
    expect(by['2026-11-27'].m?.cost).toBe(10);
    expect(by[TODAY].status).toBe('en_curso');
    expect(by['2026-11-25'].events).toEqual([{ kind: 'festivo', title: 'Festivo de prueba' }]);
    expect(by['2026-11-25'].changes).toEqual([{ actor: 'cliente', n: 2 }]);
  });

  it('totales del periodo: suman los días con cifra y la cuota se pondera por elegibles (1.000 ÷ 1.500, no la media 55 %)', () => {
    const t = totalsOf(days, [{ campaignNativeId: '1', day: '2026-11-24', impressions: 900, is: 0.9, budgetLost: 0.05, rankLost: 0.05 }, { campaignNativeId: '1', day: '2026-11-25', impressions: 100, is: 0.2, budgetLost: 0.7, rankLost: 0.1 }], '2026-11-24', TODAY);
    expect(t.m).toMatchObject({ cost: 175, impressions: 1640, clicks: 87, conversions: 6 });
    close(t.m!.cpl, 175 / 6);
    close(t.m!.cpc, 175 / 87);
    close(t.m!.share, 1000 / 1500);
    // Fable: perdida por presupuesto y por ranking, ponderadas igual (0,05 × 1.000 + 0,7 × 500) ÷ 1.500 y (0,05 × 1.000 + 0,1 × 500) ÷ 1.500.
    close(t.m!.budgetLost, 400 / 1500);
    close(t.m!.rankLost, 100 / 1500);
    // Tasa de conversión: 6 conversiones ÷ 87 clics (no la media de las tasas de cada día).
    close(t.m!.convRate, 6 / 87);
    expect(t.daysWithData).toBe(5);
    expect(t.daysNotComplete).toBe(3); // 27 a medias, 28 sin datos, hoy en curso
    close(days.find((d) => d.day === '2026-11-25')!.m!.share, 0.2);
  });

  it('comparación con el periodo anterior: diferencia absoluta y relativa; sin dato antes, no se inventa', () => {
    expect(deltaOf(120, 100)).toEqual({ cur: 120, prev: 100, diff: 20, ratio: 0.19999999999999996 });
    expect(deltaOf(5, 0)).toMatchObject({ diff: 5, ratio: null });
    expect(deltaOf(5, null)).toMatchObject({ diff: null, ratio: null });
    const cur = totalsOf(days, [], '2026-11-24', TODAY);
    const empty = totalsOf(buildDays({ from: '2026-11-18', to: '2026-11-23', today: TODAY, sums: new Map(), shareRows: [], coverage: new Map() }), [], '2026-11-18', '2026-11-23');
    expect(empty.m).toBeNull();
    const cmp = compareTotals(cur, empty);
    expect(cmp.cost).toMatchObject({ cur: 175, prev: null, diff: null });
  });

  it('Fable: con hoy en curso o días sin datos en un lado, las sumas no se restan; los cocientes sí', () => {
    const mk = (cost: number, clicks: number, conv: number, status: 'completo' | 'sin_datos' | 'en_curso' = 'completo') => ({ m: derive(S({ cost, clicks, impressions: clicks * 10, conversions: conv })), daysWithData: 7, daysNotComplete: status === 'completo' ? 0 : 1, daysGap: status === 'completo' ? 0 : 1, days: 7 });
    const ok = compareTotals(mk(200, 100, 10), mk(100, 50, 4));
    expect(ok.cost).toMatchObject({ diff: 100, ratio: 1 });
    // El periodo actual incluye hoy (en curso): gasto, impresiones, clics y conversiones sin diferencia.
    const live = compareTotals(mk(120, 60, 3, 'en_curso'), mk(200, 100, 10));
    for (const k of ['cost', 'impressions', 'clicks', 'conversions'] as const) expect(live[k]).toMatchObject({ diff: null, ratio: null, withheld: true, prev: expect.any(Number) });
    close(live.cpc.diff, 0);
    close(live.cpl.diff, 40 - 20);
    close(live.convRate.diff, 0.05 - 0.1);
    // Días sin datos en el anterior: lo mismo.
    expect(compareTotals(mk(200, 100, 10), mk(100, 50, 4, 'sin_datos')).clicks.withheld).toBe(true);
    // A medias o sin confirmar no cuenta como hueco (la marca ya lo dice): daysGap 0.
    expect(compareTotals({ ...mk(200, 100, 10), daysNotComplete: 2 }, mk(100, 50, 4)).cost.diff).toBe(100);
  });

  it('cuota: «menos del 10 %» en todas las filas no es «—»; Google sin cuota sí', () => {
    expect(shareOf([{ day: '2026-11-01', impressions: 10, is: SHARE_FLOOR, budgetLost: null }], '2026-11-01', '2026-11-01')).toBe(SHARE_FLOOR);
    expect(shareOf([{ day: '2026-11-01', impressions: 10, is: null, budgetLost: null }], '2026-11-01', '2026-11-01')).toBeNull();
    expect(shareShort(SHARE_FLOOR)).toBe('menos del 10 %');
    expect(shareShort(0.9001)).toBe('más del 90 %');
    expect(shareShort(0.666)).toBe('67 %');
    expect(shareShort(null)).toBe('—');
  });
});

describe('Datos · por acción de conversión', () => {
  it('retraso: importadas 2 días, subidas hasta 10, etiqueta web sin retraso', () => {
    expect(actionLag('GOOGLE_ANALYTICS_4_CUSTOM').lagDays).toBe(2);
    expect(actionLag('UPLOAD_CLICKS')).toMatchObject({ lagDays: 10 });
    expect(actionLag('UPLOAD_CLICKS').lagNote).toMatch(/sube desde fuera/);
    expect(actionLag('WEBPAGE')).toEqual({ lagDays: 0, lagNote: null });
  });
  it('principal cuenta «conversiones», secundaria «todas»; 0 en día confirmado, — sin descargar; últimos días marcados en las importadas', () => {
    const days = buildDays({ from: '2026-11-25', to: '2026-11-28', today: TODAY, sums: new Map([['2026-11-25', S({ clicks: 10 })], ['2026-11-27', S({ clicks: 3 })]]), shareRows: [], coverage: new Map([['2026-11-25', true], ['2026-11-26', true], ['2026-11-27', true]]) });
    const pv = actionPivot(
      days,
      [
        { day: '2026-11-25', action: 'a/form', conversions: 2, allConversions: 3, byConvDate: 2 },
        { day: '2026-11-27', action: 'a/ga', conversions: 1, allConversions: 1, byConvDate: 1 },
        { day: '2026-11-25', action: 'a/wa', conversions: 0, allConversions: 4, byConvDate: 0 }
      ],
      [
        { resourceName: 'a/form', name: 'Formulario', type: 'WEBPAGE', category: null, primary: true, include: true, status: 'ENABLED' },
        { resourceName: 'a/ga', name: 'GA4 lead', type: 'GOOGLE_ANALYTICS_4_CUSTOM', category: null, primary: true, include: true, status: 'ENABLED' },
        { resourceName: 'a/wa', name: 'WhatsApp', type: 'WEBPAGE', category: null, primary: false, include: false, status: 'ENABLED' }
      ],
      TODAY
    );
    expect(pv.columns.map((c) => [c.name, c.primary, c.metric, c.total])).toEqual([
      ['Formulario', true, 'conversions', 2],
      ['GA4 lead', true, 'conversions', 1],
      ['WhatsApp', false, 'allConversions', 4]
    ]);
    const row = (d: string) => pv.rows.find((r) => r.day === d)!;
    expect(row('2026-11-26').cells.map((c) => c.value)).toEqual([0, 0, 0]);
    expect(row('2026-11-28').cells.map((c) => c.value)).toEqual([null, null, null]);
    expect(row('2026-11-27').cells[1]).toEqual({ value: 1, late: true });
    expect(row('2026-11-26').cells[1].late).toBe(false);
    expect(row('2026-11-27').cells[0].late).toBe(false);
    // Revisor: una acción sin ficha descargada no se da por secundaria si suma «Conversiones».
    const stub = actionPivot(days, [{ day: '2026-11-25', action: 'a/x', conversions: 1, allConversions: 1, byConvDate: 1 }], [], TODAY);
    expect(stub.columns[0]).toMatchObject({ unclassified: true, primary: true, metric: 'conversions', total: 1 });
  });
});

describe('Datos · por horas', () => {
  const base = { day: '2026-11-28', today: TODAY, lastSyncHour: 21, lagHours: 2, firstHourlyDay: '2026-11-01' };
  it('sin filas, cada motivo en palabras: más de 60 días, antes de seguir la cuenta, hoy aún nada, día sin latido', () => {
    expect(hourlyDay([], { ...base, day: '2026-09-01' })).toMatchObject({ ok: false, reason: expect.stringMatching(/60 días/) });
    expect(hourlyDay([], { ...base, day: '2026-10-20', firstHourlyDay: '2026-11-01' })).toMatchObject({ ok: false, reason: expect.stringMatching(/solo existen desde el 2026-11-01/) });
    expect(hourlyDay([], { ...base, firstHourlyDay: null })).toMatchObject({ ok: false, reason: expect.stringMatching(/todavía no tiene datos por horas/) });
    expect(hourlyDay([], { ...base, day: TODAY })).toMatchObject({ ok: false, reason: expect.stringMatching(/Todavía no hay datos por horas de hoy/) });
    expect(hourlyDay([], base)).toMatchObject({ ok: false, reason: expect.stringMatching(/no lo trajo/) });
  });
  it('hasta la última hora buena: horas sin filas = 0; después, sin datos', () => {
    const st = hourlyDay(
      [
        { hour: 9, impressions: 100, clicks: 10, cost: 12, conversions: 1 },
        { hour: 12, impressions: 50, clicks: 0, cost: 0, conversions: 0 }
      ],
      base
    );
    if (!st.ok) throw new Error('esperaba datos');
    expect(st.lastHour).toBe(19);
    expect(st.partial).toBe(true);
    expect(st.rows[10].m).toMatchObject({ impressions: 0, clicks: 0 });
    expect(st.rows[19].m).not.toBeNull();
    expect(st.rows[20].m).toBeNull();
    close(st.rows[9].m!.cpc, 1.2);
    expect(st.totals).toEqual({ impressions: 150, clicks: 10, cost: 12, conversions: 1 });
  });
});

describe('Datos · enlace desde un hallazgo', () => {
  it('usa from/to y la campaña de la evidencia; una fecha suelta, 10 días antes y 3 después; sin fechas, los últimos 14', () => {
    expect(findingDatosHref('acc', { campaignNativeId: '555', data: { from: '2026-11-01', to: '2026-11-20' } }, TODAY)).toBe('/dashboard/ads/cuentas/acc/datos?desde=2026-11-01&hasta=2026-11-20&campana=555');
    expect(findingDatosHref('acc', { data: { pauseDay: '2026-11-27' } }, TODAY)).toBe(`/dashboard/ads/cuentas/acc/datos?desde=2026-11-17&hasta=${TODAY}`);
    expect(findingDatosHref('acc', { data: {} }, TODAY)).toBe(`/dashboard/ads/cuentas/acc/datos?desde=2026-11-16&hasta=${TODAY}`);
    expect(findingDatosHref('acc', { campaignNativeId: 'x"><script>', data: { from: 'mal', to: '2026-11-20' } }, TODAY)).toBe(`/dashboard/ads/cuentas/acc/datos?desde=2026-11-16&hasta=${TODAY}`);
    expect(findingDatosHref(null, { data: { from: '2026-11-01', to: '2026-11-20' } }, TODAY)).toBeNull();
  });
  it('Fable: sin fechas, los 14 días que acaban el día en que se vio por última vez (no hoy); nunca después de hoy', () => {
    expect(findingDatosHref('acc', { campaignNativeId: '7', data: { budgetId: '1' } }, TODAY, '2026-11-10')).toBe('/dashboard/ads/cuentas/acc/datos?desde=2026-10-28&hasta=2026-11-10&campana=7');
    expect(findingDatosHref('acc', { data: {} }, TODAY, '2026-12-05')).toBe(`/dashboard/ads/cuentas/acc/datos?desde=2026-11-16&hasta=${TODAY}`);
  });
  it('Fable: las reglas por horas abren «Por horas» en ese día y la de conversiones a cero, «Por acción de conversión»', () => {
    // Cuenta sin impresiones desde las HH (data.hours sin branch), parada horaria y gasto desbocado (branch «horas»).
    expect(findingDatosHref('acc', { data: { hours: [9, 10, 11], expected: 40 } }, TODAY, '2026-11-27')).toBe('/dashboard/ads/cuentas/acc/datos?vista=horas&desde=2026-11-14&hasta=2026-11-27&dia=2026-11-27');
    expect(findingDatosHref('acc', { campaignNativeId: '9', data: { branch: 'horas', cost: 40 } }, TODAY, TODAY)).toBe(`/dashboard/ads/cuentas/acc/datos?vista=horas&desde=2026-11-16&hasta=${TODAY}&campana=9&dia=${TODAY}`);
    expect(findingDatosHref('acc', { data: { branch: 'cero', run: 5 } }, TODAY, '2026-11-28')).toBe('/dashboard/ads/cuentas/acc/datos?vista=conversiones&desde=2026-11-15&hasta=2026-11-28');
    // La rama «inflada» lleva sus fechas y no cambia de vista.
    expect(findingDatosHref('acc', { data: { branch: 'inflada', from: '2026-11-01', to: '2026-11-14' } }, TODAY, TODAY)).toBe('/dashboard/ads/cuentas/acc/datos?desde=2026-11-01&hasta=2026-11-14');
  });
  it('Fable: los cambios se etiquetan con sus cinco autores (ninguno sale como «de la agencia» si no lo es)', () => {
    expect(['agencia', 'cliente', 'google', 'herramienta', 'desconocido'].map((a) => changeActorLabel(a).label)).toEqual(['de la agencia', 'del cliente', 'de Google', 'de una herramienta', 'de autor desconocido']);
    expect(changeActorLabel('raro').label).toBe('de autor desconocido');
  });
});

describe('Datos · CSV y orden', () => {
  it('punto y coma, coma decimal, BOM, vacío para «sin datos» y 0 como 0; los nombres que parecen fórmulas se neutralizan', () => {
    const csv = toCsv(['Campaña', 'Gasto', 'CTR'], [['=HYPERLINK("x")', 12.345, 0.05123], ['B; dos', 0, null]], [0, 2, 4]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")";12,35;0,0512`);
    expect(csv).toContain('"B; dos";0;\r\n');
    expect(csvCell(-5)).toBe('-5');
  });
  it('orden: los «sin datos» siempre al final', () => {
    const rows = [
      { name: 'B', m: { cost: 5 } },
      { name: 'A', m: null },
      { name: 'C', m: { cost: 9 } }
    ];
    expect(sortByMetric(rows, 'cost', 'desc').map((r) => r.name)).toEqual(['C', 'B', 'A']);
    expect(sortByMetric(rows, 'cost', 'asc').map((r) => r.name)).toEqual(['B', 'C', 'A']);
    expect(sortByMetric(rows, 'name', 'asc').map((r) => r.name)).toEqual(['A', 'B', 'C']);
  });
});

// --- Base de datos (modo simulado) ----------------------------------------------------------------------------------------

const SLUG = 'prueba-ads-datos';
const SLUG2 = 'prueba-ads-datos-otro';

describe('Datos · lecturas con la base en modo simulado', () => {
  let tid = '';
  let tid2 = '';
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
    await db.delete(tenants).where(eq(tenants.slug, SLUG2));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads datos', slug: SLUG }).returning();
    const [t2] = await db.insert(tenants).values({ name: 'Prueba Google Ads datos (otro)', slug: SLUG2 }).returning();
    tid = t.id;
    tid2 = t2.id;
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync } = await import('@/lib/ads/sync');
    await saveCredentials(tid, 'SIM', 'prueba');
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 2, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    expect((await runFullSync(tid)).errors).toEqual([]);
  }, 300_000);
  afterAll(cleanup);
  const account = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0];

  it('por días: el total cuadra con la suma directa; el anterior también; otra cuenta (otro tenant) no ve nada', async () => {
    const { datosView } = await import('@/lib/ads/datos-views');
    const acc = await account('9990000002');
    const v = await datosView(tid, acc.id, { p: '30' });
    assertReady(v);
    expect(v.days).toHaveLength(30);
    const [direct] = await db
      .select({ cost: sql<string>`coalesce(sum(${adsDailyCampaign.cost}), 0)`, clicks: sql<string>`coalesce(sum(${adsDailyCampaign.clicks}), 0)` })
      .from(adsDailyCampaign)
      .where(and(eq(adsDailyCampaign.accountId, acc.id), sql`${adsDailyCampaign.day} BETWEEN ${v.period.from} AND ${v.period.to}`));
    close(v.totals.m!.cost, Number(direct.cost), 0.01);
    expect(v.totals.m!.clicks).toBe(Number(direct.clicks));
    expect(v.prevTotals?.m?.cost).toBeGreaterThan(0);
    expect(v.deltas?.cost.prev).toBe(v.prevTotals!.m!.cost);
    expect(v.totals.m!.share).not.toBeNull(); // dos campañas de Búsqueda con cuota en el simulador
    expect(await datosView(tid2, acc.id, { p: '30' })).toBeNull();
    expect(await datosView(tid, 'no-es-un-id', {})).toBeNull();
  }, 60_000);

  it('«sin datos» frente a 0 con la base: sin cobertura y sin filas = null; cobertura completa sin filas = 0', async () => {
    const { datosView } = await import('@/lib/ads/datos-views');
    const acc = await account('9990000002');
    const [first] = await db.select({ d: sql<string>`min(${adsDailyCampaign.day})::text` }).from(adsDailyCampaign).where(eq(adsDailyCampaign.accountId, acc.id));
    const zeroDay = addDays(first.d, -1);
    const noneDay = addDays(first.d, -2);
    await db.insert(adsDailyCoverage).values({ tenantId: tid, accountId: acc.id, day: zeroDay, complete: true }).onConflictDoNothing();
    await db.delete(adsDailyCoverage).where(and(eq(adsDailyCoverage.accountId, acc.id), eq(adsDailyCoverage.day, noneDay)));
    const v = await datosView(tid, acc.id, { desde: noneDay, hasta: first.d, comparar: '0' });
    assertReady(v);
    const by = Object.fromEntries(v.days.map((d) => [d.day, d]));
    expect(by[noneDay]).toMatchObject({ status: 'sin_datos', m: null });
    expect(by[zeroDay]).toMatchObject({ status: 'completo', m: { cost: 0, clicks: 0 } });
    expect(by[first.d].m?.cost).toBeGreaterThan(0);
    expect(v.prevDays).toBeNull();
    expect(v.totals.daysNotComplete).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('filtro de campaña, vista por campaña ordenable y vista por acción (principal y secundaria)', async () => {
    const { datosView } = await import('@/lib/ads/datos-views');
    const acc = await account('9990000002');
    const all = await datosView(tid, acc.id, { p: '14', vista: 'campanas' });
    assertReady(all);
    expect(all.byCampaign!.length).toBeGreaterThanOrEqual(2);
    close(
      all.byCampaign!.reduce((s, r) => s + (r.m?.cost ?? 0), 0),
      all.totals.m!.cost,
      0.05
    );
    const one = all.byCampaign!.find((r) => r.m && r.m.cost > 0)!;
    const f = await datosView(tid, acc.id, { p: '14', campana: one.nativeId });
    assertReady(f);
    expect(f.campaign).toBe(one.nativeId);
    close(f.totals.m!.cost, one.m!.cost, 0.01);
    const unknown = await datosView(tid, acc.id, { p: '14', campana: '000' });
    assertReady(unknown);
    expect(unknown).toMatchObject({ campaign: null, campaignUnknown: true });

    const conv = await datosView(tid, acc.id, { p: '30', vista: 'conversiones' });
    assertReady(conv);
    const names = conv.byAction!.columns.map((c) => [c.name, c.primary]);
    expect(names).toContainEqual(['Formulario de contacto', true]);
    expect(conv.byAction!.rows).toHaveLength(30);
  }, 60_000);

  it('por horas: un día con filas sale completo hasta la última hora; un día antes de seguir la cuenta lo explica', async () => {
    const { datosView } = await import('@/lib/ads/datos-views');
    const acc = await account('9990000002');
    const today = zonedParts(new Date(), acc.timeZone || 'Europe/Madrid').date;
    const day = addDays(today, -3);
    const [camp] = await db.select().from(adsCampaigns).where(and(eq(adsCampaigns.accountId, acc.id), eq(adsCampaigns.channelType, 'SEARCH'))).limit(1);
    await db.delete(adsHourlyCampaign).where(eq(adsHourlyCampaign.accountId, acc.id));
    await db.insert(adsHourlyCampaign).values([
      { tenantId: tid, accountId: acc.id, campaignId: camp.id, day, hour: 10, impressions: 80, clicks: 8, cost: '9.60', conversions: '1', syncedAt: new Date(`${addDays(day, 1)}T06:00:00Z`) },
      { tenantId: tid, accountId: acc.id, campaignId: camp.id, day, hour: 15, impressions: 20, clicks: 2, cost: '2.40', conversions: '0', syncedAt: new Date(`${addDays(day, 1)}T06:00:00Z`) }
    ]);
    const v = (await datosView(tid, acc.id, { vista: 'horas', dia: day }))!;
    expect(v.hourly!.day).toBe(day);
    const st = v.hourly!.state;
    if (!st.ok) throw new Error(st.reason);
    expect(st.partial).toBe(false);
    expect(st.totals).toEqual({ impressions: 100, clicks: 10, cost: 12, conversions: 1 });
    expect(st.rows[11].m).toMatchObject({ impressions: 0 });
    const before = (await datosView(tid, acc.id, { vista: 'horas', dia: addDays(day, -5) }))!;
    expect(before.hourly!.state).toMatchObject({ ok: false, reason: expect.stringMatching(/solo existen desde/) });
    // Un día fuera de los 60 se cambia por uno válido (no se consulta).
    const old = (await datosView(tid, acc.id, { vista: 'horas', dia: addDays(today, -200) }))!;
    expect(old.hourly!.day >= old.hourly!.minDay).toBe(true);
  }, 60_000);

  it('Fable: los cambios de Google, de una herramienta y de autor desconocido también marcan el día', async () => {
    const { datosView } = await import('@/lib/ads/datos-views');
    const acc = await account('9990000002');
    const today = zonedParts(new Date(), acc.timeZone || 'Europe/Madrid').date;
    const day = addDays(today, -40); // fuera de los cambios que inventa el simulador (25 días)
    await db.insert(adsChangeEvents).values(
      (['google', 'herramienta', 'desconocido', 'herramienta'] as const).map((actorClass, i) => ({ tenantId: tid, accountId: acc.id, eventResourceName: `prueba-datos/${i}`, changeAt: new Date(`${day}T10:0${i}:00Z`), changeAtLocal: `${day} 11:0${i}:00.000`, actorClass }))
    );
    const v = await datosView(tid, acc.id, { desde: addDays(day, -1), hasta: addDays(day, 1), comparar: '0' });
    assertReady(v);
    const marks = v.days.find((d) => d.day === day)!.changes;
    expect(marks).toEqual(expect.arrayContaining([{ actor: 'google', n: 1 }, { actor: 'herramienta', n: 2 }, { actor: 'desconocido', n: 1 }]));
    // Tasa de conversión y pérdidas también en la tabla de campañas y en los totales.
    const camp = await datosView(tid, acc.id, { p: '30', vista: 'campanas' });
    assertReady(camp);
    const search = camp.byCampaign!.find((r) => r.channel === 'SEARCH' && r.m && r.m.clicks > 0)!;
    close(search.m!.convRate, search.m!.conversions / search.m!.clicks);
    expect(search.m).toHaveProperty('budgetLost');
    expect(camp.totals.m).toHaveProperty('rankLost');
  }, 60_000);

  it('los hallazgos de una cuenta llevan «Ver estos datos» a la pestaña Datos de esa cuenta', async () => {
    const { evaluateAll } = await import('@/lib/ads/findings');
    const { todayView } = await import('@/lib/ads/views');
    await evaluateAll(tid, { mode: 'todas' });
    const v = await todayView(tid);
    const all = [...v.urgent, ...v.decide.decisions, ...v.decide.fyi, ...v.decide.below, ...v.waiting, ...v.following, ...v.overdue, ...v.technical, ...v.lots].filter((f) => f.accountId);
    expect(all.length).toBeGreaterThan(0);
    for (const f of all) expect(f.datosHref).toMatch(new RegExp(`^/dashboard/ads/cuentas/${f.accountId}/datos(\\?|$)`));
  }, 300_000);
});
