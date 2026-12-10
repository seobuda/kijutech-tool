import 'server-only';

// Módulo Google Ads · alta en bloque de las cuentas (11 dic 2026): lo que pinta la pantalla «Cuentas: completar las
// fichas» (Ajustes → Conexión y cuentas) y lo que hace «Aplicar a las seleccionadas». Funciones internas: la acción
// `applyAdsBulkSetupAction` (lib/ads/alta-actions.ts) comprueba el permiso «admin» antes de llamarlas.
//
// Solo datos ya guardados: ni IA ni Google. Nada escribe en Google Ads. Lo de cada dato vive donde siempre:
//  - cliente y seguir: ads_accounts (lib/ads/account-setup.ts, lo mismo que la tabla de Ajustes);
//  - gestor: el responsable del servicio «google_ads» de la ficha del cliente en Operaciones, por el núcleo (se lee con
//    `taskOptions`, de la caché, y se escribe con `ClientServicesSource.setResponsible`, que nunca contrata el servicio);
//  - código postal: el local principal de la ficha del cliente (núcleo, `saveLocation`);
//  - CPL máximo: el objetivo provisional (`provisionalGoalPreview` / `setProvisionalGoal`, la misma regla de siempre).
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsLandingUrls, clientAssets, clientLocations, clients } from '@/lib/db/schema';
import { clientServicesSource } from '@/lib/core/capabilities';
import { saveLocation } from '@/lib/core/clients';
import { ADS_SERVICE_KEY, routingContext } from '@/lib/ads/avisos';
import { linkAccount, setTracked } from '@/lib/ads/account-setup';
import { cleanPostalCode, distinctiveTokens, missingOf, proposeClient, registrableDomain, type ClientCandidate, type ClientProposal, type Missing } from '@/lib/ads/alta-rules';
import { provisionalGoalPreview, setProvisionalGoal } from '@/lib/ads/decisions';
import { COMUNIDAD_NOMBRE, guessRegion, type LocationIn } from '@/lib/ads/festivos-es';
import { latestGoals } from '@/lib/ads/findings-store';
import { quotaView } from '@/lib/ads/quota-view';
import { clientLevels, getSettingsRow, listAccounts } from '@/lib/ads/store';
import { syncSchedules } from '@/lib/ads/sync';
import { formatCustomerId } from '@/lib/ads/rules';

/** Como mucho, cuántas cuentas se empiezan a seguir de una vez (el día cero va de 2 en 2 y luego de 5 en 5). */
export const MAX_NEW_TRACKED = 5;
/** Tope de filas por envío. */
export const MAX_ROWS = 100;

export type AltaClientInfo = {
  id: string;
  name: string;
  /** false: cliente que la pantalla no ha leído (ni vinculado ni propuesto): sus datos se ven tras aplicar el vínculo. */
  loaded: boolean;
  level: string | null;
  /** Gestor actual (id de la persona en ClickUp) y si la ficha tiene el servicio de Google Ads. */
  gestorId: string | null;
  serviceContracted: boolean;
  /** Código postal del local principal (o del primero) y si la comunidad sale de la ficha. */
  postalCode: string | null;
  hasLocations: boolean;
  regionFromFicha: boolean;
  regionLabel: string | null;
  /** Objetivo vigente (provisional o acordado) con su CPL máximo. */
  goal: { kind: string; cpl: number } | null;
  /**
   * CPL provisional que se fijaría al aplicar, con las cuentas ya vinculadas más las propuestas para este cliente
   * (`accountIds`). null si ya tiene objetivo.
   */
  preview: { ok: true; cpl: number; conversions: number; currency: string | null; accountIds: string[] } | { ok: false; error: string; accountIds: string[] } | null;
};

export type AltaRow = {
  accountId: string;
  name: string;
  customerIdLabel: string;
  status: string | null;
  simulated: boolean;
  tracked: boolean;
  linkedBy: string | null;
  linkNote: string | null;
  clientId: string | null;
  proposal: ClientProposal;
  missing: Missing[];
  incomplete: boolean;
};

export type AltaView = {
  simulated: boolean;
  rows: AltaRow[];
  clients: AltaClientInfo[];
  members: { id: string; name: string; hasFicha: boolean }[];
  gestorWritable: boolean;
  agency: { domains: number; emails: number };
  quota: { activationToday: number; left: number; budget: number };
  maxNewTracked: number;
};

const num = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || !Number.isFinite(n) ? null : n;
};

/** Locales de cada cliente (núcleo; solo lectura). */
async function locationsByClient(tenantId: string, ids: string[]): Promise<Map<string, (LocationIn & { id: string; createdAt: Date })[]>> {
  const out = new Map<string, (LocationIn & { id: string; createdAt: Date })[]>();
  if (!ids.length) return out;
  const rows = await db
    .select({ id: clientLocations.id, clientId: clientLocations.clientId, postalCode: clientLocations.postalCode, region: clientLocations.region, city: clientLocations.city, country: clientLocations.country, isPrimary: clientLocations.isPrimary, createdAt: clientLocations.createdAt })
    .from(clientLocations)
    .where(and(eq(clientLocations.tenantId, tenantId), inArray(clientLocations.clientId, ids)));
  for (const r of rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) (out.get(r.clientId) ?? out.set(r.clientId, []).get(r.clientId)!).push(r);
  return out;
}

/** El local cuyo código postal se enseña y se cambia: el principal o, si no hay, el primero. */
const mainLocation = <T extends { isPrimary: boolean }>(locs: T[]): T | null => locs.find((l) => l.isPrimary) ?? locs[0] ?? null;

/** Lo que pinta la pantalla. */
export async function altaView(tenantId: string): Promise<AltaView> {
  const settings = await getSettingsRow(tenantId);
  const simulated = settings?.authMode === 'sim';
  const accounts = (await listAccounts(tenantId)).filter((a) => a.simulated === simulated);
  const coreClients = await db
    .select({ id: clients.id, name: clients.name, aliases: clients.aliases })
    .from(clients)
    .where(and(eq(clients.tenantId, tenantId), sql`${clients.status} <> 'baja'`))
    .orderBy(clients.name);
  const ids = coreClients.map((c) => c.id);
  const assets = ids.length
    ? await db
        .select({ clientId: clientAssets.clientId, kind: clientAssets.kind, value: clientAssets.value, emailDomain: clientAssets.emailDomain })
        .from(clientAssets)
        .where(and(eq(clientAssets.tenantId, tenantId), inArray(clientAssets.clientId, ids)))
    : [];
  const landing = accounts.length
    ? await db.select({ accountId: adsLandingUrls.accountId, url: adsLandingUrls.url }).from(adsLandingUrls).where(and(eq(adsLandingUrls.tenantId, tenantId), inArray(adsLandingUrls.accountId, accounts.map((a) => a.id))))
    : [];
  const agencyDomains = new Set((settings?.agencyEmailDomains ?? []).map((d) => registrableDomain(d)).filter((d): d is string => Boolean(d)));
  const candidates: ClientCandidate[] = coreClients.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: (c.aliases ?? []).filter((x): x is string => typeof x === 'string'),
    domains: assets.filter((a) => a.clientId === c.id && (['web', 'dominio', 'tienda'].includes(a.kind) || a.emailDomain)).flatMap((a) => [a.value, a.emailDomain].filter((x): x is string => Boolean(x)))
  }));
  const urlsOf = new Map<string, string[]>();
  for (const l of landing) (urlsOf.get(l.accountId) ?? urlsOf.set(l.accountId, []).get(l.accountId)!).push(l.url);
  // Un dominio en varias cuentas (franquicias, una web para varias sedes) no basta para «alta».
  const domainAccounts = new Map<string, number>();
  for (const a of accounts) for (const d of new Set((urlsOf.get(a.id) ?? []).map((u) => registrableDomain(u, agencyDomains)).filter(Boolean))) domainAccounts.set(d!, (domainAccounts.get(d!) ?? 0) + 1);
  const opts = { distinct: distinctiveTokens(candidates), ignoreDomains: agencyDomains, domainsInSeveralAccounts: new Set([...domainAccounts].filter(([, n]) => n > 1).map(([d]) => d)) };

  const [goals, levels, locs, ctx] = await Promise.all([latestGoals(tenantId), clientLevels(tenantId), locationsByClient(tenantId, ids), routingContext(tenantId).catch(() => null)]);
  const services = clientServicesSource();
  const proposals = new Map(accounts.map((a) => [a.id, a.clientId ? null : proposeClient({ name: a.name, finalUrls: urlsOf.get(a.id) ?? [] }, candidates, opts)]));

  // Clientes que pinta la pantalla: los vinculados y los propuestos (los demás se cargan al elegirlos: lista corta).
  const shown = new Set<string>();
  for (const a of accounts) {
    if (a.clientId) shown.add(a.clientId);
    const p = proposals.get(a.id);
    if (p?.clientId) shown.add(p.clientId);
  }
  const infos: AltaClientInfo[] = [];
  let members: AltaView['members'] = [];
  for (const c of coreClients) {
    const full = shown.has(c.id);
    const opt = !simulated && full && ctx ? await ctx.options(c.id) : null;
    if (opt && !members.length) {
      const people = ctx ? [...ctx.people.values()] : [];
      members = opt.members.map((m) => ({ id: m.id, name: m.name, hasFicha: people.some((p) => p.clickupUserId === m.id) || ctx?.owner?.clickupUserId === m.id }));
    }
    const contracted = !simulated && full && services ? (await services.ofClient(tenantId, c.id).catch(() => [] as string[])).includes(ADS_SERVICE_KEY) : false;
    const list = locs.get(c.id) ?? [];
    const region = guessRegion(list, []);
    const main = mainLocation(list);
    const g = goals.get(c.id);
    const goalCpl = g ? num(g.cplMax) : null;
    let preview: AltaClientInfo['preview'] = null;
    if (full && !simulated && !(g && goalCpl !== null)) {
      // Solo las propuestas altas (las que la pantalla rellena sola); con media o baja el CPL se calcula tras vincular.
      const proposed = accounts.filter((a) => a.clientId === c.id || (!a.clientId && proposals.get(a.id)?.clientId === c.id && proposals.get(a.id)?.confidence === 'alta')).map((a) => a.id);
      const own = new Set(accounts.filter((a) => a.clientId === c.id).map((a) => a.id));
      const extra = proposed.filter((id) => !own.has(id));
      const p = await provisionalGoalPreview(tenantId, c.id, { extraAccountIds: extra }).catch(() => ({ ok: false as const, error: 'No se pudo calcular.' }));
      preview = p.ok ? { ok: true, cpl: p.cpl, conversions: p.conversions, currency: p.currency, accountIds: proposed } : { ok: false, error: p.error, accountIds: proposed };
    }
    infos.push({
      id: c.id,
      name: c.name,
      loaded: full && !simulated,
      level: levels.get(c.id) ?? null,
      gestorId: opt?.defaults.assigneeId ?? null,
      serviceContracted: contracted,
      postalCode: main?.postalCode ?? null,
      hasLocations: list.length > 0,
      regionFromFicha: Boolean(region.region),
      regionLabel: region.region ? COMUNIDAD_NOMBRE[region.region] : null,
      goal: g && goalCpl !== null ? { kind: g.kind, cpl: goalCpl } : null,
      preview
    });
  }
  const infoOf = new Map(infos.map((i) => [i.id, i]));
  const rows: AltaRow[] = accounts.map((a) => {
    const info = a.clientId ? infoOf.get(a.clientId) : undefined;
    const facts = { simulated, status: a.status, tracked: a.tracked, clientId: a.clientId, gestorId: info?.gestorId ?? null, hasCpl: Boolean(info?.goal), postalCode: info?.postalCode ?? null, regionFromFicha: info?.regionFromFicha ?? false };
    // El CPL que no se puede fijar todavía (sin histórico suficiente, nivel A) queda «en espera»: no cuenta como pendiente.
    const cplWaiting = Boolean(info && !info.goal && info.preview && !info.preview.ok);
    const missing = missingOf(facts).filter((m) => !(m === 'cpl' && cplWaiting));
    return {
      accountId: a.id,
      name: a.name ?? formatCustomerId(a.customerId),
      customerIdLabel: formatCustomerId(a.customerId),
      status: a.status,
      simulated: a.simulated,
      tracked: a.tracked,
      linkedBy: a.linkedBy,
      linkNote: a.linkNote,
      clientId: a.clientId,
      proposal: proposals.get(a.id) ?? { clientId: null, clientName: null, confidence: 'ninguna', reason: '', candidates: [] },
      missing,
      incomplete: a.status === 'ENABLED' && missing.length > 0
    };
  });
  const quota = await quotaView(tenantId).catch(() => null);
  return {
    simulated,
    rows,
    clients: infos,
    members,
    gestorWritable: Boolean(services?.setResponsible) && !simulated && members.length > 0,
    agency: { domains: (settings?.agencyEmailDomains ?? []).length, emails: (settings?.agencyUserEmails ?? []).length },
    quota: { activationToday: quota?.activation.today ?? 0, left: Math.max(0, (quota?.forecast.budget ?? 0) - (quota?.forecast.used ?? 0)), budget: quota?.forecast.budget ?? 0 },
    maxNewTracked: MAX_NEW_TRACKED
  };
}

// --- Aplicar ---------------------------------------------------------------------------------------------------------

/** Cada campo lleva el valor que vio el navegador (`from`): si cambió mientras tanto, no se aplica y se dice. */
export type BulkInput = {
  rows: { accountId: string; client?: { from: string | null; to: string }; tracked?: boolean }[];
  clients: { clientId: string; gestor?: { from: string | null; to: string }; postalCode?: { from: string | null; to: string }; cpl?: { seen: number } }[];
};
export type BulkResult = { what: string; ok: boolean; message: string };

/** Lo que llega del navegador, limpio (tipos, longitudes, sin duplicados). */
export function cleanBulkInput(raw: unknown): BulkInput {
  const r = (raw ?? {}) as { rows?: unknown; clients?: unknown };
  const str = (v: unknown, max = 60) => (typeof v === 'string' ? v.slice(0, max) : null);
  const pair = (v: unknown) => {
    const p = v as { from?: unknown; to?: unknown } | null | undefined;
    const to = str(p?.to);
    return p && to ? { from: str(p.from), to } : undefined;
  };
  const seenRows = new Set<string>();
  const rows: BulkInput['rows'] = [];
  for (const x of Array.isArray(r.rows) ? r.rows.slice(0, MAX_ROWS) : []) {
    const id = str((x as { accountId?: unknown })?.accountId);
    if (!id || seenRows.has(id)) continue;
    seenRows.add(id);
    const t = (x as { tracked?: unknown }).tracked;
    rows.push({ accountId: id, client: pair((x as { client?: unknown }).client), tracked: typeof t === 'boolean' ? t : undefined });
  }
  const seenClients = new Set<string>();
  const cls: BulkInput['clients'] = [];
  for (const x of Array.isArray(r.clients) ? r.clients.slice(0, MAX_ROWS) : []) {
    const id = str((x as { clientId?: unknown })?.clientId);
    if (!id || seenClients.has(id)) continue;
    seenClients.add(id);
    const seen = Number((x as { cpl?: { seen?: unknown } }).cpl?.seen);
    cls.push({ clientId: id, gestor: pair((x as { gestor?: unknown }).gestor), postalCode: pair((x as { postalCode?: unknown }).postalCode), cpl: Number.isFinite(seen) && seen > 0 ? { seen } : undefined });
  }
  return { rows, clients: cls };
}

const errText = (e: unknown, fallback: string): string => {
  const m = (e as { userMessage?: unknown })?.userMessage;
  if (typeof m === 'string' && m) return m;
  console.error('[ads] alta en bloque', e);
  return fallback;
};

/**
 * Aplica por fases (auditoría del diseño): primero todos los vínculos, después seguir (un solo `syncSchedules`), luego
 * gestor y código postal por cliente y, al final, el CPL de cada cliente con las cuentas ya vinculadas (si el cálculo ya
 * no da lo que se vio, no se fija). Un vínculo que falla corta los datos de cliente de esa cuenta.
 */
export async function applyBulk(tenantId: string, user: { id: number; name: string | null; email: string }, input: BulkInput): Promise<BulkResult[]> {
  const out: BulkResult[] = [];
  const accounts = new Map((await listAccounts(tenantId)).map((a) => [a.id, a]));
  const label = (id: string) => {
    const a = accounts.get(id);
    return a ? (a.name ?? formatCustomerId(a.customerId)) : 'Cuenta';
  };
  const failedClients = new Set<string>();

  // 1. Vínculos.
  for (const r of input.rows) {
    if (!r.client) continue;
    const acc = accounts.get(r.accountId);
    if (!acc) {
      out.push({ what: label(r.accountId), ok: false, message: 'Esa cuenta no existe.' });
      continue;
    }
    if ((acc.clientId ?? null) !== r.client.from) {
      out.push({ what: `${label(r.accountId)} · cliente`, ok: false, message: 'El cliente cambió mientras tanto: recarga y revísalo.' });
      failedClients.add(r.client.to);
      continue;
    }
    try {
      const res = await linkAccount(tenantId, acc.id, r.client.to);
      out.push({ what: `${label(r.accountId)} · cliente`, ok: res.ok, message: res.ok ? 'Vinculada.' : res.error });
      if (!res.ok) failedClients.add(r.client.to);
    } catch (e) {
      out.push({ what: `${label(r.accountId)} · cliente`, ok: false, message: errText(e, 'No se pudo vincular.') });
      failedClients.add(r.client.to);
    }
  }

  // 2. Seguir (con tope de cuentas nuevas por envío).
  // Revisor: una cuenta cuyo vínculo acaba de fallar no se empieza a seguir (gastaría cupo sin cliente).
  const linkFailed = new Set(input.rows.filter((r) => r.client && failedClients.has(r.client.to)).map((r) => r.accountId));
  for (const id of linkFailed) if (input.rows.some((r) => r.accountId === id && r.tracked)) out.push({ what: `${label(id)} · seguir`, ok: false, message: 'No se empieza a seguir: falló su vínculo con el cliente.' });
  const toTrack = input.rows.filter((r) => r.tracked !== undefined && !(r.tracked && linkFailed.has(r.accountId)) && accounts.get(r.accountId) && accounts.get(r.accountId)!.tracked !== r.tracked);
  const newOnes = toTrack.filter((r) => r.tracked).length;
  let scheduled = false;
  if (newOnes > MAX_NEW_TRACKED) {
    out.push({ what: 'Seguir', ok: false, message: `Como mucho ${MAX_NEW_TRACKED} cuentas nuevas de una vez (cada una gasta cupo de la API): no se ha cambiado «Seguir» en ninguna.` });
  } else {
    for (const r of toTrack) {
      try {
        const res = await setTracked(tenantId, r.accountId, Boolean(r.tracked), { schedule: false });
        out.push({ what: `${label(r.accountId)} · seguir`, ok: res.ok, message: res.ok ? (r.tracked ? 'Se descarga desde ahora.' : 'Deja de descargarse (lo guardado se queda).') : res.error });
        if (res.ok) scheduled = true;
      } catch (e) {
        out.push({ what: `${label(r.accountId)} · seguir`, ok: false, message: errText(e, 'No se pudo cambiar.') });
      }
    }
    if (scheduled) await syncSchedules(tenantId);
  }

  // 3 y 4. Gestor y código postal (por cliente) y CPL.
  const names = new Map((await db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.tenantId, tenantId))).map((c) => [c.id, c.name]));
  const services = clientServicesSource();
  const ctx = input.clients.some((c) => c.gestor) ? await routingContext(tenantId).catch(() => null) : null;
  const locs = await locationsByClient(tenantId, input.clients.filter((c) => c.postalCode).map((c) => c.clientId));
  const linkedNow = new Map((await listAccounts(tenantId)).map((a) => [a.id, a]));
  for (const c of input.clients) {
    const cname = names.get(c.clientId);
    if (!cname) {
      out.push({ what: 'Cliente', ok: false, message: 'Ese cliente no existe.' });
      continue;
    }
    if (failedClients.has(c.clientId)) {
      out.push({ what: cname, ok: false, message: 'No se ha tocado su ficha: falló el vínculo de su cuenta.' });
      continue;
    }
    if (c.gestor) {
      try {
        if (!services?.setResponsible) throw Object.assign(new Error('sin capacidad'), { userMessage: 'El gestor se cambia en la ficha del cliente (Operaciones).' });
        // Revisor: si no se puede leer el gestor actual, no se escribe a ciegas.
        const opts = ctx ? await ctx.options(c.clientId) : null;
        if (!opts) throw Object.assign(new Error('sin lectura del gestor'), { userMessage: 'No se pudo leer el gestor actual: no se ha cambiado. Inténtalo de nuevo.' });
        const current = opts.defaults.assigneeId ?? null;
        if (current !== c.gestor.from) out.push({ what: `${cname} · gestor`, ok: false, message: 'El gestor cambió mientras tanto: recarga y revísalo.' });
        else {
          await services.setResponsible(tenantId, c.clientId, ADS_SERVICE_KEY, c.gestor.to);
          out.push({ what: `${cname} · gestor`, ok: true, message: 'Gestor guardado.' });
        }
      } catch (e) {
        out.push({ what: `${cname} · gestor`, ok: false, message: errText(e, 'No se pudo guardar el gestor.') });
      }
    }
    if (c.postalCode) {
      try {
        const cp = cleanPostalCode(c.postalCode.to);
        const list = locs.get(c.clientId) ?? [];
        const main = mainLocation(list);
        if (!cp) out.push({ what: `${cname} · código postal`, ok: false, message: 'El código postal no es válido (5 cifras de una provincia española).' });
        else if ((main?.postalCode ?? null) !== c.postalCode.from) out.push({ what: `${cname} · código postal`, ok: false, message: 'El código postal cambió mientras tanto: recarga y revísalo.' });
        else {
          // Se actualiza el local principal (o el primero) sin tocar cuál es el principal; sin locales, se crea uno.
          if (main) await saveLocation(tenantId, c.clientId, { id: main.id, postalCode: cp });
          else await saveLocation(tenantId, c.clientId, { name: 'Local principal', postalCode: cp, isPrimary: true });
          out.push({ what: `${cname} · código postal`, ok: true, message: main ? 'Código postal guardado en su local.' : 'Creado su local principal con ese código postal.' });
        }
      } catch (e) {
        out.push({ what: `${cname} · código postal`, ok: false, message: errText(e, 'No se pudo guardar el código postal.') });
      }
    }
    if (c.cpl) {
      try {
        const p = await provisionalGoalPreview(tenantId, c.clientId);
        const anyAccount = [...linkedNow.values()].find((a) => a.clientId === c.clientId && !a.simulated);
        if (!p.ok) out.push({ what: `${cname} · CPL máximo`, ok: false, message: p.error });
        else if (Math.abs(p.cpl - c.cpl.seen) > 0.005) out.push({ what: `${cname} · CPL máximo`, ok: false, message: `El cálculo ya no da lo que viste (ahora ${p.cpl.toFixed(2)} en vez de ${c.cpl.seen.toFixed(2)}): recarga y revísalo.` });
        else if (!anyAccount) out.push({ what: `${cname} · CPL máximo`, ok: false, message: 'El cliente no tiene ninguna cuenta vinculada.' });
        else {
          const g = await setProvisionalGoal(tenantId, user, anyAccount.id);
          out.push({ what: `${cname} · CPL máximo`, ok: true, message: `Objetivo provisional fijado: ${g.cpl.toFixed(2)} ${g.currency ?? ''}`.trim() });
        }
      } catch (e) {
        out.push({ what: `${cname} · CPL máximo`, ok: false, message: errText(e, 'No se pudo fijar el objetivo.') });
      }
    }
  }
  return out;
}
