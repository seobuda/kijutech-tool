// Google Ads · Cartera y Hoy con el lenguaje del panel de la cuenta (4 dic 2026, petición de Enric).
//  - Reglas puras (lib/ads/cartera-rules.ts): cifras por cuenta en el periodo y en el anterior, totales por moneda (las
//    monedas no se suman), ratios recalculados de las sumas, «sin dato» frente a 0, quién cambió más y ritmo del mes.
//  - Pintado: el panel de la Cartera, su tabla (cabecera por grupos, fila de totales, enlaces con el periodo) y la franja de
//    Hoy, con datos, con huecos y cuando una lectura falla (null): lo demás se sigue pintando.
//  - La carga (lib/ads/cartera-periodo.ts) filtra por tenant y va en dos consultas agrupadas; las páginas la aíslan.
// Lee el código fuente y pinta componentes; sin base de datos (la carga contra la base se prueba en ads-ux-vistas).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { accountMovers, accountPeriods, accountRanges, carteraFigures, rangeSpan, currencyKey, currencyTotals, dailySeries, healthSummary, paceState, paceSummary, periodShort, type CarteraDailyRow, type CarteraRange } from '@/lib/ads/cartera-rules';
import { daysOf, parsePeriod } from '@/lib/ads/datos';
import { carteraFromQuery, CARTERA_SORT_KEYS } from '@/lib/ads/hoy-cartera';
import { periodParams } from '@/lib/ads/periodo';
import type { CoverageSummary } from '@/lib/ads/health';
import type { PortfolioRow } from '@/lib/ads/views';
import { CarteraPanel } from '@/app/(dashboard)/dashboard/ads/cartera/cartera-panel';
import { CarteraTable } from '@/app/(dashboard)/dashboard/ads/cartera/cartera-table';
import { HoyFranja, type HoyFranjaProps } from '@/app/(dashboard)/dashboard/ads/hoy-franja';

vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, scroll: _s, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown; scroll?: unknown } & Record<string, unknown>) =>
      React.createElement('a', { href: typeof href === 'string' ? href : String(href), ...rest }, children)
  };
});
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads/cartera',
  useSearchParams: () => new URLSearchParams('p=7')
}));
// «Pregunta a la IA» de cada fila trae acciones de servidor: aquí no hace falta.
vi.mock('@/app/(dashboard)/dashboard/ads/expert-ask', () => ({ ExpertAsk: () => null }));

/** Pinta y deja los espacios de las cifras («1.300 €» lleva un espacio duro) como espacios normales. */
const paint = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/[  ]/g, ' ');

const TODAY = '2026-12-04';
const PERIOD = parsePeriod({ p: '7' }, TODAY);
const RANGE: CarteraRange = { from: PERIOD.from, to: PERIOD.to, prevFrom: PERIOD.prevFrom, prevTo: PERIOD.prevTo, days: PERIOD.days };
const CUR_DAYS = daysOf(RANGE.from, RANGE.to);
const PREV_DAYS = daysOf(RANGE.prevFrom, RANGE.prevTo);
const ALL_DAYS = [...PREV_DAYS, ...CUR_DAYS];
const d = (accountId: string, day: string, cost: number, impressions: number, clicks: number, conversions: number): CarteraDailyRow => ({ accountId, day, cost, impressions, clicks, conversions });

// A (EUR): 7 → 14 conversiones. B (EUR): 30 → 0. C (USD): igual. D (EUR): ni filas ni cobertura (sin dato, no 0).
const ROWS: CarteraDailyRow[] = [
  ...CUR_DAYS.map((day) => d('A', day, 10, 1000, 50, 2)),
  ...PREV_DAYS.map((day) => d('A', day, 10, 1000, 50, 1)),
  d('B', '2026-12-01', 30, 500, 10, 0),
  d('B', '2026-11-22', 60, 600, 20, 30),
  d('C', '2026-12-02', 100, 2000, 40, 5),
  d('C', '2026-11-24', 100, 2000, 40, 5)
];
const COVERED = new Map<string, Set<string>>([
  ['A', new Set(ALL_DAYS)],
  ['B', new Set(ALL_DAYS)],
  ['C', new Set(ALL_DAYS)]
]);
const ACCOUNTS = [
  { id: 'A', currency: 'EUR' },
  { id: 'B', currency: 'EUR' },
  { id: 'C', currency: 'USD' },
  { id: 'D', currency: null }
];
const FIGURES = carteraFigures(ACCOUNTS, ROWS, COVERED, RANGE);

const row = (id: string, over: Partial<PortfolioRow> = {}): PortfolioRow => ({
  accountId: id,
  name: `Cuenta ${id}`,
  customerIdLabel: '123-456-7890',
  simulated: false,
  clientId: null,
  clientName: 'Cliente',
  level: 'A',
  currency: 'EUR',
  checked: true,
  problems: [],
  lastComplete: '2026-12-03',
  spentMonth: 100,
  projection: 1000,
  reference: { amount: 1000, mode: 'acuerdo' },
  paceRatio: 1,
  paceComplete: true,
  pacePending: false,
  cpl30: 9,
  cost30: 180,
  conv30: 20,
  target: { value: 10, kind: 'acordado' },
  conv7: 5,
  conv7Prev: 5,
  yesterday: { cost: 10, conv: 1 },
  measurement: 'sana',
  measurementNote: null,
  openFindings: 0,
  urgentFindings: 0,
  decideFindings: 0,
  paceBand: 0.1,
  lastChange: null,
  lastReview: { at: '2026-12-01T10:00:00.000Z', by: 'Eury', note: null },
  nextReview: '2026-12-20',
  reviewOverdue: false,
  goalKind: 'acordado',
  audit: { state: 'leida', at: '2026-12-01T10:00:00.000Z', mal: 0, confirmar: 0, regressed: 0, pending: 0 },
  ...over
});
const PORTFOLIO: PortfolioRow[] = [
  row('A'),
  row('B', { urgentFindings: 1, openFindings: 1, paceRatio: 1.3, projection: 1300 }),
  row('C', { currency: 'USD', paceRatio: 0.7, projection: 700, reference: { amount: 1000, mode: 'presupuestos' }, decideFindings: 2, openFindings: 2 }),
  row('D', { currency: null, checked: false, problems: ['Métricas: atrasada'], reference: null, paceRatio: null })
];

describe('Ads · cartera en un periodo · reglas puras', () => {
  it('cada cuenta: las sumas se suman y los ratios salen de las sumas; sin denominador, null', () => {
    const p = accountPeriods(['A', 'B', 'C', 'D'], ROWS, COVERED, RANGE);
    expect(p.A.cur).toMatchObject({ cost: 70, impressions: 7000, clicks: 350, conversions: 14, cpl: 5, cpc: 0.2 });
    expect(p.A.cur!.ctr).toBeCloseTo(0.05);
    expect(p.A.prev).toMatchObject({ cost: 70, conversions: 7, cpl: 10 });
    // Con gasto y 0 conversiones el CPL no es 0 ni infinito: no hay.
    expect(p.B.cur).toMatchObject({ cost: 30, conversions: 0, cpl: null });
    expect(p.A.gapCur).toBe(0);
    expect(p.A.gapPrev).toBe(0);
  });

  it('un dato que falta no es 0: sin filas y sin cobertura, null; sin filas con todos los días completos, 0 de verdad', () => {
    const p = accountPeriods(['D', 'E'], ROWS, new Map([['E', new Set(ALL_DAYS)]]), RANGE);
    expect(p.D).toEqual({ accountId: 'D', cur: null, prev: null, gapCur: 7, gapPrev: 7 });
    expect(p.E.cur).toMatchObject({ cost: 0, conversions: 0, cpl: null, ctr: null });
    expect(p.E.gapCur).toBe(0);
    // Con filas pero con días sin cobertura: hay cifra y se cuentan los días que faltan (hoy «en curso» es uno de ellos).
    const partial = accountPeriods(['A'], ROWS, new Map([['A', new Set(ALL_DAYS.slice(0, -2))]]), RANGE);
    expect(partial.A.cur!.cost).toBe(70);
    expect(partial.A.gapCur).toBe(2);
  });

  it('filas de otra cuenta o de fuera de los dos periodos no cuentan', () => {
    const p = accountPeriods(['A'], [...ROWS, d('A', '2026-10-01', 999, 1, 1, 99), d('Z', '2026-12-01', 999, 1, 1, 99)], COVERED, RANGE);
    expect(p.A.cur!.cost).toBe(70);
    expect(Object.keys(p)).toEqual(['A']);
  });

  it('totales por moneda: las monedas no se suman, la mayoritaria va primero y el CPL no es la media de los CPL', () => {
    const t = FIGURES.totals;
    expect(t.map((x) => x.currency)).toEqual(['EUR', 'USD']);
    const eur = t[0];
    // A y B suman; D (sin moneda guardada: euros, como al escribirla) no tiene cifra y NO cuenta como 0.
    expect(eur).toMatchObject({ accounts: 3, withData: 2, gapAccounts: 1, gap: true });
    expect(eur.cur).toMatchObject({ cost: 100, conversions: 14, clicks: 360, impressions: 7500, cpl: 7.14, cpc: 0.28 });
    expect(eur.cur!.ctr).toBeCloseTo(360 / 7500);
    expect(eur.prev).toMatchObject({ cost: 130, conversions: 37 });
    const usd = t[1];
    expect(usd).toMatchObject({ accounts: 1, withData: 1, gapAccounts: 0, gap: false });
    expect(usd.cur).toMatchObject({ cost: 100, conversions: 5, cpl: 20 });
    expect(currencyKey(null)).toBe('EUR');
    expect(currencyKey('usd')).toBe('USD');
  });

  it('un grupo sin ninguna cuenta con cifra no tiene total (null), no un 0', () => {
    const t = currencyTotals([{ id: 'D', currency: 'GBP' }], accountPeriods(['D'], [], new Map(), RANGE));
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ currency: 'GBP', accounts: 1, withData: 0, cur: null, prev: null, gap: true });
    // Una cuenta que la carga no devolvió tampoco se da por buena.
    expect(currencyTotals([{ id: 'X', currency: 'EUR' }], {})[0]).toMatchObject({ accounts: 1, withData: 0, cur: null, gap: true });
  });

  it('serie diaria del total: suma de las cuentas del grupo; un día sin filas ni cobertura es un hueco, no un 0', () => {
    const eur = FIGURES.totals[0].series;
    expect(eur.map((x) => x.day)).toEqual(CUR_DAYS);
    expect(eur.find((x) => x.day === '2026-12-01')!.m).toMatchObject({ cost: 40, conversions: 2, clicks: 60 });
    expect(eur.find((x) => x.day === '2026-12-02')!.m).toMatchObject({ cost: 10 });
    const holes = dailySeries(['D'], ROWS, COVERED, RANGE.from, RANGE.to);
    expect(holes.every((x) => x.m === null)).toBe(true);
    const zeros = dailySeries(['C'], ROWS, COVERED, RANGE.from, RANGE.to);
    expect(zeros.find((x) => x.day === '2026-12-03')!.m).toMatchObject({ cost: 0, cpl: null });
  });

  it('quién cambió más: por conversiones en unidades; con menos de 10 antes, el cambio va en unidades y no en porcentaje', () => {
    const names = ACCOUNTS.map((a) => ({ id: a.id, name: `Cuenta ${a.id}` }));
    const m = accountMovers(names, FIGURES.periods);
    expect(m).toMatchObject({ comparable: 3, skipped: 1, changed: 2 });
    expect(m.items.map((x) => x.accountId)).toEqual(['B', 'A']); // −30 pesa más que +7; C («igual») no sale
    expect(m.items[0]).toMatchObject({ before: 30, after: 0, tone: 'bad' });
    expect(m.items[0].change).toMatchObject({ kind: 'pct', value: -100, text: '−100 %' });
    expect(m.items[1].change).toMatchObject({ kind: 'abs', value: 7, text: '+7' });
    expect(m.items[1].tone).toBe('neutral'); // de 7 a 14 no se colorea: base pequeña
  });

  it('quién cambió más: no entra quien tiene días sin datos o en curso en alguno de los dos periodos, y como mucho 5', () => {
    const gap = accountPeriods(['A'], ROWS, new Map([['A', new Set(CUR_DAYS)]]), RANGE);
    expect(accountMovers([{ id: 'A', name: 'A' }], gap)).toMatchObject({ items: [], comparable: 0, skipped: 1 });
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const rows = ids.flatMap((id, i) => [d(id, RANGE.from, 10, 100, 10, 20 + i), d(id, RANGE.prevFrom, 10, 100, 10, 20)]);
    const cov = new Map(ids.map((id) => [id, new Set(ALL_DAYS)]));
    const many = accountMovers(ids.map((id) => ({ id, name: id })), accountPeriods(ids, rows, cov, RANGE));
    expect(many.items.map((x) => x.accountId)).toEqual(['g', 'f', 'e', 'd', 'c']);
    expect(many.changed).toBe(6);
  });

  it('ritmo del mes: dentro, por encima y por debajo de la banda; sin referencia, sin días completos o con el presupuesto recién cambiado no se afirma', () => {
    expect(paceState(row('x', { paceRatio: 1.05 }))).toBe('dentro');
    expect(paceState(row('x', { paceRatio: 1.25 }))).toBe('encima');
    expect(paceState(row('x', { paceRatio: 1.25, paceBand: 0.3 }))).toBe('dentro');
    expect(paceState(row('x', { paceRatio: 0.7 }))).toBe('debajo');
    expect(paceState(row('x', { paceRatio: 1.5, paceComplete: false }))).toBe('sin_afirmar');
    expect(paceState(row('x', { paceRatio: 1.5, pacePending: true }))).toBe('sin_afirmar');
    expect(paceState(row('x', { paceRatio: null, reference: null }))).toBe('sin_afirmar');
    const s = paceSummary(PORTFOLIO);
    expect(s.counts).toEqual({ dentro: 1, encima: 1, debajo: 1, sin_afirmar: 1 });
    expect(s.out.map((o) => [o.accountId, o.state, o.deviation])).toEqual([
      ['B', 'encima', '+30 %'],
      ['C', 'debajo', '−30 %']
    ]);
    expect(s.out[1]).toMatchObject({ projection: 700, reference: { amount: 1000, mode: 'presupuestos' }, currency: 'USD' });
  });

  it('salud: recuento por nivel, porcentajes que suman 100 y las peores primero', () => {
    const h = healthSummary(PORTFOLIO);
    expect(h.total).toBe(4);
    expect(h.counts).toEqual({ mal: 1, sin_comprobar: 1, vigilar: 1, bien: 1 });
    expect(Object.values(h.pct).reduce((s, x) => s + x, 0)).toBe(100);
    expect(h.ranked.map((x) => [x.r.accountId, x.h.level])).toEqual([
      ['B', 'mal'],
      ['D', 'sin_comprobar'],
      ['C', 'vigilar']
    ]);
    expect(healthSummary([])).toMatchObject({ total: 0, ranked: [], pct: { mal: 0, sin_comprobar: 0, vigilar: 0, bien: 0 } });
  });

  it('rótulo corto del periodo y claves de orden: las de siempre siguen valiendo y se suman las cuatro nuevas', () => {
    expect(periodShort(PERIOD)).toBe('7 días');
    expect(periodShort(parsePeriod({ p: 'mes_pasado' }, TODAY))).toBe('Mes pasado');
    expect(periodShort(parsePeriod({ desde: '2026-11-03', hasta: '2026-11-09' }, TODAY))).toBe('3 nov → 9 nov');
    for (const k of ['spent', 'cpl', 'conv7', 'pace', 'health', 'impr', 'clicks', 'ctr', 'cpc']) expect(CARTERA_SORT_KEYS as readonly string[]).toContain(k);
    expect(carteraFromQuery(new URLSearchParams('o=ctr')).sort).toEqual({ key: 'ctr', dir: -1 });
  });
});

// Deuda del 4 dic (arreglada el 10 dic 2026): la Cartera calculaba el periodo con el «hoy» de Madrid para todas las cuentas.
// Una cuenta de una zona por detrás (América), de madrugada en Madrid, salía con «falta 1 día» (su ayer de Madrid es su
// hoy, en curso) y dejaba sin comparar el total de su moneda.
describe('Ads · cartera en un periodo · zona horaria de cada cuenta', () => {
  // 04:00 del 5 dic en Madrid = 23:00 del 4 dic en Santo Domingo: para la agencia ya cerró el 4; para la cuenta, aún no.
  const MADRID = '2026-12-05';
  const SD = '2026-12-04';
  const agency = parsePeriod({ p: '7' }, MADRID);
  const range: CarteraRange = { from: agency.from, to: agency.to, prevFrom: agency.prevFrom, prevTo: agency.prevTo, days: agency.days };
  // Cuenta S (Santo Domingo): datos y cobertura completa hasta su ayer (3 dic); el 4 dic está en curso (sin cobertura).
  const sDays = daysOf('2026-11-20', '2026-12-03');
  const sRows = [...sDays.map((day) => d('S', day, 10, 100, 5, 1)), d('S', '2026-12-04', 3, 30, 1, 0)];
  const covered = new Map([['S', new Set(sDays)]]);

  it('sin arreglo (periodo común): la cuenta de América sale con 1 día que falta y su moneda sin comparar', () => {
    const fig = carteraFigures([{ id: 'S', currency: 'USD' }], sRows, covered, range);
    expect(fig.periods.S.gapCur).toBe(1);
    expect(fig.totals[0].gap).toBe(true);
  });

  it('accountRanges: en las opciones rápidas cada cuenta usa la misma opción con su «hoy»; solo las que cambian', () => {
    const ranges = accountRanges('7', MADRID, new Map([['S', SD], ['M', MADRID]]));
    expect([...ranges.keys()]).toEqual(['S']);
    expect(ranges.get('S')).toEqual({ from: '2026-11-27', to: '2026-12-03', prevFrom: '2026-11-20', prevTo: '2026-11-26', days: 7 });
    // Meses naturales: el mismo mes para todas (el 1 de mes de madrugada la cuenta no salta a octubre bajo el rótulo
    // «Mes pasado»; su día en curso sale como tal).
    expect(accountRanges('mes', '2026-12-01', new Map([['S', '2026-11-30']])).size).toBe(0);
    expect(accountRanges('mes_pasado', '2026-12-01', new Map([['S', '2026-11-30']])).size).toBe(0);
    expect(accountRanges('30', MADRID, new Map([['S', SD]])).get('S')).toMatchObject({ from: '2026-11-04', to: '2026-12-03', days: 30 });
    // Una zona por delante (Asia) también usa su propio «hoy».
    expect(accountRanges('7', MADRID, new Map([['T', '2026-12-06']])).get('T')).toMatchObject({ from: '2026-11-29', to: '2026-12-05' });
    // Con fechas a mano mandan las fechas para todas: no hay periodo propio.
    expect(accountRanges('custom', MADRID, new Map([['S', SD]])).size).toBe(0);
    expect(accountRanges(undefined, MADRID, new Map([['S', SD]])).size).toBe(0);
  });

  it('con su periodo propio: sin días que falten, cifras de sus 7 días cerrados y la moneda se compara', () => {
    const ranges = accountRanges('7', MADRID, new Map([['S', SD]]));
    const fig = carteraFigures([{ id: 'S', currency: 'USD' }], sRows, covered, range, ranges);
    expect(fig.periods.S).toMatchObject({ gapCur: 0, gapPrev: 0 });
    // 7 días × 10 (el día en curso, 3, no entra) y los 7 anteriores.
    expect(fig.periods.S.cur).toMatchObject({ cost: 70, conversions: 7 });
    expect(fig.periods.S.prev).toMatchObject({ cost: 70, conversions: 7 });
    expect(fig.totals[0]).toMatchObject({ gap: false, gapAccounts: 0 });
    // La serie no suma el día en curso de la cuenta: ese punto se queda vacío (ni con ni sin ella).
    expect(fig.totals[0].series.find((x) => x.day === '2026-12-04')?.m).toBeNull();
    expect(fig.totals[0].series.find((x) => x.day === '2026-12-03')?.m).toMatchObject({ cost: 10 });
  });

  it('las cuentas de Madrid no cambian y la consulta cubre los periodos de todas', () => {
    const ranges = accountRanges('7', MADRID, new Map([['S', SD]]));
    const a = accountPeriods(['A'], ROWS, COVERED, RANGE, ranges);
    expect(a.A).toEqual(accountPeriods(['A'], ROWS, COVERED, RANGE).A);
    expect(rangeSpan(range, ranges)).toEqual({ from: '2026-11-20', to: '2026-12-04' });
    expect(rangeSpan(range)).toEqual({ from: range.prevFrom, to: range.to });
  });
});

describe('Ads · Cartera · panel de la cartera (pintado)', () => {
  const render = (over: Partial<Parameters<typeof CarteraPanel>[0]> = {}) => paint(createElement(CarteraPanel, { rows: PORTFOLIO, figures: FIGURES, period: PERIOD, today: TODAY, ...over }));

  it('una tira por moneda, tres tarjetas sin pies a la tabla (tanda 2), y los enlaces llevan el periodo', () => {
    const html = render();
    expect(html).toContain('Panel de la cartera · Últimos 7 días');
    expect(html.match(/@container/g)?.length).toBe(2); // EUR y USD: no se suman
    // Tanda 2: «las monedas no se suman» se dice una vez, al pie de la tabla, no en cada tira.
    expect(html).not.toContain('las monedas no se suman entre sí');
    for (const label of ['Gasto', 'Conversiones', 'CPL', 'Clics', 'CPC medio', 'CTR', 'Impresiones']) expect(html).toContain(label);
    for (const title of ['Salud de las cuentas', 'Qué cuentas han cambiado más', 'Ritmo del mes']) expect(html).toContain(title);
    expect(html).not.toContain('href="#cuentas"');
    expect(html).toContain('aria-label="Necesitan atención"');
    expect(html).toContain('href="/dashboard/ads/cuentas/B/porque?m=conversiones&amp;p=7"');
    expect(html).toContain('href="/dashboard/ads/cuentas/B?p=7"');
    // El color nunca va solo: número y palabra de cada nivel, y texto alternativo en la barra.
    expect(html).toContain('aria-label="Salud de 4 cuentas: 1 mal, 1 sin comprobar, 1 vigilar, 1 bien"');
    expect(html).toContain('proyección 1.300 € frente a 1.000 € (acordado)');
  });

  it('honestidad: con una cuenta sin datos no se compara y se dice; la que falta no cuenta como 0', () => {
    const html = render();
    expect(html).toContain('EUR</strong> · Total parcial · 2 de 3 cuentas con cifras');
    expect(html).toContain('sin comparación: 1 con días sin datos');
    expect(html).toContain('1 cuenta sin comparar');
    // La tira en dólares sí se compara (su única cuenta tiene los dos periodos completos).
    expect(html).toMatch(/· normal|sin comparación/);
  });

  it('si las cifras del periodo no se pueden leer, lo dice y la salud y el ritmo siguen', () => {
    const html = render({ figures: null });
    expect(html).toContain('No se pudieron leer las cifras del periodo. Recarga la página.');
    expect(html).toContain('No se pudo cargar.');
    expect(html).toContain('Salud de las cuentas');
    expect(html).toContain('Ritmo del mes');
    expect(html).not.toContain('@container');
  });

  it('sin comparación pedida, «Qué cuentas han cambiado más» explica cómo volver a comparar', () => {
    const html = render({ period: parsePeriod({ p: '7', comparar: '0' }, TODAY) });
    expect(html).toContain('Comparación quitada: actívala en el selector de fechas.');
    expect(html).not.toContain('frente al periodo anterior</span>');
  });

  it('cartera sin nada que señalar: estados vacíos claros', () => {
    const calm = [row('A'), row('C')];
    const figures = carteraFigures([{ id: 'A', currency: 'EUR' }, { id: 'C', currency: 'EUR' }], ROWS.filter((r) => r.accountId === 'C'), COVERED, RANGE);
    const html = paint(createElement(CarteraPanel, { rows: calm, figures, period: PERIOD, today: TODAY }));
    expect(html).toContain('Ninguna: todas las cuentas están bien.');
    expect(html).toContain('Sin cambios de conversiones.');
    expect(html).toContain('Ninguna cuenta se sale de la banda este mes.');
  });
});

describe('Ads · Cartera · tabla con las cifras del periodo (pintado)', () => {
  const tablePeriod = { label: periodShort(PERIOD), range: '27 nov → 3 dic', compare: true, q: periodParams(PERIOD) };
  const render = (over: Partial<Parameters<typeof CarteraTable>[0]> = {}) => paint(createElement(CarteraTable, { rows: PORTFOLIO, periods: FIGURES.periods, period: tablePeriod, ...over }));

  it('la cabecera dice qué es del periodo y qué es el estado de hoy, con las columnas nuevas', () => {
    const html = render();
    expect(html).toContain('Cifras del periodo · 7 días');
    expect(html).toContain('27 nov → 3 dic');
    expect(html).toContain('Estado de hoy');
    expect(html).toContain('no cambia con el periodo');
    for (const col of ['Gasto', 'Impr.', 'Clics', 'CTR', 'CPC medio', 'Conv.', 'CPL', 'Ritmo del mes', 'Sale en', 'Salud']) expect(html).toContain(col);
    expect(html).not.toContain('CPL 30 días');
    expect(html).not.toContain('Conv. 7 días');
  });

  it('fila de totales por moneda (no se suman entre sí) y los enlaces a la cuenta llevan el periodo', () => {
    const html = render();
    expect(html).toContain('<tfoot>');
    expect(html).toContain('Total en EUR');
    expect(html).toContain('Total en USD');
    expect(html).toContain('Las monedas no se suman entre sí.');
    expect(html).toContain('Total parcial · 2 de 3 cuentas con cifras · 1 con días sin datos');
    expect(html).toContain('href="/dashboard/ads/cuentas/A?p=7"');
    expect(html).toContain('href="/dashboard/ads/cuentas/A/rendimiento?p=7"');
  });

  it('una cuenta sin cifra del periodo sale con «—» y lo dice; con gasto y sin leads, el CPL lo dice', () => {
    const html = render();
    expect(html).toContain('sin datos del periodo');
    expect(html).toContain('sin leads · 30 € gastados');
    // Con menos de 10 conversiones antes, el cambio va en unidades.
    expect(html).toContain('+7<span class="sr-only"> frente al periodo anterior</span>');
  });

  it('si no se pudieron leer las cifras del periodo, lo dice, no pinta totales y el estado de hoy sigue', () => {
    const html = render({ periods: null });
    expect(html).toContain('No se pudieron leer las cifras del periodo.');
    expect(html).not.toContain('<tfoot>');
    expect(html).toContain('Cuenta B');
    expect(html).toContain('1 urgente');
  });
});

describe('Ads · Hoy · franja de arriba (pintado)', () => {
  const coverage = {
    configured: true,
    mode: 'service_account',
    syncEnabled: true,
    total: 3,
    checked: 2,
    accounts: [
      { accountId: 'A', customerId: '1', name: 'Cuenta A', simulated: false, clientName: null, checked: true, sources: [], problems: [] },
      { accountId: 'D', customerId: '4', name: 'Cuenta D', simulated: false, clientName: null, checked: false, sources: [], problems: [{ source: 'metricas', label: 'Métricas', health: 'atrasada', critical: true, ageMinutes: 3000, lastOkAt: null, lastError: null }] }
    ],
    mcc: null,
    usage: { operations: 0, budget: 0, errors: 0, lastError: null },
    headline: ''
  } as unknown as CoverageSummary;
  const base: HoyFranjaProps = {
    headline: { tone: 'danger', text: '2 urgentes: empieza por ahí.' },
    hacer: 5,
    bands: [
      { band: 'urgente', count: 2, label: '2 urgentes' },
      { band: 'por_decidir', count: 3, label: '3 por decidir' }
    ],
    view: { freshness: { completeUntil: '2026-12-03', behind: 1, lastDownload: null, text: 'Datos completos hasta el 3 dic · última descarga hoy 06:30' }, shadow: true, evaluatedAt: '2026-12-04T08:12:00.000Z', unchecked: { accounts: 1, lines: ['Cuenta A · El lead no llega: sin CRM'] }, afterClick: { total: 3, lead: 1, calls: 2 } },
    coverage,
    hasAccounts: true,
    isAdmin: true,
    mio: false,
    detalle: false,
    technicalAccounts: 1,
    diag: { enabled: false, wouldAlert: 2, pending: 1 },
    showDiag: true,
    readOnly: true,
    health: healthSummary(PORTFOLIO),
    week: FIGURES
  };
  const render = (over: Partial<HoyFranjaProps> = {}) => paint(createElement(HoyFranja, { ...base, ...over }));

  it('el titular va primero y debajo cuatro tarjetas; cada banda lleva a su ancla', () => {
    const html = render();
    expect(html.indexOf('2 urgentes: empieza por ahí.')).toBeLessThan(html.indexOf('Por hacer'));
    expect(html.match(/<section class="flex min-w-0 flex-col/g)?.length).toBe(4);
    for (const title of ['Por hacer', 'Salud de la cartera', 'Últimos 7 días', 'Datos al día']) expect(html).toContain(title);
    expect(html).toContain('href="/dashboard/ads#urgente"');
    expect(html).toContain('href="/dashboard/ads#por_decidir"');
    expect(html).toContain('href="/dashboard/ads/cartera?p=7"');
    expect(html).toContain('href="/dashboard/ads/cartera?o=health&amp;d=desc"');
    expect(html).toContain('2 de 3');
    expect(html).not.toContain('aria-label="Periodo"'); // Hoy no lleva selector de fechas
  });

  it('no se pierde nada del bloque antiguo: frescura, modo sombra, pendiente aparte, lectura, cobertura y «después del clic»', () => {
    const html = render();
    expect(html).toContain('Datos completos hasta el 3 dic · última descarga hoy 06:30.');
    expect(html).toContain('Avisos apagados (modo sombra)');
    expect(html).toContain('href="/dashboard/ads/ajustes?vista=avisos#avisos"');
    expect(html).toContain('Pendiente aparte:');
    expect(html).toContain('1 cuenta sin vigilar porque falló nuestra descarga de datos.');
    expect(html).toContain('href="/dashboard/ads?vista=tecnico"');
    expect(html).toContain('Diagnóstico de caídas: en pruebas');
    expect(html).toContain('Ir a puntuar');
    expect(html).toContain('Solo lectura: no puedes responder hallazgos.');
    // Tanda 2: un asunto por elemento; «Solo lectura» no es un pendiente y va fuera de la lista.
    expect(html).toMatch(/<li>1 cuenta sin vigilar/);
    expect(html).not.toMatch(/<li[^>]*>Solo lectura/);
    // Tanda 2: con tarjetas, la cifra grande dice «2 de 3» y el plegado ya no la repite.
    expect(html).toContain('2 de 3');
    expect(html).toContain('evaluado 4 dic 09:12 · ver cuáles no');
    expect(html).toContain('ver cuáles no');
    expect(html).toContain('Métricas atrasada');
    expect(html).toContain('Reglas que no se pudieron comprobar (1 cuenta)');
    expect(html).toContain('Después del clic: entrega del lead comprobada en 1 de 3 cuentas y llamadas en 2 de 3.');
  });

  it('«Solo lo mío» viaja en los enlaces y quien no es administración no ve el enlace a Técnico ni a Ajustes', () => {
    const html = render({ mio: true, isAdmin: false });
    expect(html).toContain('href="/dashboard/ads?mio=1#urgente"');
    expect(html).toContain('Avisa a administración.');
    expect(html).not.toContain('vista=tecnico');
    expect(html).not.toContain('ajustes?vista=avisos');
  });

  it('últimos 7 días: una lista por moneda, sin comparar si hay cuentas con días sin datos, y nunca un 0 por un dato que falta', () => {
    const html = render();
    expect(html).toContain('Las monedas no se suman entre sí.');
    expect(html).toContain('Sin comparación: 1 cuenta con días sin datos');
    expect(html).toContain('100 €');
    expect(html).toContain('7,14 €');
    const empty = render({ week: carteraFigures([{ id: 'D', currency: 'EUR' }], [], new Map(), RANGE) });
    expect(empty).toContain('Sin cifras de estos días: faltan por descargar.');
  });

  it('si la salud o las cifras de 7 días fallan, su tarjeta lo dice y el resto sigue', () => {
    const html = render({ week: null, health: null });
    expect(html.match(/No se pudo cargar\. Recarga la página\./g)?.length).toBe(2);
    expect(html).toContain('2 urgentes: empieza por ahí.');
    expect(html).toContain('Datos al día');
  });

  it('sin cuentas no hay tarjetas, pero el titular, la frescura y la cobertura siguen', () => {
    const html = render({ hasAccounts: false, hacer: 0, bands: [] });
    expect(html).not.toContain('Salud de la cartera');
    expect(html).toContain('Datos completos hasta el 3 dic');
    expect(html).toContain('2 de 3 cuentas comprobadas');
  });
});

describe('Ads · Cartera y Hoy · las páginas y la carga (código fuente)', () => {
  const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8');
  const ADS = ['app', '(dashboard)', 'dashboard', 'ads'];

  it('la Cartera lee el periodo de la URL, pinta el selector común y aísla las cifras del periodo', () => {
    const page = read(...ADS, 'cartera', 'page.tsx');
    expect(page).toContain("requirePagePermission('view')");
    expect(page).toContain('periodQuery(sp, 30)');
    // R2: el selector enseña lo pedido; el rótulo de cifras maduras sale de todas las cuentas (`periodContext`).
    expect(page).toContain('<PeriodPicker period={period} periodContext={mature?.context} today={today}');
    expect(page).toContain('<CarteraPanel rows={rows} figures={figures} period={period} today={today} />');
    expect(page).toMatch(/carteraPeriod\([\s\S]*?\)\.catch\(/);
    expect(page).toContain('id="cuentas"');
    expect(page).toContain('q: periodParams(period)');
  });

  it('la tabla conserva el periodo al apuntar filtros y orden en la URL', () => {
    const table = read(...ADS, 'cartera', 'cartera-table.tsx');
    expect(table).toContain('for (const k of PERIOD_PARAMS)');
    expect(table).toContain('carteraFromQuery(params)');
    expect(table).toContain('carteraToQuery(f, s)');
    expect(table).toContain('withPeriod(`/dashboard/ads/cuentas/${r.accountId}`, pq)');
  });

  it('Mi día no lleva selector de fechas; la salud y las cifras van en paralelo y aisladas', () => {
    const page = read(...ADS, 'page.tsx');
    expect(page).not.toContain('PeriodPicker');
    expect(page).toContain("requirePagePermission('view')");
    // Las lecturas comunes (bandeja, salud y 7 días) llegan compartidas por `hoyScreenData`, la misma fuente que el menú.
    expect(page).toContain('cargaTablero(user.tenantId');
    expect(read('lib', 'ads', 'tareas-datos.ts')).toContain('hoyScreenData(tenantId)');
    expect(page).toMatch(/Promise\.all\(\[[\s\S]*?aislada\('cifras de 30 días', carteraPeriod\(/);
    const views = read('lib', 'ads', 'views.ts');
    expect(views).toMatch(/portfolioView\(tenantId, now, undefined, base\)\.catch\(/);
    expect(views).toMatch(/carteraPeriod\(tenantId, carteraPeriodOf\(\{ p: '7' \}, now\)[\s\S]*?\.catch\(/);
    // Lo de siempre sigue: «Solo lo mío», el avance del día, lo que decide una persona y el glosario.
    for (const piece of ['Solo lo mío', '<progress', '<DecisionesPlegadas']) expect(page).toContain(piece);
    expect(read(...ADS, '_mi-dia', 'decisiones.tsx')).toContain('Palabras de esta pantalla');
  });

  it('la carga es de servidor, filtra por tenant en las dos consultas, agrupa (no va cuenta a cuenta) y no llama a Google ni a la IA', () => {
    const load = read('lib', 'ads', 'cartera-periodo.ts');
    expect(load.startsWith("import 'server-only';")).toBe(true);
    expect(load).not.toContain("'use server'");
    // R2: solo se consultan las cuentas con días maduros.
    expect(load).toContain('const readyIds = Array.from(maturity.readyRanges.keys());');
    expect(load).toContain('eq(adsDailyCampaign.tenantId, tenantId), inArray(adsDailyCampaign.accountId, readyIds)');
    expect(load).toContain('eq(adsDailyCoverage.tenantId, tenantId), inArray(adsDailyCoverage.accountId, readyIds)');
    expect(load).toContain('eq(adsDailyCoverage.complete, true)');
    expect(load).toContain('.groupBy(adsDailyCampaign.accountId, adsDailyCampaign.day)');
    // Dos consultas y ninguna más (`Array.from` no es una consulta).
    expect(load.match(/(?<!\bArray)\.from\(/g)?.length).toBe(2);
    expect(load).not.toMatch(/googleAds|anthropic|openai|fetch\(/i);
    const rules = read('lib', 'ads', 'cartera-rules.ts');
    expect(rules).not.toMatch(/server-only|@\/lib\/db\//);
  });
});
