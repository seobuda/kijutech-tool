import 'server-only';

// Módulo Google Ads · escrituras acotadas del paquete C (aprobado por Enric el 29 nov 2026; diseño «Paso escritura» con
// la auditoría E.11). La herramienta solo escribe esto:
//  1. Decisión 9: negativas aprobadas por una persona, con un clic, en una lista «[Kijutech]» de la campaña, una sola
//     cuenta por clic, nunca sobre un término protegido (comprobado aquí, en el servidor), y deshacer exacto.
//  2. Decisión 10a: pausa de emergencia SOLO por página caída confirmada, con gasto y con nuestro rastreador sano, y
//     reanudación sola cuando la página vuelve (también confirmado) si nadie más ha tocado la campaña.
// Todo apagado por defecto (interruptor general, por capacidad y por cuenta). Cada escritura deja su fila en
// ads_write_log (qué, quién la pidió, qué aprobación la respalda, respuesta y cómo deshacerla). Antes de la real,
// `validateOnly`. En modo simulado nunca sale a internet (client.ts → sim.ts).
import { decrypt, encrypt } from '@/lib/ai/encryption';
import { maskSecret } from '@/lib/auth/mask';
import { fetchPublic } from '@/lib/core/net';
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { telegramOutbound } from '@/lib/core/capabilities';
import { reportError } from '@/lib/core/errors';
import { AdsApiError, forgetAdsToken, runMutate, runQuery, type AdsConnection } from '@/lib/ads/client';
import { connectionFor } from '@/lib/ads/settings';
import { fichaFor } from '@/lib/ads/audit';
import { sourceHealthFor } from '@/lib/ads/health';
import { classifyLanding } from '@/lib/ads/finding-rules';
import { addDays, formatCustomerId, gaqlDateTime, keyHint, normalizeLandingUrl, pacificDay, parseServiceAccountKey, zonedParts, type ServiceAccountKey } from '@/lib/ads/rules';
import { SIM_WRITE_EMAIL } from '@/lib/ads/sim';
import * as store from '@/lib/ads/store';
import * as ts from '@/lib/ads/term-store';
import * as ws from '@/lib/ads/write-store';
import { TQ, parseKeywords } from '@/lib/ads/term-queries';
import { normTerm, proposalKey } from '@/lib/ads/term-rules';
import { maybeCloseBatch } from '@/lib/ads/terms';
import { WQ, parseAdUrls, parseExisting, parseLiveCampaigns, parseLiveChanges } from '@/lib/ads/write-queries';
import { MAX_TOOL_LISTS_ACCOUNT, checkApplyRequest, currentUrlsAllDown, negativeConflicts, nextOkChecks, otherAuthor, pausePlan, probeVerdict, resumeVerdict, toolListName, trackerHealthy, type MutateOperation, type ProtectionCtx } from '@/lib/ads/write-rules';
import type { AdsAccount, AdsWriteSettingsRow } from '@/lib/db/schema';

export class AdsWriteError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsWriteError';
  }
}

export const WRITE_LIMITS = { maxNegativesPerClick: { min: 1, max: 500 }, maxPausesPerDay: { min: 0, max: 10 } };
const DECISION_10A = 'Decisión 10a de Enric (29 nov 2026): pausa automática solo por página caída';
type Who = { id: number; name: string | null; email: string };
const who = (u: Who) => (u.name || u.email).slice(0, 120);
const errMsg = (e: unknown) => (e instanceof AdsWriteError ? e.userMessage : e instanceof AdsApiError ? e.message : 'Error interno (detalle en el registro de errores).');

// --- Ajustes (admin) ------------------------------------------------------------------------------------------------------

export type PublicWriteSettings = {
  writesEnabled: boolean;
  negativesEnabled: boolean;
  pauseEnabled: boolean;
  maxNegativesPerClick: number;
  maxPausesPerDay: number;
  controlUrl: string;
  writerUserIds: number[];
  hasWriteCredentials: boolean;
  writeCredentialsHint: string | null;
  writeCredentialsAddedAt: string | null;
  enabledAt: string | null;
};

export function publicWriteSettings(r: AdsWriteSettingsRow | null): PublicWriteSettings {
  return {
    writesEnabled: r?.writesEnabled ?? false,
    negativesEnabled: r?.negativesEnabled ?? false,
    pauseEnabled: r?.pauseEnabled ?? false,
    maxNegativesPerClick: r?.maxNegativesPerClick ?? 100,
    maxPausesPerDay: r?.maxPausesPerDay ?? 3,
    controlUrl: r?.controlUrl ?? 'https://www.google.com/',
    writerUserIds: r?.writerUserIds ?? [],
    hasWriteCredentials: Boolean(r?.writeCredentialsEncrypted),
    writeCredentialsHint: r?.writeCredentialsHint ?? null,
    writeCredentialsAddedAt: r?.writeCredentialsAddedAt?.toISOString() ?? null,
    enabledAt: r?.enabledAt?.toISOString() ?? null
  };
}

/** Guarda la clave de la cuenta de servicio de ESCRITURA (distinta de la de lectura: §1 y E.2). Cifrada; nunca vuelve al navegador. */
export async function saveWriteCredentials(tenantId: string, text: string, user: Who): Promise<{ hint: string }> {
  const parsed = parseServiceAccountKey(String(text ?? '').trim());
  if (!parsed.ok) throw new AdsWriteError(parsed.error);
  const readRow = await store.getSettingsRow(tenantId);
  if (readRow?.credentialsEncrypted && readRow.credentialsIv) {
    try {
      const readKey = JSON.parse(decrypt(readRow.credentialsEncrypted, readRow.credentialsIv)) as ServiceAccountKey;
      if (readKey.clientEmail === parsed.key.clientEmail) throw new AdsWriteError('Esa es la cuenta de servicio de LECTURA: la escritura va con otra cuenta de servicio (la de lectura nunca se sube de rol).');
    } catch (e) {
      if (e instanceof AdsWriteError) throw e;
    }
  }
  const { encrypted, iv } = encrypt(JSON.stringify(parsed.key));
  const hint = keyHint(parsed.key, maskSecret);
  await ws.upsertWriteSettings(tenantId, { writeCredentialsEncrypted: encrypted, writeCredentialsIv: iv, writeCredentialsHint: hint, writeCredentialsEmail: parsed.key.clientEmail.slice(0, 255), writeCredentialsAddedAt: new Date(), updatedBy: who(user) });
  forgetAdsToken(parsed.key);
  return { hint };
}

export async function removeWriteCredentials(tenantId: string, user: Who): Promise<void> {
  await ws.upsertWriteSettings(tenantId, { writeCredentialsEncrypted: null, writeCredentialsIv: null, writeCredentialsHint: null, writeCredentialsEmail: null, writeCredentialsAddedAt: null, writesEnabled: false, updatedBy: who(user) });
}

export type WriteSettingsInput = { writesEnabled?: boolean; negativesEnabled?: boolean; pauseEnabled?: boolean; maxNegativesPerClick?: number; maxPausesPerDay?: number; controlUrl?: string; writerUserIds?: number[] };

export async function saveWriteSettings(tenantId: string, input: WriteSettingsInput, user: Who): Promise<void> {
  const row = await ws.getWriteSettings(tenantId);
  const readRow = await store.getSettingsRow(tenantId);
  const patch: Parameters<typeof ws.upsertWriteSettings>[1] = { updatedBy: who(user) };
  if (input.writesEnabled !== undefined) {
    if (input.writesEnabled) {
      if (!readRow || readRow.authMode === 'none') throw new AdsWriteError('Conecta antes Google Ads (credencial de lectura o «SIM»).');
      if (readRow.authMode !== 'sim' && !row?.writeCredentialsEncrypted) throw new AdsWriteError('Guarda antes la clave de la cuenta de servicio de escritura.');
      patch.enabledBy = user.id;
      patch.enabledAt = new Date();
    }
    patch.writesEnabled = Boolean(input.writesEnabled);
  }
  if (input.negativesEnabled !== undefined) patch.negativesEnabled = Boolean(input.negativesEnabled);
  if (input.pauseEnabled !== undefined) patch.pauseEnabled = Boolean(input.pauseEnabled);
  const lim = (v: number | undefined, l: { min: number; max: number }, label: string) => {
    if (v === undefined) return undefined;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < l.min || n > l.max) throw new AdsWriteError(`«${label}» va de ${l.min} a ${l.max}.`);
    return n;
  };
  const a = lim(input.maxNegativesPerClick, WRITE_LIMITS.maxNegativesPerClick, 'Negativas por clic');
  if (a !== undefined) patch.maxNegativesPerClick = a;
  const b = lim(input.maxPausesPerDay, WRITE_LIMITS.maxPausesPerDay, 'Campañas pausadas al día');
  if (b !== undefined) patch.maxPausesPerDay = b;
  if (input.controlUrl !== undefined) {
    const u = String(input.controlUrl).trim();
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s]*)?$/i.test(u) || u.length > 300) throw new AdsWriteError('La URL de control va como https://… (una web que siempre responde).');
    patch.controlUrl = u;
  }
  if (input.writerUserIds !== undefined) {
    const ids = [...new Set(input.writerUserIds.map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 20);
    patch.writerUserIds = ids;
  }
  await ws.upsertWriteSettings(tenantId, patch);
}

/** Interruptor por cuenta de Ads. Encenderlo exige la fecha en que se avisó al cliente (10a: «avisar antes a los clientes»). */
export async function setAccountWrites(tenantId: string, accountId: string, enabled: boolean, clientNotifiedOn: string | null, user: Who): Promise<void> {
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsWriteError('Esa cuenta no existe.');
  const d = clientNotifiedOn ? String(clientNotifiedOn).slice(0, 10) : null;
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new AdsWriteError('La fecha va como AAAA-MM-DD.');
  if (enabled && !acc.simulated && !d) throw new AdsWriteError('Antes de activar las escrituras en esta cuenta, avisa al cliente de que existen (negativas y pausa por página caída) y apunta la fecha.');
  await ws.setWriteAccount(tenantId, acc.id, { enabled: Boolean(enabled), clientNotifiedOn: d, updatedBy: user.id });
}

// --- Contexto común -------------------------------------------------------------------------------------------------------

type Ctx = { conn: AdsConnection; key: ServiceAccountKey | null; writerEmail: string | null; settings: AdsWriteSettingsRow; acc: AdsAccount };

/** Comprueba los interruptores y devuelve la conexión de escritura. `capability` null = solo el general y la cuenta. */
async function writeContext(tenantId: string, accountId: string, capability: 'negativas' | 'pausa' | null, opts: { ignoreMaster?: boolean } = {}): Promise<Ctx> {
  const settings = await ws.getWriteSettings(tenantId);
  // `ignoreMaster` (solo para REANUDAR lo que pausó la herramienta: E.11 I8 y revisor): no exige ningún interruptor, para
  // que apagar nunca deje una campaña parada sin forma de volver.
  if (!settings || (!settings.writesEnabled && !opts.ignoreMaster)) throw new AdsWriteError('Las escrituras en Google Ads están apagadas (Ajustes de Google Ads → Escrituras).');
  if (!opts.ignoreMaster && capability === 'negativas' && !settings.negativesEnabled) throw new AdsWriteError('«Negativas con un clic» está apagado (Ajustes → Escrituras).');
  if (!opts.ignoreMaster && capability === 'pausa' && !settings.pauseEnabled) throw new AdsWriteError('«Pausa de emergencia» está apagada (Ajustes → Escrituras).');
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsWriteError('Esa cuenta no existe.');
  const sw = (await ws.writeAccounts(tenantId)).get(acc.id);
  if (!sw?.enabled && !opts.ignoreMaster) throw new AdsWriteError('Las escrituras están apagadas en esta cuenta (Ajustes → Escrituras → cuentas).');
  const { conn, reason } = await connectionFor(tenantId);
  if (!conn) throw new AdsWriteError(reason ?? 'Google Ads no está configurado.');
  if (acc.simulated !== (conn.mode === 'sim')) throw new AdsWriteError('Cuenta de otro modo (simulado o real).');
  let key: ServiceAccountKey | null = null;
  if (conn.mode !== 'sim') {
    if (!settings.writeCredentialsEncrypted || !settings.writeCredentialsIv) throw new AdsWriteError('Falta la clave de la cuenta de servicio de escritura.');
    try {
      key = JSON.parse(decrypt(settings.writeCredentialsEncrypted, settings.writeCredentialsIv)) as ServiceAccountKey;
    } catch {
      throw new AdsWriteError('No se pudo leer la clave de escritura guardada: vuelve a pegarla.');
    }
  }
  return { conn, key, writerEmail: conn.mode === 'sim' ? SIM_WRITE_EMAIL : (key?.clientEmail ?? null), settings, acc };
}

const usage = (tenantId: string, now: Date) => (n: number) => ws.bumpUsageBy(tenantId, pacificDay(now), n);
/** La pausa y la reanudación tienen una reserva por encima del tope de la descarga (E.11 I6). */
const reserveBudget = (conn: AdsConnection) => Math.round(conn.dailyOpsBudget * 1.1) + 50;

async function mutate(ctx: Ctx, ops: MutateOperation[], now: Date, reserve = false) {
  const budget = reserve ? reserveBudget(ctx.conn) : ctx.conn.dailyOpsBudget;
  const base = { now, countUsage: usage(ctx.conn.tenantId, now), budget };
  await runMutate(ctx.conn, ctx.key, ctx.acc.customerId, ops, { ...base, validateOnly: true });
  return runMutate(ctx.conn, ctx.key, ctx.acc.customerId, ops, { ...base, validateOnly: false });
}

async function ensureWriter(tenantId: string, user: Who): Promise<void> {
  const s = await ws.getWriteSettings(tenantId);
  if (!s?.writerUserIds?.includes(user.id)) throw new AdsWriteError('No estás en la lista de personas que pueden escribir en Google Ads (la pone un administrador en Ajustes → Escrituras).');
}

// --- 1. Negativas con un clic (decisión 9) ------------------------------------------------------------------------------

export async function applyNegatives(tenantId: string, user: Who, proposalIds: string[], now = new Date()): Promise<{ message: string; writeId: string }> {
  await ensureWriter(tenantId, user);
  const settings = await ws.getWriteSettings(tenantId);
  const found = await ws.proposalsWithBatch(tenantId, proposalIds);
  const shape = checkApplyRequest(proposalIds, found, settings?.maxNegativesPerClick ?? 100, now);
  if (!shape.ok) throw new AdsWriteError(shape.error);
  const ctx = await writeContext(tenantId, shape.accountId, 'negativas');
  const inflight = await ws.inflightProposalIds(tenantId, [ctx.acc.id]);
  if (found.some((p) => inflight.has(p.id))) throw new AdsWriteError('Alguna ya se está aplicando ahora mismo.');

  // Fuente de términos sana (los intocables salen de ahí).
  const st = await ts.termAccount(tenantId, ctx.acc.id);
  if (!st?.lastOkAt || now.getTime() - st.lastOkAt.getTime() > 3 * 86_400_000) throw new AdsWriteError('Los términos de esta cuenta no se han descargado bien en 3 días: no se puede comprobar que ninguna negativa toque algo protegido.');

  // «Nunca un término protegido», recalculado ahora (no lo que pintó la pantalla).
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(ctx.conn, ctx.acc.customerId, q, { now });
  const ficha = await fichaFor(tenantId, ctx.acc, now);
  const rules = await ts.termRules(tenantId, ctx.acc.id);
  let keywords: Map<string, string[]> | null = null;
  try {
    keywords = new Map();
    for (const k of parseKeywords(await run(TQ.keywords()))) (keywords.get(k.campaignNativeId) ?? keywords.set(k.campaignNativeId, []).get(k.campaignNativeId)!).push(k.text);
  } catch {
    keywords = null;
  }
  const prot: ProtectionCtx = {
    fragments: [...rules.filter((r) => r.kind === 'protegido').map((r) => ({ value: r.valueNorm, why: 'lista «protegidos»' })), ...(ficha?.brands ?? []).map((b) => normTerm(b)).filter((b) => b.length >= 3).map((b) => ({ value: b, why: 'marca de la ficha' }))],
    terms: await ws.untouchableTerms(tenantId, ctx.acc.id),
    keywords
  };
  // Dos propuestas iguales (texto, concordancia y campaña) en un clic harían fallar la petición entera (revisor, menor).
  const keysSeen = new Set<string>();
  for (const p of found) {
    const k = proposalKey({ text: p.text, matchType: p.matchType, campaignNativeId: p.campaignNativeId });
    if (keysSeen.has(k)) throw new AdsWriteError(`«${p.text}» está repetida en la selección: aplícala una sola vez.`);
    keysSeen.add(k);
  }
  const conflicts = found.map((p) => ({ p, why: negativeConflicts(p, prot) })).filter((x) => x.why);
  if (conflicts.length) throw new AdsWriteError(`No se aplica nada: ${conflicts.slice(0, 3).map((x) => `«${x.p.text}» ${x.why}`).join('; ')}${conflicts.length > 3 ? ` y ${conflicts.length - 3} más` : ''}. Sácalas del lote o revísalas.`);

  // Campañas reales: existen, no eliminadas y de Búsqueda.
  const campIds = [...new Set(found.map((p) => p.campaignNativeId!))];
  const live = new Map(parseLiveCampaigns(await run(WQ.campaigns(campIds))).map((c) => [c.nativeId, c]));
  for (const id of campIds) {
    const c = live.get(id);
    if (!c || c.status === 'REMOVED') throw new AdsWriteError(`La campaña ${id} ya no existe en Google Ads.`);
    if (c.channelType !== 'SEARCH') throw new AdsWriteError(`«${c.name ?? id}» no es de Búsqueda: sus negativas se pegan a mano.`);
  }

  // Listas de la herramienta: las que ya hay deben seguir como las dejamos (existen y vinculadas solo a su campaña).
  const lists = new Map((await ws.toolLists(tenantId, ctx.acc.id)).map((l) => [l.campaignNativeId, l]));
  const mine = campIds.map((id) => lists.get(id)).filter((l): l is NonNullable<typeof l> => Boolean(l));
  if (mine.length) {
    const sets = new Set(parseExisting(await run(WQ.sharedSets(ctx.acc.customerId, mine.map((l) => l.sharedSetResource))), 'sharedSet').map((x) => x.resourceName));
    const links = parseExisting(await run(WQ.campaignSharedSets(ctx.acc.customerId, mine.map((l) => l.sharedSetResource))), 'campaignSharedSet');
    for (const l of mine) {
      const ls = links.filter((x) => x.sharedSet === l.sharedSetResource);
      const ok = sets.has(l.sharedSetResource) && ls.length === 1 && ls[0].campaign === `customers/${ctx.acc.customerId}/campaigns/${l.campaignNativeId}`;
      if (!ok) throw new AdsWriteError(`La lista «${l.name}» ya no está como la dejó la herramienta (alguien la borró, la desvinculó o la vinculó a otra campaña). No se aplica nada: revísala en Google Ads.`);
    }
  }
  const newCamps = campIds.filter((id) => !lists.has(id));
  if (newCamps.length) {
    const existing = parseExisting(await run(WQ.negativeLists()), 'sharedSet').length;
    if (existing + newCamps.length > MAX_TOOL_LISTS_ACCOUNT) throw new AdsWriteError(`La cuenta tiene ${existing} listas de exclusión; crear ${newCamps.length} más dejaría menos de 5 plazas libres para el equipo. Pega estas negativas a mano.`);
  }

  // Operaciones en UNA petición (todo o nada), con ids temporales para las listas nuevas.
  const cid = ctx.acc.customerId;
  const ops: MutateOperation[] = [];
  const setOf = new Map<string, string>();
  newCamps.forEach((id, i) => {
    const temp = `customers/${cid}/sharedSets/-${i + 1}`;
    setOf.set(id, temp);
    ops.push({ sharedSetOperation: { create: { resourceName: temp, name: toolListName(live.get(id)?.name ?? null, id), type: 'NEGATIVE_KEYWORDS' } } });
    ops.push({ campaignSharedSetOperation: { create: { campaign: `customers/${cid}/campaigns/${id}`, sharedSet: temp } } });
  });
  for (const id of campIds) if (lists.has(id)) setOf.set(id, lists.get(id)!.sharedSetResource);
  const critStart = ops.length;
  for (const p of found) ops.push({ sharedCriterionOperation: { create: { sharedSet: setOf.get(p.campaignNativeId!)!, keyword: { text: p.text, matchType: p.matchType } } } });

  const approvers = [...new Set(found.map((p) => p.decidedBy))].join(', ');
  const writeId = await ws.claimWrite({ tenantId, accountId: ctx.acc.id, origin: 'negativas', lane: 'negativas', simulated: ctx.conn.mode === 'sim', summary: `${found.length} negativa${found.length === 1 ? '' : 's'} en ${campIds.length} campaña${campIds.length === 1 ? '' : 's'}`.slice(0, 300), requests: [{ service: 'googleAds', operations: ops }], proposalIds: found.map((p) => p.id), operations: ops.length, requestedBy: user.id, approval: `Aprobadas en el lote por las personas ${approvers}; aplicadas por ${who(user)} (decisión 9 de Enric)`.slice(0, 300) });
  if (!writeId) throw new AdsWriteError('Ya hay una escritura de negativas en marcha en esta cuenta: espera un momento.');

  let res: Awaited<ReturnType<typeof mutate>>;
  try {
    res = await mutate(ctx, ops, now);
  } catch (e) {
    const uncertain = e instanceof AdsApiError && e.code === 'red';
    await ws.finishWrite(tenantId, writeId, { status: uncertain ? 'incierta' : 'fallida', error: errMsg(e).slice(0, 1000) });
    if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: 'escritura', tenantId, message: 'Google Ads: error interno al aplicar negativas', error: e, severity: 'error' });
    throw new AdsWriteError(uncertain ? 'No se sabe si Google la aplicó (se cortó la conexión). Compruébalo en la cuenta antes de repetir; queda «incierta» en el registro.' : `Google no la aceptó y no se ha cambiado nada: ${errMsg(e)}`);
  }

  // Guardado: recursos por propuesta, listas nuevas, cómo deshacer y las propuestas como aplicadas.
  const resources: Record<string, string> = {};
  found.forEach((p, i) => (resources[p.id] = res.results[critStart + i]?.resourceName ?? ''));
  for (const [i, id] of newCamps.entries()) {
    const setRes = res.results[i * 2]?.resourceName ?? '';
    const linkRes = res.results[i * 2 + 1]?.resourceName ?? '';
    resources[`lista:${id}`] = setRes;
    resources[`vinculo:${id}`] = linkRes;
    await ws.insertToolList({ tenantId, accountId: ctx.acc.id, campaignNativeId: id, name: toolListName(live.get(id)?.name ?? null, id), sharedSetResource: setRes, campaignLinkResource: linkRes, createdWriteId: writeId });
  }
  const undo = [{ service: 'googleAds', operations: found.map((p) => ({ sharedCriterionOperation: { remove: resources[p.id] } })) }];
  await ws.finishWrite(tenantId, writeId, { status: res.simulated ? 'simulada' : 'aplicada', responses: res.results, resources, undo });
  const mark = { appliedAt: now, appliedEvent: `herramienta:${writeId}`, appliedByEmail: `herramienta (${who(user)})`.slice(0, 255) };
  await ws.updateProposalsById(tenantId, found.map((p) => p.id), mark);
  // Copias aprobadas en otro lote (si el lote se rehízo a la vez): mismas negativas, también aplicadas (E.11 I11).
  const keys = new Set(found.map((p) => proposalKey({ text: p.text, matchType: p.matchType, campaignNativeId: p.campaignNativeId })));
  const twins = (await ws.approvedTwins(tenantId, ctx.acc.id)).filter((t) => keys.has(proposalKey({ text: t.text, matchType: t.matchType, campaignNativeId: t.campaignNativeId })));
  await ws.updateProposalsById(tenantId, twins.map((t) => t.id), mark);
  for (const b of new Set([...found, ...twins].map((p) => p.batchId))) await maybeCloseBatch(tenantId, b, now);
  return { writeId, message: `${res.simulated ? 'SIMULADO: ' : ''}${found.length} negativa${found.length === 1 ? '' : 's'} aplicada${found.length === 1 ? '' : 's'} en ${formatCustomerId(ctx.acc.customerId)} (listas «[Kijutech] Negativas»). Puedes deshacerlo abajo.` };
}

/** Deshacer una aplicación: quita EXACTAMENTE las negativas que creó (las que sigan existiendo). Nunca otra cosa. */
export async function undoNegatives(tenantId: string, user: Who, writeId: string, now = new Date()): Promise<{ message: string }> {
  await ensureWriter(tenantId, user);
  const w = await ws.getWrite(tenantId, writeId);
  if (!w || w.origin !== 'negativas') throw new AdsWriteError('Esa aplicación no existe.');
  if (w.undoneAt) throw new AdsWriteError('Ya está deshecha.');
  if (w.status !== 'aplicada' && w.status !== 'simulada') throw new AdsWriteError('Solo se deshace una aplicación que salió bien (una «incierta» se revisa en la cuenta).');
  const ctx = await writeContext(tenantId, w.accountId, 'negativas');
  const created = w.proposalIds.map((id) => ({ id, res: w.resources[id] })).filter((x) => x.res);
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(ctx.conn, ctx.acc.customerId, q, { now });
  const still = created.length ? new Set(parseExisting(await run(WQ.sharedCriteria(ctx.acc.customerId, created.map((x) => x.res))), 'sharedCriterion').map((x) => x.resourceName)) : new Set<string>();
  const toRemove = created.filter((x) => still.has(x.res));
  let undoId: string | null = null;
  if (toRemove.length) {
    const ops: MutateOperation[] = toRemove.map((x) => ({ sharedCriterionOperation: { remove: x.res } }));
    undoId = await ws.claimWrite({ tenantId, accountId: ctx.acc.id, origin: 'deshacer', lane: 'negativas', simulated: ctx.conn.mode === 'sim', summary: `Deshacer ${toRemove.length} negativa${toRemove.length === 1 ? '' : 's'}`, requests: [{ service: 'googleAds', operations: ops }], proposalIds: toRemove.map((x) => x.id), operations: ops.length, requestedBy: user.id, approval: `Deshacer pedido por ${who(user)}`.slice(0, 300), undoOf: w.id });
    if (!undoId) throw new AdsWriteError('Ya hay una escritura de negativas en marcha en esta cuenta: espera un momento.');
    try {
      const r = await mutate(ctx, ops, now);
      await ws.finishWrite(tenantId, undoId, { status: r.simulated ? 'simulada' : 'aplicada', responses: r.results, resources: Object.fromEntries(toRemove.map((x) => [x.id, x.res])) });
    } catch (e) {
      const uncertain = e instanceof AdsApiError && e.code === 'red';
      await ws.finishWrite(tenantId, undoId, { status: uncertain ? 'incierta' : 'fallida', error: errMsg(e).slice(0, 1000) });
      throw new AdsWriteError(`No se pudo deshacer: ${errMsg(e)}`);
    }
  }
  await ws.finishWrite(tenantId, w.id, { undoneAt: now, undoneBy: user.id, finishedAt: w.finishedAt ?? now });
  // También las copias «gemelas» de otro lote que se marcaron con esta misma aplicación (revisor, menor).
  const twins = await ws.proposalsAppliedBy(tenantId, w.accountId, `herramienta:${w.id}`);
  await ws.updateProposalsById(tenantId, [...new Set([...w.proposalIds, ...twins])], { appliedAt: null, appliedEvent: null, appliedByEmail: null, decision: 'excluida', decidedBy: user.id, decidedAt: now, decisionReason: `deshecha en Google Ads por ${who(user)}`.slice(0, 300) });
  const gone = created.length - toRemove.length;
  return { message: `${ctx.conn.mode === 'sim' ? 'SIMULADO: ' : ''}${toRemove.length} negativa${toRemove.length === 1 ? '' : 's'} quitada${toRemove.length === 1 ? '' : 's'}${gone ? `; ${gone} ya no estaba${gone === 1 ? '' : 'n'} (alguien la${gone === 1 ? '' : 's'} quitó antes)` : ''}. No se volverán a proponer en 90 días.` };
}

// --- 2. Pausa de emergencia (decisión 10a) --------------------------------------------------------------------------------

export type Probe = (url: string) => Promise<{ status: number; body: string | null; headers?: Record<string, string | null>; error?: string | null }>;

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
/** Sonda independiente (E.11 G3): como un navegador, siguiendo redirecciones, solo direcciones públicas. */
export const browserProbe: Probe = async (url) => {
  const r = await fetchPublic(url, { headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'es-ES,es;q=0.9' }, signal: AbortSignal.timeout(20_000) });
  if ('error' in r) return { status: 0, body: null, error: r.error };
  const ct = r.res.headers.get('content-type') ?? '';
  const body = /text|html/i.test(ct) ? (await r.res.text().catch(() => '')).slice(0, 20_000) : null;
  return { status: r.res.status, body, headers: { server: r.res.headers.get('server'), 'cf-ray': r.res.headers.get('cf-ray'), 'cf-mitigated': r.res.headers.get('cf-mitigated') } };
};
const simOk: Fetcher = async () => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: null, bytes: 0, ms: 1 });
const simProbe: Probe = async () => ({ status: 200, body: null });

export type PauseRunResult = { paused: number; resumed: number; closed: number; skipped: string[] };

/**
 * Una vuelta: primero las pausas activas (¿se reanudan?), después las candidatas nuevas. Solo con escrituras y «pausa de
 * emergencia» encendidas. Las pruebas inyectan `fetcher` y `probe` (en simulado, por defecto todo responde bien).
 */
export async function runEmergencyPauses(tenantId: string, opts: { now?: Date; fetcher?: Fetcher; probe?: Probe } = {}): Promise<PauseRunResult> {
  const now = opts.now ?? new Date();
  const out: PauseRunResult = { paused: 0, resumed: 0, closed: 0, skipped: [] };
  await ws.markStaleInflight(tenantId, now);
  const settings = await ws.getWriteSettings(tenantId);
  const { conn } = await connectionFor(tenantId);
  if (!conn) return { ...out, skipped: ['Google Ads no está configurado'] };
  const sim = conn.mode === 'sim';
  const fetcher = opts.fetcher ?? (sim ? simOk : safeFetcher);
  const probe = opts.probe ?? (sim ? simProbe : browserProbe);

  // Reanudar lo que pausó la herramienta va SIEMPRE, aunque se hayan apagado los interruptores (revisor, importante 1).
  for (const p of await ws.pausesOf(tenantId, { status: ['activa'] })) {
    try {
      const r = await checkResume(tenantId, p.id, { now, fetcher, probe });
      if (r === 'reanudada') out.resumed++;
      else if (r !== 'esperar') out.closed++;
    } catch (e) {
      out.skipped.push(`reanudar ${p.campaignName ?? p.campaignNativeId}: ${errMsg(e)}`);
      await notify(tenantId, sim, `ads:pausa-atascada:${p.id}:${zonedParts(now, 'Europe/Madrid').date}`, `<b>Google Ads · campaña pausada por la herramienta que no se puede reanudar sola</b>\n«${esc(p.campaignName ?? p.campaignNativeId)}»: ${esc(errMsg(e))}\nReanúdala a mano en Google Ads si la página ya funciona.`);
    }
  }
  if (!settings?.writesEnabled || !settings.pauseEnabled) return { ...out, skipped: [...out.skipped, 'escrituras o pausa de emergencia apagadas: no se pausa nada nuevo'] };

  // ¿Somos nosotros los caídos? (MED-00): muchas páginas fallando a la vez o la URL de control sin responder.
  const tracker = trackerHealthy(await ws.recentLandingChecks(tenantId, new Date(now.getTime() - 2 * 3_600_000)));
  if (!tracker.ok) return { ...out, skipped: [...out.skipped, tracker.reason] };
  const control = await fetcher(settings.controlUrl);
  if (!control.status) return { ...out, skipped: [...out.skipped, `la URL de control no responde (${control.error ?? 'sin respuesta'}): nuestro rastreador no está sano`] };

  const todayMadrid = zonedParts(now, 'Europe/Madrid').date;
  const pausedToday = (await ws.pausesOf(tenantId, { since: new Date(now.getTime() - 26 * 3_600_000) })).filter((x) => zonedParts(x.pausedAt, 'Europe/Madrid').date === todayMadrid && (x.pauseWriteId || x.status !== 'no_reanudada')).length;
  let left = settings.maxPausesPerDay - pausedToday;
  const switches = await ws.writeAccounts(tenantId);
  for (const acc of await store.listAccounts(tenantId, { trackedOnly: true, simulated: sim })) {
    if (!switches.get(acc.id)?.enabled) continue;
    const health = await sourceHealthFor(tenantId, acc.id, ['landing'], undefined, now);
    if (!health.ok) {
      out.skipped.push(`${acc.name ?? acc.customerId}: comprobación de páginas no sana (${health.reason ?? 'sin datos'})`);
      continue;
    }
    const tz = acc.timeZone || 'Europe/Madrid';
    const today = zonedParts(now, tz).date;
    const landings = await ws.landingsOf(acc.id);
    const lite = landings.map((l) => ({ id: l.id, url: l.url, urlNormalized: l.urlNormalized, campaignNativeIds: l.campaignNativeIds, cost7d: Number(l.cost7d ?? 0), lastCheckAt: l.lastCheckAt, lastCheckOk: l.lastCheckOk, lastCheckStatus: l.lastCheckStatus, consecutiveFailures: l.consecutiveFailures }));
    const recent = await ws.pausesOf(tenantId, { accountId: acc.id, since: new Date(now.getTime() - 7 * 86_400_000) });
    const blocked = new Set(recent.filter((x) => x.status !== 'reanudada' && x.status !== 'caducada').map((x) => x.campaignNativeId));
    const picks = pausePlan(lite, await ws.campaignsWithSpend(tenantId, acc.id, addDays(today, -1), today), now, blocked);
    for (const pick of picks) {
      if (left <= 0) {
        out.skipped.push(`tope de ${settings.maxPausesPerDay} campañas pausadas hoy: «${pick.campaign.name ?? pick.campaign.nativeId}» no se pausa (sigue el aviso de página caída)`);
        await notify(tenantId, sim, `ads:pausa-tope:${acc.id}:${pick.campaign.nativeId}:${todayMadrid}`, `<b>Google Ads · página caída sin pausar</b>\n${esc(acc.name ?? '')}: «${esc(pick.campaign.name ?? '')}» cumple la pausa de emergencia, pero ya se llegó al tope de ${settings.maxPausesPerDay} campañas pausadas hoy. Revísala a mano.`);
        continue;
      }
      try {
        if (await pauseOne(tenantId, acc, pick, lite, { now, fetcher, probe, settings })) {
          out.paused++;
          left--;
        }
      } catch (e) {
        out.skipped.push(`${pick.campaign.name ?? pick.campaign.nativeId}: ${errMsg(e)}`);
      }
    }
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function notify(tenantId: string, sim: boolean, key: string, html: string): Promise<void> {
  if (sim) return; // las cuentas simuladas nunca avisan
  await telegramOutbound()?.notifyOwner(tenantId, key.slice(0, 200), html).catch(() => undefined);
}

async function pauseOne(tenantId: string, acc: AdsAccount, pick: ReturnType<typeof pausePlan>[number], lite: Parameters<typeof pausePlan>[0], o: { now: Date; fetcher: Fetcher; probe: Probe; settings: AdsWriteSettingsRow }): Promise<boolean> {
  const ctx = await writeContext(tenantId, acc.id, 'pausa');
  const conn = { ...ctx.conn, dailyOpsBudget: reserveBudget(ctx.conn) };
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(conn, acc.customerId, q, { now: o.now });
  const c = pick.campaign;
  // URL vigentes de la campaña (no las guardadas): todas deben estar caídas y confirmadas (E.11 G2).
  const current = parseAdUrls(await run(WQ.adUrls(c.nativeId))).map((u) => normalizeLandingUrl(u)).filter((u): u is string => Boolean(u));
  const stored = new Map(lite.map((l) => [l.urlNormalized, l]));
  const cur = currentUrlsAllDown(current, stored, o.now);
  if (!cur.ok) return false;
  // Tercera confirmación ahora mismo + sonda independiente como un navegador (E.11 G3: cortafuegos).
  const evidence: { url: string; now: string; probe: string }[] = [];
  for (const u of current.slice(0, 5)) {
    const s = stored.get(u)!;
    const again = await o.fetcher(s.url);
    if (classifyLanding({ status: again.status, error: again.error ?? null }) !== 'caida') return false;
    const pr = await o.probe(s.url);
    const v = probeVerdict(s, pr);
    if (v !== 'caida') return false;
    evidence.push({ url: s.url, now: again.status ? String(again.status) : (again.error ?? 'error').slice(0, 60), probe: pr.status ? String(pr.status) : (pr.error ?? 'error').slice(0, 60) });
  }
  // Estado real de la campaña: solo se pausa una ENABLED.
  const live = parseLiveCampaigns(await run(WQ.campaigns([c.nativeId])))[0];
  if (!live || live.status !== 'ENABLED') return false;

  // Primero el rastro (si el proceso muere tras pausar, la reanudación la encuentra), después la escritura.
  const pauseId = await ws.insertPause({ tenantId, accountId: acc.id, campaignNativeId: c.nativeId, campaignName: (live.name ?? c.name ?? '').slice(0, 255), landingIds: pick.urls.map((u) => u.id), urls: pick.urls.map((u) => u.url), evidence: { checks: evidence, current: cur.reason, failures: pick.urls.map((u) => ({ url: u.url, status: u.lastCheckStatus, failures: u.consecutiveFailures })) }, status: 'activa', pausedAt: o.now });
  if (!pauseId) return false;
  const res = `customers/${acc.customerId}/campaigns/${c.nativeId}`;
  const ops: MutateOperation[] = [{ campaignOperation: { update: { resourceName: res, status: 'PAUSED' }, updateMask: 'status' } }];
  const writeId = await ws.claimWrite({ tenantId, accountId: acc.id, origin: 'pausa_emergencia', lane: 'pausa', simulated: ctx.conn.mode === 'sim', summary: `Pausa de emergencia: «${live.name ?? c.nativeId}» (página caída)`.slice(0, 300), requests: [{ service: 'googleAds', operations: ops }], operations: 1, requestedBy: null, approval: `${DECISION_10A}; interruptor encendido por el usuario ${o.settings.enabledBy ?? '?'}`.slice(0, 300) });
  if (!writeId) {
    await ws.updatePause(tenantId, pauseId, { status: 'no_reanudada', closedReason: 'otra escritura de pausa en marcha en la cuenta: no se pausó' });
    return false;
  }
  let r: Awaited<ReturnType<typeof mutate>>;
  try {
    r = await mutate(ctx, ops, o.now, true);
  } catch (e) {
    const uncertain = e instanceof AdsApiError && e.code === 'red';
    await ws.finishWrite(tenantId, writeId, { status: uncertain ? 'incierta' : 'fallida', error: errMsg(e).slice(0, 1000) });
    // Incierta: la pausa queda activa y la siguiente vuelta lee el estado real de la campaña.
    if (!uncertain) await ws.updatePause(tenantId, pauseId, { status: 'no_reanudada', closedReason: `no se pudo pausar: ${errMsg(e)}`.slice(0, 300) });
    else await ws.updatePause(tenantId, pauseId, { pauseWriteId: writeId });
    throw e;
  }
  // Google ya pausó: si el guardado falla, la pausa sigue «activa» (la reanudación la encuentra) y la escritura queda
  // «incierta» al cabo de 10 min, nunca «fallida» (revisor, importante 2).
  try {
    await ws.finishWrite(tenantId, writeId, { status: r.simulated ? 'simulada' : 'aplicada', responses: r.results, resources: { campana: res }, undo: [{ service: 'googleAds', operations: [{ campaignOperation: { update: { resourceName: res, status: 'ENABLED' }, updateMask: 'status' } }] }] });
    await ws.updatePause(tenantId, pauseId, { pauseWriteId: writeId });
  } catch (e) {
    reportError({ source: 'ads', area: 'escritura', tenantId, message: 'Google Ads: la campaña se pausó pero no se pudo guardar el registro', error: e, severity: 'error' });
  }
  await notify(
    tenantId,
    ctx.conn.mode === 'sim',
    `ads:pausa:${pauseId}`,
    `<b>Google Ads · campaña PAUSADA por página caída</b>\n${esc(acc.name ?? '')}: «${esc(live.name ?? c.nativeId)}».\n${evidence.map((e) => `• ${esc(e.url.slice(0, 90))}: ${esc(e.now)} (navegador: ${esc(e.probe)})`).join('\n')}\nSe reanuda sola cuando la página responda bien dos veces seguidas. Para reanudarla tú: Google Ads → Ajustes → Escrituras → «Reanudar», o actívala en Google Ads (entonces la herramienta no la vuelve a pausar por este incidente).`
  );
  return true;
}

/** Una pausa activa: cuenta comprobaciones buenas, lee la campaña y su historial, y reanuda o cierra. */
async function checkResume(tenantId: string, pauseId: string, o: { now: Date; fetcher: Fetcher; probe: Probe }): Promise<'esperar' | 'reanudada' | 'cerrada'> {
  const p = (await ws.pausesOf(tenantId, { status: ['activa'] })).find((x) => x.id === pauseId);
  if (!p) return 'esperar';
  const ctx = await writeContext(tenantId, p.accountId, 'pausa', { ignoreMaster: true });
  const landings = (await ws.landingsOf(p.accountId)).filter((l) => p.landingIds.includes(l.id));
  const okChecks = nextOkChecks(p.okChecks ?? {}, landings);
  await ws.updatePause(tenantId, p.id, { okChecks });
  const conn = { ...ctx.conn, dailyOpsBudget: reserveBudget(ctx.conn) };
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(conn, ctx.acc.customerId, q, { now: o.now });
  const live = parseLiveCampaigns(await run(WQ.campaigns([p.campaignNativeId])))[0];
  const tz = ctx.acc.timeZone || 'Europe/Madrid';
  const from = gaqlDateTime(new Date(p.pausedAt.getTime() + 1000), tz);
  const changes = parseLiveChanges(await run(WQ.campaignChanges(ctx.acc.customerId, p.campaignNativeId, from, gaqlDateTime(o.now, tz))));
  const touchedBy = otherAuthor(changes, ctx.writerEmail);
  let v = resumeVerdict({ pausedAt: p.pausedAt, now: o.now, okChecks, urlIds: p.landingIds, liveStatus: live?.status ?? null, touchedBy });
  if (v.action === 'reanudar') {
    // Confirmación en el momento, también como navegador.
    for (const l of landings) {
      const again = await o.fetcher(l.url);
      const pr = await o.probe(l.url);
      if (classifyLanding({ status: again.status, error: again.error ?? null }) !== 'ok' || !(pr.status >= 200 && pr.status < 400)) v = { action: 'esperar', reason: 'en el momento la página aún falla' };
    }
  }
  if (v.action === 'esperar') return 'esperar';
  if (v.action !== 'reanudar') {
    await ws.updatePause(tenantId, p.id, { status: v.action === 'anulada' ? 'anulada' : v.action === 'caducada' ? 'caducada' : 'no_reanudada', closedReason: v.reason.slice(0, 300) });
    await notify(tenantId, ctx.conn.mode === 'sim', `ads:pausa-fin:${p.id}`, `<b>Google Ads · pausa de emergencia cerrada sin reanudar</b>\n${esc(ctx.acc.name ?? '')}: «${esc(p.campaignName ?? p.campaignNativeId)}»: ${esc(v.reason)}.`);
    return 'cerrada';
  }
  await resumeCampaign(tenantId, ctx, p, null, 'la página volvió (dos comprobaciones seguidas y otra en el momento)', o.now);
  return 'reanudada';
}

async function resumeCampaign(tenantId: string, ctx: Ctx, p: { id: string; campaignNativeId: string; campaignName: string | null }, user: Who | null, reason: string, now: Date): Promise<void> {
  const res = `customers/${ctx.acc.customerId}/campaigns/${p.campaignNativeId}`;
  const ops: MutateOperation[] = [{ campaignOperation: { update: { resourceName: res, status: 'ENABLED' }, updateMask: 'status' } }];
  const writeId = await ws.claimWrite({ tenantId, accountId: ctx.acc.id, origin: 'reanudar', lane: 'pausa', simulated: ctx.conn.mode === 'sim', summary: `Reanudar «${p.campaignName ?? p.campaignNativeId}» (pausada por la herramienta)`.slice(0, 300), requests: [{ service: 'googleAds', operations: ops }], operations: 1, requestedBy: user?.id ?? null, approval: (user ? `Reanudada a mano por ${who(user)}` : `${DECISION_10A} (reanudación automática)`).slice(0, 300) });
  if (!writeId) throw new AdsWriteError('Ya hay una escritura de pausa en marcha en esta cuenta.');
  try {
    const r = await mutate(ctx, ops, now, true);
    await ws.finishWrite(tenantId, writeId, { status: r.simulated ? 'simulada' : 'aplicada', responses: r.results, resources: { campana: res } });
  } catch (e) {
    await ws.finishWrite(tenantId, writeId, { status: e instanceof AdsApiError && e.code === 'red' ? 'incierta' : 'fallida', error: errMsg(e).slice(0, 1000) });
    throw e;
  }
  await ws.updatePause(tenantId, p.id, { status: 'reanudada', resumedAt: now, resumeWriteId: writeId, closedReason: reason.slice(0, 300) });
  await notify(tenantId, ctx.conn.mode === 'sim', `ads:pausa-reanudada:${p.id}`, `<b>Google Ads · campaña reanudada</b>\n${esc(ctx.acc.name ?? '')}: «${esc(p.campaignName ?? p.campaignNativeId)}»: ${esc(reason)}.`);
}

/**
 * «Reanudar» a mano (admin): solo una campaña que pausó la herramienta y sigue pausada. Funciona aunque el interruptor
 * general esté apagado (E.11 I8: apagar no debe dejar campañas paradas), pero pide la cuenta encendida y la credencial.
 */
export async function resumePauseManually(tenantId: string, user: Who, pauseId: string, now = new Date()): Promise<{ message: string }> {
  const p = (await ws.pausesOf(tenantId, { status: ['activa'] })).find((x) => x.id === pauseId);
  if (!p) throw new AdsWriteError('Esa pausa ya no está activa.');
  const ctx = await writeContext(tenantId, p.accountId, null, { ignoreMaster: true });
  const live = parseLiveCampaigns(await runQuery({ ...ctx.conn, dailyOpsBudget: reserveBudget(ctx.conn) }, ctx.acc.customerId, WQ.campaigns([p.campaignNativeId]), { now }))[0];
  if (live?.status !== 'PAUSED') {
    await ws.updatePause(tenantId, p.id, { status: 'anulada', closedReason: `la campaña ya está ${live?.status ?? 'desaparecida'} en Google Ads` });
    return { message: `La campaña ya no estaba pausada (${live?.status ?? 'no existe'}): no se ha tocado.` };
  }
  await resumeCampaign(tenantId, ctx, p, user, `reanudada a mano por ${who(user)}`, now);
  return { message: `${ctx.conn.mode === 'sim' ? 'SIMULADO: ' : ''}«${p.campaignName ?? p.campaignNativeId}» reanudada.` };
}

// --- Vistas (sin secretos) ------------------------------------------------------------------------------------------------

export type WriteLogItem = { id: string; accountId: string; origin: string; status: string; simulated: boolean; summary: string; approval: string; error: string | null; requestedBy: string | null; createdAt: string; undoneAt: string | null; proposalIds: string[]; canUndo: boolean };
const item = (w: ws.WriteLogView): WriteLogItem => ({ id: w.id, accountId: w.accountId, origin: w.origin, status: w.status, simulated: w.simulated, summary: w.summary, approval: w.approval, error: w.error, requestedBy: w.requestedByName, createdAt: w.createdAt.toISOString(), undoneAt: w.undoneAt?.toISOString() ?? null, proposalIds: w.proposalIds, canUndo: w.origin === 'negativas' && (w.status === 'aplicada' || w.status === 'simulada') && !w.undoneAt });

export type AccountWriteView = { enabled: boolean; settings: { maxNegativesPerClick: number }; canWrite: boolean; reason: string | null; writes: WriteLogItem[] };

/** Lo que ve la pantalla del lote: si se puede aplicar con un clic (y por qué no) y las aplicaciones de la herramienta. */
export async function accountWriteView(tenantId: string, accountId: string, userId: number): Promise<AccountWriteView> {
  const s = await ws.getWriteSettings(tenantId);
  const sw = (await ws.writeAccounts(tenantId)).get(accountId);
  const reason = !s?.writesEnabled ? 'las escrituras están apagadas (Ajustes → Escrituras)' : !s.negativesEnabled ? '«negativas con un clic» está apagado' : !sw?.enabled ? 'las escrituras están apagadas en esta cuenta' : !s.writerUserIds.includes(userId) ? 'no estás en la lista de personas que pueden escribir en Google Ads' : null;
  return { enabled: Boolean(sw?.enabled), settings: { maxNegativesPerClick: s?.maxNegativesPerClick ?? 100 }, canWrite: reason === null, reason, writes: (await ws.listWrites(tenantId, { accountId, limit: 20 })).filter((w) => w.origin === 'negativas' || w.origin === 'deshacer').map(item) };
}

export type WritesAdminView = { settings: PublicWriteSettings; accounts: { id: string; name: string; customerIdLabel: string; simulated: boolean; enabled: boolean; clientNotifiedOn: string | null }[]; pauses: { id: string; accountName: string; campaign: string; status: string; pausedAt: string; urls: string[]; reason: string | null }[]; writes: WriteLogItem[]; users: { id: number; name: string }[] };

export async function writesAdminView(tenantId: string): Promise<WritesAdminView> {
  const users = await ws.tenantPeople(tenantId);
  const s = await ws.getWriteSettings(tenantId);
  const readRow = await store.getSettingsRow(tenantId);
  const sim = readRow?.authMode === 'sim';
  const sw = await ws.writeAccounts(tenantId);
  const accs = (await store.listAccounts(tenantId, { trackedOnly: true })).filter((a) => a.simulated === sim);
  const names = new Map(accs.map((a) => [a.id, a.name ?? formatCustomerId(a.customerId)]));
  return {
    settings: publicWriteSettings(s),
    accounts: accs.map((a) => ({ id: a.id, name: a.name ?? formatCustomerId(a.customerId), customerIdLabel: formatCustomerId(a.customerId), simulated: a.simulated, enabled: Boolean(sw.get(a.id)?.enabled), clientNotifiedOn: sw.get(a.id)?.clientNotifiedOn ?? null })),
    pauses: (await ws.pausesOf(tenantId, { since: new Date(Date.now() - 30 * 86_400_000) })).slice(0, 30).map((p) => ({ id: p.id, accountName: names.get(p.accountId) ?? '', campaign: p.campaignName ?? p.campaignNativeId, status: p.status, pausedAt: p.pausedAt.toISOString(), urls: p.urls, reason: p.closedReason })),
    writes: (await ws.listWrites(tenantId, { limit: 30 })).map(item),
    users
  };
}
