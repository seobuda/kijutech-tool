// Módulo Google Ads · lote de términos: reglas puras (paso 4; diseño §14, con los cambios de la auditoría de §14.12).
// Sin base de datos ni red: normalización, n-gramas, reglas de intención, protecciones, cascada de clasificación,
// propuestas con su comprobación de conflictos (TER-06), hallazgo 9, cierre por historial, salida para pegar y CSV.
// Pruebas en tests/ads-terminos.test.ts.
//
// Protecciones (auditoría G1):
//  - DURA (marca, lista «protegidos», ≥ 2 conversiones en 90 días con CPA ≤ CPL máximo): nunca se propone nada que la
//    toque, y ninguna negativa de frase puede bloquear un término así (ni uno con conversiones, ni una palabra clave activa).
//  - BLANDA (contiene un servicio de la ficha o la similitud de embeddings es alta): solo evita el juez y la negativa
//    estadística. Una regla de intención con evidencia concreta (lugar fuera de zona, empleo) le gana.
import { classifyTerm as brandClass, hasPhrase, nationalZone, norm, placesIn, zoneServes } from '@/lib/ads/audit-rules';
import { addDays } from '@/lib/ads/rules';
import { money, type FindingDraft, type RuleResult } from '@/lib/ads/finding-rules';
import { termVerdict, type StatVerdict } from '@/lib/ads/term-stats';
import type { InfoGroup, TermMotive } from '@/lib/ads/term-labels';
import type { Thresholds } from '@/lib/ads/thresholds';

// --- Normalización y n-gramas ---------------------------------------------------------------------------------------------

/** Minúsculas, sin tildes (la ñ se conserva: «año» no es «ano»), sin signos y con espacios simples (auditoría I7). */
export function normTerm(s: string | null | undefined): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ñ/g, '\u0001')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\u0001/g, 'ñ')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim()
    .slice(0, 300);
}

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'y', 'a', 'al', 'para', 'por', 'con', 'sin', 'un', 'una', 'unos', 'unas', 'que', 'se', 'mi', 'me', 'tu', 'su', 'o', 'es', 'mas', 'muy', 'cerca', 'como', 'donde', 'cual', 'cuanto', 'lo', 'le']);

/** Fragmentos de 1 a 3 palabras (sin palabras vacías sueltas ni fragmentos que empiezan o acaban en una). */
export function ngrams(termNormalized: string, maxN = 3): string[] {
  const w = termNormalized.split(' ').filter(Boolean);
  const out = new Set<string>();
  for (let n = 1; n <= maxN; n++) {
    for (let i = 0; i + n <= w.length; i++) {
      const g = w.slice(i, i + n);
      if (STOP.has(g[0]) || STOP.has(g[g.length - 1])) continue;
      if (n === 1 && g[0].length < 3) continue;
      out.add(g.join(' '));
    }
  }
  return [...out];
}

/** ¿La negativa (texto, concordancia) bloquea este término? Frase: las palabras seguidas dentro; exacta: igual. */
export function negativeBlocks(negNorm: string, match: 'EXACT' | 'PHRASE', termNormalized: string): boolean {
  if (!negNorm) return false;
  return match === 'EXACT' ? negNorm === termNormalized : ` ${termNormalized} `.includes(` ${negNorm} `);
}

// --- Datos agregados por término ------------------------------------------------------------------------------------------

export type TermDayRow = { source: 'busqueda' | 'pmax'; campaignNativeId: string; adGroupNativeId: string; term: string; termNorm: string; day: string; status: string | null; impressions: number; clicks: number; cost: number; conversions: number };
type Sum = { cost: number; clicks: number; conv: number };
const zero = (): Sum => ({ cost: 0, clicks: 0, conv: 0 });
const addTo = (s: Sum, r: { cost: number; clicks: number; conversions: number }) => {
  s.cost += r.cost;
  s.clicks += r.clicks;
  s.conv += r.conversions;
};

export type TermAgg = {
  termNorm: string;
  /** El texto original con más gasto (lo que se pega en Google Ads, auditoría I7). */
  display: string;
  sources: Set<string>;
  /** Estado de Google: ya es palabra clave o ya está excluido (fuera del lote, auditoría G2). */
  googleStatus: string | null;
  firstSeen: string;
  lastSeen: string;
  win: Sum & { impressions: number };
  win90: Sum;
  /** Todo lo guardado (su «vida» en la herramienta). */
  life: Sum;
  /** Su vida sin los últimos días, cuyas conversiones aún no han madurado (5.4): lo que usa la estadística. */
  lifeMature: Sum & { searchOnly: boolean };
  byCampaign: Map<string, Sum>;
  /** Clics medios por semana activa (para la simulación previa). */
  weeklyClicks: number;
};

const SKIP_STATUS = new Set(['ADDED', 'EXCLUDED', 'ADDED_EXCLUDED']);

export function aggregateTerms(rows: TermDayRow[], win: { from: string; to: string }, today: string, matureDays = 3): Map<string, TermAgg> {
  const out = new Map<string, TermAgg>();
  const from90 = addDays(today, -90);
  const matureTo = addDays(today, -1 - matureDays);
  const rawCost = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.termNorm) continue;
    let a = out.get(r.termNorm);
    if (!a) {
      a = { termNorm: r.termNorm, display: r.term, sources: new Set(), googleStatus: null, firstSeen: r.day, lastSeen: r.day, win: { ...zero(), impressions: 0 }, win90: zero(), life: zero(), lifeMature: { ...zero(), searchOnly: true }, byCampaign: new Map(), weeklyClicks: 0 };
      out.set(r.termNorm, a);
    }
    a.sources.add(r.source);
    if (r.status && SKIP_STATUS.has(r.status) && r.source === 'busqueda') a.googleStatus = r.status;
    if (r.day < a.firstSeen) a.firstSeen = r.day;
    if (r.day > a.lastSeen) a.lastSeen = r.day;
    addTo(a.life, r);
    if (r.day <= matureTo && r.source === 'busqueda') addTo(a.lifeMature, r);
    if (r.day >= from90) addTo(a.win90, r);
    if (r.day >= win.from && r.day <= win.to) {
      addTo(a.win, r);
      a.win.impressions += r.impressions;
      const c = a.byCampaign.get(r.campaignNativeId) ?? a.byCampaign.set(r.campaignNativeId, zero()).get(r.campaignNativeId)!;
      addTo(c, r);
    }
    const m = rawCost.get(r.termNorm) ?? rawCost.set(r.termNorm, new Map()).get(r.termNorm)!;
    m.set(r.term, (m.get(r.term) ?? 0) + r.cost);
  }
  for (const a of out.values()) {
    const m = rawCost.get(a.termNorm)!;
    a.display = [...m].sort((x, y) => y[1] - x[1])[0][0];
    a.lifeMature.searchOnly = !a.sources.has('pmax') || a.sources.has('busqueda');
    const weeks = Math.max(1, Math.ceil((Date.parse(`${a.lastSeen}T12:00:00Z`) - Date.parse(`${a.firstSeen}T12:00:00Z`)) / (7 * 86_400_000)) + 1);
    a.weeklyClicks = a.life.clicks / weeks;
  }
  return out;
}

// --- Reglas de intención --------------------------------------------------------------------------------------------------

type Lex = { w: string; phrase: boolean };
/** Empleo: «trabajo» y «trabajos» van en exacta (frase bloquearía «trabajos de reforma»). */
const EMPLEO: Lex[] = [
  { w: 'empleo', phrase: true },
  { w: 'empleos', phrase: true },
  { w: 'oferta de empleo', phrase: true },
  { w: 'ofertas de trabajo', phrase: true },
  { w: 'oposiciones', phrase: true },
  { w: 'oposicion', phrase: true },
  { w: 'infojobs', phrase: true },
  { w: 'sueldo', phrase: true },
  { w: 'salario', phrase: true },
  { w: 'vacantes', phrase: true },
  { w: 'curriculum', phrase: true },
  { w: 'practicas', phrase: false },
  { w: 'trabajo', phrase: false },
  { w: 'trabajar de', phrase: false },
  { w: 'trabajar en', phrase: false },
  { w: 'cuanto cobra', phrase: false },
  { w: 'cuanto gana', phrase: false }
];
const CURSO: Lex[] = [
  { w: 'curso', phrase: true },
  { w: 'cursos', phrase: true },
  { w: 'formacion', phrase: true },
  { w: 'master', phrase: true },
  { w: 'temario', phrase: true },
  { w: 'certificado de profesionalidad', phrase: true },
  { w: 'aprender a', phrase: false }
];
const GRATIS: Lex[] = [
  { w: 'gratis', phrase: true },
  { w: 'gratuito', phrase: true },
  { w: 'gratuita', phrase: true },
  { w: 'gratuitos', phrase: true },
  { w: 'casero', phrase: true },
  { w: 'casera', phrase: true },
  { w: 'segunda mano', phrase: true },
  { w: 'wallapop', phrase: true },
  { w: 'milanuncios', phrase: true },
  { w: 'tutorial', phrase: true },
  { w: 'pdf', phrase: true },
  { w: 'hazlo tu mismo', phrase: true },
  { w: 'youtube', phrase: true },
  { w: 'plantilla', phrase: false }
];
const DIY = /^como (arreglar|reparar|desatascar|hacer|instalar|cambiar|quitar|limpiar|montar|poner|calcular|blanquear)\b/;
const INFO: Lex[] = [
  { w: 'que es', phrase: false },
  { w: 'significado', phrase: false },
  { w: 'definicion', phrase: false },
  { w: 'wikipedia', phrase: false }
];
const TRAINING_BUSINESS = /(academ|formaci|escuela|curso|clase|autoescuela|universidad|colegio|idioma|ingl[eé]s|oposicion)/i;

export type TermFicha = { brands: string[]; competitors: string[]; zoneText: string; services: string | null; sector: string | null };
export type IntentHit = { motive: Exclude<TermMotive, 'juez' | 'ngrama' | 'sin_resultado' | 'revisar_negativa'>; fragment: string; phrase: boolean; reason: string };

/** Partes de los servicios de la ficha («Implantes, ortodoncia y limpieza» → implantes · ortodoncia · limpieza). */
export function serviceParts(services: string | null | undefined): string[] {
  return String(services ?? '')
    .split(/[,;\n/]|\sy\s|\se\s/)
    .map((s) => normTerm(s))
    .filter((s) => s.length >= 5);
}

/** Primera regla de intención que salta (código; TER-01 paso 1). Una palabra que está en los servicios no cuenta. */
export function intentMatch(termNormalized: string, ficha: TermFicha | null, noOfrece: string[]): IntentHit | null {
  const servicesN = ` ${normTerm(ficha?.services)} `;
  const inServices = (w: string) => servicesN.includes(` ${w} `);
  const has = (w: string) => ` ${termNormalized} `.includes(` ${w} `);
  if (ficha?.zoneText && !nationalZone(ficha.zoneText)) {
    for (const p of placesIn(termNormalized)) {
      if (!zoneServes(ficha.zoneText, p)) return { motive: 'fuera_zona', fragment: normTerm(p.name), phrase: true, reason: `nombra ${p.name}, fuera de la zona (${ficha.zoneText})` };
    }
  }
  for (const n of noOfrece) if (n && has(n)) return { motive: 'no_ofrece', fragment: n, phrase: true, reason: `«${n}» está en la lista de lo que no ofrece` };
  for (const l of EMPLEO) if (has(l.w) && !inServices(l.w)) return { motive: 'empleo_curso', fragment: l.w, phrase: l.phrase, reason: `busca empleo («${l.w}»)` };
  const training = TRAINING_BUSINESS.test(`${ficha?.sector ?? ''} ${ficha?.services ?? ''}`);
  if (!training) for (const l of CURSO) if (has(l.w) && !inServices(l.w)) return { motive: 'empleo_curso', fragment: l.w, phrase: l.phrase, reason: `busca formación («${l.w}»)` };
  for (const l of GRATIS) if (has(l.w) && !inServices(l.w)) return { motive: 'gratis', fragment: l.w, phrase: l.phrase, reason: `busca algo gratis o casero («${l.w}»)` };
  if (DIY.test(termNormalized)) return { motive: 'gratis', fragment: termNormalized, phrase: false, reason: 'quiere hacerlo él mismo («cómo …»)' };
  for (const l of INFO) if (has(l.w)) return { motive: 'informativo', fragment: termNormalized, phrase: false, reason: `busca información («${l.w}»)` };
  if (ficha && brandClass(termNormalized, ficha.brands, ficha.competitors) === 'competidor') return { motive: 'competidor', fragment: termNormalized, phrase: false, reason: 'nombra a un competidor de la ficha' };
  return null;
}

/** Protección dura (TER-05): marca, lista «protegidos» o ≥ 2 conversiones en 90 días con CPA ≤ CPL máximo. */
export function hardProtection(a: Pick<TermAgg, 'termNorm' | 'win90'>, ficha: TermFicha | null, protegidos: string[], cpl: number | null): string | null {
  if (ficha && brandClass(a.termNorm, ficha.brands.filter((b) => norm(b).length >= 3), []) === 'marca') return 'marca';
  if (ficha && ficha.brands.some((b) => norm(b).length >= 3 && norm(b).length < 4 && hasPhrase(a.termNorm, b))) return 'marca';
  if (protegidos.some((p) => p && ` ${a.termNorm} `.includes(` ${p} `))) return 'protegido a mano';
  if (a.win90.conv >= 2 && (cpl === null || a.win90.cost / a.win90.conv <= cpl)) return `${Math.round(a.win90.conv * 10) / 10} conversiones en 90 días${cpl !== null ? ' con CPA dentro del objetivo' : ''}`;
  return null;
}

// --- Cascada --------------------------------------------------------------------------------------------------------------

export type JudgeVerdict = { verdict: 'relacionado' | 'ajeno' | 'dudoso'; motive: string | null; confidence: number; reason: string; model: string | null };

export type TermCtx = {
  ficha: TermFicha | null;
  noOfrece: string[];
  protegidos: string[];
  cpl: number | null;
  t: Thresholds;
  /** Estadística: null si la simulación previa no la habilitó en esta cuenta. */
  stat: { rho: number; threshold: number } | null;
  historyFrom: string | null;
  measurementBroken: boolean;
  /** ¿Puede trabajar el juez? (examen aprobado, tope, proveedor). */
  judgeAllowed: boolean;
  /** Umbral de similitud «alta» (relativo a la cuenta; null = sin embeddings). */
  simHigh: number | null;
};

export type TermClass = {
  termNorm: string;
  group: TermMotive | InfoGroup | 'ok' | 'fuera';
  method: 'regla' | 'juez' | 'estadistica' | 'proteccion' | 'ninguno';
  reason: string;
  hit?: IntentHit;
  protectedReason?: string;
  soft?: string | null;
  wantsJudge?: boolean;
  judge?: JudgeVerdict | null;
  stat?: StatVerdict | null;
};

const PHONE_OR_MAIL = /(\d[\s.-]?){7,}|@/;

/** ¿Puede ir al juez? Sin conversiones, sin protección blanda, con gasto mínimo, corto y sin teléfonos ni correos. */
export function judgeEligible(a: TermAgg, ctx: TermCtx, soft: string | null): boolean {
  if (a.life.conv > 0 || soft || ctx.measurementBroken) return false;
  if (a.display.length > 80 || PHONE_OR_MAIL.test(a.display)) return false;
  if (ctx.cpl) return a.win.cost >= ctx.t.terminosJuezGastoMin * ctx.cpl;
  return a.win.clicks >= 3;
}

/** Clasifica un término (TER-01). Sin `judge`, los que lo querrían salen con `wantsJudge` y siguen a la estadística. */
export function classify(a: TermAgg, ctx: TermCtx, judge?: JudgeVerdict | null, similarity?: number | null): TermClass {
  const base = { termNorm: a.termNorm };
  if (a.googleStatus) return { ...base, group: 'fuera', method: 'ninguno', reason: a.googleStatus === 'ADDED' ? 'ya es palabra clave' : 'Google ya lo excluye' };
  const hard = hardProtection(a, ctx.ficha, ctx.protegidos, ctx.cpl);
  if (hard) return { ...base, group: 'protegido', method: 'proteccion', reason: hard, protectedReason: hard };
  const hit = intentMatch(a.termNorm, ctx.ficha, ctx.noOfrece);
  if (hit) {
    if (a.life.conv > 0) return { ...base, group: 'dudoso', method: 'regla', reason: `${hit.reason}, pero convirtió ${Math.round(a.life.conv * 10) / 10} veces: decide tú`, hit };
    return { ...base, group: hit.motive, method: 'regla', reason: hit.reason, hit };
  }
  const service = serviceParts(ctx.ficha?.services).find((s) => ` ${a.termNorm} `.includes(` ${s} `));
  const soft = service ? `contiene el servicio «${service}»` : similarity !== null && similarity !== undefined && ctx.simHigh !== null && similarity >= ctx.simHigh ? `muy parecido a los servicios (${similarity.toFixed(2)})` : null;
  let judged: JudgeVerdict | null = null;
  let wantsJudge = false;
  if (judgeEligible(a, ctx, soft)) {
    if (judge && ctx.judgeAllowed) {
      judged = judge;
      if (judge.verdict === 'ajeno' && judge.confidence >= ctx.t.terminosJuezConfianza) return { ...base, group: 'juez', method: 'juez', reason: judge.reason, judge };
      if (judge.verdict !== 'relacionado') return { ...base, group: 'dudoso', method: 'juez', reason: `el juez duda: ${judge.reason}`, judge };
    } else wantsJudge = true;
  }
  // Estadística (5.3): solo Búsqueda, con la historia completa, con la medición sana y con la regla habilitada por la simulación.
  let stat: StatVerdict | null = null;
  const cut = ctx.historyFrom !== null && a.firstSeen <= ctx.historyFrom;
  if (ctx.stat && ctx.cpl && !ctx.measurementBroken && a.lifeMature.searchOnly && !cut) {
    stat = termVerdict(ctx.stat.rho, ctx.cpl, ctx.stat.threshold, a.lifeMature.clicks, a.lifeMature.conv, a.lifeMature.cost);
    // La escalera de gasto (cara de calcular) solo para lo que se enseña: negativa o vigilar.
    if (stat && stat.action !== 'nada') stat = termVerdict(ctx.stat.rho, ctx.cpl, ctx.stat.threshold, a.lifeMature.clicks, a.lifeMature.conv, a.lifeMature.cost, true);
  }
  const common = { judge: judged, stat, soft, wantsJudge };
  if (stat?.action === 'negativa' && a.life.conv > 0) return { ...base, ...common, group: 'vigilar', method: 'estadistica', reason: `la estadística lo cortaría (${stat.spendX} × CPL con ${Math.round(a.life.conv * 10) / 10} conversiones), pero lo que convierte nunca se propone como negativa: decide tú` };
  if (stat?.action === 'negativa') {
    if (soft) return { ...base, ...common, group: 'vigilar', method: 'estadistica', reason: `la estadística lo cortaría (${stat.spendX} × CPL sin resultado), pero ${soft}: no se propone` };
    return { ...base, ...common, group: 'sin_resultado', method: 'estadistica', reason: `${stat.spendX} × el CPL máximo con ${Math.round(a.lifeMature.conv * 10) / 10} conversiones: P(CPA > 1,5 × objetivo) = ${Math.round(stat.pBad * 100)} %` };
  }
  if (stat?.action === 'vigilar') return { ...base, ...common, group: 'vigilar', method: 'estadistica', reason: `P(cumple el objetivo) = ${Math.round(stat.pMeets * 100)} %; aún sin datos para cortarlo (${stat.spendX} × CPL)` };
  return { ...base, ...common, group: 'ok', method: 'ninguno', reason: soft ?? (cut ? 'historia cortada: visto ya el primer día descargado' : 'sin nada que proponer') };
}

// --- Propuestas -----------------------------------------------------------------------------------------------------------

export type ProposalDraft = {
  kind: 'negativa' | 'revisar_negativa';
  motive: TermMotive;
  risk: 'R1' | 'R2';
  text: string;
  textNorm: string;
  matchType: 'EXACT' | 'PHRASE';
  level: 'campana';
  campaignNativeId: string | null;
  termNorms: string[];
  cost: number;
  clicks: number;
  conversions: number;
  reviewMonths: number | null;
  evidence: { reason: string; terms: { term: string; cost: number; clicks: number; conv: number; reason: string; judge?: JudgeVerdict | null }[]; stat?: StatVerdict | null };
};

export const proposalKey = (p: { textNorm?: string; text: string; matchType: string; campaignNativeId: string | null }) => `${p.textNorm ?? normTerm(p.text)}|${p.matchType}|${p.campaignNativeId ?? ''}`;

export type BuildCtx = {
  /** Palabras clave positivas activas por campaña (texto normalizado y concordancia), para TER-06 (auditoría G2). */
  keywords: Map<string, { text: string; match: string }[]>;
  /** Claves de propuestas sacadas por el gestor en los últimos 90 días o ya aplicadas: no se vuelven a proponer. */
  skipKeys: Set<string>;
  cpl: number | null;
  ficha: TermFicha | null;
  /** Lista «protegidos» de la cuenta (protección dura). */
  protegidos: string[];
  /** ¿Hay palabras clave activas descargadas y al día? Sin ellas no se proponen frases ni fragmentos (revisor, 5). */
  keywordsKnown: boolean;
};

export type BuildResult = { proposals: ProposalDraft[]; blocked: { text: string; campaignNativeId: string; by: string }[]; skipped: number };

/** ¿Bloquearía la negativa algo que no se puede tocar? (TER-06: protegidos duros, términos con conversiones, palabras clave activas). */
function conflict(negNorm: string, match: 'EXACT' | 'PHRASE', campaign: string, untouchable: string[], ctx: BuildCtx): string | null {
  const t = untouchable.find((u) => negativeBlocks(negNorm, match, u));
  if (t) return `bloquearía «${t}»`;
  const kw = (ctx.keywords.get(campaign) ?? []).find((k) => negativeBlocks(negNorm, match, k.text));
  if (kw) return `bloquearía la palabra clave «${kw.text}»`;
  return null;
}

/** Original de un fragmento dentro del texto del término (con sus tildes), o el normalizado si no se encuentra. */
function originalFragment(display: string, fragNorm: string): string {
  const words = display.split(/\s+/);
  const n = fragNorm.split(' ').length;
  for (let i = 0; i + n <= words.length; i++) {
    const cand = words.slice(i, i + n).join(' ');
    if (normTerm(cand) === fragNorm) return cand.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  }
  return fragNorm;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Propuestas del lote: frases por motivo y fragmento (una por campaña donde gastaron), exactas por término (juez,
 * estadística, competidor y las palabras ambiguas), n-gramas sin resultado (R2). Cada una pasa por los conflictos.
 */
export function buildProposals(classes: TermClass[], aggs: Map<string, TermAgg>, ctx: BuildCtx, t: Thresholds): BuildResult {
  // Intocables (TER-06): TODOS los términos guardados con conversiones o protección dura, gasten o no en la ventana y
  // aunque Google ya los marque como palabra clave o excluidos (revisor, grave 1).
  const untouchable = [...aggs.values()].filter((a) => a.life.conv > 0 || hardProtection(a, ctx.ficha, ctx.protegidos, ctx.cpl)).map((a) => a.termNorm);
  const untouchableSet = new Set(untouchable);
  const proposals: ProposalDraft[] = [];
  const blocked: BuildResult['blocked'] = [];
  let skipped = 0;
  const covered = new Set<string>();
  const push = (p: ProposalDraft) => {
    if (ctx.skipKeys.has(proposalKey(p))) {
      skipped++;
      return;
    }
    proposals.push(p);
  };
  const termLine = (c: TermClass, a: TermAgg, campaign: string | null) => {
    const s = campaign ? (a.byCampaign.get(campaign) ?? zero()) : a.win;
    return { term: a.display, cost: r2(s.cost), clicks: s.clicks, conv: r2(s.conv), reason: c.reason, ...(c.judge ? { judge: c.judge } : {}) };
  };

  // 1. Frases por motivo y fragmento.
  const phraseGroups = new Map<string, { motive: TermMotive; frag: string; items: TermClass[] }>();
  for (const c of classes) {
    if (!c.hit || !c.hit.phrase || c.group !== c.hit.motive || !ctx.keywordsKnown) continue;
    const k = `${c.hit.motive}|${c.hit.fragment}`;
    (phraseGroups.get(k) ?? phraseGroups.set(k, { motive: c.hit.motive, frag: c.hit.fragment, items: [] }).get(k)!).items.push(c);
  }
  const exactQueue: TermClass[] = [];
  for (const g of phraseGroups.values()) {
    const camps = new Set(g.items.flatMap((c) => [...(aggs.get(c.termNorm)?.byCampaign.keys() ?? [])]));
    const display = originalFragment(aggs.get(g.items[0].termNorm)!.display, g.frag);
    for (const camp of camps) {
      const items = g.items.filter((c) => (aggs.get(c.termNorm)?.byCampaign.get(camp)?.cost ?? 0) > 0);
      if (!items.length) continue;
      const why = conflict(g.frag, 'PHRASE', camp, untouchable, ctx);
      if (why) {
        blocked.push({ text: `"${display}"`, campaignNativeId: camp, by: why });
        // La frase no puede ir: cada término va en exacta (si tampoco choca).
        exactQueue.push(...items);
        continue;
      }
      const lines = items.map((c) => termLine(c, aggs.get(c.termNorm)!, camp));
      push({ kind: 'negativa', motive: g.motive, risk: 'R1', text: display, textNorm: g.frag, matchType: 'PHRASE', level: 'campana', campaignNativeId: camp, termNorms: items.map((c) => c.termNorm), cost: r2(lines.reduce((s, x) => s + x.cost, 0)), clicks: lines.reduce((s, x) => s + x.clicks, 0), conversions: 0, reviewMonths: null, evidence: { reason: items[0].reason, terms: lines } });
      items.forEach((c) => covered.add(`${c.termNorm}|${camp}`));
    }
  }

  // 2. Exactas por término y campaña.
  const exactMotives = new Set<string>(['juez', 'sin_resultado', 'competidor', 'informativo', 'empleo_curso', 'gratis', 'no_ofrece', 'fuera_zona']);
  const exactCandidates = [...classes.filter((c) => exactMotives.has(c.group) && !(c.hit?.phrase && c.group === c.hit.motive && ctx.keywordsKnown)), ...exactQueue];
  for (const c of exactCandidates) {
    const a = aggs.get(c.termNorm);
    // Segunda barrera (revisor, grave 2): nunca una exacta sobre un término con conversiones o protegido.
    if (!a || untouchableSet.has(a.termNorm)) continue;
    for (const [camp, s] of a.byCampaign) {
      if (s.cost <= 0 || covered.has(`${c.termNorm}|${camp}`)) continue;
      const why = conflict(a.termNorm, 'EXACT', camp, untouchable.filter((u) => u !== a.termNorm), ctx);
      if (why) {
        blocked.push({ text: `[${a.display}]`, campaignNativeId: camp, by: why });
        continue;
      }
      const motive = c.group as TermMotive;
      push({ kind: 'negativa', motive, risk: 'R1', text: a.display.toLowerCase(), textNorm: a.termNorm, matchType: 'EXACT', level: 'campana', campaignNativeId: camp, termNorms: [a.termNorm], cost: r2(s.cost), clicks: s.clicks, conversions: r2(s.conv), reviewMonths: motive === 'sin_resultado' || motive === 'juez' ? 6 : null, evidence: { reason: c.reason, terms: [termLine(c, a, camp)], ...(c.stat ? { stat: c.stat } : {}) } });
      covered.add(`${c.termNorm}|${camp}`);
    }
  }

  // 3. N-gramas sin resultado (TER-03): fragmento con ≥ 3 términos, gasto ≥ k × CPL, ninguna conversión en ningún término
  //    que lo contenga, que no está en los servicios, ni en la marca o la zona, ni bloquea nada intocable. R2.
  if (ctx.cpl && ctx.keywordsKnown) {
    const servicesN = ` ${normTerm(ctx.ficha?.services)} ${normTerm(ctx.ficha?.brands.join(' '))} ${normTerm(ctx.ficha?.zoneText)} `;
    const frag = new Map<string, { terms: Set<string>; cost: number; clicks: number; conv: number }>();
    for (const a of aggs.values()) {
      if (a.googleStatus) continue;
      for (const g of ngrams(a.termNorm, 2)) {
        const f = frag.get(g) ?? frag.set(g, { terms: new Set(), cost: 0, clicks: 0, conv: 0 }).get(g)!;
        f.terms.add(a.termNorm);
        f.cost += a.win.cost;
        f.clicks += a.win.clicks;
        f.conv += a.life.conv;
      }
    }
    const candidates = [...frag].filter(([g, f]) => f.terms.size >= t.terminosNgramaMinTerminos && f.cost >= t.terminosNgramaFactorCpl * ctx.cpl! && f.conv === 0 && !servicesN.includes(` ${g} `)).sort((x, y) => y[1].cost - x[1].cost);
    const usedTerms = new Set<string>();
    for (const [g, f] of candidates.slice(0, 10)) {
      const terms = [...f.terms].filter((x) => !usedTerms.has(x) && ![...covered].some((k) => k.startsWith(`${x}|`)));
      if (terms.length < t.terminosNgramaMinTerminos) continue;
      const camps = new Set(terms.flatMap((x) => [...(aggs.get(x)?.byCampaign.keys() ?? [])]));
      for (const camp of camps) {
        const items = terms.filter((x) => (aggs.get(x)?.byCampaign.get(camp)?.cost ?? 0) > 0);
        if (!items.length) continue;
        const why = conflict(g, 'PHRASE', camp, untouchable, ctx);
        if (why) {
          blocked.push({ text: `"${g}"`, campaignNativeId: camp, by: why });
          continue;
        }
        const lines = items.map((x) => {
          const a = aggs.get(x)!;
          const s = a.byCampaign.get(camp)!;
          return { term: a.display, cost: r2(s.cost), clicks: s.clicks, conv: 0, reason: `contiene «${g}»` };
        });
        push({ kind: 'negativa', motive: 'ngrama', risk: 'R2', text: originalFragment(aggs.get(items[0])!.display, g), textNorm: g, matchType: 'PHRASE', level: 'campana', campaignNativeId: camp, termNorms: items, cost: r2(lines.reduce((s, x) => s + x.cost, 0)), clicks: lines.reduce((s, x) => s + x.clicks, 0), conversions: 0, reviewMonths: 6, evidence: { reason: `«${g}» aparece en ${f.terms.size} términos con ${r2(f.cost)} de gasto y ninguna conversión`, terms: lines } });
      }
      terms.forEach((x) => usedTerms.add(x));
    }
  }
  return { proposals, blocked, skipped };
}

// --- Gasto oculto por privacidad (9.2) ------------------------------------------------------------------------------------

/** Por campaña de Búsqueda: coste de la campaña (solo días cubiertos) menos el coste de sus términos visibles esos días. */
export function hiddenSpend(campaignDaily: { campaignNativeId: string; day: string; cost: number; channelType: string | null }[], termRows: TermDayRow[], covered: Set<string>, win: { from: string; to: string }): { total: number; hidden: number; share: number | null; byCampaign: { campaignNativeId: string; total: number; hidden: number }[] } {
  const camp = new Map<string, { total: number; visible: number }>();
  for (const d of campaignDaily) {
    if (d.channelType !== 'SEARCH' || !covered.has(d.day) || d.day < win.from || d.day > win.to) continue;
    const c = camp.get(d.campaignNativeId) ?? camp.set(d.campaignNativeId, { total: 0, visible: 0 }).get(d.campaignNativeId)!;
    c.total += d.cost;
  }
  for (const r of termRows) {
    if (r.source !== 'busqueda' || !covered.has(r.day) || r.day < win.from || r.day > win.to) continue;
    const c = camp.get(r.campaignNativeId);
    if (c) c.visible += r.cost;
  }
  const byCampaign = [...camp].map(([id, c]) => ({ campaignNativeId: id, total: r2(c.total), hidden: r2(Math.max(0, c.total - c.visible)) }));
  const total = r2(byCampaign.reduce((s, x) => s + x.total, 0));
  const hidden = r2(byCampaign.reduce((s, x) => s + x.hidden, 0));
  return { total, hidden, share: total > 0 ? Math.round((hidden / total) * 1000) / 1000 : null, byCampaign };
}

// --- Hallazgo 9: un término nuevo se come el gasto del día (control diario) -----------------------------------------------

export type NewTermInput = {
  accountId: string;
  currency: string | null;
  today: string;
  rows: TermDayRow[];
  /** Gasto de la cuenta por día (ads_daily_campaign) y días cubiertos. */
  accountCost: Map<string, number>;
  covered: Set<string>;
  firstSeen: Map<string, string>;
  protectedTerms: Set<string>;
  historyFrom: string | null;
  cpl: number | null;
  sourceOk: boolean;
  campaignNames: Map<string, string>;
  t: Thresholds;
};

export function ruleNewTermEatsSpend(x: NewTermInput): RuleResult {
  if (!x.sourceOk) return { outcome: 'no_comprobado', reason: 'Términos de búsqueda: sin datos al día', findings: [], dataThrough: null };
  if (!x.historyFrom || x.historyFrom > addDays(x.today, -37)) return { outcome: 'no_comprobado', reason: 'menos de 37 días de términos guardados: no se sabe qué término es nuevo', findings: [], dataThrough: null };
  const days = [1, 2, 3].map((i) => addDays(x.today, -i)).filter((d) => x.covered.has(d));
  if (!days.length) return { outcome: 'no_comprobado', reason: 'los 3 últimos días no están completos', findings: [], dataThrough: null };
  const floor = Math.max(x.t.sueloMoneda, x.cpl ? 0.5 * x.cpl : 0);
  const findings: FindingDraft[] = [];
  const seen = new Set<string>();
  for (const day of days) {
    const total = x.accountCost.get(day) ?? 0;
    if (total <= 0) continue;
    const byTerm = new Map<string, { cost: number; conv: number; campaigns: Set<string>; display: string; status: string | null }>();
    for (const r of x.rows) {
      if (r.day !== day) continue;
      const b = byTerm.get(r.termNorm) ?? byTerm.set(r.termNorm, { cost: 0, conv: 0, campaigns: new Set(), display: r.term, status: null }).get(r.termNorm)!;
      b.cost += r.cost;
      b.conv += r.conversions;
      b.campaigns.add(r.campaignNativeId);
      if (r.status && SKIP_STATUS.has(r.status)) b.status = r.status;
    }
    for (const [term, b] of byTerm) {
      if (seen.has(term) || b.status || b.conv > 0 || x.protectedTerms.has(term)) continue;
      const first = x.firstSeen.get(term);
      if (!first || first < addDays(x.today, -7)) continue;
      const share = b.cost / total;
      if (share < x.t.terminosNuevoPctDia || b.cost < floor) continue;
      seen.add(term);
      const camps = [...b.campaigns].map((c) => x.campaignNames.get(c) ?? c).join(', ');
      findings.push({
        kind: 'termino_come_gasto',
        scope: 'cuenta',
        campaignNativeId: b.campaigns.size === 1 ? [...b.campaigns][0] : null,
        causeKey: `termino:${x.accountId}:${term}`.slice(0, 300),
        channel: 'parte',
        recipient: 'gestor',
        severity: share >= 0.4 ? 'alta' : 'media',
        fyi: false,
        title: `El término nuevo «${b.display}» se llevó el ${Math.round(share * 100)} % del gasto del ${day} sin convertir`,
        lines: [`${money(b.cost, x.currency)} de ${money(total, x.currency)} ese día, en ${camps}. Visto por primera vez el ${first}.`, 'Qué hacer: míralo en el lote de términos de la cuenta y, si es ajeno, añade la negativa exacta a mano en Google Ads.'],
        data: { term, display: b.display, day, cost: r2(b.cost), share: Math.round(share * 1000) / 1000, firstSeen: first, href: `/dashboard/ads/cuentas/${x.accountId}/terminos` },
        exposure: r2(b.cost),
        confidence: 'alta'
      });
    }
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: null, findings, dataThrough: days[0] };
}

// --- Cierre automático por el historial de cambios ------------------------------------------------------------------------

export type ChangeLike = { eventResourceName: string; changeAt: Date; userEmail: string | null; resourceType: string | null; operation: string | null; campaignNativeId: string | null; newValue: Record<string, unknown> | null };

/** Negativa creada en un evento del historial (criterio de campaña o de grupo con `negative: true`) [formato por verificar]. */
export function negativeFromEvent(e: ChangeLike): { textNorm: string; match: string; campaignNativeId: string | null } | null {
  if (e.operation !== 'CREATE' || !e.newValue) return null;
  if (e.resourceType !== 'CAMPAIGN_CRITERION' && e.resourceType !== 'AD_GROUP_CRITERION') return null;
  const crit = (e.newValue.campaignCriterion ?? e.newValue.adGroupCriterion) as Record<string, unknown> | undefined;
  if (!crit || (crit.negative !== true && crit.negative !== 'true')) return null;
  const kw = crit.keyword as Record<string, unknown> | undefined;
  if (!kw?.text) return null;
  return { textNorm: normTerm(String(kw.text)), match: String(kw.matchType ?? ''), campaignNativeId: e.campaignNativeId };
}

/** Para cada propuesta sin aplicar, el evento que la aplica (mismo texto normalizado, concordancia y campaña, después de `since`). */
export function matchApplied<P extends { id: string; textNorm: string; matchType: string; campaignNativeId: string | null; since: Date }>(proposals: P[], events: ChangeLike[]): Map<string, ChangeLike> {
  const out = new Map<string, ChangeLike>();
  const negs = events.map((e) => ({ e, n: negativeFromEvent(e) })).filter((x): x is { e: ChangeLike; n: NonNullable<ReturnType<typeof negativeFromEvent>> } => Boolean(x.n));
  for (const p of proposals) {
    const hit = negs.find(({ e, n }) => n.textNorm === p.textNorm && n.match === p.matchType && (!p.campaignNativeId || n.campaignNativeId === p.campaignNativeId) && e.changeAt >= p.since);
    if (hit) out.set(p.id, hit.e);
  }
  return out;
}

// --- Salida lista para pegar ------------------------------------------------------------------------------------------------

export type OutputItem = { text: string; matchType: string; campaignNativeId: string | null; campaignName: string | null };

/** Texto para pegar en Google Ads: por campaña, «[exacta]» y «"frase"», una por línea. */
export function pasteText(items: OutputItem[]): string {
  const by = new Map<string, OutputItem[]>();
  for (const i of items) {
    const k = i.campaignName ?? i.campaignNativeId ?? 'Cuenta';
    (by.get(k) ?? by.set(k, []).get(k)!).push(i);
  }
  return [...by]
    .map(([camp, list]) => [`# ${camp}`, ...list.map((i) => (i.matchType === 'EXACT' ? `[${i.text}]` : `"${i.text}"`))].join('\n'))
    .join('\n\n');
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** CSV para Google Ads Editor (negativas de campaña) [formato de columnas por verificar con Editor]. */
export function editorCsv(items: OutputItem[]): string {
  const rows = [['Campaign', 'Ad group', 'Keyword', 'Criterion Type']];
  for (const i of items) rows.push([i.campaignName ?? i.campaignNativeId ?? '', '', i.text, i.matchType === 'EXACT' ? 'Negative exact' : 'Negative phrase']);
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

// --- Cadencia (7.2) ---------------------------------------------------------------------------------------------------------

/** Días entre lotes según el nivel del cliente: A y B semanal, C quincenal; sin nivel, semanal. */
export function batchCadenceDays(level: string | null | undefined): number {
  return level === 'C' ? 14 : 7;
}
