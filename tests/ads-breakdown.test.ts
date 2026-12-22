// ADS-17-DATOS18 (17 dic 2026) · Datos: tabla por dispositivo (T36) y llamadas / formularios por hora (T12/T13).
//  - Puro, con datos sintéticos: agregación por dispositivo y filtro de red, regla de evidencia de T36, cobertura frente al
//    diario, lectura del CSV de Google Ads (español, inglés, UTF-16, títulos, totales, filas rotas), clasificación de
//    acciones, franjas, filtros, contraste con lo descargado y datos simulados deterministas.
//  - Excepciones: archivo vacío, sin cabecera, sin columna de conversiones, demasiado grande, sin filas válidas.
//  - Base de datos (tenants de prueba propios que se borran al terminar; sin llamadas a Google): sumas por tenant y cuenta,
//    campaña de otra cuenta, cobertura y conversiones guardadas por tipo.
//  - Fuente: lecturas server-only sin Google, el CSV no va al servidor, sin pestaña nueva y sin datos internos al cliente.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsConversionActions, adsDailyCampaign, adsDailyConversion, adsDailySegment, tenants } from '@/lib/db/schema';
import { addDays, zonedParts } from '@/lib/ads/rules';
import {
  buildDeviceTable,
  buildHourActionTable,
  classifyAction,
  compareWithStored,
  CSV_MAX_BYTES,
  decodeCsvBytes,
  deviceCoverage,
  deviceCsvRows,
  deviceEvidence,
  evidenceText,
  hourActionCsvRows,
  networkGroup,
  parseDay,
  parseHourActionCsv,
  parseNumber,
  spanDays,
  splitCsvLine,
  syntheticHourActionRows,
  wilson,
  type DeviceFact,
  type HourActionRow
} from '@/lib/ads/breakdown';

const ROOT = process.cwd();
const DATOS = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'datos');
const BREAKDOWN = join(ROOT, 'lib', 'ads', 'breakdown');
const src = (...p: string[]) => readFileSync(join(...p), 'utf8');

// --- Dispositivo ---------------------------------------------------------------------------------------------------------

const fact = (device: string, network: string, clicks: number, cost: number, conversions: number, impressions = clicks * 10): DeviceFact => ({ device, network, impressions, clicks, cost, conversions });

describe('dispositivo · puro', () => {
  it('agrupa por dispositivo en orden fijo, suma redes y calcula cuotas sin repartir nada', () => {
    const t = buildDeviceTable([fact('DESKTOP', 'SEARCH', 100, 200, 10), fact('MOBILE', 'SEARCH', 300, 300, 20), fact('MOBILE', 'CONTENT', 100, 100, 0), fact('TABLET', 'SEARCH', 0, 0, 0, 5)]);
    expect(t.rows.map((r) => r.device)).toEqual(['MOBILE', 'DESKTOP', 'TABLET']);
    const m = t.rows[0];
    expect(m.cost).toBe(400);
    expect(m.clicks).toBe(400);
    expect(m.conversions).toBe(20);
    expect(m.costShare).toBeCloseTo(400 / 600);
    expect(m.convShare).toBeCloseTo(20 / 30);
    expect(m.cpl).toBe(20);
    expect(t.total!.cost).toBe(600);
    expect(t.total!.cpl).toBe(20);
    // Tableta sin clics: CTR 0, CPC y tasa sin dato (no 0).
    const tab = t.rows[2];
    expect(tab.cpc).toBeNull();
    expect(tab.convRate).toBeNull();
    expect(tab.cpl).toBeNull();
    expect(tab.noConvSpend).toBe(false);
    expect(t.networks).toEqual(['busqueda', 'display']);
  });

  it('filtro de red: solo las filas de ese grupo; YouTube agrupa sus variantes; lo desconocido va a «otras»', () => {
    const facts = [fact('MOBILE', 'SEARCH', 10, 10, 1), fact('MOBILE', 'YOUTUBE_WATCH', 5, 7, 0), fact('DESKTOP', 'YOUTUBE_SEARCH', 3, 3, 0), fact('DESKTOP', 'MIXED', 2, 2, 0)];
    expect(networkGroup('YOUTUBE')).toBe('youtube');
    expect(networkGroup('SEARCH_PARTNERS')).toBe('socios');
    expect(networkGroup('MIXED')).toBe('otras');
    const yt = buildDeviceTable(facts, 'youtube');
    expect(yt.rows.map((r) => [r.device, r.cost])).toEqual([
      ['MOBILE', 7],
      ['DESKTOP', 3]
    ]);
    expect(yt.rows[0].noConvSpend).toBe(true);
    expect(buildDeviceTable(facts, 'socios').rows).toEqual([]);
    expect(buildDeviceTable(facts, 'socios').total).toBeNull();
  });

  it('dispositivo desconocido va a «Otros»; cifras negativas o no finitas no suman', () => {
    const t = buildDeviceTable([fact('SMART_FRIDGE', 'SEARCH', 4, 4, 1), { device: 'MOBILE', network: 'SEARCH', impressions: NaN, clicks: -3, cost: Infinity, conversions: 2 }]);
    expect(t.rows.map((r) => r.device)).toEqual(['MOBILE', 'OTHER']);
    expect(t.rows[0].cost).toBe(0);
    expect(t.rows[0].clicks).toBe(0);
    expect(t.rows[0].conversions).toBe(2);
  });

  it('Wilson: intervalo dentro de [0, 1], acota tasas > 1 y sin ensayos no hay intervalo', () => {
    const [lo, hi] = wilson(10, 100)!;
    expect(lo).toBeGreaterThan(0.05);
    expect(hi).toBeLessThan(0.18);
    expect(wilson(5, 0)).toBeNull();
    const [, top] = wilson(30, 20)!;
    expect(top).toBeLessThanOrEqual(1);
  });

  it('regla T36: CPL alto solo con ≥ 10 conversiones a cada lado, tasas separadas y > 1,5 × el resto', () => {
    // Móvil: 1.000 clics, 10 conv (1 %), 1.000 € → CPL 100. Resto: 1.000 clics, 60 conv (6 %), 1.200 € → CPL 20.
    const hi = deviceEvidence({ clicks: 1000, cost: 1000, conversions: 10 }, { clicks: 1000, cost: 1200, conversions: 60 });
    expect(hi.kind).toBe('cpl_alto');
    expect(hi.kind === 'cpl_alto' && hi.ratio).toBeCloseTo(5);
    expect(evidenceText(hi)).toBe('CPL 5 × el resto');
    expect(deviceEvidence({ clicks: 100, cost: 900, conversions: 9 }, { clicks: 1000, cost: 1200, conversions: 60 })).toEqual({ kind: 'pocas_conversiones', min: 9 });
    // CPL más alto pero tasas solapadas: sin diferencia clara.
    expect(deviceEvidence({ clicks: 300, cost: 600, conversions: 12 }, { clicks: 300, cost: 300, conversions: 14 }).kind).toBe('sin_diferencia');
    // Tasas separadas pero CPL ≤ 1,5 ×.
    expect(deviceEvidence({ clicks: 1000, cost: 120, conversions: 10 }, { clicks: 1000, cost: 1200, conversions: 60 }).kind).toBe('sin_diferencia');
    expect(deviceEvidence({ clicks: 100, cost: 100, conversions: 50 }, { clicks: 0, cost: 0, conversions: 0 }).kind).toBe('sin_resto');
  });

  it('cobertura: días con desglose y cuadre con el diario solo en esos días', () => {
    const c = deviceCoverage({
      from: '2026-12-01',
      to: '2026-12-05',
      since: '2026-11-01',
      lastOk: '2026-12-04',
      segmentByDay: [
        { day: '2026-12-01', cost: 100 },
        { day: '2026-12-02', cost: 50 },
        { day: '2026-11-30', cost: 999 }
      ],
      dailyByDay: [
        { day: '2026-12-01', cost: 100.5 },
        { day: '2026-12-02', cost: 50 },
        { day: '2026-12-03', cost: 80 }
      ]
    });
    expect(c.days).toBe(5);
    expect(c.daysWithData).toBe(2);
    expect(c.segmentCost).toBe(150);
    expect(c.dailyCost).toBe(150.5);
    expect(c.matches).toBe(true);
    const off = deviceCoverage({ from: '2026-12-01', to: '2026-12-01', since: null, lastOk: null, segmentByDay: [{ day: '2026-12-01', cost: 50 }], dailyByDay: [{ day: '2026-12-01', cost: 100 }] });
    expect(off.matches).toBe(false);
    expect(deviceCoverage({ from: '2026-12-01', to: '2026-12-01', since: null, lastOk: null, segmentByDay: [], dailyByDay: [] }).matches).toBeNull();
    expect(spanDays('2026-12-05', '2026-12-01')).toBe(0);
    expect(spanDays('nada', '2026-12-01')).toBe(0);
  });

  it('CSV de dispositivo: una fila por dispositivo y el total', () => {
    const t = buildDeviceTable([fact('MOBILE', 'SEARCH', 10, 20, 2), fact('DESKTOP', 'SEARCH', 10, 10, 0)]);
    const rows = deviceCsvRows(t);
    expect(rows).toHaveLength(3);
    expect(rows[0][0]).toBe('Móvil');
    expect(rows[2][0]).toBe('Total');
    expect(rows[2][4]).toBe(30);
  });
});

// --- Llamadas y formularios por hora ---------------------------------------------------------------------------------------

describe('llamadas y formularios · lectura del CSV', () => {
  it('cifras en español e inglés, «--» sin dato', () => {
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('1,5')).toBe(1.5);
    expect(parseNumber('0,333')).toBeCloseTo(0.333);
    expect(parseNumber('1,234')).toBe(1234);
    expect(parseNumber('1.234')).toBe(1234);
    expect(parseNumber('2.5')).toBe(2.5);
    expect(parseNumber('12')).toBe(12);
    expect(parseNumber('--')).toBeNull();
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
  });

  it('fechas y comillas', () => {
    expect(parseDay('2026-12-01')).toBe('2026-12-01');
    expect(parseDay('1/12/2026')).toBe('2026-12-01');
    expect(parseDay('ayer')).toBeNull();
    expect(splitCsvLine('"a, b";"c ""d""";e', ';')).toEqual(['a, b', 'c "d"', 'e']);
  });

  it('informe en español con título, rango y totales: salta líneas de título, «Total» y filas rotas', () => {
    const csv = [
      'Informe de horas y acciones',
      '1 de diciembre de 2026 - 7 de diciembre de 2026',
      'Día,Hora del día,Campaña,Acción de conversión,Conversiones',
      '2026-12-01,9,Búsqueda Madrid,Llamadas desde anuncios,"2,00"',
      '2026-12-01,10,Búsqueda Madrid,Formulario contacto,1',
      '2026-12-01,25,Búsqueda Madrid,Formulario contacto,1',
      '2026-12-01,11,Búsqueda Madrid,--,1',
      '2026-12-02,23,Búsqueda Madrid,Formulario contacto,--',
      'Total: cuenta,,,,4'
    ].join('\n');
    const p = parseHourActionCsv(csv);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.rows).toHaveLength(2);
    expect(p.skipped).toBe(3);
    expect(p.metric).toBe('conversiones');
    expect(p.hasDay).toBe(true);
    expect(p.hasCampaign).toBe(true);
    expect(p.rows[0]).toMatchObject({ hour: 9, action: 'Llamadas desde anuncios', conversions: 2, day: '2026-12-01', campaign: 'Búsqueda Madrid' });
  });

  it('informe en inglés con tabuladores y en UTF-16 (exportación para Excel); «All conversions» si no hay otra', () => {
    const tsv = 'Hour of day\tConversion action\tAll conv.\n8\tCalls from ads\t3\n';
    const bytes = new Uint8Array([0xff, 0xfe, ...Array.from(tsv).flatMap((ch) => [ch.charCodeAt(0) & 0xff, ch.charCodeAt(0) >> 8])]);
    const p = parseHourActionCsv(decodeCsvBytes(bytes));
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.metric).toBe('todas');
    expect(p.hasDay).toBe(false);
    expect(p.rows).toEqual([{ hour: 8, action: 'Calls from ads', conversions: 3, day: null, weekday: null, campaign: null }]);
    expect(decodeCsvBytes(new TextEncoder().encode('﻿hola'))).toContain('hola');
  });

  it('excepciones: vacío, sin cabecera, sin conversiones, demasiado grande, sin filas válidas', () => {
    expect(parseHourActionCsv('')).toEqual({ ok: false, problem: 'vacio' });
    expect(parseHourActionCsv('   \n ')).toEqual({ ok: false, problem: 'vacio' });
    expect(parseHourActionCsv('Campaña,Clics\nA,3')).toEqual({ ok: false, problem: 'sin_cabecera', missing: ['Hora del día', 'Acción de conversión'] });
    expect(parseHourActionCsv('Hora del día,Acción de conversión,Clics\n9,Llamada,3')).toEqual({ ok: false, problem: 'sin_cabecera', missing: ['Conversiones'] });
    expect(parseHourActionCsv('x'.repeat(CSV_MAX_BYTES + 1))).toEqual({ ok: false, problem: 'demasiado_grande' });
    expect(parseHourActionCsv('Hora del día,Acción de conversión,Conversiones\n99,Llamada,1\n')).toEqual({ ok: false, problem: 'sin_filas' });
  });

  it('clasificación: tipo y categoría de Google primero; sin ellos, el nombre', () => {
    expect(classifyAction({ name: 'Formulario', type: 'AD_CALL' })).toBe('llamada');
    expect(classifyAction({ name: 'X', category: 'PHONE_CALL_LEAD' })).toBe('llamada');
    expect(classifyAction({ name: 'X', category: 'SUBMIT_LEAD_FORM' })).toBe('formulario');
    expect(classifyAction({ name: 'Lead form', type: 'GOOGLE_ADS_LEAD_FORM' })).toBe('formulario');
    expect(classifyAction({ name: 'Llamadas desde la web' })).toBe('llamada');
    expect(classifyAction({ name: 'Solicitud de presupuesto' })).toBe('formulario');
    expect(classifyAction({ name: 'Compra' })).toBe('otra');
    expect(classifyAction({})).toBe('otra');
  });
});

describe('llamadas y formularios · franjas, filtros y contraste', () => {
  const rows: HourActionRow[] = [
    { hour: 1, action: 'Acción A', conversions: 1, day: '2026-12-01', weekday: null, campaign: 'Camp 1' },
    { hour: 2, action: 'Formulario web', conversions: 2, day: '2026-12-01', weekday: null, campaign: 'Camp 1' },
    { hour: 10, action: 'Llamadas', conversions: 3, day: '2026-12-02', weekday: null, campaign: 'Camp 1' },
    { hour: 10, action: 'Llamadas', conversions: 4, day: '2026-12-02', weekday: null, campaign: 'Camp 2' },
    { hour: 23, action: 'Compra', conversions: 1, day: '2026-11-20', weekday: null, campaign: 'Camp 1' }
  ];
  it('franjas de 3 h: madrugada con formularios, mañana con llamadas; la acción guardada manda sobre el nombre', () => {
    const t = buildHourActionTable(rows, { band: 3, known: [{ name: 'acción a', kind: 'llamada' }], from: '2026-12-01', to: '2026-12-31' });
    expect(t.bands).toHaveLength(8);
    expect(t.bands[0]).toMatchObject({ from: 0, to: 2, total: 3, byKind: { llamada: 1, formulario: 2, otra: 0 } });
    expect(t.bands[3].byKind.llamada).toBe(7);
    expect(t.totals).toEqual({ llamada: 8, formulario: 2, otra: 0, total: 10 });
    expect(t.outOfScope).toBe(1);
    expect(t.days).toEqual({ first: '2026-12-01', last: '2026-12-02', distinct: 2 });
    expect(t.actions.find((a) => a.name === 'Acción A')).toMatchObject({ kind: 'llamada', known: true });
    expect(t.actions.find((a) => a.name === 'Formulario web')).toMatchObject({ kind: 'formulario', known: false });
  });
  it('por hora, filtro de campaña y de tipo', () => {
    const t = buildHourActionTable(rows, { band: 1, campaign: 'camp 1', kinds: ['llamada'] });
    expect(t.bands).toHaveLength(24);
    expect(t.bands[10].byKind.llamada).toBe(3);
    expect(t.totals.formulario).toBe(0);
    expect(t.totals.total).toBe(3);
    expect(t.outOfScope).toBe(1);
  });
  it('contraste con lo descargado: cuadra con ≤ 5 % o ≤ 1; sin descarga no se juzga', () => {
    const t = buildHourActionTable(rows, { from: '2026-12-01', to: '2026-12-31' });
    const checks = compareWithStored(t, { llamada: 7.5, formulario: 10, otra: 0 });
    expect(checks.find((c) => c.kind === 'llamada')).toMatchObject({ csv: 7, matches: true });
    expect(checks.find((c) => c.kind === 'formulario')).toMatchObject({ csv: 2, matches: false });
    expect(compareWithStored(t, null).every((c) => c.matches === null && c.stored === null)).toBe(true);
    const csv = hourActionCsvRows(t);
    expect(csv).toHaveLength(9);
    expect(csv[8]).toEqual(['Total', t.totals.llamada, t.totals.formulario, t.totals.otra, t.totals.total]);
  });
  it('simulación determinista, dentro del día y de las 24 h, con llamadas de día y formularios también de noche', () => {
    const a = syntheticHourActionRows({ from: '2026-12-01', days: 7 });
    expect(a).toEqual(syntheticHourActionRows({ from: '2026-12-01', days: 7 }));
    expect(a.every((r) => r.hour >= 0 && r.hour <= 23 && r.day! >= '2026-12-01' && r.day! <= '2026-12-07')).toBe(true);
    const t = buildHourActionTable(a, { band: 1 });
    const night = [0, 1, 2, 3, 4, 5, 6].reduce((s, h) => s + t.bands[h].byKind.llamada, 0);
    const office = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].reduce((s, h) => s + t.bands[h].byKind.llamada, 0);
    expect(office).toBeGreaterThan(night);
    expect(t.totals.formulario).toBeGreaterThan(0);
    expect(a.every((r) => r.action.includes('(simulada)'))).toBe(true);
  });
});

// --- Base de datos ---------------------------------------------------------------------------------------------------------

describe('desgloses · base de datos (aislamiento y cobertura)', () => {
  const SLUG = 'prueba-ads-breakdown';
  const SLUG2 = 'prueba-ads-breakdown-otro';
  let tid = '';
  let tid2 = '';
  let accId = '';
  let acc2Id = '';
  const today = zonedParts(new Date(), 'UTC').date;
  const d1 = addDays(today, -5);
  const d2 = addDays(today, -4);
  const RES = (n: string) => `customers/9990018001/conversionActions/${n}`;

  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
    await db.delete(tenants).where(eq(tenants.slug, SLUG2));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba desgloses', slug: SLUG }).returning();
    const [t2] = await db.insert(tenants).values({ name: 'Prueba desgloses (otro)', slug: SLUG2 }).returning();
    tid = t.id;
    tid2 = t2.id;
    // Cuentas simuladas y sin seguimiento: nada de esto sale a Google.
    const [acc] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9990018001', name: 'Desglose', currency: 'EUR', timeZone: 'UTC', status: 'ENABLED', simulated: true, tracked: false }).returning();
    const [acc2] = await db.insert(adsAccounts).values({ tenantId: tid2, customerId: '9990018002', name: 'Otra', currency: 'EUR', timeZone: 'UTC', status: 'ENABLED', simulated: true, tracked: false }).returning();
    accId = acc.id;
    acc2Id = acc2.id;
    const [a] = await db.insert(adsCampaigns).values({ tenantId: tid, accountId: acc.id, nativeId: '18001', name: 'A', channelType: 'SEARCH', status: 'ENABLED' }).returning();
    const [b] = await db.insert(adsCampaigns).values({ tenantId: tid, accountId: acc.id, nativeId: '18002', name: 'B', channelType: 'SEARCH', status: 'ENABLED' }).returning();
    const [x] = await db.insert(adsCampaigns).values({ tenantId: tid2, accountId: acc2.id, nativeId: '18009', name: 'X', channelType: 'SEARCH', status: 'ENABLED' }).returning();
    await db.insert(adsDailySegment).values([
      { tenantId: tid, accountId: acc.id, day: d1, campaignNativeId: '18001', device: 'MOBILE', network: 'SEARCH', impressions: 100, clicks: 10, cost: '20.00', conversions: '2' },
      { tenantId: tid, accountId: acc.id, day: d1, campaignNativeId: '18001', device: 'DESKTOP', network: 'SEARCH', impressions: 50, clicks: 5, cost: '10.00', conversions: '1' },
      { tenantId: tid, accountId: acc.id, day: d2, campaignNativeId: '18002', device: 'MOBILE', network: 'CONTENT', impressions: 40, clicks: 4, cost: '5.00', conversions: '0' },
      { tenantId: tid2, accountId: acc2.id, day: d1, campaignNativeId: '18009', device: 'MOBILE', network: 'SEARCH', impressions: 9999, clicks: 999, cost: '999.00', conversions: '99' }
    ]);
    await db.insert(adsDailyCampaign).values([
      { tenantId: tid, accountId: acc.id, campaignId: a.id, day: d1, cost: '30.00', impressions: 150, clicks: 15, conversions: '3' },
      { tenantId: tid, accountId: acc.id, campaignId: b.id, day: d2, cost: '5.00', impressions: 40, clicks: 4, conversions: '0' },
      { tenantId: tid2, accountId: acc2.id, campaignId: x.id, day: d1, cost: '999.00', impressions: 9999, clicks: 999, conversions: '99' }
    ]);
    await db.insert(adsConversionActions).values([
      { tenantId: tid, accountId: acc.id, resourceName: RES('1'), name: 'Llamadas desde anuncios', type: 'AD_CALL', category: 'PHONE_CALL_LEAD' },
      { tenantId: tid, accountId: acc.id, resourceName: RES('2'), name: 'Envío web', type: 'WEBPAGE', category: 'SUBMIT_LEAD_FORM' },
      { tenantId: tid2, accountId: acc2.id, resourceName: 'customers/9990018002/conversionActions/9', name: 'Secreto de otro tenant', type: 'AD_CALL' }
    ]);
    await db.insert(adsDailyConversion).values([
      { tenantId: tid, accountId: acc.id, campaignId: a.id, conversionAction: RES('1'), day: d1, conversions: '2', allConversions: '2' },
      { tenantId: tid, accountId: acc.id, campaignId: a.id, conversionAction: RES('2'), day: d1, conversions: '1', allConversions: '1.5' },
      { tenantId: tid, accountId: acc.id, campaignId: b.id, conversionAction: RES('2'), day: d2, conversions: '4', allConversions: '4' },
      { tenantId: tid2, accountId: acc2.id, campaignId: x.id, conversionAction: 'customers/9990018002/conversionActions/9', day: d1, conversions: '99', allConversions: '99' }
    ]);
  });
  afterAll(cleanup);

  it('dispositivo: solo esta cuenta, por campaña, cobertura y cuadre con el diario', async () => {
    const { deviceBreakdownData } = await import('@/lib/ads/breakdown/data');
    const all = (await deviceBreakdownData(tid, accId, { from: addDays(today, -10), to: addDays(today, -1), campaign: null }))!;
    const t = buildDeviceTable(all.facts);
    expect(t.total!.cost).toBe(35);
    expect(t.rows.find((r) => r.device === 'MOBILE')!.cost).toBe(25);
    expect(all.coverage.daysWithData).toBe(2);
    expect(all.coverage.days).toBe(10);
    expect(all.coverage.matches).toBe(true);
    expect(all.coverage.since).toBeNull();
    const a = (await deviceBreakdownData(tid, accId, { from: addDays(today, -10), to: addDays(today, -1), campaign: '18001' }))!;
    expect(buildDeviceTable(a.facts).total!.cost).toBe(30);
    expect(a.coverage.daysWithData).toBe(1);
    // Campaña de otra cuenta: nada, y se dice.
    const other = (await deviceBreakdownData(tid, accId, { from: addDays(today, -10), to: addDays(today, -1), campaign: '18009' }))!;
    expect(other.campaignUnknown).toBe(true);
    expect(other.facts).toEqual([]);
    // Cuenta de otro tenant: null.
    expect(await deviceBreakdownData(tid, acc2Id, { from: addDays(today, -10), to: addDays(today, -1), campaign: null })).toBeNull();
    expect(await deviceBreakdownData(tid, accId, { from: 'mal', to: today, campaign: null })).toBeNull();
    expect(await deviceBreakdownData(tid, accId, { from: today, to: addDays(today, -3), campaign: null })).toBeNull();
  });

  it('llamadas y formularios: acciones de esta cuenta con su tipo y conversiones guardadas por tipo, sin nombres de recurso', async () => {
    const { hourActionContext } = await import('@/lib/ads/breakdown/data');
    const c = (await hourActionContext(tid, accId, { from: addDays(today, -10), to: addDays(today, -1), campaign: null }))!;
    expect(c.actions).toEqual(
      expect.arrayContaining([
        { name: 'Llamadas desde anuncios', kind: 'llamada' },
        { name: 'Envío web', kind: 'formulario' }
      ])
    );
    expect(c.actions.some((a) => a.name.includes('otro tenant'))).toBe(false);
    expect(JSON.stringify(c)).not.toContain('customers/');
    expect(c.stored!.conversions).toEqual({ llamada: 2, formulario: 5, otra: 0 });
    expect(c.stored!.all.formulario).toBe(5.5);
    const a = (await hourActionContext(tid, accId, { from: addDays(today, -10), to: addDays(today, -1), campaign: '18001' }))!;
    expect(a.campaignName).toBe('A');
    expect(a.stored!.conversions).toEqual({ llamada: 2, formulario: 1, otra: 0 });
    const other = (await hourActionContext(tid, accId, { from: addDays(today, -10), to: addDays(today, -1), campaign: '18009' }))!;
    expect(other.campaignUnknown).toBe(true);
    expect(other.stored).toBeNull();
    expect(await hourActionContext(tid, acc2Id, { from: addDays(today, -10), to: today, campaign: null })).toBeNull();
    expect(await hourActionContext(tid2, accId, { from: addDays(today, -10), to: today, campaign: null })).toBeNull();
  });
});

// --- Fuente -----------------------------------------------------------------------------------------------------------------

describe('desgloses · fuente', () => {
  const page = src(DATOS, 'page.tsx');
  const ui = src(DATOS, 'breakdown-ui.tsx');
  const data = src(BREAKDOWN, 'data.ts');
  const pure = ['device.ts', 'hour-action.ts', 'index.ts'].map((f) => src(BREAKDOWN, f)).join('\n');

  it('la página sigue exigiendo «view» y no añade pestaña: las vistas siguen siendo cuatro', () => {
    expect(page).toContain("requirePagePermission('view')");
    const vistas = /const VISTAS[^=]*=\s*\[([\s\S]*?)\];/.exec(page)![1];
    expect([...vistas.matchAll(/key: '/g)]).toHaveLength(4);
    expect(page).toContain('<DeviceSection');
    expect(page).toContain('<HourActionSection');
  });

  it('las lecturas son server-only, por tenant y cuenta, y no llaman a Google ni escriben', () => {
    expect(data.startsWith("import 'server-only'")).toBe(true);
    expect(data).toContain('getAccount(tenantId, accountId)');
    expect(data).not.toMatch(/runQuery|lib\/ads\/client|\.insert\(|\.update\(|\.delete\(/);
    expect(pure).not.toMatch(/server-only|lib\/db|fetch\(/);
    // El índice no arrastra el módulo de servidor al navegador.
    // Ruta relativa o alias (norma de arquitectura): lo que importa es que sea `export type`, nunca un export de valor.
    const index = src(BREAKDOWN, 'index.ts');
    expect(index).toMatch(/export type \{ DeviceBreakdownData, HourActionContext \} from '(?:\.\/|@\/lib\/ads\/breakdown\/)data'/);
    expect(index).not.toMatch(/export \{[^}]*\} from '(?:\.\/|@\/lib\/ads\/breakdown\/)data'/);
    expect(index).not.toMatch(/export \* from '(?:\.\/|@\/lib\/ads\/breakdown\/)data'/);
  });

  it('la página pasa a cada desglose su lectura: dispositivo en «Por campaña» y llamadas en ambas ramas de «Por horas»', () => {
    // R2: los desgloses solo se leen con días maduros, y con las fechas efectivas (no las pedidas).
    expect(page).toContain("const ready: DatosReady | null = v.status === 'ready' ? v : null;");
    expect(page).toContain('const scope = ready ? { from: ready.period.from, to: ready.period.to, campaign: ready.campaign } : null;');
    expect(page).toMatch(/const dev: DeviceBreakdownData \| null \| 'error' = scope && v\.vista === 'campanas' \? await deviceBreakdownData\(user\.tenantId, v\.accountId, scope\)/);
    expect(page).toMatch(/const hac: HourActionContext \| null \| 'error' = scope && v\.vista === 'horas' \? await hourActionContext\(user\.tenantId, v\.accountId, scope\)/);
    expect(page).toMatch(/<CampaignsView [^>]*\/>\s*<DeviceSection v=\{ready\} dev=\{dev\} slug=\{slug\} \/>/);
    expect([...page.matchAll(/<HourActionSection v=\{ready\} hac=\{hac\} slug=\{slug\} \/>/g)]).toHaveLength(2);
    expect(page).toMatch(/function DeviceSection\(\{ v, dev, slug \}: \{ v: DatosReady; dev: DeviceBreakdownData \| null \| 'error'; slug: string \}\)/);
    expect(page).toMatch(/function HourActionSection\(\{ v, hac, slug \}: \{ v: DatosReady; hac: HourActionContext \| null \| 'error'; slug: string \}\)/);
    // La página importa las lecturas del módulo de servidor, no del índice compartido con el cliente.
    expect(page).toContain("from '@/lib/ads/breakdown/data'");
  });

  it('el CSV se lee en el navegador: sin acciones de servidor, sin fetch y sin errores técnicos al cliente', () => {
    expect(ui.startsWith("'use client'")).toBe(true);
    expect(ui).not.toMatch(/fetch\(|'use server'|FormData|action=/);
    expect(ui).not.toContain('@/lib/ads/breakdown/data');
    expect(data).toContain("'error' : null");
  });

  it('no recomienda pujas ni exclusiones y no reparte coste entre acciones', () => {
    expect(ui + page).not.toMatch(/te recomendamos|recomendamos|baja la puja|excluye|excluir la franja/i);
    expect(pure).toMatch(/NO se\s+reparte el coste/);
    expect(src(BREAKDOWN, 'hour-action.ts')).not.toMatch(/cost:/);
  });

  it('sin colores fijos ni explicaciones en «title» en las piezas nuevas', () => {
    expect(ui).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\b(?:bg|text|border)-(?:red|green|blue|gray|amber|yellow)-\d/);
    expect(ui).not.toMatch(/<[a-z][a-z0-9]*\b[^<>]*?\stitle=/);
  });
});
