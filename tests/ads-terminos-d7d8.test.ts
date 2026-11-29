// Módulo Google Ads · mejoras D7 y D8 de la revisión de Fable (29 nov 2026; docs/ads/REVISION-FABLE-29NOV.md).
//  - D7: el léxico ya no propone como negativa lo que en captación local vende («presupuesto gratis», «primera consulta
//    gratuita», «salario» para un laboralista, «casero» como arrendador, una calle con nombre de ciudad, «precio»); una
//    conversión fraccionada (< 0,5) no blinda, pero lo que la toca va R2; «gratis» y «curso» en frase, R2 salvo evidencia.
//  - D8: el juez ve la cola larga (≥ 1 clic); la exacta de poco gasto va R2; los ajenos que comparten fragmento se agrupan
//    en una frase R2 (fragmento buscado con código); los embeddings solo ordenan.
//  - Paquete C: R2 nunca se aplica con un clic (checkApplyRequest).
//  - Examen del juez en modo simulado (IA sustituida por una respuesta fija): la v2 del prompt (migración 0094) aplica sobre
//    la v1, el examen lleva los ejemplos de D7 como críticos, una respuesta correcta aprueba y una que bloquea «presupuesto
//    gratis» suspende por crítica.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const oracle = vi.hoisted(() => ({ careless: false, calls: 0 }));
vi.mock('@/lib/ai/gateway', () => {
  return {
    callAI: vi.fn(async (opts: { messages: { role: string; content: string }[] }) => {
      oracle.calls++;
      // Se importa al llamar (no al crear el simulacro): term-evals importa este mismo módulo.
      const { judgeEvalCases } = await import('@/lib/ads/term-evals');
      const expected = new Map(judgeEvalCases().flatMap((c) => c.terms.map((t) => [t.t, t.e] as const)));
      const user = opts.messages.find((m) => m.role === 'user')?.content ?? '';
      const items = [...user.matchAll(/^(\d+) · <<<DATO NO FIABLE (.+?) FIN>>>/gm)].map((m) => ({ n: Number(m[1]), t: m[2] }));
      const terminos = items.map(({ n, t }) => {
        const e = expected.get(t);
        // «Descuidado»: lo que haría un juez que entiende «gratis» siempre como gratis (el error de D7).
        if (oracle.careless && /gratis|gratuit/.test(t)) return { n, veredicto: 'ajeno', motivo: 'gratis', confianza: 90, por_que: 'quiere algo gratis' };
        return e === 'ajeno' ? { n, veredicto: 'ajeno', motivo: 'otro', confianza: 90, por_que: 'no contrataría' } : { n, veredicto: 'relacionado', motivo: null, confianza: 90, por_que: 'cliente posible' };
      });
      return { content: JSON.stringify({ terminos }), jobId: 'x', input_tokens: 0, output_tokens: 0, model: 'simulado' };
    }),
    getPrompt: vi.fn(),
    getEmbeddingConfig: vi.fn(),
    resolveActiveProvider: vi.fn()
  };
});

import { aggregateTerms, buildProposals, classify, fnv1a32, freeIsPurchaseIntent, intentMatch, judgeEligible, judgeOrder, judgeQueue, JUDGE_SELECT_MAX, lowSimilarityCut, MIN_REAL_CONVERSION, normTerm, placeCounts, type JudgeVerdict, type TermCtx, type TermDayRow, type TermFicha } from '@/lib/ads/term-rules';
import { JUDGE_EVAL_SUITE, judgeEvalCases } from '@/lib/ads/term-evals';
import { checkApplyRequest, type ApplyCandidate } from '@/lib/ads/write-rules';
import { scoreOf } from '@/lib/ai/prompt-evals';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';

const T = DEFAULT_THRESHOLDS;
const FONTA: TermFicha = { brands: ['Fontanería Rápida'], competitors: [], zoneText: 'Madrid capital y Alcobendas', services: 'Urgencias, desatascos, reformas de baño', sector: 'Fontanería' };
const REF: TermFicha = { brands: ['Reformas Levante'], competitors: [], zoneText: 'Valencia y área metropolitana', services: 'Reformas de cocina y baño', sector: 'Reformas' };
const LAB: TermFicha = { brands: ['Abogados Laboral'], competitors: [], zoneText: 'Sevilla y provincia', services: 'Despidos, accidentes laborales', sector: 'Abogados (laboral)' };
const row = (term: string, day: string, x: Partial<TermDayRow> = {}): TermDayRow => ({ source: 'busqueda', campaignNativeId: 'c1', adGroupNativeId: 'g1', term, termNorm: normTerm(term), day, status: null, impressions: 50, clicks: 5, cost: 10, conversions: 0, ...x });
const ctxOf = (x: Partial<TermCtx> = {}): TermCtx => ({ ficha: FONTA, noOfrece: [], protegidos: [], cpl: 40, t: T, stat: null, historyFrom: '2026-08-01', measurementBroken: false, judgeAllowed: true, simHigh: null, ...x });
const aggOf = (rows: TermDayRow[]) => aggregateTerms(rows, { from: '2026-10-29', to: '2026-11-27' }, '2026-11-28');
const base = (ficha: TermFicha) => ({ keywords: new Map(), skipKeys: new Set<string>(), cpl: 40, ficha, protegidos: [] as string[], keywordsKnown: true });
const AJENO: JudgeVerdict = { verdict: 'ajeno', motive: 'otro', confidence: 0.92, reason: 'tienda de bricolaje', model: 'x' };
const RELAC: JudgeVerdict = { verdict: 'relacionado', motive: null, confidence: 0.9, reason: 'cliente', model: 'x' };
const run = (rows: TermDayRow[], ficha: TermFicha, judge: (t: string) => JudgeVerdict | null = () => null) => {
  const aggs = aggOf(rows);
  const classes = [...aggs.values()].map((a) => classify(a, ctxOf({ ficha }), judge(a.termNorm)));
  return buildProposals(classes, aggs, base(ficha), T);
};

describe('Google Ads · D7: palabras que venden en captación local', () => {
  it('«gratis» junto a presupuesto, consulta o valoración es intención de compra', () => {
    expect(freeIsPurchaseIntent('abogado primera consulta gratuita')).toBe(true);
    expect(freeIsPurchaseIntent('presupuesto gratis reforma baño')).toBe(true);
    expect(freeIsPurchaseIntent('presupuesto reforma baño cocina gratis')).toBe(false); // a 4 palabras
    expect(freeIsPurchaseIntent('fontanero gratis')).toBe(false);
    // B5: cuatro palabras más que, con «gratis», son compra en captación local.
    for (const t of ['instalacion gratis aire acondicionado', 'primera cita gratis', 'asesoramiento gratuito', 'informacion gratis reforma']) expect(freeIsPurchaseIntent(t)).toBe(true);
    expect(intentMatch('presupuesto gratis reforma baño', REF, [])).toBeNull();
    expect(intentMatch('reforma cocina valoracion gratuita', REF, [])).toBeNull();
    expect(intentMatch('abogado primera consulta gratuita', LAB, [])).toBeNull();
    expect(intentMatch('fontanero gratis', FONTA, [])).toMatchObject({ motive: 'gratis', fragment: 'gratis' });
    expect(intentMatch('calcular indemnizacion despido gratis', LAB, [])).toMatchObject({ motive: 'gratis' });
    // Otra palabra del léxico en el mismo término sigue contando.
    expect(intentMatch('presupuesto gratis reforma pdf', REF, [])).toMatchObject({ motive: 'gratis', fragment: 'pdf' });
  });
  it('léxico por sector: «salario» y «casero» para un abogado, «segunda mano» para un concesionario', () => {
    expect(intentMatch('reclamar salario impagado abogado', LAB, [])).toBeNull();
    expect(intentMatch('abogado para casero inquilino no paga', LAB, [])).toBeNull();
    expect(intentMatch('sueldo fontanero madrid', FONTA, [])).toMatchObject({ motive: 'empleo_curso', fragment: 'sueldo' });
    expect(intentMatch('remedio casero atasco', FONTA, [])).toMatchObject({ motive: 'gratis', fragment: 'casero' });
    const casa: TermFicha = { ...LAB, sector: 'Inmobiliaria y administración de fincas', services: 'Alquiler y venta de pisos' };
    expect(intentMatch('casero no devuelve fianza', casa, [])).toBeNull();
    const coches: TermFicha = { brands: [], competitors: [], zoneText: 'toda España', services: 'Venta de coches', sector: 'Concesionario de vehículos de ocasión' };
    expect(intentMatch('coches segunda mano diesel', coches, [])).toBeNull();
    expect(intentMatch('coches segunda mano diesel', { ...coches, sector: 'Taller mecánico' }, [])).toMatchObject({ fragment: 'segunda mano' });
  });
  it('una calle con nombre de ciudad no es otra ciudad; los topónimos ambiguos piden preposición', () => {
    expect(intentMatch('fontanero calle valencia madrid', FONTA, [])).toBeNull();
    expect(intentMatch('fontanero c/ valencia madrid', FONTA, [])).toBeNull();
    expect(intentMatch('notaria puerta de toledo', FONTA, [])).toBeNull();
    expect(intentMatch('fontanero avenida de andalucia', FONTA, [])).toBeNull();
    expect(intentMatch('fontanero valencia', FONTA, [])).toMatchObject({ motive: 'fuera_zona', fragment: 'valencia' });
    expect(intentMatch('seat ibiza ruido motor', FONTA, [])).toBeNull();
    expect(intentMatch('fontanero en ibiza', FONTA, [])).toMatchObject({ motive: 'fuera_zona', fragment: 'ibiza' });
    expect(placeCounts('dentista calle valencia barcelona', 'barcelona')).toBe(true);
    expect(placeCounts('dentista calle valencia barcelona', 'valencia')).toBe(false);
  });
  it('conversión fraccionada (< 0,5): no blinda, pero lo que la toca va R2', () => {
    expect(MIN_REAL_CONVERSION).toBe(0.5);
    const frac = aggOf([row('desatascos barcelona', '2026-11-20', { conversions: 0.08 })]).get('desatascos barcelona')!;
    expect(classify(frac, ctxOf()).group).toBe('fuera_zona');
    const real = aggOf([row('desatascos barcelona', '2026-11-20', { conversions: 1 })]).get('desatascos barcelona')!;
    expect(classify(real, ctxOf()).group).toBe('dudoso');
    const r = run([row('fontanero barcelona', '2026-11-20'), row('fontanero barcelona centro', '2026-11-21', { conversions: 0.08 })], FONTA);
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ text: 'barcelona', matchType: 'PHRASE', risk: 'R2', conversions: 0.08 });
    expect(r.proposals[0].evidence.reason).toMatch(/fracción de conversión/);
    const blockedReal = run([row('fontanero barcelona', '2026-11-20'), row('fontanero barcelona centro', '2026-11-21', { conversions: 0.6 })], FONTA);
    expect(blockedReal.proposals.some((p) => p.matchType === 'PHRASE')).toBe(false);
  });
  it('«gratis» y «curso» en frase: R1 solo con 3 términos distintos sin servicios; si bloquea algo bueno, R2', () => {
    const two = run([row('tuberia gratis', '2026-11-20'), row('grifo gratis', '2026-11-20')], FONTA);
    expect(two.proposals.find((p) => p.text === 'gratis')).toMatchObject({ risk: 'R2', matchType: 'PHRASE' });
    // B5 (revisión de la tanda 2): «gratis» sola nunca con un clic, ni con 3 términos sin servicio; la palabra bloquearía
    // también «presupuesto gratis fontanero», que aún no ha salido. Las exactas de cada término no cambian.
    const three = run([row('tuberia gratis', '2026-11-20'), row('grifo gratis', '2026-11-20'), row('fontanero gratis', '2026-11-20')], FONTA);
    const freePhrase = three.proposals.find((p) => p.text === 'gratis');
    expect(freePhrase).toMatchObject({ risk: 'R2', matchType: 'PHRASE' });
    expect(freePhrase!.evidence.reason).toMatch(/presupuesto gratis/);
    // «curso» con 3 términos distintos sin servicio sí sigue en R1 (no es la palabra «gratis»).
    const curso = run([row('curso tuberia', '2026-11-20'), row('curso grifo', '2026-11-20'), row('curso fontanero', '2026-11-20')], FONTA);
    expect(curso.proposals.find((p) => p.text === 'curso')).toMatchObject({ risk: 'R1', matchType: 'PHRASE' });
    const service = run([row('tuberia gratis', '2026-11-20'), row('grifo gratis', '2026-11-20'), row('desatascos gratis', '2026-11-20')], FONTA);
    expect(service.proposals.find((p) => p.text === 'gratis')).toMatchObject({ risk: 'R2' });
    // «madrid» fuera de zona para Valencia, pero también bloquearía «reformas calle madrid valencia» (relacionado).
    const street = run([row('reformas madrid', '2026-11-20'), row('reformas calle madrid valencia', '2026-11-20')], REF, (t) => (t.includes('calle') ? RELAC : null));
    expect(street.proposals.find((p) => p.text === 'madrid')).toMatchObject({ risk: 'R2' });
    expect(street.proposals.find((p) => p.text === 'madrid')!.evidence.reason).toMatch(/calle madrid/);
  });
  it('las palabras de intención de compra nunca son fragmento de n-grama', () => {
    const rows = ['precio tuberia cobre', 'precio grifo monomando', 'precio cisterna', 'precio termo'].map((t) => row(t, '2026-11-20', { cost: 60, clicks: 20 }));
    const r = run(rows, FONTA, () => RELAC);
    expect(r.proposals.some((p) => p.textNorm === 'precio')).toBe(false);
  });
});

describe('Google Ads · D8: el juez ve la cola larga', () => {
  it('un término de 1 clic y 2 € va al juez; con conversiones reales, no', () => {
    expect(T.terminosJuezGastoMin).toBe(0);
    const tail = aggOf([row('pintura leroy merlin', '2026-11-20', { clicks: 1, cost: 2 })]).get('pintura leroy merlin')!;
    expect(judgeEligible(tail, ctxOf({ ficha: REF }), null)).toBe(true);
    const frac = aggOf([row('pintura leroy merlin', '2026-11-20', { clicks: 1, cost: 2, conversions: 0.3 })]).get('pintura leroy merlin')!;
    expect(judgeEligible(frac, ctxOf({ ficha: REF }), null)).toBe(true);
    const conv = aggOf([row('pintura leroy merlin', '2026-11-20', { clicks: 1, cost: 2, conversions: 0.6 })]).get('pintura leroy merlin')!;
    expect(judgeEligible(conv, ctxOf({ ficha: REF }), null)).toBe(false);
  });
  it('la exacta de la cola larga sale R2 (no amplía lo que se aplica con un clic); con gasto de verdad, R1', () => {
    const r = run([row('pintura leroy merlin', '2026-11-20', { clicks: 1, cost: 2 }), row('bricomart horario', '2026-11-20', { clicks: 8, cost: 30 })], REF, () => AJENO);
    expect(r.proposals.find((p) => p.text === 'pintura leroy merlin')).toMatchObject({ matchType: 'EXACT', risk: 'R2', motive: 'juez' });
    expect(r.proposals.find((p) => p.text === 'bricomart horario')).toMatchObject({ matchType: 'EXACT', risk: 'R1' });
  });
  it('3 ajenos con el mismo fragmento: una frase R2 con los tres como evidencia; si otro término con el fragmento es bueno, exactas', () => {
    const tails = ['azulejos leroy merlin', 'pintura leroy merlin', 'grifos leroy merlin'].map((t) => row(t, '2026-11-20', { clicks: 1, cost: 2 }));
    const judge = (t: string) => (t.includes('leroy') && !t.includes('reforma') ? AJENO : RELAC);
    const r = run([...tails, row('reforma cocina valencia', '2026-11-20')], REF, judge);
    const phrase = r.proposals.find((p) => p.matchType === 'PHRASE');
    expect(phrase).toMatchObject({ text: 'leroy merlin', motive: 'juez', risk: 'R2', reviewMonths: 6 });
    expect(phrase!.termNorms.sort()).toEqual(['azulejos leroy merlin', 'grifos leroy merlin', 'pintura leroy merlin']);
    expect(r.proposals.filter((p) => p.matchType === 'EXACT')).toHaveLength(0);
    const impure = run([...tails, row('reforma baño leroy merlin', '2026-11-20')], REF, judge);
    expect(impure.proposals.some((p) => p.matchType === 'PHRASE')).toBe(false);
    expect(impure.proposals.filter((p) => p.matchType === 'EXACT' && p.motive === 'juez')).toHaveLength(3);
    // Revisor: si el gestor sacó la frase, cada término vuelve a su exacta; un término con gasto de verdad conserva su
    // exacta R1 aunque la frase lo incluya.
    const aggs = aggOf([...tails, row('reforma cocina valencia', '2026-11-20')]);
    const classes = [...aggs.values()].map((a) => classify(a, ctxOf({ ficha: REF }), judge(a.termNorm)));
    const out = buildProposals(classes, aggs, { ...base(REF), skipKeys: new Set(['leroy merlin|PHRASE|c1']) }, T);
    expect(out.proposals.filter((p) => p.matchType === 'EXACT' && p.motive === 'juez')).toHaveLength(3);
    const big = run([...tails.slice(0, 2), row('grifos leroy merlin', '2026-11-20', { clicks: 9, cost: 30 })], REF, judge);
    expect(big.proposals.find((p) => p.matchType === 'PHRASE')).toMatchObject({ text: 'leroy merlin', risk: 'R2' });
    expect(big.proposals.find((p) => p.matchType === 'EXACT')).toMatchObject({ text: 'grifos leroy merlin', risk: 'R1' });
    // Nunca un fragmento de intención de compra, aunque lo compartan 3 ajenos.
    const precio = run(['precio leroy', 'precio bricomart', 'precio aki'].map((t) => row(t, '2026-11-20', { clicks: 1, cost: 2 })), REF, () => AJENO);
    expect(precio.proposals.some((p) => p.textNorm === 'precio')).toBe(false);
  });
  it('embeddings solo para ordenar: percentil 10 de la cuenta, sin corte con pocos datos', () => {
    expect(lowSimilarityCut([0.5, 0.6])).toBeNull();
    const v = Array.from({ length: 30 }, (_, i) => i / 30);
    expect(lowSimilarityCut(v)).toBeCloseTo(2 / 30, 5);
  });
});

describe('Google Ads · tanda 2, B3 y B4: qué se pregunta al juez y con quién va', () => {
  // 100 «poco parecidos» (low-*) y 100 de gasto (high-*), con el gasto descendente en el mismo orden.
  const low = Array.from({ length: 100 }, (_, i) => ({ termNorm: `low ${i}`, low: true }));
  const high = Array.from({ length: 100 }, (_, i) => ({ termNorm: `high ${i}`, low: false }));
  const SEED = 'cuenta-1|2026-11-28';

  it('FNV-1a de 32 bits: valores de referencia («» = 0x811c9dc5, «a» = 0xe40c292c)', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
  });

  it('B3: sin mezclar, los 4 primeros lotes de 25 serían todo «poco parecidos»; mezclados, ningún lote pasa de 18 (media 12,5)', () => {
    const ordered = judgeOrder([...low, ...high], (x) => x.low, 200);
    // Orden de prioridad: los 100 poco parecidos (media plaza del tope de 200) y luego los de gasto.
    expect(ordered.slice(0, 100).every((x) => x.low)).toBe(true);
    const q = judgeQueue(ordered, () => false, 200, SEED);
    expect(q).toHaveLength(200);
    const perBatch = Array.from({ length: 8 }, (_, b) => q.slice(b * 25, b * 25 + 25).filter((x) => x.low).length);
    expect(perBatch.reduce((s, n) => s + n, 0)).toBe(100);
    expect(Math.max(...perBatch)).toBeLessThanOrEqual(18);
    // Con esta semilla: 9, 11, 13, 16, 14, 12, 12 y 13 (antes de mezclar: 25, 25, 25, 25, 0, 0, 0, 0).
    expect(perBatch).toEqual([9, 11, 13, 16, 14, 12, 12, 13]);
    // Determinista: misma semilla, mismo orden; otro día, otro reparto (pero los mismos términos).
    expect(judgeQueue(ordered, () => false, 200, SEED)).toEqual(q);
    const other = judgeQueue(ordered, () => false, 200, 'cuenta-1|2026-11-29');
    expect(other).not.toEqual(q);
    expect(new Set(other.map((x) => x.termNorm))).toEqual(new Set(q.map((x) => x.termNorm)));
  });

  it('B4: el tope cuenta solo las preguntas nuevas; con los 200 primeros en caché entran los 100 siguientes de la cola', () => {
    const tail = Array.from({ length: 300 }, (_, i) => ({ termNorm: `t${String(i).padStart(3, '0')}`, low: false }));
    const ordered = judgeOrder(tail, () => false, 200);
    expect(ordered).toHaveLength(300); // antes se cortaba a 200: el resto no entraba nunca
    const cached = new Set(ordered.slice(0, 200).map((x) => x.termNorm));
    const q = judgeQueue(ordered, (n) => cached.has(n), 200, SEED);
    expect(q).toHaveLength(100);
    expect(q.every((x) => !cached.has(x.termNorm))).toBe(true);
    // Con 50 plazas, los 50 primeros sin veredicto según la prioridad (t200…t249), en otro orden.
    const q50 = judgeQueue(ordered, (n) => cached.has(n), 50, SEED);
    expect(q50.map((x) => x.termNorm).sort()).toEqual(Array.from({ length: 50 }, (_, i) => `t${200 + i}`));
    // Tope de seguridad de la consulta de caché.
    expect(judgeOrder(Array.from({ length: 2500 }, (_, i) => i), () => false, 200)).toHaveLength(JUDGE_SELECT_MAX);
  });
});

describe('Google Ads · paquete C: R2 nunca va con un clic', () => {
  const now = new Date('2026-11-29T10:00:00Z');
  const cand = (x: Partial<ApplyCandidate> = {}): ApplyCandidate => ({ id: 'p1', accountId: 'a1', kind: 'negativa', decision: 'aprobada', decidedBy: 1, decidedAt: new Date('2026-11-28T10:00:00Z'), appliedAt: null, batchStatus: 'abierto', text: 'gratis', matchType: 'PHRASE', campaignNativeId: 'c1', ...x });
  it('una R2 aprobada se rechaza; R1 y sin riesgo (anteriores), no', () => {
    expect(checkApplyRequest(['p1'], [cand({ risk: 'R2' })], 100, now)).toMatchObject({ ok: false, error: expect.stringMatching(/a mano/) });
    expect(checkApplyRequest(['p1'], [cand({ risk: 'R1' })], 100, now)).toMatchObject({ ok: true });
    expect(checkApplyRequest(['p1'], [cand()], 100, now)).toMatchObject({ ok: true });
  });
});

describe('Google Ads · examen del juez en modo simulado (prompt v2, migración 0094)', () => {
  const root = path.resolve(__dirname, '..');
  const read = (f: string) => readFileSync(path.join(root, 'lib/db/migrations', f), 'utf8').replace(/\r\n/g, '\n');
  const v1Sql = read('0086_ads_terminos.sql');
  const at = v1Sql.indexOf("'ads_juez_terminos'");
  const blocks = [...v1Sql.slice(at).matchAll(/\$prompt\$([\s\S]*?)\$prompt\$/g)].map((m) => m[1]);
  const [v1System, template] = blocks;
  const v2Sql = read('0094_ads_juez_terminos_v2.sql');
  const pairs = [...v2Sql.matchAll(/\$old(\d)\$([\s\S]*?)\$old\1\$,\s*\$new\1\$([\s\S]*?)\$new\1\$/g)].map((m) => ({ old: m[2], neu: m[3] }));
  const v2System = pairs.reduce((s, p) => s.split(p.old).join(p.neu), v1System);

  it('la v2 aplica sobre la v1 (cada fragmento existe) y dice lo de D7', () => {
    expect(pairs).toHaveLength(3);
    for (const p of pairs) expect(v1System.includes(p.old)).toBe(true);
    expect(v2System).toMatch(/presupuesto, una primera consulta/);
    expect(v2System).toMatch(/«casero» puede ser el arrendador/);
    expect(v2System.endsWith('Responde solo con el JSON pedido.')).toBe(true);
    expect(v2Sql).toMatch(/"version" = 1/);
  });
  it('el examen lleva los ejemplos de D7 como críticos', () => {
    const critical = judgeEvalCases().flatMap((c) => c.terms.filter((t) => t.critical === 'servicio').map((t) => t.t));
    for (const t of ['presupuesto gratis reforma baño', 'abogado primera consulta gratuita', 'reclamar salarios impagados abogado', 'abogado para casero inquilino no paga', 'reforma baño calle colon valencia', 'precio reforma integral piso', 'empresas de reformas valencia opiniones']) expect(critical).toContain(t);
  });
  it('una respuesta correcta aprueba sin críticas falladas; una que bloquea «gratis» suspende por crítica', async () => {
    oracle.careless = false;
    const ok = await JUDGE_EVAL_SUITE.run('t', { system_prompt: v2System, user_prompt_template: template });
    const s = scoreOf(ok.cases);
    expect(ok.cases).toHaveLength(6);
    expect(s.score).toBeGreaterThanOrEqual(JUDGE_EVAL_SUITE.minScore);
    expect(ok.cases.flatMap((c) => c.checks).filter((c) => !c.pass)).toEqual([]);
    oracle.careless = true;
    const bad = await JUDGE_EVAL_SUITE.run('t', { system_prompt: v2System, user_prompt_template: template });
    const failedCritical = bad.cases.flatMap((c) => c.checks).filter((c) => c.name.startsWith('crítico') && !c.pass).map((c) => c.name);
    expect(failedCritical.some((n) => n.includes('presupuesto gratis reforma baño'))).toBe(true);
    expect(failedCritical.some((n) => n.includes('abogado primera consulta gratuita'))).toBe(true);
    oracle.careless = false;
  });
});
