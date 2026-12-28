// Módulo Google Ads, paso 4 (28 nov 2026; docs/ads/DISENO-TECNICO-ADS.md §14 y la auditoría de §14.12): lote de términos.
//  - Estadística (5.3): beta regularizada y simulación exacta contra las cifras de docs/ads/investigacion/calc_v3.py.
//  - Reglas puras: normalización (la ñ se conserva), n-gramas, intención con sus excepciones, protecciones dura y blanda
//    (G1), juez con umbral de confianza, conflictos con palabras clave y protegidos (G2), hallazgo 9, cierre por historial,
//    salida para pegar y CSV, validación de la respuesta del juez y su examen (críticas).
//  - Con la base de datos real (cuenta de prueba propia que se borra al terminar): un lote por cuenta en modo simulado
//    (sin IA real), cierre automático por el historial, hallazgos 9 y 10, decisiones del gestor.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindings, adsTermBatches, adsTermProposals, aiJobs, tenants } from '@/lib/db/schema';
import { betai, calibrate, pBadMargin, pMeets, simulateCut, statNegative } from '@/lib/ads/term-stats';
import { aggregateTerms, buildProposals, classify, editorCsv, hardProtection, intentMatch, matchApplied, negativeBlocks, ngrams, normTerm, pasteText, ruleNewTermEatsSpend, type TermCtx, type TermDayRow, type TermFicha } from '@/lib/ads/term-rules';
import { parseKeywords, parseMatchSources, parseTermsDaily, TQ } from '@/lib/ads/term-queries';
import { parseJudgeResponse, relativeSimHigh, simJudge, trigramSimilarity } from '@/lib/ads/term-ai';
import { gradeJudge, judgeEvalCases } from '@/lib/ads/term-evals';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';

const T = DEFAULT_THRESHOLDS;
const FONTA: TermFicha = { brands: ['Fontanería Rápida'], competitors: ['Fontaneros Express'], zoneText: 'Madrid capital y Alcobendas', services: 'Urgencias, desatascos, reformas de baño', sector: 'Fontanería' };
const ACADEMIA: TermFicha = { brands: ['Academia Centro'], competitors: [], zoneText: 'Zaragoza', services: 'Inglés para adultos y niños', sector: 'Academia de idiomas' };

const row = (term: string, day: string, x: Partial<TermDayRow> = {}): TermDayRow => ({ source: 'busqueda', campaignNativeId: 'c1', adGroupNativeId: 'g1', term, termNorm: normTerm(term), day, status: null, impressions: 50, clicks: 5, cost: 10, conversions: 0, ...x });
const ctxOf = (x: Partial<TermCtx> = {}): TermCtx => ({ ficha: FONTA, noOfrece: ['caldera'], protegidos: [], cpl: 40, t: T, stat: null, historyFrom: '2026-08-01', measurementBroken: false, judgeAllowed: true, simHigh: null, ...x });
const aggOf = (rows: TermDayRow[], today = '2026-11-28') => aggregateTerms(rows, { from: '2026-10-29', to: '2026-11-27' }, today);

describe('Google Ads · estadística 5.3 (mismas cifras que calc_v3.py)', () => {
  const prior = { mu: 0.04, m: 50 };
  const sp = { prior, cpl: 40, threshold: 0.9 };
  it('tabla de la investigación: probabilidades y cuándo corta', () => {
    expect(pMeets(prior, 0, 0, 0.05)).toBeCloseTo(0.29, 2);
    expect(pBadMargin(prior, 70, 0, 0.05)).toBeCloseTo(0.91, 2);
    expect(statNegative(sp, 60, 0, 2)).toBe(false); // 120 €, k = 3: sigue en «vigilar»
    expect(statNegative(sp, 70, 0, 2)).toBe(true); // 140 €: negativa
    expect(statNegative(sp, 120, 1, 2)).toBe(true); // 1 en 120: k = 3 no lo cortaría nunca
    expect(statNegative(sp, 10, 3, 2)).toBe(false);
    expect(betai(2, 48, 0.05)).toBeGreaterThan(0.7);
  });
  it('simulación exacta con miradas semanales: 5,7 % de términos en objetivo, 0,9 % de los buenos', () => {
    expect(simulateCut(sp, 0.05, 10, 2).probability).toBeCloseTo(0.057, 3);
    expect(simulateCut(sp, 0.07, 10, 2).probability).toBeCloseTo(0.009, 3);
    expect(simulateCut(sp, 0, 10, 2)).toMatchObject({ probability: 1, medianSpend: 140 });
  });
  it('simulación previa: elige el umbral que cabe en el tope y se apaga sin CPL o sin historia', () => {
    const ok = calibrate({ cpl: 40, cplSource: 'acordado', pool: [{ cost: 1000, clicks: 500, conversions: 20 }], termCpcs: [1.5, 2, 2.5], weeklyClicks: [3, 10, 20], historyDays: 90 });
    expect(ok.enabled).toBe(true);
    expect(ok.falsePositive!).toBeLessThanOrEqual(0.1);
    expect(ok.rho!.rho).toBeGreaterThanOrEqual(0.8);
    expect(calibrate({ cpl: null, cplSource: null, pool: [], termCpcs: [2], weeklyClicks: [5], historyDays: 90 }).enabled).toBe(false);
    expect(calibrate({ cpl: 40, cplSource: 'acordado', pool: [], termCpcs: [2], weeklyClicks: [5], historyDays: 20 }).reason).toMatch(/días de términos/);
  });
});

describe('Google Ads · lote de términos: reglas puras', () => {
  it('normaliza sin perder la ñ y parte en n-gramas', () => {
    expect(normTerm('Reforma BAÑO  Málaga!')).toBe('reforma baño malaga');
    expect(normTerm('año')).not.toBe(normTerm('ano'));
    expect(ngrams('curso de fontanero madrid')).toEqual(expect.arrayContaining(['curso', 'fontanero', 'curso de fontanero', 'fontanero madrid']));
    expect(ngrams('curso de fontanero madrid')).not.toContain('de');
    expect(negativeBlocks('barcelona', 'PHRASE', 'fontanero barcelona centro')).toBe(true);
    expect(negativeBlocks('fontanero barcelona', 'EXACT', 'fontanero barcelona centro')).toBe(false);
  });
  it('reglas de intención con sus excepciones (la palabra en los servicios no cuenta)', () => {
    expect(intentMatch('fontanero barcelona', FONTA, [])).toMatchObject({ motive: 'fuera_zona', fragment: 'barcelona', phrase: true });
    expect(intentMatch('fontanero alcobendas', FONTA, [])).toBeNull();
    expect(intentMatch('curso de fontanero', FONTA, [])).toMatchObject({ motive: 'empleo_curso', fragment: 'curso' });
    expect(intentMatch('trabajo de fontanero', FONTA, [])).toMatchObject({ motive: 'empleo_curso', phrase: false });
    expect(intentMatch('curso de ingles zaragoza', ACADEMIA, [])).toBeNull();
    expect(intentMatch('reparar caldera madrid', FONTA, ['caldera'])).toMatchObject({ motive: 'no_ofrece', fragment: 'caldera' });
    expect(intentMatch('fontaneros express telefono', FONTA, [])).toMatchObject({ motive: 'competidor', phrase: false });
    expect(intentMatch('seguro coche segunda mano', { ...FONTA, services: 'Seguros de coche, también de segunda mano', zoneText: 'toda España' }, [])).toBeNull();
    expect(intentMatch('como desatascar un fregadero', FONTA, [])).toMatchObject({ motive: 'gratis', phrase: false });
  });
  it('protección dura: marca y ≥ 2 conversiones con CPA dentro del objetivo', () => {
    expect(hardProtection({ termNorm: 'fontaneria rapida telefono', win90: { cost: 0, clicks: 0, conv: 0 } }, FONTA, [], 40)).toBe('marca');
    expect(hardProtection({ termNorm: 'fontanero urgente', win90: { cost: 60, clicks: 30, conv: 2 } }, FONTA, [], 40)).toMatch(/conversiones/);
    expect(hardProtection({ termNorm: 'fontanero urgente', win90: { cost: 200, clicks: 30, conv: 2 } }, FONTA, [], 40)).toBeNull();
  });
  it('G1: una regla de intención gana a la protección blanda (servicio de la ficha)', () => {
    const a = aggOf([row('desatascos barcelona', '2026-11-20')]);
    expect(classify(a.get('desatascos barcelona')!, ctxOf()).group).toBe('fuera_zona');
    // Con conversiones, nunca por intención: a «dudosos».
    const b = aggOf([row('desatascos barcelona', '2026-11-20', { conversions: 1 })]);
    expect(classify(b.get('desatascos barcelona')!, ctxOf()).group).toBe('dudoso');
    // Un término del núcleo (contiene un servicio) no va al juez.
    const c = aggOf([row('desatascos baratos', '2026-11-20', { cost: 30 })]);
    expect(classify(c.get('desatascos baratos')!, ctxOf()).wantsJudge).toBeFalsy();
  });
  it('el juez: confianza alta → grupo propio; baja → dudosos; con la medición rota, no se le pregunta', () => {
    const a = aggOf([row('tuberia leroy merlin', '2026-11-20', { cost: 30 })]).get('tuberia leroy merlin')!;
    expect(classify(a, ctxOf()).wantsJudge).toBe(true);
    expect(classify(a, ctxOf(), { verdict: 'ajeno', motive: 'otro', confidence: 0.92, reason: 'tienda', model: 'x' }).group).toBe('juez');
    expect(classify(a, ctxOf(), { verdict: 'ajeno', motive: 'otro', confidence: 0.6, reason: 'tienda', model: 'x' }).group).toBe('dudoso');
    expect(classify(a, ctxOf({ measurementBroken: true })).wantsJudge).toBeFalsy();
  });
  it('estadística en la cascada: historia cortada y protección blanda no llevan negativa', () => {
    const rows = Array.from({ length: 40 }, (_, i) => row('fontanero low cost', `2026-10-${String(10 + (i % 18)).padStart(2, '0')}`, { clicks: 3, cost: 6 }));
    const a = aggOf(rows).get('fontanero low cost')!;
    const stat = { rho: 0.8, threshold: 0.9 };
    expect(classify(a, ctxOf({ stat }), { verdict: 'relacionado', motive: null, confidence: 0.9, reason: '', model: 'x' }).group).toBe('sin_resultado');
    expect(classify(a, ctxOf({ stat, historyFrom: '2026-10-10' }), { verdict: 'relacionado', motive: null, confidence: 0.9, reason: '', model: 'x' }).group).not.toBe('sin_resultado');
  });
  it('propuestas: frase por fragmento, conflicto con palabra clave → exacta, con protegidos → nada', () => {
    const rows = [row('fontanero barcelona', '2026-11-20'), row('fontanero barcelona centro', '2026-11-21'), row('fontanero urgente', '2026-11-21', { conversions: 3, cost: 50 })];
    const aggs = aggOf(rows);
    const classes = [...aggs.values()].map((a) => classify(a, ctxOf()));
    const base = { keywords: new Map(), skipKeys: new Set<string>(), cpl: 40, ficha: FONTA, protegidos: [] as string[], keywordsKnown: true };
    const r = buildProposals(classes, aggs, base, T);
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ text: 'barcelona', matchType: 'PHRASE', motive: 'fuera_zona', termNorms: ['fontanero barcelona', 'fontanero barcelona centro'] });
    const kw = buildProposals(classes, aggs, { ...base, keywords: new Map([['c1', [{ text: 'fontanero barcelona', match: 'PHRASE' }]]]) }, T);
    expect(kw.blocked.length).toBeGreaterThan(0);
    expect(kw.proposals.every((p) => p.matchType === 'EXACT')).toBe(true);
    expect(kw.proposals.some((p) => p.text === 'fontanero barcelona')).toBe(false);
    const skip = buildProposals(classes, aggs, { ...base, skipKeys: new Set(['barcelona|PHRASE|c1']) }, T);
    expect(skip.proposals).toHaveLength(0);
    expect(skip.skipped).toBe(1);
    // Sin palabras clave al día, solo exactas (revisor, 5).
    expect(buildProposals(classes, aggs, { ...base, keywordsKnown: false }, T).proposals.every((p) => p.matchType === 'EXACT')).toBe(true);
  });
  it('revisor, grave 1: un término con conversiones fuera de la ventana sigue siendo intocable', () => {
    const rows = [row('fontanero barcelona', '2026-11-20'), row('fontanero barcelona urgente', '2026-09-10', { conversions: 1, cost: 30 })];
    const aggs = aggOf(rows);
    const classes = [...aggs.values()].filter((a) => a.win.cost > 0).map((a) => classify(a, ctxOf()));
    const r = buildProposals(classes, aggs, { keywords: new Map(), skipKeys: new Set<string>(), cpl: 40, ficha: FONTA, protegidos: [], keywordsKnown: true }, T);
    expect(r.proposals.some((p) => p.matchType === 'PHRASE')).toBe(false);
    expect(r.blocked.some((b) => b.by.includes('fontanero barcelona urgente'))).toBe(true);
  });
  it('revisor, grave 2: la estadística nunca propone negativa sobre un término que convirtió', () => {
    const rows = Array.from({ length: 40 }, (_, i) => row('fontanero low cost', `2026-10-${String(10 + (i % 18)).padStart(2, '0')}`, { clicks: 3, cost: 6 }));
    rows.push(row('fontanero low cost', '2026-11-27', { clicks: 1, cost: 2, conversions: 1 }));
    const a = aggOf(rows).get('fontanero low cost')!;
    const c = classify(a, ctxOf({ stat: { rho: 0.8, threshold: 0.9 } }), { verdict: 'relacionado', motive: null, confidence: 0.9, reason: '', model: 'x' });
    expect(c.group).toBe('vigilar');
  });
  it('hallazgo 9: un término nuevo con una parte grande del gasto del día', () => {
    const rows = [row('electricista urgente', '2026-11-27', { cost: 30 }), row('fontanero urgente', '2026-11-27', { cost: 40 })];
    const base = { accountId: 'a', currency: 'EUR', today: '2026-11-28', rows, accountCost: new Map([['2026-11-27', 100]]), covered: new Set(['2026-11-27']), firstSeen: new Map([['electricista urgente', '2026-11-27'], ['fontanero urgente', '2026-08-01']]), protectedTerms: new Set<string>(), historyFrom: '2026-08-01', cpl: 40, sourceOk: true, campaignNames: new Map([['c1', 'Urgencias']]), t: T };
    const r = ruleNewTermEatsSpend(base);
    expect(r.outcome).toBe('hallazgo');
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ kind: 'termino_come_gasto', channel: 'parte' });
    expect(ruleNewTermEatsSpend({ ...base, historyFrom: '2026-11-01' }).outcome).toBe('no_comprobado');
    expect(ruleNewTermEatsSpend({ ...base, sourceOk: false }).outcome).toBe('no_comprobado');
  });
  it('cierre por historial, salida para pegar y CSV de Editor', () => {
    const ev = { eventResourceName: 'e1', changeAt: new Date('2026-11-27T12:00:00Z'), userEmail: 'g@kijutech.com', resourceType: 'CAMPAIGN_CRITERION', operation: 'CREATE', campaignNativeId: 'c1', newValue: { campaignCriterion: { negative: true, keyword: { text: 'Barcelona', matchType: 'PHRASE' } } } };
    const m = matchApplied([{ id: 'p1', textNorm: 'barcelona', matchType: 'PHRASE', campaignNativeId: 'c1', since: new Date('2026-11-01') }, { id: 'p2', textNorm: 'barcelona', matchType: 'EXACT', campaignNativeId: 'c1', since: new Date('2026-11-01') }], [ev]);
    expect([...m.keys()]).toEqual(['p1']);
    const items = [{ text: 'barcelona', matchType: 'PHRASE', campaignNativeId: 'c1', campaignName: 'Urgencias' }, { text: 'curso, de fontanero', matchType: 'EXACT', campaignNativeId: 'c1', campaignName: 'Urgencias' }];
    expect(pasteText(items)).toBe('# Urgencias\n"barcelona"\n[curso, de fontanero]');
    expect(editorCsv(items).split('\n')).toEqual(['Campaign,Ad group,Keyword,Criterion Type', 'Urgencias,,barcelona,Negative phrase', 'Urgencias,,"curso, de fontanero",Negative exact']);
  });
  it('respuesta del juez: valida número, veredicto y motivo; un lote anómalo pasa a dudoso', () => {
    const batch = ['a', 'b', 'c'];
    const m = parseJudgeResponse('```json\n{"terminos":[{"n":1,"veredicto":"ajeno","motivo":"otro","confianza":95,"por_que":"x"},{"n":2,"veredicto":"ajeno","motivo":"inventado","confianza":0.9},{"n":9,"veredicto":"ajeno"}]}\n```', batch, 'm')!;
    expect(m.get('a')).toMatchObject({ verdict: 'ajeno', confidence: 0.95 });
    expect(m.get('b')?.verdict).toBe('dudoso');
    expect(m.has('c')).toBe(false);
    const many = Array.from({ length: 6 }, (_, i) => `t${i}`);
    const anom = parseJudgeResponse(JSON.stringify({ terminos: many.map((_, i) => ({ n: i + 1, veredicto: 'ajeno', motivo: 'otro', confianza: 99 })) }), many, 'm')!;
    expect([...anom.values()].every((v) => v.verdict === 'dudoso')).toBe(true);
    expect(parseJudgeResponse('no json', batch, 'm')).toBeNull();
  });
  it('examen del juez: las críticas fallan por sí solas', () => {
    const c = judgeEvalCases()[0];
    const all = JSON.stringify({ terminos: c.terms.map((_, i) => ({ n: i + 1, veredicto: i === 0 ? 'ajeno' : 'relacionado', motivo: i === 0 ? 'otro' : null, confianza: 90 })) });
    const checks = gradeJudge(all, c);
    expect(checks.some((x) => x.name.startsWith('crítico') && !x.pass)).toBe(true);
  });
  it('embeddings simulados y umbral relativo; juez simulado', () => {
    expect(trigramSimilarity('desatascos madrid', 'desatascos')).toBeGreaterThan(trigramSimilarity('pintura barata', 'desatascos'));
    expect(relativeSimHigh([0.9, 0.8, 0.7, 0.6], 0.5)).toBeNull();
    expect(relativeSimHigh([0.9, 0.8, 0.7, 0.6, 0.65], 0.5)).toBeCloseTo(0.65, 5);
    expect(simJudge('azulejos leroy merlin').verdict).toBe('ajeno');
    expect(simJudge('fontanero barato').verdict).toBe('relacionado');
  });
  it('consultas del lote (contrato, NO grabadas de una cuenta real)', () => {
    expect(TQ.daily('2026-11-01', '2026-11-27').gaql).toContain('FROM search_term_view');
    expect(() => TQ.daily('ayer', 'hoy')).toThrow();
    const d = parseTermsDaily([{ searchTermView: { searchTerm: 'Fontanero Móstoles', status: 'NONE' }, campaign: { id: '1' }, adGroup: { id: '2' }, segments: { date: '2026-11-27' }, metrics: { impressions: '10', clicks: '2', costMicros: '3500000', conversions: 0 } }]);
    expect(d[0]).toMatchObject({ termNorm: 'fontanero mostoles', cost: 3.5, clicks: 2, adGroupNativeId: '2' });
    expect(parseMatchSources([{ searchTermView: { searchTerm: 'x' }, segments: { searchTermMatchSource: 'AI_MAX_KEYWORDLESS' }, metrics: { clicks: '3' } }]).get('x')).toEqual(['AI_MAX_KEYWORDLESS']);
    expect(parseKeywords([{ campaign: { id: '1' }, adGroupCriterion: { keyword: { text: 'Fontanero Urgente', matchType: 'PHRASE' } } }])[0]).toEqual({ campaignNativeId: '1', text: 'fontanero urgente', match: 'PHRASE' });
  });
});

describe('Google Ads · lote de términos con la base de datos (modo simulado, sin IA real)', () => {
  const SLUG = 'prueba-ads-paso4-terminos';
  let tid = '';
  let userId = 0;
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads paso 4', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    userId = Number(u?.id ?? 0);
  });
  afterAll(cleanup);
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;

  it('un lote por cuenta, con motivos, cierre por historial, hallazgos 9 y 10, y sin gastar IA', async () => {
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync, syncSchedules } = await import('@/lib/ads/sync');
    const { syncTerms, buildBatch } = await import('@/lib/ads/terms');
    await saveCredentials(tid, 'SIM', 'prueba');
    // Descarga sin encender la descarga: así el planificador de la app local (con la imagen anterior y la misma base)
    // no recoge trabajos de esta cuenta de prueba mientras corre la prueba (causa de fallos intermitentes).
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 4, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    expect((await runFullSync(tid)).errors).toEqual([]);
    await saveGeneral(tid, { syncEnabled: false }, 'prueba');
    await syncSchedules(tid);
    for (const c of ['9990000001', '9990000002', '9990000003', '9990000004', '9990000005']) {
      const r = await syncTerms(tid, await accountId(c), { forceBatch: true });
      expect('rows' in r ? r.rows : r).toBeGreaterThan(0);
    }
    const batches = await db.select().from(adsTermBatches).where(eq(adsTermBatches.tenantId, tid));
    expect(batches).toHaveLength(5);
    const props = await db.select().from(adsTermProposals).where(eq(adsTermProposals.tenantId, tid));
    const accountIds = new Map<string, string>();
    for (const c of ['9990000001', '9990000002', '9990000003', '9990000004', '9990000005']) accountIds.set(c, await accountId(c));
    const of = async (c: string) => props.filter((p) => p.accountId === (accountIds.get(c) ?? ''));
    const fonta = await of('9990000002');
    // Fuera de zona «barcelona» (frase) ya aplicada: la agencia la añadió ayer (historial simulado).
    const bcn = fonta.find((p) => p.text === 'barcelona' && p.matchType === 'PHRASE');
    expect(bcn?.appliedAt).toBeTruthy();
    expect(bcn?.appliedByEmail).toBe('gestor@kijutech.com');
    // R2: «electricista urgente madrid» solo tiene datos de ayer y anteayer; aún no son maduros y no generan propuesta.
    expect(fonta.some((p) => p.text.includes('electricista') || p.termNorms.includes('electricista urgente madrid'))).toBe(false);
    expect(fonta.some((p) => p.motive === 'empleo_curso' && p.text === 'curso')).toBe(true);
    // Lo de la marca y lo excluido por Google nunca se propone.
    expect(fonta.some((p) => /fontaneria rapida|fontanero gratis/.test(p.text))).toBe(false);
    // Academia: «curso de inglés» es su servicio.
    expect((await of('9990000005')).some((p) => p.text.includes('curso'))).toBe(false);
    expect((await of('9990000005')).some((p) => p.motive === 'no_ofrece' && p.text === 'frances')).toBe(true);
    // Reformas: el juez (simulado) y el fragmento repetido sin resultado.
    const ref = await of('9990000004');
    // Mejora D8: los tres «leroy merlin» que el juez ve ajenos van juntos en una frase R2 (antes, una exacta por término).
    expect(ref.some((p) => p.motive === 'juez' && p.text === 'leroy merlin' && p.matchType === 'PHRASE' && p.risk === 'R2' && p.reviewOn && p.termNorms.includes('azulejos leroy merlin'))).toBe(true);
    // Mejora D7: lo que vende no se propone; «madrid» fuera de zona va R2 porque también bloquearía una calle.
    expect(ref.some((p) => p.termNorms.includes('presupuesto gratis reforma baño') || p.termNorms.includes('reformas calle madrid valencia'))).toBe(false);
    expect(ref.find((p) => p.text === 'madrid' && p.matchType === 'PHRASE')?.risk).toBe('R2');
    expect((await of('9990000003')).some((p) => p.termNorms.some((t) => t.includes('primera consulta gratuita') || t.includes('salario impagado')))).toBe(false);
    // Hacen falta tres búsquedas con «ikea» sin proponer. Según el gasto simulado del día, alguna ya se propone sola (28 dic 2026).
    const sueltas = ref.filter((p) => p.motive === 'sin_resultado' && p.matchType === 'EXACT' && p.text.includes('ikea'));
    expect(ref.some((p) => p.motive === 'ngrama' && p.text === 'ikea' && p.risk === 'R2')).toBe(sueltas.length === 0);
    // Hallazgo 9 en Fontanería («electricista urgente madrid») y hallazgo 10 en las cuentas con algo por decidir.
    // El hallazgo 9 es observación operativa: se conserva aunque el término todavía no entre en el lote maduro.
    const f = await db.select().from(adsFindings).where(eq(adsFindings.tenantId, tid));
    expect(f.some((x) => x.kind === 'termino_come_gasto' && x.title.includes('electricista'))).toBe(true);
    expect(f.filter((x) => x.kind === 'lote_terminos' && x.status === 'abierto').length).toBeGreaterThan(0);
    // Control positivo de R2: tres días después, con los mismos datos guardados (sin nueva descarga), el término ya es maduro.
    const maduro = await buildBatch(tid, await accountId('9990000002'), { now: new Date(Date.now() + 3 * 86_400_000) });
    const maduroId = 'batchId' in maduro ? maduro.batchId : undefined;
    if (!maduroId) throw new Error(`No se reconstruyó el lote maduro de Fontanería: ${JSON.stringify(maduro)}`);
    const fontaMadura = await db.select().from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, tid), eq(adsTermProposals.batchId, maduroId)));
    expect(fontaMadura.some((p) => p.motive === 'no_ofrece' && p.termNorms.includes('electricista urgente madrid'))).toBe(true);
    // Ni un céntimo de IA: el modo simulado no llama a ningún modelo.
    expect((await db.select().from(aiJobs).where(and(eq(aiJobs.tenantId, tid), sql`${aiJobs.function} LIKE 'ads\\_%'`))).length).toBe(0);
  });

  it('decisiones: aprobar, sacar con motivo (no se repite) y lista «no ofrece»', async () => {
    const { decideProposals, addTermListValue, buildBatch } = await import('@/lib/ads/terms');
    const acc = await accountId('9990000003');
    const [batch] = await db.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tid), eq(adsTermBatches.accountId, acc), eq(adsTermBatches.status, 'abierto')));
    const props = await db.select().from(adsTermProposals).where(eq(adsTermProposals.batchId, batch.id));
    const malaga = props.find((p) => p.text === 'malaga' || p.text === 'málaga');
    const divorcio = props.find((p) => p.text === 'divorcio');
    expect(malaga && divorcio).toBeTruthy();
    expect((await decideProposals(tid, { id: userId }, [malaga!.id], 'aprobada', null)).message).toMatch(/aprobada/);
    await decideProposals(tid, { id: userId }, [divorcio!.id], 'excluida', 'el cliente empieza a llevar divorcios');
    await addTermListValue(tid, { id: userId }, acc, 'protegido', 'indemnizacion');
    const r = await buildBatch(tid, acc, {});
    expect('batchId' in r).toBe(true);
    const fresh = await db.select().from(adsTermProposals).where(eq(adsTermProposals.batchId, (r as { batchId: string }).batchId));
    expect(fresh.find((p) => p.text === malaga!.text)?.decision).toBe('aprobada');
    expect(fresh.some((p) => p.text === 'divorcio')).toBe(false);
    expect(fresh.some((p) => p.termNorms.some((t) => t.includes('indemnizacion')))).toBe(false);
    expect((await db.select().from(adsTermBatches).where(eq(adsTermBatches.id, batch.id)))[0].status).toBe('sustituido');
  });
});
