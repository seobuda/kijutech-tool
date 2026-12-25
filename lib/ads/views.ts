import 'server-only';
import { importeDe, landingDe, type Importe, type Landing } from '@/lib/ads/tareas-v2';
import { prioritize } from '@/lib/ads/pilot-priority';

// Módulo Google Ads · datos de las pantallas del paso 2 (Hoy, Cartera y Cuenta). Funciones internas (no se exportan desde
// 'use server'): quien las llama ya comprobó el permiso. Sin llamadas a Google: todo sale de lo guardado. Las cifras van
// en la moneda de cada cuenta y nunca se suman entre monedas distintas.
import { cache } from 'react';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsBudgets, adsCampaigns } from '@/lib/db/schema';
import { accountViews, type AdsAccountView } from '@/lib/ads/access';
import { coverageSummary, type AccountCoverage, type CoverageSummary } from '@/lib/ads/health';
import { diaDelRitmo } from '@/lib/ads/cierre-rules';
import { prontoParaProyectar } from '@/lib/ads/mes-v2';
import { KIND_INFO, MAX_POSTPONES, monthPace, morningCut, nextReviewDate, paceBand, type FindingKind } from '@/lib/ads/finding-rules';
import { mergeThresholds } from '@/lib/ads/thresholds';
import { problemsText, responseLabel } from '@/lib/ads/glossary';
import * as fs from '@/lib/ads/findings-store';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { getSettingsRow, lastChangeEvents } from '@/lib/ads/store';
import { auditStatusByAccount } from '@/lib/ads/audit-store';
import { dataFreshness, type DataFreshness } from '@/lib/ads/hoy-cartera';
import { findingDatosHref, type Period } from '@/lib/ads/datos';
import { maturePeriod } from '@/lib/ads/periodo';
import { carteraPeriod, carteraPeriodOf } from '@/lib/ads/cartera-periodo';
import type { CarteraFigures } from '@/lib/ads/cartera-rules';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

const DEFAULT_TZ = 'Europe/Madrid';

/**
 * Los últimos 7 o 30 días maduros (R2: sin hoy ni los 2 últimos días cerrados) y los anteriores, con el «hoy» de la cuenta.
 * Una ventana móvil siempre tiene días maduros; si algún día no fuera así, falla en vez de inventar un rango.
 */
function matureWindow(p: '7' | '30', today: string): Period {
  const { effective } = maturePeriod({ p }, today);
  if (!effective) throw new Error(`[ads] sin días maduros en los últimos ${p} días (hoy: ${today})`);
  return effective;
}
const round2 = (v: number) => Math.round(v * 100) / 100;

// --- Hallazgos ---------------------------------------------------------------------------------------------------------

export type FindingResponseView = { response: string; label: string; reason: string | null; until: string | null; at: string; user: string | null };
export type FindingView = {
  id: string;
  kind: string;
  kindN: number;
  kindLabel: string;
  title: string;
  lines: string[];
  related: string[];
  accountId: string | null;
  accountName: string | null;
  /** Las palabras de la guía dependen del tipo (R9). */
  accountType?: TipoCuenta;
  /** G4/U5: número de la cuenta de Google Ads (sin guiones) para el enlace y «comprueba arriba que estás en…». */
  customerId: string | null;
  campaignName: string | null;
  simulated: boolean;
  channel: string;
  recipient: string;
  severity: string;
  fyi: boolean;
  status: string;
  exposure: number | null;
  currency: string | null;
  confidence: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  daysOpen: number;
  silencedUntil: string | null;
  /** Silencio o espera vencidos: vuelve a pedir atención. */
  overdue: boolean;
  uncheckedSince: string | null;
  notifyState: string | null;
  resolvedAt: string | null;
  responses: FindingResponseView[];
  lastResponse: string | null;
  postponesLeft: number;
  /** U3: reaperturas (quién y cuándo deshizo una respuesta o reabrió un descartado). */
  reopened: { at: string; by: string; undid: string | null }[];
  /** Pestaña «Datos» de la cuenta con las fechas y la campaña de la evidencia (null: hallazgo de toda la agencia). */
  datosHref: string | null;
  campaignNativeId?: string;
  spendingSpike?: boolean;
  importe?: Importe | null;
  searchTerm?: string;
  /** Solo en `landing_caida`: si falla la página o su formulario, y en qué dirección. */
  landing?: Landing | null;
};

function toView(f: fs.FindingListRow, responses: fs.ResponseRow[], now: Date): FindingView {
  const ev = (f.evidence ?? {}) as { campaignNativeId?:unknown; data?:{display?:unknown}; lines?: string[]; related?: string[]; fyi?: boolean; vencido?: boolean; reopened?: { at?: string; by?: string; undid?: string | null }[] };
  const mine = responses.filter((r) => r.findingId === f.id);
  const last = mine[mine.length - 1]?.response ?? null;
  const info = KIND_INFO[f.kind as FindingKind];
  const overdue = (f.status === 'abierto' || f.status === 'silenciado') && Boolean(f.silencedUntil && f.silencedUntil < now && last);
  return {
    id: f.id,
    kind: f.kind,
    kindN: info?.n ?? 0,
    kindLabel: info?.label ?? f.kind,
    title: f.title,
    lines: Array.isArray(ev.lines) ? ev.lines.map(String) : [],
    related: Array.isArray(ev.related) ? ev.related.map(String) : [],
    accountId: f.accountId,
    accountName: f.accountName,
    accountType: f.accountType,
    customerId: f.customerId,
    campaignName: f.campaignName,
    campaignNativeId: typeof ev.campaignNativeId==='string' && /^\d+$/.test(ev.campaignNativeId) ? ev.campaignNativeId : undefined,
    spendingSpike: f.kind==='campana_parada_desbocada' && /^desbocada(dia|mes)?:/.test(f.causeKey),
    importe: importeDe(f.kind, f.causeKey),
    landing: landingDe(f.kind, f.causeKey),
    searchTerm: f.kind==='termino_come_gasto' && typeof ev.data?.display==='string' ? ev.data.display : undefined,
    simulated: Boolean(f.simulated),
    channel: f.channel,
    recipient: f.recipient,
    severity: f.severity,
    fyi: Boolean(ev.fyi),
    status: f.status,
    exposure: f.exposure === null ? null : Number(f.exposure),
    currency: f.currency,
    confidence: f.confidence,
    firstSeenAt: f.firstSeenAt.toISOString(),
    lastSeenAt: f.lastSeenAt.toISOString(),
    daysOpen: Math.max(0, Math.floor((now.getTime() - f.firstSeenAt.getTime()) / 86_400_000)),
    silencedUntil: f.silencedUntil?.toISOString() ?? null,
    overdue,
    uncheckedSince: f.uncheckedSince?.toISOString() ?? null,
    notifyState: f.notifyState,
    resolvedAt: f.resolvedAt?.toISOString() ?? null,
    responses: mine.map((r) => ({ response: r.response, label: responseLabel(r.response), reason: r.reason, until: r.until, at: r.createdAt.toISOString(), user: r.userName })),
    lastResponse: last,
    postponesLeft: Math.max(0, MAX_POSTPONES - mine.filter((r) => r.response === 'posponer').length),
    reopened: Array.isArray(ev.reopened) ? ev.reopened.filter((x) => x && typeof x.at === 'string').map((x) => ({ at: String(x.at), by: String(x.by ?? ''), undid: x.undid ? responseLabel(String(x.undid)) : null })) : [],
    datosHref: findingDatosHref(f.accountId, f.evidence, zonedParts(now, DEFAULT_TZ).date, zonedParts(f.lastSeenAt, DEFAULT_TZ).date)
  };
}

async function findingViews(tenantId: string, opts: { accountId?: string; includeClosedDays?: number }, simulatedMode: boolean, now: Date): Promise<FindingView[]> {
  const rows = (await fs.listFindings(tenantId, opts)).filter((f) => f.accountId === null || Boolean(f.simulated) === simulatedMode);
  const responses = await fs.responsesFor(tenantId, rows.map((r) => r.id));
  return rows.map((r) => toView(r, responses, now));
}

// --- Hoy ---------------------------------------------------------------------------------------------------------------

export type TodayView = {
  coverage: CoverageSummary;
  accounts: AdsAccountView[];
  changes: Awaited<ReturnType<typeof lastChangeEvents>>;
  shadow: boolean;
  evaluatedAt: string | null;
  unchecked: { accounts: number; lines: string[] };
  urgent: FindingView[];
  decide: { decisions: FindingView[]; fyi: FindingView[]; below: FindingView[] };
  waiting: FindingView[];
  overdue: FindingView[];
  following: FindingView[];
  technical: FindingView[];
  /** Paso 4: lotes de términos con propuestas por decidir (hallazgo 10). */
  lots: FindingView[];
  /** Paso 5: en cuántas cuentas seguidas se pudo comprobar lo de después del clic (entrega del lead y llamadas). */
  afterClick: { total: number; lead: number; calls: number };
  /** U12: de cuándo son los datos («completos hasta el 28 nov · última descarga hoy 06:30»). */
  freshness: DataFreshness;
};

/** U12: último día completo de cada cuenta y la última descarga de métricas que fue bien. */
function freshnessOf(accounts: { lastCoverage: string | null }[], coverage: CoverageSummary, now: Date): DataFreshness {
  const metricas = coverage.accounts.map((c) => c.sources.find((x) => x.source === 'metricas'));
  return { ...dataFreshness({ lastComplete: accounts.map((a) => a.lastCoverage), lastDownloads: metricas.map((x) => x?.lastOkAt ?? null) }, now), metricsOk: metricas.every((x) => x?.health === 'sana') };
}

// --- Lecturas comunes de Hoy y la Cartera (10 dic 2026, deuda «carga de Hoy») -------------------------------------------
// Hoy pide en la misma petición la bandeja (`todayView`), la salud de la cartera (`portfolioView`) y las cifras de 7 días
// (`carteraPeriod`). Las tres leían por su cuenta los ajustes, la cobertura, la lista de cuentas, todos los hallazgos con sus
// respuestas y las pasadas de las reglas: lo mismo dos o tres veces. `adsScreenBase` lo lee UNA vez (en paralelo) y las
// tres lo reciben; cada función sigue funcionando sola (sin base, lee lo suyo como antes). Mismo resultado, menos consultas.
export type AdsScreenBase = {
  settings: Awaited<ReturnType<typeof getSettingsRow>>;
  coverage: CoverageSummary;
  /** Todas las cuentas del modo actual (seguidas o no): cada vista filtra lo suyo. */
  accounts: AdsAccountView[];
  /** Todos los hallazgos del modo actual, ya en su forma de vista (con `now`). */
  findings: FindingView[];
  runs: Awaited<ReturnType<typeof fs.listRuleRuns>>;
};

export async function adsScreenBase(tenantId: string, now: Date = new Date()): Promise<AdsScreenBase> {
  const settings = await getSettingsRow(tenantId);
  const sim = settings?.authMode === 'sim';
  const [coverage, accounts, findings, runs] = await Promise.all([coverageSummary(tenantId, now), accountViews(tenantId), findingViews(tenantId, {}, sim, now), fs.listRuleRuns(tenantId)]);
  return { settings, coverage, accounts, findings, runs };
}

/**
 * Todo lo que pinta la página Hoy de una vez: la bandeja, la salud de la cartera y las cifras de los últimos 7 días, con
 * las lecturas comunes compartidas. La salud y las cifras van aisladas (si fallan, `null` y su tarjeta lo dice); la bandeja
 * no (sin ella no hay página).
 */
export async function hoyScreenData(tenantId: string, now: Date = new Date()): Promise<{ full: TodayView; portfolio: Awaited<ReturnType<typeof portfolioView>> | null; week: CarteraFigures | null }> {
  const base = adsScreenBase(tenantId, now);
  const [full, portfolio, week] = await Promise.all([
    todayView(tenantId, now, base),
    portfolioView(tenantId, now, undefined, base).catch((e) => {
      console.error('[ads] Hoy: salud de la cartera', e instanceof Error ? e.message : e);
      return null;
    }),
    base
      .then((b) => carteraPeriod(tenantId, carteraPeriodOf({ p: '7' }, now), b.accounts.filter((a) => a.tracked).map((a) => ({ id: a.id, currency: a.currency, timeZone: a.timeZone })), now))
      .catch((e) => {
        console.error('[ads] Hoy: cifras de 7 días', e instanceof Error ? e.message : e);
        return null;
      })
  ]);
  return { full, portfolio, week };
}

export async function todayView(tenantId: string, now: Date = new Date(), shared?: Promise<AdsScreenBase>): Promise<TodayView> {
  const base = await (shared ?? adsScreenBase(tenantId, now));
  const { settings, coverage } = base;
  const accounts = base.accounts.filter((a) => a.tracked);
  const all = base.findings;
  const live = all.filter((f) => f.status === 'abierto' || f.status === 'silenciado');
  const technical = live.filter((f) => f.recipient === 'tecnico' && f.status === 'abierto');
  const gestor = live.filter((f) => f.recipient !== 'tecnico');
  const overdue = gestor.filter((f) => f.overdue);
  const notOverdue = gestor.filter((f) => !f.overdue);
  const open = notOverdue.filter((f) => f.status === 'abierto');
  const urgent = open.filter((f) => f.channel === 'interrupcion');
  // Paso 4: el lote de términos (hallazgo 10, canal «lote») va en su propia banda, fuera del corte 5 + 3 del parte.
  const lots = open.filter((f) => f.channel === 'lote');
  const parte = open.filter((f) => f.channel !== 'interrupcion' && f.channel !== 'lote');
  const cut = morningCut(parte.map((f) => ({ ...f, firstSeenAt: new Date(f.firstSeenAt) })));
  const back = (list: { id: string }[]) => list.map((x) => parte.find((f) => f.id === x.id)!);
  const silenced = notOverdue.filter((f) => f.status === 'silenciado');
  const waiting = silenced.filter((f) => f.lastResponse === 'esperando_cliente' || f.lastResponse === 'encargar');
  const following = silenced.filter((f) => !waiting.includes(f));
  // Reglas que no se pudieron comprobar (cabecera: «comprobadas X de Y»; aquí, cuántas cuentas tienen alguna regla ciega).
  const runs = base.runs;
  const tracked = new Set(accounts.map((a) => a.id));
  const blind = new Map<string, string[]>();
  for (const r of runs) if (r.outcome === 'no_comprobado' && r.accountId && tracked.has(r.accountId)) blind.set(r.accountId, [...(blind.get(r.accountId) ?? []), `${KIND_INFO[r.rule as FindingKind]?.label ?? r.rule}: ${r.reason ?? 'sin motivo'}`]);
  const lastEval = runs.map((r) => r.evaluatedAt.getTime()).sort((a, b) => b - a)[0];
  const checkedBy = (rule: string) => runs.filter((r) => r.rule === rule && r.accountId && tracked.has(r.accountId) && r.outcome !== 'no_comprobado').length;
  const names = new Map(accounts.map((a) => [a.id, a.name ?? a.customerIdLabel]));
  return {
    coverage,
    accounts,
    changes: await lastChangeEvents(tenantId, 10),
    shadow: !settings?.alertsEnabled,
    evaluatedAt: lastEval ? new Date(lastEval).toISOString() : null,
    unchecked: { accounts: blind.size, lines: [...blind].flatMap(([id, l]) => l.slice(0, 3).map((x) => `${names.get(id) ?? id} · ${x}`)).slice(0, 12) },
    afterClick: { total: tracked.size, lead: checkedBy('lead_no_llega'), calls: checkedBy('llamadas') },
    freshness: freshnessOf(accounts, coverage, now),
    urgent:prioritize(urgent),
    decide: { decisions: prioritize(back(cut.decisions)), fyi: prioritize(back(cut.fyi)), below: prioritize(back(cut.below)) },
    waiting,
    overdue:prioritize(overdue),
    following:prioritize(following),
    technical,
    lots
  };
}

// --- Cartera -----------------------------------------------------------------------------------------------------------

export type Measurement = 'rota' | 'sana' | 'sin_datos' | 'no_comprobado' | 'sin_evaluar';
export type PortfolioRow = {
  accountId: string;
  name: string;
  customerIdLabel: string;
  simulated: boolean;
  clientId: string | null;
  clientName: string | null;
  level: string | null;
  currency: string | null;
  /** Zona horaria de la cuenta en Google Ads (las cifras de los «últimos N días» de la Cartera van con su «hoy»). */
  timeZone?: string | null;
  accountType?: TipoCuenta;
  checked: boolean;
  problems: string[];
  /** U12: último día con datos completos de la cuenta (AAAA-MM-DD). */
  lastComplete: string | null;
  spentMonth: number;
  /** `null` a principio de mes (`paceEarly`): con menos de 7 días maduros no se proyecta en ninguna pantalla. */
  projection: number | null;
  reference: { amount: number; mode: 'acuerdo' | 'presupuestos' } | null;
  paceRatio: number | null;
  paceComplete: boolean;
  /** De madrugada, con ayer aún sin cerrar: último día que incluye la previsión. */
  paceHasta?: string | null;
  /** Menos de 7 días maduros en el mes: ni proyección ni ritmo. */
  paceEarly: boolean;
  /** B1: el ritmo no se afirma (cambio de presupuesto con menos de 3 días completos detrás). */
  pacePending: boolean;
  /** R2: `cpl30`, `cost30` y `conv30` son de los 30 días maduros (de −32 a −3), los mismos que «30 días» en la ficha. */
  cpl30: number | null;
  /** U4: gasto de los mismos 30 días del CPL (para «sin leads · 800 € gastados»). */
  cost30: number;
  conv30: number;
  target: { value: number; kind: 'acordado' | 'provisional' | 'linea_base' } | null;
  /** R2: conversiones de los 7 días maduros (de −9 a −3). */
  conv7: number;
  /** 5C (F4 de Fable): conversiones de los 7 días anteriores (de −16 a −10); `null` si alguno de esos 14 días maduros no está completo. */
  conv7Prev: number | null;
  /** 5C (F4): gasto y conversiones de ayer; `null` si ayer aún no está completo (nunca un 0 que no es). */
  yesterday: { cost: number; conv: number } | null;
  measurement: Measurement;
  measurementNote: string | null;
  openFindings: number;
  urgentFindings: number;
  /** E8: abiertos que piden una decisión (sin los silenciados ni los urgentes). */
  decideFindings: number;
  /** E8: banda del ritmo del motor para hoy (±20 % hasta el día 10, ±15 % hasta el 15, ±10 % después). */
  paceBand: number;
  lastChange: { at: string; actor: string; email: string | null } | null;
  lastReview: { at: string; by: string | null; note: string | null } | null;
  nextReview: string | null;
  reviewOverdue: boolean;
  goalKind: 'acordado' | 'provisional' | null;
  /** Paso 3: auditoría de higiene. «pendiente» = sin auditar o sin leer; «hecha» = leída. */
  audit: { state: 'sin_auditar' | 'por_leer' | 'leida'; at: string | null; mal: number; confirmar: number; regressed: number; pending: number };
};

export async function portfolioView(tenantId: string, now: Date = new Date(), onlyAccountId?: string, shared?: Promise<AdsScreenBase>): Promise<{ rows: PortfolioRow[]; coverage: CoverageSummary; currencies: string[]; freshness: DataFreshness }> {
  const base = shared ? await shared : null;
  const settings = base ? base.settings : await getSettingsRow(tenantId);
  const thresholds = mergeThresholds((settings?.state as { thresholds?: unknown } | undefined)?.thresholds);
  const sim = settings?.authMode === 'sim';
  const coverage = base ? base.coverage : await coverageSummary(tenantId, now);
  const accounts = (base ? base.accounts : await accountViews(tenantId)).filter((a) => a.tracked && (!onlyAccountId || a.id === onlyAccountId));
  const ids = accounts.map((a) => a.id);
  const minToday = zonedParts(now, DEFAULT_TZ).date;
  // 10 dic 2026: las lecturas son independientes entre sí; van en paralelo (antes, una detrás de otra).
  const [daily, covered, budgets, camps, goals, runs, findings, changes, budgetChanges, reviews, audits] = await Promise.all([
    fs.dailyTotalsByAccount(ids, addDays(minToday, -125), addDays(minToday, 1), tenantId),
    fs.coveredDaysByAccount(ids, addDays(minToday, -125), addDays(minToday, 1), tenantId),
    ids.length ? db.select().from(adsBudgets).where(and(eq(adsBudgets.tenantId, tenantId), inArray(adsBudgets.accountId, ids))) : Promise.resolve([]),
    ids.length ? db.select().from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), inArray(adsCampaigns.accountId, ids))) : Promise.resolve([]),
    fs.latestGoals(tenantId),
    base ? base.runs : fs.listRuleRuns(tenantId),
    base ? base.findings : findingViews(tenantId, {}, sim, now),
    fs.lastChangeByAccount(tenantId),
    // B1: cambios de importe de presupuestos de los últimos días: el nivel del ritmo empieza después del último.
    fs.budgetChangesByAccount(tenantId, ids, new Date(now.getTime() - 9 * 86_400_000)),
    fs.lastReviews(tenantId),
    auditStatusByAccount(tenantId, ids)
  ]);
  const rows: PortfolioRow[] = accounts.map((a) => {
    const acc = coverage.accounts.find((c) => c.accountId === a.id) as AccountCoverage | undefined;
    // El día y el mes en la zona de cada cuenta, como las reglas (revisor, 28 nov).
    const tz = a.timeZone || DEFAULT_TZ;
    const today = zonedParts(now, tz).date;
    const yesterday = addDays(today, -1);
    const paceEarly = prontoParaProyectar(today);
    const mine = daily.filter((d) => d.accountId === a.id);
    const cov = covered.get(a.id) ?? new Set<string>();
    const goal = a.clientId ? goals.get(a.clientId) : undefined;
    const ritmo = diaDelRitmo(now, tz, cov);
    const pace = monthPace({
      today: ritmo.today,
      covered: cov,
      daily: mine.map((d) => ({ campaignNativeId: '', day: d.day, cost: d.cost, impressions: 0, clicks: d.clicks, conversions: d.conversions })),
      goal: goal ? { kind: goal.kind as 'provisional' | 'acordado', cplMax: goal.cplMax ? Number(goal.cplMax) : null, budgetUsual: goal.budgetUsual ? Number(goal.budgetUsual) : null } : null,
      budgets: budgets.filter((b) => b.accountId === a.id).map((b) => ({ nativeId: b.nativeId, amount: b.amount ? Number(b.amount) : null, period: b.period, status: b.status })),
      campaigns: camps.filter((c) => c.accountId === a.id).map((c) => ({ nativeId: c.nativeId, name: c.name, status: c.status, servingStatus: c.servingStatus, channelType: c.channelType, budgetNativeId: c.budgetNativeId, startDate: c.startDate, endDate: c.endDate, adSchedule: c.adSchedule ?? null })),
      changes: budgetChanges.get(a.id) ?? []
    }, (d) => zonedParts(d, tz).date);
    const sum = (from: string, to: string, f: 'cost' | 'conversions') => mine.filter((d) => d.day >= from && d.day <= to).reduce((s, d) => s + d[f], 0);
    // R2: las cifras de 30 y 7 días salen solo de días maduros. El mes (ritmo y gasto) y «ayer» siguen hasta hoy o ayer.
    const month = matureWindow('30', today);
    const week = matureWindow('7', today);
    const cost30 = sum(month.from, month.to, 'cost');
    const conv30 = sum(month.from, month.to, 'conversions');
    // La línea base son los 90 días justo antes de esos 30: no se solapan. Empieza en −122, dentro de los 125 días leídos.
    const baseFrom = addDays(month.from, -90);
    const baseTo = addDays(month.from, -1);
    const costBase = sum(baseFrom, baseTo, 'cost');
    const convBase = sum(baseFrom, baseTo, 'conversions');
    const target: PortfolioRow['target'] = goal?.cplMax ? { value: Number(goal.cplMax), kind: goal.kind as 'acordado' | 'provisional' } : convBase > 0 ? { value: round2(costBase / convBase), kind: 'linea_base' } : null;
    const m = runs.find((r) => r.accountId === a.id && r.rule === 'medicion_rota');
    const measurement: Measurement = !m ? 'sin_evaluar' : m.outcome === 'hallazgo' ? 'rota' : m.outcome === 'no_comprobado' ? 'no_comprobado' : m.reason?.startsWith('sin datos para afirmar') ? 'sin_datos' : 'sana';
    const f = findings.filter((x) => x.accountId === a.id && (x.status === 'abierto' || x.status === 'silenciado'));
    const ch = changes.get(a.id);
    const rv = reviews.get(a.id);
    const nextReview = rv?.nextReviewOn ?? null;
    return {
      accountId: a.id,
      name: a.name ?? a.customerIdLabel,
      customerIdLabel: a.customerIdLabel,
      simulated: a.simulated,
      clientId: a.clientId,
      clientName: a.clientName,
      level: a.level,
      currency: a.currency,
      timeZone: a.timeZone,
      accountType: a.accountType,
      checked: acc?.checked ?? false,
      problems: problemsText(acc?.problems ?? []),
      lastComplete: a.lastCoverage,
      spentMonth: round2(sum(`${today.slice(0, 8)}01`, today, 'cost')),
      projection: paceEarly ? null : pace.projection,
      reference: pace.reference,
      paceRatio: paceEarly || pace.ratio === null ? null : round2(pace.ratio),
      paceComplete: pace.complete,
      paceHasta: ritmo.hasta,
      paceEarly,
      pacePending: pace.pending !== null,
      cpl30: conv30 > 0 ? round2(cost30 / conv30) : null,
      cost30: round2(cost30),
      conv30: round2(conv30),
      target,
      conv7: round2(sum(week.from, week.to, 'conversions')),
      // Revisor: los 14 días maduros completos (los 7 actuales también), para no comparar una semana a medias. Los días
      // recientes que quedan fuera no se exigen.
      conv7Prev: Array.from({ length: 14 }, (_, i) => addDays(week.prevFrom, i)).every((d) => cov.has(d)) ? round2(sum(week.prevFrom, week.prevTo, 'conversions')) : null,
      yesterday: cov.has(yesterday) ? { cost: round2(sum(yesterday, yesterday, 'cost')), conv: round2(sum(yesterday, yesterday, 'conversions')) } : null,
      measurement,
      measurementNote: m?.reason ?? null,
      openFindings: f.length,
      urgentFindings: f.filter((x) => x.channel === 'interrupcion' && x.status === 'abierto').length,
      decideFindings: f.filter((x) => x.channel !== 'interrupcion' && x.status === 'abierto').length,
      // Bloque 2 (3 dic): los umbrales que la agencia guardó en Ajustes (los de serie si no hay).
      paceBand: paceBand(Number(today.slice(8, 10)), thresholds),
      lastChange: ch ? { at: ch.changeAt.toISOString(), actor: ch.actorClass, email: ch.userEmail } : null,
      lastReview: rv ? { at: rv.reviewedAt.toISOString(), by: rv.reviewer, note: rv.note } : null,
      nextReview,
      reviewOverdue: !rv || (nextReview !== null && nextReview < today),
      goalKind: goal ? (goal.kind as 'acordado' | 'provisional') : null,
      audit: (() => {
        const au = audits.get(a.id);
        if (!au) return { state: 'sin_auditar' as const, at: null, mal: 0, confirmar: 0, regressed: 0, pending: 0 };
        return { state: au.readAt ? ('leida' as const) : ('por_leer' as const), at: au.createdAt.toISOString(), mal: au.mal, confirmar: au.confirmar, regressed: au.regressed, pending: au.pending };
      })()
    };
  });
  return { rows, coverage, currencies: [...new Set(rows.map((r) => r.currency).filter((c): c is string => Boolean(c)))], freshness: freshnessOf(accounts, coverage, now) };
}

// --- Cuenta (expediente mínimo) ----------------------------------------------------------------------------------------

export type AccountDetail = {
  account: AdsAccountView;
  row: PortfolioRow | null;
  coverage: AccountCoverage | null;
  simulatedMode: boolean;
  goal: { version: number; kind: string; cplMax: number | null; budgetUsual: number | null; validFrom: string; baselineFrom: string | null; baselineTo: string | null; notes: string | null } | null;
  provisional: { allowed: boolean; reason: string | null };
  findings: FindingView[];
  changes: { at: string; email: string | null; actor: string; resourceType: string | null; operation: string | null; campaign: string | null; fields: string[] }[];
  reviews: { at: string; by: string | null; note: string | null; next: string | null }[];
  rules: { rule: string; label: string; outcome: string; reason: string | null; at: string }[];
  suggestedNextReview: string;
};

// Piloto PA-PRES-01 (1 dic 2026): la cabecera persistente de la cuenta (layout) y la página piden la misma fila de cartera
// (una consulta de 125 días) y la misma lista de cuentas en la misma petición. Con `cache()` de React se calculan una vez
// por petición. Solo en el camino sin `now` (el de las páginas); las pruebas que pasan `now` siguen por el directo.
export const accountViewsCached = cache((tenantId: string) => accountViews(tenantId));
export const portfolioForAccount = cache((tenantId: string, accountId: string) => portfolioView(tenantId, new Date(), accountId));

export async function accountDetail(tenantId: string, accountId: string, nowArg?: Date): Promise<AccountDetail | null> {
  const now = nowArg ?? new Date();
  const settings = await getSettingsRow(tenantId);
  const sim = settings?.authMode === 'sim';
  const account = (await (nowArg ? accountViews(tenantId) : accountViewsCached(tenantId))).find((a) => a.id === accountId);
  if (!account) return null;
  const portfolio = await (nowArg ? portfolioView(tenantId, now, accountId) : portfolioForAccount(tenantId, accountId));
  const goalRow = account.clientId ? await fs.latestGoal(tenantId, account.clientId) : null;
  const camps = await db.select({ nativeId: adsCampaigns.nativeId, name: adsCampaigns.name }).from(adsCampaigns).where(eq(adsCampaigns.accountId, accountId));
  const campName = new Map(camps.map((c) => [c.nativeId, c.name]));
  const today = zonedParts(now, DEFAULT_TZ).date;
  let provisional: AccountDetail['provisional'] = { allowed: true, reason: null };
  if (account.simulated) provisional = { allowed: false, reason: 'Las cuentas simuladas no tienen cliente: el objetivo es del cliente.' };
  else if (!account.clientId) provisional = { allowed: false, reason: 'Vincula antes la cuenta con su cliente (Ajustes de Google Ads): el objetivo es del cliente.' };
  else if (goalRow) provisional = { allowed: false, reason: goalRow.kind === 'provisional' ? 'Ya tiene un objetivo provisional congelado.' : 'Ya tiene un objetivo acordado con el cliente.' };
  else if (account.level === 'A') provisional = { allowed: false, reason: 'Un cliente de nivel A necesita un objetivo acordado: baja el nivel a B en Ajustes si quieres fijar uno provisional.' };
  return {
    account,
    row: portfolio.rows.find((r) => r.accountId === accountId) ?? null,
    coverage: portfolio.coverage.accounts.find((c) => c.accountId === accountId) ?? null,
    simulatedMode: sim,
    goal: goalRow ? { version: goalRow.version, kind: goalRow.kind, cplMax: goalRow.cplMax ? Number(goalRow.cplMax) : null, budgetUsual: goalRow.budgetUsual ? Number(goalRow.budgetUsual) : null, validFrom: goalRow.validFrom, baselineFrom: goalRow.frozenBaselineFrom, baselineTo: goalRow.frozenBaselineTo, notes: goalRow.notes } : null,
    provisional,
    findings: await findingViews(tenantId, { accountId, includeClosedDays: 30 }, sim, now),
    changes: (await fs.changesOf(accountId, 60)).map((c) => ({ at: c.changeAt.toISOString(), email: c.userEmail, actor: c.actorClass, resourceType: c.resourceType, operation: c.operation, campaign: c.campaignNativeId ? (campName.get(c.campaignNativeId) ?? c.campaignNativeId) : null, fields: c.changedFields.slice(0, 20) })),
    reviews: (await fs.listReviews(tenantId, accountId, 20)).map((r) => ({ at: r.reviewedAt.toISOString(), by: r.reviewer, note: r.note, next: r.nextReviewOn })),
    rules: (await fs.listRuleRuns(tenantId, accountId)).map((r) => ({ rule: r.rule, label: KIND_INFO[r.rule as FindingKind]?.label ?? r.rule, outcome: r.outcome, reason: r.reason, at: r.evaluatedAt.toISOString() })).sort((x, y) => (KIND_INFO[x.rule as FindingKind]?.n ?? 99) - (KIND_INFO[y.rule as FindingKind]?.n ?? 99)),
    suggestedNextReview: nextReviewDate(today, account.level)
  };
}

// --- Paso 6: un hallazgo suelto para la pantalla Hallazgo (app/(dashboard)/dashboard/ads/hallazgos/[findingId]) --------

export async function findingViewById(tenantId: string, id: string, now: Date = new Date()): Promise<FindingView | null> {
  const f = await fs.getFinding(tenantId, id);
  if (!f) return null;
  const [row] = await fs.listFindings(tenantId, { id });
  if (!row) return null;
  return toView(row, await fs.responsesFor(tenantId, [id]), now);
}
