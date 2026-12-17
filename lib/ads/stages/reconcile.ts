import 'server-only';

// Módulo Google Ads · Etapas de GoHighLevel — CONCILIACIÓN DE ENLACES (ADS-17-LINKS, 17 dic 2026). Sin migración.
//
// Problema que resuelve (caso frecuente):
//  - El webhook firmado de Marketplace no trae el envío del formulario: el evento se guarda con match 'sin_envio' y sin
//    lead_link_id (lib/ads/stages/store.ts, puerta 5).
//  - El workflow puede mandar el submissionId ANTES de que la sincronización de formularios cree el lead en client_leads:
//    el evento queda 'no_encontrado'. Como el envío no se guarda (ni en claro ni pseudónimo), ya no se puede reintentar solo.
//
// Qué hace: recibe EVIDENCIA de GoHighLevel, ya obtenida en el servidor por quien sincroniza (nunca desde el navegador),
// de que una oportunidad y un envío de formulario se corresponden de forma ÚNICA dentro del mismo cliente, subcuenta y
// embudo. Con ella, y solo con datos locales, rellena lead_link_id (match 'exacto') en los eventos pendientes de esa
// oportunidad. Por defecto SIMULA (no escribe); escribir exige mode: 'aplicar'.
//
// Qué NO hace nunca: llamar a GoHighLevel ni a Google, cambiar la marca del lead (ads_lead_links.stage / stage_source),
// tocar subidas offline, crear leads o enlaces, borrar nada, ni resolver un conflicto eligiendo uno de dos. Solo actualiza
// ads_ghl_stage_events.lead_link_id y .match de eventos sin enlace con match 'sin_envio' o 'no_encontrado'.
//
// Puertas (ninguna se salta):
//  1. Cliente de la cuenta (tenant) y autorizado para leads en Ads. Si no, error o todo 'no_autorizado'.
//  2. Evidencia de contrato cerrado: solo locationId, pipelineId, opportunityId, submissionIds, opportunityIds (cualquier
//     otra clave → 'invalido', así no entra un correo o un teléfono por descuido). Unicidad: GoHighLevel asocia
//     exactamente UN envío a la oportunidad y exactamente ESA oportunidad al envío; si no → 'no_unico'.
//  3. Lote: la misma oportunidad con dos envíos distintos, o el mismo envío con dos oportunidades → 'ambiguo' para todas.
//  4. Subcuenta: conectada a ESTE cliente y a ningún otro en toda la base → si no, 'subcuenta_ajena'.
//  5. Embudo configurado y encendido para el cliente → si no, 'embudo_no_configurado'.
//  6. Lead: envío exacto (gohighlevel) en client_leads del cliente con su ads_lead_links. Ninguno → 'pendiente_sincronizacion'
//     (se reintenta en la siguiente pasada); dos → 'ambiguo'; suprimido → 'suprimido' (no se enlaza).
//  7. Conflictos: la oportunidad ya enlazada a otro lead, o el lead ya enlazado a otra oportunidad → 'ambiguo'.
//  Todo dentro de una transacción con el MISMO orden de candados que la ingesta: primero la oportunidad (advisory, misma
//  clave) y después la fila de ads_lead_links (FOR NO KEY UPDATE, lockStageLink de store.ts), releída tras bloquearla.
//  Así una conciliación y una ingesta exacta de OTRA oportunidad hacia el mismo lead se serializan (la segunda ve a la
//  primera → 'ambiguo'), y una supresión (suppressLink actualiza esa fila) o espera o se ve.
//
// Privacidad: el informe solo lleva conteos y la posición de cada evidencia en la entrada; ni oportunidad, ni envío, ni
// subcuenta, ni id de enlace. Es serializable y apto para una pantalla. Las funciones de este archivo son internas
// (server-only): quien las llame comprueba antes el permiso (edit para aplicar) con su guard.
//
// Sin verificar: de qué llamada de GoHighLevel sale la evidencia (oportunidad → contacto → envíos del formulario); la
// unicidad la debe establecer quien la construye con TODAS las candidatas que devuelva GoHighLevel.
//
// Subcuenta: la clave de la oportunidad lleva la subcuenta de la evidencia (stageOpportunityKey). pendingStageOpportunities
// usa la subcuenta conectada AHORA al cliente: tras una reconexión, los pendientes de la anterior no se mezclan.
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageConfigs, adsGhlStageEvents, adsLeadClients, adsLeadLinks, clientConnections, clientLeads, clients } from '@/lib/db/schema';
import { AdsStageError, lockStageLink, stageOpportunityKey } from '@/lib/ads/stages/store';

// ── Contrato ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Evidencia de GoHighLevel (construida en el servidor). Los id son de la subcuenta; nunca datos de contacto. */
export type StageLinkEvidence = {
  locationId: string;
  pipelineId: string;
  opportunityId: string;
  /** TODOS los envíos de formulario que GoHighLevel asocia a la oportunidad (por su contacto). Debe quedar uno. */
  submissionIds: string[];
  /** TODAS las oportunidades del embudo que GoHighLevel asocia a ese envío. Debe quedar solo opportunityId. */
  opportunityIds: string[];
};

export type StageReconcileOutcome =
  | 'enlazado'
  | 'ya_enlazado'
  | 'pendiente_sincronizacion'
  | 'sin_eventos'
  | 'suprimido'
  | 'ambiguo'
  | 'no_unico'
  | 'invalido'
  | 'duplicado'
  | 'subcuenta_ajena'
  | 'embudo_no_configurado'
  | 'no_autorizado';

export const STAGE_RECONCILE_OUTCOMES: readonly StageReconcileOutcome[] = [
  'enlazado',
  'ya_enlazado',
  'pendiente_sincronizacion',
  'sin_eventos',
  'suprimido',
  'ambiguo',
  'no_unico',
  'invalido',
  'duplicado',
  'subcuenta_ajena',
  'embudo_no_configurado',
  'no_autorizado'
];

export type StageReconcileMode = 'simular' | 'aplicar';

export type StageReconcileReport = {
  mode: StageReconcileMode;
  received: number;
  outcomes: Record<StageReconcileOutcome, number>;
  /** aplicar: eventos enlazados de verdad; simular: eventos que se enlazarían. */
  linkedEvents: number;
  /** Una fila por evidencia, en el orden de entrada. Sin identificadores. */
  items: { index: number; outcome: StageReconcileOutcome; events: number }[];
  note: string;
};

export const STAGE_RECONCILE_MAX_EVIDENCE = 500;
export const STAGE_RECONCILE_MAX_CANDIDATES = 20;
/** Matches que la conciliación puede completar. 'ambiguo' y 'heredado'/'exacto' no se tocan. */
export const STAGE_RECONCILE_PENDING = ['sin_envio', 'no_encontrado'] as const;

const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVIDENCE_KEYS = new Set(['locationId', 'pipelineId', 'opportunityId', 'submissionIds', 'opportunityIds']);

// ── Piezas puras (exportadas para las pruebas) ───────────────────────────────────────────────────────────────────────

export type CheckedEvidence =
  | { ok: true; value: { locationId: string; pipelineId: string; opportunityId: string; submissionId: string } }
  | { ok: false; outcome: 'invalido' | 'no_unico' };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);

/** Valida una evidencia y exige la coincidencia única en los dos sentidos. Nunca elige entre candidatas. */
export function checkLinkEvidence(raw: unknown): CheckedEvidence {
  if (!isObj(raw)) return { ok: false, outcome: 'invalido' };
  for (const k of Object.keys(raw)) if (!EVIDENCE_KEYS.has(k)) return { ok: false, outcome: 'invalido' };
  const { locationId, pipelineId, opportunityId, submissionIds, opportunityIds } = raw;
  if (!isId(locationId) || !isId(pipelineId) || !isId(opportunityId)) return { ok: false, outcome: 'invalido' };
  for (const list of [submissionIds, opportunityIds]) {
    if (!Array.isArray(list) || list.length > STAGE_RECONCILE_MAX_CANDIDATES || !list.every(isId)) return { ok: false, outcome: 'invalido' };
  }
  const subs = new Set(submissionIds as string[]);
  const opps = new Set(opportunityIds as string[]);
  if (subs.size !== 1 || opps.size !== 1 || !opps.has(opportunityId)) return { ok: false, outcome: 'no_unico' };
  return { ok: true, value: { locationId, pipelineId, opportunityId, submissionId: [...subs][0] } };
}

/**
 * Comprueba el lote entero: devuelve, por posición, 'ambiguo' (conflicto dentro del lote), 'duplicado' (repetición exacta
 * de una anterior) o null (sigue). Las claves incluyen subcuenta y embudo para no cruzar contextos.
 */
export function batchConflicts(items: ({ locationId: string; pipelineId: string; opportunityId: string; submissionId: string } | null)[]): ('ambiguo' | 'duplicado' | null)[] {
  const subsByOpp = new Map<string, Set<string>>();
  const oppsBySub = new Map<string, Set<string>>();
  const k = (...p: string[]) => p.join('\u0000');
  for (const it of items) {
    if (!it) continue;
    const ok = k(it.locationId, it.pipelineId, it.opportunityId);
    const sk = k(it.locationId, it.submissionId);
    (subsByOpp.get(ok) ?? subsByOpp.set(ok, new Set()).get(ok)!).add(it.submissionId);
    (oppsBySub.get(sk) ?? oppsBySub.set(sk, new Set()).get(sk)!).add(k(it.pipelineId, it.opportunityId));
  }
  const seen = new Set<string>();
  return items.map((it) => {
    if (!it) return null;
    if (subsByOpp.get(k(it.locationId, it.pipelineId, it.opportunityId))!.size > 1) return 'ambiguo';
    if (oppsBySub.get(k(it.locationId, it.submissionId))!.size > 1) return 'ambiguo';
    const full = k(it.locationId, it.pipelineId, it.opportunityId, it.submissionId);
    if (seen.has(full)) return 'duplicado';
    seen.add(full);
    return null;
  });
}

function emptyOutcomes(): Record<StageReconcileOutcome, number> {
  return Object.fromEntries(STAGE_RECONCILE_OUTCOMES.map((o) => [o, 0])) as Record<StageReconcileOutcome, number>;
}

// ── Base de datos ─────────────────────────────────────────────────────────────────────────────────────────────────────

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function requireOwnClient(tenantId: string, clientId: string): Promise<void> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId) || typeof clientId !== 'string' || !UUID.test(clientId)) throw new AdsStageError('Cliente no encontrado.');
  const [c] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  if (!c) throw new AdsStageError('Cliente no encontrado.');
}

/** La subcuenta es de este cliente y de ningún otro (mismo criterio que la ingesta). */
async function locationIsClients(tenantId: string, clientId: string, locationId: string): Promise<boolean> {
  const owners = await db
    .select({ tenantId: clientConnections.tenantId, clientId: clientConnections.clientId })
    .from(clientConnections)
    .where(and(eq(clientConnections.kind, 'gohighlevel'), eq(clientConnections.externalId, locationId)))
    .limit(2);
  return owners.length === 1 && owners[0].tenantId === tenantId && owners[0].clientId === clientId;
}

async function enabledConfigId(tenantId: string, clientId: string, pipelineId: string): Promise<string | null> {
  const [c] = await db
    .select({ id: adsGhlStageConfigs.id, enabled: adsGhlStageConfigs.enabled })
    .from(adsGhlStageConfigs)
    .where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId), eq(adsGhlStageConfigs.pipelineId, pipelineId)))
    .limit(1);
  return c?.enabled ? c.id : null;
}

/** Concilia UNA oportunidad dentro de su transacción. Devuelve el resultado y los eventos (enlazados o que se enlazarían). */
async function reconcileOne(
  tx: Tx,
  tenantId: string,
  clientId: string,
  configId: string,
  locationId: string,
  opportunityId: string,
  submissionId: string,
  apply: boolean
): Promise<{ outcome: StageReconcileOutcome; events: number }> {
  const oppKey = stageOpportunityKey(clientId, locationId, opportunityId);
  // Mismo candado que ingestStageEvent: la ingesta y la conciliación de una oportunidad no se cruzan.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${clientId}), hashtext(${oppKey}))`);

  const events = await tx
    .select({ id: adsGhlStageEvents.id, configId: adsGhlStageEvents.configId, leadLinkId: adsGhlStageEvents.leadLinkId, match: adsGhlStageEvents.match })
    .from(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId), eq(adsGhlStageEvents.opportunityKey, oppKey)));
  if (!events.length) return { outcome: 'sin_eventos', events: 0 };

  const rows = await tx
    .select({ id: adsLeadLinks.id })
    .from(clientLeads)
    .innerJoin(adsLeadLinks, and(eq(adsLeadLinks.leadId, clientLeads.id), eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, clientId)))
    .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), eq(clientLeads.provider, 'gohighlevel'), eq(clientLeads.externalId, submissionId)))
    .limit(2);
  if (rows.length > 1) return { outcome: 'ambiguo', events: 0 };
  if (!rows.length) return { outcome: 'pendiente_sincronizacion', events: 0 };

  // Fila del enlace bloqueada y releída (mismo bloqueo que la ingesta y que el UPDATE de suppressLink).
  const link = await lockStageLink(tx, tenantId, clientId, rows[0].id);
  if (!link) return { outcome: 'pendiente_sincronizacion', events: 0 };
  if (link.suppressed) return { outcome: 'suprimido', events: 0 };

  const prior = new Set(events.map((e) => e.leadLinkId).filter((x): x is string => Boolean(x)));
  if ([...prior].some((id) => id !== link.id)) return { outcome: 'ambiguo', events: 0 };
  const [other] = await tx
    .select({ id: adsGhlStageEvents.id })
    .from(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId), eq(adsGhlStageEvents.leadLinkId, link.id), ne(adsGhlStageEvents.opportunityKey, oppKey)))
    .limit(1);
  if (other) return { outcome: 'ambiguo', events: 0 };

  const pending = events.filter((e) => e.configId === configId && e.leadLinkId === null && (STAGE_RECONCILE_PENDING as readonly string[]).includes(e.match));
  if (!pending.length) {
    if (prior.has(link.id)) return { outcome: 'ya_enlazado', events: 0 };
    // Solo quedan eventos marcados 'ambiguo' (o de otro embudo): no se resuelven aquí.
    return { outcome: events.some((e) => e.match === 'ambiguo') ? 'ambiguo' : 'sin_eventos', events: 0 };
  }
  if (!apply) return { outcome: 'enlazado', events: pending.length };

  const updated = await tx
    .update(adsGhlStageEvents)
    .set({ leadLinkId: link.id, match: 'exacto' })
    .where(
      and(
        eq(adsGhlStageEvents.tenantId, tenantId),
        eq(adsGhlStageEvents.clientId, clientId),
        eq(adsGhlStageEvents.opportunityKey, oppKey),
        inArray(
          adsGhlStageEvents.id,
          pending.map((e) => e.id)
        ),
        isNull(adsGhlStageEvents.leadLinkId),
        inArray(adsGhlStageEvents.match, [...STAGE_RECONCILE_PENDING])
      )
    )
    .returning({ id: adsGhlStageEvents.id });
  return { outcome: updated.length ? 'enlazado' : 'ya_enlazado', events: updated.length };
}

/**
 * Concilia eventos de etapa pendientes con sus leads de Ads a partir de evidencia única de GoHighLevel. Interna
 * (server-only): el llamante ya comprobó el permiso. Por defecto simula; `mode: 'aplicar'` escribe solo lead_link_id y match.
 */
export async function reconcileStageLinks(
  tenantId: string,
  clientId: string,
  evidence: unknown,
  opts: { mode?: StageReconcileMode } = {}
): Promise<StageReconcileReport> {
  const mode: StageReconcileMode = opts.mode === 'aplicar' ? 'aplicar' : 'simular';
  await requireOwnClient(tenantId, clientId);
  if (!Array.isArray(evidence)) throw new AdsStageError('La evidencia debe ser una lista.');
  if (evidence.length > STAGE_RECONCILE_MAX_EVIDENCE) throw new AdsStageError(`Como mucho ${STAGE_RECONCILE_MAX_EVIDENCE} evidencias por pasada.`);

  const outcomes = emptyOutcomes();
  const items: StageReconcileReport['items'] = [];
  const note =
    mode === 'aplicar'
      ? 'Solo se enlazan eventos de etapa con su lead; no cambia marcas, subidas ni nada en GoHighLevel o Google.'
      : 'Simulación: no se escribe nada.';
  const finish = (): StageReconcileReport => {
    for (const it of items) outcomes[it.outcome]++;
    return { mode, received: evidence.length, outcomes, linkedEvents: items.reduce((n, it) => n + (it.outcome === 'enlazado' ? it.events : 0), 0), items, note };
  };

  const [auth] = await db.select({ authorized: adsLeadClients.authorized }).from(adsLeadClients).where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.clientId, clientId))).limit(1);
  if (!auth?.authorized) {
    evidence.forEach((_, index) => items.push({ index, outcome: 'no_autorizado', events: 0 }));
    return finish();
  }

  const checked = evidence.map(checkLinkEvidence);
  const conflicts = batchConflicts(checked.map((c) => (c.ok ? c.value : null)));
  const locCache = new Map<string, boolean>();
  const cfgCache = new Map<string, string | null>();

  for (let index = 0; index < checked.length; index++) {
    const c = checked[index];
    if (!c.ok) {
      items.push({ index, outcome: c.outcome, events: 0 });
      continue;
    }
    if (conflicts[index]) {
      items.push({ index, outcome: conflicts[index]!, events: 0 });
      continue;
    }
    const v = c.value;
    if (!locCache.has(v.locationId)) locCache.set(v.locationId, await locationIsClients(tenantId, clientId, v.locationId));
    if (!locCache.get(v.locationId)) {
      items.push({ index, outcome: 'subcuenta_ajena', events: 0 });
      continue;
    }
    if (!cfgCache.has(v.pipelineId)) cfgCache.set(v.pipelineId, await enabledConfigId(tenantId, clientId, v.pipelineId));
    const configId = cfgCache.get(v.pipelineId);
    if (!configId) {
      items.push({ index, outcome: 'embudo_no_configurado', events: 0 });
      continue;
    }
    const r = await db.transaction((tx) => reconcileOne(tx, tenantId, clientId, configId, v.locationId, v.opportunityId, v.submissionId, mode === 'aplicar'));
    items.push({ index, ...r });
  }
  return finish();
}

/**
 * De las oportunidades que el llamante YA conoce (las acaba de listar en GoHighLevel), cuáles tienen eventos de etapa
 * sin enlazar en ese embudo. Sirve para pedir a GoHighLevel solo la evidencia necesaria. Devuelve un subconjunto de la
 * entrada (no revela nada nuevo); uso solo en el servidor, nunca hacia el navegador.
 */
export async function pendingStageOpportunities(tenantId: string, clientId: string, pipelineId: string, opportunityIds: string[]): Promise<string[]> {
  await requireOwnClient(tenantId, clientId);
  if (!isId(pipelineId)) throw new AdsStageError('Embudo no válido.');
  if (!Array.isArray(opportunityIds) || opportunityIds.length > STAGE_RECONCILE_MAX_EVIDENCE) throw new AdsStageError(`Como mucho ${STAGE_RECONCILE_MAX_EVIDENCE} oportunidades por consulta.`);
  const ids = [...new Set(opportunityIds.filter(isId))];
  if (!ids.length) return [];
  const configId = await enabledConfigId(tenantId, clientId, pipelineId);
  if (!configId) return [];
  // Subcuenta conectada ahora al cliente (y solo a él): las oportunidades que se preguntan son de esa subcuenta.
  const [conn] = await db
    .select({ locationId: clientConnections.externalId })
    .from(clientConnections)
    .where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel')))
    .limit(1);
  const locationId = conn?.locationId;
  if (!isId(locationId) || !(await locationIsClients(tenantId, clientId, locationId))) return [];
  const byKey = new Map(ids.map((id) => [stageOpportunityKey(clientId, locationId, id), id]));
  const rows = await db
    .selectDistinct({ key: adsGhlStageEvents.opportunityKey })
    .from(adsGhlStageEvents)
    .where(
      and(
        eq(adsGhlStageEvents.tenantId, tenantId),
        eq(adsGhlStageEvents.clientId, clientId),
        eq(adsGhlStageEvents.configId, configId),
        isNull(adsGhlStageEvents.leadLinkId),
        inArray(adsGhlStageEvents.match, [...STAGE_RECONCILE_PENDING]),
        inArray(adsGhlStageEvents.opportunityKey, [...byKey.keys()])
      )
    );
  return rows.map((r) => byKey.get(r.key)!).filter(Boolean);
}

/** Cuántos eventos del cliente esperan enlace (para decidir si merece la pena pedir evidencia). Sin identificadores. */
export async function pendingStageLinkCount(tenantId: string, clientId: string): Promise<{ events: number; opportunities: number }> {
  await requireOwnClient(tenantId, clientId);
  const [r] = await db
    .select({ events: sql<number>`count(*)::int`, opportunities: sql<number>`count(distinct ${adsGhlStageEvents.opportunityKey})::int` })
    .from(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId), isNull(adsGhlStageEvents.leadLinkId), inArray(adsGhlStageEvents.match, [...STAGE_RECONCILE_PENDING])));
  return { events: Number(r?.events ?? 0), opportunities: Number(r?.opportunities ?? 0) };
}
