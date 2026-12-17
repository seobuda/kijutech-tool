import 'server-only';

// ADS-17-LAB · API del laboratorio para la interfaz (servidor). Quien llama ya comprobó el permiso (las acciones de
// `lib/ads/lab/actions.ts`): aquí se comprueba que la cuenta es del tenant y se separa por cliente. Nada escribe en
// Google Ads ni llama a su API: el cuerpo de la API es una vista previa y la simulación usa datos inventados.
// Las vistas no llevan quién apuntó cada cosa (id de usuario) ni ningún dato personal; solo cifras y textos del negocio.

import { randomUUID } from 'node:crypto';
import { getAccount } from '@/lib/ads/store';
import { zonedParts } from '@/lib/ads/rules';
import type { AdsAccount } from '@/lib/db/schema';
import { AdsLabError } from '@/lib/ads/lab/errors';
import { analyzeAuctions, parseAuctionCsv, type AuctionAnalysis, type AuctionLocale, type AuctionMetric, type AuctionRow, type AuctionScope } from '@/lib/ads/lab/auctions';
import {
  alternateCalendar,
  buildLabExperiment,
  cancelLabExperiment,
  cleanText,
  evaluateLabExperiment,
  finishLabExperiment,
  labApiPayload,
  recordAlternateWeek,
  recordArms,
  simulateLabExperiment,
  startLabExperiment,
  type AlternatePlanLine,
  type LabEvaluation,
  type LabExperiment,
  type LabExperimentInput,
  type LabPayloadPreview,
  type LabSimulation
} from '@/lib/ads/lab/experiments';
import { analyzeServiceEconomics, buildServiceEconomics, type ServiceEconomicsAnalysis, type ServiceEconomicsInput, type ServiceEconomicsSet } from '@/lib/ads/lab/service-economics';
import { LAB_KINDS, labCampaigns, labClientKey, mutateLabSlot, readLabSlot } from '@/lib/ads/lab/store';

export const LAB_STORE_LIMITS = { auctionImports: 24, experiments: 100 } as const;
const UUID = /^[0-9a-f-]{36}$/i;

type AuctionImport = {
  id: string;
  importedAt: string;
  importedBy: number | null;
  label: string | null;
  scope: AuctionScope;
  locale: AuctionLocale;
  periods: string[];
  campaigns: string[];
  columns: AuctionMetric[];
  warnings: string[];
  rows: AuctionRow[];
};
type AuctionSlot = { imports: AuctionImport[] };
type ExperimentSlot = { items: LabExperiment[] };

export type LabAuctionImportView = {
  id: string;
  importedAt: string;
  label: string | null;
  scope: AuctionScope;
  locale: AuctionLocale;
  periods: string[];
  campaigns: string[];
  warnings: string[];
  rowCount: number;
  analysis: AuctionAnalysis;
};
export type LabExperimentView = Omit<LabExperiment, 'createdBy'> & { evaluationNow: LabEvaluation; calendar: AlternatePlanLine[]; campaignNames: string[] };
export type LabServicesView = { set: Omit<ServiceEconomicsSet, 'updatedBy'> | null; analysis: ServiceEconomicsAnalysis | null };
export type LabView = {
  accountId: string;
  simulated: boolean;
  currency: string | null;
  today: string;
  auctions: { latest: LabAuctionImportView | null; history: { id: string; importedAt: string; label: string | null; scope: AuctionScope; rowCount: number }[]; keep: number };
  experiments: LabExperimentView[];
  services: LabServicesView;
  campaigns: { nativeId: string; name: string | null }[];
};

// --- Ayudantes ----------------------------------------------------------------------------------------------------------

async function accountFor(tenantId: string, accountId: string): Promise<AdsAccount> {
  if (!UUID.test(String(accountId ?? ''))) throw new AdsLabError('Cuenta no válida.');
  const a = await getAccount(tenantId, accountId);
  if (!a) throw new AdsLabError('Esa cuenta no existe.');
  return a;
}
const todayOf = (acc: AdsAccount, now: Date) => zonedParts(now, acc.timeZone || 'Europe/Madrid').date;

function auctionView(imp: AuctionImport, previous: AuctionImport | null, campaign: string | null = null): LabAuctionImportView {
  return {
    id: imp.id,
    importedAt: imp.importedAt,
    label: imp.label,
    scope: imp.scope,
    locale: imp.locale,
    periods: imp.periods,
    campaigns: imp.campaigns,
    warnings: imp.warnings,
    rowCount: imp.rows.length,
    analysis: analyzeAuctions(imp.rows, { scope: imp.scope, campaign, periods: imp.periods, previous: previous?.rows ?? null })
  };
}
const previousOf = (imports: AuctionImport[], idx: number) => imports.slice(idx + 1).find((x) => x.scope === imports[idx].scope) ?? null;

function experimentView(e: LabExperiment, today: string, names: Map<string, { name: string | null }>): LabExperimentView {
  const { createdBy: _omit, ...rest } = e;
  void _omit;
  return {
    ...rest,
    evaluationNow: e.status === 'terminado' && e.evaluation ? e.evaluation : evaluateLabExperiment(e, today),
    calendar: alternateCalendar(e, today),
    campaignNames: e.campaignIds.map((id) => names.get(id)?.name ?? id)
  };
}

function servicesView(set: ServiceEconomicsSet | null, names: Map<string, { name: string | null }>): LabServicesView {
  if (!set) return { set: null, analysis: null };
  const { updatedBy: _omit, ...rest } = set;
  void _omit;
  const campaignNames = new Map([...names].map(([id, c]) => [id, c.name ?? id]));
  return { set: rest, analysis: analyzeServiceEconomics(set, { campaignNames }) };
}

// --- Lectura ------------------------------------------------------------------------------------------------------------

/** Todo el laboratorio de una cuenta, para pintar la pantalla (lectura; permiso «view»). */
export async function labView(tenantId: string, accountId: string, now = new Date()): Promise<LabView> {
  const acc = await accountFor(tenantId, accountId);
  const key = labClientKey(acc.clientId);
  const today = todayOf(acc, now);
  const [auctions, experiments, services, campaigns] = await Promise.all([
    readLabSlot<AuctionSlot>(tenantId, acc.id, LAB_KINDS.auctions, key),
    readLabSlot<ExperimentSlot>(tenantId, acc.id, LAB_KINDS.experiments, key),
    readLabSlot<ServiceEconomicsSet>(tenantId, acc.id, LAB_KINDS.services, key),
    labCampaigns(tenantId, acc.id)
  ]);
  const imports = auctions?.imports ?? [];
  return {
    accountId: acc.id,
    simulated: acc.simulated,
    currency: acc.currency,
    today,
    auctions: {
      latest: imports.length ? auctionView(imports[0], previousOf(imports, 0)) : null,
      history: imports.map((i) => ({ id: i.id, importedAt: i.importedAt, label: i.label, scope: i.scope, rowCount: i.rows.length })),
      keep: LAB_STORE_LIMITS.auctionImports
    },
    experiments: (experiments?.items ?? []).map((e) => experimentView(e, today, campaigns)),
    services: servicesView(services, campaigns),
    campaigns: [...campaigns.values()].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'es'))
  };
}

/** Una importación concreta, opcionalmente filtrada por campaña. */
export async function labAuctionImport(tenantId: string, accountId: string, importId: string, campaign: string | null = null): Promise<LabAuctionImportView> {
  const acc = await accountFor(tenantId, accountId);
  const slot = await readLabSlot<AuctionSlot>(tenantId, acc.id, LAB_KINDS.auctions, labClientKey(acc.clientId));
  const imports = slot?.imports ?? [];
  const idx = imports.findIndex((i) => i.id === importId);
  if (idx === -1) throw new AdsLabError('Esa importación no existe.');
  const c = campaign ? cleanText(campaign, 120) : null;
  if (c && !imports[idx].campaigns.includes(c)) throw new AdsLabError('Esa campaña no está en el informe.');
  return auctionView(imports[idx], previousOf(imports, idx), c);
}

// --- T19 informe de subastas --------------------------------------------------------------------------------------------

/** Lee el CSV pegado o subido, lo analiza y lo guarda (las últimas 24 importaciones por cuenta y cliente). */
export async function importAuctionReport(tenantId: string, userId: number | null, accountId: string, input: { text?: unknown; scope?: unknown; label?: unknown }, now = new Date()): Promise<LabAuctionImportView> {
  const acc = await accountFor(tenantId, accountId);
  if (typeof input?.text !== 'string') throw new AdsLabError('Pega o sube el CSV del informe de subastas.');
  const scope: AuctionScope = input.scope === 'marca' ? 'marca' : 'general';
  const parsed = parseAuctionCsv(input.text);
  if (!parsed.ok) throw new AdsLabError(parsed.error);
  const imp: AuctionImport = {
    id: randomUUID(),
    importedAt: now.toISOString(),
    importedBy: userId,
    label: cleanText(input.label, 80) || null,
    scope,
    locale: parsed.locale,
    periods: parsed.periods,
    campaigns: parsed.campaigns,
    columns: parsed.columns,
    warnings: parsed.warnings,
    rows: parsed.rows
  };
  return mutateLabSlot<AuctionSlot, LabAuctionImportView>(tenantId, acc.id, LAB_KINDS.auctions, labClientKey(acc.clientId), (cur) => {
    const imports = [imp, ...(cur?.imports ?? [])].slice(0, LAB_STORE_LIMITS.auctionImports);
    return { next: { imports }, result: auctionView(imp, previousOf(imports, 0)) };
  });
}

// --- T42, T48, T50 experimentos -------------------------------------------------------------------------------------------

async function changeExperiment(tenantId: string, accountId: string, experimentId: string, fn: (e: LabExperiment, today: string, nowIso: string) => LabExperiment, now: Date): Promise<LabExperimentView> {
  const acc = await accountFor(tenantId, accountId);
  if (!UUID.test(String(experimentId ?? ''))) throw new AdsLabError('Experimento no válido.');
  const today = todayOf(acc, now);
  const names = await labCampaigns(tenantId, acc.id);
  return mutateLabSlot<ExperimentSlot, LabExperimentView>(tenantId, acc.id, LAB_KINDS.experiments, labClientKey(acc.clientId), (cur) => {
    const items = cur?.items ?? [];
    const idx = items.findIndex((e) => e.id === experimentId);
    if (idx === -1) throw new AdsLabError('Ese experimento no existe.');
    const changed = fn(items[idx], today, now.toISOString());
    const next = items.map((e, i) => (i === idx ? changed : e));
    return { next: { items: next }, result: experimentView(changed, today, names) };
  });
}

export async function createLabExperimentFor(tenantId: string, userId: number | null, accountId: string, input: LabExperimentInput, now = new Date()): Promise<LabExperimentView> {
  const acc = await accountFor(tenantId, accountId);
  const today = todayOf(acc, now);
  const campaigns = await labCampaigns(tenantId, acc.id);
  const exp = buildLabExperiment(input, { id: randomUUID(), today, nowIso: now.toISOString(), userId, campaigns });
  return mutateLabSlot<ExperimentSlot, LabExperimentView>(tenantId, acc.id, LAB_KINDS.experiments, labClientKey(acc.clientId), (cur) => {
    const items = cur?.items ?? [];
    if (items.length >= LAB_STORE_LIMITS.experiments) throw new AdsLabError(`Esta cuenta ya tiene ${LAB_STORE_LIMITS.experiments} experimentos guardados.`);
    return { next: { items: [exp, ...items] }, result: experimentView(exp, today, campaigns) };
  });
}

/** Edita un borrador (una vez empezado, el diseño y el horizonte no se tocan: solo se cancela). */
export async function updateLabExperimentDraft(tenantId: string, accountId: string, experimentId: string, input: LabExperimentInput, now = new Date()): Promise<LabExperimentView> {
  const acc = await accountFor(tenantId, accountId);
  const campaigns = await labCampaigns(tenantId, acc.id);
  return changeExperiment(
    tenantId,
    acc.id,
    experimentId,
    (e, today, nowIso) => {
      if (e.status !== 'borrador') throw new AdsLabError('Solo se edita un borrador: una prueba empezada no cambia su diseño.');
      return buildLabExperiment(input, { id: e.id, today, nowIso, userId: e.createdBy, campaigns, prev: e });
    },
    now
  );
}

export const startLabExperimentFor = (tenantId: string, accountId: string, experimentId: string, now = new Date()) => changeExperiment(tenantId, accountId, experimentId, (e, today, nowIso) => startLabExperiment(e, today, nowIso), now);

export const recordLabWeekFor = (tenantId: string, accountId: string, experimentId: string, input: Parameters<typeof recordAlternateWeek>[1], now = new Date()) =>
  changeExperiment(tenantId, accountId, experimentId, (e, today, nowIso) => recordAlternateWeek(e, input, today, nowIso), now);

export const recordLabArmsFor = (tenantId: string, accountId: string, experimentId: string, input: Parameters<typeof recordArms>[1], now = new Date()) =>
  changeExperiment(tenantId, accountId, experimentId, (e, today, nowIso) => recordArms(e, input, today, nowIso), now);

export const finishLabExperimentFor = (tenantId: string, accountId: string, experimentId: string, now = new Date()) => changeExperiment(tenantId, accountId, experimentId, (e, today, nowIso) => finishLabExperiment(e, today, nowIso), now);

export const cancelLabExperimentFor = (tenantId: string, accountId: string, experimentId: string, reason: unknown, now = new Date()) =>
  changeExperiment(tenantId, accountId, experimentId, (e, _today, nowIso) => cancelLabExperiment(e, reason, nowIso), now);

async function experimentOf(tenantId: string, accountId: string, experimentId: string): Promise<{ acc: AdsAccount; exp: LabExperiment }> {
  const acc = await accountFor(tenantId, accountId);
  if (!UUID.test(String(experimentId ?? ''))) throw new AdsLabError('Experimento no válido.');
  const slot = await readLabSlot<ExperimentSlot>(tenantId, acc.id, LAB_KINDS.experiments, labClientKey(acc.clientId));
  const exp = slot?.items.find((e) => e.id === experimentId);
  if (!exp) throw new AdsLabError('Ese experimento no existe.');
  return { acc, exp };
}

/** Simulación con datos inventados (no guarda nada). */
export async function simulateLabExperimentFor(tenantId: string, accountId: string, experimentId: string, opts: { runs?: unknown; effectPct?: unknown } = {}): Promise<LabSimulation> {
  const { exp } = await experimentOf(tenantId, accountId, experimentId);
  const runs = typeof opts.runs === 'number' && Number.isFinite(opts.runs) ? opts.runs : undefined;
  const eff = typeof opts.effectPct === 'number' && Number.isFinite(opts.effectPct) && Math.abs(opts.effectPct) <= 100 ? opts.effectPct / 100 : undefined;
  return simulateLabExperiment(exp, { runs, effect: eff });
}

/** Vista previa del cuerpo de la API para montar la prueba en Google Ads (anuncios y nativos). Nunca se envía. */
export async function labPayloadFor(tenantId: string, accountId: string, experimentId: string): Promise<LabPayloadPreview | null> {
  const { acc, exp } = await experimentOf(tenantId, accountId, experimentId);
  return labApiPayload(exp, acc.customerId);
}

// --- T26 rentabilidad por servicio ----------------------------------------------------------------------------------------

/** Guarda la tabla completa de servicios (sustituye a la anterior del mismo cliente). */
export async function saveServiceEconomicsFor(tenantId: string, userId: number | null, accountId: string, input: ServiceEconomicsInput, now = new Date()): Promise<LabServicesView> {
  const acc = await accountFor(tenantId, accountId);
  const campaigns = await labCampaigns(tenantId, acc.id);
  const set = buildServiceEconomics(input, { nowIso: now.toISOString(), userId, campaigns: new Set(campaigns.keys()) });
  return mutateLabSlot<ServiceEconomicsSet, LabServicesView>(tenantId, acc.id, LAB_KINDS.services, labClientKey(acc.clientId), () => ({ next: set, result: servicesView(set, campaigns) }));
}
