// Módulo Google Ads · cohortes del CRM (encargo ADS-17-CRM; T11 y T31 de docs/ads/OPTIMIZACION-PPC.md). Reglas PURAS:
// sin base de datos, sin red, sin IA (contar, ordenar y dividir; directiva de optimización de IA). Se prueban en
// tests/ads-cohorts.test.ts.
//
//  - T11 · curva de maduración real del CRM por acción («cualificado» y «venta»): qué fracción de lo que acaba pasando
//    ya está marcado d días después de entrar el lead. Se construye SOLO con cohortes viejas (edad ≥ horizonte), así la
//    censura por la derecha no sesga la curva. Con la curva, cada mes del lead dice si es «madura», «madurando» (con
//    estimación) o «inmadura» (sin estimación).
//  - Deduplicación: pruebas fuera, «Repetido» fuera y misma clave dentro de la ventana fusionada (se queda la etapa más
//    alta). Faltantes: etapa alcanzada sin fecha de etapa o con fecha incoherente; cuentan en el resultado del mes pero no
//    en la curva.
//  - T31 · leads totales del negocio: formularios del CRM + llamadas y WhatsApp de una importación AGREGADA (mes, canal,
//    cantidad; sin teléfonos ni correos). Un canal declarado con meses sin dato es «sin dato», nunca 0.
//
// Límites conocidos (se dicen en la pantalla, no se esconden):
//  - El CRM guarda la fecha de la ÚLTIMA etapa (`stage_at`), no un historial. En un lead en «venta» la fecha de
//    cualificación es desconocida: se usa la de la venta como cota superior (la curva sale más lenta: lado prudente).
//  - Si alguien vuelve a marcar un lead tiempo después (corregir un valor), su fecha se mueve: también hace la curva más
//    lenta, nunca más rápida.
import { STAGE_RANK, totalLeadsArbiter, type InvalidReason, type LeadStage } from '@/lib/ads/lead-rules';

const DAY = 86_400_000;

/** Umbrales fijos del código (no del panel). Provisionales: no validados con una cuenta real. */
export const COHORT_RULES = {
  /** Días de seguimiento de la curva. Un mes con todos sus leads más viejos que esto es «madura» por definición. */
  horizonDays: 90,
  /** Mínimo de eventos con fecha en cohortes viejas para fiarse de la curva. */
  minCurveEvents: 10,
  /** Fracción esperada a partir de la cual el mes se da por maduro. */
  matureAt: 0.95,
  /** Por debajo de esta madurez no se estima el resultado final (dividir por poco multiplica el ruido). */
  projectFrom: 0.5,
  /** Mes con menos leads: «pocos leads», sin tasa. */
  minCohortLeads: 5,
  /** Con el mes de más de 30 días, si menos de esta fracción está marcada, la tasa no vale («pocas marcas»). */
  minMarkedShare: 0.5,
  markedCheckAfterDays: 30,
  /** Misma clave de deduplicación dentro de esta ventana = el mismo lead. */
  dedupWindowDays: 30,
  /** Un retraso mayor que esto se toma como fecha incoherente (faltante). */
  maxLagDays: 400
} as const;

export const CURVE_DAYS = [0, 1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90] as const;

export type CohortEvent = 'cualificado' | 'venta';
export const COHORT_EVENTS: readonly CohortEvent[] = ['cualificado', 'venta'];

/** Un lead del CRM, ya sin datos personales: solo la clave opaca, fechas y etapa. */
export type CohortLead = {
  /** Clave opaca de deduplicación (el id del lead del núcleo o un hash). Nunca un teléfono ni un correo. */
  dedupKey: string;
  submittedAt: Date;
  stage: LeadStage;
  stageAt: Date | null;
  invalidReason?: InvalidReason | null;
  isTest?: boolean;
};

export type DedupResult = { leads: CohortLead[]; removed: { tests: number; markedDuplicate: number; merged: number } };

const reach = (stage: LeadStage, ev: CohortEvent) => STAGE_RANK[stage] >= (ev === 'venta' ? STAGE_RANK.venta : STAGE_RANK.cualificado);

/**
 * Quita pruebas y «Repetido», y fusiona leads con la misma clave dentro de la ventana (encadenada desde el primero que se
 * queda). Del grupo se conserva la fecha del primero y la etapa más alta (con su fecha); ante empate, la fecha más antigua.
 */
export function dedupLeads(input: CohortLead[], windowDays: number = COHORT_RULES.dedupWindowDays): DedupResult {
  let tests = 0;
  let markedDuplicate = 0;
  let merged = 0;
  const byKey = new Map<string, CohortLead[]>();
  for (const l of input) {
    if (!l || !(l.submittedAt instanceof Date) || Number.isNaN(l.submittedAt.getTime())) continue;
    if (l.isTest) {
      tests++;
      continue;
    }
    if (l.stage === 'no_valido' && l.invalidReason === 'duplicado') {
      markedDuplicate++;
      continue;
    }
    const k = String(l.dedupKey ?? '');
    if (!k) continue;
    const g = byKey.get(k);
    if (g) g.push(l);
    else byKey.set(k, [l]);
  }
  const out: CohortLead[] = [];
  for (const group of byKey.values()) {
    group.sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
    let cur: CohortLead | null = null as CohortLead | null;
    for (const l of group) {
      const prev: CohortLead | null = cur;
      if (prev !== null && l.submittedAt.getTime() - prev.submittedAt.getTime() <= windowDays * DAY) {
        merged++;
        const better = STAGE_RANK[l.stage] > STAGE_RANK[prev.stage] || (STAGE_RANK[l.stage] === STAGE_RANK[prev.stage] && l.stageAt !== null && prev.stageAt !== null && l.stageAt < prev.stageAt);
        if (better) cur = { ...prev, stage: l.stage, stageAt: l.stageAt, invalidReason: l.invalidReason ?? null };
        continue;
      }
      if (cur) out.push(cur);
      cur = { ...l };
    }
    if (cur) out.push(cur);
  }
  out.sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
  return { leads: out, removed: { tests, markedDuplicate, merged } };
}

/** Días entre la entrada y el evento, o null si falta la fecha o es incoherente (faltante). */
export function eventLag(l: CohortLead, ev: CohortEvent): number | null {
  if (!reach(l.stage, ev)) return null;
  if (!(l.stageAt instanceof Date) || Number.isNaN(l.stageAt.getTime())) return null;
  const d = (l.stageAt.getTime() - l.submittedAt.getTime()) / DAY;
  if (d < -1 / 24 || d > COHORT_RULES.maxLagDays) return null; // una hora de margen por relojes
  return Math.max(0, d);
}

const ageDays = (l: CohortLead, now: Date) => (now.getTime() - l.submittedAt.getTime()) / DAY;

export type MaturityCurve = {
  event: CohortEvent;
  enough: boolean;
  /** Eventos con fecha en leads con edad ≥ horizonte y retraso ≤ horizonte. */
  events: number;
  /** Eventos de esos leads sin fecha usable (no entran en la curva). */
  missingDates: number;
  /** En «cualificado»: eventos cuya fecha es la de la venta (cota superior). */
  upperBound: number;
  /** Eventos de leads viejos que llegaron después del horizonte (la curva no los ve). */
  afterHorizon: number;
  points: { day: number; share: number }[];
  p50: number | null;
  p90: number | null;
  /** Retrasos ordenados (días), para la fracción en cualquier día. No sale al navegador. */
  lags: number[];
};

const quantile = (sorted: number[], q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] : null);

/** Curva F(d) = P(retraso ≤ d | retraso ≤ horizonte), con leads de edad ≥ horizonte (sin censura). */
export function maturityCurve(leads: CohortLead[], ev: CohortEvent, now: Date, horizonDays: number = COHORT_RULES.horizonDays): MaturityCurve {
  const lags: number[] = [];
  let missingDates = 0;
  let upperBound = 0;
  let afterHorizon = 0;
  for (const l of leads) {
    if (!reach(l.stage, ev) || ageDays(l, now) < horizonDays) continue;
    const lag = eventLag(l, ev);
    if (lag === null) {
      missingDates++;
      continue;
    }
    if (lag > horizonDays) {
      afterHorizon++;
      continue;
    }
    if (ev === 'cualificado' && l.stage === 'venta') upperBound++;
    lags.push(lag);
  }
  lags.sort((a, b) => a - b);
  const enough = lags.length >= COHORT_RULES.minCurveEvents;
  return {
    event: ev,
    enough,
    events: lags.length,
    missingDates,
    upperBound,
    afterHorizon,
    points: enough ? CURVE_DAYS.filter((d) => d <= horizonDays).map((day) => ({ day, share: shareBy(lags, day) })) : [],
    p50: enough ? round1(quantile(lags, 0.5)) : null,
    p90: enough ? round1(quantile(lags, 0.9)) : null,
    lags
  };
}

function shareBy(sortedLags: number[], day: number): number {
  if (!sortedLags.length) return 0;
  let lo = 0;
  let hi = sortedLags.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedLags[mid] <= day) lo = mid + 1;
    else hi = mid;
  }
  return lo / sortedLags.length;
}

/** Fracción esperada ya registrada a una edad dada (1 a partir del horizonte). */
export function maturityAt(curve: Pick<MaturityCurve, 'enough' | 'lags'>, age: number, horizonDays: number = COHORT_RULES.horizonDays): number | null {
  if (!curve.enough) return null;
  if (age >= horizonDays) return 1;
  return shareBy(curve.lags, Math.max(0, age));
}

/** Simulador «¿cuándo podré fiarme?»: primer día en que la curva alcanza el objetivo (null sin curva). */
export function daysToMature(curve: Pick<MaturityCurve, 'enough' | 'lags'>, target: number = COHORT_RULES.matureAt, horizonDays: number = COHORT_RULES.horizonDays): number | null {
  if (!curve.enough || !curve.lags.length) return null;
  const t = Math.min(1, Math.max(0, target));
  const idx = Math.max(0, Math.ceil(t * curve.lags.length) - 1);
  return Math.min(horizonDays, Math.ceil(curve.lags[idx]));
}

export type CohortStatus = 'pocos_leads' | 'pocas_marcas' | 'sin_curva' | 'madura' | 'madurando' | 'inmadura';
export const COHORT_STATUS_LABEL: Record<CohortStatus, string> = {
  pocos_leads: 'Pocos leads',
  pocas_marcas: 'Pocas marcas',
  sin_curva: 'Sin curva',
  madura: 'Madura',
  madurando: 'Madurando',
  inmadura: 'Inmadura'
};

export type CohortEventRow = {
  observed: number;
  /** Del observado, sin fecha de etapa usable. */
  missingDates: number;
  rate: number | null;
  /** Fracción esperada ya registrada (media por lead de la curva a su edad). */
  maturity: number | null;
  /** Solo con madurez entre «projectFrom» y «matureAt»: estimación, no dato. */
  projected: number | null;
  projectedRate: number | null;
  status: CohortStatus;
};

export type CohortRow = {
  month: string;
  leads: number;
  invalid: number;
  unmarked: number;
  markedShare: number | null;
  /** Leads del mes con edad menor que el horizonte (resultado aún censurado). */
  censored: number;
  events: Record<CohortEvent, CohortEventRow>;
};

const monthOf = (d: Date) => d.toISOString().slice(0, 7);
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Cohortes por mes del lead (UTC), del más antiguo al más reciente. */
export function cohortTable(leads: CohortLead[], curves: Record<CohortEvent, MaturityCurve>, now: Date): CohortRow[] {
  const H = COHORT_RULES.horizonDays;
  const byMonth = new Map<string, CohortLead[]>();
  for (const l of leads) {
    if (l.submittedAt.getTime() > now.getTime()) continue;
    const m = monthOf(l.submittedAt);
    const g = byMonth.get(m);
    if (g) g.push(l);
    else byMonth.set(m, [l]);
  }
  return [...byMonth.keys()].sort().map((month) => {
    const ls = byMonth.get(month)!;
    const n = ls.length;
    const invalid = ls.filter((l) => l.stage === 'no_valido').length;
    const unmarked = ls.filter((l) => l.stage === 'nuevo').length;
    const markedShare = n ? round3((n - unmarked) / n) : null;
    const censored = ls.filter((l) => ageDays(l, now) < H).length;
    const oldest = Math.max(...ls.map((l) => ageDays(l, now)));
    const events = {} as Record<CohortEvent, CohortEventRow>;
    for (const ev of COHORT_EVENTS) {
      const hits = ls.filter((l) => reach(l.stage, ev));
      const observed = hits.length;
      const missingDates = hits.filter((l) => eventLag(l, ev) === null).length;
      const curve = curves[ev];
      const maturity = curve.enough ? round3(ls.reduce((s, l) => s + (maturityAt(curve, ageDays(l, now), H) ?? 0), 0) / n) : censored === 0 ? 1 : null;
      let status: CohortStatus;
      if (n < COHORT_RULES.minCohortLeads) status = 'pocos_leads';
      else if (oldest >= COHORT_RULES.markedCheckAfterDays && markedShare !== null && markedShare < COHORT_RULES.minMarkedShare) status = 'pocas_marcas';
      else if (censored === 0) status = 'madura';
      else if (maturity === null) status = 'sin_curva';
      else if (maturity >= COHORT_RULES.matureAt) status = 'madura';
      else if (maturity >= COHORT_RULES.projectFrom) status = 'madurando';
      else status = 'inmadura';
      const rate = status === 'pocos_leads' || status === 'pocas_marcas' ? null : round3(observed / n);
      const canProject = status === 'madurando' && maturity !== null && maturity > 0;
      const projected = canProject ? Math.round((observed / maturity!) * 10) / 10 : null;
      events[ev] = { observed, missingDates, rate, maturity, projected, projectedRate: projected === null ? null : round3(Math.min(1, projected / n)), status };
    }
    return { month, leads: n, invalid, unmarked, markedShare, censored, events };
  });
}

// --- T31 · importación agregada de llamadas y WhatsApp --------------------------------------------------------------

export type ImportChannel = 'llamada' | 'whatsapp';
export const IMPORT_CHANNEL_LABEL: Record<ImportChannel, string> = { llamada: 'Llamadas', whatsapp: 'WhatsApp' };
export type ImportRow = { month: string; channel: ImportChannel; count: number };
export type ImportResult = { rows: ImportRow[]; errors: string[]; warnings: string[] };

export const IMPORT_LIMITS = { maxChars: 20_000, maxRows: 240, maxCount: 100_000 } as const;

const CHANNEL_ALIASES: Record<string, ImportChannel> = {
  llamada: 'llamada',
  llamadas: 'llamada',
  telefono: 'llamada',
  teléfono: 'llamada',
  tel: 'llamada',
  whatsapp: 'whatsapp',
  wa: 'whatsapp',
  'whats app': 'whatsapp'
};
const EMAIL_RE = /[^\s@;,]+@[^\s@;,]+\.[a-z]{2,}/i;
/** Una celda con 9 o más cifras parece un teléfono (un mes lleva 6 y una cantidad, como mucho 6). */
const looksLikePhone = (cell: string) => (cell.match(/\d/g)?.length ?? 0) >= 9;

function parseMonth(raw: string): string | null {
  const s = raw.trim();
  let y: number;
  let m: number;
  let r = /^(\d{4})[-/](\d{1,2})$/.exec(s);
  if (r) {
    y = Number(r[1]);
    m = Number(r[2]);
  } else if ((r = /^(\d{1,2})[-/](\d{4})$/.exec(s))) {
    y = Number(r[2]);
    m = Number(r[1]);
  } else return null;
  if (m < 1 || m > 12 || y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, '0')}`;
}

/**
 * Lee la importación agregada: una fila por «mes;canal;cantidad» (también con coma o tabulador; cabecera opcional).
 * Rechaza todo el texto si parece llevar datos personales (correo o teléfono): solo se aceptan totales.
 * Filas idénticas repetidas se cuentan una vez (aviso); el mismo mes y canal con cantidades distintas es error.
 * Meses futuros: error; el mes en curso: aviso (no entra en el árbitro, que usa meses cerrados).
 */
export function parseAggregateImport(text: unknown, now: Date): ImportResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const src = typeof text === 'string' ? text : '';
  if (!src.trim()) return { rows: [], errors: ['La importación está vacía.'], warnings };
  if (src.length > IMPORT_LIMITS.maxChars) return { rows: [], errors: [`La importación pasa de ${IMPORT_LIMITS.maxChars} caracteres.`], warnings };
  if (EMAIL_RE.test(src) || src.split(/[\r\n;\t,]/).some(looksLikePhone)) return { rows: [], errors: ['Parece llevar correos o teléfonos. Solo se aceptan totales por mes y canal, sin datos de personas.'], warnings };
  const lines = src.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (lines.length > IMPORT_LIMITS.maxRows + 1) return { rows: [], errors: [`Más de ${IMPORT_LIMITS.maxRows} filas.`], warnings };
  const current = monthOf(now);
  const seen = new Map<string, number>();
  const rows: ImportRow[] = [];
  lines.forEach((line, i) => {
    const n = i + 1;
    const cells = line.split(/[;\t,]/).map((c) => c.trim());
    if (i === 0 && /^mes$/i.test(cells[0] ?? '')) return; // cabecera
    if (cells.length !== 3) {
      errors.push(`Fila ${n}: se esperan 3 columnas (mes, canal, cantidad).`);
      return;
    }
    const month = parseMonth(cells[0]);
    const channel = CHANNEL_ALIASES[cells[1].toLowerCase()];
    const count = /^\d+$/.test(cells[2]) ? Number(cells[2]) : NaN;
    if (!month) return void errors.push(`Fila ${n}: mes no válido (usa AAAA-MM).`);
    if (!channel) return void errors.push(`Fila ${n}: canal no reconocido (llamada o whatsapp).`);
    if (!Number.isInteger(count) || count < 0 || count > IMPORT_LIMITS.maxCount) return void errors.push(`Fila ${n}: cantidad no válida (entero entre 0 y ${IMPORT_LIMITS.maxCount}).`);
    if (month > current) return void errors.push(`Fila ${n}: ${month} es un mes futuro.`);
    const key = `${month}|${channel}`;
    const prev = seen.get(key);
    if (prev !== undefined) {
      if (prev === count) warnings.push(`Fila ${n}: repetida (${month}, ${IMPORT_CHANNEL_LABEL[channel]}); se cuenta una vez.`);
      else errors.push(`Fila ${n}: ${month} ${IMPORT_CHANNEL_LABEL[channel]} ya tiene otra cantidad (${prev}).`);
      return;
    }
    seen.set(key, count);
    if (month === current) warnings.push(`Fila ${n}: ${month} es el mes en curso; no entra en la comparación (solo meses cerrados).`);
    rows.push({ month, channel, count });
  });
  if (errors.length) return { rows: [], errors, warnings };
  rows.sort((a, b) => (a.month === b.month ? a.channel.localeCompare(b.channel) : a.month.localeCompare(b.month)));
  return { rows, errors, warnings };
}

/** Los n meses cerrados anteriores al mes de `now` (UTC), del más antiguo al más reciente. */
export function closedMonths(now: Date, n = 6): string[] {
  const out: string[] = [];
  for (let i = n; i >= 1; i--) out.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  return out;
}

export type BusinessMonthInput = { month: string; forms: number; googleForms: number | null; googleCalls: number | null; googleContacts: number | null };
export type BusinessMonth = {
  month: string;
  forms: number;
  calls: number | null;
  whatsapp: number | null;
  /** Formularios + canales importados; null si falta algún canal declarado ese mes. */
  total: number | null;
  googleForms: number | null;
  googleAll: number | null;
};
export type BusinessArbiter = {
  months: BusinessMonth[];
  declared: ImportChannel[];
  /** NEG-06 de siempre: solo formularios. */
  forms: ReturnType<typeof totalLeadsArbiter>;
  /** Con llamadas y WhatsApp importados; «sin_importacion» o «faltan» cuando no se puede. */
  full: (ReturnType<typeof totalLeadsArbiter> & { state: 'ok' }) | { state: 'sin_importacion' | 'faltan'; missing: string[]; enough: false; cannibalization: false; detail: null };
};

/**
 * T31: leads totales del negocio como árbitro. Usa la regla de NEG-06 (`totalLeadsArbiter`) dos veces: con formularios
 * (lo que ya había) y con el total (formularios + llamadas + WhatsApp importados) frente a todas las conversiones de
 * contacto de Google. Un canal declarado sin dato en alguno de los meses deja el total «sin comprobar».
 */
export function businessArbiter(input: BusinessMonthInput[], imports: ImportRow[], months: string[]): BusinessArbiter {
  const byMonth = new Map(input.map((m) => [m.month, m]));
  const imp = new Map(imports.map((r) => [`${r.month}|${r.channel}`, r.count]));
  const declared = (['llamada', 'whatsapp'] as ImportChannel[]).filter((c) => imports.some((r) => r.channel === c));
  const missing: string[] = [];
  const rows: BusinessMonth[] = months.map((month) => {
    const b = byMonth.get(month);
    const calls = imp.has(`${month}|llamada`) ? imp.get(`${month}|llamada`)! : null;
    const whatsapp = imp.has(`${month}|whatsapp`) ? imp.get(`${month}|whatsapp`)! : null;
    for (const c of declared) if ((c === 'llamada' ? calls : whatsapp) === null) missing.push(`${IMPORT_CHANNEL_LABEL[c]} de ${month}`);
    const lacks = declared.some((c) => (c === 'llamada' ? calls : whatsapp) === null);
    const forms = Math.max(0, Math.round(b?.forms ?? 0));
    const g = [b?.googleForms, b?.googleCalls, b?.googleContacts];
    return {
      month,
      forms,
      calls,
      whatsapp,
      total: lacks ? null : forms + (calls ?? 0) + (whatsapp ?? 0),
      googleForms: b?.googleForms ?? null,
      googleAll: g.every((x) => x === null || x === undefined) ? null : g.reduce<number>((s, x) => s + (x ?? 0), 0)
    };
  });
  const forms = totalLeadsArbiter(rows.map((r) => ({ month: r.month, totalLeads: r.forms, googleConversions: r.googleForms })));
  let full: BusinessArbiter['full'];
  if (!declared.length) full = { state: 'sin_importacion', missing: [], enough: false, cannibalization: false, detail: null };
  else if (missing.length) full = { state: 'faltan', missing, enough: false, cannibalization: false, detail: null };
  else {
    const r = totalLeadsArbiter(rows.map((m) => ({ month: m.month, totalLeads: m.total ?? 0, googleConversions: m.googleAll })));
    full = { ...r, state: 'ok', detail: r.detail ? r.detail.replace('formularios recibidos por todas las vías', 'leads totales (formularios, llamadas y WhatsApp)').replace('Las conversiones de formulario de Google', 'Las conversiones de contacto de Google') : null };
  }
  return { months: rows, declared, forms, full };
}

// --- Vista completa (lo que recibe la interfaz; sin claves ni datos de personas) ------------------------------------

export type CurveView = Omit<MaturityCurve, 'lags'> & { daysTo95: number | null };
export type CohortView = {
  generatedAt: string;
  horizonDays: number;
  dedup: DedupResult['removed'] & { kept: number };
  curves: Record<CohortEvent, CurveView>;
  cohorts: CohortRow[];
  arbiter: BusinessArbiter;
  importWarnings: string[];
  limits: string[];
  simulated: boolean;
};

export const COHORT_LIMITS = [
  'La fecha de cualificación de un lead que ya es venta es la de la venta: la curva de «cualificado» sale más lenta (lado prudente).',
  'El CRM guarda la fecha del último cambio de etapa; volver a marcar un lead mueve su fecha.',
  'Llamadas y WhatsApp vienen de una importación agregada que no se guarda; sin ella, el árbitro solo cuenta formularios.',
  'Umbrales provisionales, no validados con una cuenta real.'
];

export function buildCohortView(raw: CohortLead[], business: BusinessMonthInput[], imports: ImportResult | null, now: Date, opts: { simulated?: boolean } = {}): CohortView {
  const d = dedupLeads(raw);
  const curves = {} as Record<CohortEvent, MaturityCurve>;
  for (const ev of COHORT_EVENTS) curves[ev] = maturityCurve(d.leads, ev, now);
  const months = closedMonths(now, 6);
  const strip = (c: MaturityCurve): CurveView => ({
    event: c.event,
    enough: c.enough,
    events: c.events,
    missingDates: c.missingDates,
    upperBound: c.upperBound,
    afterHorizon: c.afterHorizon,
    points: c.points,
    p50: c.p50,
    p90: c.p90,
    daysTo95: daysToMature(c)
  });
  return {
    generatedAt: now.toISOString(),
    horizonDays: COHORT_RULES.horizonDays,
    dedup: { ...d.removed, kept: d.leads.length },
    curves: { cualificado: strip(curves.cualificado), venta: strip(curves.venta) },
    cohorts: cohortTable(d.leads, curves, now),
    arbiter: businessArbiter(business, imports && !imports.errors.length ? imports.rows : [], months),
    importWarnings: imports ? [...imports.errors, ...imports.warnings] : [],
    limits: COHORT_LIMITS,
    simulated: Boolean(opts.simulated)
  };
}
