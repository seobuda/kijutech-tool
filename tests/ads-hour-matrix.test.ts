// ADS-17-DATOS (17 dic 2026) · Datos → Por horas: matriz día de la semana × hora del periodo.
//  - Puro, con valores a mano: ventana (60 días, primer día por horas, hoy), «sin datos» frente a 0, celdas parciales, CPL
//    sin conversiones, media por día, máximo, CSV y filas fuera de la ventana.
//  - Base de datos (tenant de prueba propio que se borra al terminar; sin llamadas a Google): sumas por celda, cobertura de
//    la cuenta con una campaña elegida, días vistos a medias y que otro tenant o una campaña de otra cuenta no ven nada.
//  - Fuente: la página exige el permiso «view», la lectura es server-only, no llama a Google y no recomienda excluir.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsHourlyCampaign, tenants } from '@/lib/db/schema';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { HOURLY_KEEP_DAYS } from '@/lib/ads/datos';
import {
  buildHourMatrix,
  coveredLastHour,
  HOUR_MATRIX_CSV_DECIMALS,
  HOUR_MATRIX_CSV_HEADERS,
  HOURLY_CONV_PROVISIONAL,
  hourCellValue,
  hourMatrixCsvRows,
  hourMatrixEmptyReason,
  hourMatrixMax,
  hourMatrixWindow,
  isConversionMetric,
  isPartialCell,
  WEEK_ORDER,
  type HourMatrix
} from '@/lib/ads/hour-matrix';

const ROOT = process.cwd();
const DATOS = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'datos');
const col = (day: string) => WEEK_ORDER.indexOf(new Date(`${day}T12:00:00Z`).getUTCDay() as (typeof WEEK_ORDER)[number]);
const cell = (m: HourMatrix, day: string, hour: number) => m.cells[hour][col(day)];

describe('matriz por horas · puro', () => {
  const today = '2026-12-17'; // jueves
  it('última hora buena: la de la descarga menos el retraso, nunca antes de la última vista ni después de las 23', () => {
    expect(coveredLastHour(9, 14, 2)).toBe(12);
    expect(coveredLastHour(13, 14, 2)).toBe(13);
    expect(coveredLastHour(5, null, 2)).toBe(5);
    expect(coveredLastHour(20, 26, 2)).toBe(23);
  });

  it('ventana: sin datos por horas no hay; se recorta a 60 días, al primer día por horas y a hoy', () => {
    expect(hourMatrixWindow('2026-12-01', '2026-12-10', today, null, HOURLY_KEEP_DAYS)).toBeNull();
    expect(hourMatrixWindow('2026-01-01', '2026-12-31', today, '2025-01-01', 60)).toEqual({ from: addDays(today, -60), to: today });
    expect(hourMatrixWindow('2026-12-01', '2026-12-10', today, '2026-12-05', 60)).toEqual({ from: '2026-12-05', to: '2026-12-10' });
    expect(hourMatrixWindow('2026-01-01', '2026-02-01', today, '2025-01-01', 60)).toBeNull();
  });

  const base = { from: '2026-12-01', to: '2026-12-14', today, firstHourlyDay: '2026-11-01', keepDays: 60, lagHours: 2 };
  // Lunes 7 y 14 de diciembre vistos enteros; miércoles 9 visto hasta las 10. El resto, sin descarga.
  const m = buildHourMatrix({
    ...base,
    rows: [
      { day: '2026-12-07', hour: 10, impressions: 100, clicks: 10, cost: 12, conversions: 2 },
      { day: '2026-12-14', hour: 10, impressions: 50, clicks: 5, cost: 8, conversions: 0 },
      { day: '2026-12-09', hour: 9, impressions: 10, clicks: 1, cost: 1.5, conversions: 0 },
      { day: '2026-12-20', hour: 9, impressions: 999, clicks: 9, cost: 99, conversions: 9 }, // fuera de la ventana
      { day: '2026-12-07', hour: 24, impressions: 1, clicks: 1, cost: 1, conversions: 1 } // hora imposible
    ],
    coverage: [
      { day: '2026-12-07', lastSeenHour: 10, lastSyncHour: 26 },
      { day: '2026-12-14', lastSeenHour: 10, lastSyncHour: 26 },
      { day: '2026-12-09', lastSeenHour: 9, lastSyncHour: 12 }
    ]
  });

  it('suma por día de la semana y hora; sin descarga es «sin datos», una hora vista sin filas es 0', () => {
    expect(m).toMatchObject({ from: '2026-12-01', to: '2026-12-14', days: 14, daysSeen: 3, daysPartial: 1, daysOutside: 0, includesToday: false });
    expect(cell(m, '2026-12-07', 10)).toMatchObject({ sums: { cost: 20, clicks: 15, conversions: 2, impressions: 150 }, daysCovered: 2, daysTotal: 2 });
    expect(cell(m, '2026-12-07', 3)).toMatchObject({ sums: { cost: 0, clicks: 0 }, daysCovered: 2 });
    expect(hourCellValue(cell(m, '2026-12-07', 3).sums, 2, 'cost')).toEqual({ kind: 'valor', value: 0 });
    // Miércoles: el 9 se vio hasta las 10; el 2 no se vio. A las 11, nadie: sin datos.
    expect(cell(m, '2026-12-09', 9)).toMatchObject({ sums: { cost: 1.5 }, daysCovered: 1, daysTotal: 2 });
    expect(isPartialCell(cell(m, '2026-12-09', 9))).toBe(true);
    expect(cell(m, '2026-12-09', 11)).toMatchObject({ sums: null, daysCovered: 0 });
    expect(hourCellValue(cell(m, '2026-12-09', 11).sums, 0, 'cost')).toEqual({ kind: 'sin_datos' });
    // Martes: ningún día visto.
    expect(cell(m, '2026-12-08', 10).sums).toBeNull();
    expect(m.total).toMatchObject({ cost: 21.5, clicks: 16, conversions: 2 });
  });

  it('CPL: cociente de lo sumado; sin conversiones no es 0 ni infinito; la media no lo cambia', () => {
    expect(hourCellValue(cell(m, '2026-12-07', 10).sums, 2, 'cpl')).toEqual({ kind: 'valor', value: 10 });
    expect(hourCellValue(cell(m, '2026-12-09', 9).sums, 1, 'cpl')).toEqual({ kind: 'sin_conversiones' });
    expect(hourCellValue(cell(m, '2026-12-07', 10).sums, 2, 'cpl', 'media')).toEqual({ kind: 'valor', value: 10 });
  });

  it('media por día: entre los días vistos de cada celda', () => {
    expect(hourCellValue(cell(m, '2026-12-07', 10).sums, 2, 'clicks', 'media')).toEqual({ kind: 'valor', value: 7.5 });
    expect(hourMatrixMax(m, 'cost')).toBe(20);
    expect(hourMatrixMax(m, 'cost', 'media')).toBe(10);
  });

  it('totales por día de la semana y CSV en formato largo (168 filas y el total)', () => {
    const mon = m.weekdayTotals[0];
    expect(mon).toMatchObject({ weekday: 1, daysSeen: 2, daysTotal: 2, sums: { cost: 20 } });
    expect(m.weekdayTotals[1]).toMatchObject({ weekday: 2, sums: null, daysSeen: 0 });
    const rows = hourMatrixCsvRows(m);
    expect(rows).toHaveLength(169);
    expect(rows[0]).toHaveLength(HOUR_MATRIX_CSV_HEADERS.length);
    expect(rows.at(-1)).toEqual(['Total', '', 3, 14, 160, 16, 21.5, 2, 10.75, 0]);
    // Martes 10:00 sin datos: celdas vacías, no ceros.
    expect(rows.find((r) => r[0] === 'mar' && r[1] === '10:00')).toEqual(['mar', '10:00', 0, 2, null, null, null, null, null, null]);
  });

  it('CSV: conversiones y CPL con encabezado provisional; aviso común de captura intradía', () => {
    expect(HOUR_MATRIX_CSV_HEADERS).toContain('Conversiones (provisional, intradía)');
    expect(HOUR_MATRIX_CSV_HEADERS).toContain('CPL (provisional, intradía)');
    expect(HOUR_MATRIX_CSV_HEADERS).toHaveLength(HOUR_MATRIX_CSV_DECIMALS.length);
    expect(HOURLY_CONV_PROVISIONAL).toMatch(/provisionales/);
    expect(HOURLY_CONV_PROVISIONAL).toMatch(/conversiones tardías/);
    expect(HOURLY_CONV_PROVISIONAL).toMatch(/No sirven para excluir horas/);
    expect(HOURLY_CONV_PROVISIONAL).not.toMatch(/pueden subir/);
    // Ninguna frase de 25 palabras o más (contenido-interfaz).
    for (const s of HOURLY_CONV_PROVISIONAL.split(/[.:]/)) expect(s.trim().split(/\s+/).length).toBeLessThan(25);
  });

  describe('conversiones null: no son 0', () => {
    const nm = buildHourMatrix({
      ...base,
      rows: [
        // Lunes 7, 10:00: Google no dio la cifra.
        { day: '2026-12-07', hour: 10, impressions: 100, clicks: 10, cost: 12, conversions: null },
        // Lunes 14, 10:00: suma agrupada con una fila sin cifra (la conocida suma 3).
        { day: '2026-12-14', hour: 10, impressions: 50, clicks: 5, cost: 8, conversions: 3, convMissing: 1 },
        // Lunes 14, 11:00: todo conocido.
        { day: '2026-12-14', hour: 11, impressions: 10, clicks: 2, cost: 6, conversions: 2 }
      ],
      coverage: [
        { day: '2026-12-07', lastSeenHour: 10, lastSyncHour: 26 },
        { day: '2026-12-14', lastSeenHour: 11, lastSyncHour: 26 }
      ]
    });
    const c10 = cell(nm, '2026-12-07', 10);
    const c11 = cell(nm, '2026-12-07', 11);

    it('la celda enseña coste y clics, pero conversiones y CPL quedan «sin dato» (también en media)', () => {
      expect(c10.sums).toMatchObject({ cost: 20, clicks: 15, convMissing: 2 });
      expect(hourCellValue(c10.sums, c10.daysCovered, 'cost')).toEqual({ kind: 'valor', value: 20 });
      expect(hourCellValue(c10.sums, c10.daysCovered, 'conversions')).toEqual({ kind: 'sin_dato_conversiones' });
      expect(hourCellValue(c10.sums, c10.daysCovered, 'conversions', 'media')).toEqual({ kind: 'sin_dato_conversiones' });
      expect(hourCellValue(c10.sums, c10.daysCovered, 'cpl')).toEqual({ kind: 'sin_dato_conversiones' });
      expect(isConversionMetric('cpl') && isConversionMetric('conversions') && !isConversionMetric('cost')).toBe(true);
    });

    it('una hora vista sin filas sigue siendo 0 conversiones reales y su CPL «sin conversiones»', () => {
      expect(c11.sums).toMatchObject({ conversions: 2, convMissing: 0 });
      expect(hourCellValue(cell(nm, '2026-12-07', 3).sums, 2, 'conversions')).toEqual({ kind: 'valor', value: 0 });
      expect(hourCellValue(cell(nm, '2026-12-07', 3).sums, 2, 'cpl')).toEqual({ kind: 'sin_conversiones' });
      expect(hourCellValue(c11.sums, c11.daysCovered, 'cpl')).toEqual({ kind: 'valor', value: 3 });
    });

    it('totales, máximo y CSV no convierten la falta en 0 ni dan un CPL con suma corta', () => {
      expect(nm.weekdayTotals[0].sums).toMatchObject({ convMissing: 2 });
      expect(hourCellValue(nm.weekdayTotals[0].sums, 2, 'cpl')).toEqual({ kind: 'sin_dato_conversiones' });
      expect(nm.total).toMatchObject({ cost: 26, convMissing: 2 });
      expect(hourCellValue(nm.total, nm.daysSeen, 'conversions')).toEqual({ kind: 'sin_dato_conversiones' });
      // El máximo de conversiones solo mira celdas con cifra completa (la de las 11).
      expect(hourMatrixMax(nm, 'conversions')).toBe(2);
      const rows = hourMatrixCsvRows(nm);
      expect(rows.find((r) => r[0] === 'lun' && r[1] === '10:00')).toEqual(['lun', '10:00', 2, 2, 150, 15, 20, null, null, 2]);
      expect(rows.find((r) => r[0] === 'lun' && r[1] === '11:00')).toEqual(['lun', '11:00', 2, 2, 10, 2, 6, 2, 3, 0]);
      expect(rows.at(-1)).toEqual(['Total', '', 2, 14, 160, 17, 26, null, null, 2]);
    });

    it('valores no numéricos en conversiones también cuentan como sin dato', () => {
      const x = buildHourMatrix({ ...base, rows: [{ day: '2026-12-07', hour: 10, impressions: 1, clicks: 1, cost: 1, conversions: Number.NaN }], coverage: [{ day: '2026-12-07', lastSeenHour: 10, lastSyncHour: 26 }] });
      expect(cell(x, '2026-12-07', 10).sums).toMatchObject({ conversions: 0, convMissing: 1 });
      expect(hourCellValue(cell(x, '2026-12-07', 10).sums, 1, 'conversions')).toEqual({ kind: 'sin_dato_conversiones' });
    });
  });

  it('periodo fuera de lo que se guarda: matriz vacía y cuenta los días que quedan fuera', () => {
    const e = buildHourMatrix({ ...base, from: '2026-01-01', to: '2026-01-10', rows: [], coverage: [] });
    expect(e).toMatchObject({ from: null, days: 0, daysOutside: 10, daysOld: 10, daysBeforeHistory: 0, daysFuture: 0, total: null });
    expect(e.cells.flat().every((c) => c.sums === null)).toBe(true);
    expect(hourMatrixEmptyReason(e, base.firstHourlyDay, today, 60)).toEqual({ kind: 'fuera_de_lo_guardado', keepDays: 60 });
  });

  it('histórico recién iniciado: empieza hoy y el periodo es ayer → no se dice «fuera de 60 días»', () => {
    const e = buildHourMatrix({ ...base, from: '2026-12-16', to: '2026-12-16', firstHourlyDay: today, rows: [], coverage: [] });
    expect(e).toMatchObject({ from: null, daysOutside: 1, daysOld: 0, daysBeforeHistory: 1, daysFuture: 0 });
    expect(hourMatrixEmptyReason(e, today, today, 60)).toEqual({ kind: 'historico_reciente', firstDay: today, startsToday: true });
    // Empezó hace unos días y el periodo termina antes: también es histórico reciente, sin «empieza hoy».
    const f = buildHourMatrix({ ...base, from: '2026-12-01', to: '2026-12-10', firstHourlyDay: '2026-12-12', rows: [], coverage: [] });
    expect(hourMatrixEmptyReason(f, '2026-12-12', today, 60)).toEqual({ kind: 'historico_reciente', firstDay: '2026-12-12', startsToday: false });
    // Periodo largo que mezcla días viejos y días anteriores al histórico: manda el histórico reciente.
    const g = buildHourMatrix({ ...base, from: '2026-09-01', to: '2026-12-16', firstHourlyDay: today, rows: [], coverage: [] });
    expect(g.daysOld).toBeGreaterThan(0);
    expect(hourMatrixEmptyReason(g, today, today, 60)?.kind).toBe('historico_reciente');
  });

  it('días fuera separados por motivo; la suma con la ventana da el periodo', () => {
    const e = buildHourMatrix({ ...base, from: '2026-12-01', to: '2026-12-14', firstHourlyDay: '2026-12-05', rows: [], coverage: [{ day: '2026-12-07', lastSeenHour: 23, lastSyncHour: 26 }] });
    expect(e).toMatchObject({ from: '2026-12-05', days: 10, daysOutside: 4, daysBeforeHistory: 4, daysOld: 0, daysFuture: 0, daysSeen: 1 });
    expect(hourMatrixEmptyReason(e, '2026-12-05', today, 60)).toBeNull();
    const fut = buildHourMatrix({ ...base, from: '2026-12-20', to: '2026-12-25', rows: [], coverage: [] });
    expect(fut).toMatchObject({ daysFuture: 6, daysOld: 0, daysBeforeHistory: 0 });
    expect(hourMatrixEmptyReason(fut, base.firstHourlyDay, today, 60)).toEqual({ kind: 'futuro' });
  });

  it('vacío: sin histórico, o ventana sin ningún día descargado (no es un 0)', () => {
    const none = buildHourMatrix({ ...base, firstHourlyDay: null, rows: [], coverage: [] });
    expect(hourMatrixEmptyReason(none, null, today, 60)).toEqual({ kind: 'sin_historico' });
    const unseen = buildHourMatrix({ ...base, rows: [], coverage: [] });
    expect(unseen).toMatchObject({ from: '2026-12-01', daysSeen: 0, total: null });
    expect(unseen.cells.flat().every((c) => c.sums === null)).toBe(true);
    expect(hourMatrixEmptyReason(unseen, base.firstHourlyDay, today, 60)).toEqual({ kind: 'sin_dias_vistos' });
    expect(hourMatrixEmptyReason(m, base.firstHourlyDay, today, 60)).toBeNull();
  });
});

describe('matriz por horas · base de datos (aislamiento y cobertura)', () => {
  const SLUG = 'prueba-ads-hour-matrix';
  const SLUG2 = 'prueba-ads-hour-matrix-otro';
  let tid = '';
  let tid2 = '';
  let accId = '';
  let otherCampNative = '';
  const today = zonedParts(new Date(), 'UTC').date;
  const d1 = addDays(today, -7);
  const d2 = addDays(today, -14);
  const d3 = addDays(today, -3);

  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
    await db.delete(tenants).where(eq(tenants.slug, SLUG2));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba matriz por horas', slug: SLUG }).returning();
    const [t2] = await db.insert(tenants).values({ name: 'Prueba matriz por horas (otro)', slug: SLUG2 }).returning();
    tid = t.id;
    tid2 = t2.id;
    // Cuentas simuladas y sin seguimiento: nada de esto sale a Google.
    const [acc] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9990017001', name: 'Matriz', currency: 'EUR', timeZone: 'UTC', status: 'ENABLED', simulated: true, tracked: false }).returning();
    const [acc2] = await db.insert(adsAccounts).values({ tenantId: tid2, customerId: '9990017002', name: 'Otra', currency: 'EUR', timeZone: 'UTC', status: 'ENABLED', simulated: true, tracked: false }).returning();
    accId = acc.id;
    const [a, b] = await db
      .insert(adsCampaigns)
      .values([
        { tenantId: tid, accountId: acc.id, nativeId: '17001', name: 'A', channelType: 'SEARCH', status: 'ENABLED' },
        { tenantId: tid, accountId: acc.id, nativeId: '17002', name: 'B', channelType: 'SEARCH', status: 'ENABLED' }
      ])
      .returning();
    const [x] = await db.insert(adsCampaigns).values({ tenantId: tid2, accountId: acc2.id, nativeId: '17009', name: 'X', channelType: 'SEARCH', status: 'ENABLED' }).returning();
    otherCampNative = x.nativeId;
    const next = (d: string) => new Date(`${addDays(d, 1)}T06:00:00Z`);
    await db.insert(adsHourlyCampaign).values([
      { tenantId: tid, accountId: acc.id, campaignId: a.id, day: d1, hour: 10, impressions: 50, clicks: 5, cost: '10.00', conversions: '1', syncedAt: next(d1) },
      { tenantId: tid, accountId: acc.id, campaignId: b.id, day: d1, hour: 10, impressions: 20, clicks: 2, cost: '4.00', conversions: '0', syncedAt: next(d1) },
      { tenantId: tid, accountId: acc.id, campaignId: b.id, day: d1, hour: 15, impressions: 10, clicks: 1, cost: '3.00', conversions: '0', syncedAt: next(d1) },
      // Conversiones null (Google no dio la cifra): coste 0 para no mover los totales de las otras pruebas.
      { tenantId: tid, accountId: acc.id, campaignId: a.id, day: d1, hour: 15, impressions: 1, clicks: 0, cost: '0.00', conversions: null, syncedAt: next(d1) },
      { tenantId: tid, accountId: acc.id, campaignId: a.id, day: d2, hour: 10,impressions: 30, clicks: 3, cost: '6.00', conversions: '0', syncedAt: next(d2) },
      // Visto el mismo día a las 12 (UTC): cuenta hasta las 10.
      { tenantId: tid, accountId: acc.id, campaignId: a.id, day: d3, hour: 9, impressions: 5, clicks: 1, cost: '2.00', conversions: '0', syncedAt: new Date(`${d3}T12:00:00Z`) },
      // Otro tenant, mismo día y hora: no debe sumarse nunca.
      { tenantId: tid2, accountId: acc2.id, campaignId: x.id, day: d1, hour: 10, impressions: 999, clicks: 99, cost: '999.00', conversions: '9', syncedAt: next(d1) }
    ]);
  }, 60_000);
  afterAll(cleanup);

  it('suma por celda solo de esta cuenta; días vistos a medias; fuera del primer día por horas', async () => {
    const { hourMatrixView } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/datos/hour-matrix-data');
    const v = (await hourMatrixView(tid, accId, { from: addDays(today, -20), to: addDays(today, -1), campaign: null }))!;
    expect(v.timeZone).toBe('UTC');
    expect(v.firstHourlyDay).toBe(d2);
    const m = v.matrix;
    expect(m).toMatchObject({ from: d2, to: addDays(today, -1), days: 14, daysSeen: 3, daysPartial: 1, daysOutside: 6 });
    expect(cell(m, d1, 10)).toMatchObject({ sums: { cost: 20, clicks: 10, conversions: 1 }, daysCovered: 2, daysTotal: 2 });
    expect(cell(m, d3, 9)).toMatchObject({ sums: { cost: 2 }, daysCovered: 1, daysTotal: 2 });
    expect(cell(m, d3, 11).sums).toBeNull();
    expect(m.total!.cost).toBe(25);
  }, 60_000);

  it('conversiones null en la base: se cuentan como «sin dato», no como 0, aunque otra campaña sí traiga la cifra', async () => {
    const { hourMatrixView } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/datos/hour-matrix-data');
    const all = (await hourMatrixView(tid, accId, { from: addDays(today, -20), to: addDays(today, -1), campaign: null }))!.matrix;
    // Las 15:00 de d1: B trae 0 conversiones y A ninguna cifra.
    expect(cell(all, d1, 15).sums).toMatchObject({ cost: 3, convMissing: 1 });
    expect(hourCellValue(cell(all, d1, 15).sums, cell(all, d1, 15).daysCovered, 'conversions')).toEqual({ kind: 'sin_dato_conversiones' });
    expect(hourCellValue(cell(all, d1, 15).sums, cell(all, d1, 15).daysCovered, 'cpl')).toEqual({ kind: 'sin_dato_conversiones' });
    // Las 10:00 de d1 tienen todas sus cifras.
    expect(cell(all, d1, 10).sums).toMatchObject({ conversions: 1, convMissing: 0 });
    expect(all.total).toMatchObject({ convMissing: 1 });
    // Solo la campaña A: la fila sin cifra sigue sin cifra.
    const a = (await hourMatrixView(tid, accId, { from: addDays(today, -20), to: addDays(today, -1), campaign: '17001' }))!.matrix;
    expect(cell(a, d1, 15).sums).toMatchObject({ cost: 0, convMissing: 1 });
    expect(hourCellValue(cell(a, d1, 15).sums, cell(a, d1, 15).daysCovered, 'conversions')).toEqual({ kind: 'sin_dato_conversiones' });
  }, 60_000);

  it('con una campaña: las horas que la cuenta vio y la campaña no son 0, no «sin datos»', async () => {
    const { hourMatrixView } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/datos/hour-matrix-data');
    const v = (await hourMatrixView(tid, accId, { from: addDays(today, -20), to: addDays(today, -1), campaign: '17001' }))!;
    expect(v.campaignUnknown).toBe(false);
    expect(cell(v.matrix, d1, 10).sums).toMatchObject({ cost: 16, clicks: 8 });
    expect(cell(v.matrix, d1, 15)).toMatchObject({ sums: { cost: 0, clicks: 0 }, daysCovered: 2 });
  }, 60_000);

  it('aislamiento: otro tenant no ve la cuenta; una campaña de otra cuenta no filtra ni suma nada ajeno', async () => {
    const { hourMatrixView } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/datos/hour-matrix-data');
    expect(await hourMatrixView(tid2, accId, { from: addDays(today, -20), to: today, campaign: null })).toBeNull();
    expect(await hourMatrixView(tid, 'no-es-un-id', { from: addDays(today, -20), to: today, campaign: null })).toBeNull();
    const v = (await hourMatrixView(tid, accId, { from: addDays(today, -20), to: addDays(today, -1), campaign: otherCampNative }))!;
    expect(v.campaignUnknown).toBe(true);
    expect(v.matrix.total!.cost).toBe(25);
  }, 60_000);
});

describe('matriz por horas · fuente', () => {
  const page = readFileSync(join(DATOS, 'page.tsx'), 'utf8');
  const data = readFileSync(join(DATOS, 'hour-matrix-data.ts'), 'utf8');
  const pure = readFileSync(join(ROOT, 'lib', 'ads', 'hour-matrix.ts'), 'utf8');
  it('la página exige el permiso «view» y solo lee la matriz en «Por horas»', () => {
    expect(page).toMatch(/requirePagePermission\('view'\)/);
    // R2: además de la vista, hacen falta días maduros, y se lee el periodo maduro (nunca el pedido).
    expect(page).toMatch(/const scope = ready \? \{ from: ready\.period\.from, to: ready\.period\.to,/);
    expect(page).toMatch(
      /(?:scope|ready) && (?:v|ready)\.vista === 'horas'\s*\?\s*await hourMatrixView\(user\.tenantId, (?:v|ready)\.accountId, (?:scope\)|\{ from: ready\.period\.from, to: ready\.period\.to,)/
    );
  });
  it('la lectura es server-only, por tenant y cuenta, y no llama a Google ni escribe', () => {
    expect(data.startsWith("import 'server-only';")).toBe(true);
    expect(data).toMatch(/getAccount\(tenantId, accountId\)/);
    expect(data).toMatch(/eq\(adsHourlyCampaign\.tenantId, tenantId\), eq\(adsHourlyCampaign\.accountId, acc\.id\)/);
    expect(data).not.toMatch(/google-ads|googleapis|fetch\(|\.insert\(|\.update\(|\.delete\(|'use server'/);
  });
  it('sin ?dia= la matriz va arriba y el día plegado; con ?dia= explícito, al revés', () => {
    expect(page).toMatch(/const diaExplicit = v\.vista === 'horas' && typeof q\.dia === 'string' && v\.hourly\?\.day === q\.dia/);
    // Orden estricto en cada rama: la primera pieza va desplegada y la otra, plegada, después. Entre ambas se toleran otras
    // secciones autocerradas (p. ej. llamadas y formularios, ADS-17-DATOS18) y props nuevas, pero no un cambio de orden.
    const between = String.raw`(?:\s*<[A-Z]\w*[^>]*\/>)*\s*`;
    const open = (props: string) => String.raw`(?![^>]*\bfolded\b)${props}[^>]*\/>`;
    // Las dos ramas solo existen con días maduros, y todas sus piezas reciben los datos ya comprobados (`ready`).
    expect(page).toMatch(
      new RegExp(String.raw`ready\?\.vista === 'horas' &&\s*\(diaExplicit \? \(\s*<>\s*<HoursView ` + open(String.raw`(?=[^>]*\bv=\{ready\})(?=[^>]*\blink=\{link\})`) + between + String.raw`<HourMatrixSection (?=[^>]*\bv=\{ready\})(?=[^>]*\bhm=\{hm\})[^>]*\bfolded \/>`)
    );
    expect(page).toMatch(
      new RegExp(String.raw`\) : \(\s*<>\s*<HourMatrixSection ` + open(String.raw`(?=[^>]*\bv=\{ready\})(?=[^>]*\bhm=\{hm\})(?=[^>]*\blink=\{link\})`) + between + String.raw`<HoursView (?=[^>]*\bv=\{ready\})[^>]*\bfolded \/>`)
    );
    // Sin días maduros, el detalle de un día sigue a la vista y desplegado: es observación operativa.
    expect(page).toMatch(/v\.hourly && \(?\s*<HoursView (?![^>]*\bfolded\b)(?=[^>]*\bv=\{v\})[^>]*\/>/);
    // El día solo se arrastra en los enlaces si llegó explícito (si no, cambiar de pestaña lo volvería «explícito»).
    expect(page).toContain("dia: over.dia !== undefined ? over.dia : diaExplicit ? (v.hourly?.day ?? null) : null");
    // En el móvil, «Por horas» cabe sin desplazar las pestañas: etiqueta corta en conversiones.
    expect(page).toContain("{ key: 'conversiones', label: 'Por conversión' }");
  });

  it('estados vacíos: distingue histórico recién iniciado de «fuera de 60 días», sin fechas ISO ni ceros', () => {
    expect(page).toContain('hourMatrixEmptyReason(m, hm.firstHourlyDay, v.today, HOURLY_KEEP_DAYS)');
    expect(page).toContain("case 'historico_reciente':");
    expect(page).toContain('fmtDay(e.firstDay)');
    expect(page).not.toMatch(/fuera de los 60 días que se guardan/);
    // Ningún texto del estado vacío interpola la fecha cruda.
    const empty = page.slice(page.indexOf('function emptyText'), page.indexOf('function HourMatrixSection'));
    expect(empty).not.toMatch(/\$\{e\.firstDay\}/);
    expect(empty).not.toMatch(/\b0 conversiones|\b0 €/);
  });

  it('conversiones provisionales: el aviso va antes de las cifras en la matriz y en un día; sin «aún pueden subir»', () => {
    const ui = readFileSync(join(DATOS, 'datos-ui.tsx'), 'utf8');
    const grid = ui.slice(ui.indexOf('export function HourMatrixGrid'));
    expect(grid.indexOf('{HOURLY_CONV_PROVISIONAL}')).toBeGreaterThan(-1);
    expect(grid.indexOf('{HOURLY_CONV_PROVISIONAL}')).toBeLessThan(grid.indexOf('<table'));
    expect(ui).toContain("v.kind === 'sin_dato_conversiones'");
    const hours = page.slice(page.indexOf('function HoursView'));
    expect(hours.indexOf('{HOURLY_CONV_PROVISIONAL}')).toBeGreaterThan(-1);
    expect(hours.indexOf('{HOURLY_CONV_PROVISIONAL}')).toBeLessThan(hours.indexOf('<table'));
    expect(hours).toContain('`Conversiones${HOURLY_CONV_CSV_SUFFIX}`');
    expect(page).not.toMatch(/aún pueden subir/);
    expect(page).toContain('las tardías no se añaden después');
  });

  it('la lectura no convierte en 0 las conversiones null y cuenta las filas sin cifra', () => {
    expect(data).not.toMatch(/coalesce\(sum\(\$\{adsHourlyCampaign\.conversions\}\)/);
    expect(data).toMatch(/count\(\*\) filter \(where \$\{adsHourlyCampaign\.conversions\} is null\)/);
    expect(data).toMatch(/conversions: r\.conversions === null \|\| r\.conversions === undefined \? null : n\(r\.conversions\)/);
  });

  it('el módulo puro no importa nada (lo usa el cliente) y la pantalla no recomienda excluir', () => {
    expect(pure).not.toMatch(/^import /m);
    expect(page).toContain('no es una recomendación de excluir horas');
    expect(`${page}\n${readFileSync(join(DATOS, 'datos-ui.tsx'), 'utf8')}`).not.toMatch(/(?:te )?recomendamos excluir|excluye esta|conviene excluir/i);
  });
});
