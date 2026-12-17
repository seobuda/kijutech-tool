// ADS-17-CRM (17 dic 2026) · cohortes del CRM: T11 (maduración real de «cualificado» y «venta») y T31 (leads totales del
// negocio con llamadas y WhatsApp de una importación agregada). Datos sintéticos:
//  - Puro, con valores a mano: deduplicación, faltantes, censura (curva solo con leads viejos), estados del mes,
//    estimación, importación (datos personales, repetidos, conflictos, meses futuros) y árbitro.
//  - Simulador: determinista, parámetros acotados y nada de claves en la vista.
//  - Base de datos (tenants de prueba propios que se borran al terminar): aislamiento por tenant y cliente, cliente sin
//    autorizar, pruebas y suprimidos fuera, y que la vista no lleva ids de lead.
//  - Fuente: acciones con permiso y solo lectura; lectura server-only, filtrada por tenant y sin escrituras.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsLeadClients, adsLeadLinks, clientLeads, clients, tenants } from '@/lib/db/schema';
import {
  COHORT_RULES,
  buildCohortView,
  businessArbiter,
  closedMonths,
  cohortTable,
  daysToMature,
  dedupLeads,
  eventLag,
  maturityAt,
  maturityCurve,
  parseAggregateImport,
  normalizeSimParams,
  simBusinessMonths,
  simCohortLeads,
  simCohortView,
  simImportText,
  type CohortLead,
  type MaturityCurve
} from '@/lib/ads/cohorts';

const ROOT = process.cwd();
const DAY = 86_400_000;
const NOW = new Date('2026-12-15T00:00:00Z');
const at = (iso: string) => new Date(`${iso}T00:00:00Z`);
const plus = (d: Date, days: number) => new Date(d.getTime() + days * DAY);
const lead = (k: string, submitted: Date, stage: CohortLead['stage'], stageAt: Date | null = null, extra: Partial<CohortLead> = {}): CohortLead => ({ dedupKey: k, submittedAt: submitted, stage, stageAt, ...extra });

/** 20 leads de agosto (edad > 90 días) cualificados con retraso de 1 a 20 días. */
const oldQualified = () => Array.from({ length: 20 }, (_, i) => lead(`ago-${i}`, at('2026-08-01'), 'cualificado', plus(at('2026-08-01'), i + 1)));
const curvesOf = (ls: CohortLead[], now = NOW) => ({ cualificado: maturityCurve(ls, 'cualificado', now), venta: maturityCurve(ls, 'venta', now) });

describe('cohortes · deduplicación y faltantes', () => {
  it('quita pruebas y «Repetido» y fusiona la misma clave dentro de 30 días con la etapa más alta', () => {
    const d = dedupLeads([
      lead('a', at('2026-09-01'), 'nuevo'),
      lead('a', at('2026-09-05'), 'venta', at('2026-10-01')),
      lead('a', at('2026-09-20'), 'cualificado', at('2026-09-25')),
      lead('a', at('2026-11-15'), 'valido', at('2026-11-16')), // 75 días después del primero: otro lead
      lead('b', at('2026-09-01'), 'venta', at('2026-09-02'), { isTest: true }),
      lead('c', at('2026-09-01'), 'no_valido', at('2026-09-01'), { invalidReason: 'duplicado' }),
      lead('d', at('2026-09-01'), 'no_valido', at('2026-09-01'), { invalidReason: 'spam' }),
      lead('', at('2026-09-01'), 'valido')
    ]);
    expect(d.removed).toEqual({ tests: 1, markedDuplicate: 1, merged: 2 });
    expect(d.leads).toHaveLength(3);
    const a = d.leads.filter((l) => l.dedupKey === 'a');
    expect(a.map((l) => [l.submittedAt.toISOString().slice(0, 10), l.stage])).toEqual([
      ['2026-09-01', 'venta'],
      ['2026-11-15', 'valido']
    ]);
    expect(a[0].stageAt?.toISOString().slice(0, 10)).toBe('2026-10-01');
    expect(d.leads.find((l) => l.dedupKey === 'd')?.stage).toBe('no_valido'); // spam no es repetido
  });

  it('ignora fechas inválidas sin romper', () => {
    expect(dedupLeads([lead('x', new Date('nada'), 'valido'), null as unknown as CohortLead]).leads).toEqual([]);
  });

  it('retraso del evento: venta cuenta como cualificado; sin fecha, antes de entrar o absurdo = faltante', () => {
    const s = at('2026-09-01');
    expect(eventLag(lead('a', s, 'venta', plus(s, 4)), 'cualificado')).toBe(4);
    expect(eventLag(lead('a', s, 'venta', plus(s, 4)), 'venta')).toBe(4);
    expect(eventLag(lead('a', s, 'cualificado', plus(s, 4)), 'venta')).toBeNull();
    expect(eventLag(lead('a', s, 'cualificado', null), 'cualificado')).toBeNull();
    expect(eventLag(lead('a', s, 'cualificado', plus(s, -2)), 'cualificado')).toBeNull();
    expect(eventLag(lead('a', s, 'cualificado', plus(s, COHORT_RULES.maxLagDays + 1)), 'cualificado')).toBeNull();
    expect(eventLag(lead('a', s, 'nuevo', plus(s, 1)), 'cualificado')).toBeNull();
    expect(eventLag(lead('a', s, 'cualificado', new Date(s.getTime() - 30 * 60_000)), 'cualificado')).toBe(0); // reloj
  });
});

describe('cohortes · curva de maduración (censura)', () => {
  it('solo usa leads con edad ≥ horizonte; cuenta faltantes, cota superior y tardíos aparte', () => {
    const ls = [
      ...oldQualified(),
      lead('reciente', at('2026-12-01'), 'cualificado', at('2026-12-02')), // censurado: no entra
      lead('sin-fecha', at('2026-08-01'), 'cualificado', null),
      lead('tarde', at('2026-07-01'), 'cualificado', at('2026-11-01')), // 123 días > horizonte
      lead('venta', at('2026-07-01'), 'venta', at('2026-07-06'))
    ];
    const c = maturityCurve(ls, 'cualificado', NOW);
    expect(c.enough).toBe(true);
    expect(c.events).toBe(21);
    expect(c.missingDates).toBe(1);
    expect(c.afterHorizon).toBe(1);
    expect(c.upperBound).toBe(1);
    expect(c.p50).toBe(10);
    expect(c.p90).toBe(18);
    expect(c.points.find((p) => p.day === 0)?.share).toBe(0);
    expect(c.points.find((p) => p.day === 90)?.share).toBe(1);
    const v = maturityCurve(ls, 'venta', NOW);
    expect(v).toMatchObject({ enough: false, events: 1, points: [], p50: null, p90: null });
  });

  it('maturityAt y el simulador «¿cuándo podré fiarme?»', () => {
    const c = maturityCurve(oldQualified(), 'cualificado', NOW);
    expect(maturityAt(c, 5)).toBe(0.25);
    expect(maturityAt(c, 10)).toBe(0.5);
    expect(maturityAt(c, -3)).toBe(0);
    expect(maturityAt(c, 95)).toBe(1);
    expect(daysToMature(c)).toBe(19);
    expect(daysToMature(c, 0.5)).toBe(10);
    expect(daysToMature(c, 7)).toBe(20); // objetivo acotado a 1
    const poor: MaturityCurve = { ...c, enough: false };
    expect(maturityAt(poor, 10)).toBeNull();
    expect(daysToMature(poor)).toBeNull();
  });
});

describe('cohortes · estado de cada mes', () => {
  it('madura, madurando con estimación, pocos leads y pocas marcas', () => {
    const dec = Array.from({ length: 10 }, (_, i) => lead(`dic-${i}`, at('2026-12-05'), i < 3 ? 'cualificado' : 'valido', at('2026-12-07')));
    const nov = Array.from({ length: 6 }, (_, i) => lead(`nov-${i}`, at('2026-11-25'), 'valido', at('2026-11-26')));
    const oct = Array.from({ length: 3 }, (_, i) => lead(`oct-${i}`, at('2026-10-10'), 'valido', at('2026-10-11')));
    const sep = Array.from({ length: 10 }, (_, i) => lead(`sep-${i}`, at('2026-09-10'), i < 2 ? 'valido' : 'nuevo'));
    const ls = [...oldQualified(), ...dec, ...nov, ...oct, ...sep];
    const rows = cohortTable(ls, curvesOf(ls), NOW);
    const by = new Map(rows.map((r) => [r.month, r]));
    expect(rows.map((r) => r.month)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);

    expect(by.get('2026-08')!.events.cualificado).toMatchObject({ observed: 20, rate: 1, status: 'madura', projected: null });
    expect(by.get('2026-08')!.events.venta.status).toBe('madura'); // sin curva de venta, pero sin censura
    expect(by.get('2026-09')!).toMatchObject({ unmarked: 8, markedShare: 0.2 });
    expect(by.get('2026-09')!.events.cualificado).toMatchObject({ status: 'pocas_marcas', rate: null });
    expect(by.get('2026-10')!.events.cualificado).toMatchObject({ status: 'pocos_leads', rate: null });
    expect(by.get('2026-11')!.events.cualificado).toMatchObject({ status: 'madura', maturity: 1 }); // 20 días ≥ p100
    const d = by.get('2026-12')!;
    expect(d).toMatchObject({ leads: 10, censored: 10, markedShare: 1 });
    expect(d.events.cualificado).toMatchObject({ observed: 3, rate: 0.3, maturity: 0.5, status: 'madurando', projected: 6, projectedRate: 0.6 });
    expect(d.events.venta).toMatchObject({ status: 'sin_curva', maturity: null, projected: null });
  });

  it('inmadura: sin estimación (dividir por poco multiplica el ruido)', () => {
    const now = at('2026-12-07');
    const dec = Array.from({ length: 10 }, (_, i) => lead(`dic-${i}`, at('2026-12-05'), i < 1 ? 'cualificado' : 'valido', at('2026-12-06')));
    const ls = [...oldQualified(), ...dec];
    const d = cohortTable(ls, curvesOf(ls, now), now).find((r) => r.month === '2026-12')!;
    expect(d.events.cualificado).toMatchObject({ maturity: 0.1, status: 'inmadura', projected: null, projectedRate: null, rate: 0.1 });
  });

  it('faltantes cuentan en el mes pero no en la curva; leads futuros fuera', () => {
    const ls = [...oldQualified(), ...Array.from({ length: 5 }, (_, i) => lead(`f-${i}`, at('2026-07-01'), 'cualificado', null)), lead('futuro', at('2027-01-01'), 'valido')];
    const rows = cohortTable(ls, curvesOf(ls), NOW);
    const jul = rows.find((r) => r.month === '2026-07')!;
    expect(jul.events.cualificado).toMatchObject({ observed: 5, missingDates: 5, status: 'madura' });
    expect(rows.some((r) => r.month === '2027-01')).toBe(false);
    expect(curvesOf(ls).cualificado.missingDates).toBe(5);
  });
});

describe('cohortes · importación agregada (llamadas y WhatsApp)', () => {
  it('lee mes, canal y cantidad con varios separadores, alias y cabecera', () => {
    const r = parseAggregateImport('mes;canal;cantidad\n2026-09;llamadas;12\n10/2026,WhatsApp,4\n2026-09\tTeléfono\t12\n# comentario\n', NOW);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { month: '2026-09', channel: 'llamada', count: 12 },
      { month: '2026-10', channel: 'whatsapp', count: 4 }
    ]);
    expect(r.warnings.join(' ')).toMatch(/repetida/);
  });

  it('rechaza datos personales: correos o teléfonos en cualquier celda', () => {
    expect(parseAggregateImport('2026-09;llamada;3;ana@ejemplo.es', NOW).errors[0]).toMatch(/correos o teléfonos/);
    expect(parseAggregateImport('2026-09;llamada;612345678', NOW).errors[0]).toMatch(/correos o teléfonos/);
    expect(parseAggregateImport('2026-09;llamada;3\n+34 612 34 56 78;whatsapp;1', NOW).errors[0]).toMatch(/correos o teléfonos/);
    expect(parseAggregateImport('2026-09;llamada;3\n2026-10;llamada;4', NOW).errors).toEqual([]); // fechas no son teléfonos
  });

  it('errores: conflicto, futuro, canal, cantidad, columnas, vacío, tamaño y tipo; con un error no entra ninguna fila', () => {
    const conflict = parseAggregateImport('2026-09;llamada;12\n2026-09;llamada;13', NOW);
    expect(conflict.rows).toEqual([]);
    expect(conflict.errors[0]).toMatch(/ya tiene otra cantidad \(12\)/);
    expect(parseAggregateImport('2027-01;llamada;1', NOW).errors[0]).toMatch(/mes futuro/);
    expect(parseAggregateImport('2026-09;fax;1', NOW).errors[0]).toMatch(/canal no reconocido/);
    expect(parseAggregateImport('2026-09;llamada;-3', NOW).errors[0]).toMatch(/cantidad no válida/);
    expect(parseAggregateImport('2026-09;llamada;1.5', NOW).errors[0]).toMatch(/cantidad no válida/);
    expect(parseAggregateImport('2026-09;llamada;100001', NOW).errors[0]).toMatch(/cantidad no válida/);
    expect(parseAggregateImport('2026-13;llamada;1', NOW).errors[0]).toMatch(/mes no válido/);
    expect(parseAggregateImport('2026-09;llamada', NOW).errors[0]).toMatch(/3 columnas/);
    expect(parseAggregateImport('   ', NOW).errors[0]).toMatch(/vacía/);
    expect(parseAggregateImport(42, NOW).errors[0]).toMatch(/vacía/);
    expect(parseAggregateImport('x'.repeat(20_001), NOW).errors[0]).toMatch(/caracteres/);
    expect(parseAggregateImport(Array.from({ length: 300 }, () => '2026-09;llamada;1').join('\n'), NOW).errors[0]).toMatch(/filas/);
  });

  it('el mes en curso entra con aviso pero el árbitro solo usa meses cerrados', () => {
    const r = parseAggregateImport('2026-12;llamada;5', NOW);
    expect(r.rows).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/mes en curso/);
    expect(closedMonths(NOW)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(closedMonths(at('2026-01-10'), 2)).toEqual(['2025-11', '2025-12']);
  });
});

describe('cohortes · árbitro de leads totales (T31)', () => {
  const months = closedMonths(NOW);
  it('con llamadas y WhatsApp completos: canibalización en formularios y en el total', () => {
    const imp = parseAggregateImport(simImportText(NOW), NOW);
    const a = businessArbiter(simBusinessMonths(NOW), imp.rows, months);
    expect(a.declared).toEqual(['llamada', 'whatsapp']);
    expect(a.forms.cannibalization).toBe(true);
    expect(a.full.state).toBe('ok');
    expect(a.full.cannibalization).toBe(true);
    expect(a.full.detail).toMatch(/leads totales \(formularios, llamadas y WhatsApp\)/);
    expect(a.months[0]).toEqual({ month: '2026-06', forms: 46, calls: 20, whatsapp: 8, total: 74, googleForms: 32, googleAll: 38 });
  });

  it('un canal declarado sin dato un mes deja el total «sin comprobar», nunca 0', () => {
    const rows = parseAggregateImport(simImportText(NOW), NOW).rows.filter((r) => !(r.month === '2026-08' && r.channel === 'whatsapp'));
    const a = businessArbiter(simBusinessMonths(NOW), rows, months);
    expect(a.full).toMatchObject({ state: 'faltan', enough: false, cannibalization: false, missing: ['WhatsApp de 2026-08'] });
    expect(a.months.find((m) => m.month === '2026-08')).toMatchObject({ whatsapp: null, total: null });
    expect(a.forms.enough).toBe(true); // lo de formularios sigue
  });

  it('sin importación: solo formularios; sin acciones de Google: sin comparación', () => {
    const a = businessArbiter(simBusinessMonths(NOW), [], months);
    expect(a.full.state).toBe('sin_importacion');
    const none = businessArbiter(months.map((m) => ({ month: m, forms: 10, googleForms: null, googleCalls: null, googleContacts: null })), [], months);
    expect(none.forms.enough).toBe(false);
    expect(none.months.every((m) => m.googleAll === null)).toBe(true);
  });
});

describe('cohortes · vista y simulador', () => {
  it('la vista no lleva claves, retrasos sueltos ni datos de personas; una importación con errores no cuenta', () => {
    const v = buildCohortView(simCohortLeads(NOW), simBusinessMonths(NOW), parseAggregateImport('2026-09;llamada;612345678', NOW), NOW);
    const json = JSON.stringify(v);
    expect(json).not.toMatch(/sim-\d|sim-dup|sim-prueba|"lags"|dedupKey|@/);
    expect(v.arbiter.full.state).toBe('sin_importacion');
    expect(v.importWarnings[0]).toMatch(/correos o teléfonos/);
    expect(v.simulated).toBe(false);
    expect(v.limits.length).toBeGreaterThan(0);
  });

  it('simulador determinista: curvas con datos, meses viejos maduros, el actual no; repetidos y pruebas fuera', () => {
    const a = simCohortView(NOW);
    expect(JSON.stringify(simCohortView(NOW))).toBe(JSON.stringify(a));
    expect(a.simulated).toBe(true);
    expect(a.curves.cualificado.enough).toBe(true);
    expect(a.curves.venta.enough).toBe(true);
    expect(a.cohorts.some((c) => c.events.cualificado.missingDates > 0)).toBe(true);
    expect(a.dedup.tests).toBe(1);
    expect(a.dedup.markedDuplicate).toBeGreaterThan(0);
    expect(a.dedup.merged).toBeGreaterThan(0);
    expect(a.cohorts).toHaveLength(12);
    expect(a.cohorts.slice(0, 8).every((c) => c.events.cualificado.status === 'madura')).toBe(true);
    expect(['inmadura', 'madurando']).toContain(a.cohorts[11].events.cualificado.status);
    expect(a.arbiter.full.state).toBe('ok');
    expect(simCohortView(NOW, undefined, { withImport: false }).arbiter.full.state).toBe('sin_importacion');
  });

  it('el retraso simulado mueve la curva; parámetros fuera de rango se acotan', () => {
    const fast = simCohortView(NOW, { qualifyLagDays: 3 });
    const slow = simCohortView(NOW, { qualifyLagDays: 40 });
    expect(fast.curves.cualificado.p50!).toBeLessThan(slow.curves.cualificado.p50!);
    expect(fast.curves.cualificado.daysTo95!).toBeLessThan(slow.curves.cualificado.daysTo95!);
    expect(normalizeSimParams({ leadsPerMonth: 1e9, qualifyRate: -1, saleRate: Number.NaN, qualifyLagDays: 0, missingDateShare: 9, seed: -5 })).toEqual({
      leadsPerMonth: 500,
      qualifyRate: 0,
      saleRate: 0.3,
      qualifyLagDays: 1,
      saleLagDays: 35,
      missingDateShare: 0.5,
      seed: 1
    });
    expect(normalizeSimParams(null).leadsPerMonth).toBe(40);
    const none = simCohortView(NOW, { qualifyRate: 0 });
    expect(none.curves.cualificado.enough).toBe(false);
    expect(none.cohorts[11].events.cualificado.status).toBe('sin_curva');
  });
});

describe('cohortes · base de datos (aislamiento por tenant y cliente)', () => {
  const SLUG = 'prueba-ads17-cohortes';
  const SLUG2 = 'prueba-ads17-cohortes-otro';
  let tid = '';
  let tid2 = '';
  let cid = '';
  let cidOff = '';
  let cidOther = '';
  const leadIds: string[] = [];
  const cleanup = async () => {
    await db.delete(tenants).where(inArray(tenants.slug, [SLUG, SLUG2]));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba cohortes CRM', slug: SLUG }).returning();
    const [t2] = await db.insert(tenants).values({ name: 'Prueba cohortes CRM (otro)', slug: SLUG2 }).returning();
    tid = t.id;
    tid2 = t2.id;
    const [c] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente cohortes' }).returning();
    const [off] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente cohortes sin autorizar' }).returning();
    const [other] = await db.insert(clients).values({ tenantId: tid2, name: 'Cliente cohortes de otro tenant' }).returning();
    cid = c.id;
    cidOff = off.id;
    cidOther = other.id;
    await db.insert(adsLeadClients).values([
      { tenantId: tid, clientId: cid, authorized: true, sensitive: false },
      { tenantId: tid, clientId: cidOff, authorized: false },
      { tenantId: tid2, clientId: cidOther, authorized: true, sensitive: false }
    ]);
    const sub = at('2026-08-03');
    const add = async (clientId: string, tenantId: string, n: number, extra: Partial<typeof adsLeadLinks.$inferInsert>) => {
      const [l] = await db.insert(clientLeads).values({ tenantId, clientId, provider: 'gohighlevel', externalId: `ads17-coh-${tenantId.slice(0, 4)}-${n}`, submittedAt: sub, channel: 'pago', hasGclid: false }).returning();
      leadIds.push(l.id);
      await db.insert(adsLeadLinks).values({ tenantId, clientId, leadId: l.id, submittedAt: sub, expiresAt: at('2027-09-01'), stage: 'cualificado', stageAt: plus(sub, n + 1), ...extra });
    };
    for (let i = 0; i < 12; i++) await add(cid, tid, i, {});
    await add(cid, tid, 100, { isTest: true });
    await add(cid, tid, 101, { stageSource: 'suprimid' });
    for (let i = 0; i < 12; i++) await add(cidOther, tid2, 200 + i, { stage: 'venta' });
  });
  afterAll(cleanup);

  it('lee solo su cliente: pruebas y suprimidos fuera, curva con 12 eventos y formularios por mes', async () => {
    const { cohortView } = await import('@/lib/ads/cohorts/data');
    const v = await cohortView(tid, cid, null, NOW);
    expect(v.dedup).toMatchObject({ tests: 1, kept: 12 });
    expect(v.curves.cualificado).toMatchObject({ enough: true, events: 12 });
    expect(v.curves.venta.events).toBe(0); // las ventas del otro tenant no se cuelan
    expect(v.arbiter.months.find((m) => m.month === '2026-08')).toMatchObject({ forms: 14, googleForms: null });
    const json = JSON.stringify(v);
    for (const id of leadIds) expect(json).not.toContain(id);
    expect(json).not.toMatch(/ads17-coh|gohighlevel/);
  });

  it('otro tenant, cliente sin autorizar o id malformado: error sin pistas', async () => {
    const { cohortView, CohortError } = await import('@/lib/ads/cohorts/data');
    await expect(cohortView(tid2, cid, null, NOW)).rejects.toThrow('Cliente no encontrado.');
    await expect(cohortView(tid, cidOther, null, NOW)).rejects.toThrow('Cliente no encontrado.');
    await expect(cohortView(tid, cidOff, null, NOW)).rejects.toBeInstanceOf(CohortError);
    await expect(cohortView(tid, cidOff, null, NOW)).rejects.toThrow(/no ha autorizado/);
    await expect(cohortView(tid, 'no-es-un-id', null, NOW)).rejects.toThrow('Cliente no encontrado.');
  });

  it('la importación se valida y no se guarda (rechazo por datos personales)', async () => {
    const { cohortView } = await import('@/lib/ads/cohorts/data');
    const before = await db.select({ id: clientLeads.id }).from(clientLeads).where(eq(clientLeads.tenantId, tid));
    const v = await cohortView(tid, cid, '2026-09;llamada;612345678', NOW);
    expect(v.importWarnings[0]).toMatch(/correos o teléfonos/);
    expect(v.arbiter.full.state).toBe('sin_importacion');
    const ok = await cohortView(tid, cid, simImportText(NOW), NOW);
    expect(ok.arbiter.declared).toEqual(['llamada', 'whatsapp']);
    expect(ok.arbiter.full.state).toBe('ok');
    const after = await db.select({ id: clientLeads.id }).from(clientLeads).where(eq(clientLeads.tenantId, tid));
    expect(after.length).toBe(before.length);
  });
});

describe('cohortes · fuente', () => {
  const dir = join(ROOT, 'lib', 'ads', 'cohorts');
  const src = (f: string) => readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n');
  it('acciones: «use server», cada export con permiso, solo lectura, sin exportar tipos ni internas', () => {
    const a = src('actions.ts');
    expect(a.startsWith("'use server';")).toBe(true);
    const blocks = a.split(/(?=export async function )/).slice(1);
    expect(blocks.map((b) => /export async function (\w+)/.exec(b)![1])).toEqual(['getCrmCohortsAction', 'previewCrmCohortImportAction', 'simulateCrmCohortsAction']);
    for (const b of blocks) expect(b).toMatch(/await requirePermission\('(view|edit)'\)/);
    expect(a).toMatch(/previewCrmCohortImportAction[\s\S]*?requirePermission\('edit'\)/);
    expect(a).not.toMatch(/^export (type|const|function|\{)/m);
    expect(a).not.toMatch(/\.insert\(|\.update\(|\.delete\(|revalidatePath|google-ads|fetch\(/);
  });
  it('lectura: server-only, por tenant en cada tabla y sin escrituras ni red', () => {
    const d = src('data.ts');
    expect(d.startsWith("import 'server-only';")).toBe(true);
    expect(d).toMatch(/eq\(clients\.tenantId, tenantId\)/);
    expect(d).toMatch(/eq\(adsLeadClients\.tenantId, tenantId\), eq\(adsLeadClients\.clientId, clientId\)/);
    expect(d).toMatch(/eq\(adsLeadLinks\.tenantId, tenantId\), eq\(adsLeadLinks\.clientId, clientId\)/);
    expect(d).toMatch(/eq\(clientLeads\.tenantId, tenantId\), eq\(clientLeads\.clientId, clientId\)/);
    expect(d).toMatch(/eq\(adsConversionActions\.tenantId, tenantId\)/);
    expect(d).toMatch(/eq\(adsDailyConversion\.tenantId, tenantId\)/);
    expect(d).not.toMatch(/\.insert\(|\.update\(|\.delete\(|fetch\(|google-ads|gclid|gbraid|wbraid|'use server'/);
  });
  it('reglas, simulador e índice: puros (sin base de datos) y sin importaciones relativas', () => {
    for (const f of ['rules.ts', 'sim.ts', 'index.ts']) {
      const s = src(f);
      expect(s).not.toMatch(/server-only|@\/lib\/db|drizzle|fetch\(/);
    }
    for (const f of readdirSync(dir)) expect(src(f)).not.toMatch(/from '\.\.?\//);
  });
});
