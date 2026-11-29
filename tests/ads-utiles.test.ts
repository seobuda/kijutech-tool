// Módulo Google Ads · tanda 5, lote 5B «Avisos útiles y reglas pendientes» (docs/ads/PLAN-HASTA-CUENTA-REAL.md §3.2;
// G7 de docs/ads/REVISION-FABLE-29NOV.md; diseño: «Mejora G7, D11 y D13» en DISENO-TECNICO-ADS.md):
//  - la tasa de avisos útiles con valores a mano (clasificación de respuestas, Wilson, veredicto, propuesta de umbral,
//    recuento por regla y por cuenta, la decisión que reinicia la cuenta);
//  - la calibración en tabla propia: copia de lo que había en ads_settings.state, marcas atómicas y la repetición que
//    cede el bucle;
//  - de extremo a extremo con la base: hallazgos con respuestas → propuesta → una persona la aprueba → umbral cambiado.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCalibrationMarks, adsCalibrationRuns, adsFindingResponses, adsFindings, adsSettings, adsThresholdDecisions, tenants } from '@/lib/db/schema';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';
import { classifyFinding, decideThresholdProposal, MIN_DECIDED, proposeThreshold, RESPONSE_CLASS, tallyUsefulness, usefulnessView, usefulVerdict, wilson, type FindingFact, type MarkFact, type UsefulCounts } from '@/lib/ads/usefulness';
import { findExample, loadCalibration, loadMarkRows, loadMarks, saveCalibration } from '@/lib/ads/calibration-store';
import { markCalibrationExample, replayAccount, replayAccountYielding, type AccountReplay, type CalibrationState } from '@/lib/ads/replay';
import { RESPONSES } from '@/lib/ads/finding-rules';
import { saveAlertSettings, saveCredentials } from '@/lib/ads/settings';
import { thresholdsOf } from '@/lib/ads/findings';
import * as store from '@/lib/ads/store';

const at = (iso: string) => new Date(iso);
const counts = (over: Partial<UsefulCounts> = {}): UsefulCounts => ({ util: 0, ruido: 0, criterio: 0, aplazado: 0, sinRespuesta: 0, resueltoSolo: 0, marcasReal: 0, marcasFalsa: 0, ...over });

describe('G7: clasificación de las respuestas', () => {
  it('cada una de las ocho respuestas tiene clase', () => {
    for (const r of RESPONSES) expect(RESPONSE_CLASS[r]).toBeDefined();
    expect(RESPONSE_CLASS.hecho).toBe('util');
    expect(RESPONSE_CLASS.encargar).toBe('util');
    expect(RESPONSE_CLASS.no_es_problema).toBe('ruido');
    // Tanda 6 (Fable R3b): «Ya lo sabía» es un acuse, no ruido.
    expect(RESPONSE_CLASS.ya_lo_sabia).toBe('criterio');
    expect(RESPONSE_CLASS.cliente_lo_quiere).toBe('criterio');
  });

  it('cuenta la última respuesta que no sea «Posponer», después de la última reapertura', () => {
    expect(classifyFinding([])).toBe('sin_respuesta');
    expect(classifyFinding([{ response: 'posponer', createdAt: at('2026-11-01T10:00:00Z') }])).toBe('aplazado');
    // Pospuesto y luego «Hecho»: útil. «Hecho» y luego pospuesto (no debería pasar, pero): sigue útil.
    expect(classifyFinding([{ response: 'posponer', createdAt: at('2026-11-01T10:00:00Z') }, { response: 'hecho', createdAt: at('2026-11-02T10:00:00Z') }])).toBe('util');
    expect(classifyFinding([{ response: 'hecho', createdAt: at('2026-11-02T10:00:00Z') }, { response: 'posponer', createdAt: at('2026-11-03T10:00:00Z') }])).toBe('util');
    // «No es un problema» deshecho (reabierto) y luego «Lo hago yo»: útil.
    const rs = [{ response: 'no_es_problema', createdAt: at('2026-11-01T10:00:00Z') }, { response: 'lo_hago_yo', createdAt: at('2026-11-03T10:00:00Z') }];
    expect(classifyFinding(rs, [at('2026-11-02T10:00:00Z')])).toBe('util');
    // «Visto» (ya_lo_sabia) en un aviso «Para que lo sepas» es acuse de recibo: ni útil ni ruido (89aefdf5). Desde la
    // tanda 6 (R3b), «Ya lo sabía» en uno normal tampoco es ruido.
    const visto = [{ response: 'ya_lo_sabia', createdAt: at('2026-11-01T10:00:00Z') }];
    expect(classifyFinding(visto, [], true)).toBe('criterio');
    expect(classifyFinding(visto, [], false)).toBe('criterio');
    expect(classifyFinding([{ response: 'no_es_problema', createdAt: at('2026-11-01T10:00:00Z') }], [], true)).toBe('ruido');
    // Reabierto después de la única respuesta: vuelve a «sin respuesta».
    expect(classifyFinding([{ response: 'no_es_problema', createdAt: at('2026-11-01T10:00:00Z') }], [at('2026-11-02T10:00:00Z')])).toBe('sin_respuesta');
    // Una respuesta desconocida no cuenta.
    expect(classifyFinding([{ response: 'otra', createdAt: at('2026-11-01T10:00:00Z') }])).toBe('sin_respuesta');
  });
});

describe('G7: tasa, intervalo y veredicto con valores a mano', () => {
  it('Wilson al 95 %', () => {
    const w0 = wilson(0, 5);
    expect(w0.low).toBe(0);
    expect(w0.high).toBeCloseTo(0.4345, 3);
    const w = wilson(2, 8);
    expect(w.low).toBeCloseTo(0.0715, 3);
    expect(w.high).toBeCloseTo(0.5907, 3);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it('sin datos por debajo de 5 respuestas que digan útil o ruido; criterio, pospuestos y sin respuesta no cuentan', () => {
    const v = usefulVerdict(counts({ util: 1, ruido: 3, criterio: 4, aplazado: 7, sinRespuesta: 20 }));
    expect(MIN_DECIDED).toBe(5);
    expect(v).toMatchObject({ decided: 4, useful: 1, verdict: 'sin_datos' });
    expect(v.text).toMatch(/hacen falta 5/);
  });

  it('útil desde el 60 %; ruidosa si ni el techo del intervalo llega al 60 %; dudosa entre medias', () => {
    expect(usefulVerdict(counts({ util: 3, ruido: 2 })).verdict).toBe('util');
    // 2 de 8 = 25 %, techo 59 %: ruidosa.
    const r = usefulVerdict(counts({ util: 2, ruido: 6 }));
    expect(r.verdict).toBe('ruidosa');
    expect(r.rate).toBe(0.25);
    expect(r.text).toMatch(/solo 2 de 8/);
    // 1 de 5 = 20 %, techo 62 %: con tan pocas, puede ser azar.
    expect(usefulVerdict(counts({ util: 1, ruido: 4 })).verdict).toBe('dudosa');
    // Las marcas de la calibración cuentan: «era real» como útil, «falsa» como ruido.
    expect(usefulVerdict(counts({ marcasReal: 1, marcasFalsa: 5 }))).toMatchObject({ decided: 6, useful: 1, verdict: 'ruidosa' });
  });
});

describe('G7: propuesta de umbral (siempre hacia avisar menos, dentro de los límites)', () => {
  it('un paso por regla (tanda 6: por regla, no por tipo), redondeado; los α ÷ 3', () => {
    expect(proposeThreshold('ritmo', DEFAULT_THRESHOLDS).proposal).toMatchObject({ key: 'ritmoBanda', from: 0.1, to: 0.15, rule: 'ritmo' });
    expect(proposeThreshold('racha', DEFAULT_THRESHOLDS).proposal).toMatchObject({ key: 'medicionAlfa', from: 0.001, to: 0.000333 });
    expect(proposeThreshold('pausado', DEFAULT_THRESHOLDS).proposal).toMatchObject({ key: 'pausadoPct', from: 0.1, to: 0.2 });
    expect(proposeThreshold('parada_dia', DEFAULT_THRESHOLDS).proposal).toMatchObject({ key: 'caidaPct', from: 0.7, to: 0.8 });
    expect(proposeThreshold('sin_lead', DEFAULT_THRESHOLDS).proposal).toMatchObject({ key: 'lanzamientoFactorCpa', from: 2, to: 3 });
  });

  it('en el límite no propone; los hechos y el cambio ajeno no tienen umbral', () => {
    expect(proposeThreshold('parada_dia', { ...DEFAULT_THRESHOLDS, caidaPct: 0.95 }).proposal?.to).toBe(0.99);
    const atMax = proposeThreshold('parada_dia', { ...DEFAULT_THRESHOLDS, caidaPct: 0.99 });
    expect(atMax.proposal).toBeNull();
    expect(atMax.reason).toMatch(/límite/);
    expect(proposeThreshold('racha', { ...DEFAULT_THRESHOLDS, medicionAlfa: 0.00001 }).proposal).toBeNull();
    expect(proposeThreshold('landing_caida', DEFAULT_THRESHOLDS)).toMatchObject({ proposal: null, reason: expect.stringMatching(/hecho comprobado/) });
    expect(proposeThreshold('cambio_ajeno', DEFAULT_THRESHOLDS).proposal).toBeNull();
  });
});

describe('G7: recuento por regla y por cuenta', () => {
  const from = at('2026-09-01T00:00:00Z');
  const names = new Map([
    ['a1', 'Clínica'],
    ['a2', 'Fontanería']
  ]);
  const f = (kind: FindingFact['kind'], accountId: string, cls: FindingFact['cls'], day: string, hours: number | null = 2, resolvedAlone = false, rule?: string): FindingFact => ({ kind, accountId, cls, startedAt: at(`${day}T08:00:00Z`), hours, resolvedAlone, rule });

  it('ritmo ruidoso con el ruido en una cuenta: aviso de concentración y SIN propuesta (tanda 6); mediana de horas', () => {
    const facts = [
      f('ritmo_gasto', 'a1', 'ruido', '2026-11-01', 1, false, 'ritmo'),
      f('ritmo_gasto', 'a1', 'ruido', '2026-11-02', 3, false, 'ritmo'),
      f('ritmo_gasto', 'a1', 'ruido', '2026-11-03', 5, false, 'ritmo'),
      f('ritmo_gasto', 'a1', 'ruido', '2026-11-04', 7, false, 'ritmo'),
      f('ritmo_gasto', 'a2', 'ruido', '2026-11-05', 9, false, 'ritmo'),
      f('ritmo_gasto', 'a2', 'util', '2026-11-06', 11, false, 'ritmo'),
      f('ritmo_gasto', 'a2', 'sin_respuesta', '2026-11-07', null, true, 'ritmo'),
      f('medicion_rota', 'a1', 'util', '2026-11-01')
    ];
    const r = tallyUsefulness(facts, [], { from, decidedAt: {}, names, t: DEFAULT_THRESHOLDS });
    const ritmo = r.ritmo_gasto;
    expect(ritmo).toMatchObject({ util: 1, ruido: 5, sinRespuesta: 1, resueltoSolo: 1, decided: 6, useful: 1, verdict: 'ruidosa', medianHours: 6 });
    expect(ritmo.concentration).toMatch(/Clínica.*4 de 5/);
    // Fable (tanda 5 §3): con el ruido concentrado en una cuenta no se propone cambiar el umbral de todas.
    expect(ritmo.proposal).toBeNull();
    expect(ritmo.noProposal).toMatch(/No se propone cambiar el umbral de todas las cuentas.*El cliente lo quiere así.*Falsa alarma/);
    expect(ritmo.accounts.map((a) => [a.name, a.useful, a.decided])).toEqual([
      ['Clínica', 0, 4],
      ['Fontanería', 1, 2]
    ]);
    expect(r.medicion_rota).toMatchObject({ decided: 1, verdict: 'sin_datos', proposal: null });
    // Una regla sin nada: sin datos y sin propuesta.
    expect(r.llamadas).toMatchObject({ decided: 0, verdict: 'sin_datos', proposal: null, noProposal: null });
  });

  it('tras una decisión sobre el umbral la cuenta vuelve a empezar (también las marcas)', () => {
    const facts = [1, 2, 3, 4, 5, 6].map((d) => f('pausado_aportaba', 'a1', 'ruido', `2026-11-0${d}`));
    const marks: MarkFact[] = [
      { kind: 'pausado_aportaba', accountId: 'a2', mark: 'falsa', at: at('2026-11-02T00:00:00Z') },
      { kind: 'pausado_aportaba', accountId: 'a2', mark: 'real', at: at('2026-11-20T00:00:00Z') }
    ];
    const before = tallyUsefulness(facts, marks, { from, decidedAt: {}, names, t: DEFAULT_THRESHOLDS }).pausado_aportaba;
    expect(before).toMatchObject({ ruido: 6, marcasFalsa: 1, marcasReal: 1, decided: 8, verdict: 'ruidosa', sinceDecision: false });
    const after = tallyUsefulness(facts, marks, { from, decidedAt: { pausado_aportaba: at('2026-11-10T00:00:00Z') }, names, t: DEFAULT_THRESHOLDS }).pausado_aportaba;
    expect(after).toMatchObject({ ruido: 0, marcasReal: 1, marcasFalsa: 0, decided: 1, verdict: 'sin_datos', sinceDecision: true, proposal: null });
    // Una decisión anterior a la ventana no cambia nada.
    expect(tallyUsefulness(facts, marks, { from, decidedAt: { pausado_aportaba: at('2026-08-01T00:00:00Z') }, names, t: DEFAULT_THRESHOLDS }).pausado_aportaba.decided).toBe(8);
  });

  it('una regla útil no propone nada aunque tenga algo de ruido', () => {
    const facts = [...[1, 2, 3, 4].map((d) => f('llamadas', 'a1', 'util', `2026-11-0${d}`)), f('llamadas', 'a2', 'ruido', '2026-11-05')];
    const r = tallyUsefulness(facts, [], { from, decidedAt: {}, names, t: DEFAULT_THRESHOLDS }).llamadas;
    expect(r).toMatchObject({ verdict: 'util', rate: 0.8, proposal: null, noProposal: null, concentration: null });
  });
});

describe('Calibración en tabla propia y G7 de extremo a extremo (con la base)', () => {
  const SLUG = 'prueba-ads-utiles-5b';
  let tid = '';
  let a1 = '';
  let a2 = '';
  const cleanup = async () => {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(tenants).where(eq(tenants.id, t.id));
  };
  const example = (id: string, day: string) => ({ id, day, title: `Ejemplo ${id}`, channel: 'parte' as const, level: 'dia', confidence: 'alta' });
  const tally = (examples: ReturnType<typeof example>[]) => ({ checked: 30, unchecked: 0, findingDays: examples.length, episodes: examples.length, interrupciones: 0, parte: examples.length, levels: {}, examples, lastUnchecked: null });
  const state = (): CalibrationState => ({
    at: '2026-11-23T06:00:00.000Z',
    by: 'semanal',
    mode: 'sim',
    days: 90,
    accounts: [
      { accountId: a1, name: 'SIM 1', from: '2026-08-25', to: '2026-11-22', days: 90, rules: { ritmo_gasto: tally([example('AAAAAAAAAAAAAAA1', '2026-11-01'), example('AAAAAAAAAAAAAAA2', '2026-11-02')]) } },
      { accountId: a2, name: 'SIM 2', from: '2026-08-25', to: '2026-11-22', days: 90, rules: { medicion_rota: tally([example('BBBBBBBBBBBBBBB1', '2026-11-03')]) } }
    ] as AccountReplay[]
  });

  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads 5B útiles', slug: SLUG }).returning();
    tid = t.id;
    await saveCredentials(tid, 'SIM', 'prueba');
    for (const id of ['9990000001', '9990000002']) await store.upsertAccount(tid, { customerId: id, name: `SIM ${id}`, currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: true });
    const accs = await store.listAccounts(tid);
    a1 = accs.find((a) => a.customerId === '9990000001')!.id;
    a2 = accs.find((a) => a.customerId === '9990000002')!.id;
  });
  afterAll(cleanup);

  it('la migración 0096 copia la repetición y las marcas válidas de ads_settings.state (y es idempotente)', async () => {
    const st = state();
    await db.execute(sql`UPDATE ads_settings SET state = state || ${JSON.stringify({ calibration: st, calibrationMarks: { AAAAAAAAAAAAAAA1: 'falsa', BBBBBBBBBBBBBBB1: 'real', 'clave mala': 'falsa', CCCCCCCCCCCCCCC1: 'otra' } })}::jsonb WHERE tenant_id = ${tid}`);
    // Las dos sentencias de copia del archivo de la migración, tal cual (las tablas ya existen en la base local).
    const file = readFileSync('lib/db/migrations/0096_ads_avisos_utiles.sql', 'utf8');
    const inserts = file
      .split(/;\s*\n/)
      .map((s) => s.replace(/^(\s*--[^\n]*\n)+/g, '').trim())
      .filter((s) => s.startsWith('INSERT INTO'));
    expect(inserts).toHaveLength(2);
    for (let i = 0; i < 2; i++) for (const s of inserts) await db.execute(sql.raw(s));
    const run = await loadCalibration(tid);
    expect(run).toMatchObject({ at: st.at, by: 'semanal', mode: 'sim', days: 90 });
    expect(run!.accounts).toHaveLength(2);
    expect(await loadMarks(tid)).toEqual({ AAAAAAAAAAAAAAA1: 'falsa', BBBBBBBBBBBBBBB1: 'real' });
    // Las copiadas no traen regla ni cuenta: se sacan de la repetición guardada.
    expect(findExample(run, 'AAAAAAAAAAAAAAA1')).toEqual({ accountId: a1, kind: 'ritmo_gasto' });
    expect(findExample(run, 'ZZZZZZZZZZZZZZZZ')).toBeNull();
  });

  it('marcas atómicas: dos a la vez no se pisan; quitar una no toca las demás; un id que no está, no se guarda', async () => {
    await db.delete(adsCalibrationMarks).where(eq(adsCalibrationMarks.tenantId, tid));
    await Promise.all([markCalibrationExample(tid, 'AAAAAAAAAAAAAAA1', 'falsa', null), markCalibrationExample(tid, 'AAAAAAAAAAAAAAA2', 'falsa', null), markCalibrationExample(tid, 'BBBBBBBBBBBBBBB1', 'real', null)]);
    const rows = await loadMarkRows(tid);
    expect(rows.map((r) => [r.id, r.mark, r.kind, r.accountId]).sort()).toEqual([
      ['AAAAAAAAAAAAAAA1', 'falsa', 'ritmo_gasto', a1],
      ['AAAAAAAAAAAAAAA2', 'falsa', 'ritmo_gasto', a1],
      ['BBBBBBBBBBBBBBB1', 'real', 'medicion_rota', a2]
    ]);
    await markCalibrationExample(tid, 'AAAAAAAAAAAAAAA2', null, null);
    await markCalibrationExample(tid, 'AAAAAAAAAAAAAAA1', 'real', null);
    expect(await loadMarks(tid)).toEqual({ AAAAAAAAAAAAAAA1: 'real', BBBBBBBBBBBBBBB1: 'real' });
    await expect(markCalibrationExample(tid, 'ZZZZZZZZZZZZZZZZ', 'falsa', null)).rejects.toThrow(/ya no está/);
    // Repetir no borra las marcas: guardar otra repetición deja la tabla de marcas como estaba.
    await saveCalibration(tid, { ...state(), at: '2026-11-30T06:00:00.000Z' });
    expect((await loadCalibration(tid))!.at).toBe('2026-11-30T06:00:00.000Z');
    expect(Object.keys(await loadMarks(tid))).toHaveLength(2);
  });

  it('la repetición que cede el bucle da lo mismo que la de una tirada, y deja pasar a los demás entre medias', async () => {
    // Sin reglas: aquí se prueba el bucle (las reglas ya las prueban ads-calibracion con replayAccount, el mismo generador).
    const h = { accountId: 'acc', name: 'Cuenta', today: '2026-11-25', now: at('2026-11-25T11:00:00Z'), campaigns: [], budgets: [], daily: [], covered: new Set<string>(), landing: [], changes: [], conversions: [], crm: null, calls: null, leadForms: null } as unknown as Parameters<typeof replayAccount>[0];
    const utcDay = (d: Date) => d.toISOString().slice(0, 10);
    const sync = replayAccount(h, [], '2026-11-01', '2026-11-20', utcDay);
    let ran = false;
    setImmediate(() => {
      ran = true;
    });
    const slow = await replayAccountYielding(h, [], '2026-11-01', '2026-11-20', utcDay, 2);
    expect(slow).toEqual(sync);
    expect(slow.days).toBe(20);
    // Si no cediera, la promesa se resolvería antes que el setImmediate de arriba.
    expect(ran).toBe(true);
  });

  it('hallazgos con respuestas → propuesta de umbral → una persona la aprueba → umbral cambiado y la cuenta vuelve a empezar', async () => {
    await db.delete(adsCalibrationMarks).where(eq(adsCalibrationMarks.tenantId, tid));
    const now = new Date();
    const mk = async (i: number, response: string | null, accountId = a1) => {
      const [row] = await db
        .insert(adsFindings)
        .values({ tenantId: tid, accountId, kind: 'ritmo_gasto', causeKey: `ritmo:prueba:${i}`, channel: 'parte', title: `Ritmo ${i}`, status: response ? 'descartado' : 'resuelto', episodeStartedAt: new Date(now.getTime() - (10 - i) * 86_400_000) })
        .returning();
      if (response) await db.insert(adsFindingResponses).values({ tenantId: tid, findingId: row.id, response, reason: 'prueba', createdAt: new Date(row.episodeStartedAt.getTime() + 4 * 3_600_000) });
    };
    // Tanda 6: el ruido tiene que salir en al menos 2 cuentas y no concentrarse en una (3 y 3).
    for (let i = 0; i < 6; i++) await mk(i, 'no_es_problema', i < 3 ? a1 : a2);
    await mk(6, 'hecho', a2);
    await mk(7, null);
    const v = await usefulnessView(tid);
    expect(v.simulated).toBe(true);
    const ritmo = v.kinds.find((k) => k.kind === 'ritmo_gasto')!;
    expect(ritmo).toMatchObject({ useful: 1, decided: 7, ruido: 6, sinRespuesta: 1, resueltoSolo: 1, verdict: 'ruidosa', medianHours: 4 });
    expect(ritmo.proposal).toMatchObject({ key: 'ritmoBanda', from: 0.1, to: 0.15, rule: 'ritmo' });
    expect(ritmo.noiseByRule).toEqual([{ rule: 'ritmo', label: 'ritmo del mes', noise: 6 }]);
    // Si la persona vio otra cifra, no se aplica.
    const apply = (key: keyof typeof DEFAULT_THRESHOLDS, value: number) => saveAlertSettings(tid, { thresholds: { [key]: value } }, 'prueba');
    await expect(decideThresholdProposal(tid, 'ritmo_gasto', 'aprobada', { key: 'ritmoBanda', to: 0.2 }, { id: 0, name: 'Prueba' }, null, apply)).rejects.toThrow(/ha cambiado/);
    // Nunca cambia solo: hasta aquí el umbral sigue igual.
    const [s0] = await db.select().from(adsSettings).where(eq(adsSettings.tenantId, tid));
    expect(thresholdsOf(s0).ritmoBanda).toBe(0.1);
    // Fable (tanda 5, B1): con datos simulados no se cambia ningún umbral de verdad.
    await expect(decideThresholdProposal(tid, 'ritmo_gasto', 'aprobada', { key: 'ritmoBanda', to: 0.15 }, { id: null as unknown as number, name: 'Prueba' }, null, apply)).rejects.toThrow(/modo simulado/);
    expect(await db.select().from(adsThresholdDecisions).where(eq(adsThresholdDecisions.tenantId, tid))).toHaveLength(0);
    // Para probar la aprobación, la agencia pasa a modo real con esas mismas cuentas como reales (solo en la prueba).
    await db.execute(sql`UPDATE ads_settings SET auth_mode = 'service_account' WHERE tenant_id = ${tid}`);
    await db.execute(sql`UPDATE ads_accounts SET simulated = false WHERE tenant_id = ${tid}`);
    // users.id 0 no existe: la decisión se guarda sin usuario (prueba sin sesión), con su nombre.
    await decideThresholdProposal(tid, 'ritmo_gasto', 'aprobada', { key: 'ritmoBanda', to: 0.15 }, { id: null as unknown as number, name: 'Prueba' }, null, apply);
    const [s1] = await db.select().from(adsSettings).where(eq(adsSettings.tenantId, tid));
    expect(thresholdsOf(s1).ritmoBanda).toBe(0.15);
    const [d] = await db.select().from(adsThresholdDecisions).where(eq(adsThresholdDecisions.tenantId, tid));
    expect(d).toMatchObject({ kind: 'ritmo_gasto', thresholdKey: 'ritmoBanda', decision: 'aprobada', useful: 1, noise: 6, decidedByName: 'Prueba' });
    expect(Number(d.fromValue)).toBe(0.1);
    expect(Number(d.toValue)).toBe(0.15);
    const after = (await usefulnessView(tid)).kinds.find((k) => k.kind === 'ritmo_gasto')!;
    expect(after).toMatchObject({ decided: 0, verdict: 'sin_datos', proposal: null, sinceDecision: true });
    await expect(decideThresholdProposal(tid, 'ritmo_gasto', 'descartada', { key: 'ritmoBanda', to: 0.15 }, { id: null as unknown as number, name: 'Prueba' }, null, apply)).rejects.toThrow(/Ya no hay ninguna propuesta/);
    // Vuelta al modo simulado para la prueba siguiente.
    await db.execute(sql`UPDATE ads_settings SET auth_mode = 'sim' WHERE tenant_id = ${tid}`);
    await db.execute(sql`UPDATE ads_accounts SET simulated = true WHERE tenant_id = ${tid}`);
  });

  it('las cuentas del otro modo (reales con el modo simulado puesto) no cuentan', async () => {
    const real = await store.upsertAccount(tid, { customerId: '1234567890', name: 'Real', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: false });
    const [row] = await db.insert(adsFindings).values({ tenantId: tid, accountId: real.account.id, kind: 'llamadas', causeKey: 'llamadas:real', channel: 'parte', title: 'Llamadas', status: 'descartado' }).returning();
    await db.insert(adsFindingResponses).values({ tenantId: tid, findingId: row.id, response: 'no_es_problema', reason: 'prueba' });
    const v = await usefulnessView(tid);
    expect(v.kinds.find((k) => k.kind === 'llamadas')!.decided).toBe(0);
    expect(await db.select().from(adsCalibrationRuns).where(eq(adsCalibrationRuns.tenantId, tid))).toHaveLength(1);
  });
});
