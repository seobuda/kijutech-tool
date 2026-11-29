// Módulo Google Ads · tanda 6 (docs/ads/REVISION-FABLE-TANDA5.md §6 y docs/ads/PLAN-HASTA-CUENTA-REAL.md §3.2 y §4):
//  - 6.1: la vista previa antes de encender avisos: «qué te habría llegado» (repetición repartida con el reparto de «Avisos
//    y tareas», coherente con `resolveRecipients`) y «qué habrías perdido» (episodios de dos repeticiones, marcas y casos
//    de oro), también con el simulador y siempre igual;
//  - 6.3: la lista del día de la cuenta real con sus estados (simulado, bloqueo por la sonda, marcas a mano);
//  - 6B: lo que falta del acuerdo en rojo y su borrador, el sector sin tildes y los umbrales por familia.
// Reglas puras y el simulador (sin red; la base solo la carga el módulo).
import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS, type AccountInput, type ActionIn, type ConversionIn, type DailyIn } from '@/lib/ads/finding-rules';
import { resolveRecipients, type OwnerLite, type PersonLite, type RouteRow } from '@/lib/ads/avisos-rules';
import { compareEpisodes, goldenRows, goldenSeen, previewDeliveries, whatIfSummary, type EpisodeLite, type GoldenLite } from '@/lib/ads/previa-rules';
import { dayZeroSteps, dayZeroSummary, MANUAL_STEP_IDS, type DayZeroFacts } from '@/lib/ads/dia-cero-rules';
import { baseUrlHost, readMarks } from '@/lib/ads/dia-cero';
import { knobOptions } from '@/lib/ads/previa';
import { replayAccount, replayDefs, replayEpisodes } from '@/lib/ads/replay';
import { addDays, SOURCES, zonedParts, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { simCrm, simQuery } from '@/lib/ads/sim';
import type { AdsQuery } from '@/lib/ads/queries';
import { THRESHOLD_LIMITS } from '@/lib/ads/thresholds';
import { thresholdFamilies } from '@/lib/ads/threshold-families';
import { SECTOR_OPTIONS, sectorKeyFromText, sectorLabel } from '@/lib/ads/sector-options';
import { emptyAgreement } from '@/lib/ads/revision-rules';
import { draftKey, missingAgreementFields, missingSentence, parseDraft } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/acuerdo/agreement-check';

const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
const utcDay = (d: Date) => d.toISOString().slice(0, 10);

// --- 6.1 · Qué te habría llegado ------------------------------------------------------------------------------------------

describe('6.1 · qué te habría llegado (repetición × reparto de «Avisos y tareas»)', () => {
  const owner: NonNullable<OwnerLite> = { name: 'Enric', clickupUserId: 'cu-owner', email: 'enric@kijutech.test', telegramLinked: true, userId: 1 };
  const eury: PersonLite = { profileId: '11111111-1111-1111-1111-111111111111', name: 'Eury', userId: 2, userEmail: 'eury@kijutech.test', userDeleted: false, clickupUserId: 'cu-eury', email: 'eury@kijutech.test', telegramLinked: true, timezone: 'Europe/Madrid', workStart: '09:00', workDays: [1, 2, 3, 4, 5], isOwner: false };
  const people = new Map([[eury.profileId, eury]]);
  // Reparto: hechos al gestor por Telegram y al dueño por correo; medición al gestor; ritmo al dueño.
  const routes: RouteRow[] = [
    { kind: 'campana_parada_desbocada', target: 'gestor', channels: 'telegram' },
    { kind: 'campana_parada_desbocada', target: 'dueno', channels: 'email' },
    { kind: 'medicion_rota', target: 'gestor', channels: 'telegram' },
    { kind: 'ritmo_gasto', target: 'dueno', channels: 'telegram' }
  ];
  const tally = (interrupciones: number, parte: number) => ({ interrupciones, parte });
  const accounts = [
    { accountId: 'A', days: 90, rules: { medicion_rota: tally(2, 3), campana_parada_desbocada: tally(1, 0), ritmo_gasto: tally(0, 4) } },
    // Cuenta sin gestor: lo del gestor cae al dueño por Telegram (regla dura).
    { accountId: 'B', days: 90, rules: { medicion_rota: tally(1, 0) } },
    // Una cuenta que falló al repetir no cuenta.
    { accountId: 'C', days: 0, error: 'falló', rules: { medicion_rota: tally(9, 9) } }
  ];
  const resolve = (kind: string, accountId: string) => resolveRecipients(kind, routes, { people, owner, gestorClickupId: accountId === 'A' ? 'cu-eury' : null });

  it('cuenta por persona, canal y regla exactamente como resolveRecipients, y al mes', () => {
    const p = previewDeliveries(accounts, resolve);
    expect(p.days).toBe(90);
    expect(p.accounts).toBe(2);
    expect(p.lost).toBe(0);
    const e = p.people.find((x) => x.target === `p:${eury.profileId}`)!;
    expect(e.total).toEqual({ interrupciones: 3, correos: 0, parte: 3 });
    expect(e.perMonth.interrupciones).toBeCloseTo(1, 6);
    expect(e.fellBack).toBe(0);
    expect(e.byKind.map((k) => k.kind).sort()).toEqual(['campana_parada_desbocada', 'medicion_rota']);
    const o = p.people.find((x) => x.target === 'dueno')!;
    // Parada de A por correo (1), ritmo de A al parte (4) y medición de B por caída al dueño (1 interrupción).
    expect(o.total).toEqual({ interrupciones: 1, correos: 1, parte: 4 });
    expect(o.fellBack).toBe(1);
    const med = p.kinds.find((k) => k.kind === 'medicion_rota')!;
    expect([med.interrupciones, med.parte, med.fellBackAccounts]).toEqual([3, 3, 1]);
    expect(med.perAccountMonth).toBeCloseTo(3 / 180 * 30, 6);
    expect(med.problems.join(' ')).toMatch(/gestor de la cuenta/);
    // Siempre igual.
    expect(previewDeliveries(accounts, resolve)).toEqual(p);
  });

  it('sin dueño configurado ni destinatario, el aviso no le llega a nadie y se cuenta como perdido', () => {
    const p = previewDeliveries([accounts[1]], (kind, id) => resolveRecipients(kind, routes, { people, owner: null, gestorClickupId: id === 'A' ? 'cu-eury' : null }));
    expect(p.lost).toBe(1);
    expect(p.people).toEqual([]);
  });
});

// --- 6.1 · Qué habrías perdido --------------------------------------------------------------------------------------------

const ep = (o: Partial<EpisodeLite> & Pick<EpisodeLite, 'causeKey' | 'day'>): EpisodeLite => ({ id: `${o.causeKey}|${o.day}`, kind: 'medicion_rota', channel: 'parte', escalated: false, title: `aviso ${o.causeKey}`, accountId: 'A', accountName: 'Cuenta A', ...o });

describe('6.1 · qué habrías perdido (comparar episodios, marcas y casos de oro)', () => {
  const base = [ep({ causeKey: 'c1', day: '2026-10-01', channel: 'interrupcion' }), ep({ causeKey: 'c2', day: '2026-10-05' }), ep({ causeKey: 'c3', day: '2026-10-10', channel: 'interrupcion' }), ep({ causeKey: 'c4', day: '2026-10-20' })];
  const prop = [ep({ causeKey: 'c1', day: '2026-10-01', channel: 'parte' }), ep({ causeKey: 'c2', day: '2026-10-08' }), ep({ causeKey: 'c4', day: '2026-10-20' })];

  it('perdidos, más tarde, de interrupción al parte e iguales', () => {
    const c = compareEpisodes(base, prop);
    expect(c.base).toBe(4);
    expect(c.lost.map((e) => e.causeKey)).toEqual(['c3']);
    expect(c.delayed.map((d) => [d.episode.causeKey, d.days])).toEqual([['c2', 3]]);
    expect(c.downgraded.map((e) => e.causeKey)).toEqual(['c1']);
    expect(c.kept).toBe(1);
    expect(c.added).toEqual([]);
    // Una escalada a interrupción cuenta como interrupción del episodio.
    const esc = compareEpisodes([ep({ causeKey: 'x', day: '2026-10-01' }), ep({ causeKey: 'x', day: '2026-10-03', escalated: true, channel: 'interrupcion' })], [ep({ causeKey: 'x', day: '2026-10-01' })]);
    expect(esc.downgraded).toHaveLength(1);
    // Revisor: la escalada de un episodio posterior de la misma causa no cuenta para el anterior.
    const later = compareEpisodes(
      [ep({ causeKey: 'z', day: '2026-09-01' }), ep({ causeKey: 'z', day: '2026-10-01' }), ep({ causeKey: 'z', day: '2026-10-02', escalated: true, channel: 'interrupcion' })],
      [ep({ causeKey: 'z', day: '2026-09-01' })]
    );
    expect([later.kept, later.downgraded.length, later.lost.length]).toEqual([1, 0, 1]);
    // Más de 14 días después ya no es «más tarde»: es otro aviso (perdido el primero, añadido el segundo).
    const far = compareEpisodes([ep({ causeKey: 'y', day: '2026-10-01' })], [ep({ causeKey: 'y', day: '2026-10-20' })]);
    expect([far.lost.length, far.added.length]).toEqual([1, 1]);
  });

  it('casos de oro: lo pierde, calla una falsa alarma, fuera de los días y sin datos', () => {
    const golden: GoldenLite[] = [
      { id: 'g1', title: 'formulario roto', caseType: 'acierto', accountId: 'A', accountName: 'Cuenta A', expectedKind: 'medicion_rota', occurredOn: '2026-10-12' },
      { id: 'g2', title: 'falsa', caseType: 'falsa_alarma', accountId: 'A', accountName: 'Cuenta A', expectedKind: 'medicion_rota', occurredOn: '2026-10-19' },
      { id: 'g3', title: 'viejo', caseType: 'se_escapo', accountId: 'A', accountName: 'Cuenta A', expectedKind: 'medicion_rota', occurredOn: '2026-01-01' },
      { id: 'g4', title: 'sin cuenta', caseType: 'acierto', accountId: null, accountName: null, expectedKind: 'medicion_rota', occurredOn: '2026-10-11' },
      { id: 'g5', title: 'otra regla', caseType: 'acierto', accountId: 'A', accountName: 'Cuenta A', expectedKind: 'ritmo_gasto', occurredOn: '2026-10-11' }
    ];
    expect(goldenSeen(golden[0], base, '2026-09-01', '2026-10-31')).toBe('lo_ve');
    const rows = goldenRows(golden, 'medicion_rota', base, prop, '2026-09-01', '2026-10-31');
    expect(rows.map((r) => [r.id, r.verdict])).toEqual([
      ['g1', 'pierde'],
      ['g2', 'igual'],
      ['g3', 'sin_datos'],
      ['g4', 'sin_datos']
    ]);
    const quiet = goldenRows([golden[1]], 'medicion_rota', base, [], '2026-09-01', '2026-10-31');
    expect(quiet[0].verdict).toBe('calla_falsa');
    const s = whatIfSummary(compareEpisodes(base, prop), { 'c3|2026-10-10': 'real' }, rows, 90);
    expect([s.lostReal, s.lostFalse, s.danger]).toEqual([1, 0, true]);
    expect(s.avgDelay).toBe(3);
    // Hueco 1 (Fable, veredicto final): la frase dice también cuántos van sin marcar.
    expect(s.text).toMatch(/habrías perdido 1 \(1 «era real», 0 «falsa» y 0 sin marcar\)/);
    expect(s.text).toMatch(/perderías 1/);
    // Sin avisos con el umbral de hoy: lo dice, no inventa.
    expect(whatIfSummary(compareEpisodes([], []), {}, [], 90).text).toMatch(/no habría saltado ni una vez/);
    // Revisor: las cuentas que no se pudieron repetir se dicen.
    expect(whatIfSummary(compareEpisodes([], []), {}, [], 90, { accounts: 2, errors: 1 }).text).toMatch(/1 de 3 cuentas no se pudieron repetir/);
  });

  it('la regla a probar: la propuesta de Aprendizaje si la hay; si no, un paso más callado; solo las que se repiten', () => {
    const t = { ...DEFAULT_THRESHOLDS };
    const ks = knobOptions(t, { medicion_rota: { key: 'medicionAlfa', to: 0.0002 } });
    const med = ks.find((k) => k.kind === 'medicion_rota')!;
    expect([med.source, med.to, med.from]).toEqual(['propuesta', 0.0002, 0.001]);
    // Por regla (tanda 6, R3): un tipo con varias reglas da una fila por cada una con umbral.
    expect(ks.filter((k) => k.kind === 'medicion_rota').map((k) => k.rule)).toEqual(['racha', 'inflada']);
    const ritmo = ks.find((k) => k.kind === 'ritmo_gasto')!;
    expect(ritmo.source).toBe('paso');
    expect(ritmo.to).toBeGreaterThan(ritmo.from);
    // El rechazo y el diagnóstico no se repiten hacia atrás: no salen.
    expect(ks.some((k) => k.kind === 'rechazo_con_gasto' || k.kind === 'caida_leads')).toBe(false);
  });
});

// --- 6.1 en modo simulado: la repetición real de la regla, dos umbrales ---------------------------------------------------

describe('6.1 en modo simulado: Fontanería con el umbral de hoy y con uno que no puede afirmar', () => {
  const NOW = new Date('2026-11-25T12:00:00Z');
  const today = zonedParts(NOW, 'Europe/Madrid').date;
  const from = addDays(today, -220);
  const to = addDays(today, -1);
  const q = (key: string): AdsQuery => ({ key: key as AdsQuery['key'], gaql: key, params: { from, to } });
  function simHistory(customerId: string): AccountInput {
    const daily: DailyIn[] = simQuery(customerId, q('campaign_daily'), NOW).map((r) => {
      const m = r.metrics as { costMicros: string; impressions: string; clicks: string; conversions: number };
      return { campaignNativeId: (r.campaign as { id: string }).id, day: (r.segments as { date: string }).date, cost: Number(m.costMicros) / 1e6, impressions: Number(m.impressions), clicks: Number(m.clicks), conversions: m.conversions };
    });
    const conv = new Map<string, number>();
    for (const r of simQuery(customerId, q('conversion_daily'), NOW)) {
      const s = r.segments as { date: string; conversionAction: string };
      const k = `${s.conversionAction}|${s.date}`;
      conv.set(k, (conv.get(k) ?? 0) + Number((r.metrics as { conversionsByConversionDate: number }).conversionsByConversionDate));
    }
    const conversions: ConversionIn[] = [...conv].map(([k, v]) => ({ conversionAction: k.split('|')[0], day: k.split('|')[1], conversionsByConvDate: v }));
    const actions: ActionIn[] = simQuery(customerId, q('conversion_actions'), NOW).map((r) => {
      const a = r.conversionAction as { resourceName: string; name: string; category: string; type: string; status: string; primaryForGoal: boolean; includeInConversionsMetric: boolean; countingType: string };
      return { resourceName: a.resourceName, name: a.name, category: a.category, type: a.type, status: a.status, primaryForGoal: a.primaryForGoal, includeInConversions: a.includeInConversionsMetric, countingType: a.countingType };
    });
    const c = simCrm(customerId, NOW);
    const covered = new Set<string>();
    for (let d = from; d <= to; d = addDays(d, 1)) covered.add(d);
    return {
      accountId: customerId,
      name: customerId,
      status: 'ENABLED',
      currency: 'EUR',
      today,
      hour: 12,
      now: NOW,
      campaigns: [{ nativeId: '1', name: 'Campaña 1', status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: 'b1', startDate: '2025-01-01', endDate: null, adSchedule: null }],
      budgets: [{ nativeId: 'b1', amount: 50, period: 'DAILY', status: 'ENABLED' }],
      daily,
      covered,
      hourly: [],
      hourlyDays: new Set(),
      hourlyThrough: null,
      policies: [],
      landing: [],
      changes: [],
      conversions,
      actions,
      goal: null,
      health: { ...SANA },
      t: { ...DEFAULT_THRESHOLDS },
      crm: c ? { provider: 'simulado', health: 'sana', lastOkAt: NOW, lastError: null, dataFrom: c.dataFrom, completeThrough: c.completeThrough, days: c.days } : null
    };
  }
  const defs = replayDefs(utcDay).filter((d) => d.kind === 'medicion_rota');
  const lite = (eps: Awaited<ReturnType<typeof replayEpisodes>>['episodes']): EpisodeLite[] => eps.map((e) => ({ ...e, accountId: 'F', accountName: 'Fontanería' }));

  it('la lista de episodios cuadra con el recuento de la repetición semanal, y siempre igual', async () => {
    const h = simHistory('9990000002');
    const a = await replayEpisodes(h, defs, addDays(today, -90), to, utcDay);
    expect(a.replay).toEqual(replayAccount(h, defs, addDays(today, -90), to, utcDay));
    const t = a.replay.rules.medicion_rota!;
    expect(a.episodes.filter((e) => !e.escalated)).toHaveLength(t.episodes);
    expect(a.episodes.length).toBeGreaterThanOrEqual(1);
    expect(await replayEpisodes(h, defs, addDays(today, -90), to, utcDay)).toEqual(a);
  });

  it('con un mínimo de conversiones imposible, la regla no puede afirmar: se pierden todos los avisos de hoy', async () => {
    const h = simHistory('9990000002');
    const a = await replayEpisodes(h, defs, addDays(today, -90), to, utcDay);
    const b = await replayEpisodes({ ...h, t: { ...h.t, medicionMinConversiones: THRESHOLD_LIMITS.medicionMinConversiones.max, medicionMinConversionesCuenta: THRESHOLD_LIMITS.medicionMinConversionesCuenta.max } }, defs, addDays(today, -90), to, utcDay);
    const c = compareEpisodes(lite(a.episodes), lite(b.episodes));
    expect(c.base).toBeGreaterThanOrEqual(1);
    expect(c.lost).toHaveLength(c.base);
    expect(whatIfSummary(c, {}, [], 90).text).toMatch(new RegExp(`habrías perdido ${c.base}`));
    // Con el mismo umbral, no se pierde nada.
    expect(compareEpisodes(lite(a.episodes), lite(a.episodes)).lost).toEqual([]);
  });
});

// --- 6.3 · Día de la cuenta real ------------------------------------------------------------------------------------------

function facts(over: Partial<DayZeroFacts> = {}): DayZeroFacts {
  return {
    simulated: false,
    authMode: 'service_account',
    hasCredentials: true,
    hasDeveloperToken: true,
    baseUrlHost: 'herramienta.kijutech.test',
    lastTest: { at: '2026-12-01T09:00:00Z', ok: true, message: 'la MCC responde y ve 25 cuenta(s).', mode: 'service_account' },
    accounts: { total: 25, tracked: 2, missingCurrencyOrTz: 0 },
    tracked: [
      { name: 'Clínica', hasClient: true, hasGestor: true, hasCpl: true, region: 'madrid', regionFromFicha: true },
      { name: 'Fontanería', hasClient: true, hasGestor: true, hasCpl: true, region: 'cataluna', regionFromFicha: true }
    ],
    agencyDomains: 1,
    agencyEmails: 0,
    switches: { alertsEnabled: false, writesEnabled: false, negativesEnabled: false, pauseEnabled: false, diagnosisEnabled: false, autoTasks: 0, opsBudget: 2500 },
    people: [{ name: 'Eury', missing: [] }],
    compat: { at: '2026-12-01T09:10:00Z', mode: 'service_account', complete: true, critical: 20, criticalFailed: [], failed: [], passedNoRows: 0, datesVariant: 'date', inProgress: false },
    firstPass: { withStructure: 2, withMetrics: 2 },
    usage: { todayOps: 100, todayRegimeOps: 100, todayTop: [{ label: 'Estructura', n: 24 }], yesterdayOps: 170, yesterdayRegimeOps: 170 },
    historyPending: 0,
    coverage: [
      { name: 'Clínica', incomplete: 0, days: 14 },
      { name: 'Fontanería', incomplete: 1, days: 14 }
    ],
    calibration: { at: '2026-12-03T05:00:00Z', mode: 'real', accounts: 2, withinTarget: 2 },
    marks: {},
    purge: { enabled: false, at: null, by: null },
    deepLinkVerified: false,
    routing: { routedKinds: [], taskModes: {} },
    shadow: [],
    ...over
  };
}
const step = (s: ReturnType<typeof dayZeroSteps>, id: string) => s.find((x) => x.id === id)!;

describe('6.3 · lista del día de la cuenta real', () => {
  it('con todo en su sitio: lo automático, comprobado; lo manual, pendiente hasta marcarlo', () => {
    const s = dayZeroSteps(facts());
    for (const id of ['credencial', 'fichas', 'codigos_postales', 'interruptores', 'dos_cuentas', 'base_url', 'probar', 'descubrir', 'sonda', 'primera_pasada', 'coste_24h', 'cobertura', 'calibracion']) expect(step(s, id).status, id).toBe('ok');
    for (const id of MANUAL_STEP_IDS) expect(step(s, id).status, id).toBe('pendiente');
    const sum = dayZeroSummary(s);
    expect(sum.blocking).toBeNull();
    // Lo que es solo de Enric y no está hecho: Basic, festivos, Eury, copia, purgas (su OK), auditoría y, más adelante,
    // la auditoría a mano, encender los hechos y el parte (sin respuestas en sombra todavía) y la pausa.
    expect(sum.enricPending.map((x) => x.id).sort()).toEqual(['auditoria', 'auditoria_manual', 'basic', 'copia', 'encender_hechos_dueno', 'encender_parte_eury', 'encender_pausa', 'eury', 'festivos', 'purgas', 'sombra_marcas'].sort());
    expect(dayZeroSteps(facts())).toEqual(s);
  });

  it('una marca hace «hecho» un paso manual; en uno automático no tapa lo que ve la herramienta', () => {
    const s = dayZeroSteps(facts({ calibration: null, marks: { copia: { at: '2026-12-01T08:00:00Z', by: 'Enric' }, interruptores: { at: 'x', by: 'y' } }, switches: { ...facts().switches, alertsEnabled: true } }));
    expect(step(s, 'copia').status).toBe('hecho');
    expect(step(s, 'copia').mark?.by).toBe('Enric');
    expect(step(s, 'interruptores').status).toBe('revisar');
    expect(step(s, 'interruptores').mark).toBeNull();
  });

  it('si la sonda falla una consulta crítica, se para ahí (bloquea el día 0)', () => {
    const s = dayZeroSteps(facts({ compat: { ...facts().compat!, criticalFailed: ['campaign_daily'] } }));
    expect(step(s, 'sonda').status).toBe('revisar');
    expect(step(s, 'sonda').detail[0]).toMatch(/PARA AQUÍ/);
    expect(dayZeroSummary(s).blocking?.id).toBe('sonda');
  });

  it('en modo simulado se ensaya entero: lo que depende de la cuenta real dice «simulado»', () => {
    const s = dayZeroSteps(facts({ simulated: true, authMode: 'sim', lastTest: { ...facts().lastTest!, mode: 'sim' }, compat: { ...facts().compat!, mode: 'sim' }, calibration: { ...facts().calibration!, mode: 'sim' }, tracked: facts().tracked.map((t) => ({ ...t, hasGestor: null })), accounts: { total: 5, tracked: 5, missingCurrencyOrTz: 0 } }));
    for (const id of ['credencial', 'fichas', 'codigos_postales', 'dos_cuentas', 'probar', 'sonda', 'calibracion']) expect(step(s, id).status, id).toBe('simulado');
    expect(dayZeroSummary(s).simulated).toBeGreaterThan(5);
  });

  it('pendientes y avisos: sin conexión, sin BASE_URL, más de dos cuentas, cobertura floja, coste alto', () => {
    const s = dayZeroSteps(facts({ calibration: null, authMode: 'none', hasCredentials: false, lastTest: null, baseUrlHost: null, accounts: { total: 25, tracked: 6, missingCurrencyOrTz: 1 }, coverage: [{ name: 'A', incomplete: 3, days: 14 }], usage: { todayOps: 0, todayRegimeOps: 0, todayTop: [], yesterdayOps: 6 * 120, yesterdayRegimeOps: 6 * 120 } }));
    expect(step(s, 'credencial').status).toBe('pendiente');
    expect(step(s, 'probar').status).toBe('pendiente');
    expect(step(s, 'base_url').status).toBe('pendiente');
    expect(step(s, 'dos_cuentas').status).toBe('revisar');
    expect(step(s, 'descubrir').status).toBe('revisar');
    expect(step(s, 'cobertura').status).toBe('revisar');
    expect(step(s, 'coste_24h').status).toBe('revisar');
    expect(step(s, 'coste_24h').detail[0]).toMatch(/proyección a 25 cuentas: 3\.000/);
  });

  it('marcas guardadas: solo pasos conocidos y del modo actual; BASE_URL solo con su servidor', () => {
    const state = { diaCero: { copia: { at: 'a', by: 'Enric' }, raro: { at: 'a', by: 'b' }, basic: { at: 1 } }, diaCeroSim: { copia: { at: 's', by: 'Sim' } } };
    expect(readMarks(state, false)).toEqual({ copia: { at: 'a', by: 'Enric' } });
    expect(readMarks(state, true)).toEqual({ copia: { at: 's', by: 'Sim' } });
    expect(readMarks(null, false)).toEqual({});
    expect(baseUrlHost('https://herramienta.kijutech.com/')).toBe('herramienta.kijutech.com');
    expect(baseUrlHost('ftp://x')).toBeNull();
    expect(baseUrlHost('')).toBeNull();
  });
});

// --- 6B -------------------------------------------------------------------------------------------------------------------

describe('6B · acuerdo (U20), sector (U31) y umbrales por familia (U29)', () => {
  it('U20: lo que falta, campo a campo y en una frase; el motivo solo si toca', () => {
    const f = emptyAgreement('2026-12-01');
    const m = missingAgreementFields(f, { needsReason: true, reason: '' });
    expect([...m.keys()].sort()).toEqual(['agreedWith', 'budgetUsual', 'investShare', 'reason', 'svc.0.closeRate', 'svc.0.margin', 'svc.0.name', 'svc.0.ticket'].sort());
    expect(missingSentence(m)).toMatch(/^Faltan: .* y por qué cambia el acuerdo\. Están marcados en rojo\.$/);
    const ok = { ...f, services: [{ ...f.services[0], name: 'Implantes', ticket: 1500, margin: 0.4, closeRate: 0.25 }], investShare: 0.3, budgetUsual: 900, agreedWith: 'Ana' };
    expect(missingAgreementFields(ok, { needsReason: false, reason: '' }).size).toBe(0);
    expect(missingSentence(missingAgreementFields(ok, { needsReason: false, reason: '' }))).toBeNull();
    // Margen fuera de 0-100 % cuenta como que falta.
    expect(missingAgreementFields({ ...ok, services: [{ ...ok.services[0], margin: 40 }] }, { needsReason: false, reason: '' }).has('svc.0.margin')).toBe(true);
  });

  it('U20: el borrador del navegador se lee con cuidado (roto = ninguno)', () => {
    const f = emptyAgreement('2026-12-01');
    expect(parseDraft(JSON.stringify({ at: '2026-12-01T10:00:00Z', form: f, reason: 'x' }))?.reason).toBe('x');
    expect(parseDraft('{roto')).toBeNull();
    expect(parseDraft(JSON.stringify({ at: 1, form: f }))).toBeNull();
    expect(parseDraft(null)).toBeNull();
    expect(draftKey('abc')).toBe('kiju-ads-acuerdo-borrador:abc');
  });

  it('U31: el sector «otro» se guarda sin tildes y como la ficha («fontanería» ya no queda fuera de su celda)', () => {
    expect(sectorKeyFromText('Fontanería')).toBe('fontaneria');
    expect(sectorKeyFromText('fontaneria')).toBe('fontaneria');
    expect(sectorKeyFromText('Clínica veterinaria')).toBe('clinica');
    expect(sectorKeyFromText('Peña de pádel')).toBe('peña');
    expect(sectorKeyFromText('  ')).toBeNull();
    expect(SECTOR_OPTIONS.map((o) => o.key)).toContain('fontaneria');
    expect(sectorLabel('fontaneria')).toBe('Fontanería y desatascos');
    expect(sectorLabel('clinica_veterinaria')).toBe('clinica veterinaria');
  });

  it('U29: cada umbral en una sola familia, ninguno fuera', () => {
    const fams = thresholdFamilies();
    const all = fams.flatMap((f) => f.keys);
    expect(all.sort()).toEqual(Object.keys(THRESHOLD_LIMITS).sort());
    expect(new Set(all).size).toBe(all.length);
    expect(fams.find((f) => f.key === 'medicion')!.keys).toContain('medicionAlfa');
    expect(fams.find((f) => f.key === 'parada')!.keys).toEqual(expect.arrayContaining(['paradaMinImpresiones', 'caidaPct', 'desbocadaDiaFactor']));
  });
});
