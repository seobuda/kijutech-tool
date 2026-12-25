import 'server-only';

// Google Ads · paso 7: datos de las pantallas (guion de revisión en Cuenta, Acuerdo de objetivos y Mes e informe).
// Funciones internas: quien las llama ya comprobó el permiso. Sin llamadas a Google. La cuota de agencia solo viaja al
// navegador si quien mira es administrador (2.2: el gestor ve la banda de presupuesto, no la cuota).
import * as fs from '@/lib/ads/findings-store';
import * as rs from '@/lib/ads/revision-store';
import { maturePeriod } from '@/lib/ads/periodo';
import { addDays } from '@/lib/ads/rules';
import { changeRowText } from '@/lib/ads/glossary';
import { clientNames, getAccount, latestShareSnapshots, shareDays } from '@/lib/ads/store';
import { bestShare } from '@/lib/ads/share';
import { conDatosHasta } from '@/lib/ads/format';
import { proyeccionGasto } from '@/lib/ads/mes-v2';
import { currentAudit, listItems } from '@/lib/ads/audit-store';
import { CONTROL_INFO, type AuditControl } from '@/lib/ads/audit-labels';
import type { AccountDetail } from '@/lib/ads/views';
import {
  agreementCpl,
  CHURN_LABEL,
  clientNoticeText,
  CLIENT_NOTICE_KINDS,
  emptyAgreement,
  forecastErrorLine,
  isMonth,
  marginItems,
  meetingSheet,
  money,
  monthLabel,
  monthStart,
  prevMonth,
  reviewTriggers,
  type AgreementForm,
  type CplBreakdown
} from '@/lib/ads/revision-rules';
import { isInflatedMeasurement } from '@/lib/ads/medicion-rama';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';
import { asksFor, churnFor, computeMonth, loadAccountData, parseAgreementForm, syncReportStatus, type AccountData, type MonthComputed } from '@/lib/ads/revision';

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const n1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('es-ES', { maximumFractionDigits: 1 });

// R2 (D2): ventana madura única, sin los días que aún reciben contactos. Una ventana móvil siempre tiene fechas; si
// faltan, se avisa con un error en vez de enseñar un cero falso.
function matureRange(key: '30' | '7', today: string): NonNullable<ReturnType<typeof maturePeriod>['effective']> {
  const { effective } = maturePeriod({ p: key }, today);
  if (!effective) throw new Error(`Periodo maduro sin fechas: ${key} (${today})`);
  return effective;
}

// R2 (D2): leads del mes solo con días maduros y con todos los días cargados. Sin madurez o con huecos no hay cifra
// (null); un periodo completo sin leads es un 0 válido.
function coveredRange(d: AccountData, from: string, to: string): boolean {
  for (let day = from; day <= to; day = addDays(day, 1)) if (!d.covered.has(day)) return false;
  return true;
}

function matureMonth(d: AccountData): Pick<ScriptView, 'monthConv' | 'monthPeriod'> {
  const { effective } = maturePeriod({ p: 'mes' }, d.today);
  if (!effective) return { monthConv: null, monthPeriod: null };
  const { from, to } = effective;
  if (!coveredRange(d, from, to)) return { monthConv: null, monthPeriod: { from, to } };
  const monthConv = d.daily.filter((x) => x.day >= from && x.day <= to).reduce((s, x) => s + x.conversions, 0);
  return { monthConv, monthPeriod: { from, to } };
}

// --- Guion de revisión (pantalla Cuenta) ------------------------------------------------------------------------------

export type ScriptView = {
  tipo?: TipoCuenta;
  simulated: boolean;
  currency: string | null;
  goal: { kind: string | null; source: string | null; cplMax: number | null; budgetUsual: number | null; budgetMin: number | null; budgetMax: number | null; capacityPerWeek: number | null; quality: string | null; validFrom: string | null; version: number | null; agreedBy: string | null; outcome: string | null };
  triggers: { key: string; label: string }[];
  forecast: { month: string; p10: number | null; p50: number | null; p90: number | null; note: string | null; retro: boolean } | null;
  /** Leads del mes en días maduros; null si aún no hay días maduros o falta alguno por cargar. */
  monthConv: number | null;
  monthPeriod: { from: string; to: string } | null;
  sinceReview: { since: string; total: number; byActor: Record<string, number>; lines: { at: string; actor: string; text: string }[] };
  margin: ReturnType<typeof marginItems>;
  thirdParties: { pendings: { id: string; kind: string; title: string; askedOn: string; dueOn: string | null; overdue: boolean; askedTo: string | null }[]; waiting: { id: string; title: string; response: string; until: string | null }[] };
  churn: Awaited<ReturnType<typeof churnFor>> & { label: string };
  minutesMonth: number;
  recentTime: Awaited<ReturnType<typeof rs.recentTime>>;
  notices: { findingId: string; kind: string; title: string; subject: string; body: string }[];
};

export async function scriptView(tenantId: string, accountId: string, detail: AccountDetail, now: Date = new Date()): Promise<ScriptView | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const d = await loadAccountData(tenantId, acc, now);
  const cur = monthStart(d.today);
  const fc = await rs.getForecast(tenantId, acc.id, cur);
  const lastReview = detail.reviews[0]?.at ?? null;
  const since = lastReview ? new Date(lastReview) : new Date(now.getTime() - 30 * 86_400_000);
  const changes = await rs.changesBetween(tenantId, acc.id, since, now);
  const byActor: Record<string, number> = {};
  for (const c of changes) byActor[c.actorClass] = (byActor[c.actorClass] ?? 0) + 1;
  // Margen (punto 5): campañas limitadas por presupuesto con CPL dentro del objetivo; puerta de medición y capacidad.
  const status = await rs.latestStatus(tenantId, acc.id);
  const mature30 = matureRange('30', d.today);
  const mature7 = matureRange('7', d.today);
  const days30 = await rs.campaignDays(tenantId, acc.id, mature30.from, mature30.to);
  const byCamp = new Map<string, { name: string | null; cost: number; conv: number }>();
  for (const r of days30) {
    const c = byCamp.get(r.campaignNativeId) ?? byCamp.set(r.campaignNativeId, { name: r.name, cost: 0, conv: 0 }).get(r.campaignNativeId)!;
    c.cost += r.cost;
    c.conv += r.conversions;
  }
  // Lote 5A (D5): la pérdida por presupuesto ya no es la media simple de los días: la cifra de Google de 30 días o la de los
  // días ponderada por las impresiones elegibles (la misma que la planificación).
  const [snap30, shareRows] = await Promise.all([
    latestShareSnapshots(tenantId, acc.id, 30, { from: mature30.from, to: mature30.to }),
    shareDays(tenantId, acc.id, mature30.from, mature30.to)
  ]);
  const lostOf = (id: string) => bestShare(snap30.get(id) ?? null, shareRows.filter((r) => r.campaignNativeId === id), mature30.from, mature30.to)?.budgetLost ?? null;
  const conv7 = d.daily.filter((x) => x.day >= mature7.from && x.day <= mature7.to).reduce((s, x) => s + x.conversions, 0);
  // R2: con días sin leer no se propone margen; un cero leído sigue siendo un cero.
  const marginCovered30 = coveredRange(d, mature30.from, mature30.to);
  const marginCovered7 = coveredRange(d, mature7.from, mature7.to);
  const margin = marginItems({
    campaigns: marginCovered30
      ? [...byCamp].map(([id, c]) => ({ nativeId: id, name: c.name, limitedByBudget: (status.get(id)?.reasons ?? []).some((r) => r.includes('BUDGET')), budgetLostShare: lostOf(id), cost30: c.cost, conv30: c.conv }))
      : null,
    targetCpl: detail.row?.target?.value ?? null,
    measurement: detail.row?.measurement ?? 'sin_evaluar',
    capacityPerWeek: d.goal.capacityPerWeek,
    leadsPerWeek: marginCovered7 ? conv7 : null,
    currency: acc.currency,
    tipo: acc.accountType ?? null
  });
  const asks = await asksFor(tenantId, d);
  const waiting = detail.findings
    .filter((f) => f.status === 'silenciado' && (f.lastResponse === 'esperando_cliente' || f.lastResponse === 'encargar'))
    .map((f) => ({ id: f.id, title: f.title, response: f.lastResponse === 'encargar' ? 'encargado a web o SEO' : 'esperando al cliente', until: f.silencedUntil }));
  const churn = await churnFor(tenantId, d, now);
  const closes = await rs.listCloses(tenantId, acc.id, 3);
  const name = acc.name?.replace(/^SIM · /, '') ?? 'el cliente';
  const notices = detail.findings
    .filter((f) => (f.status === 'abierto' || f.status === 'silenciado') && CLIENT_NOTICE_KINDS.has(f.kind))
    .map((f) => {
      const t = clientNoticeText({ clientName: name, kind: f.kind, title: f.title, lines: f.lines, confidence: f.confidence, tienda: acc.accountType === 'tienda' })!;
      return { findingId: f.id, kind: f.kind, title: f.title, subject: t.subject, body: t.body };
    });
  const { monthConv, monthPeriod } = matureMonth(d);
  return {
    tipo: acc.accountType ?? null,
    simulated: acc.simulated,
    currency: acc.currency,
    monthConv,
    monthPeriod,
    goal: { kind: d.goal.kind, source: d.goal.source, cplMax: d.goal.cplMax, budgetUsual: d.goal.budgetUsual, budgetMin: d.goal.budgetMin, budgetMax: d.goal.budgetMax, capacityPerWeek: d.goal.capacityPerWeek, quality: d.goal.quality, validFrom: d.goal.validFrom, version: d.goal.version, agreedBy: d.goal.agreedBy, outcome: d.goal.form?.outcome ?? null },
    triggers: reviewTriggers(d.goal.kind && d.goal.validFrom ? { kind: d.goal.kind, validFrom: d.goal.validFrom } : null, d.today, closes.map((c) => ({ month: c.month, verdict: c.verdict, stage: c.stage }))),
    forecast: fc ? { month: fc.month, p10: num(fc.p10), p50: num(fc.p50), p90: num(fc.p90), note: fc.note, retro: Boolean((fc.inputs as Record<string, unknown>)?.retro) } : null,
    sinceReview: {
      since: since.toISOString(),
      total: changes.length,
      byActor,
      lines: changes.slice(0, 6).map((c) => ({ at: c.changeAt.toISOString(), actor: c.actorClass, text: `${changeRowText(c.resourceType, c.operation, c.changedFields)}${c.userEmail ? ` · ${c.userEmail}` : ''}` }))
    },
    margin,
    thirdParties: { pendings: asks.pendings.map((p) => ({ id: p.id, kind: p.kind, title: p.title, askedOn: p.askedOn, dueOn: p.dueOn, overdue: Boolean(p.dueOn && p.dueOn < d.today), askedTo: p.askedTo })), waiting },
    churn: { ...churn, label: CHURN_LABEL[churn.level] },
    minutesMonth: (await rs.minutesByAccount(tenantId, [acc.id], cur, d.today)).get(acc.id) ?? 0,
    recentTime: await rs.recentTime(tenantId, acc.id, 6),
    notices
  };
}

// --- Acuerdo de objetivos ---------------------------------------------------------------------------------------------

export type AgreementView = {
  accountId: string;
  accountName: string;
  clientName: string | null;
  currency: string | null;
  simulated: boolean;
  canSave: boolean;
  cannotSave: string | null;
  isAdmin: boolean;
  feeHidden: boolean;
  /** Hay cuota de agencia en el acuerdo. Dice si existe, nunca cuánto es (el importe solo lo ve administración). */
  hasFee: boolean;
  leadsPerMonth: number | null;
  form: AgreementForm;
  /** El formulario viene de un acuerdo guardado (o simulado) o está vacío. */
  hasCurrent: boolean;
  currentKind: string | null;
  breakdown: CplBreakdown;
  versions: { version: number; kind: string; cplMax: number | null; budgetUsual: number | null; validFrom: string; agreedBy: string | null; reason: string | null; creator: string | null; createdAt: string; quality: string | null }[];
  triggers: { key: string; label: string }[];
};

export async function agreementView(tenantId: string, accountId: string, isAdmin: boolean, now: Date = new Date()): Promise<AgreementView | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const d = await loadAccountData(tenantId, acc, now);
  const versions = acc.clientId && !acc.simulated ? await rs.goalVersions(tenantId, acc.clientId) : [];
  const formRaw = d.goal.form ?? (versions[0] ? parseAgreementForm(versions[0].agreement, d.today) : null);
  const form = formRaw ? { ...formRaw } : emptyAgreement(d.today);
  // Sin acuerdo real pero con provisional: se parte de su presupuesto.
  if (!formRaw && d.goal.budgetUsual) form.budgetUsual = d.goal.budgetUsual;
  const breakdown = agreementCpl(form, d.leadsPerMonth, acc.accountType === 'tienda');
  const hasFee = (form.agencyFeeMonthly ?? 0) > 0;
  // La cuota de agencia solo la ve un administrador (2.2): al gestor le llega el CPL máximo guardado, no la cuota.
  const feeHidden = !isAdmin;
  if (feeHidden) {
    form.agencyFeeMonthly = null;
    breakdown.feePerLead = null;
    breakdown.cplGross = null;
    breakdown.leadsPerMonth = null;
    breakdown.cplMax = d.goal.cplMax;
  }
  const closes = await rs.listCloses(tenantId, acc.id, 3);
  const names = acc.clientId && !acc.simulated ? await clientNames(tenantId, [acc.clientId]) : new Map<string, string>();
  return {
    accountId: acc.id,
    accountName: acc.name ?? acc.customerId,
    clientName: acc.clientId ? (names.get(acc.clientId) ?? null) : null,
    currency: acc.currency,
    simulated: acc.simulated,
    canSave: !acc.simulated && Boolean(acc.clientId),
    cannotSave: acc.simulated ? 'Cuenta simulada: el acuerdo es de muestra (no tiene cliente) y no se guarda. Puedes probar la fórmula.' : !acc.clientId ? 'Vincula antes la cuenta con su cliente en Ajustes de Google Ads: el acuerdo es del cliente.' : null,
    isAdmin,
    feeHidden,
    hasFee,
    // Al gestor no se le pasan los leads al mes: con ellos y el CPL podría reconstruir la cuota mensual.
    leadsPerMonth: feeHidden ? null : d.leadsPerMonth,
    form,
    hasCurrent: Boolean(formRaw),
    currentKind: d.goal.kind,
    breakdown,
    versions: versions.map((v) => ({ version: v.version, kind: v.kind, cplMax: num(v.cplMax), budgetUsual: num(v.budgetUsual), validFrom: v.validFrom, agreedBy: v.agreedBy, reason: v.changeReason, creator: v.creator, createdAt: v.createdAt.toISOString(), quality: ((v.dataQuality ?? {}) as Record<string, unknown>).cplQuality as string | null ?? null })),
    triggers: reviewTriggers(d.goal.kind && d.goal.validFrom ? { kind: d.goal.kind, validFrom: d.goal.validFrom } : null, d.today, closes.map((c) => ({ month: c.month, verdict: c.verdict, stage: c.stage })))
  };
}

// --- Mes e informe ----------------------------------------------------------------------------------------------------

export type MonthView = {
  tipo?: TipoCuenta;
  accountId: string;
  accountName: string;
  simulated: boolean;
  hasClient: boolean;
  currency: string | null;
  month: string;
  monthLabel: string;
  months: { value: string; label: string }[];
  finished: boolean;
  computed: MonthComputed;
  /** Cifras congeladas al guardar el cierre: con el mes cerrado son las que se enseñan y se comparan con la factura. */
  stored: { status: string; stage: string; closedAt: string | null; closedBy: number | null; spend: number | null; invoice: number | null; notes: string | null; projection: number | null; conversions: number; cpl: number | null; deviation: number | null; verdict: string | null; referenceAmount: number | null; referenceMode: string | null; targetCpl: number | null; targetKind: string | null } | null;
  forecastThis: { p10: number | null; p50: number | null; p90: number | null; note: string | null; actual: number | null; errorLine: string | null; retro: boolean } | null;
  forecastHistory: { month: string; label: string; p10: number | null; p50: number | null; p90: number | null; actual: number | null; inRange: boolean | null; errorPct: number | null; retro: boolean; line: string | null }[];
  report: { id: string | null; status: string; subject: string; body: string; edited: boolean; generatedAt: string | null; sentAt: string | null; messageStatus: string | null };
  meeting: string;
};

export async function monthView(tenantId: string, accountId: string, monthParam: string | null, now: Date = new Date()): Promise<MonthView | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const d: AccountData = await loadAccountData(tenantId, acc, now);
  const cur = monthStart(d.today);
  const month = isMonth(monthParam) && monthParam <= cur ? monthParam : prevMonth(d.today);
  const months: { value: string; label: string }[] = [];
  for (let m = cur, i = 0; i < 13; i++, m = prevMonth(m)) months.push({ value: m, label: `${monthLabel(m)}${m === cur ? ' (en curso)' : ''}` });
  if (!months.some(m=>m.value===month)) months.push({value:month,label:monthLabel(month)});
  const computed = await computeMonth(tenantId, d, month, now);
  const stored = await rs.getClose(tenantId, acc.id, month);
  const fcRows = await rs.listForecasts(tenantId, acc.id, 13);
  const fc = fcRows.find((f) => f.month === month) ?? null;
  const rep0 = await rs.getReport(tenantId, acc.id, month);
  // Si quien aprueba lo rechazó, vuelve a borrador para corregirlo y reenviarlo.
  const rep = rep0 ? await syncReportStatus(tenantId, rep0) : null;
  const retro = (f: { inputs: unknown }) => Boolean((f.inputs as Record<string, unknown>)?.retro);
  // Ficha de reunión (INF-08), con lo calculado del mes y el guion.
  const audit = await currentAudit(tenantId, acc.id);
  const items = audit ? await listItems(tenantId, audit.id) : [];
  const mal = items.filter((i) => i.status === 'mal' && !i.response).sort((a, b) => num(b.exposure)! - num(a.exposure)!).slice(0, 3);
  const live = await fs.listFindings(tenantId, { accountId: acc.id });
  const mature30 = matureRange('30', d.today);
  // R2: la caída y sus causas solo se calculan con los dos periodos leídos por completo.
  const diagCovered = coveredRange(d, mature30.from, mature30.to) && coveredRange(d, mature30.prevFrom, mature30.prevTo);
  const s30 = diagCovered ? d.daily.filter((x) => x.day >= mature30.from && x.day <= mature30.to).reduce((s, x) => s + x.conversions, 0) : null;
  const p30 = diagCovered ? d.daily.filter((x) => x.day >= mature30.prevFrom && x.day <= mature30.prevTo).reduce((s, x) => s + x.conversions, 0) : null;
  const diag: string[] = [];
  if (s30 !== null && p30 !== null && p30 >= 5 && s30 < p30 * 0.8) {
    if (live.some((f) => f.kind === 'landing_caida')) diag.push('Una página de la web a la que llevan los anuncios ha fallado: los clics llegaban y no podían ' + (acc.accountType === 'tienda' ? 'comprar.' : 'contactar.'));
    // Mejora D9: solo la rama de cero explica una caída; la inflada es lo contrario (contactos contados de más).
    if (live.some((f) => f.kind === 'medicion_rota' && !isInflatedMeasurement(f))) diag.push(acc.accountType === 'tienda' ? 'Las ventas de la web han dejado de registrarse bien: puede que haya más ventas de las que vemos.' : 'Los contactos de la web han dejado de registrarse bien: puede que haya más contactos de los que vemos.');
    const sp30 = d.daily.filter((x) => x.day >= mature30.from && x.day <= mature30.to).reduce((s, x) => s + x.cost, 0);
    const spP = d.daily.filter((x) => x.day >= mature30.prevFrom && x.day <= mature30.prevTo).reduce((s, x) => s + x.cost, 0);
    if (spP > 0 && sp30 < spP * 0.85) diag.push(`Se ha invertido menos que en los 30 días anteriores (${money(sp30, acc.currency)} frente a ${money(spP, acc.currency)}).`);
    if (computed.next.ok && Number((computed.next.inputs as Record<string, unknown>).season ?? 1) < 0.9) diag.push('Por las fechas, suele ser una época de menos demanda en este negocio.');
    if (!diag.length) diag.push(`Han bajado de ${n1(p30)} a ${n1(s30)} en 30 días sin una causa clara en la cuenta: lo estamos analizando (el diagnóstico con el porqué llega en el paso 6).`);
  }
  const name = acc.name?.replace(/^SIM · /, '') ?? 'cliente';
  const goalLine = computed.targetCpl ? `CPL ${computed.targetCpl.kind === 'acordado' ? 'máximo pactado' : computed.targetCpl.kind === 'provisional' ? 'provisional (supuesto)' : 'de su línea base (sin objetivo)'} ${money(computed.targetCpl.value, acc.currency)}${d.goal.budgetUsual ? ` · ${money(d.goal.budgetUsual, acc.currency)}/mes` : ''}` : 'sin objetivo ni línea base';
  // R2: sin datos maduros no se dan cifras; si el mes no está entero, se dice que es parcial y hasta qué día llega.
  const close = computed.close;
  let monthLine: string;
  if (close.status === 'pending') {
    monthLine = `${monthLabel(month)}: aún no hay días maduros`;
  } else if (!close.complete) {
    monthLine = `${monthLabel(month)}: cifras pendientes, cobertura incompleta del ${close.effective.from} al ${close.effective.to}`;
  } else {
    const wholeMonth = close.calendarFinished && close.monthMature && close.complete;
    const dates = `${wholeMonth ? 'datos' : 'parcial, datos'} del ${close.effective.from} al ${close.effective.to}`;
    const cplText = close.cpl !== null ? `, CPL ${money(close.cpl, acc.currency)}` : '';
    const projection = proyeccionGasto(close);
    const projectionText = close.calendarFinished ? '' : projection !== null ? ` (mes en curso; proyección ${money(projection, acc.currency)}${conDatosHasta(close.paceHasta)})` : ' (mes en curso)';
    monthLine = `${monthLabel(month)} (${dates}): ${money(close.spend, acc.currency)}, ${n1(close.conversions)} ${acc.accountType === 'tienda' ? 'ventas' : 'leads'}${cplText}${projectionText}`;
  }
  const meeting = meetingSheet({
    clientName: name,
    accountName: acc.name ?? acc.customerId,
    date: d.today,
    currency: acc.currency,
    goalLine,
    monthLine,
    happened: [...live.slice(0, 4).map((f) => f.title), ...computed.value.outside],
    did: computed.value.lines,
    worked: fcRows.filter((f) => f.scoredAt).slice(0, 1).map((f) => forecastErrorLine({ month: f.month, p10: num(f.p10), p50: num(f.p50), p90: num(f.p90), actual: num(f.actual), errorPct: num(f.errorPct), inRange: f.inRange })).filter((x): x is string => Boolean(x)),
    askedNotDone: computed.asks.pendings.filter((p) => p.dueOn && p.dueOn < d.today).map((p) => `${p.title} (pedido el ${p.askedOn}, para el ${p.dueOn})`),
    propose: [
      ...mal.map((i) => `${CONTROL_INFO[i.control as AuditControl]?.label ?? i.control}: ${i.title}`),
      ...(computed.proposal.lines.length ? [`Presupuestos de ${monthLabel(computed.proposal.month)}: ${computed.proposal.lines.map((l) => `${l.name ?? l.nativeId} ${money(l.proposed, acc.currency)}/día`).join(', ')}`] : [])
    ],
    diagnosis: diagCovered ? diag : null
  });
  return {
    accountId: acc.id,
    accountName: acc.name ?? acc.customerId,
    simulated: acc.simulated,
    hasClient: Boolean(acc.clientId),
    tipo: acc.accountType ?? null,
    currency: acc.currency,
    month,
    monthLabel: monthLabel(month),
    months,
    finished: close.calendarFinished,
    computed,
    stored: stored ? { status: stored.status, stage: stored.stage, closedAt: stored.closedAt?.toISOString() ?? null, closedBy: stored.closedBy, spend: num(stored.spend), invoice: num(stored.invoiceAmount), notes: stored.notes, projection: num(stored.projection), conversions: num(stored.conversions) ?? 0, cpl: num(stored.cpl), deviation: num(stored.deviation), verdict: stored.verdict, referenceAmount: num(stored.referenceAmount), referenceMode: stored.referenceMode, targetCpl: num(stored.targetCpl), targetKind: stored.targetKind } : null,
    forecastThis: fc ? { p10: num(fc.p10), p50: num(fc.p50), p90: num(fc.p90), note: fc.note, actual: num(fc.actual), retro: retro(fc), errorLine: forecastErrorLine({ month: fc.month, p10: num(fc.p10), p50: num(fc.p50), p90: num(fc.p90), actual: num(fc.actual), errorPct: num(fc.errorPct), inRange: fc.inRange }) } : null,
    forecastHistory: fcRows.map((f) => ({ month: f.month, label: monthLabel(f.month), p10: num(f.p10), p50: num(f.p50), p90: num(f.p90), actual: num(f.actual), inRange: f.inRange, errorPct: num(f.errorPct), retro: retro(f), line: forecastErrorLine({ month: f.month, p10: num(f.p10), p50: num(f.p50), p90: num(f.p90), actual: num(f.actual), errorPct: num(f.errorPct), inRange: f.inRange }) })),
    report: rep
      ? { id: rep.id, status: rep.status, subject: rep.subject, body: rep.body, edited: rep.edited, generatedAt: rep.generatedAt.toISOString(), sentAt: rep.sentToApprovalAt?.toISOString() ?? null, messageStatus: rep.messageStatus ?? (((rep.data ?? {}) as Record<string, unknown>).lastMessageStatus as string | undefined) ?? null }
      : { id: null, status: 'sin_guardar', subject: computed.report?.subject ?? '', body: computed.report?.body ?? '', edited: false, generatedAt: null, sentAt: null, messageStatus: null },
    meeting
  };
}

