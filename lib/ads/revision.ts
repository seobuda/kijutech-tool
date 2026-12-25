import 'server-only';

// Google Ads · paso 7 (docs/ads/DISENO-TECNICO-ADS.md «Paso revision»): acuerdo de objetivos real (NEG-01), cierre de mes
// (INF-07), previsión con rango y su error publicado (PLAN-01, ESC-05), registro de valor (AGE-04), riesgo de baja
// (AGE-02), informe mensual al cliente (INF-03), aviso proactivo (INF-04), ficha de reunión (INF-08) y resumen de la semana
// (INF-02). Todo por código, sin IA. Nada escribe en Google Ads; nada sale hacia un cliente sin una persona: el informe y
// los avisos pasan por las comunicaciones del núcleo con aprobación forzada (createClientMessage, forceApproval).
// Funciones internas (server-only): las acciones 'use server' comprueban el permiso antes de llamarlas.
import { createClientMessage } from '@/lib/core/comms';
import { KIND_INFO, monthPace, monthReference, paceBand, type ChangeIn, type FindingKind } from '@/lib/ads/finding-rules';
import * as fs from '@/lib/ads/findings-store';
import * as rs from '@/lib/ads/revision-store';
import { addDays, daysBetween, zonedParts } from '@/lib/ads/rules';
import { maturePeriod } from '@/lib/ads/periodo';
import { diaDelRitmo } from '@/lib/ads/cierre-rules';
import { proyeccionGasto } from '@/lib/ads/mes-v2';
import { mergeThresholds } from '@/lib/ads/thresholds';
import { getAccount, getSettingsRow } from '@/lib/ads/store';
import { classifyTerm } from '@/lib/ads/audit-rules';
import { auditDataRows, currentAudit, listItems, updateAudit } from '@/lib/ads/audit-store';
import { currentReview as currentPlanReview, updateReview as updatePlanReview } from '@/lib/ads/plan-store';
import { fichaFor } from '@/lib/ads/audit';
import { appliedProposals, termRows } from '@/lib/ads/term-store';
import { isByHand } from '@/lib/ads/term-labels';
import { SIM_AGREEMENTS } from '@/lib/ads/sim';
import {
  agreementCpl,
  agreementProblem,
  budgetProposal,
  CALENDAR_KIND_LABEL,
  churnRisk,
  clientNoticeText,
  clientReportText,
  closedDays,
  closeMonth,
  forecastErrorLine,
  forecastMonth,
  isMonth,
  marginItems,
  meetingSheet,
  money,
  monthEnd,
  monthLabel,
  monthlyAggregates,
  monthStart,
  nextMonth,
  OUTCOME_LABEL,
  prevMonth,
  QUALITY,
  QUALITY_LABEL,
  scoreForecast,
  seasonIndex,
  valueLog,
  weeklyLines,
  type AgreementForm,
  type BudgetRow,
  type CalendarEntry,
  type CloseCalc,
  type Forecast,
  type Quality,
  type WeekAccount
} from '@/lib/ads/revision-rules';
import { db } from '@/lib/db/drizzle';
import { adsBudgets, adsCampaigns, type AdsAccount } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { daysInMonth } from '@/lib/ads/finding-rules';
import { isInflatedMeasurement } from '@/lib/ads/medicion-rama';
import { isFinalizableClose, monthCloseBlockReason } from '@/lib/ads/month-status';

export class AdsRevisionError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsRevisionError';
  }
}
type Who = { id: number; name: string | null; email: string };
const DEFAULT_TZ = 'Europe/Madrid';
const round2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const todayOf = (acc: Pick<AdsAccount, 'timeZone'>, now: Date) => zonedParts(now, acc.timeZone || DEFAULT_TZ).date;

// --- Acuerdo de objetivos ---------------------------------------------------------------------------------------------

export type GoalInfo = {
  source: 'acuerdo' | 'simulado' | null;
  kind: 'acordado' | 'provisional' | null;
  version: number | null;
  validFrom: string | null;
  cplMax: number | null;
  budgetMin: number | null;
  budgetUsual: number | null;
  budgetMax: number | null;
  capacityPerWeek: number | null;
  calendar: CalendarEntry[];
  /** Formulario completo (con la cuota de agencia: quitarla antes de enviarla al navegador si no es administrador). */
  form: AgreementForm | null;
  quality: Quality | null;
  agreedBy: string | null;
};
const NO_GOAL: GoalInfo = { source: null, kind: null, version: null, validFrom: null, cplMax: null, budgetMin: null, budgetUsual: null, budgetMax: null, capacityPerWeek: null, calendar: [], form: null, quality: null, agreedBy: null };

/** Normaliza un formulario guardado (jsonb) al tipo, sin confiar en lo que haya dentro. */
export function parseAgreementForm(raw: unknown, today: string): AgreementForm | null {
  if (!raw || typeof raw !== 'object' || !Object.keys(raw).length) return null;
  const r = raw as Record<string, unknown>;
  const s = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
  const q = (v: unknown): Quality => (QUALITY.includes(v as Quality) ? (v as Quality) : 'sector');
  const services = Array.isArray(r.services)
    ? r.services.slice(0, 12).map((x) => {
        const o = (x ?? {}) as Record<string, unknown>;
        const qq = (o.quality ?? {}) as Record<string, unknown>;
        return {
          name: s(o.name, 120),
          ticket: num(o.ticket),
          margin: num(o.margin),
          closeRate: num(o.closeRate),
          recurrence: num(o.recurrence),
          share: num(o.share),
          capacityPerWeek: num(o.capacityPerWeek),
          quality: { ticket: q(qq.ticket), margin: q(qq.margin), closeRate: q(qq.closeRate), recurrence: q(qq.recurrence) }
        };
      })
    : [];
  const calendar: CalendarEntry[] = Array.isArray(r.calendar)
    ? r.calendar
        .slice(0, 30)
        .map((x) => {
          const o = (x ?? {}) as Record<string, unknown>;
          return { from: s(o.from, 10), to: s(o.to, 10), kind: (Object.keys(CALENDAR_KIND_LABEL).includes(String(o.kind)) ? o.kind : 'cierre') as CalendarEntry['kind'], note: s(o.note, 120) };
        })
        .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.from) && /^\d{4}-\d{2}-\d{2}$/.test(c.to))
    : [];
  return {
    outcome: (['ventas', 'citas', 'leads_cualificados', 'leads'].includes(String(r.outcome)) ? r.outcome : 'leads') as AgreementForm['outcome'],
    leadType: r.leadType === 'cualificado' ? 'cualificado' : 'bruto',
    services,
    investShare: num(r.investShare),
    investShareQuality: q(r.investShareQuality),
    agencyFeeMonthly: num(r.agencyFeeMonthly),
    budgetMin: num(r.budgetMin),
    budgetUsual: num(r.budgetUsual),
    budgetMax: num(r.budgetMax),
    capacityPerWeek: num(r.capacityPerWeek),
    calendar,
    validLead: s(r.validLead),
    qualifiedLead: s(r.qualifiedLead),
    whoMarks: s(r.whoMarks, 200),
    rulesNoHace: s(r.rulesNoHace, 1000),
    rulesNoTocar: s(r.rulesNoTocar, 1000),
    rulesSeparaciones: s(r.rulesSeparaciones, 1000),
    agreedWith: s(r.agreedWith, 120),
    agreedOn: /^\d{4}-\d{2}-\d{2}$/.test(s(r.agreedOn, 10)) ? s(r.agreedOn, 10) : today,
    notes: s(r.notes, 2000)
  };
}

/** Leads al mes de la cuenta (90 días cerrados, sin los 7 últimos que aún maduran), para repartir la cuota de agencia. */
function leadsPerMonthOf(daily: { day: string; conversions: number }[], today: string): number | null {
  const to = addDays(today, -8);
  const from = addDays(to, -89);
  const c = daily.filter((d) => d.day >= from && d.day <= to).reduce((s, d) => s + d.conversions, 0);
  return c > 0 ? round2(c / 3) : null;
}

export async function goalInfo(tenantId: string, acc: AdsAccount, today: string, leadsPerMonth: number | null): Promise<GoalInfo> {
  if (acc.simulated) {
    const s = SIM_AGREEMENTS[acc.customerId];
    if (!s) return NO_GOAL;
    const validFrom = addDays(today, -s.daysAgo);
    if (!s.form) return { ...NO_GOAL, source: 'simulado', kind: s.kind, version: 1, validFrom, cplMax: s.cplMax ?? null, budgetUsual: s.budgetUsual ?? null, quality: 'sector' };
    const form = parseAgreementForm({ ...s.form, agreedOn: validFrom }, today)!;
    const cpl = agreementCpl(form, leadsPerMonth);
    return { source: 'simulado', kind: s.kind, version: 1, validFrom, cplMax: cpl.cplMax, budgetMin: form.budgetMin, budgetUsual: form.budgetUsual, budgetMax: form.budgetMax, capacityPerWeek: form.capacityPerWeek, calendar: form.calendar, form, quality: cpl.quality, agreedBy: form.agreedWith };
  }
  if (!acc.clientId) return NO_GOAL;
  const g = await fs.latestGoal(tenantId, acc.clientId);
  if (!g) return NO_GOAL;
  const form = parseAgreementForm(g.agreement, today);
  const dq = (g.dataQuality ?? {}) as Record<string, unknown>;
  return {
    source: 'acuerdo',
    kind: g.kind as 'acordado' | 'provisional',
    version: g.version,
    validFrom: g.validFrom,
    cplMax: num(g.cplMax),
    budgetMin: num(g.budgetMin),
    budgetUsual: num(g.budgetUsual),
    budgetMax: num(g.budgetMax),
    capacityPerWeek: g.capacityPerWeek,
    calendar: form?.calendar ?? [],
    form,
    quality: QUALITY.includes(dq.cplQuality as Quality) ? (dq.cplQuality as Quality) : g.kind === 'provisional' ? null : 'sector',
    agreedBy: g.agreedBy
  };
}

const OBJETIVO_CAMBIADO = 'El objetivo ha cambiado mientras lo preparabas. Recarga la página antes de pactar.';

/**
 * Guardar una versión nueva del acuerdo (NEG-01). El CPL máximo sale de la fórmula, nunca se escribe a mano. La cuota de
 * agencia solo la ve y la cambia un administrador: si guarda otra persona, se conserva la de la versión anterior.
 */
export async function saveAgreement(tenantId: string, user: Who, accountId: string, input: unknown, opts: { isAdmin: boolean; reason: string | null; baseVersion?: number | null }, now: Date = new Date()): Promise<{ version: number; cplMax: number }> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) throw new AdsRevisionError('Esa cuenta no existe.');
  if (acc.simulated) throw new AdsRevisionError('Las cuentas simuladas no tienen cliente: su acuerdo es de muestra y no se guarda.');
  if (!acc.clientId) throw new AdsRevisionError('Vincula antes la cuenta con su cliente (Ajustes de Google Ads): el acuerdo es del cliente.');
  const today = todayOf(acc, now);
  const form = parseAgreementForm(input, today);
  if (!form) throw new AdsRevisionError('El formulario llegó vacío.');
  const problem = agreementProblem(form);
  if (problem) throw new AdsRevisionError(problem);
  const prev = await fs.latestGoal(tenantId, acc.clientId);
  // `baseVersion`: la versión que veía quien pacta. Si otra persona pactó mientras tanto, no se pisa.
  if (opts.baseVersion !== undefined && opts.baseVersion !== (prev?.version ?? null)) throw new AdsRevisionError(OBJETIVO_CAMBIADO);
  const prevForm = prev ? parseAgreementForm(prev.agreement, today) : null;
  if (!opts.isAdmin) form.agencyFeeMonthly = prevForm?.agencyFeeMonthly ?? null;
  const reason = (opts.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (prev && reason.length < 3) throw new AdsRevisionError('Di en una línea por qué cambia el acuerdo (precios, equipo comercial, revisión de 6 meses…).');
  const accounts = (await fs.accountsOfClient(tenantId, acc.clientId)).filter((a) => !a.simulated);
  const currencies = [...new Set(accounts.map((a) => a.currency).filter(Boolean))];
  if (currencies.length > 1) throw new AdsRevisionError(`Las cuentas de este cliente usan monedas distintas (${currencies.join(', ')}): el acuerdo no puede tener una sola cifra.`);
  const daily = await fs.dailyTotalsByAccount(accounts.map((a) => a.id), addDays(today, -100), today, tenantId);
  const byDay = new Map<string, number>();
  for (const d of daily) byDay.set(d.day, (byDay.get(d.day) ?? 0) + d.conversions);
  const lpm = leadsPerMonthOf([...byDay].map(([day, conversions]) => ({ day, conversions })), today);
  const cpl = agreementCpl(form, lpm);
  if (!cpl.ok || cpl.cplMax === null) throw new AdsRevisionError(cpl.error ?? 'No se pudo calcular el CPL máximo.');
  const perField: Record<string, string> = { investShare: form.investShareQuality };
  for (const s of form.services) for (const [k, v] of Object.entries(s.quality)) perField[`${s.name}.${k}`] = v as string;
  const version = await rs.insertGoalVersion({
    tenantId,
    clientId: acc.clientId,
    kind: 'acordado',
    cplMax: cpl.cplMax.toFixed(2),
    budgetMin: form.budgetMin?.toFixed(2) ?? null,
    budgetUsual: form.budgetUsual?.toFixed(2) ?? null,
    budgetMax: form.budgetMax?.toFixed(2) ?? null,
    capacityPerWeek: form.capacityPerWeek === null ? null : Math.round(form.capacityPerWeek),
    calendar: { entries: form.calendar },
    rules: { noHace: form.rulesNoHace, noTocar: form.rulesNoTocar, separaciones: form.rulesSeparaciones },
    dataQuality: { cplQuality: cpl.quality, perField, leadValue: cpl.leadValue, cplGross: cpl.cplGross, feePerLead: cpl.feePerLead, leadsPerMonth: lpm, currency: currencies[0] ?? acc.currency },
    agreedBy: `${form.agreedWith} · con ${user.name || user.email}`.slice(0, 120),
    validFrom: form.agreedOn,
    notes: form.notes || null,
    agreement: form as unknown as Record<string, unknown>,
    changeReason: prev ? reason : 'Primer acuerdo',
    createdBy: user.id
  }, opts.baseVersion);
  if (version === null) throw new AdsRevisionError(OBJETIVO_CAMBIADO);
  return { version, cplMax: cpl.cplMax };
}

// --- Datos de una cuenta para el mes ----------------------------------------------------------------------------------

export type AccountData = {
  acc: AdsAccount;
  today: string;
  daily: { day: string; cost: number; conversions: number; clicks: number }[];
  covered: Set<string>;
  budgets: BudgetRow[];
  campaigns: { nativeId: string; name: string | null; status: string | null; servingStatus: string | null; channelType: string | null; budgetNativeId: string | null; startDate: string | null; endDate: string | null; adSchedule: unknown }[];
  goal: GoalInfo;
  leadsPerMonth: number | null;
  /** Cambios de importe de los últimos 9 días: el nivel del ritmo empieza después del último (como en Cartera). */
  budgetChanges: ChangeIn[];
  /** Margen del ritmo para el día de hoy (el mismo de Cartera, con los umbrales de la agencia). */
  paceBand: number;
  /** Día desde el que se calcula el ritmo (`diaDelRitmo`): de madrugada, ayer. */
  ritmo: { today: string; hasta: string | null };
};

export async function loadAccountData(tenantId: string, acc: AdsAccount, now: Date, historyDays = 800): Promise<AccountData> {
  const today = todayOf(acc, now);
  const from = addDays(today, -historyDays);
  const daily = (await fs.dailyTotalsByAccount([acc.id], from, today, tenantId)).map((d) => ({ day: d.day, cost: d.cost, conversions: d.conversions, clicks: d.clicks }));
  const covered = (await fs.coveredDaysByAccount([acc.id], from, today, tenantId)).get(acc.id) ?? new Set<string>();
  const camps = await db.select().from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, acc.id)));
  const buds = await db.select().from(adsBudgets).where(and(eq(adsBudgets.tenantId, tenantId), eq(adsBudgets.accountId, acc.id)));
  const budgets: BudgetRow[] = buds.map((b) => {
    const cs = camps.filter((c) => c.budgetNativeId === b.nativeId && c.status === 'ENABLED');
    return { nativeId: b.nativeId, name: b.name, amount: num(b.amount), period: b.period, status: b.status, campaigns: cs.map((c) => c.name ?? c.nativeId), shared: b.explicitlyShared || cs.length > 1 };
  });
  const leadsPerMonth = leadsPerMonthOf(daily, today);
  const settings = await getSettingsRow(tenantId);
  return {
    acc,
    today,
    daily,
    covered,
    budgets,
    campaigns: camps.map((c) => ({ nativeId: c.nativeId, name: c.name, status: c.status, servingStatus: c.servingStatus, channelType: c.channelType, budgetNativeId: c.budgetNativeId, startDate: c.startDate, endDate: c.endDate, adSchedule: c.adSchedule ?? null })),
    goal: await goalInfo(tenantId, acc, today, leadsPerMonth),
    leadsPerMonth,
    budgetChanges: (await fs.budgetChangesByAccount(tenantId, [acc.id], new Date(now.getTime() - 9 * 86_400_000))).get(acc.id) ?? [],
    paceBand: paceBand(Number(today.slice(8, 10)), mergeThresholds((settings?.state as { thresholds?: unknown } | undefined)?.thresholds)),
    ritmo: diaDelRitmo(now, acc.timeZone || DEFAULT_TZ, covered)
  };
}

/** Objetivo, presupuestos y campañas como los piden las reglas del ritmo. */
function paceInput(d: AccountData) {
  return {
    goal: d.goal.kind ? { kind: d.goal.kind, cplMax: d.goal.cplMax, budgetUsual: d.goal.budgetUsual } : null,
    budgets: d.budgets.map((b) => ({ nativeId: b.nativeId, amount: b.amount, period: b.period, status: b.status })),
    campaigns: d.campaigns.map((c) => ({ ...c, adSchedule: (c.adSchedule ?? null) as never }))
  };
}

/** Referencia del mes (lo pactado o la suma de presupuestos) con la función de la regla 8. */
function referenceFor(d: AccountData, month: string): { amount: number; mode: 'acuerdo' | 'presupuestos' } | null {
  return monthReference({ ...paceInput(d), today: month });
}

/** El ritmo del mes en curso, con los mismos datos y la misma función que Resumen, Cartera y Revisión (`portfolioView`). */
function paceOf(d: AccountData) {
  const tz = d.acc.timeZone || DEFAULT_TZ;
  return monthPace(
    { ...paceInput(d), today: d.ritmo.today, covered: d.covered, changes: d.budgetChanges, daily: d.daily.map((x) => ({ campaignNativeId: '', day: x.day, cost: x.cost, impressions: 0, clicks: x.clicks, conversions: x.conversions })) },
    (at) => zonedParts(at, tz).date
  );
}

export function closeFor(d: AccountData, month: string): CloseCalc {
  const ref = referenceFor(d, month);
  const band = d.goal.kind === 'acordado' ? { min: d.goal.budgetMin, max: d.goal.budgetMax } : null;
  const enCurso = month === monthStart(d.today) ? { pace: { ...paceOf(d), hasta: d.ritmo.hasta }, tolerance: d.paceBand } : {};
  return closeMonth({ month, today: d.today, daily: d.daily, covered: d.covered, reference: ref, band, ...enCurso });
}

/**
 * Previsión del mes `target` con los datos anteriores a `asOf`. `retro`: reconstruida después (para publicar el error de
 * meses pasados), con el gasto real del mes como gasto previsto (aísla el error de la tasa, y se dice).
 */
export function forecastFor(d: AccountData, target: string, opts: { asOf?: string; retro?: boolean } = {}): Forecast {
  const asOf = opts.asOf ?? (d.today < target ? d.today : target);
  const before = d.daily.filter((x) => x.day < asOf);
  const covBefore = new Set([...d.covered].filter((x) => x < asOf));
  const baseTo = addDays(asOf, -8);
  const baseFrom = addDays(baseTo, -89);
  const base = before.filter((x) => x.day >= baseFrom && x.day <= baseTo);
  const months = monthlyAggregates(before, covBefore);
  let spend: number | null;
  if (opts.retro) spend = round2(d.daily.filter((x) => x.day >= target && x.day <= monthEnd(target)).reduce((s, x) => s + x.cost, 0));
  else spend = d.goal.kind === 'acordado' && d.goal.budgetUsual ? d.goal.budgetUsual : (referenceFor(d, target)?.amount ?? null);
  const closed = closedDays(target, d.goal.calendar).length;
  const f = forecastMonth({
    month: target,
    spendPlanned: spend,
    base: { cost: round2(base.reduce((s, x) => s + x.cost, 0)), conversions: round2(base.reduce((s, x) => s + x.conversions, 0)), from: baseFrom, to: baseTo },
    months,
    season: seasonIndex(months, target),
    openFraction: (daysInMonth(target) - closed) / daysInMonth(target),
    tipo: d.acc.accountType ?? null
  });
  if (opts.retro && f.ok) return { ...f, method: `${f.method}_retro`, note: `Reconstruida después con los datos anteriores al mes y su gasto real (no se publicó en su momento) · ${f.note}`, inputs: { ...f.inputs, retro: true } };
  if (!opts.retro && opts.asOf && d.today >= target && f.ok) return { ...f, note: `Calculada con el mes ya empezado, solo con los datos de antes · ${f.note}`, inputs: { ...f.inputs, late: true } };
  return f;
}

// --- Reparto marca / sin marca / automático (INF-03 bloque 2) ---------------------------------------------------------

export type SplitResultReady = { status: 'ready'; effective: { from: string; to: string }; nonBrand: { cost: number; conversions: number }; brand: { cost: number; conversions: number }; automatic: { cost: number; conversions: number }; termsAvailable: boolean; automaticNames: string[]; note: string | null };
export type SplitResult = SplitResultReady | { status: 'pending'; effective: null; nonBrand: null; brand: null; automatic: null; termsAvailable: false; automaticNames: string[]; note: string };

export async function splitFor(tenantId: string, d: AccountData, month: string, now: Date): Promise<SplitResult> {
  const close = closeFor(d, month);
  if (close.status === 'pending') return { status: 'pending', effective: null, nonBrand: null, brand: null, automatic: null, termsAvailable: false, automaticNames: [], note: 'Aún no hay días maduros en este mes.' };
  const { from, to } = close.effective;
  const dates = { status: 'ready' as const, effective: close.effective };
  const camps = await rs.campaignDays(tenantId, d.acc.id, from, to);
  const aiMax = new Set<string>();
  for (const r of await auditDataRows(tenantId, d.acc.id)) {
    if (r.kind !== 'automatizacion' || !r.ok || !Array.isArray(r.data)) continue;
    for (const x of r.data as { nativeId?: string; aiMax?: boolean | null }[]) if (x.aiMax && x.nativeId) aiMax.add(x.nativeId);
  }
  const auto = new Set(camps.filter((c) => c.channelType === 'PERFORMANCE_MAX' || aiMax.has(c.campaignNativeId)).map((c) => c.campaignNativeId));
  const sum = (rows: { cost: number; conversions: number }[]) => ({ cost: round2(rows.reduce((s, r) => s + r.cost, 0)), conversions: round2(rows.reduce((s, r) => s + r.conversions, 0)) });
  const automatic = sum(camps.filter((c) => auto.has(c.campaignNativeId)));
  const search = sum(camps.filter((c) => !auto.has(c.campaignNativeId)));
  const names = [...new Set(camps.filter((c) => auto.has(c.campaignNativeId)).map((c) => c.name ?? c.campaignNativeId))];
  const ficha = await fichaFor(tenantId, d.acc, now);
  const terms = (await termRows(tenantId, d.acc.id, from)).filter((t) => t.day >= from && t.day <= to && t.source === 'busqueda' && !auto.has(t.campaignNativeId));
  if (!ficha || !ficha.brands.length || !terms.length) {
    return { ...dates, nonBrand: search, brand: { cost: 0, conversions: 0 }, automatic, termsAvailable: false, automaticNames: names, note: !ficha ? 'la cuenta no tiene ficha (no se sabe cuál es la marca)' : !terms.length ? 'no hay términos de búsqueda descargados de este periodo' : 'la ficha no tiene marca' };
  }
  const brand = sum(terms.filter((t) => classifyTerm(t.termNorm, ficha.brands, []) === 'marca'));
  return { ...dates, nonBrand: { cost: round2(Math.max(0, search.cost - brand.cost)), conversions: round2(Math.max(0, search.conversions - brand.conversions)) }, brand, automatic, termsAvailable: true, automaticNames: names, note: null };
}

// --- Registro de valor, lo de fuera de la cuenta y lo que se pide al cliente ------------------------------------------

/** Límites del mes en Madrid (zona de las cuentas de la agencia), como [inicio, inicio del siguiente − 1 ms]. */
const range = (month: string): [Date, Date] => {
  const at = (ymd: string) => {
    const guess = new Date(`${ymd}T00:00:00Z`);
    const p = zonedParts(guess, DEFAULT_TZ);
    return new Date(guess.getTime() - (p.hour * 60 + p.minute) * 60_000);
  };
  return [at(month), new Date(at(nextMonth(month)).getTime() - 1)];
};

export async function valueFor(tenantId: string, d: AccountData, month: string): Promise<{ lines: string[]; facts: number; outside: string[]; minutes: number }> {
  const [from, to] = range(month);
  const findings = await rs.findingsTouching(tenantId, d.acc.id, from, to);
  const incidents = findings
    .filter((f) => f.kind !== 'lote_terminos' && f.kind !== 'fuente_sin_datos' && f.status !== 'descartado')
    .map((f) => ({ kind: f.kind, label: KIND_INFO[f.kind as FindingKind]?.label ?? f.kind, title: f.title, firstSeenAt: f.firstSeenAt.toISOString(), resolvedAt: f.resolvedAt?.toISOString() ?? null, exposure: num(f.exposure) }));
  // Lote final: lo marcado «a mano, sin verificar» no va al informe del cliente hasta que el historial lo confirme.
  const applied = (await appliedProposals(tenantId, d.acc.id)).filter((p) => p.appliedAt && p.appliedAt >= from && p.appliedAt <= to && !isByHand(p.appliedEvent));
  let costBefore = 0;
  if (applied.length) {
    const norms = [...new Set(applied.flatMap((p) => (Array.isArray(p.termNorms) ? (p.termNorms as string[]) : [])))];
    const rows = await termRows(tenantId, d.acc.id, addDays(month, -31), norms);
    const firstApplied = applied.map((p) => p.appliedAt!.toISOString().slice(0, 10)).sort()[0];
    costBefore = rows.filter((r) => r.day < firstApplied && r.day >= addDays(firstApplied, -30)).reduce((s, r) => s + r.cost, 0);
  }
  const audit = await currentAudit(tenantId, d.acc.id);
  const fixed = audit ? (await listItems(tenantId, audit.id)).filter((i) => i.fixedAt && i.fixedAt >= from && i.fixedAt <= to).map((i) => i.title) : [];
  const changes = await rs.changesBetween(tenantId, d.acc.id, from, to);
  const minutes = (await rs.minutesByAccount(tenantId, [d.acc.id], month, monthEnd(month))).get(d.acc.id) ?? 0;
  const v = valueLog({ currency: d.acc.currency, incidents, negatives: { count: applied.length, costBefore30: round2(costBefore) }, auditFixed: fixed, agencyChanges: changes.filter((c) => c.actorClass === 'agencia').length, minutes });
  const outside = findings
    .filter((f) => f.kind === 'landing_caida' || f.kind === 'medicion_rota' || f.kind === 'cuenta_no_sirve')
    .map((f) => {
      const what = f.kind === 'landing_caida' ? 'Una página de la web a la que llevan los anuncios dejó de cargar' : isInflatedMeasurement(f) ? 'Google contaba más contactos de los que llegaban de verdad (el mismo contacto contado varias veces)' : f.kind === 'medicion_rota' ? 'Los contactos de la web dejaron de registrarse como antes' : 'Google dejó de mostrar los anuncios de la cuenta';
      return `${what} (desde el ${f.firstSeenAt.toISOString().slice(0, 10)}${f.resolvedAt ? `; resuelto el ${f.resolvedAt.toISOString().slice(0, 10)}` : '; sigue abierto'}).`;
    });
  return { ...v, outside, minutes };
}

/** Lo que se espera del cliente: pendientes abiertos y hallazgos en «esperando al cliente». */
export async function asksFor(tenantId: string, d: AccountData): Promise<{ lines: string[]; overdue: number; pendings: rs.PendingRow[] }> {
  const pendings = await rs.listPendings(tenantId, d.acc.id);
  const lines = pendings.map((p) => `${p.title} (te lo pedimos el ${p.askedOn}${p.dueOn ? `; lo necesitamos antes del ${p.dueOn}` : ''}).`);
  const live = await fs.listFindings(tenantId, { accountId: d.acc.id });
  const resp = await fs.responsesFor(tenantId, live.map((f) => f.id));
  for (const f of live) {
    const last = resp.filter((r) => r.findingId === f.id).pop();
    if (last?.response === 'esperando_cliente') lines.push(`${f.title}${last.reason ? ` (${last.reason})` : ''}.`);
  }
  return { lines, overdue: pendings.filter((p) => p.dueOn && p.dueOn < d.today).length, pendings };
}

// --- Mes completo de una cuenta ---------------------------------------------------------------------------------------

export type MonthComputed = {
  month: string;
  close: CloseCalc;
  blockedReason: string | null;
  targetCpl: { value: number; kind: 'acordado' | 'provisional' | 'linea_base' } | null;
  proposal: ReturnType<typeof budgetProposal>;
  next: Forecast;
  split: SplitResult;
  value: { lines: string[]; facts: number; outside: string[]; minutes: number };
  asks: { lines: string[]; overdue: number; pendings: rs.PendingRow[] };
  report: { subject: string; body: string } | null;
  measurementBroken: boolean;
};

export async function computeMonth(tenantId: string, d: AccountData, month: string, now: Date): Promise<MonthComputed> {
  const close = closeFor(d, month);
  const base = d.daily.filter((x) => x.day >= addDays(month, -120) && x.day <= addDays(month, -31));
  const bc = base.reduce((s, x) => s + x.conversions, 0);
  const targetCpl: MonthComputed['targetCpl'] = d.goal.cplMax ? { value: d.goal.cplMax, kind: d.goal.kind ?? 'provisional' } : bc > 0 ? { value: round2(base.reduce((s, x) => s + x.cost, 0) / bc), kind: 'linea_base' } : null;
  const nm = nextMonth(month);
  const proposal = budgetProposal({ month: nm, monthly: d.goal.kind === 'acordado' && d.goal.budgetUsual ? d.goal.budgetUsual : (referenceFor(d, nm)?.amount ?? null), mode: d.goal.kind === 'acordado' && d.goal.budgetUsual ? 'acuerdo' : 'presupuestos', budgets: d.budgets, calendar: d.goal.calendar, deviation: close.monthMature || proyeccionGasto(close) !== null ? close.deviation : null });
  const next = forecastFor(d, nm);
  const split = await splitFor(tenantId, d, month, now);
  const value = await valueFor(tenantId, d, month);
  const asks = await asksFor(tenantId, d);
  const runs = await fs.listRuleRuns(tenantId, d.acc.id);
  const measurementBroken = runs.some((r) => r.rule === 'medicion_rota' && r.outcome === 'hallazgo');
  let report: MonthComputed['report'] = null;
  if (isFinalizableClose(close) && split.status === 'ready') {
    // Solo se compara con un mes anterior maduro y con cobertura completa; sin actividad es un 0 real.
    const prevClose = closeFor(d, prevMonth(month));
    const stored = await rs.getForecast(tenantId, d.acc.id, month);
    const errLine = stored ? forecastErrorLine({ month, p10: num(stored.p10), p50: num(stored.p50), p90: num(stored.p90), actual: close.conversions, ...scoreForecast({ p10: num(stored.p10), p50: num(stored.p50), p90: num(stored.p90) }, close.conversions) }) : null;
    report = clientReportText({
      clientName: await clientNameOf(tenantId, d.acc, now),
      accountName: d.acc.name ?? d.acc.customerId,
      month,
      currency: d.acc.currency,
      tienda: d.acc.accountType === 'tienda',
      goal: targetCpl ? { kind: targetCpl.kind, cpl: targetCpl.value, budget: d.goal.budgetUsual, outcome: d.goal.form?.outcome ?? null } : null,
      close: { spend: close.spend, conversions: close.conversions, cpl: close.cpl, complete: close.complete, missingDays: close.missingDays, verdict: close.verdict },
      prevMonth: isFinalizableClose(prevClose) ? { conversions: round2(prevClose.conversions), spend: round2(prevClose.spend) } : null,
      measurementBroken,
      split,
      value: value.lines,
      outside: value.outside,
      forecast: next.ok ? { p10: next.p10, p50: next.p50, p90: next.p90, note: next.note, month: nm } : null,
      lastForecastLine: errLine,
      asks: asks.lines
    });
  }
  return { month, close, blockedReason: monthCloseBlockReason(close), targetCpl, proposal, next, split, value, asks, report, measurementBroken };
}

/** Nombre del cliente para el informe (la ficha; en simulado, el nombre de la cuenta sin «SIM ·»). */
async function clientNameOf(tenantId: string, acc: AdsAccount, now: Date): Promise<string> {
  const f = await fichaFor(tenantId, acc, now);
  return f?.clientName?.replace(/^SIM · /, '') ?? acc.name?.replace(/^SIM · /, '') ?? 'tu negocio';
}

// --- Rutina diaria (desde la tarea del planificador «google ads», una vez al día) -------------------------------------

function closeValues(tenantId: string, d: AccountData, m: MonthComputed) {
  if (m.close.status === 'pending') throw new AdsRevisionError('Aún no hay días maduros en este mes.');
  return {
    tenantId,
    accountId: d.acc.id,
    month: m.month,
    stage: m.close.stage,
    currency: d.acc.currency,
    spend: m.close.spend.toFixed(2),
    projection: m.close.projection.toFixed(2),
    referenceAmount: m.close.reference?.amount.toFixed(2) ?? null,
    referenceMode: m.close.reference?.mode ?? null,
    bandMin: m.close.band?.min.toFixed(2) ?? null,
    bandMax: m.close.band?.max.toFixed(2) ?? null,
    deviation: m.close.deviation === null ? null : m.close.deviation.toFixed(4),
    verdict: m.close.verdict,
    conversions: m.close.conversions.toFixed(4),
    cpl: m.close.cpl?.toFixed(2) ?? null,
    targetCpl: m.targetCpl?.value.toFixed(2) ?? null,
    targetKind: m.targetCpl?.kind ?? null,
    complete: m.close.complete,
    missingDays: m.close.missingDays,
    proposal: m.proposal as unknown as Record<string, unknown>,
    valueLog: { lines: m.value.lines, facts: m.value.facts, minutes: m.value.minutes }
  };
}

async function storeForecast(tenantId: string, accountId: string, f: Forecast): Promise<void> {
  await rs.insertForecast({ tenantId, accountId, month: f.month, spendPlanned: f.spendPlanned?.toFixed(2) ?? null, p10: f.p10?.toFixed(2) ?? null, p50: f.p50?.toFixed(2) ?? null, p90: f.p90?.toFixed(2) ?? null, method: f.method, inputs: f.inputs, note: f.note.slice(0, 1000) });
}

/** Una cuenta: cierre del mes pasado (final) y del actual (previo desde el día −5), previsiones, error e informe. */
export async function refreshAccount(tenantId: string, acc: AdsAccount, now: Date = new Date()): Promise<{ closes: number; forecasts: number; reports: number }> {
  const d = await loadAccountData(tenantId, acc, now);
  const cur = monthStart(d.today);
  const prev = prevMonth(d.today);
  let closes = 0;
  let forecasts = 0;
  let reports = 0;
  // Previsiones de los 6 meses pasados que no tengan (reconstruidas, marcadas) y la del mes actual si falta (tardía).
  if (d.daily.length) {
    for (let i = 6; i >= 1; i--) {
      let m = cur;
      for (let j = 0; j < i; j++) m = prevMonth(m);
      if (!d.daily.some((x) => x.day < m)) continue;
      if (!(await rs.getForecast(tenantId, acc.id, m))) {
        const f = forecastFor(d, m, { asOf: m, retro: true });
        if (f.ok) {
          await storeForecast(tenantId, acc.id, f);
          forecasts++;
        }
      }
    }
    if (!(await rs.getForecast(tenantId, acc.id, cur))) {
      const f = forecastFor(d, cur, { asOf: cur });
      if (f.ok) {
        await storeForecast(tenantId, acc.id, f);
        forecasts++;
      }
    }
  }
  // Error publicado de las previsiones de meses ya cerrados.
  for (const f of await rs.listForecasts(tenantId, acc.id, 12)) {
    if (f.month >= cur || f.scoredAt) continue;
    const c = closeFor(d, f.month);
    if (!isFinalizableClose(c)) continue;
    const s = scoreForecast({ p10: num(f.p10), p50: num(f.p50), p90: num(f.p90) }, c.conversions);
    await rs.scoreForecastRow(tenantId, f.id, { actual: c.conversions.toFixed(4), actualSpend: c.spend.toFixed(2), errorPct: s.errorPct === null ? null : s.errorPct.toFixed(4), inRange: s.inRange });
  }
  // Mes pasado: cierre final e informe (borrador; no pisa lo editado ni lo que ya pasó a aprobación).
  if (d.daily.some((x) => x.day >= prev)) {
    const m = await computeMonth(tenantId, d, prev, now);
    if (m.close.status === 'ready') {
      await rs.upsertClose(closeValues(tenantId, d, m));
      closes++;
    }
    if (m.report) {
      await rs.upsertReportDraft({ tenantId, accountId: acc.id, clientId: acc.clientId, month: prev, subject: m.report.subject.slice(0, 300), body: m.report.body, data: { close: m.close, split: m.split, forecast: m.next } as unknown as Record<string, unknown> });
      reports++;
    }
  }
  // Mes en curso: desde el día −5, cierre previo y previsión del mes siguiente (antes de que empiece).
  const dim = daysInMonth(d.today);
  if (Number(d.today.slice(8, 10)) >= dim - 5) {
    const m = await computeMonth(tenantId, d, cur, now);
    if (m.close.status === 'ready') {
      await rs.upsertClose(closeValues(tenantId, d, m));
      closes++;
    }
    if (m.next.ok && !(await rs.getForecast(tenantId, acc.id, m.next.month))) {
      await storeForecast(tenantId, acc.id, m.next);
      forecasts++;
    }
  }
  return { closes, forecasts, reports };
}

export async function runRevisionDaily(tenantId: string, now: Date = new Date()): Promise<{ accounts: number; errors: number }> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { accounts: 0, errors: 0 };
  const accounts = await rs.trackedAccounts(tenantId, settings.authMode === 'sim');
  let errors = 0;
  for (const acc of accounts) {
    try {
      await refreshAccount(tenantId, acc, now);
    } catch (e) {
      errors++;
      console.error('[ads] revisión del mes', acc.id, e instanceof Error ? e.message : e);
    }
  }
  return { accounts: accounts.length, errors };
}

// --- Decisiones de las pantallas --------------------------------------------------------------------------------------

async function accountOr(tenantId: string, accountId: string): Promise<AdsAccount> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) throw new AdsRevisionError('Esa cuenta no existe.');
  return acc;
}

/** «Cerrar el mes»: congela el cierre final con la factura (opcional) y una nota. Solo meses terminados. */
export async function closeMonthFinal(tenantId: string, user: Who, accountId: string, month: string, input: { invoice: number | null; notes: string | null }, now: Date = new Date()): Promise<{ message: string }> {
  if (!isMonth(month)) throw new AdsRevisionError('Mes no válido.');
  const acc = await accountOr(tenantId, accountId);
  const d = await loadAccountData(tenantId, acc, now);
  if (monthEnd(month) >= d.today) throw new AdsRevisionError('El mes aún no ha terminado.');
  const existing = await rs.getClose(tenantId, accountId, month);
  if (existing?.status === 'cerrado') throw new AdsRevisionError('Ese mes ya está cerrado.');
  const m = await computeMonth(tenantId, d, month, now);
  // No se congela un mes con días sin confirmar (descarga atrasada o Google aún corrigiendo): quedaría mal para siempre.
  if (!isFinalizableClose(m.close)) throw new AdsRevisionError(m.blockedReason ?? 'El mes aún no tiene todos sus datos maduros y descargados.');
  await rs.upsertClose(closeValues(tenantId, d, m));
  const row = await rs.getClose(tenantId, accountId, month);
  if (!row) throw new AdsRevisionError('No se pudo guardar el cierre.');
  const invoice = input.invoice === null ? null : Number(input.invoice);
  if (invoice !== null && (!Number.isFinite(invoice) || invoice < 0 || invoice > 10_000_000)) throw new AdsRevisionError('El importe de la factura no es válido.');
  // Las cifras se fijan en la misma orden que cierra; si otra persona cerró antes, su factura y su nota no se pisan.
  const closed = await rs.closeIfDraft(tenantId, row.id, { ...closeValues(tenantId, d, m), status: 'cerrado', closedBy: user.id, closedAt: now, invoiceAmount: invoice === null ? null : invoice.toFixed(2), notes: (input.notes ?? '').trim().slice(0, 500) || null });
  if (!closed) throw new AdsRevisionError('Ese mes ya está cerrado.');
  const diff = invoice !== null ? invoice - m.close.spend : null;
  return { message: `Mes cerrado: ${money(m.close.spend, acc.currency)} de gasto${m.close.reference ? ` frente a ${money(m.close.reference.amount, acc.currency)} pactados` : ''}${diff !== null && Math.abs(diff) > 1 ? `; la factura difiere en ${money(diff, acc.currency)}, revisa ajustes o crédito de Google` : ''}.` };
}

/** «Recalcular ahora» (sin red): cierres, previsiones e informe de la cuenta. */
export async function refreshNow(tenantId: string, accountId: string, now: Date = new Date()): Promise<{ message: string }> {
  const acc = await accountOr(tenantId, accountId);
  const r = await refreshAccount(tenantId, acc, now);
  return { message: `Recalculado: ${r.closes} cierre(s), ${r.forecasts} previsión(es) nueva(s) y ${r.reports} borrador(es) de informe (lo editado no se toca).` };
}

/**
 * Un rechazo o un mensaje desaparecido reabre el borrador. Un fallo de envío conserva la aprobación para que la cola
 * pueda reintentarlo; solo guardar expresamente una corrección reabre el borrador e invalida el mensaje anterior.
 */
export async function syncReportStatus<T extends { id: string; tenantId: string; status: string; messageId: string | null; data: unknown; clientId:string|null; accountId:string; month:string }>(tenantId: string, r: T): Promise<T & { messageStatus: string | null }> {
  if (r.status !== 'en_aprobacion') return { ...r, messageStatus: null };
  if (!r.messageId) {
    await rs.updateReport(tenantId, r.id, { status: 'borrador' });
    return { ...r, status: 'borrador', messageStatus: 'borrado' };
  }
  const message = await rs.reportMessage(tenantId,r.messageId,r.clientId,r.accountId,r.month);
  const ms = message?.status ?? null;
  if (ms === 'rechazado' || ms === null) {
    const data = { ...((r.data ?? {}) as Record<string, unknown>), lastMessageStatus: ms ?? 'borrado' };
    await rs.updateReport(tenantId, r.id, { status: 'borrador', data });
    return { ...r, status: 'borrador', data, messageStatus: ms ?? 'borrado' };
  }
  return { ...r, ...(ms==='enviado'||ms==='aprobado'||ms==='fallido'?message?.content:{}), messageStatus: ms };
}

/** Guardar el borrador del informe editado por una persona. */
export async function saveReportDraft(tenantId: string, user: Who, accountId: string, month: string, subject: string, body: string, now: Date = new Date()): Promise<void> {
  if (!isMonth(month)) throw new AdsRevisionError('Mes no válido.');
  const acc = await accountOr(tenantId, accountId);
  const s = String(subject ?? '').trim().slice(0, 300);
  const b = String(body ?? '').trim().slice(0, 20000);
  if (s.length < 3 || b.length < 20) throw new AdsRevisionError('Falta el asunto o el texto del informe.');
  const r0 = await rs.getReport(tenantId, accountId, month);
  const r = r0 ? await syncReportStatus(tenantId, r0) : null;
  if (r && r.status === 'en_aprobacion' && r.messageStatus !== 'fallido') throw new AdsRevisionError(r.messageStatus === 'pendiente_aprobacion' ? 'Ese informe ya está pendiente de aprobación: administración puede revisarlo aquí o en «Para ti».' : 'Ese informe ya se aprobó.');
  if (r && r0) {
    const saved = await rs.updateReportIfUnchanged(tenantId, { ...r0, status: r.status, data: r.data }, { clientId: acc.clientId, subject: s, body: b, edited: true, editedBy: user.id, editedAt: now, status: 'borrador' });
    if (!saved) throw new AdsRevisionError('El informe ha cambiado mientras lo revisabas. Recarga antes de guardar.');
  }
  else await rs.upsertReportDraft({ tenantId, accountId, clientId: acc.clientId, month, subject: s, body: b, edited: true, editedBy: user.id, editedAt: now });
}

/** Comprueba las cifras antes de crear o aprobar un informe; no modifica el borrador. */
export async function assertReportMonthReady(tenantId: string, accountId: string, month: string, now: Date = new Date()): Promise<void> {
  if (!isMonth(month)) throw new AdsRevisionError('Mes no válido.');
  const acc = await accountOr(tenantId, accountId);
  const d = await loadAccountData(tenantId, acc, now);
  const close = closeFor(d, month);
  if (!isFinalizableClose(close)) throw new AdsRevisionError(monthCloseBlockReason(close) ?? 'El mes aún no tiene todos sus datos maduros y descargados.');
}

/** «Pasar a aprobación»: el informe entra en las comunicaciones del núcleo con aprobación forzada. No sale solo. */
export async function sendReportToApproval(tenantId: string, user: Who, accountId: string, month: string, now: Date = new Date()): Promise<{ message: string }> {
  if (!isMonth(month)) throw new AdsRevisionError('Mes no válido.');
  const acc = await accountOr(tenantId, accountId);
  if (acc.simulated) throw new AdsRevisionError('Cuenta simulada: el informe es de muestra y no se envía a nadie. Puedes copiarlo.');
  if (!acc.clientId) throw new AdsRevisionError('La cuenta no tiene cliente vinculado: no hay a quién enviarlo.');
  const r0 = await rs.getReport(tenantId, accountId, month);
  if (!r0) throw new AdsRevisionError('Aún no hay borrador de ese mes: pulsa «Recalcular» o guárdalo primero.');
  const r = await syncReportStatus(tenantId, r0);
  if (r.status === 'en_aprobacion') return { message: 'Ya estaba pendiente de aprobación.' };
  if (r.clientId !== acc.clientId) throw new AdsRevisionError('La cuenta ha cambiado de cliente. Revisa y guarda el borrador antes de pasarlo a aprobación.');
  await assertReportMonthReady(tenantId, accountId, month, now);
  // Cada intento lleva su clave: si el anterior se rechazó, el informe corregido puede volver a aprobación.
  const attempt = Number((r.data as Record<string, unknown>)?.attempts ?? 0) + 1;
  const key = `ads-informe:${accountId}:${month}:${attempt}`;
  const create = (dedupeKey: string) => createClientMessage({ tenantId, clientId: acc.clientId!, kind: 'informes', subject: r.subject, body: r.body, author: { kind: 'persona', name: user.name || user.email, userId: user.id }, dedupeKey, forceApproval: true });
  let res = await create(key);
  if (!res.ok && res.reason !== 'duplicado') throw new AdsRevisionError(res.detail);
  let messageId = res.ok ? res.id : await rs.matchingPendingReportMessage(tenantId, key, acc.clientId, r.subject, r.body);
  // Una edición concurrente puede dejar ocupada la clave por un mensaje huérfano de otro texto.
  // No lo reutilizamos: una clave nueva permite recuperar el borrador; solo el ganador del CAS queda vinculado.
  if (!messageId) {
    res = await create(`${key}:${crypto.randomUUID()}`);
    if (!res.ok) throw new AdsRevisionError(res.detail);
    messageId = res.id;
  }
  if (!messageId) throw new AdsRevisionError('El mensaje anterior ya cambió. Recarga y revisa el informe antes de continuar.');
  const linked = await rs.updateReportIfUnchanged(tenantId, { ...r0, status: r.status, data: r.data }, { status: 'en_aprobacion', messageId, sentToApprovalAt: now, sentBy: user.id, data: { ...(r.data as Record<string, unknown>), attempts: attempt } });
  if (!linked) {
    const latest = await rs.getReport(tenantId, accountId, month);
    if (latest?.status === 'en_aprobacion' && latest.messageId === messageId) return { message: 'Ya estaba pendiente de aprobación.' };
    throw new AdsRevisionError('El informe ha cambiado mientras se preparaba. Recarga antes de continuar.');
  }
  return { message: res.ok ? `Informe pendiente de aprobación para ${res.recipients.length} destinatario(s). Administración puede revisarlo aquí o en «Para ti».` : 'Ya estaba creado en las comunicaciones del cliente.' };
}

/** Aviso proactivo al cliente (INF-04) desde un hallazgo de algo suyo roto: borrador con aprobación forzada. */
export async function sendNoticeToApproval(tenantId: string, user: Who, findingId: string, body: string | null, now: Date = new Date()): Promise<{ message: string }> {
  const f = await fs.getFinding(tenantId, findingId);
  if (!f || !f.accountId) throw new AdsRevisionError('Ese hallazgo ya no existe.');
  const acc = await accountOr(tenantId, f.accountId);
  if (acc.simulated) throw new AdsRevisionError('Cuenta simulada: el aviso es de muestra y no se envía a nadie.');
  if (!acc.clientId) throw new AdsRevisionError('La cuenta no tiene cliente vinculado: no hay a quién avisar.');
  const name = await clientNameOf(tenantId, acc, now);
  const draft = clientNoticeText({ clientName: name, kind: f.kind, title: f.title, lines: ((f.evidence as { lines?: string[] })?.lines ?? []).map(String), evidence: f.evidence, confidence: f.confidence, tienda: acc.accountType === 'tienda' });
  if (!draft) throw new AdsRevisionError('Este hallazgo no es de los que se avisan al cliente.');
  const text = (body ?? '').trim().length >= 20 ? body!.trim().slice(0, 20000) : draft.body;
  const res = await createClientMessage({ tenantId, clientId: acc.clientId, kind: 'avisos', subject: draft.subject, body: text, author: { kind: 'persona', name: user.name || user.email, userId: user.id }, dedupeKey: `ads-aviso:${f.id}:${f.episodeStartedAt.toISOString().slice(0, 10)}`, forceApproval: true });
  if (!res.ok) {
    if (res.reason === 'duplicado') return { message: 'Este aviso ya estaba creado y pendiente de aprobación.' };
    throw new AdsRevisionError(res.detail);
  }
  return { message: 'Aviso pendiente de aprobación en «Para ti»: no sale nada hasta que alguien lo apruebe.' };
}

export const PENDING_KINDS = ['landing', 'acceso', 'marcar_leads', 'presupuesto', 'textos', 'datos', 'otro'] as const;
export const PENDING_KIND_LABEL: Record<(typeof PENDING_KINDS)[number], string> = { landing: 'Landing o web', acceso: 'Acceso', marcar_leads: 'Marcar leads', presupuesto: 'Presupuesto', textos: 'Aprobar textos', datos: 'Datos del negocio', otro: 'Otro' };

export async function addPending(tenantId: string, user: Who, accountId: string, input: { kind: string; title: string; askedTo: string | null; dueOn: string | null }, now: Date = new Date()): Promise<void> {
  const acc = await accountOr(tenantId, accountId);
  if (!PENDING_KINDS.includes(input.kind as (typeof PENDING_KINDS)[number])) throw new AdsRevisionError('Elige qué se le pidió.');
  const title = String(input.title ?? '').replace(/\s+/g, ' ').trim();
  if (title.length < 3 || title.length > 300) throw new AdsRevisionError('Escribe qué se le pidió (3 a 300 caracteres).');
  const due = input.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(input.dueOn) ? input.dueOn : null;
  await rs.insertPending({ tenantId, accountId: acc.id, kind: input.kind, title, askedOn: todayOf(acc, now), askedTo: input.askedTo?.trim().slice(0, 120) || null, dueOn: due, createdBy: user.id });
}

/** U24 (tanda 6): «Editar» lo que se pidió al cliente (qué, a quién y para cuándo), con las mismas comprobaciones. */
export async function editPending(tenantId: string, pendingId: string, input: { kind: string; title: string; askedTo: string | null; dueOn: string | null }): Promise<{ accountId: string }> {
  const p = await rs.getPending(tenantId, pendingId);
  if (!p) throw new AdsRevisionError('Ese pendiente ya no existe.');
  if (!PENDING_KINDS.includes(input.kind as (typeof PENDING_KINDS)[number])) throw new AdsRevisionError('Elige qué se le pidió.');
  const title = String(input.title ?? '').replace(/\s+/g, ' ').trim();
  if (title.length < 3 || title.length > 300) throw new AdsRevisionError('Escribe qué se le pidió (3 a 300 caracteres).');
  const due = input.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(input.dueOn) ? input.dueOn : null;
  await rs.updatePending(tenantId, p.id, { kind: input.kind, title, askedTo: input.askedTo?.trim().slice(0, 120) || null, dueOn: due });
  return { accountId: p.accountId };
}

export async function setPendingStatus(tenantId: string, pendingId: string, status: string, now: Date = new Date()): Promise<void> {
  if (status !== 'hecho' && status !== 'descartado' && status !== 'abierto') throw new AdsRevisionError('Estado no válido.');
  const p = await rs.getPending(tenantId, pendingId);
  if (!p) throw new AdsRevisionError('Ese pendiente ya no existe.');
  await rs.updatePending(tenantId, p.id, { status, resolvedAt: status === 'abierto' ? null : now });
}

export const TIME_KINDS = ['revision', 'informe', 'cierre', 'reunion', 'terminos', 'otro'] as const;
export async function logTime(tenantId: string, user: Who, accountId: string, minutes: number, kind: string, note: string | null, now: Date = new Date()): Promise<void> {
  const acc = await accountOr(tenantId, accountId);
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 1 || m > 600) throw new AdsRevisionError('Los minutos van de 1 a 600.');
  if (!TIME_KINDS.includes(kind as (typeof TIME_KINDS)[number])) throw new AdsRevisionError('Tipo de tiempo no válido.');
  await rs.insertTime({ tenantId, accountId: acc.id, userId: user.id, day: todayOf(acc, now), minutes: m, kind, note: note?.trim().slice(0, 200) || null });
}

// --- Riesgo de baja (AGE-02) y resumen de la semana (INF-02) -----------------------------------------------------------

export async function churnFor(tenantId: string, d: AccountData, now: Date): Promise<ReturnType<typeof churnRisk>> {
  // Solo los leads usan días maduros; cambios, peticiones e informe siguen hasta hoy.
  const effective = maturePeriod({ p: '30' }, d.today).effective;
  // Un solo día sin cobertura deja la cifra en `null`: no hay cero confirmado.
  const sum = (from: string, to: string): number | null => {
    for (let day = from; day <= to; day = addDays(day, 1)) {
      if (!d.covered.has(day)) return null;
    }
    return d.daily.filter((x) => x.day >= from && x.day <= to).reduce((s, x) => s + x.conversions, 0);
  };
  const changes = await rs.changesBetween(tenantId, d.acc.id, new Date(now.getTime() - 90 * 86_400_000), now);
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const recent = changes.filter((c) => c.changeAt >= since30);
  const older = new Set(changes.filter((c) => c.changeAt < since30 && c.userEmail).map((c) => c.userEmail!.toLowerCase()));
  const newUsers = [...new Set(recent.filter((c) => (c.actorClass === 'cliente' || c.actorClass === 'desconocido') && c.userEmail && !older.has(c.userEmail.toLowerCase())).map((c) => c.userEmail!))];
  const closes = await rs.listCloses(tenantId, d.acc.id, 3);
  const pendings = await rs.listPendings(tenantId, d.acc.id);
  const rep = await rs.getReport(tenantId, d.acc.id, prevMonth(d.today));
  return churnRisk({
    closes: closes.map((c) => ({ month: c.month, stage: c.stage, cpl: num(c.cpl), targetCpl: c.targetKind === 'linea_base' ? null : num(c.targetCpl) })),
    conv30: effective === null ? null : sum(effective.from, effective.to),
    convPrev30: effective === null ? null : sum(effective.prevFrom, effective.prevTo),
    clientBudgetChanges30: recent.filter((c) => c.actorClass === 'cliente' && (c.resourceType ?? '').includes('BUDGET')).length,
    newUsers30: newUsers,
    overduePendings: pendings.filter((p) => p.dueOn && p.dueOn < d.today).length,
    reportUnsentDays: rep && rep.status === 'borrador' ? daysBetween(monthStart(d.today), d.today) : null,
    tipo: d.acc.accountType ?? null
  });
}

/** Datos de la semana cerrada (lunes a domingo anterior) por cuenta. */
export async function weekData(tenantId: string, now: Date = new Date(), simulated?: boolean): Promise<{ from: string; to: string; accounts: (WeekAccount & { accountId: string })[]; quiet: number; lines: string[] }> {
  const settings = await getSettingsRow(tenantId);
  const sim = simulated ?? settings?.authMode === 'sim';
  const accounts = await rs.trackedAccounts(tenantId, sim);
  const today = zonedParts(now, DEFAULT_TZ).date;
  const wd = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const to = addDays(today, -wd - 1);
  const from = addDays(to, -6);
  const out: (WeekAccount & { accountId: string })[] = [];
  for (const acc of accounts) {
    // La semana y el riesgo de baja solo miran 90 días: no hace falta el histórico entero.
    const d = await loadAccountData(tenantId, acc, now, 100);
    // Solo coste y conversiones usan días maduros según la fecha local de la cuenta;
    // cambios, incidencias y peticiones siguen con la semana natural (from/to).
    const effective = maturePeriod({ desde: from, hasta: to }, d.today).effective;
    if (!effective) throw new Error(`Sin días maduros en la semana ${from} a ${to} para la cuenta ${acc.id}`);
    // Se compara con los mismos días de la semana anterior, no con el tramo contiguo.
    const statsPeriod = {
      from: effective.from,
      to: effective.to,
      prevFrom: addDays(effective.from, -7),
      prevTo: addDays(effective.to, -7)
    };
    // Sin cobertura no hay cero confirmado, aunque existan filas parciales.
    const sum = (a: string, b: string, f: 'cost' | 'conversions'): number | null => {
      for (let day = a; day <= b; day = addDays(day, 1)) {
        if (!d.covered.has(day)) return null;
      }
      return round2(d.daily.filter((x) => x.day >= a && x.day <= b).reduce((s, x) => s + x[f], 0));
    };
    const ch = await rs.changesBetween(tenantId, acc.id, new Date(`${from}T00:00:00Z`), new Date(`${to}T23:59:59Z`));
    const live = await fs.listFindings(tenantId, { accountId: acc.id });
    const churn = await churnFor(tenantId, d, now);
    const pend = await rs.listPendings(tenantId, acc.id);
    out.push({
      accountId: acc.id,
      name: acc.name ?? acc.customerId,
      tienda: acc.accountType === 'tienda',
      currency: acc.currency,
      statsPeriod,
      cost: sum(statsPeriod.from, statsPeriod.to, 'cost'),
      conversions: sum(statsPeriod.from, statsPeriod.to, 'conversions'),
      prevConversions: sum(statsPeriod.prevFrom, statsPeriod.prevTo, 'conversions'),
      changes: { agencia: ch.filter((c) => c.actorClass === 'agencia').length, cliente: ch.filter((c) => c.actorClass === 'cliente').length, google: ch.filter((c) => c.actorClass === 'google').length },
      openFindings: live.length,
      urgent: live.filter((f) => f.channel === 'interrupcion' && f.status === 'abierto').length,
      overduePendings: pend.filter((p) => p.dueOn && p.dueOn < d.today).length,
      churn: churn.level,
      churnStatsPending: churn.statsPending
    });
  }
  const w = weeklyLines(out);
  return { from, to, accounts: out, quiet: w.quiet, lines: w.lines };
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Apartado del informe semanal de Operaciones (registerReportSection). Nunca con datos simulados. */
export async function weeklyReportLines(tenantId: string): Promise<string[] | null> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode !== 'service_account') return null;
  const w = await weekData(tenantId, new Date(), false);
  if (!w.accounts.length) return null;
  const lines = w.lines.slice(0, 15).map((l) => `• ${escHtml(l)}`);
  if (w.quiet) lines.push(`• ${w.quiet} cuenta(s) sin novedad.`);
  return lines;
}

// --- U14: «Marcar revisada» da por leídas la auditoría y la planificación ---------------------------------------------

/**
 * Al cerrar la revisión de una cuenta, deja leídas la auditoría vigente y la revisión de planificación abierta (si no lo
 * estaban), con la misma fecha y persona. Así Cartera no sigue diciendo «pendiente» tras revisar la cuenta. Devuelve qué
 * marcó. Una ya leída no se toca (conserva quién y cuándo la leyó).
 */
export async function markReadOnReview(tenantId: string, user: Who, accountId: string, now: Date = new Date()): Promise<{ audit: boolean; plan: boolean }> {
  const audit = await currentAudit(tenantId, accountId);
  const plan = await currentPlanReview(tenantId, accountId);
  const markAudit = Boolean(audit && !audit.readAt);
  const markPlan = Boolean(plan && !plan.readAt);
  if (audit && markAudit) await updateAudit(tenantId, audit.id, { readAt: now, readBy: user.id });
  if (plan && markPlan) await updatePlanReview(tenantId, plan.id, { readAt: now, readBy: user.id });
  return { audit: markAudit, plan: markPlan };
}

// --- Etiquetas para las pantallas ---------------------------------------------------------------------------------------

export { QUALITY_LABEL, OUTCOME_LABEL, monthLabel, marginItems, meetingSheet, clientNoticeText };
