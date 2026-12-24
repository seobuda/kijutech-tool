import 'server-only';

// Módulo Google Ads · auditoría de higiene de entrada y su vigilancia (paso 3; diseño §13). SOLO LECTURA de Google Ads.
//
//  1. Datos: cada grupo (§13.3) se pide aparte, con su error aislado, cuando le toca por edad (1 o 7 días). El cupo
//     agotado para la descarga sin contarlo como fallo.
//  2. Controles: reglas puras de audit-rules.ts sobre lo del paso 1, los grupos y la ficha del cliente (o la simulada).
//  3. Primera vez (con estructura y métricas descargadas): auditoría de entrada con su fecha y sus controles. Después:
//     vigilancia diaria de esos controles (corregido / reapareció, con el cambio ajeno que lo explica). «Repetir» crea
//     otra auditoría y deja la anterior como sustituida.
// Nada de esto crea hallazgos visibles: la auditoría vive en el guion de revisión de la cuenta (paso 4 del guion).
import { AdsApiError, runQuery, type AdsConnection } from '@/lib/ads/client';
import { connectionFor } from '@/lib/ads/settings';
import { thresholdsOf } from '@/lib/ads/findings';
import { latestGoal } from '@/lib/ads/findings-store';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { SIM_FICHAS, simSitelinkStatus } from '@/lib/ads/sim';
import { safeFetcher } from '@/lib/core/crawler';
import { normalizeUrl } from '@/lib/core/crawl-extract';
import { convertingTerms, termAccount } from '@/lib/ads/term-store';
import { parseKeywords, TQ } from '@/lib/ads/term-queries';
import * as store from '@/lib/ads/store';
import * as aud from '@/lib/ads/audit-store';
import { AQ, NEG_LIST_CHUNK, NEG_LIST_ROWS, parseAdTypes, parseAuditCampaigns, parseAutomation, parseCallAssets, parseCampaignNegatives, parseExclusions, parseGeoNames, parseGeoTargets, parseMigrations, parseNegativeListItems, parseNegativeListLinks, parseNetworks, parseOptimizationScore, parseRecommendations, parseRecSubscriptions, parseSearchTerms, parseSitelinks, parseUserLocation, type SitelinkRow } from '@/lib/ads/audit-queries';
import { AUDIT_DATA_KINDS, auditSummary, dataDue, regressionCause, runAuditControls, sitelinkStep, vigilanceStep, type AuditData, type AuditDataKind, type AuditInput, type AuditResult, type DataSlot, type Ficha, type SitelinkCheck } from '@/lib/ads/audit-rules';
import { CONTROL_INFO, FICHA_FACT_LABEL, FICHA_FACTS, type AuditControl, type AuditResponse, type FichaFact } from '@/lib/ads/audit-labels';
import { AUDIT_RESPONSES, AUDIT_RESPONSE_NEEDS_REASON } from '@/lib/ads/audit-labels';
import { reportError } from '@/lib/core/errors';
import type { AdsAccount, AdsAuditItemRow } from '@/lib/db/schema';

const DEFAULT_TZ = 'Europe/Madrid';

export class AdsAuditError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsAuditError';
  }
}

// --- 1. Datos -----------------------------------------------------------------------------------------------------------

type Run = (q: Parameters<typeof runQuery>[2]) => Promise<Record<string, unknown>[]>;
/** Lote 6C: lo que necesitan los grupos que no son solo consultas (lo guardado la vez anterior y cómo pedir una página). */
type FetchCtx = { prev: unknown; fetchUrl: (url: string) => Promise<{ status: number; error?: string | null }>; now: Date };
/** Qué consultas lleva cada grupo y cómo se traduce. `period`: los 30 días cerrados. */
const FETCHERS: Record<AuditDataKind, (run: Run, period: { from: string; to: string }, x: FetchCtx) => Promise<AuditData[AuditDataKind]>> = {
  campanas: async (run) => parseAuditCampaigns(await run(AQ.campaigns())),
  automatizacion: async (run) => parseAutomation(await run(AQ.automation())),
  migraciones: async (run) => parseMigrations(await run(AQ.migrations())),
  tipos_anuncio: async (run) => parseAdTypes(await run(AQ.adTypes())),
  suscripciones: async (run) => parseRecSubscriptions(await run(AQ.recSubscriptions())),
  exclusiones: async (run) => parseExclusions(await run(AQ.exclusions())),
  llamadas: async (run) => parseCallAssets(await run(AQ.callAssetsCampaign()), await run(AQ.callAssetsCustomer())),
  redes: async (run, p) => parseNetworks(await run(AQ.networks(p.from, p.to))),
  ubicacion_usuario: async (run, p) => parseUserLocation(await run(AQ.userLocation(p.from, p.to))),
  objetivos_geo: async (run) => {
    const targets = parseGeoTargets(await run(AQ.geoTargets()));
    const ids = [...new Set(targets.map((t) => t.geoId).filter((x): x is string => Boolean(x)))];
    const names = ids.length ? parseGeoNames(await run(AQ.geoNames(ids))) : [];
    return { targets, names };
  },
  terminos: async (run, p) => parseSearchTerms(await run(AQ.searchTerms(p.from, p.to))),
  recomendaciones: async (run) => ({ list: parseRecommendations(await run(AQ.recommendations())), score: parseOptimizationScore(await run(AQ.optimizationScore())) }),
  // Lote 6C (G6): negativas de campaña y de listas, y las palabras clave activas (la misma consulta que el lote de términos).
  negativas: async (run) => {
    const links = parseNegativeListLinks(await run(AQ.negativeListLinks()));
    const names = new Map(links.map((l) => [l.listId, l.listName]));
    const ids = [...names.keys()];
    const listItems: ReturnType<typeof parseNegativeListItems> = [];
    for (let i = 0; i < ids.length; i += NEG_LIST_CHUNK) {
      const rows = await run(AQ.negativeListItems(ids.slice(i, i + NEG_LIST_CHUNK)));
      // Revisor: un trozo lleno puede haberse cortado; mejor «sin comprobar» que un «bien» falso.
      if (rows.length >= NEG_LIST_ROWS) throw new AdsAuditError('Las listas de negativas tienen más filas de las que se pueden leer de una vez: no se comprueban.');
      listItems.push(...parseNegativeListItems(rows, names).filter((n) => n.listId && names.has(n.listId)));
    }
    // Lote final (Fable N2): una lista enlazada sin ninguna negativa puede ser de la MCC (la cuenta cliente ve el enlace pero
    // quizá no sus negativas): se apunta para que el control no diga «bien» sin haberla visto.
    const emptyLists = ids.filter((id) => !listItems.some((n) => n.listId === id)).map((id) => names.get(id) ?? id);
    return { negatives: [...parseCampaignNegatives(await run(AQ.negativesCampaign())), ...listItems], links, keywords: parseKeywords(await run(TQ.keywords())), emptyLists };
  },
  // Lote 6C (G6): enlaces de sitio activos y una petición GET a cada página (como un visitante), con lo de la vez anterior.
  enlaces_sitio: async (run, _p, x) => {
    const links = parseSitelinks(await run(AQ.sitelinksCampaign()), await run(AQ.sitelinksCustomer()));
    const prev = ((x.prev as { checks?: SitelinkCheck[] } | null)?.checks ?? []) as SitelinkCheck[];
    return { links, ...(await checkSitelinks(links, prev, x.fetchUrl, x.now)) };
  }
};

/** Páginas de enlaces de sitio que se piden en cada pasada (lo que no cabe, en la siguiente: primero lo nunca visto y lo que falló). */
export const SITELINK_PER_PASS = 15;
export const SITELINK_BUDGET_MS = 90_000;

/** Comprueba las páginas de los enlaces de sitio (de 5 en 5). Arrastra el estado anterior de las que no tocan hoy. */
export async function checkSitelinks(links: SitelinkRow[], prev: SitelinkCheck[], fetchUrl: FetchCtx['fetchUrl'], now: Date): Promise<{ checks: SitelinkCheck[]; capped: number }> {
  const before = new Map(prev.map((c) => [c.url, c]));
  const urls = [...new Set(links.map((l) => l.url))];
  const order = [...urls].sort((a, b) => {
    const x = before.get(a);
    const y = before.get(b);
    const rank = (c: SitelinkCheck | undefined) => (!c ? 0 : c.verdict === 'caida' ? 1 : 2);
    return rank(x) - rank(y) || (x?.checkedAt ?? '').localeCompare(y?.checkedAt ?? '');
  });
  const today = order.slice(0, SITELINK_PER_PASS);
  const out = new Map<string, SitelinkCheck>();
  // Revisor: plazo global (lo que no dé tiempo queda como estaba y se mira en la próxima pasada).
  const deadline = Date.now() + SITELINK_BUDGET_MS;
  for (let i = 0; i < today.length; i += 5) {
    if (Date.now() > deadline) break;
    const part = today.slice(i, i + 5);
    const res = await Promise.all(part.map((u) => fetchUrl(u).catch((e) => ({ status: 0, error: e instanceof Error ? e.message : 'error de red' }))));
    part.forEach((u, k) => out.set(u, sitelinkStep(before.get(u), u, res[k], now)));
  }
  for (const u of urls) if (!out.has(u) && before.has(u)) out.set(u, before.get(u)!);
  return { checks: [...out.values()], capped: urls.filter((u) => !out.has(u) || out.get(u) === before.get(u)).length };
}

/** GET a una página siguiendo hasta 3 redirecciones (cada salto pasa otra vez por el filtro de direcciones públicas). */
async function fetchFollowing(url: string): Promise<{ status: number; error?: string | null }> {
  let current = url;
  let r = await safeFetcher(current);
  for (let hop = 0; hop < 3 && r.status >= 300 && r.status < 400 && r.location; hop++) {
    const next = normalizeUrl(r.location, current);
    if (!next) break;
    current = next;
    r = await safeFetcher(current);
  }
  return { status: r.status, error: r.error ?? null };
}

/** Pide los grupos que tocan. Un error de consulta solo marca su grupo; el cupo agotado para todo lo que queda. */
export async function refreshAuditData(tenantId: string, acc: AdsAccount, conn: AdsConnection, ctx: { now?: Date; signal?: AbortSignal; all?: boolean } = {}): Promise<{ fetched: string[]; failed: string[]; skipped: string | null }> {
  const now = ctx.now ?? new Date();
  const today = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
  const period = { from: addDays(today, -30), to: addDays(today, -1) };
  const last = new Map((await aud.auditDataRows(tenantId, acc.id)).map((r) => [r.kind, r]));
  // Lote 3A: «Repetir» (todo de nuevo) es aplazable: clase de cupo «fondo»; la vigilancia diaria, «diaria».
  const run: Run = (q) => runQuery(conn, acc.customerId, q, { now, signal: ctx.signal, ...(ctx.all ? { cls: 'fondo' as const } : {}) });
  const fetched: string[] = [];
  const failed: string[] = [];
  // Lote 6C: las cuentas simuladas NUNCA salen a internet (sus páginas responden desde el simulador).
  const fetchUrl: FetchCtx['fetchUrl'] = acc.simulated ? async (u) => ({ status: simSitelinkStatus(u) }) : fetchFollowing;
  for (const kind of Object.keys(AUDIT_DATA_KINDS) as AuditDataKind[]) {
    const l = last.get(kind);
    if (!ctx.all && !dataDue(kind, l ? { ok: l.ok, syncedAt: l.syncedAt } : null, now)) continue;
    try {
      const data = await FETCHERS[kind](run, period, { prev: l?.ok ? l.data : null, fetchUrl, now });
      await aud.saveAuditData(tenantId, acc.id, kind, { ok: true, from: period.from, to: period.to, data }, now);
      fetched.push(kind);
    } catch (e) {
      if (e instanceof AdsApiError && (e.code === 'cupo_dia' || e.code === 'cupo_propio')) return { fetched, failed, skipped: e.message };
      if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: 'auditoria', tenantId, message: `Google Ads: error interno al pedir «${kind}» de la auditoría`, error: e, severity: 'error' });
      // El error de Google se guarda literal (sin secretos) para que el control diga por qué no se comprobó.
      await aud.saveAuditData(tenantId, acc.id, kind, { ok: false, error: e instanceof AdsApiError ? e.message : 'Error interno (detalle en el registro de errores).' }, now);
      failed.push(kind);
    }
  }
  return { fetched, failed, skipped: null };
}

// --- 2. Foto de la cuenta y ficha ----------------------------------------------------------------------------------------

/** Ficha del cliente (o la simulada). Sin cliente vinculado: null (los controles que la necesitan dicen «sin comprobar»). */
export async function fichaFor(tenantId: string, acc: AdsAccount, now: Date): Promise<Ficha | null> {
  if (acc.simulated) {
    const s = SIM_FICHAS[acc.customerId];
    if (!s) return null;
    const confirmed: Ficha['confirmed'] = {};
    for (const f of FICHA_FACTS) {
      const d = s.confirmedDaysAgo[f];
      confirmed[f] = d === undefined ? null : new Date(now.getTime() - d * 86_400_000);
    }
    return { source: 'simulada', clientName: acc.name ?? acc.customerId, brands: s.brands, competitors: s.competitors, zoneText: s.zoneText, phones: s.phones, hours: s.hours, sector: s.sector, local: true, services: s.services, confirmed };
  }
  if (!acc.clientId) return null;
  const c = await aud.loadClientFicha(tenantId, acc.clientId);
  if (!c) return null;
  const zoneParts = [c.area, ...c.locations.flatMap((l) => [l.city, l.region])].filter((x): x is string => Boolean(x && x.trim()));
  const confirmed: Ficha['confirmed'] = {};
  for (const f of FICHA_FACTS) confirmed[f] = c.facts.get(f)?.confirmedAt ?? null;
  return {
    source: 'ficha',
    clientName: c.name,
    brands: [c.name, ...c.aliases].filter(Boolean),
    competitors: c.competitors.flatMap((x) => [x.name, ...(x.domain ? [x.domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[./]/)[0]] : [])]).filter(Boolean),
    zoneText: [...new Set(zoneParts)].join(', '),
    phones: [...new Set(c.locations.map((l) => l.phone).filter((x): x is string => Boolean(x)))],
    hours: c.locations.map((l) => l.hours).find((h) => h && h.trim()) ?? null,
    sector: c.sector ?? c.businessType,
    local: c.locations.length > 0 || Boolean(c.area),
    services: c.offerings,
    confirmed
  };
}

/** Lo que dice la ficha de cada dato, en texto (para la pantalla y para guardar lo confirmado). */
export function fichaValue(f: Ficha, fact: FichaFact): string {
  switch (fact) {
    case 'marca':
      return f.brands.join(', ');
    case 'zona':
      return f.zoneText;
    case 'telefono':
      return f.phones.join(', ');
    case 'horario':
      return f.hours ?? '';
    case 'competidores':
      return f.competitors.join(', ');
    case 'sector':
      return f.sector ?? '';
    case 'servicios':
      return f.services ?? '';
  }
}

export async function buildAuditInput(tenantId: string, acc: AdsAccount, now: Date): Promise<AuditInput> {
  const tz = acc.timeZone || DEFAULT_TZ;
  const today = zonedParts(now, tz).date;
  const base = await aud.loadAuditBase(tenantId, acc.id, addDays(today, -125), new Date(now.getTime() - 35 * 86_400_000));
  const data: AuditInput['data'] = {};
  for (const r of await aud.auditDataRows(tenantId, acc.id)) {
    if (!(r.kind in AUDIT_DATA_KINDS)) continue;
    (data as Record<string, DataSlot<AuditDataKind>>)[r.kind] = { ok: r.ok, error: r.error, syncedAt: r.syncedAt, from: r.dataFrom, to: r.dataTo, rows: (r.data ?? null) as AuditData[AuditDataKind] | null };
  }
  const settings = await store.getSettingsRow(tenantId);
  // D13 (lote 5B): el CPL máximo del objetivo, para no llamar «mal» a unos euros de socios de búsqueda.
  const goal = acc.clientId ? await latestGoal(tenantId, acc.clientId).catch(() => null) : null;
  const cplMax = goal?.cplMax ? Number(goal.cplMax) : null;
  // Lote 6C (G6): términos que convirtieron en 90 días (lo guardado del lote de términos); sin términos descargados, null.
  const termSt = await termAccount(tenantId, acc.id).catch(() => null);
  const converting = termSt?.lastOkAt ? await convertingTerms(tenantId, acc.id, addDays(today, -90)).catch(() => null) : null;
  return { accountId: acc.id, name: acc.name ?? acc.customerId, currency: acc.currency, accountType: acc.accountType ?? null, today, now, autoTagging: acc.autoTagging, ...base, data, ficha: await fichaFor(tenantId, acc, now), t: thresholdsOf(settings), cplMax, convertingTerms: converting };
}

// --- 3. Auditoría de entrada y vigilancia --------------------------------------------------------------------------------

const evidenceOf = (r: AuditResult, extra: Record<string, unknown> = {}) => ({ lines: r.lines, todo: r.todo, reason: r.reason, data: r.data, campaignNativeIds: r.campaignNativeIds, ...extra });

export type AuditRunSummary = { accountId: string; mode: 'entrada' | 'vigilancia'; auditId: string; fetched: string[]; failed: string[]; summary: ReturnType<typeof auditSummary>; fixed: string[]; regressed: string[] };

/**
 * Audita una cuenta: refresca los datos que tocan y crea la auditoría de entrada (si no hay, o si `fresh`) o actualiza la
 * vigilancia de la vigente. Sin estructura ni métricas descargadas no se audita todavía (no se afirmaría nada).
 */
export async function runAudit(tenantId: string, accountId: string, opts: { now?: Date; fresh?: boolean; userId?: number | null; signal?: AbortSignal } = {}): Promise<AuditRunSummary | { skipped: string }> {
  const now = opts.now ?? new Date();
  const { conn, reason, row } = await connectionFor(tenantId);
  if (!conn) return { skipped: reason ?? 'Google Ads no está configurado' };
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) return { skipped: 'esa cuenta ya no existe' };
  if (acc.simulated !== (row?.authMode === 'sim')) return { skipped: 'cuenta de otro modo (simulado o real)' };
  if (!acc.tracked) return { skipped: 'la cuenta no se sigue' };
  const structure = await store.getSyncState(tenantId, acc.id, 'estructura');
  const metrics = await store.getSyncState(tenantId, acc.id, 'metricas');
  if (!structure?.lastOkAt || !metrics?.lastOkAt) return { skipped: 'esperando la primera descarga de estructura y métricas' };

  const pulled = await refreshAuditData(tenantId, acc, conn, { now, signal: opts.signal, all: opts.fresh });
  if (pulled.skipped && !pulled.fetched.length) {
    // Cupo agotado antes de pedir nada: si ya hay datos guardados, se sigue con ellos (dirán su edad); si no, se espera.
    const have = await aud.auditDataRows(tenantId, acc.id);
    if (!have.length) return { skipped: pulled.skipped };
  }
  const input = await buildAuditInput(tenantId, acc, now);
  const results = runAuditControls(input);
  const current = opts.fresh ? null : await aud.currentAudit(tenantId, acc.id);
  const itemOf = (r: AuditResult) => ({
    tenantId,
    accountId: acc.id,
    control: r.control,
    tanda: CONTROL_INFO[r.control].tanda,
    risk: CONTROL_INFO[r.control].risk,
    initialStatus: r.status,
    status: r.status,
    needsConfirmation: r.needsConfirmation,
    title: r.title.slice(0, 300),
    evidence: evidenceOf(r),
    exposure: r.exposure === null ? null : r.exposure.toFixed(2),
    currency: acc.currency,
    prediction: r.prediction,
    checkedAt: now
  });

  if (!current) {
    const baseline = results.find((r) => r.control === 'linea_base');
    const id = await aud.createAudit(
      { tenantId, accountId: acc.id, kind: 'entrada', createdAt: now, createdBy: opts.userId ?? null, dataThrough: addDays(input.today, -1), baseline: baseline?.status === 'bien' ? baseline.data : {}, summary: auditSummary(results) },
      results.map(itemOf),
      now
    );
    return { accountId: acc.id, mode: 'entrada', auditId: id, fetched: pulled.fetched, failed: pulled.failed, summary: auditSummary(results), fixed: [], regressed: [] };
  }

  // Vigilancia (EST-06): solo la parte viva; el resultado de entrada (`initial_status`) no se toca nunca.
  let items = new Map((await aud.listItems(tenantId, current.id)).map((i) => [i.control, i]));
  // Lote 6C: un control nuevo (posterior a esta auditoría) entra con su primer resultado como «de entrada».
  const missing = results.filter((r) => !items.has(r.control));
  if (missing.length) {
    await aud.addItems(current.id, missing.map(itemOf));
    items = new Map((await aud.listItems(tenantId, current.id)).map((i) => [i.control, i]));
  }
  const fixed: string[] = [];
  const regressed: string[] = [];
  for (const r of results) {
    const it = items.get(r.control);
    if (!it) continue;
    const step = vigilanceStep({ status: it.status as AuditResult['status'], fixedAt: it.fixedAt, regressedAt: it.regressedAt, regressionCount: it.regressionCount }, r.status, now);
    if (r.status === 'no_comprobado') {
      // Sin dato: no se acusa ni se absuelve; solo se apunta por qué y desde cuándo (como «sin comprobar desde…»).
      const ev = (it.evidence ?? {}) as Record<string, unknown>;
      await aud.updateItem(tenantId, it.id, { evidence: { ...ev, uncheckedReason: r.reason, uncheckedSince: (ev.uncheckedSince as string | undefined) ?? now.toISOString() } });
      continue;
    }
    let cause: { actor: string; text: string } | null = null;
    if (step.regressed) {
      // Desde la última vez que se vio bien (o 30 días como mucho: es lo que guarda el historial de Google).
      const since = new Date(Math.max(it.checkedAt.getTime() - 86_400_000, now.getTime() - 30 * 86_400_000));
      cause = regressionCause(r.campaignNativeIds, input.changes, since);
      regressed.push(r.control);
    }
    if (step.fixed) fixed.push(r.control);
    await aud.updateItem(tenantId, it.id, {
      status: step.status,
      needsConfirmation: r.needsConfirmation,
      title: r.title.slice(0, 300),
      evidence: evidenceOf(r, step.regressed ? { regressionActor: cause?.actor ?? null } : { regressionActor: ((it.evidence ?? {}) as { regressionActor?: string | null }).regressionActor ?? null }),
      exposure: r.exposure === null ? null : r.exposure.toFixed(2),
      prediction: r.prediction ?? it.prediction,
      checkedAt: now,
      fixedAt: step.fixedAt,
      regressedAt: step.regressedAt,
      regressionCount: step.regressionCount,
      ...(step.regressed ? { regressionCause: cause ? cause.text : 'Sin cambio ajeno que lo explique: revisarlo en la revisión de cuenta.' } : {}),
      // Al corregirse, una respuesta «más tarde» deja de tener sentido; «hecho» queda como registro.
      ...(step.fixed && it.response === 'mas_tarde' ? { response: null } : {})
    });
  }
  const all = await aud.listItems(tenantId, current.id);
  const summary = auditSummary(all.map((i) => ({ control: i.control, status: i.status as AuditResult['status'], needsConfirmation: i.needsConfirmation })));
  // La línea base se congela la primera vez que se puede (si la auditoría se creó antes de terminar el histórico); después
  // ya no cambia.
  const base = results.find((r) => r.control === 'linea_base');
  const frozen = current.baseline && Object.keys(current.baseline).length > 0;
  await aud.updateAudit(tenantId, current.id, { summary: { ...summary, lastVigilanceAt: now.toISOString() }, ...(!frozen && base?.status === 'bien' ? { baseline: base.data } : {}) });
  return { accountId: acc.id, mode: 'vigilancia', auditId: current.id, fetched: pulled.fetched, failed: pulled.failed, summary, fixed, regressed };
}

/** Todas las cuentas seguidas del modo actual (pruebas y verificación; lo normal va por la cola). */
export async function runAuditAll(tenantId: string, opts: { now?: Date; fresh?: boolean } = {}): Promise<(AuditRunSummary | { skipped: string })[]> {
  const row = await store.getSettingsRow(tenantId);
  if (!row || row.authMode === 'none') return [];
  const out: (AuditRunSummary | { skipped: string })[] = [];
  for (const a of await store.listAccounts(tenantId, { trackedOnly: true, simulated: row.authMode === 'sim' })) out.push(await runAudit(tenantId, a.id, opts));
  return out;
}

// --- Lo que decide el gestor -------------------------------------------------------------------------------------------

type Who = { id: number; name: string | null; email: string };

/** Respuesta a un control. «Hecho» en un R2/R3 deja aprobada su predicción (APR-01); los descartes piden motivo. */
export async function respondToAuditItem(tenantId: string, user: Who, itemId: string, response: string, reason: string | null, now: Date = new Date()): Promise<{ message: string }> {
  if (!(AUDIT_RESPONSES as readonly string[]).includes(response)) throw new AdsAuditError('Esa respuesta no existe.');
  const it = await aud.getItem(tenantId, itemId);
  if (!it) throw new AdsAuditError('Ese control ya no existe.');
  const audit = await aud.getAudit(tenantId, it.auditId);
  if (!audit || audit.supersededAt) throw new AdsAuditError('Esa auditoría ya se repitió: responde en la vigente.');
  const clean = String(reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
  if (AUDIT_RESPONSE_NEEDS_REASON.includes(response as AuditResponse) && (!clean || clean.length < 3)) throw new AdsAuditError('Escribe el motivo en una línea: queda registrado como decisión de no actuar.');
  const who = user.name || user.email;
  const entry: Record<string, unknown> = { at: now.toISOString(), by: who, response, reason: clean };
  if (response === 'hecho' && it.prediction && (it.risk === 'R2' || it.risk === 'R3')) entry.approvedPrediction = it.prediction;
  await aud.updateItem(tenantId, it.id, { response, responseReason: clean, respondedBy: user.id, respondedAt: now, history: [...(it.history ?? []), entry].slice(-30) });
  const message =
    response === 'hecho'
      ? it.control === 'propiedad_accesos'
        ? 'Anotado: propiedad y accesos comprobados a mano.'
        : 'Anotado. La vigilancia de mañana comprobará que está corregido; si vuelve, saldrá como «reapareció».'
      : response === 'mas_tarde'
        ? 'Queda pendiente; sigue en la lista.'
        : 'Anotado con su motivo: no volverá a salir entre los 3 del guion.';
  return { message };
}

export async function markAuditRead(tenantId: string, user: Who, auditId: string, now: Date = new Date()): Promise<void> {
  const a = await aud.getAudit(tenantId, auditId);
  if (!a) throw new AdsAuditError('Esa auditoría ya no existe.');
  if (a.supersededAt) throw new AdsAuditError('Esa auditoría ya se repitió: marca como leída la vigente.');
  await aud.updateAudit(tenantId, auditId, { readAt: now, readBy: user.id });
}

/** «Confirmar» un dato de la ficha (NEG-07): se guarda la fecha, quién y lo que decía la ficha en ese momento. */
export async function confirmFichaFact(tenantId: string, user: Who, accountId: string, fact: string, now: Date = new Date()): Promise<{ message: string }> {
  if (!(FICHA_FACTS as string[]).includes(fact)) throw new AdsAuditError('Ese dato de la ficha no existe.');
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsAuditError('Esa cuenta no existe.');
  if (acc.simulated) throw new AdsAuditError('Las cuentas simuladas tienen una ficha simulada: no se confirma.');
  if (!acc.clientId) throw new AdsAuditError('Vincula antes la cuenta con su cliente (Ajustes de Google Ads).');
  const f = await fichaFor(tenantId, acc, now);
  if (!f) throw new AdsAuditError('No se encuentra la ficha del cliente.');
  const value = fichaValue(f, fact as FichaFact);
  await aud.confirmFact(tenantId, acc.clientId, fact as FichaFact, user.id, value, now);
  return { message: `«${FICHA_FACT_LABEL[fact as FichaFact]}» confirmado${value ? `: ${value.slice(0, 120)}` : ' (vacío en la ficha)'}. La auditoría lo tendrá en cuenta en la próxima pasada.` };
}

export type { AdsAuditItemRow, AuditControl };
