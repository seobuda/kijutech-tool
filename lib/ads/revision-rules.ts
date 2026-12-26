// Google Ads · paso 7: cálculos puros de la revisión (sin base de datos; se prueban en tests/ads-revision.test.ts).
//  - NEG-01: acuerdo de objetivos con la fórmula del CPL máximo (investigación 2.2) y sus disparadores de revisión.
//  - INF-07: cierre de mes (cuadre frente a lo pactado y propuesta de presupuestos diarios del mes siguiente).
//  - ESC-05 + PLAN-01: índice estacional propio y previsión del mes con rango (P10-P50-P90) y su error publicado.
//  - AGE-02: semáforo de riesgo de baja. AGE-04: registro de valor con la regla de honestidad.
//  - INF-02/03/04/08: textos (resumen de la semana, informe mensual, aviso al cliente y ficha de reunión), todo por
//    código y sin IA: son borradores que revisa y envía una persona.
// Todo en la moneda de la cuenta. Nada de esto escribe en Google Ads.
// Solo importa módulos puros (lib/ads/format.ts, lib/ads/medicion-rama.ts, lib/ads/palabras-tipo.ts y lib/ads/periodo.ts, la regla común de cifras maduras): el
// formulario del acuerdo usa este archivo también en el navegador (cálculo en vivo del CPL máximo). Las tres utilidades
// de fechas son las mismas que en lib/ads/rules.ts.
import { contraQue } from '@/lib/ads/format';
import { isInflatedMeasurement, isTentativeMeasurement } from '@/lib/ads/medicion-rama';
import { maturePeriod } from '@/lib/ads/periodo';
import { palabras, type TipoCuenta } from '@/lib/ads/palabras-tipo';
function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
function daysInMonth(day: string): number {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
}

const round2 = (v: number) => Math.round(v * 100) / 100;
export function money(v: number | null | undefined, currency: string | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${round2(v).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: v >= 100 ? 0 : 2 })} ${currency || 'EUR'}`;
}
const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)} %`;
const n1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('es-ES', { maximumFractionDigits: 1 });

// --- Fechas de mes ---------------------------------------------------------------------------------------------------

export const monthStart = (day: string) => `${day.slice(0, 8)}01`;
export const monthEnd = (day: string) => `${day.slice(0, 8)}${String(daysInMonth(day)).padStart(2, '0')}`;
export const nextMonth = (day: string) => addDays(monthEnd(day), 1);
export const prevMonth = (day: string) => monthStart(addDays(monthStart(day), -1));
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const monthLabel = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} de ${day.slice(0, 4)}`;
export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(v);

// --- NEG-01: acuerdo de objetivos -------------------------------------------------------------------------------------

/** Calidad de cada dato (2.2): «medido en CRM», «declarado por el cliente» o «supuesto de sector». */
export const QUALITY = ['crm', 'cliente', 'sector'] as const;
export type Quality = (typeof QUALITY)[number];
export const QUALITY_LABEL: Record<Quality, string> = { crm: 'medido en CRM', cliente: 'declarado por el cliente', sector: 'supuesto de sector' };
const QUALITY_RANK: Record<Quality, number> = { crm: 0, cliente: 1, sector: 2 };

export const OUTCOMES = ['ventas', 'citas', 'leads_cualificados', 'leads'] as const;
export type OutcomeKind = (typeof OUTCOMES)[number];
export const OUTCOME_LABEL: Record<OutcomeKind, string> = { ventas: 'Ventas nuevas', citas: 'Citas', leads_cualificados: 'Leads cualificados', leads: 'Leads (contactos)' };

export type ServiceEconomy = {
  name: string;
  /** Ticket medio de una venta. */
  ticket: number | null;
  /** Margen bruto (0-1). */
  margin: number | null;
  /** Tasa de cierre del MISMO tipo de lead que se cuenta (0-1). */
  closeRate: number | null;
  /** Factor de recurrencia (valor a 12 meses / primer ticket; 1 = sin recurrencia). */
  recurrence: number | null;
  /** Parte de los leads que son de este servicio (0-1); si no se dice, se reparten por igual. */
  share: number | null;
  /** Leads o citas por semana que el cliente puede atender de este servicio (NEG-02). */
  capacityPerWeek: number | null;
  quality: Partial<Record<'ticket' | 'margin' | 'closeRate' | 'recurrence', Quality>>;
};

export type CalendarEntry = { from: string; to: string; kind: 'cierre' | 'pico' | 'temporada' | 'servicio_apagado'; note: string };
export const CALENDAR_KIND_LABEL: Record<CalendarEntry['kind'], string> = { cierre: 'Cierre (no atiende)', pico: 'Pico de demanda', temporada: 'Temporada', servicio_apagado: 'Servicio apagado' };

export type AgreementForm = {
  outcome: OutcomeKind;
  leadType: 'bruto' | 'cualificado';
  services: ServiceEconomy[];
  /** % del margen que el cliente acepta invertir en captar (0-1). */
  investShare: number | null;
  investShareQuality: Quality;
  /** Cuota de agencia al mes (la ven solo administradores). */
  agencyFeeMonthly: number | null;
  budgetMin: number | null;
  budgetUsual: number | null;
  budgetMax: number | null;
  capacityPerWeek: number | null;
  calendar: CalendarEntry[];
  validLead: string;
  qualifiedLead: string;
  whoMarks: string;
  rulesNoHace: string;
  rulesNoTocar: string;
  rulesSeparaciones: string;
  agreedWith: string;
  agreedOn: string;
  notes: string;
};

export function emptyAgreement(today: string): AgreementForm {
  return {
    outcome: 'leads',
    leadType: 'bruto',
    services: [{ name: '', ticket: null, margin: null, closeRate: null, recurrence: 1, share: null, capacityPerWeek: null, quality: {} }],
    investShare: null,
    investShareQuality: 'cliente',
    agencyFeeMonthly: null,
    budgetMin: null,
    budgetUsual: null,
    budgetMax: null,
    capacityPerWeek: null,
    calendar: [],
    validLead: '',
    qualifiedLead: '',
    whoMarks: '',
    rulesNoHace: '',
    rulesNoTocar: '',
    rulesSeparaciones: '',
    agreedWith: '',
    agreedOn: today,
    notes: ''
  };
}

export type CplBreakdown = {
  ok: boolean;
  error: string | null;
  services: { name: string; leadValue: number | null; share: number }[];
  leadValue: number | null;
  cplGross: number | null;
  feePerLead: number | null;
  cplMax: number | null;
  quality: Quality;
  /** Leads al mes con los que se reparte la cuota (90 días previos). */
  leadsPerMonth: number | null;
};

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Fórmula 2.2: valor del lead = ticket × margen × tasa de cierre × recurrencia (por servicio, ponderado por su parte de
 * los leads); CPL máximo de medios = valor × % del margen que se invierte − cuota de agencia por lead. La cuota por lead
 * se reparte con el volumen de los últimos 90 días (se mueve: se enseña aparte). `tienda` solo cambia las palabras del error.
 */
export function agreementCpl(f: Pick<AgreementForm, 'services' | 'investShare' | 'investShareQuality' | 'agencyFeeMonthly'>, leadsPerMonth: number | null, tienda = false): CplBreakdown {
  const base: CplBreakdown = { ok: false, error: null, services: [], leadValue: null, cplGross: null, feePerLead: null, cplMax: null, quality: 'sector', leadsPerMonth };
  const svc = f.services.filter((s) => s.name.trim());
  if (!svc.length) return { ...base, error: 'Añade al menos un servicio con su economía.' };
  const shares = svc.map((s) => (finite(s.share) && s.share > 0 ? s.share : null));
  const given = shares.filter((x): x is number => x !== null).reduce((a, b) => a + b, 0);
  const missing = shares.filter((x) => x === null).length;
  if (given > 1.0001) return { ...base, error: 'Las partes de los servicios suman más del 100 %.' };
  const rest = missing ? Math.max(0, 1 - given) / missing : 0;
  const norm = shares.map((x) => (x === null ? rest : x));
  const total = norm.reduce((a, b) => a + b, 0) || 1;
  let worst: Quality = f.investShareQuality;
  const out: CplBreakdown['services'] = [];
  let value = 0;
  for (let i = 0; i < svc.length; i++) {
    const s = svc[i];
    const share = norm[i] / total;
    if (!finite(s.ticket) || !finite(s.margin) || !finite(s.closeRate) || s.ticket <= 0 || s.margin <= 0 || s.margin > 1 || s.closeRate <= 0 || s.closeRate > 1) {
      return { ...base, services: out, error: `Falta el ticket, el margen o la tasa de cierre de «${s.name}» (margen y tasa entre 0 y 100 %).` };
    }
    const rec = finite(s.recurrence) && s.recurrence >= 1 ? s.recurrence : 1;
    const v = s.ticket * s.margin * s.closeRate * rec;
    out.push({ name: s.name.trim(), leadValue: round2(v), share: round2(share) });
    value += v * share;
    for (const k of ['ticket', 'margin', 'closeRate', 'recurrence'] as const) {
      const q = s.quality[k] ?? 'sector';
      if (QUALITY_RANK[q] > QUALITY_RANK[worst]) worst = q;
    }
  }
  if (!finite(f.investShare) || f.investShare <= 0 || f.investShare > 1) return { ...base, services: out, leadValue: round2(value), quality: worst, error: 'Falta el % del margen que el cliente acepta invertir en captar (entre 1 y 100 %).' };
  const gross = value * f.investShare;
  const fee = finite(f.agencyFeeMonthly) && f.agencyFeeMonthly > 0 ? (leadsPerMonth && leadsPerMonth > 0 ? f.agencyFeeMonthly / leadsPerMonth : null) : 0;
  if (fee === null) return { ...base, services: out, leadValue: round2(value), cplGross: round2(gross), quality: worst, error: `Hay cuota de agencia pero ${tienda ? 'ninguna venta' : 'ningún lead'} en los últimos 90 días para repartirla: no se puede calcular el ${tienda ? 'coste' : 'CPL'} máximo.` };
  const cpl = gross - fee;
  if (cpl <= 0) return { ...base, services: out, leadValue: round2(value), cplGross: round2(gross), feePerLead: round2(fee), quality: worst, error: `La cuota de agencia por ${tienda ? 'venta' : 'lead'} se come todo lo que el cliente acepta invertir: con estos números no hay ${tienda ? 'coste' : 'CPL'} máximo positivo.` };
  return { ok: true, error: null, services: out, leadValue: round2(value), cplGross: round2(gross), feePerLead: round2(fee), cplMax: round2(cpl), quality: worst, leadsPerMonth };
}

/** Comprueba el formulario (lo que no se puede guardar). Devuelve el primer problema o null. */
export function agreementProblem(f: AgreementForm): string | null {
  if (!OUTCOMES.includes(f.outcome)) return 'Elige qué resultado compra el cliente.';
  if (f.leadType !== 'bruto' && f.leadType !== 'cualificado') return 'Elige si la tasa de cierre es de lead bruto o cualificado.';
  for (const [k, v] of [['mínimo', f.budgetMin], ['habitual', f.budgetUsual], ['máximo', f.budgetMax]] as const) if (v !== null && (!finite(v) || v < 0)) return `El presupuesto ${k} no es válido.`;
  if (!finite(f.budgetUsual) || f.budgetUsual <= 0) return 'Falta el presupuesto mensual de medios habitual.';
  if (finite(f.budgetMin) && f.budgetMin > f.budgetUsual) return 'El presupuesto mínimo no puede ser mayor que el habitual.';
  if (finite(f.budgetMax) && f.budgetMax < f.budgetUsual) return 'El presupuesto máximo no puede ser menor que el habitual.';
  if (f.capacityPerWeek !== null && (!finite(f.capacityPerWeek) || f.capacityPerWeek < 0)) return 'La capacidad por semana no es válida.';
  for (const c of f.calendar) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.from) || !/^\d{4}-\d{2}-\d{2}$/.test(c.to) || c.to < c.from) return 'Una fecha del calendario comercial no es válida (desde ≤ hasta).';
    if (!CALENDAR_KIND_LABEL[c.kind]) return 'Un tipo del calendario comercial no es válido.';
  }
  if (!f.agreedWith.trim()) return 'Di con quién se pactó (persona del cliente) para que conste.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.agreedOn)) return 'Falta la fecha del acuerdo.';
  return null;
}

/** Disparadores de revisión del acuerdo (2.2): seis meses, provisional de 90 días, dos meses fuera de banda. */
export function reviewTriggers(goal: { kind: string; validFrom: string } | null, today: string, lastCloses: { month: string; verdict: string | null; stage: string }[]): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  if (!goal) return [{ key: 'sin_acuerdo', label: 'Sin acuerdo de objetivos: los umbrales cuelgan de la línea base de la cuenta.' }];
  const age = daysBetween(goal.validFrom, today);
  if (goal.kind === 'provisional' && age >= 90) out.push({ key: 'provisional_90', label: `El objetivo es provisional desde hace ${age} días: toca pactar uno real con el cliente.` });
  if (goal.kind === 'acordado' && age >= 182) out.push({ key: 'seis_meses', label: `El acuerdo tiene ${Math.floor(age / 30)} meses sin revisar.` });
  const finals = lastCloses.filter((c) => c.stage === 'final').sort((a, b) => (a.month < b.month ? 1 : -1)).slice(0, 2);
  if (finals.length === 2 && finals.every((c) => c.verdict === 'por_encima' || c.verdict === 'por_debajo')) out.push({ key: 'dos_meses_fuera', label: `Dos meses seguidos fuera de la banda de presupuesto (${finals.map((c) => monthLabel(c.month)).join(' y ')}).` });
  return out;
}

// --- INF-07: cierre de mes --------------------------------------------------------------------------------------------

export type DayRow = { day: string; cost: number; conversions: number; clicks?: number };
export type BudgetRow = { nativeId: string; name: string | null; amount: number | null; period: string | null; status: string | null; campaigns: string[]; shared: boolean };

type CloseCalcBase = {
  month: string;
  /** 'final' solo cuando todos los días del mes están maduros; la cobertura va aparte, en `complete`. */
  stage: 'previo' | 'final';
  reference: { amount: number; mode: 'acuerdo' | 'presupuestos' } | null;
  band: { min: number; max: number } | null;
  /** El mes ya terminó en el calendario de la cuenta (puede tener aún días sin madurar). */
  calendarFinished: boolean;
  /** El último día del mes ya está maduro. */
  monthMature: boolean;
  /** El presupuesto cambió hace menos de 3 días completos: no se dice cómo acabará el mes. */
  pacePending?: boolean;
  /** Falta por descargar algún día hasta ayer: la proyección lo contaría como 0. */
  paceIncomplete?: boolean;
  /** De madrugada, con ayer aún sin cerrar: último día que incluye la proyección. */
  paceHasta?: string;
};

/** Hay al menos un día maduro: todas las cifras son solo de `effective`. */
export type CloseCalcReady = CloseCalcBase & {
  status: 'ready';
  effective: { from: string; to: string };
  spend: number;
  projection: number;
  deviation: number | null;
  verdict: 'en_banda' | 'por_encima' | 'por_debajo' | 'sin_referencia';
  conversions: number;
  cpl: number | null;
  complete: boolean;
  missingDays: number;
  elapsed: number;
};

/** Ningún día del mes está maduro todavía. No significa que falte una descarga. */
export type CloseCalcPending = CloseCalcBase & {
  status: 'pending';
  effective: null;
  spend: null;
  projection: null;
  deviation: null;
  verdict: 'sin_referencia';
  conversions: null;
  cpl: null;
  complete: false;
  missingDays: 0;
  elapsed: 0;
};

export type CloseCalc = CloseCalcReady | CloseCalcPending;

/**
 * Cuadre del mes: gasto hasta el último día maduro (o del mes entero si ya ha madurado), proyección, referencia (lo
 * pactado o la suma de presupuestos) y banda (mínimo-máximo del acuerdo; sin ellos, ±10 % de la referencia, como la
 * regla 8). Si el mes terminó pero sus últimos días aún no están maduros, sigue siendo 'previo' y se proyecta.
 * `pace`: el ritmo de `monthPace`, el mismo de Resumen, Cartera y Revisión, para el mes en curso; sin él, lineal.
 * Dar el mes por definitivo exige status 'ready', calendarFinished, monthMature y complete.
 */
export function closeMonth(x: { month: string; today: string; daily: DayRow[]; covered: Set<string>; reference: { amount: number; mode: 'acuerdo' | 'presupuestos' } | null; band: { min: number | null; max: number | null } | null; tolerance?: number; pace?: { projection: number; pending: string | null; complete: boolean; hasta?: string | null } | null }): CloseCalc {
  const first = x.month;
  const last = monthEnd(first);
  const mature = maturePeriod({ desde: first, hasta: last }, x.today);
  const monthMature = last <= mature.latestMatureDay;
  const tol = x.tolerance ?? 0.1;
  const ref = x.reference;
  let band: CloseCalcBase['band'] = null;
  if (ref) band = { min: round2(x.band?.min ?? ref.amount * (1 - tol)), max: round2(x.band?.max ?? ref.amount * (1 + tol)) };
  const base: CloseCalcBase = {
    month: first,
    stage: monthMature ? 'final' : 'previo',
    reference: ref,
    band,
    calendarFinished: x.today > last,
    monthMature,
    ...(!monthMature && x.pace?.pending ? { pacePending: true } : {}),
    ...(!monthMature && x.pace && !x.pace.complete ? { paceIncomplete: true } : {}),
    ...(!monthMature && x.pace?.hasta ? { paceHasta: x.pace.hasta } : {})
  };
  // La comparación con `first` es necesaria: en un mes futuro, el periodo pedido se recorta y dejaría de ser este mes.
  if (mature.status === 'pending' || first > mature.latestMatureDay) {
    return {
      ...base,
      status: 'pending',
      effective: null,
      spend: null,
      projection: null,
      deviation: null,
      verdict: 'sin_referencia',
      conversions: null,
      cpl: null,
      complete: false,
      missingDays: 0,
      elapsed: 0
    };
  }
  const through = monthMature ? last : mature.latestMatureDay;
  const inMonth = x.daily.filter((d) => d.day >= first && d.day <= through);
  const spend = round2(inMonth.reduce((s, d) => s + d.cost, 0));
  const conversions = Math.round(inMonth.reduce((s, d) => s + d.conversions, 0) * 100) / 100;
  const elapsed = daysBetween(first, through) + 1;
  let missing = 0;
  for (let d = first; d <= through; d = addDays(d, 1)) if (!x.covered.has(d)) missing++;
  const total = daysInMonth(first);
  const projection = monthMature ? spend : (x.pace?.projection ?? round2((spend / elapsed) * total));
  const verdict: CloseCalcReady['verdict'] = !ref || !band ? 'sin_referencia' : projection > band.max ? 'por_encima' : projection < band.min ? 'por_debajo' : 'en_banda';
  return {
    ...base,
    status: 'ready',
    effective: { from: first, to: through },
    spend,
    projection,
    deviation: ref ? Math.round((projection / ref.amount - 1) * 10000) / 10000 : null,
    verdict,
    conversions,
    cpl: conversions > 0 ? round2(spend / conversions) : null,
    complete: missing === 0,
    missingDays: missing,
    elapsed
  };
}

/** Días del mes en que el cliente no atiende según su calendario comercial (cierres). */
export function closedDays(month: string, calendar: CalendarEntry[]): string[] {
  const out: string[] = [];
  const last = monthEnd(month);
  for (let d = month; d <= last; d = addDays(d, 1)) if (calendar.some((c) => c.kind === 'cierre' && c.from <= d && c.to >= d)) out.push(d);
  return out;
}

export type BudgetProposal = {
  month: string;
  monthly: number | null;
  mode: 'acuerdo' | 'presupuestos' | null;
  openDays: number;
  closed: string[];
  lines: { nativeId: string; name: string | null; current: number | null; proposed: number; shared: boolean; campaigns: string[] }[];
  notes: string[];
};

/**
 * Propuesta de presupuestos diarios del mes siguiente (INF-07, riesgo R2: se aplica a mano). Reparte lo pactado (o la
 * referencia actual) entre los presupuestos activos en proporción a lo que tienen hoy, sobre los días que el cliente
 * atiende. No compensa la desviación del mes que cierra (si se pacta compensar, se ajusta a mano y se dice).
 */
export function budgetProposal(x: { month: string; monthly: number | null; mode: 'acuerdo' | 'presupuestos' | null; budgets: BudgetRow[]; calendar: CalendarEntry[]; deviation: number | null }): BudgetProposal {
  const closed = closedDays(x.month, x.calendar);
  const openDays = Math.max(0, daysInMonth(x.month) - closed.length);
  const active = x.budgets.filter((b) => b.amount && b.amount > 0 && (!b.status || b.status === 'ENABLED') && b.period !== 'CUSTOM_PERIOD' && b.campaigns.length);
  const notes: string[] = [];
  if (!x.monthly || x.monthly <= 0) return { month: x.month, monthly: null, mode: x.mode, openDays, closed, lines: [], notes: ['Sin presupuesto mensual pactado ni presupuestos activos: no hay propuesta.'] };
  if (!active.length) return { month: x.month, monthly: x.monthly, mode: x.mode, openDays, closed, lines: [], notes: ['No hay presupuestos activos en la cuenta para repartir.'] };
  if (!openDays) return { month: x.month, monthly: x.monthly, mode: x.mode, openDays, closed, lines: [], notes: ['El cliente cierra todo el mes según su calendario: no se propone presupuesto.'] };
  const sum = active.reduce((s, b) => s + (b.amount ?? 0), 0);
  const lines = active.map((b) => ({ nativeId: b.nativeId, name: b.name, current: b.amount, proposed: round2(((x.monthly as number) * ((b.amount ?? 0) / sum)) / openDays), shared: b.shared, campaigns: b.campaigns }));
  if (closed.length) notes.push(`El cliente cierra ${closed.length} día(s) (${closed[0]}${closed.length > 1 ? ` a ${closed[closed.length - 1]}` : ''}): el presupuesto se reparte en los ${openDays} días que atiende; esos días hay que pausar las campañas a mano.`);
  if (x.mode === 'presupuestos') notes.push('Sin acuerdo: se mantiene la suma de presupuestos actual como referencia.');
  if (x.deviation !== null && Math.abs(x.deviation) > 0.1) notes.push(`El mes que cierra va ${pct(x.deviation)} frente a ${contraQue(x.mode)}; la propuesta no lo compensa (si el cliente quiere compensarlo, se ajusta a mano y se anota).`);
  if (lines.some((l) => l.shared)) notes.push('Hay presupuestos compartidos: un cambio afecta a todas sus campañas.');
  notes.push('Google puede gastar hasta el doble de un presupuesto diario en un día; en el mes no pasa de 30,4 veces el diario.');
  return { month: x.month, monthly: x.monthly, mode: x.mode, openDays, closed, lines, notes };
}

// --- ESC-05 + PLAN-01: estacionalidad y previsión ---------------------------------------------------------------------

export type MonthAgg = { month: string; cost: number; conversions: number; clicks: number; coveredDays: number; days: number };

/** Agrega días a meses (con cuántos días cubiertos tiene cada uno). */
export function monthlyAggregates(daily: DayRow[], covered: Set<string>): MonthAgg[] {
  const map = new Map<string, MonthAgg>();
  for (const d of daily) {
    const m = monthStart(d.day);
    const a = map.get(m) ?? map.set(m, { month: m, cost: 0, conversions: 0, clicks: 0, coveredDays: 0, days: daysInMonth(m) }).get(m)!;
    a.cost += d.cost;
    a.conversions += d.conversions;
    a.clicks += d.clicks ?? 0;
  }
  for (const day of covered) {
    const a = map.get(monthStart(day));
    if (a) a.coveredDays++;
  }
  return [...map.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}

/**
 * Índice estacional propio (ESC-05) del mes objetivo: leads por unidad de gasto en ese mes de años anteriores frente a la
 * media de los 12 meses que lo rodean. Necesita el mismo mes de al menos un año anterior bien cubierto y 12 meses de
 * historia; si no, 1 («sin estacionalidad propia»). Acotado a 0,6-1,6.
 */
export function seasonIndex(months: MonthAgg[], target: string): { index: number; years: number; note: string } {
  const full = months.filter((m) => m.coveredDays >= m.days - 3 && m.cost > 0);
  const ratios: number[] = [];
  for (const m of full) {
    if (m.month.slice(5, 7) !== target.slice(5, 7) || m.month >= target) continue;
    const from = addDays(m.month, -183);
    const to = addDays(m.month, 183);
    const around = full.filter((x) => x.month >= from && x.month <= to);
    if (around.length < 10) continue;
    const baseCost = around.reduce((s, x) => s + x.cost, 0);
    const baseConv = around.reduce((s, x) => s + x.conversions, 0);
    if (baseConv < 5 || m.cost <= 0) continue;
    ratios.push(m.conversions / m.cost / (baseConv / baseCost));
  }
  if (!ratios.length) return { index: 1, years: 0, note: 'sin estacionalidad propia (hace falta el mismo mes de otro año con 12 meses alrededor)' };
  const avg = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  const index = Math.min(1.6, Math.max(0.6, Math.round(avg * 100) / 100));
  return { index, years: ratios.length, note: `índice estacional ${index.toLocaleString('es-ES')} con ${ratios.length} año(s) de historia propia` };
}

/** Cuantiles de una binomial negativa de media mu y dispersión k (k grande → Poisson). */
export function nbQuantiles(mu: number, k: number, ps: number[]): number[] {
  if (mu <= 0) return ps.map(() => 0);
  const kk = Math.min(Math.max(k, 0.5), 1e6);
  const r = mu / (kk + mu);
  let p = Math.exp(kk * Math.log(kk / (kk + mu)));
  let cdf = p;
  let n = 0;
  const out: number[] = new Array(ps.length).fill(NaN);
  const order = ps.map((q, i) => ({ q, i })).sort((a, b) => a.q - b.q);
  let j = 0;
  const cap = Math.max(1000, Math.ceil(mu * 20));
  while (j < order.length && n < cap) {
    while (j < order.length && cdf >= order[j].q) out[order[j++].i] = n;
    p = (p * (n + kk) * r) / (n + 1);
    n++;
    cdf += p;
  }
  return out.map((v) => (Number.isNaN(v) ? n : v));
}

export type Forecast = {
  ok: boolean;
  month: string;
  method: string;
  spendPlanned: number | null;
  p10: number | null;
  p50: number | null;
  p90: number | null;
  note: string;
  inputs: Record<string, unknown>;
};

/**
 * PLAN-01: leads del mes con el presupuesto previsto, siempre como rango. Media = gasto previsto × leads por unidad de
 * gasto de los 90 días cerrados (sin los 7 últimos, que aún maduran) × índice estacional × parte del mes que el cliente
 * atiende. Dispersión de la binomial negativa estimada con la variación mensual de esa tasa (con menos de 3 meses, k = 2:
 * rango ancho a propósito). Con menos de 5 conversiones en la base no se prevé.
 */
export function forecastMonth(x: { month: string; spendPlanned: number | null; base: { cost: number; conversions: number; from: string; to: string }; months: MonthAgg[]; season: { index: number; note: string }; openFraction: number; tipo?: TipoCuenta }): Forecast {
  const empty = (note: string): Forecast => ({ ok: false, month: x.month, method: 'sin_datos', spendPlanned: x.spendPlanned, p10: null, p50: null, p90: null, note, inputs: { base: x.base } });
  if (!x.spendPlanned || x.spendPlanned <= 0) return empty('Sin gasto previsto (ni acuerdo ni presupuestos activos): no hay previsión.');
  if (x.base.conversions < 5 || x.base.cost <= 0) return empty(`Con ${n1(x.base.conversions)} conversiones en la base no hay datos para prever: se dice así en vez de inventar una cifra.`);
  const rate = x.base.conversions / x.base.cost;
  const mu = x.spendPlanned * rate * x.season.index * x.openFraction;
  const rates = x.months
    .filter((m) => m.coveredDays >= m.days - 3 && m.cost > 0 && m.month < x.month)
    .slice(-12)
    .map((m) => m.conversions / m.cost);
  let k = 2;
  if (rates.length >= 3) {
    const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
    const v = rates.reduce((a, b) => a + (b - mean) ** 2, 0) / (rates.length - 1);
    const cv2 = mean > 0 ? v / mean ** 2 : 1;
    k = cv2 > 0.005 ? Math.min(200, Math.max(2, 1 / cv2)) : 200;
  }
  const [p10, p50, p90] = nbQuantiles(mu, k, [0.1, 0.5, 0.9]);
  const parts = [`media ${n1(mu)} ${palabras(x.tipo ?? null).varios}`, x.season.note, x.openFraction < 1 ? `el cliente atiende el ${Math.round(x.openFraction * 100)} % del mes` : null, `dispersión k = ${n1(k)}${rates.length < 3 ? ' (pocos meses: rango ancho)' : ''}`].filter(Boolean);
  return {
    ok: true,
    month: x.month,
    method: 'nb_tasa_gasto_v1',
    spendPlanned: round2(x.spendPlanned),
    p10,
    p50,
    p90,
    note: parts.join(' · '),
    inputs: { rate: Math.round(rate * 1e6) / 1e6, base: x.base, season: x.season.index, openFraction: Math.round(x.openFraction * 1000) / 1000, k: Math.round(k * 100) / 100, months: rates.length, mu: Math.round(mu * 100) / 100 }
  };
}

/** Error publicado de una previsión (PLAN-01): (real − P50) / P50 y si cayó dentro del rango P10-P90. */
export function scoreForecast(f: { p10: number | null; p50: number | null; p90: number | null }, actual: number): { errorPct: number | null; inRange: boolean | null } {
  if (f.p50 === null || f.p10 === null || f.p90 === null) return { errorPct: null, inRange: null };
  return { errorPct: Math.round(((actual - f.p50) / Math.max(f.p50, 1)) * 10000) / 10000, inRange: actual >= f.p10 && actual <= f.p90 };
}

/** Línea del error publicado, para la pantalla y el informe. */
export function forecastErrorLine(f: { month: string; p10: number | null; p50: number | null; p90: number | null; actual: number | null; errorPct: number | null; inRange: boolean | null }): string | null {
  if (f.actual === null || f.p50 === null || f.p10 === null || f.p90 === null) return null;
  return `${monthLabel(f.month)}: previmos entre ${f.p10} y ${f.p90} (lo más probable, ${f.p50}) y fueron ${n1(f.actual)}${f.inRange ? ', dentro del rango' : ', fuera del rango'}${f.errorPct !== null ? ` (error ${pct(f.errorPct)})` : ''}.`;
}

// --- Guion punto 5: ¿dónde hay margen? (versión del paso 7; los escenarios con curva llegan en el paso 10) --------------

export type MarginCampaign = { nativeId: string; name: string | null; limitedByBudget: boolean; budgetLostShare: number | null; cost30: number; conv30: number };
/** `campaigns` o `leadsPerWeek` a null: periodo sin leer por completo (distinto de una lista vacía o de cero leads). */
export function marginItems(x: { campaigns: MarginCampaign[] | null; targetCpl: number | null; measurement: string; capacityPerWeek: number | null; leadsPerWeek: number | null; currency: string | null; tipo?: TipoCuenta }): { blocked: string | null; items: { name: string; line: string }[] } {
  if (x.measurement === 'rota') return { blocked: 'La medición está rota: no se propone escalar nada hasta arreglarla (semáforo ESC-03).', items: [] };
  if (x.campaigns === null) return { blocked: 'Faltan días por leer en los últimos 30 días, sin los 2 últimos: no se propone subir nada hasta completarlos.', items: [] };
  if (x.leadsPerWeek === null) return { blocked: 'Faltan días por leer en los últimos 7 días, sin los 2 últimos: no se puede comprobar la capacidad del cliente ni proponer subidas.', items: [] };
  if (x.capacityPerWeek !== null && x.capacityPerWeek > 0 && x.leadsPerWeek >= x.capacityPerWeek) return { blocked: `El cliente está a su capacidad (${n1(x.leadsPerWeek)} ${palabras(x.tipo ?? null).varios} por semana frente a ${x.capacityPerWeek} que puede atender): no subir; si acaso, bajar o pausar el servicio lleno (NEG-02).`, items: [] };
  const items = x.campaigns
    .filter((c) => c.limitedByBudget && c.conv30 > 0 && (x.targetCpl === null || c.cost30 / c.conv30 <= x.targetCpl))
    .sort((a, b) => (b.budgetLostShare ?? 0) - (a.budgetLostShare ?? 0))
    .slice(0, 3)
    .map((c) => ({
      name: c.name ?? c.nativeId,
      line: `Limitada por presupuesto${c.budgetLostShare !== null ? ` (pierde el ${Math.round(c.budgetLostShare * 100)} % de las impresiones por presupuesto)` : ''} con ${x.tipo === 'tienda' ? 'coste por venta' : 'CPL'} ${money(c.cost30 / c.conv30, x.currency)} en 30 días${x.targetCpl !== null ? ` frente a ${money(x.targetCpl, x.currency)} de objetivo` : ''}. El coste de ${palabras(x.tipo ?? null).costeUno} más será mayor que el medio: el escenario con rango llega en el paso 10 (PLAN-02); subir es decisión del cliente (RC).`
    }));
  return { blocked: null, items };
}

// --- AGE-02: riesgo de baja ------------------------------------------------------------------------------------------

export type ChurnSignal = { key: string; label: string };
export function churnRisk(x: {
  closes: { month: string; stage: string; cpl: number | null; targetCpl: number | null }[];
  /** `null` = falta cobertura de algún día; `0` = cero real. */
  conv30: number | null;
  convPrev30: number | null;
  clientBudgetChanges30: number;
  newUsers30: string[];
  overduePendings: number;
  reportUnsentDays: number | null;
  /** Solo cambia las palabras de la señal (R9). */
  tipo?: TipoCuenta;
}): { level: 'verde' | 'ambar' | 'rojo'; signals: ChurnSignal[]; statsPending: boolean } {
  const s: ChurnSignal[] = [];
  const { conv30, convPrev30 } = x;
  // Con cifras pendientes, `level` solo refleja las demás señales: «verde» no confirma que no haya riesgo.
  const statsPending = conv30 === null || convPrev30 === null;
  const finals = x.closes.filter((c) => c.stage === 'final').sort((a, b) => (a.month < b.month ? 1 : -1)).slice(0, 2);
  const cplOver = finals.length === 2 && finals.every((c) => c.cpl !== null && c.targetCpl !== null && c.cpl > c.targetCpl);
  if (cplOver) s.push({ key: 'cpl_alto_2m', label: `${x.tipo === 'tienda' ? 'Coste por venta' : 'CPL'} por encima del objetivo dos meses seguidos` });
  const down = conv30 !== null && convPrev30 !== null && convPrev30 >= 5 && conv30 < 0.7 * convPrev30;
  if (down) s.push({ key: 'leads_bajan', label: `${palabras(x.tipo ?? null).Varios} a la baja (${n1(conv30)} en 30 días frente a ${n1(convPrev30)} los 30 anteriores)` });
  if (x.clientBudgetChanges30 > 0) s.push({ key: 'presupuesto_cliente', label: `El cliente ha tocado presupuestos (${x.clientBudgetChanges30} cambio(s) en 30 días)` });
  if (x.newUsers30.length) s.push({ key: 'usuario_nuevo', label: `Usuario nuevo en la cuenta: ${x.newUsers30.slice(0, 2).join(', ')}` });
  if (x.overduePendings > 0) s.push({ key: 'cliente_no_contesta', label: `${x.overduePendings} petición(es) al cliente vencida(s) sin respuesta` });
  if (x.reportUnsentDays !== null && x.reportUnsentDays > 10) s.push({ key: 'informe_sin_enviar', label: `Informe del mes pasado sin pasar a envío (${x.reportUnsentDays} días)` });
  const level = s.length >= 3 || (cplOver && down) ? 'rojo' : s.length ? 'ambar' : 'verde';
  return { level, signals: s, statsPending };
}
export const CHURN_LABEL = { verde: 'sin señales', ambar: 'vigilar', rojo: 'riesgo de baja' } as const;

// --- AGE-04: registro de valor ---------------------------------------------------------------------------------------

export type ValueIncident = { kind: string; label: string; title: string; firstSeenAt: string; resolvedAt: string | null; exposure: number | null };
export type ValueInput = {
  currency: string | null;
  incidents: ValueIncident[];
  negatives: { count: number; costBefore30: number };
  auditFixed: string[];
  agencyChanges: number;
  minutes: number;
};
/** Kinds en los que el gasto expuesto es un hecho (algo estaba roto y se gastaba igual). */
export const FACT_KINDS = new Set(['landing_caida', 'medicion_rota', 'cuenta_no_sirve', 'campana_parada_desbocada', 'rechazo_con_gasto']);
/**
 * Regla de honestidad (AGE-04): «gasto evitado» solo se afirma con un hecho (página caída, medición rota): se da el gasto
 * expuesto que guardó el hallazgo y cuánto tardó en resolverse. Lo demás va como rango o «no concluyente».
 */
export function valueLog(x: ValueInput): { lines: string[]; facts: number } {
  const lines: string[] = [];
  let facts = 0;
  for (const i of x.incidents) {
    const hours = i.resolvedAt ? Math.max(0, Math.round((new Date(i.resolvedAt).getTime() - new Date(i.firstSeenAt).getTime()) / 3_600_000)) : null;
    const fact = FACT_KINDS.has(i.kind);
    if (fact) facts++;
    lines.push(
      `${i.label}: ${i.title}. ${hours !== null ? `Resuelto en ${hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} días`} desde que se detectó` : 'Sigue abierto'}${fact && i.exposure ? `; gasto expuesto mientras duró: ${money(i.exposure, x.currency)} (hecho medido, no una estimación de ahorro)` : ''}.`
    );
  }
  if (x.negatives.count) lines.push(`${x.negatives.count} búsqueda(s) sin intención excluida(s). En los 30 días anteriores se habían llevado ${money(x.negatives.costBefore30, x.currency)}; lo que se deja de gastar está entre 0 y esa cifra al mes y no es concluyente (Google puede llevar ese dinero a otras búsquedas).`);
  if (x.auditFixed.length) lines.push(`Corregido de la auditoría de higiene: ${x.auditFixed.slice(0, 5).join('; ')}${x.auditFixed.length > 5 ? ` y ${x.auditFixed.length - 5} más` : ''}.`);
  if (x.agencyChanges) lines.push(`${x.agencyChanges} cambio(s) hechos por la agencia en la cuenta.`);
  if (x.minutes) lines.push(`Tiempo registrado en la cuenta: ${Math.round(x.minutes / 6) / 10} h.`);
  if (!lines.length) lines.push('No hay cambios ni incidencias registrados este mes.');
  return { lines, facts };
}

// --- INF-03: informe mensual al cliente ------------------------------------------------------------------------------

export type Split = { cost: number; conversions: number };
export type ReportInput = {
  clientName: string;
  accountName: string;
  month: string;
  currency: string | null;
  goal: { kind: 'acordado' | 'provisional' | 'linea_base'; cpl: number | null; budget: number | null; outcome: string | null } | null;
  /** En una tienda se habla de ventas aunque no haya objetivo pactado. */
  tienda?: boolean;
  close: { spend: number; conversions: number; cpl: number | null; complete: boolean; missingDays: number; verdict: string };
  prevMonth: { conversions: number; spend: number } | null;
  measurementBroken: boolean;
  split: { nonBrand: Split; brand: Split; automatic: Split; termsAvailable: boolean; automaticNames: string[] };
  value: string[];
  outside: string[];
  forecast: { p10: number | null; p50: number | null; p90: number | null; note: string; month: string } | null;
  lastForecastLine: string | null;
  asks: string[];
};

const leadWord = (g: ReportInput['goal'], tienda = false) => (g?.outcome === 'citas' ? 'citas' : tienda || g?.outcome === 'ventas' ? 'ventas' : 'contactos');

/**
 * Una página, seis bloques (INF-03): objetivo frente a resultado · leads sin marca aparte de marca (y «automático sin
 * desglose») · qué hicimos y qué efecto tuvo · qué detectamos fuera de la cuenta · previsión del mes próximo · lo que
 * necesitamos de ti. Nunca cuota de impresiones ni CTR. Es un borrador: lo revisa y lo envía una persona.
 */
export function clientReportText(r: ReportInput): { subject: string; body: string } {
  const L: string[] = [];
  const w = leadWord(r.goal, r.tienda);
  const cosas = r.tienda ? 'ventas' : 'contactos';
  const unit = w.slice(0, -1);
  // «Ventas» y «citas» son femeninas; «contactos», no.
  const fem = w !== 'contactos';
  // R7: solo un objetivo pactado permite decir si se cumple; lo provisional y la línea base son referencia.
  const agreedCpl = r.goal?.kind === 'acordado' && r.goal.cpl ? r.goal.cpl : null;
  const ml = monthLabel(r.month);
  L.push('Hola,', '', `Este es el resumen de ${ml} de la publicidad en Google de ${r.clientName}.`, '');
  L.push('1. OBJETIVO Y RESULTADO');
  if (r.goal?.kind === 'acordado' && r.goal.cpl) L.push(`- Lo pactado: que cada ${w.slice(0, -1) || 'contacto'} cueste como mucho ${money(r.goal.cpl, r.currency)}${r.goal.budget ? `, con ${money(r.goal.budget, r.currency)} al mes en anuncios` : ''}.`);
  else if (r.goal?.cpl) L.push(`- Aún no tenemos un objetivo pactado contigo. Solo como referencia, no como objetivo: ${r.goal.kind === 'linea_base' ? `lo que costaba cada ${unit} antes` : `la estimación provisional por ${unit}`} (${money(r.goal.cpl, r.currency)}). Nos gustaría fijarlo juntos.`);
  else L.push('- Aún no tenemos un objetivo pactado contigo. Nos gustaría fijarlo juntos.');
  const noData = !r.close.complete && r.close.missingDays >= daysInMonth(r.month);
  if (noData) L.push(`- Faltan los datos de todo el mes. Aún no podemos confirmar la inversión ni ${r.tienda ? 'las' : 'los'} ${cosas}.`);
  else L.push(`- ${r.close.complete ? 'Este mes' : 'Resultado provisional'}: ${n1(r.close.conversions)} ${w} con ${money(r.close.spend, r.currency)} invertidos${r.close.cpl !== null ? ` (${money(r.close.cpl, r.currency)} ${fem ? 'cada una' : 'cada uno'})` : ''}${r.prevMonth ? `; el mes anterior, ${n1(r.prevMonth.conversions)} con ${money(r.prevMonth.spend, r.currency)}` : ''}.`);
  if (agreedCpl === null) L.push(`- Sin objetivo fiable: aún no podemos valorar el coste por ${unit} contra un objetivo pactado.`);
  else if (r.close.complete && !r.measurementBroken && r.close.cpl !== null) L.push(`- ${r.close.cpl <= agreedCpl ? 'Dentro del objetivo.' : `Por encima del objetivo (${pct(r.close.cpl / agreedCpl - 1)}).`}`);
  if (r.measurementBroken) L.push(`- La medición de ${cosas} falló algunos días. El coste por ${cosas.slice(0, -1)} puede ser impreciso.`);
  if (!noData && !r.close.complete && r.close.missingDays) L.push(`- Faltan ${r.close.missingDays} día(s) por confirmar en los datos de Google: las cifras pueden moverse un poco.`);
  L.push('', r.tienda ? '2. DE DÓNDE VIENEN LAS VENTAS' : '2. DE DÓNDE VIENEN LOS CONTACTOS');
  if (r.split.termsAvailable) {
    L.push(`- Búsquedas que no nombran tu marca (clientes nuevos): ${n1(r.split.nonBrand.conversions)} ${w} con ${money(r.split.nonBrand.cost, r.currency)}.`);
    L.push(`- Búsquedas de tu marca (gente que ya te conocía; es gasto de defensa, no captación): ${n1(r.split.brand.conversions)} ${w} con ${money(r.split.brand.cost, r.currency)}.`);
  } else L.push('- Este mes no hemos podido separar las búsquedas de tu marca de las demás (faltan los datos de búsquedas).');
  if (r.split.automatic.cost > 0) L.push(`- Campañas automáticas de Google sin desglose (${r.split.automaticNames.slice(0, 3).join(', ') || 'Performance Max'}): ${n1(r.split.automatic.conversions)} ${w} con ${money(r.split.automatic.cost, r.currency)}. Google no dice qué búsquedas o anuncios ${fem ? 'las' : 'los'} trajeron, y no está probado que sean adicionales a ${fem ? 'las' : 'los'} que llegarían igualmente.`);
  L.push('', '3. QUÉ HEMOS HECHO Y QUÉ EFECTO HA TENIDO');
  for (const v of r.value.slice(0, 8)) L.push(`- ${v}`);
  L.push('', '4. QUÉ HEMOS VISTO FUERA DE LOS ANUNCIOS');
  if (r.outside.length) for (const o of r.outside.slice(0, 5)) L.push(`- ${o}`);
  else L.push('- No hay otras incidencias registradas en este apartado.');
  L.push('', '5. QUÉ ESPERAMOS EL MES QUE VIENE');
  if (r.forecast && r.forecast.p50 !== null) L.push(`- Con el presupuesto actual, entre ${r.forecast.p10} y ${r.forecast.p90} ${w} en ${monthLabel(r.forecast.month)} (lo más probable, unos ${r.forecast.p50}). Es un rango, no una promesa: con estos volúmenes un mes puede variar bastante.`);
  else L.push('- Aún no hay datos suficientes para dar un rango fiable del mes que viene.');
  if (r.lastForecastLine) L.push(`- Cómo acertamos: ${r.lastForecastLine}`);
  L.push('', '6. LO QUE NECESITAMOS DE TI');
  if (r.asks.length) for (const a of r.asks.slice(0, 6)) L.push(`- ${a}`);
  else L.push('- Nada pendiente por tu parte este mes. ¡Gracias!');
  L.push('', 'Cualquier duda, responde a este correo y lo vemos.', '', 'Un saludo,', 'El equipo de Kijutech');
  return { subject: `${r.clientName}: resumen de Google Ads de ${ml}`, body: L.join('\n') };
}

// --- INF-04: aviso proactivo al cliente (borrador) -------------------------------------------------------------------

/** Kinds de hallazgo que suelen ser «algo suyo está roto» (su web, su formulario, su forma de pago). */
export const CLIENT_NOTICE_KINDS = new Set(['landing_caida', 'medicion_rota', 'cuenta_no_sirve']);
/** En una tienda no hay formulario ni contactos que contar: se habla de ventas y pedidos. */
const NOTICE_STORE = {
  inflada: {
    duda: 'puede que Google esté contando más ventas de las que hay de verdad (por ejemplo, el mismo pedido contado varias veces). Aún no es seguro; nos gustaría revisarlo contigo',
    hecho: 'Google está contando más ventas de las que hay de verdad (por ejemplo, el mismo pedido contado varias veces). Así la puja persigue ventas que no existen; necesitamos revisar contigo la página de confirmación del pedido'
  },
  rota: {
    duda: 'puede que las ventas de la tienda hayan dejado de registrarse como antes (por ejemplo, tras un cambio en la web). Aún no es seguro; nos gustaría comprobarlo contigo',
    hecho: 'las ventas de la tienda han dejado de registrarse como antes. Puede ser un cambio en la web; necesitamos comprobarlo contigo'
  }
} as const;
export function clientNoticeText(x: { clientName: string; kind: string; title: string; lines: string[]; data?: unknown; evidence?: unknown; confidence?: string | null; tienda?: boolean }): { subject: string; body: string } | null {
  if (!CLIENT_NOTICE_KINDS.has(x.kind)) return null;
  // Mejora D9: la medición inflada es lo contrario de la rota (se cuentan contactos de más), con su propio texto.
  const inflated = isInflatedMeasurement(x);
  const cosas = x.tienda ? 'ventas' : 'contactos';
  // Mejora N5 (tanda 3): una sospecha, una alarma sin segunda señal o la etiqueta que desaparece no son un fallo seguro:
  // el borrador lo dice como posibilidad («puede que»), no como hecho.
  const soft = x.kind === 'medicion_rota' && isTentativeMeasurement(x);
  const what =
    x.kind === 'landing_caida'
      ? 'una de las páginas de tu web a la que llevan los anuncios no carga. Mientras siga así, los anuncios gastan y los clientes no pueden ' + (x.tienda ? 'comprar' : 'contactar')
      : x.tienda && x.kind === 'medicion_rota'
        ? NOTICE_STORE[inflated ? 'inflada' : 'rota'][soft ? 'duda' : 'hecho']
      : inflated
        ? soft
          ? 'puede que Google esté contando más contactos de los que llegan de verdad (por ejemplo, el mismo formulario contado varias veces). Aún no es seguro; nos gustaría revisarlo contigo'
          : 'Google está contando más contactos de los que llegan de verdad (por ejemplo, el mismo formulario contado varias veces). Así la puja persigue contactos que no existen; necesitamos revisar contigo la web o la página de gracias'
        : x.kind === 'medicion_rota'
        ? soft
          ? 'puede que los contactos que llegan desde la web hayan dejado de registrarse como antes (por ejemplo, tras un cambio en la web o en el formulario). Aún no es seguro; nos gustaría comprobarlo contigo'
          : 'los contactos que llegan desde la web han dejado de registrarse como antes. Puede ser un cambio en el formulario o en la web; necesitamos comprobarlo contigo'
        : 'Google ha dejado de mostrar los anuncios de la cuenta. Suele deberse a un problema con el pago o con una verificación de Google';
  const detail = x.lines.filter((l) => !/\b(cuota|ctr|impresiones)\b/i.test(l)).slice(0, 2);
  const body = [
    'Hola,',
    '',
    `Te escribimos porque hemos detectado que ${what}.`,
    ...(detail.length ? ['', 'Lo que hemos visto:', ...detail.map((d) => `- ${d}`)] : []),
    '',
    x.kind === 'cuenta_no_sirve' ? '¿Puedes revisar la forma de pago de Google Ads o decirnos si has recibido algún aviso de Google?' : '¿Puedes revisarlo o decirnos a quién se lo comentamos? Si nos das acceso, lo miramos nosotros.',
    '',
    'Un saludo,',
    'El equipo de Kijutech'
  ];
  return { subject: `${x.clientName}: ${x.kind === 'landing_caida' ? 'una página de la web no carga' : inflated ? (soft ? `puede que se cuenten ${cosas} de más` : `se están contando ${cosas} de más`) : x.kind === 'medicion_rota' ? (soft ? `puede que no se estén registrando ${x.tienda ? 'las' : 'los'} ${cosas}` : `no se están registrando ${x.tienda ? 'las' : 'los'} ${cosas}`) : 'los anuncios no se están mostrando'}`, body: body.join('\n') };
}

// --- INF-08: ficha de reunión ----------------------------------------------------------------------------------------

export function meetingSheet(x: {
  clientName: string;
  accountName: string;
  date: string;
  currency: string | null;
  goalLine: string;
  monthLine: string;
  happened: string[];
  did: string[];
  worked: string[];
  askedNotDone: string[];
  propose: string[];
  /** null: comparación pendiente; []: sin explicación concluyente. */
  diagnosis: string[] | null;
}): string {
  const block = (t: string, l: string[], empty: string) => [t, ...(l.length ? l.slice(0, 6).map((v) => `- ${v}`) : [`- ${empty}`]), ''];
  return [
    `FICHA DE REUNIÓN · ${x.clientName} (${x.accountName}) · ${x.date}`,
    '',
    `Objetivo: ${x.goalLine}`,
    `Este mes: ${x.monthLine}`,
    '',
    ...block('QUÉ PASÓ', x.happened, 'Sin incidencias.'),
    ...block('QUÉ HICIMOS', x.did, 'Vigilancia sin cambios.'),
    ...block('QUÉ FUNCIONÓ', x.worked, 'Nada concluyente todavía.'),
    ...block('QUÉ LE PEDIMOS Y NO HA HECHO', x.askedNotDone, 'Nada pendiente.'),
    ...block('QUÉ PROPONEMOS', x.propose, 'Seguir igual.'),
    ...block(
      'SI PREGUNTA «¿POR QUÉ HAN BAJADO LOS LEADS?» (versión cliente, sin jerga)',
      x.diagnosis ?? [],
      x.diagnosis === null
        ? 'Pendiente: faltan datos de los últimos 30 días o de los 30 anteriores, y sin los dos periodos completos no se pueden comparar.'
        : 'No hay una explicación concluyente que añadir.'
    )
  ].join('\n');
}

// --- INF-02: resumen de la semana ------------------------------------------------------------------------------------

export type WeekAccount = {
  name: string;
  tienda?: boolean;
  currency: string | null;
  /** `null` = dato pendiente o desconocido; `0` = cero real, ya medido. No son intercambiables. */
  cost: number | null;
  conversions: number | null;
  prevConversions: number | null;
  /**
   * Días maduros (AAAA-MM-DD, ambos incluidos) de `cost`/`conversions` y de `prevConversions`. Solo fecha esas cifras:
   * cambios, hallazgos y peticiones siguen siendo de la semana de calendario. Sin él, el texto no rotula fechas.
   */
  statsPeriod?: { from: string; to: string; prevFrom: string; prevTo: string };
  changes: { agencia: number; cliente: number; google: number };
  openFindings: number;
  urgent: number;
  overduePendings: number;
  churn: 'verde' | 'ambar' | 'rojo';
  /** Faltan leads de los 60 días maduros que compara el riesgo de baja: `churn` es parcial. */
  churnStatsPending?: boolean;
};

/** « del 14 al 18 dic», « del 28 nov al 2 dic» o « el 14 dic». Lee el texto de la fecha, sin zona horaria. */
function weekStatsRange(from: string, to: string): string {
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const day = (d: string) => String(Number(d.slice(8, 10)));
  const dayMonth = (d: string) => `${day(d)} ${months[Number(d.slice(5, 7)) - 1]}`;
  if (from === to) return ` el ${dayMonth(to)}`;
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return ` del ${sameMonth ? day(from) : dayMonth(from)} al ${dayMonth(to)}`;
}

/**
 * Lo que dice el resumen de UNA cuenta («800 €, 4 leads · 1 urgente(s) · …»), sin el nombre; `null` si no tiene novedad.
 * La pantalla lo usa por cuenta (P3 de la revisión del 29 nov: antes casaba la línea por prefijo del nombre y dos cuentas
 * con el mismo prefijo se mezclaban).
 * Con `statsPeriod`, las cifras y su comparación dicen de qué días son.
 * Si falta una cifra (`null`), lo dice («Datos pendientes», «Comparación pendiente») y nunca devuelve `null`: una cuenta
 * con datos desconocidos no es una cuenta sin novedad.
 */
export function weeklyAccountText(a: WeekAccount): string | null {
  const period = a.statsPeriod ? weekStatsRange(a.statsPeriod.from, a.statsPeriod.to) : '';
  const prevPeriod = a.statsPeriod ? weekStatsRange(a.statsPeriod.prevFrom, a.statsPeriod.prevTo) : '';
  const bits: string[] = [];
  if (a.urgent) bits.push(`${a.urgent} urgente(s)`);
  if (a.churn === 'rojo') bits.push('riesgo de baja');
  if (a.churnStatsPending) bits.push(`Riesgo de baja por completar: faltan ${a.tienda ? 'ventas' : 'leads'} de los 60 días que se comparan`);
  if (a.prevConversions === null) {
    bits.push(`Comparación pendiente${prevPeriod ? `: faltan ${a.tienda ? 'las ventas' : 'los leads'}${prevPeriod}` : ''}`);
  } else if (a.conversions !== null && a.prevConversions >= 3) {
    const delta = a.conversions / a.prevConversions - 1;
    if (Math.abs(delta) >= 0.3) bits.push(`${a.tienda ? 'ventas' : 'leads'} ${pct(delta)} (${n1(a.conversions)} frente a ${n1(a.prevConversions)}${prevPeriod})`);
  }
  if (a.changes.cliente || a.changes.google) bits.push(`cambios ajenos: ${[a.changes.cliente ? `${a.changes.cliente} del cliente` : '', a.changes.google ? `${a.changes.google} de Google` : ''].filter(Boolean).join(', ')}`);
  if (a.overduePendings) bits.push(`${a.overduePendings} petición(es) al cliente vencida(s)`);
  if (a.openFindings && !a.urgent) bits.push(`${a.openFindings} hallazgo(s) abiertos`);
  let head: string;
  if (a.cost === null && a.conversions === null) {
    head = `Datos pendientes${period}`;
  } else if (a.conversions === null) {
    head = `Datos pendientes de ${a.tienda ? 'ventas' : 'leads'}${period}${a.cost === null ? '' : ` (gasto: ${money(a.cost, a.currency)})`}`;
  } else if (a.cost === null) {
    head = `Datos pendientes de gasto${period} (${n1(a.conversions)} ${a.tienda ? 'ventas' : 'leads'})`;
  } else {
    if (!bits.length) return null;
    head = `${money(a.cost, a.currency)}, ${n1(a.conversions)} ${a.tienda ? 'ventas' : 'leads'}${period}`;
  }
  return [head, ...bits].join(' · ');
}

/** Solo las cuentas con algo que decir; el resto, en una línea («N cuentas sin novedad»). */
export function weeklyLines(accounts: WeekAccount[]): { lines: string[]; quiet: number } {
  const lines: string[] = [];
  let quiet = 0;
  for (const a of accounts) {
    const text = weeklyAccountText(a);
    if (text === null) {
      quiet++;
      continue;
    }
    lines.push(`${a.name}: ${text}`);
  }
  return { lines, quiet };
}
