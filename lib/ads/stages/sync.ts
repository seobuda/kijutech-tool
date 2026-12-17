import 'server-only';

// Módulo Google Ads · Etapas de GoHighLevel — CONCILIACIÓN PERIÓDICA (ADS-17-SYNC, 17 dic 2026). Sin migración.
//
// Une las dos piezas que ya existían:
//  - readGhlOpportunities (lib/ads/opportunities/ghl.ts): lectura de GoHighLevel, SOLO LECTURA (oportunidades y envíos).
//  - reconcileStageLinks (lib/ads/stages/reconcile.ts): con evidencia única, rellena lead_link_id de eventos pendientes.
// Se llama UNA vez por pasada desde la purga diaria de leads (purgeLeadData, lib/ads/lead-store.ts), después de purgar los
// eventos caducados; nunca por envío ni por evento. Un envío que aún no está sincronizado sale 'pendiente_sincronizacion'
// y se reintenta en la pasada siguiente.
//
// Puertas, en este orden (ninguna se salta; si una falla, ese cliente no se lee):
//  1. Entorno: ADS_GHL_EVENTS_ENABLED=1 (el mismo interruptor del webhook). Apagado → no lee nada.
//  2. Calidad: consulta legal hecha + cliente autorizado (leadGate(...).quality, como el impacto por etapa).
//  3. Embudo configurado y encendido para el cliente.
//  4. Eventos pendientes (sin enlace, 'sin_envio' o 'no_encontrado'). Sin pendientes → no se llama a GoHighLevel.
//  5. Conexión de GoHighLevel del cliente en ESTA cuenta, con estado 'ok' y subcuenta de ESTE cliente y de ningún otro.
//  6. Lectura completa: sin truncar, con formularios leídos y sin aviso de páginas de formularios, y sin oportunidades ni
//     envíos sin contacto (con datos incompletos la unicidad no se puede garantizar → no se asocia nada).
// Evidencia (por oportunidad pendiente del embudo): el contacto de la oportunidad tiene EXACTAMENTE un envío y
// EXACTAMENTE una oportunidad (en toda la subcuenta). Nunca se infiere por correo ni por teléfono: solo el id de contacto
// que GoHighLevel pone en la oportunidad y en el envío, y solo en memoria. reconcileStageLinks vuelve a exigir unicidad,
// subcuenta, embudo, lead sincronizado, supresión y conflictos.
//
// Qué NO hace nunca: escribir en GoHighLevel ni en Google, cambiar la marca del lead, tocar subidas, encender nada, ni
// guardar el token, el contacto o los ids. El informe solo lleva conteos (apto para el registro del planificador).
// Funciones internas (server-only): quien llama ya está en un proceso del servidor de la cuenta.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageConfigs, adsLeadClients, clientConnections } from '@/lib/db/schema';
import { decrypt } from '@/lib/ai/encryption';
import { getLeadClient, getLeadSettings, legalOf, switchesOf } from '@/lib/ads/lead-store';
import { leadGate } from '@/lib/ads/lead-rules';
import { OppSourceError, readGhlOpportunities, type GhlRead } from '@/lib/ads/opportunities/ghl';
import type { OppRecord, SubmissionRef } from '@/lib/ads/opportunities/rules';
import {
  STAGE_RECONCILE_MAX_EVIDENCE,
  STAGE_RECONCILE_OUTCOMES,
  pendingStageLinkCount,
  pendingStageOpportunities,
  reconcileStageLinks,
  type StageLinkEvidence,
  type StageReconcileMode,
  type StageReconcileOutcome
} from '@/lib/ads/stages/reconcile';
import { stageEventsEnabled } from '@/lib/ads/stages/webhook';

// ── Contrato ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Por qué un cliente no llega a conciliarse en esta pasada. */
export type StageSyncClientSkip =
  | 'sin_calidad'
  | 'sin_embudo'
  | 'sin_pendientes'
  | 'sin_conexion'
  | 'conexion_con_error'
  | 'subcuenta_ajena'
  | 'token_ilegible'
  | 'sin_permiso'
  | 'error_lectura'
  | 'truncado'
  | 'formularios_incompletos'
  | 'datos_incompletos'
  | 'tope_clientes'
  | 'error';

export const STAGE_SYNC_CLIENT_SKIPS: readonly StageSyncClientSkip[] = [
  'sin_calidad',
  'sin_embudo',
  'sin_pendientes',
  'sin_conexion',
  'conexion_con_error',
  'subcuenta_ajena',
  'token_ilegible',
  'sin_permiso',
  'error_lectura',
  'truncado',
  'formularios_incompletos',
  'datos_incompletos',
  'tope_clientes',
  'error'
];

/** Por qué una oportunidad pendiente no genera evidencia (se decide en memoria, antes de la conciliación). */
export type StageSyncEvidenceSkip = 'sin_contacto' | 'contacto_ambiguo' | 'envio_no_unico' | 'oportunidad_no_unica' | 'id_invalido';

export const STAGE_SYNC_EVIDENCE_SKIPS: readonly StageSyncEvidenceSkip[] = ['sin_contacto', 'contacto_ambiguo', 'envio_no_unico', 'oportunidad_no_unica', 'id_invalido'];

export type StageSyncReport = {
  state: 'apagado' | 'ok';
  mode: StageReconcileMode;
  /** Clientes con embudo encendido y autorización (candidatos) y clientes que se leyeron en GoHighLevel. */
  clients: { candidates: number; read: number; skipped: Record<StageSyncClientSkip, number> };
  /** Oportunidades leídas con eventos pendientes en un embudo encendido. */
  pendingOpportunities: number;
  evidenceSkipped: Record<StageSyncEvidenceSkip, number>;
  /** Evidencias entregadas a reconcileStageLinks. */
  evidence: number;
  outcomes: Record<StageReconcileOutcome, number>;
  /** aplicar: eventos enlazados; simular: eventos que se enlazarían. */
  linkedEvents: number;
  note: string;
};

/** Conexión tal como se entrega al lector: subcuenta y secreto CIFRADO (el token solo se descifra dentro del lector). */
export type StageSyncConnection = { locationId: string; enc: string; iv: string };
/** Lector de GoHighLevel. Por defecto descifra el token y llama a readGhlOpportunities; las pruebas inyectan fixtures. */
export type StageSyncReader = (conn: StageSyncConnection, opts: { since: Date; now: Date }) => Promise<GhlRead>;

export type StageSyncDeps = {
  env?: Record<string, string | undefined>;
  reader?: StageSyncReader;
  mode?: StageReconcileMode;
};

/** Clientes como mucho por pasada (una lectura de GoHighLevel por cliente con pendientes). */
export const STAGE_SYNC_MAX_CLIENTS = 50;
/** Ventana de envíos que se leen para comprobar que el contacto tiene uno solo. */
export const STAGE_SYNC_WINDOW_DAYS = 400;

const DAY = 86_400_000;
const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const FORMS_PAGE_WARNING = /formularios/i;

class SyncSkip extends Error {
  constructor(public readonly skip: StageSyncClientSkip) {
    super(skip);
  }
}

const zeros = <K extends string>(keys: readonly K[]): Record<K, number> => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

// ── Piezas puras (exportadas para las pruebas) ───────────────────────────────────────────────────────────────────────

/** ¿La lectura sirve para afirmar unicidad? null si sí; si no, el motivo. */
export function readCompleteness(read: GhlRead): null | 'truncado' | 'formularios_incompletos' | 'datos_incompletos' {
  if (!read || !Array.isArray(read.records)) return 'datos_incompletos';
  if (read.truncated) return 'truncado';
  if (!Array.isArray(read.submissions)) return 'formularios_incompletos';
  if ((read.warnings ?? []).some((w) => FORMS_PAGE_WARNING.test(w))) return 'formularios_incompletos';
  // Sin contacto no se puede saber a quién pertenece: otra oportunidad o envío podría ser de la misma persona.
  if (read.records.some((r) => !r.contactKey)) return 'datos_incompletos';
  if (read.submissions.some((s) => !s.contactKey)) return 'datos_incompletos';
  return null;
}

/**
 * Construye la evidencia de las oportunidades pendientes. `pending`: embudo → ids de oportunidad con eventos pendientes.
 * Exige, por contacto, un único envío y una única oportunidad en toda la subcuenta. Nunca elige entre candidatas.
 */
export function buildStageLinkEvidence(input: { locationId: string; records: OppRecord[]; submissions: SubmissionRef[]; pending: Map<string, Set<string>> }): {
  evidence: StageLinkEvidence[];
  skipped: Record<StageSyncEvidenceSkip, number>;
  pending: number;
} {
  const skipped = zeros(STAGE_SYNC_EVIDENCE_SKIPS);
  const contactsByOpp = new Map<string, Set<string>>();
  const oppsByContact = new Map<string, Set<string>>();
  for (const r of input.records) {
    if (!r.contactKey) continue;
    (contactsByOpp.get(r.key) ?? contactsByOpp.set(r.key, new Set()).get(r.key)!).add(r.contactKey);
    (oppsByContact.get(r.contactKey) ?? oppsByContact.set(r.contactKey, new Set()).get(r.contactKey)!).add(r.key);
  }
  const subsByContact = new Map<string, Set<string>>();
  for (const s of input.submissions) {
    if (!s.contactKey) continue;
    (subsByContact.get(s.contactKey) ?? subsByContact.set(s.contactKey, new Set()).get(s.contactKey)!).add(s.ref);
  }
  const evidence: StageLinkEvidence[] = [];
  const seen = new Set<string>();
  let pending = 0;
  for (const r of input.records) {
    if (!r.pipelineId || !input.pending.get(r.pipelineId)?.has(r.key)) continue;
    const k = `${r.pipelineId}\u0000${r.key}`;
    if (seen.has(k)) continue;
    seen.add(k);
    pending++;
    if (!ID_RE.test(r.key) || !ID_RE.test(r.pipelineId) || !ID_RE.test(input.locationId)) {
      skipped.id_invalido++;
      continue;
    }
    const contacts = contactsByOpp.get(r.key);
    if (!contacts || contacts.size === 0) {
      skipped.sin_contacto++;
      continue;
    }
    if (contacts.size > 1) {
      skipped.contacto_ambiguo++;
      continue;
    }
    const contact = [...contacts][0];
    const subs = [...(subsByContact.get(contact) ?? [])];
    if (subs.length !== 1) {
      skipped.envio_no_unico++;
      continue;
    }
    const opps = [...(oppsByContact.get(contact) ?? [])];
    if (opps.length !== 1 || opps[0] !== r.key) {
      skipped.oportunidad_no_unica++;
      continue;
    }
    if (!ID_RE.test(subs[0])) {
      skipped.id_invalido++;
      continue;
    }
    // Solo ids de la subcuenta: el contacto no sale de esta función.
    evidence.push({ locationId: input.locationId, pipelineId: r.pipelineId, opportunityId: r.key, submissionIds: subs, opportunityIds: opps });
  }
  return { evidence, skipped, pending };
}

// ── Base de datos ─────────────────────────────────────────────────────────────────────────────────────────────────────

const defaultReader: StageSyncReader = async (conn, opts) => {
  let token: string | null = null;
  try {
    token = decrypt(conn.enc, conn.iv);
  } catch {
    token = null;
  }
  if (!token) throw new SyncSkip('token_ilegible');
  // El token vive solo dentro de esta llamada; no se devuelve ni se registra.
  return readGhlOpportunities(token, conn.locationId, { since: opts.since, now: opts.now, pipelineId: null, crossWithForms: true });
};

/** Conexión de GoHighLevel del cliente en ESTA cuenta, vigente y con una subcuenta que no comparte ningún otro cliente. */
async function ownConnection(tenantId: string, clientId: string): Promise<StageSyncConnection> {
  const [c] = await db
    .select({ externalId: clientConnections.externalId, enc: clientConnections.secretEncrypted, iv: clientConnections.secretIv, status: clientConnections.status })
    .from(clientConnections)
    .where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel')))
    .limit(1);
  if (!c || !c.externalId) throw new SyncSkip('sin_conexion');
  if (c.status !== 'ok') throw new SyncSkip('conexion_con_error');
  const owners = await db
    .select({ tenantId: clientConnections.tenantId, clientId: clientConnections.clientId })
    .from(clientConnections)
    .where(and(eq(clientConnections.kind, 'gohighlevel'), eq(clientConnections.externalId, c.externalId)))
    .limit(2);
  if (owners.length !== 1 || owners[0].tenantId !== tenantId || owners[0].clientId !== clientId) throw new SyncSkip('subcuenta_ajena');
  return { locationId: c.externalId, enc: c.enc, iv: c.iv };
}

type ClientResult = { read: boolean; pending: number; skipped: Record<StageSyncEvidenceSkip, number>; evidence: number; outcomes: Record<StageReconcileOutcome, number>; linkedEvents: number };

async function syncClient(tenantId: string, clientId: string, pipelineIds: string[], reader: StageSyncReader, mode: StageReconcileMode, now: Date): Promise<ClientResult> {
  const counts = await pendingStageLinkCount(tenantId, clientId);
  if (counts.events <= 0) throw new SyncSkip('sin_pendientes');
  const conn = await ownConnection(tenantId, clientId);

  let read: GhlRead;
  try {
    read = await reader(conn, { since: new Date(now.getTime() - STAGE_SYNC_WINDOW_DAYS * DAY), now });
  } catch (e) {
    if (e instanceof SyncSkip) throw e;
    if (e instanceof OppSourceError) throw new SyncSkip(e.code === 'sin_permiso' ? 'sin_permiso' : 'error_lectura');
    throw new SyncSkip('error_lectura');
  }
  const incomplete = readCompleteness(read);
  if (incomplete) throw new SyncSkip(incomplete);

  // Solo las oportunidades del embudo que tienen eventos pendientes (subconjunto de lo leído, sin revelar nada nuevo).
  const pending = new Map<string, Set<string>>();
  for (const pipelineId of pipelineIds) {
    const keys = [...new Set(read.records.filter((r) => r.pipelineId === pipelineId).map((r) => r.key))];
    const found = new Set<string>();
    for (let i = 0; i < keys.length; i += STAGE_RECONCILE_MAX_EVIDENCE) {
      for (const id of await pendingStageOpportunities(tenantId, clientId, pipelineId, keys.slice(i, i + STAGE_RECONCILE_MAX_EVIDENCE))) found.add(id);
    }
    if (found.size) pending.set(pipelineId, found);
  }
  const built = buildStageLinkEvidence({ locationId: conn.locationId, records: read.records, submissions: read.submissions ?? [], pending });
  const outcomes = zeros(STAGE_RECONCILE_OUTCOMES);
  let linkedEvents = 0;
  for (let i = 0; i < built.evidence.length; i += STAGE_RECONCILE_MAX_EVIDENCE) {
    const r = await reconcileStageLinks(tenantId, clientId, built.evidence.slice(i, i + STAGE_RECONCILE_MAX_EVIDENCE), { mode });
    for (const o of STAGE_RECONCILE_OUTCOMES) outcomes[o] += r.outcomes[o];
    linkedEvents += r.linkedEvents;
  }
  return { read: true, pending: built.pending, skipped: built.skipped, evidence: built.evidence.length, outcomes, linkedEvents };
}

/**
 * Concilia los eventos de etapa pendientes de todos los clientes de una cuenta con evidencia leída de GoHighLevel. Una
 * pasada por llamada. Por defecto SIMULA; la purga diaria la llama con `mode: 'aplicar'` (solo enlaza eventos con su lead).
 * Un fallo de un cliente no detiene a los demás ni sale con detalle: se cuenta como 'error'.
 */
export async function syncStageLinks(tenantId: string, now: Date = new Date(), deps: StageSyncDeps = {}): Promise<StageSyncReport> {
  const mode: StageReconcileMode = deps.mode === 'aplicar' ? 'aplicar' : 'simular';
  const report: StageSyncReport = {
    state: 'apagado',
    mode,
    clients: { candidates: 0, read: 0, skipped: zeros(STAGE_SYNC_CLIENT_SKIPS) },
    pendingOpportunities: 0,
    evidenceSkipped: zeros(STAGE_SYNC_EVIDENCE_SKIPS),
    evidence: 0,
    outcomes: zeros(STAGE_RECONCILE_OUTCOMES),
    linkedEvents: 0,
    note:
      mode === 'aplicar'
        ? 'Solo se enlazan eventos de etapa con su lead; GoHighLevel solo se lee. No cambia marcas, subidas ni nada en Google.'
        : 'Simulación: no se escribe nada; GoHighLevel solo se lee.'
  };
  if (!stageEventsEnabled(deps.env ?? process.env)) return report;
  report.state = 'ok';
  const reader = deps.reader ?? defaultReader;

  // Candidatos: embudos encendidos de clientes autorizados, siempre dentro de la cuenta.
  const rows = await db
    .select({ clientId: adsGhlStageConfigs.clientId, pipelineId: adsGhlStageConfigs.pipelineId })
    .from(adsGhlStageConfigs)
    .innerJoin(adsLeadClients, and(eq(adsLeadClients.tenantId, adsGhlStageConfigs.tenantId), eq(adsLeadClients.clientId, adsGhlStageConfigs.clientId)))
    .where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.enabled, true), eq(adsLeadClients.authorized, true)));
  const byClient = new Map<string, string[]>();
  for (const r of rows) byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), r.pipelineId]);
  const clientIds = [...byClient.keys()].sort();
  report.clients.candidates = clientIds.length;
  if (!clientIds.length) return report;

  const legal = legalOf(await getLeadSettings(tenantId));
  for (let i = 0; i < clientIds.length; i++) {
    const clientId = clientIds[i];
    if (i >= STAGE_SYNC_MAX_CLIENTS) {
      report.clients.skipped.tope_clientes++;
      continue;
    }
    try {
      if (!leadGate(legal, switchesOf(await getLeadClient(tenantId, clientId))).quality) throw new SyncSkip('sin_calidad');
      const pipelineIds = byClient.get(clientId) ?? [];
      if (!pipelineIds.length) throw new SyncSkip('sin_embudo');
      const r = await syncClient(tenantId, clientId, pipelineIds, reader, mode, now);
      report.clients.read++;
      report.pendingOpportunities += r.pending;
      for (const k of STAGE_SYNC_EVIDENCE_SKIPS) report.evidenceSkipped[k] += r.skipped[k];
      report.evidence += r.evidence;
      for (const o of STAGE_RECONCILE_OUTCOMES) report.outcomes[o] += r.outcomes[o];
      report.linkedEvents += r.linkedEvents;
    } catch (e) {
      if (e instanceof SyncSkip) {
        report.clients.skipped[e.skip]++;
        continue;
      }
      // Sin detalle (puede llevar ids): solo el tipo de error al registro.
      console.error('[ads/stages/sync] fallo al conciliar un cliente', e instanceof Error ? e.name : 'desconocido');
      report.clients.skipped.error++;
    }
  }
  return report;
}
