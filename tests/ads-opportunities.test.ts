// Módulo Google Ads · oportunidades del CRM (ADS-17-OPORT; T11, T31 y T32). Todo con datos SINTÉTICOS:
//  - Normalización de GoHighLevel sin datos personales; etapa actual frente a fecha real (exacta, cota, desconocida).
//  - Duplicados, cruce con el formulario y coincidencias ambiguas; T11 con censura; T31 por unidades; T32 reutilizando
//    closeRateTrend y sin afirmar una caída con el trimestre inmaduro.
//  - CSV anonimizado: rechaza columnas y celdas personales, fechas de orden ambiguo, años de dos cifras, fechas imposibles.
//  - Adaptador con una red falsa: host fijo y rutas de la lista; la búsqueda avanzada v3 es un POST de LECTURA (cuerpo
//    locationId, page, limit; page * limit <= 10000; sin «status: all»), el resto GET; embudo filtrado en local;
//    respuesta validada; sin permiso → «sin_permiso» sin pedir más; paginación por página, tope y truncado, 429;
//    aislamiento entre subcuentas; ni el token ni datos personales salen en el resultado.
//  - Con la base de datos real (cuentas de prueba que se borran): apagado por defecto, aislamiento por cuenta y cliente,
//    y no escribe nada.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientConnections, clientLeads, clients, tenants } from '@/lib/db/schema';
import { encrypt } from '@/lib/ai/encryption';
import {
  buildOpportunitySnapshot,
  businessLeadsByMonth,
  closeRateView,
  dedupeRecords,
  inferDateOrder,
  lagCurve,
  looksPersonal,
  matchSubmissions,
  normalizeGhlOpportunity,
  parseAmount,
  parseGhlPipelines,
  parseOpportunityCsv,
  qualifiedEvent,
  simulatedOpportunities,
  suggestStage,
  wonEvent,
  workRows,
  type OppRecord,
  type StageMap,
  type SubmissionRef
} from '@/lib/ads/opportunities';
import {
  buildSearchBody,
  GHL_HOST,
  GHL_MAX_PAGES,
  GHL_READ_PATHS,
  GHL_READ_ROUTES,
  GHL_SEARCH_WINDOW,
  OppSourceError,
  parseSearchResponse,
  readGhlOpportunities,
  type FetchLike
} from '@/lib/ads/opportunities/ghl';
import { loadOpportunitySnapshot, OPPORTUNITIES_ENABLED_BY_DEFAULT } from '@/lib/ads/opportunities/source';

const DAY = 86_400_000;
const NOW = new Date('2026-12-01T12:00:00.000Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const ROOT = path.resolve(__dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const rec = (p: Partial<OppRecord> & { key: string }): OppRecord => ({
  contactKey: null,
  pipelineId: null,
  stageId: null,
  stageLabel: null,
  status: 'abierta',
  createdAt: ago(100),
  stageEnteredAt: null,
  statusChangedAt: null,
  submissionRef: null,
  value: null,
  ...p
});

const MAP: StageMap = { 'st-n': 'nuevo', 'st-v': 'valido', 'st-q': 'cualificado', 'st-w': 'venta', 'st-x': 'no_valido' };

// Datos personales ficticios que NUNCA deben salir del adaptador.
const FAKE_NAME = 'Persona Ficticia Sintética';
const FAKE_EMAIL = 'ficticia@example.invalid';
const FAKE_PHONE = '+34 600 000 000';
const FAKE_TOKEN = 'pit-token-sintetico-no-real-123456';
const LOC = 'LocSintetica01';

function ghlOpp(i: number, extra: Record<string, unknown> = {}) {
  return {
    id: `ghl-opp-${i}`,
    name: `${FAKE_NAME} ${i}`,
    locationId: LOC,
    contactId: `ghl-contact-${i}`,
    contact: { id: `ghl-contact-${i}`, name: FAKE_NAME, email: FAKE_EMAIL, phone: FAKE_PHONE, tags: ['vip'] },
    pipelineId: 'pl-1',
    pipelineStageId: 'st-q',
    assignedTo: 'usuario-interno',
    status: 'open',
    source: `Formulario de ${FAKE_NAME}`,
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-11-30T10:00:00.000Z',
    lastStageChangeAt: '2026-10-05T10:00:00.000Z',
    lastStatusChangeAt: null,
    monetaryValue: 1200,
    customFields: [{ id: 'cf1', fieldValue: 'dato privado del cliente' }],
    ...extra
  };
}

// --- Normalización y fechas -------------------------------------------------------------------------------------------

describe('oportunidades: normalización de GoHighLevel', () => {
  it('se queda solo con lo necesario: sin nombre, contacto, asignado, fuente ni campos personalizados', () => {
    const n = normalizeGhlOpportunity(ghlOpp(1), LOC, NOW);
    expect(n.ok).toBe(true);
    if (!n.ok) return;
    expect(n.record).toMatchObject({ key: 'ghl-opp-1', contactKey: 'ghl-contact-1', stageId: 'st-q', status: 'abierta', value: 1200 });
    const json = JSON.stringify(n.record);
    for (const pii of [FAKE_NAME, FAKE_EMAIL, FAKE_PHONE, 'usuario-interno', 'dato privado', 'vip']) expect(json).not.toContain(pii);
    // updatedAt no se usa como fecha de nada.
    expect(json).not.toContain('2026-11-30');
  });

  it('descarta otra subcuenta, estados desconocidos y altas sin fecha; las fechas imposibles quedan sin fecha', () => {
    expect(normalizeGhlOpportunity(ghlOpp(1, { locationId: 'OtraSubcuenta99' }), LOC, NOW)).toEqual({ ok: false, why: 'otra_ubicacion' });
    expect(normalizeGhlOpportunity(ghlOpp(1, { status: 'raro' }), LOC, NOW)).toEqual({ ok: false, why: 'invalida' });
    expect(normalizeGhlOpportunity(ghlOpp(1, { createdAt: 'no es fecha' }), LOC, NOW)).toEqual({ ok: false, why: 'invalida' });
    expect(normalizeGhlOpportunity(null, LOC, NOW)).toEqual({ ok: false, why: 'invalida' });
    const before = normalizeGhlOpportunity(ghlOpp(1, { lastStageChangeAt: '2026-09-01T00:00:00.000Z' }), LOC, NOW);
    expect(before.ok && before.invalidDate).toBe(true);
    expect(before.ok && before.record.stageEnteredAt).toBeNull();
    const future = normalizeGhlOpportunity(ghlOpp(1, { lastStatusChangeAt: '2027-06-01T00:00:00.000Z', status: 'won' }), LOC, NOW);
    expect(future.ok && future.record.statusChangedAt).toBeNull();
    expect(normalizeGhlOpportunity(ghlOpp(1, { monetaryValue: -5 }), LOC, NOW)).toMatchObject({ ok: true, record: { value: null } });
  });

  it('etiquetas de etapas: con un embudo, el nombre; con varios, «embudo · etapa»', () => {
    const one = parseGhlPipelines({ pipelines: [{ id: 'p1', name: 'Ventas', stages: [{ id: 's1', name: 'Nuevo' }] }] });
    expect(one.stageLabels).toEqual({ s1: 'Nuevo' });
    const two = parseGhlPipelines({ pipelines: [{ id: 'p1', name: 'Ventas', stages: [{ id: 's1', name: 'Nuevo' }] }, { id: 'p2', name: 'Reformas', stages: [{ id: 's2', name: 'Nuevo' }] }] });
    expect(two.stageLabels).toEqual({ s1: 'Ventas · Nuevo', s2: 'Reformas · Nuevo' });
    expect(parseGhlPipelines('basura')).toEqual({ pipelines: [], stageLabels: {} });
  });

  it('sugiere etapas por el nombre sin confundir «no válido» con «válido» ni «perdido» con venta', () => {
    expect(suggestStage('No válido')).toBe('no_valido');
    expect(suggestStage('Válido')).toBe('valido');
    expect(suggestStage('Presupuesto enviado')).toBe('cualificado');
    expect(suggestStage('Ganado')).toBe('venta');
    expect(suggestStage('Cerrado perdido')).toBeNull();
    expect(suggestStage('Nuevo lead')).toBe('nuevo');
    expect(suggestStage(null)).toBeNull();
  });
});

describe('oportunidades: etapa actual frente a fecha real', () => {
  it('en la etapa de cualificado, la entrada es la fecha exacta', () => {
    const r = rec({ key: 'a', stageId: 'st-q', stageEnteredAt: ago(90) });
    expect(qualifiedEvent(r, MAP)).toEqual({ reached: true, at: ago(90), quality: 'exacta' });
    expect(wonEvent(r, MAP).reached).toBe(false);
  });

  it('si ya está en venta, la cualificación es una cota y la venta es exacta', () => {
    const r = rec({ key: 'b', stageId: 'st-w', stageEnteredAt: ago(60) });
    expect(qualifiedEvent(r, MAP)).toEqual({ reached: true, at: ago(60), quality: 'cota' });
    expect(wonEvent(r, MAP)).toEqual({ reached: true, at: ago(60), quality: 'exacta' });
  });

  it('ganada: la venta es el cambio de estado; sin esa fecha, desconocida (nunca updatedAt)', () => {
    const won = rec({ key: 'c', stageId: 'st-q', stageEnteredAt: ago(90), status: 'ganada', statusChangedAt: ago(50) });
    expect(wonEvent(won, MAP)).toEqual({ reached: true, at: ago(50), quality: 'exacta' });
    // Ganada pero todavía en la etapa de cualificado: la entrada en esa etapa sigue siendo la cualificación exacta.
    expect(qualifiedEvent(won, MAP).quality).toBe('exacta');
    expect(wonEvent(rec({ key: 'd', status: 'ganada' }), MAP)).toEqual({ reached: true, at: null, quality: 'desconocida' });
    // Ganada desde una etapa sin mapear: se cualificó antes de ganarse (cota).
    expect(qualifiedEvent(rec({ key: 'e', stageId: 'st-raro', status: 'ganada', statusChangedAt: ago(10) }), MAP)).toEqual({ reached: true, at: ago(10), quality: 'cota' });
  });

  it('con dos etapas mapeadas como cualificado, la fecha es solo una cota', () => {
    const map: StageMap = { ...MAP, 'st-q2': 'cualificado' };
    expect(qualifiedEvent(rec({ key: 'f', stageId: 'st-q2', stageEnteredAt: ago(30) }), map).quality).toBe('cota');
  });

  it('una etapa sin mapear no cuenta como cualificada; perdida tras cualificar sí cuenta como cualificada', () => {
    expect(qualifiedEvent(rec({ key: 'g', stageId: 'st-desconocida', stageEnteredAt: ago(5) }), MAP).reached).toBe(false);
    expect(qualifiedEvent(rec({ key: 'h', stageId: 'st-q', stageEnteredAt: ago(20), status: 'perdida', statusChangedAt: ago(10) }), MAP)).toEqual({ reached: true, at: ago(20), quality: 'exacta' });
  });
});

// --- Duplicados y cruce -----------------------------------------------------------------------------------------------

describe('oportunidades: duplicados y cruce con el formulario', () => {
  it('quita duplicados por id quedándose con la versión que cambió más tarde', () => {
    const { records, dropped } = dedupeRecords([rec({ key: 'x', stageEnteredAt: ago(50), stageId: 'st-v' }), rec({ key: 'x', stageEnteredAt: ago(20), stageId: 'st-q' }), rec({ key: 'y' })]);
    expect(dropped).toBe(1);
    expect(records.find((r) => r.key === 'x')?.stageId).toBe('st-q');
  });

  it('único, ambiguo por dos envíos, ambiguo por envío compartido, sin envío y sin cruzar', () => {
    const t = ago(40);
    const subs: SubmissionRef[] = [
      { ref: 's1', contactKey: 'c1', submittedAt: new Date(t.getTime() - 600_000) },
      { ref: 's2a', contactKey: 'c2', submittedAt: new Date(t.getTime() - 5 * DAY) },
      { ref: 's2b', contactKey: 'c2', submittedAt: new Date(t.getTime() - 60_000) },
      { ref: 's4', contactKey: 'c4', submittedAt: new Date(t.getTime() - 60_000) },
      // Un envío dos horas DESPUÉS del alta no explica la oportunidad.
      { ref: 's5', contactKey: 'c5', submittedAt: new Date(t.getTime() + 2 * 3_600_000) }
    ];
    const rs = [
      rec({ key: 'o1', contactKey: 'c1', createdAt: t }),
      rec({ key: 'o2', contactKey: 'c2', createdAt: t }),
      rec({ key: 'o3', contactKey: 'c3', createdAt: t }),
      rec({ key: 'o4a', contactKey: 'c4', createdAt: t }),
      rec({ key: 'o4b', contactKey: 'c4', createdAt: new Date(t.getTime() + 600_000) }),
      rec({ key: 'o5', contactKey: 'c5', createdAt: t }),
      rec({ key: 'o6', createdAt: t })
    ];
    const m = matchSubmissions(rs, subs);
    expect(m.get('o1')).toEqual({ match: 'envio', sub: subs[0] });
    expect(m.get('o2')?.match).toBe('ambigua');
    expect(m.get('o3')?.match).toBe('sin_envio');
    expect(m.get('o4a')?.match).toBe('ambigua');
    expect(m.get('o4b')?.match).toBe('ambigua');
    expect(m.get('o5')?.match).toBe('sin_envio');
    expect(m.get('o6')?.match).toBe('no_cruzado');
    // Sin lista de envíos, nada se cruza.
    expect(matchSubmissions(rs, null).get('o1')?.match).toBe('no_cruzado');
  });

  it('CSV: la referencia de envío repetida en dos filas tampoco se atribuye', () => {
    const m = matchSubmissions([rec({ key: 'r1', submissionRef: 'env-9' }), rec({ key: 'r2', submissionRef: 'env-9' }), rec({ key: 'r3', submissionRef: 'env-10' })], null);
    expect([m.get('r1')?.match, m.get('r2')?.match, m.get('r3')?.match]).toEqual(['ambigua', 'ambigua', 'envio']);
  });
});

// --- T11, T31, T32 ----------------------------------------------------------------------------------------------------

describe('oportunidades: T11 curva de cualificación con censura', () => {
  const rows = () => {
    const rs: OppRecord[] = [];
    for (let i = 0; i < 12; i++) rs.push(rec({ key: `q${i}`, createdAt: ago(100), stageId: 'st-q', stageEnteredAt: ago(97) }));
    for (let i = 0; i < 12; i++) rs.push(rec({ key: `n${i}`, createdAt: ago(100), stageId: 'st-v', stageEnteredAt: ago(99) }));
    // Leads de 5 días: todavía no cuentan en el horizonte de 7 días.
    for (let i = 0; i < 5; i++) rs.push(rec({ key: `y${i}`, createdAt: ago(5), stageId: 'st-v', stageEnteredAt: ago(4) }));
    // Alcanzó la venta sin fecha de etapa: fuera de la curva, contado aparte.
    rs.push(rec({ key: 'cota', createdAt: ago(100), stageId: 'st-w', stageEnteredAt: ago(80) }));
    return rs;
  };

  it('solo cuentan los leads con edad suficiente y las fechas exactas', () => {
    const c = lagCurve(workRows(rows(), null, MAP), NOW, 'cualificado', true);
    expect(c.exactEvents).toBe(12);
    expect(c.boundedEvents).toBe(1);
    const h7 = c.horizons.find((h) => h.days === 7)!;
    expect(h7).toEqual({ days: 7, mature: 24, reached: 12, rate: 0.5 });
    expect(c.horizons.find((h) => h.days === 90)?.mature).toBe(24);
    expect(c.medianDays).toBeCloseTo(3, 5);
    expect(c.waitDays).toBe(7);
    expect(c.enough).toBe(true);
    const cohortMonths = c.cohorts.map((k) => k.month);
    expect(cohortMonths).toContain('2026-08');
    expect(c.cohorts.find((k) => k.month === '2026-11')?.mature).toBe(false);
  });

  it('sin mapa de etapas o con pocos casos, no da la curva por buena y dice por qué', () => {
    const noMap = lagCurve(workRows(rows(), null, {}), NOW, 'cualificado', false);
    expect(noMap.enough).toBe(false);
    expect(noMap.reason).toMatch(/cualificado/);
    const few = lagCurve(workRows(rows().slice(0, 5), null, MAP), NOW, 'cualificado', true);
    expect(few.enough).toBe(false);
    expect(few.reason).toMatch(/al menos 10/);
  });
});

describe('oportunidades: T31 leads del negocio y T32 tasa de cierre', () => {
  it('T31 cuenta unidades de lead por mes separando formulario, sin formulario, ambiguas y sin cruzar', () => {
    const t = new Date('2026-06-15T10:00:00.000Z');
    const subs: SubmissionRef[] = [
      { ref: 's1', contactKey: 'c1', submittedAt: new Date(t.getTime() - 60_000) },
      { ref: 's2a', contactKey: 'c2', submittedAt: new Date(t.getTime() - DAY) },
      { ref: 's2b', contactKey: 'c2', submittedAt: new Date(t.getTime() - 60_000) }
    ];
    const rs = [rec({ key: 'a', contactKey: 'c1', createdAt: t }), rec({ key: 'b', contactKey: 'c2', createdAt: t }), rec({ key: 'c', contactKey: 'c3', createdAt: t }), rec({ key: 'd', createdAt: t })];
    expect(businessLeadsByMonth(workRows(rs, subs, MAP))).toEqual([{ month: '2026-06', total: 4, fromForm: 1, withoutForm: 1, ambiguous: 1, notCrossed: 1 }]);
  });

  const quarterRows = (lagPrev: number) => {
    const rs: OppRecord[] = [];
    for (let i = 0; i < 10; i++) rs.push(rec({ key: `pv${i}`, createdAt: ago(150), stageId: 'st-v', stageEnteredAt: ago(149) }));
    for (let i = 0; i < 10; i++) rs.push(rec({ key: `pw${i}`, createdAt: ago(150), stageId: 'st-w', stageEnteredAt: ago(150 - lagPrev), status: 'ganada', statusChangedAt: ago(150 - lagPrev) }));
    for (let i = 0; i < 17; i++) rs.push(rec({ key: `cv${i}`, createdAt: ago(40), stageId: 'st-v', stageEnteredAt: ago(39) }));
    for (let i = 0; i < 3; i++) rs.push(rec({ key: `cw${i}`, createdAt: ago(40), stageId: 'st-w', stageEnteredAt: ago(35), status: 'ganada', statusChangedAt: ago(35) }));
    return workRows(rs, null, MAP);
  };

  it('T32 reutiliza closeRateTrend y afirma la caída solo si el trimestre actual ha madurado', () => {
    const rows = quarterRows(5);
    const saleLag = lagCurve(rows, NOW, 'venta', true);
    const v = closeRateView(rows, NOW, saleLag, true);
    expect(v.cohort.current).toEqual({ valid: 20, sales: 3, rate: 0.15 });
    expect(v.cohort.previous).toEqual({ valid: 20, sales: 10, rate: 0.5 });
    expect(v.drop).toBe(true);
    expect(v.currentImmature).toBe(false);
    expect(v.dropTrusted).toBe(true);
    expect(v.salesByDate).toEqual({ current: 3, previous: 10, unknownDate: 0 });
  });

  it('T32 con ventas que tardan más de 45 días: caída posible, pero no afirmada', () => {
    const rows = quarterRows(60);
    const v = closeRateView(rows, NOW, lagCurve(rows, NOW, 'venta', true), true);
    expect(v.drop).toBe(true);
    expect(v.currentImmature).toBe(true);
    expect(v.dropTrusted).toBe(false);
  });

  it('T32 sin mapa de etapas no calcula tasa (no sabe qué es válido)', () => {
    const rows = quarterRows(5);
    const v = closeRateView(rows, NOW, lagCurve(rows, NOW, 'venta', false), false);
    expect(v.enough).toBe(false);
    expect(v.drop).toBe(false);
    expect(v.reason).toMatch(/válido/);
  });
});

// --- Instantánea pública ----------------------------------------------------------------------------------------------

describe('oportunidades: instantánea para la pantalla', () => {
  const sim = simulatedOpportunities(NOW);
  const snap = buildOpportunitySnapshot({ source: 'simulado', records: sim.records, submissions: sim.submissions, stageMap: sim.stageMap, stageLabels: sim.stageLabels, now: NOW });

  it('los datos simulados son deterministas e incluyen los casos difíciles', () => {
    expect(JSON.stringify(simulatedOpportunities(NOW))).toBe(JSON.stringify(sim));
    expect(snap.totals.duplicatesDropped).toBeGreaterThan(0);
    expect(snap.totals.ambiguous).toBeGreaterThan(0);
    expect(snap.totals.withoutSubmission).toBeGreaterThan(0);
    expect(snap.totals.matched).toBeGreaterThan(0);
    expect(snap.qualificationLag?.exactEvents).toBeGreaterThan(10);
    expect(snap.saleLag?.unknownEvents ?? 0).toBeGreaterThanOrEqual(0);
    expect(snap.businessLeads.length).toBeGreaterThanOrEqual(12);
    expect(snap.stages.map((s) => s.mappedTo).sort()).toEqual(['cualificado', 'no_valido', 'nuevo', 'valido', 'venta']);
  });

  it('no lleva identificadores externos ni del contacto y se serializa sin pérdidas', () => {
    const json = JSON.stringify(snap);
    expect(json).not.toMatch(/sim-o-|sim-c-|sim-s-|contactKey|submissionRef|"key"/);
    expect(JSON.parse(json)).toEqual(snap);
    expect(snap.rows[0].ref).toBe('O1');
    expect(snap.rows.length).toBeLessThanOrEqual(500);
    for (const r of snap.rows) expect(Object.keys(r).sort()).toEqual(['cohortMonth', 'leadDate', 'leadDateFrom', 'match', 'qualifiedAt', 'ref', 'stage', 'stageLabel', 'stageSince', 'status', 'value', 'wonAt']);
  });

  it('sin mapa de etapas lo avisa, y las etapas solo se sugieren (no cuentan)', () => {
    const s = buildOpportunitySnapshot({ source: 'simulado', records: sim.records, submissions: sim.submissions, stageMap: {}, stageLabels: sim.stageLabels, now: NOW });
    expect(s.warnings.join(' ')).toMatch(/no están mapeadas/);
    expect(s.stages.every((x) => x.mappedTo === null)).toBe(true);
    expect(s.stages.find((x) => x.stageId === 'sim-st-cualificado')?.suggested).toBe('cualificado');
    expect(s.qualificationLag?.enough).toBe(false);
    // Un mapa con una etapa inventada no cuenta como mapeado.
    const bad = buildOpportunitySnapshot({ source: 'simulado', records: sim.records, submissions: null, stageMap: { 'sim-st-cualificado': 'inventada' as never }, stageLabels: sim.stageLabels, now: NOW });
    expect(bad.stages.find((x) => x.stageId === 'sim-st-cualificado')?.mappedTo).toBeNull();
  });
});

// --- CSV anonimizado --------------------------------------------------------------------------------------------------

describe('oportunidades: CSV anonimizado', () => {
  it('lee «;», coma decimal, comillas, alias en inglés e ISO; avisa de columnas ignoradas', () => {
    const csv = ['ref;Created_At;Etapa;Status;fecha_estado;envio;valor;Origen', 'R-1;2026-09-10;"Cualificado; con visita";won;2026-10-01;env-1;1.234,50;web', 'R-2;2026-09-11T09:30;Nuevo;;;;;'].join('\n');
    const r = parseOpportunityCsv(csv, { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.records).toHaveLength(2);
    expect(r.records[0]).toMatchObject({ key: 'R-1', stageLabel: 'Cualificado; con visita', status: 'ganada', submissionRef: 'env-1', value: 1234.5 });
    expect(r.records[0].statusChangedAt?.toISOString()).toBe('2026-10-01T12:00:00.000Z');
    expect(r.records[1]).toMatchObject({ status: 'abierta', submissionRef: null });
    expect(r.records[1].createdAt.toISOString()).toBe('2026-09-11T09:30:00.000Z');
    expect(r.warnings.join(' ')).toMatch(/ignoradas: origen/);
  });

  it('rechaza el archivo con una columna de datos personales, sin repetir su contenido', () => {
    for (const h of ['email', 'Teléfono', 'Nombre del cliente', 'contact_id', 'first_name']) {
      const r = parseOpportunityCsv(`ref,alta,${h}\nR-1,2026-09-10,${FAKE_EMAIL}`, { now: NOW });
      expect(r.ok, h).toBe(false);
      if (!r.ok) {
        expect(r.error).toMatch(/datos personales/);
        expect(r.error).not.toContain(FAKE_EMAIL);
      }
    }
  });

  it('rechaza filas con correo o teléfono en celdas de texto o como referencia', () => {
    const csv = ['ref,alta,etapa,notas', `R-1,2026-09-10,Llamar al ${FAKE_PHONE},`, 'R-2,2026-09-10,Nuevo,', '600123456,2026-09-10,Nuevo,', `R-4,2026-09-10,Nuevo,${FAKE_EMAIL}`, 'R-5,2026-09-10,Nuevo,'].join('\n');
    const r = parseOpportunityCsv(csv, { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.records.map((x) => x.key)).toEqual(['R-2', 'R-5']);
    expect(r.rejected.map((x) => x.line)).toEqual([2, 4, 5]);
    expect(JSON.stringify(r)).not.toMatch(/600 000 000|600123456|example\.invalid/);
    expect(looksPersonal('OPP-2026-000123', false)).toBe(false);
    expect(looksPersonal('Presupuesto 2026', true)).toBe(false);
  });

  it('fechas con barras: deduce el orden si el archivo lo prueba; si no, exige que se indique', () => {
    expect(inferDateOrder(['25/03/2026', '04/05/2026'])).toBe('dmy');
    expect(inferDateOrder(['03/25/2026'])).toBe('mdy');
    expect(inferDateOrder(['04/05/2026'])).toBe('ambiguo');
    expect(inferDateOrder(['25/03/2026', '03/25/2026'])).toBe('contradictorio');
    const amb = 'ref,alta\nR-1,04/05/2026';
    const noOrder = parseOpportunityCsv(amb, { now: NOW });
    expect(noOrder.ok).toBe(false);
    const dmy = parseOpportunityCsv(amb, { now: NOW, dateOrder: 'dmy' });
    expect(dmy.ok && dmy.records[0].createdAt.toISOString()).toBe('2026-05-04T12:00:00.000Z');
    const contra = parseOpportunityCsv('ref,alta\nR-1,25/03/2026', { now: NOW, dateOrder: 'mdy' });
    expect(contra.ok).toBe(false);
    expect(parseOpportunityCsv('ref,alta\nR-1,25/03/2026\nR-2,03/25/2026', { now: NOW }).ok).toBe(false);
  });

  it('descarta filas con fecha imposible, año de dos cifras, futuro lejano, estado raro o referencia repetida', () => {
    const csv = ['ref,alta,estado,fecha_etapa', 'R-1,2026-02-31,,', 'R-2,10/03/26,,', 'R-3,2030-01-01,,', 'R-4,2026-09-10,dudosa,', 'R-5,2026-09-10,abierta,2026-08-01', 'R-5,2026-09-11,abierta,', 'R-6,31/02/2026,,'].join('\n');
    const r = parseOpportunityCsv(csv, { now: NOW, dateOrder: 'dmy' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.records.map((x) => x.key)).toEqual(['R-5']);
    // La fecha de etapa anterior al alta no es fiable: sin fecha y con aviso.
    expect(r.records[0].stageEnteredAt).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/no eran fiables/);
    expect(r.rejected.map((x) => x.line)).toEqual([2, 3, 4, 5, 7, 8]);
  });

  it('rechaza archivos vacíos, sin columnas obligatorias o con una columna repetida; lee importes', () => {
    expect(parseOpportunityCsv('', { now: NOW }).ok).toBe(false);
    expect(parseOpportunityCsv('ref,etapa\nR-1,Nuevo', { now: NOW }).ok).toBe(false);
    expect(parseOpportunityCsv('ref,alta,id\nR-1,2026-09-10,X', { now: NOW }).ok).toBe(false);
    expect([parseAmount('1.234,56'), parseAmount('1,234.56'), parseAmount('990'), parseAmount('-5'), parseAmount('abc'), parseAmount('12,5 €')]).toEqual([1234.56, 1234.56, 990, null, null, 12.5]);
  });

  it('un CSV completo produce una instantánea sin las referencias del archivo', () => {
    const csv = ['ref,alta,etapa,estado,fecha_etapa,fecha_estado', 'secreta-ref-1,2026-09-10,Cualificado,abierta,2026-09-12,', 'secreta-ref-2,2026-09-10,Ganado,ganada,2026-09-20,2026-09-20'].join('\n');
    const r = parseOpportunityCsv(csv, { now: NOW });
    if (!r.ok) throw new Error(r.error);
    const s = buildOpportunitySnapshot({ source: 'csv', records: r.records, submissions: null, stageMap: { cualificado: 'cualificado', ganado: 'venta' }, stageLabels: r.stageLabels, now: NOW });
    expect(JSON.stringify(s)).not.toContain('secreta-ref');
    expect(s.rows.find((x) => x.status === 'ganada')?.wonAt).toEqual({ date: '2026-09-20', quality: 'exacta' });
    expect(s.rows.find((x) => x.status === 'abierta')?.qualifiedAt).toEqual({ date: '2026-09-12', quality: 'exacta' });
  });
});

// --- Adaptador con una red falsa --------------------------------------------------------------------------------------

type Call = { url: URL; method: string; auth: string | undefined; version: string | undefined; body: Record<string, unknown> | null };
function fakeNet(handle: (u: URL, n: number, body: Record<string, unknown> | null) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  const fetcher: FetchLike = async (url, init) => {
    const u = new URL(url);
    const body = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    calls.push({ url: u, method: init.method, auth: init.headers.Authorization, version: init.headers.Version, body });
    const r = handle(u, calls.length, body);
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.body ?? {} };
  };
  return { calls, fetcher };
}
const PIPELINES = { pipelines: [{ id: 'pl-1', name: 'Ventas', stages: [{ id: 'st-q', name: 'Cualificado' }, { id: 'st-w', name: 'Ganado' }] }] };
const SUBMISSIONS = { submissions: [{ id: 'ghl-sub-1', contactId: 'ghl-contact-1', createdAt: '2026-10-01T09:50:00.000Z', name: FAKE_NAME, email: FAKE_EMAIL, phone: FAKE_PHONE, others: {} }], meta: { nextPage: null } };
// Respuesta sintética de la búsqueda avanzada v3: lista y total.
const page = (from: number, n: number, total: number | null = null) => ({ opportunities: Array.from({ length: n }, (_, i) => ghlOpp(from + i)), ...(total == null ? {} : { total }) });
const searchPage = (b: Record<string, unknown> | null) => Number(b?.page ?? 0);
const opts = { since: ago(400), now: NOW };

describe('oportunidades: adaptador de GoHighLevel (solo lectura)', () => {
  it('búsqueda avanzada v3 por POST de lectura; el resto GET; host fijo, sin token ni datos personales en el resultado', async () => {
    const net = fakeNet((u, _n, b) => {
      if (u.pathname === '/opportunities/pipelines') return { status: 200, body: PIPELINES };
      if (u.pathname === '/forms/submissions') return { status: 200, body: SUBMISSIONS };
      return { status: 200, body: searchPage(b) === 1 ? page(0, 100, 130) : page(100, 30, 130) };
    });
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, opts, { fetcher: net.fetcher, sleep: async () => {} });
    expect(r.records).toHaveLength(130);
    expect(r.truncated).toBe(false);
    for (const c of net.calls) {
      expect(c.method).toBe(GHL_READ_ROUTES[c.url.pathname as keyof typeof GHL_READ_ROUTES].method);
      expect(`${c.url.protocol}//${c.url.host}`).toBe(GHL_HOST);
      expect((GHL_READ_PATHS as readonly string[]).includes(c.url.pathname)).toBe(true);
      expect(c.auth).toBe(`Bearer ${FAKE_TOKEN}`);
      if (c.method === 'POST') expect(c.url.pathname).toBe('/opportunities/search');
      else expect(c.body).toBeNull();
    }
    const search = net.calls.filter((c) => c.url.pathname === '/opportunities/search');
    expect(search).toHaveLength(2);
    expect(search.every((c) => c.method === 'POST' && c.version === 'v3' && c.url.search === '')).toBe(true);
    expect(search[0].body).toEqual({ locationId: LOC, page: 1, limit: 100 });
    expect(search[1].body).toEqual({ locationId: LOC, page: 2, limit: 100 });
    // Sin «status: all» ni filtros que no estén verificados.
    for (const c of search) expect(Object.keys(c.body ?? {}).sort()).toEqual(['limit', 'locationId', 'page']);
    expect(net.calls.filter((c) => c.method === 'GET').every((c) => c.version === '2021-07-28')).toBe(true);
    expect(r.submissions).toEqual([{ ref: 'ghl-sub-1', contactKey: 'ghl-contact-1', submittedAt: new Date('2026-10-01T09:50:00.000Z') }]);
    const snap = buildOpportunitySnapshot({ source: 'ghl', records: r.records, submissions: r.submissions, stageMap: { 'st-q': 'cualificado' }, stageLabels: r.stageLabels, now: NOW });
    expect(snap.totals.matched).toBe(1);
    const json = JSON.stringify(snap);
    for (const s of [FAKE_TOKEN, FAKE_NAME, FAKE_EMAIL, FAKE_PHONE, LOC, 'ghl-opp-', 'ghl-contact-', 'ghl-sub-']) expect(json).not.toContain(s);
    expect(JSON.stringify(r)).not.toContain(FAKE_TOKEN);
  });

  it('sin el permiso de oportunidades: «sin_permiso», explica qué falta y no repite el token', async () => {
    const net = fakeNet(() => ({ status: 403, body: { message: `token ${FAKE_TOKEN} sin scope` } }));
    const err = await readGhlOpportunities(FAKE_TOKEN, LOC, opts, { fetcher: net.fetcher }).catch((e) => e);
    expect(err).toBeInstanceOf(OppSourceError);
    expect(err.code).toBe('sin_permiso');
    expect(err.message).toMatch(/opportunities\.readonly/);
    expect(err.message).toMatch(/No se pide solo/);
    expect(err.message).not.toContain(FAKE_TOKEN);
    expect(net.calls).toHaveLength(1);
  });

  it('si solo fallan los formularios, las oportunidades llegan sin cruzar y con aviso', async () => {
    const net = fakeNet((u) => (u.pathname === '/forms/submissions' ? { status: 403 } : u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page(0, 3, null) }));
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, opts, { fetcher: net.fetcher });
    expect(r.records).toHaveLength(3);
    expect(r.submissions).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/sin cruzar/);
    // Y sin pedir el cruce, ni se llama a formularios.
    const net2 = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page(0, 3, null) }));
    await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: net2.fetcher });
    expect(net2.calls.some((c) => c.url.pathname === '/forms/submissions')).toBe(false);
  });

  it('para en el límite de páginas (truncado, con aviso del total) y ante una página repetida; descarta otra subcuenta', async () => {
    const capped = fakeNet((u, _n, b) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page((searchPage(b) - 1) * 100, 100, 5000) }));
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: capped.fetcher, maxPages: 2 });
    expect(r.truncated).toBe(true);
    expect(r.records).toHaveLength(200);
    expect(r.warnings.join(' ')).toMatch(/5000 oportunidades y se leyeron 200/);
    // Si la API ignorase la página y devolviera siempre lo mismo, se para en el tope y los duplicados se quitan después.
    const loop = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page(0, 100) }));
    const r2 = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: loop.fetcher, maxPages: 3 });
    expect(loop.calls.filter((c) => c.url.pathname === '/opportunities/search')).toHaveLength(3);
    expect(r2.truncated).toBe(true);
    expect(dedupeRecords(r2.records).records).toHaveLength(100);
    const other = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: { opportunities: [ghlOpp(1), ghlOpp(2, { locationId: 'OtraSubcuenta99' })], total: 2 } }));
    const r3 = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: other.fetcher });
    expect(r3.records).toHaveLength(1);
    expect(r3.droppedOtherLocation).toBe(1);
  });

  it('nunca pide más allá de page * limit = 10000, aunque se pidan más páginas', async () => {
    expect(GHL_SEARCH_WINDOW).toBe(10_000);
    expect(GHL_MAX_PAGES * 100).toBeLessThanOrEqual(GHL_SEARCH_WINDOW);
    const net = fakeNet((u, _n, b) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page((searchPage(b) - 1) * 100, 100) }));
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: net.fetcher, maxPages: 500 });
    const search = net.calls.filter((c) => c.url.pathname === '/opportunities/search');
    expect(search.length).toBeLessThanOrEqual(GHL_MAX_PAGES);
    for (const c of search) expect(Number(c.body?.page) * Number(c.body?.limit)).toBeLessThanOrEqual(GHL_SEARCH_WINDOW);
    expect(r.truncated).toBe(true);
    // El cuerpo se valida antes de salir: sin subcuenta, página 0, límite excesivo o fuera de la ventana, no hay llamada.
    expect(() => buildSearchBody('', 1, 100)).toThrow(OppSourceError);
    expect(() => buildSearchBody(LOC, 0, 100)).toThrow(OppSourceError);
    expect(() => buildSearchBody(LOC, 1, 101)).toThrow(OppSourceError);
    expect(() => buildSearchBody(LOC, 101, 100)).toThrow(/10\.000/);
    expect(buildSearchBody(LOC, 100, 100)).toEqual({ locationId: LOC, page: 100, limit: 100 });
  });

  it('la última página incompleta o el total alcanzado terminan la lectura sin marcar truncado', async () => {
    const exact = fakeNet((u, _n, b) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page((searchPage(b) - 1) * 100, 100, 200) }));
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: exact.fetcher });
    expect(exact.calls.filter((c) => c.url.pathname === '/opportunities/search')).toHaveLength(2);
    expect(r.truncated).toBe(false);
    expect(r.warnings).toEqual([]);
    const meta = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: { opportunities: [ghlOpp(1)], meta: { total: 1 } } }));
    const r2 = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: meta.fetcher });
    expect(r2.records).toHaveLength(1);
    expect(r2.truncated).toBe(false);
  });

  it('regresión ADS-17-CURSOR: una página corta con un total mayor no trunca en silencio, aborta sin datos parciales', async () => {
    const short = fakeNet((u, _n, b) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: searchPage(b) === 1 ? page(0, 100, 300) : page(100, 50, 300) }));
    const err = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: short.fetcher }).catch((e) => e);
    expect(err).toBeInstanceOf(OppSourceError);
    expect(err.code).toBe('error');
    expect(err.message).toMatch(/incompleta o incoherente/);
    for (const s of [FAKE_TOKEN, LOC, 'ghl-opp-']) expect(err.message).not.toContain(s);
    // No sigue pidiendo páginas tras detectar el hueco.
    expect(short.calls.filter((c) => c.url.pathname === '/opportunities/search')).toHaveLength(2);
    // También en la primera página (total en meta) y aunque el total cambie entre páginas: vale el último anunciado.
    const first = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: { opportunities: [ghlOpp(1)], meta: { total: 9 } } }));
    await expect(readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: first.fetcher })).rejects.toBeInstanceOf(OppSourceError);
    const grew = fakeNet((u, _n, b) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: searchPage(b) === 1 ? page(0, 100, 150) : page(100, 10, 400) }));
    await expect(readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: grew.fetcher })).rejects.toBeInstanceOf(OppSourceError);
  });

  it('regresión ADS-17-CURSOR: una página con más de lo pedido es incoherente; una corta sin total o que alcanza el total vale', async () => {
    const over = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page(0, 101, 101) }));
    const err = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: over.fetcher }).catch((e) => e);
    expect(err).toBeInstanceOf(OppSourceError);
    expect(err.code).toBe('error');
    const noTotal = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page(0, 40, null) }));
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: noTotal.fetcher });
    expect([r.records.length, r.truncated]).toEqual([40, false]);
    // La API entrega más de lo que anuncia: no se pierde nada ni se aborta (los duplicados se quitan después).
    const more = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page(0, 5, 3) }));
    expect((await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: more.fetcher })).records).toHaveLength(5);
    // Las oportunidades de otra subcuenta cuentan como recibidas (no provocan un falso «incompleto»), pero no pasan.
    const mixed = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: { opportunities: [ghlOpp(1), ghlOpp(2, { locationId: 'OtraSubcuenta99' })], total: 2 } }));
    const rm = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: mixed.fetcher });
    expect([rm.records.length, rm.droppedOtherLocation]).toEqual([1, 1]);
  });

  it('regresión ADS-17-CURSOR: formularios con respuesta 200 inesperada o incoherente quedan sin cruzar, no «sin envíos»', async () => {
    const sub = (n: number) => ({ id: `ghl-sub-${n}`, contactId: `ghl-contact-${n}`, createdAt: '2026-10-01T09:50:00.000Z', email: FAKE_EMAIL, others: {} });
    const bads: ((p: number) => unknown)[] = [
      () => ({ data: [] }),
      () => ({ submissions: 'x', meta: { nextPage: null } }),
      () => [],
      // Página vacía que dice que hay más.
      () => ({ submissions: [], meta: { nextPage: 2 } }),
      // Página siguiente que no avanza.
      (p) => ({ submissions: [sub(p)], meta: { nextPage: p } }),
      // nextPage no numérico.
      () => ({ submissions: [sub(1)], meta: { nextPage: 'abc' } }),
      // Dice que no hay más pero no alcanza su total.
      () => ({ submissions: [sub(1)], meta: { nextPage: null, total: 40 } }),
      // Más envíos de los pedidos.
      () => ({ submissions: Array.from({ length: 101 }, (_, i) => sub(i)), meta: { nextPage: null } })
    ];
    for (const bad of bads) {
      const net = fakeNet((u) => {
        if (u.pathname === '/opportunities/pipelines') return { status: 200, body: PIPELINES };
        if (u.pathname === '/forms/submissions') return { status: 200, body: bad(Number(u.searchParams.get('page'))) };
        return { status: 200, body: page(0, 3, 3) };
      });
      const r = await readGhlOpportunities(FAKE_TOKEN, LOC, opts, { fetcher: net.fetcher, maxPages: 5 });
      expect(r.records, String(bad)).toHaveLength(3);
      expect(r.submissions, String(bad)).toBeNull();
      expect(r.warnings.join(' ')).toMatch(/sin cruzar/);
      expect(JSON.stringify(r)).not.toContain(FAKE_EMAIL);
      expect(net.calls.filter((c) => c.url.pathname === '/forms/submissions').length).toBeLessThanOrEqual(5);
    }
    // Paginación de formularios coherente en dos páginas: se leen las dos.
    const ok = fakeNet((u) => {
      if (u.pathname === '/opportunities/pipelines') return { status: 200, body: PIPELINES };
      if (u.pathname === '/forms/submissions') return { status: 200, body: u.searchParams.get('page') === '1' ? { submissions: [sub(1)], meta: { nextPage: 2 } } : { submissions: [sub(2)], meta: { nextPage: null } } };
      return { status: 200, body: page(0, 3, 3) };
    });
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, opts, { fetcher: ok.fetcher });
    expect(r.submissions?.map((s) => s.ref)).toEqual(['ghl-sub-1', 'ghl-sub-2']);
    expect(ok.calls.filter((c) => c.url.pathname === '/forms/submissions').map((c) => c.method)).toEqual(['GET', 'GET']);
  });

  it('el embudo se filtra en local: no se envía y solo pasan las del embudo pedido', async () => {
    const net = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: { opportunities: [ghlOpp(1), ghlOpp(2, { pipelineId: 'pl-otro' }), ghlOpp(3)], total: 3 } }));
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, pipelineId: 'pl-1', crossWithForms: false }, { fetcher: net.fetcher });
    expect(r.records.map((x) => x.key)).toEqual(['ghl-opp-1', 'ghl-opp-3']);
    const search = net.calls.find((c) => c.url.pathname === '/opportunities/search');
    expect(JSON.stringify(search?.body)).not.toMatch(/pipeline/i);
    // Sin embudo pedido, pasan todos los de la subcuenta.
    const all = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: net.fetcher });
    expect(all.records).toHaveLength(3);
  });

  it('valida la respuesta: sin lista de oportunidades es un error genérico, no un vacío', async () => {
    for (const bad of [null, 'texto', [], { opportunities: 'no' }, { data: [] }, { message: `token ${FAKE_TOKEN} ${FAKE_EMAIL}` }]) {
      const net = fakeNet((u) => (u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: bad }));
      const err = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: net.fetcher }).catch((e) => e);
      expect(err, JSON.stringify(bad)).toBeInstanceOf(OppSourceError);
      expect(err.code).toBe('error');
      expect(err.message).toBe('GoHighLevel devolvió una respuesta inesperada.');
    }
    expect(parseSearchResponse({ opportunities: [], total: -3 })).toEqual({ list: [], total: null });
    expect(parseSearchResponse({ opportunities: [], meta: { total: 7 } })).toEqual({ list: [], total: 7 });
    expect(parseSearchResponse({ opportunities: [], total: '7' })).toEqual({ list: [], total: null });
    const unreadable: FetchLike = async (url) => ({ status: 200, ok: true, json: async () => (new URL(url).pathname === '/opportunities/pipelines' ? PIPELINES : Promise.reject(new Error(FAKE_TOKEN))) });
    const err = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: unreadable }).catch((e) => e);
    expect(err.message).toBe('GoHighLevel devolvió una respuesta ilegible.');
  });

  it('aislamiento: cada lectura usa solo su token y su subcuenta, aunque se lancen a la vez', async () => {
    const LOC_B = 'LocSinteticaB2';
    const TOKEN_B = 'pit-token-sintetico-b-654321';
    const net = fakeNet((u, _n, b) => {
      if (u.pathname === '/opportunities/pipelines') return { status: 200, body: PIPELINES };
      // La red falsa mezcla ambas subcuentas en la respuesta: el adaptador debe quedarse solo con la suya.
      const loc = String(b?.locationId);
      return { status: 200, body: { opportunities: [ghlOpp(1, { locationId: loc }), ghlOpp(2, { locationId: loc === LOC ? LOC_B : LOC })], total: 2 } };
    });
    const [a, bRead] = await Promise.all([
      readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: net.fetcher }),
      readGhlOpportunities(TOKEN_B, LOC_B, { ...opts, crossWithForms: false }, { fetcher: net.fetcher })
    ]);
    expect([a.records.length, a.droppedOtherLocation, bRead.records.length, bRead.droppedOtherLocation]).toEqual([1, 1, 1, 1]);
    for (const c of net.calls) {
      const loc = c.body ? c.body.locationId : c.url.searchParams.get('locationId');
      expect(c.auth).toBe(`Bearer ${loc === LOC ? FAKE_TOKEN : TOKEN_B}`);
    }
    expect(JSON.stringify(a)).not.toContain(TOKEN_B);
    expect(JSON.stringify(bRead)).not.toContain(FAKE_TOKEN);
  });

  it('ante un 429 espera y reintenta; un 500 da un error genérico sin cuerpo', async () => {
    const waits: number[] = [];
    const net = fakeNet((u, i) => (i === 1 ? { status: 429 } : u.pathname === '/opportunities/pipelines' ? { status: 200, body: PIPELINES } : { status: 200, body: page(0, 1, null) }));
    const r = await readGhlOpportunities(FAKE_TOKEN, LOC, { ...opts, crossWithForms: false }, { fetcher: net.fetcher, sleep: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([11_000]);
    expect(r.records).toHaveLength(1);
    const boom = fakeNet(() => ({ status: 500, body: { detail: FAKE_EMAIL } }));
    const err = await readGhlOpportunities(FAKE_TOKEN, LOC, opts, { fetcher: boom.fetcher }).catch((e) => e);
    expect(err.code).toBe('error');
    expect(err.message).toBe('GoHighLevel respondió 500.');
    const down = await readGhlOpportunities(FAKE_TOKEN, LOC, opts, { fetcher: async () => Promise.reject(new Error(`ECONNRESET ${FAKE_TOKEN}`)) }).catch((e) => e);
    expect(down.message).toBe('No se pudo hablar con GoHighLevel.');
  });
});

// --- Barreras sobre el código ------------------------------------------------------------------------------------------

describe('oportunidades: barreras sobre el código', () => {
  const dir = 'lib/ads/opportunities';
  const files = fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.ts'));

  it('un único fetch; el único POST es la búsqueda de lectura; ninguna escritura en la base de datos ni tareas programadas', () => {
    const ghl = read(`${dir}/ghl.ts`);
    expect([...ghl.matchAll(/(?<![\w.])fetch\(/g)]).toHaveLength(1);
    expect(ghl).not.toMatch(/['"](PUT|PATCH|DELETE)['"]/);
    // El método sale de la tabla de rutas: un solo POST escrito, y es el de /opportunities/search.
    expect([...ghl.matchAll(/method:\s*['"]POST['"]/g)]).toHaveLength(1);
    expect(ghl).toMatch(/'\/opportunities\/search':\s*\{\s*method:\s*'POST'/);
    expect(Object.entries(GHL_READ_ROUTES).filter(([, r]) => r.method === 'POST').map(([p]) => p)).toEqual(['/opportunities/search']);
    expect(Object.keys(GHL_READ_ROUTES).sort()).toEqual([...GHL_READ_PATHS].sort());
    // Nada de la búsqueda obsoleta ni de «status: all».
    expect(ghl).not.toMatch(/startAfterId|status:\s*'all'|location_id/);
    for (const f of files) {
      const src = read(`${dir}/${f}`);
      expect(src, f).not.toMatch(/\.(insert|update|delete)\(|ensureSchedule|registerJobKind|registerProcess|encrypt\(/);
      expect(src, f).not.toMatch(/from\s+['"]\./);
    }
  });

  it('el índice es seguro para la pantalla: no exporta el adaptador ni el acceso a la base de datos', () => {
    const idx = read(`${dir}/index.ts`);
    expect(idx).not.toMatch(/opportunities\/(ghl|source)['"]/);
    for (const f of ['contract.ts', 'rules.ts', 'csv.ts', 'fixtures.ts']) expect(read(`${dir}/${f}`), f).not.toMatch(/server-only|@\/lib\/db|encryption/);
    for (const f of ['ghl.ts', 'source.ts']) expect(read(`${dir}/${f}`).startsWith("import 'server-only';"), f).toBe(true);
  });

  it('no toca el conector del núcleo', () => {
    for (const f of files) expect(read(`${dir}/${f}`), f).not.toMatch(/@\/lib\/core\/connections['"]/);
  });
});

// --- Con la base de datos real: apagado, aislamiento y sin escrituras ---------------------------------------------------

describe('oportunidades: punto de entrada con la base de datos (cuentas de prueba)', () => {
  const SLUGS = ['prueba-ads17-oport-a', 'prueba-ads17-oport-b'];
  let tA = '';
  let tB = '';
  let cA = '';
  let cA2 = '';
  const cleanup = async () => {
    const ts = await db.select({ id: tenants.id }).from(tenants).where(inArray(tenants.slug, SLUGS));
    if (ts.length) await db.delete(tenants).where(inArray(tenants.id, ts.map((t) => t.id)));
  };
  const okNet = () =>
    fakeNet((u) => {
      if (u.pathname === '/opportunities/pipelines') return { status: 200, body: PIPELINES };
      if (u.pathname === '/forms/submissions') return { status: 200, body: SUBMISSIONS };
      return { status: 200, body: page(0, 5, null) };
    });

  beforeAll(async () => {
    await cleanup();
    const [a] = await db.insert(tenants).values({ name: 'Prueba ADS-17 oportunidades A', slug: SLUGS[0] }).returning();
    const [b] = await db.insert(tenants).values({ name: 'Prueba ADS-17 oportunidades B', slug: SLUGS[1] }).returning();
    tA = a.id;
    tB = b.id;
    const [c1] = await db.insert(clients).values({ tenantId: tA, name: 'Cliente sintético con CRM' }).returning();
    const [c2] = await db.insert(clients).values({ tenantId: tA, name: 'Cliente sintético sin CRM' }).returning();
    cA = c1.id;
    cA2 = c2.id;
    const { encrypted, iv } = encrypt(FAKE_TOKEN);
    await db.insert(clientConnections).values({ tenantId: tA, clientId: cA, kind: 'gohighlevel', externalId: LOC, secretEncrypted: encrypted, secretIv: iv, status: 'ok' });
  });
  afterAll(cleanup);

  it('apagado por defecto: no lee nada', async () => {
    expect(OPPORTUNITIES_ENABLED_BY_DEFAULT).toBe(false);
    const net = okNet();
    const s = await loadOpportunitySnapshot(tA, cA, { enabled: OPPORTUNITIES_ENABLED_BY_DEFAULT, source: 'ghl' }, { fetcher: net.fetcher });
    expect(s.state).toBe('apagado');
    expect(net.calls).toHaveLength(0);
  });

  it('otra cuenta no puede leer el cliente ni usar su token', async () => {
    const net = okNet();
    const s = await loadOpportunitySnapshot(tB, cA, { enabled: true, source: 'ghl' }, { fetcher: net.fetcher });
    expect(s.state).toBe('sin_conexion');
    expect(net.calls).toHaveLength(0);
    const sim = await loadOpportunitySnapshot(tB, cA, { enabled: true, source: 'simulado' });
    expect(sim.state).toBe('sin_conexion');
  });

  it('un cliente sin GoHighLevel conectado: «sin_conexion» sin llamar a nadie', async () => {
    const net = okNet();
    const s = await loadOpportunitySnapshot(tA, cA2, { enabled: true, source: 'ghl' }, { fetcher: net.fetcher });
    expect(s.state).toBe('sin_conexion');
    expect(net.calls).toHaveLength(0);
  });

  it('con su cuenta: reutiliza el token guardado sin devolverlo y no escribe nada', async () => {
    const [{ n: before }] = [...(await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM client_leads WHERE client_id = ${cA}`))];
    const net = okNet();
    const s = await loadOpportunitySnapshot(tA, cA, { enabled: true, source: 'ghl', stageMap: { 'st-q': 'cualificado' }, now: NOW }, { fetcher: net.fetcher });
    expect(s.state).toBe('ok');
    expect(s.totals.opportunities).toBe(5);
    expect(net.calls.every((c) => c.auth === `Bearer ${FAKE_TOKEN}` && c.method === GHL_READ_ROUTES[c.url.pathname as keyof typeof GHL_READ_ROUTES].method)).toBe(true);
    expect(net.calls.filter((c) => c.method === 'POST').every((c) => c.url.pathname === '/opportunities/search' && c.body?.locationId === LOC)).toBe(true);
    const json = JSON.stringify(s);
    for (const x of [FAKE_TOKEN, LOC, FAKE_NAME, FAKE_EMAIL, 'ghl-opp-', 'ghl-contact-']) expect(json).not.toContain(x);
    const [{ n: after }] = [...(await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM client_leads WHERE client_id = ${cA}`))];
    expect(after).toBe(before);
    const [conn] = await db.select({ status: clientConnections.status, lastError: clientConnections.lastError }).from(clientConnections).where(eq(clientConnections.clientId, cA));
    expect(conn).toEqual({ status: 'ok', lastError: null });
    expect(await db.select().from(clientLeads).where(eq(clientLeads.clientId, cA))).toHaveLength(0);
  });

  it('sin permiso de oportunidades: «sin_permiso» y la conexión no se marca como rota', async () => {
    const net = fakeNet(() => ({ status: 403 }));
    const s = await loadOpportunitySnapshot(tA, cA, { enabled: true, source: 'ghl' }, { fetcher: net.fetcher });
    expect(s.state).toBe('sin_permiso');
    expect(s.message).toMatch(/opportunities\.readonly/);
    const [conn] = await db.select({ status: clientConnections.status }).from(clientConnections).where(eq(clientConnections.clientId, cA));
    expect(conn.status).toBe('ok');
  });

  it('CSV y simulado por el mismo punto de entrada', async () => {
    const bad = await loadOpportunitySnapshot(tA, cA, { enabled: true, source: 'csv', csvText: 'ref,alta,email\nR-1,2026-09-10,x' });
    expect(bad.state).toBe('error');
    const ok = await loadOpportunitySnapshot(tA, cA, { enabled: true, source: 'csv', csvText: 'ref,alta,etapa\nR-1,2026-09-10,Nuevo\nR-1,2026-09-11,Nuevo', now: NOW });
    expect(ok.state).toBe('ok');
    expect(ok.warnings.join(' ')).toMatch(/descartada/);
    const sim = await loadOpportunitySnapshot(tA, cA, { enabled: true, source: 'simulado', now: NOW });
    expect(sim.state).toBe('ok');
    expect(sim.source).toBe('simulado');
  });
});
