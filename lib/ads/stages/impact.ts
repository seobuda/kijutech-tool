import 'server-only';

// Módulo Google Ads · impacto de las etapas de GoHighLevel por cuenta, campaña y formulario (ADS-17-BRIDGE, 17 dic 2026).
//
// Cruza los eventos de etapa guardados (ads_ghl_stage_events, migración 0115) con el enlace lead ↔ clic (ads_lead_links)
// y el lead del núcleo (client_leads) para repartir cada oportunidad en su segmento atribuido, y analiza cada segmento con
// `stageReport` (lib/ads/stages/model.ts), el mismo motor del informe general. SOLO LEE: no cambia la marca de ningún
// lead, no sube conversiones a Google ni escribe en GoHighLevel.
//
// Reglas de atribución (por oportunidad, nunca por contacto):
//   - Solo cuentan los eventos con match «exacto» o «heredado» y enlace guardado. Si algún evento de la oportunidad es
//     «ambiguo» o apunta a más de un enlace, la oportunidad entera queda en «ambigua»: la ambigüedad no se arrastra a un
//     segmento.
//   - El enlace y el lead se vuelven a comprobar aquí fila a fila: mismo tenant y mismo cliente, sin caducar. Un lead
//     suprimido (derecho de supresión) o de prueba saca la oportunidad del informe entero, no solo de su segmento.
//   - La cuenta solo se muestra si es real y de este cliente; la campaña, solo si es de esa cuenta.
// Al navegador sale `StageImpactResult`: agregados, nombres de cuenta, campaña, formulario y etapas configuradas. Ni ids
// de lead, ni de oportunidad, ni de contacto, ni de subcuenta, ni identificadores de clic.
//
// Hitos: así se llaman aquí las etapas «qualified» de la configuración (una demo, una visita, una reunión, una asistencia…).
// El informe no supone qué significan; `milestones` es el nombre neutro y `buyers` queda como alias compatible.
// Parejas: cada segmento y cada cubo llevan las parejas de etapas (contiguas o no) de `stageReport`, compactadas sin
// perder nada: se omiten las que tienen both 0 y uncertain 0, y `impactPair` las reconstruye exactas desde `stages`.
import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageConfigs, adsGhlStageEvents, adsLeadLinks, clientLeads, clients } from '@/lib/db/schema';
import { ConnectionError, ghlFormsView } from '@/lib/core/connections';
import { getLeadClient, getLeadSettings, legalOf, SUPPRESSED, switchesOf } from '@/lib/ads/lead-store';
import { leadGate } from '@/lib/ads/lead-rules';
import { clientAdsTargets } from '@/lib/ads/ghl/store';
import {
  STAGE_LIMITS,
  stageReport,
  type StageConfig,
  type StageEvent,
  type StageReport,
  type StageReportPair,
  type StageReportStage,
  type StageReportTransition,
  type StageStep,
} from '@/lib/ads/stages/model';

// ── Contrato con la pantalla ────────────────────────────────────────────────────────────────────────────────────────

export const IMPACT_LIMITS = {
  /** Por debajo de este número de oportunidades, el segmento se marca como poco volumen (no se oculta). */
  lowVolume: 5,
  /** Tamaño de los lotes de ids en las consultas IN. */
  chunk: 5_000,
} as const;

export type StageImpactSegment = {
  account: { id: string | null; name: string | null };
  campaign: { nativeId: string | null; name: string | null };
  form: { id: string | null; name: string | null };
  opportunities: number;
  lowVolume: boolean;
  stages: StageReportStage[];
  transitions: StageReportTransition[];
  outcome: StageReport['outcome'];
  anomalies: StageReport['anomalies'];
  /**
   * Parejas de etapas (A antes que B, contiguas o no) con algún paso seguro o incierto. Las omitidas tienen both 0 y
   * uncertain 0; su fromCount es stages[A].reached. Reconstruir con `impactPair`.
   */
  pairs: StageReportPair[];
  /** Cuántas parejas se omitieron por estar a cero (no es un dato perdido). */
  pairsOmitted: number;
};

export type StageImpactBucket = {
  opportunities: number;
  outcome: StageReport['outcome'];
  stages: StageReportStage[];
  pairs: StageReportPair[];
  pairsOmitted: number;
};

/** Hito = etapa «qualified» de la configuración. Conteos por oportunidad; null si la configuración no tiene hitos. */
export type StageImpactMilestoneCounts = { reached: number | null; reachedAndWon: number | null };

export type StageImpactReport = {
  version: 1;
  pipelineId: string;
  generatedAt: string;
  /** Bloqueo del informe general (configuración inválida, demasiados eventos…): entonces no hay segmentos. */
  blocked: StageReport['blocked'];
  /** Todas las oportunidades que quedan tras quitar suprimidas, de prueba y eventos caducados o ajenos. */
  total: StageReport;
  segments: StageImpactSegment[];
  unattributed: StageImpactBucket;
  ambiguous: StageImpactBucket;
  attribution: {
    opportunities: number;
    attributed: number;
    unattributed: number;
    ambiguous: number;
    /** Motivo por el que una oportunidad con enlace se quedó sin atribuir. */
    rejected: { linkMissing: number; otherScope: number; expired: number; leadMissing: number };
    /** Oportunidades retiradas del informe entero. */
    excluded: { suppressed: number; test: number };
    /** Eventos descartados antes de analizar. */
    droppedEvents: { expired: number; otherScope: number };
  };
  /** Hitos alcanzados y ganados, recalculados por segmento y comparados con el total. */
  milestones: StageImpactMilestoneCounts & {
    tracked: boolean;
    /** reachedAndWon / reached del total; null sin hitos o sin oportunidades que los alcancen. */
    rate: number | null;
    segments: StageImpactMilestoneCounts;
    unattributed: StageImpactMilestoneCounts;
    ambiguous: StageImpactMilestoneCounts;
    /** Segmentos + sin atribuir + ambiguas suman el total, tanto en alcanzados como en ganados. */
    consistent: boolean;
  };
  /** Cada pareja (fromCount, both, uncertain) suma lo mismo en segmentos + sin atribuir + ambiguas que en el total. */
  pairsConsistent: boolean;
  /** @deprecated Alias compatible de `milestones` (nombre del primer ejemplo, la clase gratuita). */
  buyers: {
    attendanceTracked: boolean;
    attendees: number | null;
    attendeesWhoBought: number | null;
    attendeeToBuyerRate: number | null;
    inSegments: number | null;
    unattributed: number | null;
    ambiguous: number | null;
    /** La suma de segmentos + sin atribuir + ambiguas coincide con el total. */
    consistent: boolean;
  };
};

export type StageImpactResult =
  | { state: 'ok'; report: StageImpactReport }
  /** Falta la consulta legal o la autorización del cliente: no se lee nada de sus leads. */
  | { state: 'sin_calidad' }
  /** GoHighLevel no está conectado o su última lectura falló. */
  | { state: 'sin_conexion' }
  /** No hay embudo configurado con ese id para el cliente. */
  | { state: 'sin_embudo' }
  /** El embudo existe pero está apagado. */
  | { state: 'apagado' };

export class StageImpactError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'StageImpactError';
  }
}

// ── Entrada del constructor puro (filas tal como salen de la base de datos) ────────────────────────────────────────

export type ImpactEventRow = {
  tenantId: string;
  clientId: string;
  configId: string;
  stageId: string;
  status: string;
  opportunityKey: string;
  eventKey: string | null;
  occurredAt: Date;
  timeSource: string;
  leadLinkId: string | null;
  match: string;
  expiresAt: Date;
};

export type ImpactLinkRow = {
  id: string;
  tenantId: string;
  clientId: string;
  leadId: string;
  accountId: string | null;
  campaignNativeId: string | null;
  stageSource: string | null;
  isTest: boolean;
  expiresAt: Date;
};

export type ImpactLeadRow = { id: string; tenantId: string; clientId: string; formId: string | null; formName: string | null };

export type StageImpactInput = {
  tenantId: string;
  clientId: string;
  config: { id: string; pipelineId: string; steps: StageStep[]; enabled: boolean };
  /** En orden de llegada (received_at): el informe detecta llegadas fuera de orden. */
  events: ImpactEventRow[];
  links: ImpactLinkRow[];
  leads: ImpactLeadRow[];
  /** Cuentas reales de este cliente y sus campañas. */
  accounts: { id: string; name: string | null }[];
  campaigns: { accountId: string; nativeId: string; name: string | null }[];
  now: Date;
};

// ── Puerta de acceso ────────────────────────────────────────────────────────────────────────────────────────────────

/** Orden fijo: calidad → conexión → embudo → encendido. Devuelve null si se puede leer. */
export function stageImpactAccess(x: {
  quality: boolean;
  connected: boolean;
  connectionOk: boolean;
  config: { enabled: boolean } | null;
}): Exclude<StageImpactResult, { state: 'ok' }> | null {
  if (!x.quality) return { state: 'sin_calidad' };
  if (!x.connected || !x.connectionOk) return { state: 'sin_conexion' };
  if (!x.config) return { state: 'sin_embudo' };
  if (!x.config.enabled) return { state: 'apagado' };
  return null;
}

// ── Constructor puro ────────────────────────────────────────────────────────────────────────────────────────────────

const ATTRIBUTING = new Set(['exacto', 'heredado']);
// Una sola location ficticia: todo el informe es de un cliente y esta cadena nunca sale (stageReport no la devuelve).
const LOCATION = 'cliente';

type Attr =
  | { kind: 'segment'; key: string; account: StageImpactSegment['account']; campaign: StageImpactSegment['campaign']; form: StageImpactSegment['form'] }
  | { kind: 'unattributed' }
  | { kind: 'ambiguous' }
  | { kind: 'excluded' };

function toStageEvent(row: ImpactEventRow, pipelineId: string): StageEvent {
  return {
    locationId: LOCATION,
    pipelineId,
    stageId: row.stageId,
    opportunityId: row.opportunityKey,
    contactId: null,
    submissionId: null,
    status: row.status,
    occurredAt: row.occurredAt.toISOString(),
    timeSource: row.timeSource === 'exact' ? 'exact' : 'observed',
    eventId: row.eventKey,
  };
}

/** Quita las parejas a cero (both 0 y uncertain 0): no se pierde nada, `impactPair` las reconstruye. */
function compactPairs(r: StageReport): { pairs: StageReportPair[]; pairsOmitted: number } {
  const pairs = r.pairs.filter((p) => p.both > 0 || p.uncertain > 0).map((p) => ({ ...p }));
  return { pairs, pairsOmitted: r.pairs.length - pairs.length };
}

const bucket = (r: StageReport): StageImpactBucket => ({ opportunities: r.opportunities, outcome: r.outcome, stages: r.stages, ...compactPairs(r) });

/**
 * Pareja A→B (A antes que B en la configuración, contiguas o no) de un segmento, un cubo o el total, con las cifras
 * exactas aunque se omitiera por estar a cero. null si alguna etapa no existe o B no va después de A.
 */
export function impactPair(x: { stages: StageReportStage[]; pairs: StageReportPair[] }, fromId: string, toId: string): StageReportPair | null {
  const i = x.stages.findIndex((s) => s.id === fromId);
  const j = x.stages.findIndex((s) => s.id === toId);
  if (i < 0 || j < 0 || j <= i) return null;
  const found = x.pairs.find((p) => p.fromId === fromId && p.toId === toId);
  if (found) return { ...found };
  const fromCount = x.stages[i].reached;
  return { fromId, toId, fromCount, both: 0, rate: fromCount > 0 ? 0 : null, uncertain: 0 };
}

const milestoneCounts = (r: StageReport): StageImpactMilestoneCounts => ({
  reached: r.outcome.qualifiedTracked ? (r.outcome.qualified ?? 0) : null,
  reachedAndWon: r.outcome.qualifiedTracked ? (r.outcome.qualifiedWon ?? 0) : null,
});

/**
 * Informe agregado por cuenta, campaña y formulario. Puro: no lee la base de datos ni modifica la entrada. Vuelve a
 * comprobar el tenant, el cliente, la caducidad y la supresión de cada fila aunque la consulta ya filtre.
 */
export function buildStageImpact(input: StageImpactInput): StageImpactReport {
  const { tenantId, clientId, now } = input;
  const config: StageConfig = { pipelineId: input.config.pipelineId, steps: input.config.steps, enabled: input.config.enabled };
  const nowMs = now.getTime();
  const dropped = { expired: 0, otherScope: 0 };

  // 1. Eventos de este tenant, cliente y embudo, sin caducar.
  const events: ImpactEventRow[] = [];
  for (const e of input.events) {
    if (e.tenantId !== tenantId || e.clientId !== clientId || e.configId !== input.config.id) dropped.otherScope += 1;
    else if (e.expiresAt.getTime() <= nowMs) dropped.expired += 1;
    else events.push(e);
  }

  const attribution: StageImpactReport['attribution'] = {
    opportunities: 0,
    attributed: 0,
    unattributed: 0,
    ambiguous: 0,
    rejected: { linkMissing: 0, otherScope: 0, expired: 0, leadMissing: 0 },
    excluded: { suppressed: 0, test: 0 },
    droppedEvents: dropped,
  };

  const finish = (total: StageReport, segReports: StageReport[], segments: StageImpactSegment[], un: StageReport, amb: StageReport): StageImpactReport => {
    const o = total.outcome;
    const tracked = o.qualifiedTracked;
    const blocked = total.blocked !== null;
    const parts = [...segReports, un, amb];
    const sum = (rs: StageReport[], f: (r: StageReport) => number | null) => rs.reduce((s, r) => s + (f(r) ?? 0), 0);
    const segCounts: StageImpactMilestoneCounts = {
      reached: tracked ? sum(segReports, (r) => r.outcome.qualified) : null,
      reachedAndWon: tracked ? sum(segReports, (r) => r.outcome.qualifiedWon) : null,
    };
    const consistent = blocked
      ? segments.length === 0
      : !tracked || (sum(parts, (r) => r.outcome.qualified) === (o.qualified ?? 0) && sum(parts, (r) => r.outcome.qualifiedWon) === (o.qualifiedWon ?? 0));
    // Mismo config en todos los informes → mismas parejas en el mismo orden.
    const pairsConsistent = blocked
      ? segments.length === 0
      : total.pairs.every(
          (p, k) =>
            parts.every((r) => r.pairs[k]?.fromId === p.fromId && r.pairs[k]?.toId === p.toId) &&
            sum(parts, (r) => r.pairs[k].fromCount) === p.fromCount &&
            sum(parts, (r) => r.pairs[k].both) === p.both &&
            sum(parts, (r) => r.pairs[k].uncertain) === p.uncertain,
        );
    const unM = milestoneCounts(un);
    const ambM = milestoneCounts(amb);
    return {
      version: 1,
      pipelineId: config.pipelineId,
      generatedAt: now.toISOString(),
      blocked: total.blocked,
      total,
      segments,
      unattributed: bucket(un),
      ambiguous: bucket(amb),
      attribution,
      milestones: {
        tracked,
        reached: o.qualified,
        reachedAndWon: o.qualifiedWon,
        rate: o.qualifiedToWonRate,
        segments: segCounts,
        unattributed: unM,
        ambiguous: ambM,
        consistent,
      },
      pairsConsistent,
      buyers: {
        attendanceTracked: tracked,
        attendees: o.qualified,
        attendeesWhoBought: o.qualifiedWon,
        attendeeToBuyerRate: o.qualifiedToWonRate,
        inSegments: segCounts.reachedAndWon,
        unattributed: unM.reachedAndWon,
        ambiguous: ambM.reachedAndWon,
        consistent,
      },
    };
  };

  // Configuración inválida, apagada o demasiados eventos: se devuelve el bloqueo del modelo, sin segmentos (si no, los
  // segmentos pequeños se analizarían mientras el total está bloqueado y no cuadrarían).
  const probe =
    events.length > STAGE_LIMITS.maxEvents ? stageReport(events.map((e) => toStageEvent(e, config.pipelineId)), config) : stageReport([], config);
  if (probe.blocked !== null) {
    const empty = stageReport([], { ...config, enabled: true });
    return finish(probe, [], [], empty, empty);
  }

  // 2. Índices verificados de enlaces, leads, cuentas y campañas.
  const links = new Map(input.links.map((l) => [l.id, l]));
  const leads = new Map(input.leads.filter((l) => l.tenantId === tenantId && l.clientId === clientId).map((l) => [l.id, l]));
  const accounts = new Map(input.accounts.map((a) => [a.id, a]));
  const campaigns = new Map(input.campaigns.map((c) => [`${c.accountId}\u0000${c.nativeId}`, c]));

  // 3. Agrupar por oportunidad conservando el orden de llegada.
  const byOpp = new Map<string, ImpactEventRow[]>();
  for (const e of events) {
    const arr = byOpp.get(e.opportunityKey);
    if (arr) arr.push(e);
    else byOpp.set(e.opportunityKey, [e]);
  }

  // 4. Atribuir cada oportunidad.
  const attrOf = new Map<string, Attr>();
  for (const [opp, evs] of byOpp) {
    const linkIds = new Set<string>();
    let ambiguous = false;
    for (const e of evs) {
      if (e.match === 'ambiguo') ambiguous = true;
      else if (ATTRIBUTING.has(e.match) && e.leadLinkId) linkIds.add(e.leadLinkId);
    }
    if (ambiguous || linkIds.size > 1) {
      attrOf.set(opp, { kind: 'ambiguous' });
      continue;
    }
    if (linkIds.size === 0) {
      attrOf.set(opp, { kind: 'unattributed' });
      continue;
    }
    const link = links.get([...linkIds][0]);
    if (!link) {
      attribution.rejected.linkMissing += 1;
      attrOf.set(opp, { kind: 'unattributed' });
      continue;
    }
    if (link.tenantId !== tenantId || link.clientId !== clientId) {
      attribution.rejected.otherScope += 1;
      attrOf.set(opp, { kind: 'unattributed' });
      continue;
    }
    if (link.stageSource === SUPPRESSED) {
      attribution.excluded.suppressed += 1;
      attrOf.set(opp, { kind: 'excluded' });
      continue;
    }
    if (link.isTest) {
      attribution.excluded.test += 1;
      attrOf.set(opp, { kind: 'excluded' });
      continue;
    }
    if (link.expiresAt.getTime() <= nowMs) {
      attribution.rejected.expired += 1;
      attrOf.set(opp, { kind: 'unattributed' });
      continue;
    }
    const lead = leads.get(link.leadId);
    if (!lead) {
      attribution.rejected.leadMissing += 1;
      attrOf.set(opp, { kind: 'unattributed' });
      continue;
    }
    const acc = link.accountId ? accounts.get(link.accountId) : undefined;
    const camp = acc && link.campaignNativeId ? campaigns.get(`${acc.id}\u0000${link.campaignNativeId}`) : undefined;
    const account = { id: acc?.id ?? null, name: acc?.name ?? null };
    const campaign = { nativeId: camp?.nativeId ?? null, name: camp?.name ?? null };
    const form = { id: lead.formId ?? null, name: lead.formName ?? null };
    const key = [account.id ?? '-', campaign.nativeId ?? '-', form.id ?? '-'].join('\u0000');
    attrOf.set(opp, { kind: 'segment', key, account, campaign, form });
  }

  // 5. Repartir eventos (lo excluido no entra en ningún informe, tampoco en el total).
  const totalEvents: StageEvent[] = [];
  const unEvents: StageEvent[] = [];
  const ambEvents: StageEvent[] = [];
  const segEvents = new Map<string, { attr: Extract<Attr, { kind: 'segment' }>; events: StageEvent[] }>();
  for (const e of events) {
    const attr = attrOf.get(e.opportunityKey)!;
    if (attr.kind === 'excluded') continue;
    const se = toStageEvent(e, config.pipelineId);
    totalEvents.push(se);
    if (attr.kind === 'unattributed') unEvents.push(se);
    else if (attr.kind === 'ambiguous') ambEvents.push(se);
    else {
      const g = segEvents.get(attr.key);
      if (g) g.events.push(se);
      else segEvents.set(attr.key, { attr, events: [se] });
    }
  }

  const total = stageReport(totalEvents, config);
  const un = stageReport(unEvents, config);
  const amb = stageReport(ambEvents, config);
  const built = [...segEvents.entries()]
    .map(([key, { attr, events: evs }]) => {
      const r = stageReport(evs, config);
      return {
        key,
        r,
        seg: {
          account: attr.account,
          campaign: attr.campaign,
          form: attr.form,
          opportunities: r.opportunities,
          lowVolume: r.opportunities < IMPACT_LIMITS.lowVolume,
          stages: r.stages,
          transitions: r.transitions,
          outcome: r.outcome,
          anomalies: r.anomalies,
          ...compactPairs(r),
        } satisfies StageImpactSegment,
      };
    })
    .sort((a, b) => b.seg.opportunities - a.seg.opportunities || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const segments = built.map((x) => x.seg);

  attribution.opportunities = total.opportunities;
  attribution.unattributed = un.opportunities;
  attribution.ambiguous = amb.opportunities;
  attribution.attributed = segments.reduce((s, g) => s + g.opportunities, 0);
  return finish(
    total,
    built.map((x) => x.r),
    segments,
    un,
    amb,
  );
}

// ── Lectura con base de datos ───────────────────────────────────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PIPELINE_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

async function chunked<T>(ids: string[], read: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += IMPACT_LIMITS.chunk) out.push(...(await read(ids.slice(i, i + IMPACT_LIMITS.chunk))));
  return out;
}

/**
 * Impacto por etapa de un embudo de un cliente. Quien llama ya comprobó el permiso. Toda consulta filtra por tenant Y
 * cliente. Sin calidad (consulta legal + autorización) o sin conexión de GoHighLevel activa no se lee ningún lead.
 */
export async function loadStageImpact(tenantId: string, clientId: string, pipelineId: string, now: Date = new Date()): Promise<StageImpactResult> {
  if (!UUID_RE.test(tenantId) || !UUID_RE.test(clientId)) throw new StageImpactError('Cliente no encontrado.');
  if (!PIPELINE_ID_RE.test(pipelineId)) throw new StageImpactError('Embudo no válido.');
  const [own] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  if (!own) throw new StageImpactError('Cliente no encontrado.');

  const [settings, leadClient] = await Promise.all([getLeadSettings(tenantId), getLeadClient(tenantId, clientId)]);
  const quality = leadGate(legalOf(settings), switchesOf(leadClient)).quality;
  if (!quality) return { state: 'sin_calidad' };

  let conn: Awaited<ReturnType<typeof ghlFormsView>>;
  try {
    conn = await ghlFormsView(tenantId, clientId);
  } catch (e) {
    if (e instanceof ConnectionError) throw new StageImpactError(e.userMessage);
    throw e;
  }
  const [config] = await db
    .select({ id: adsGhlStageConfigs.id, pipelineId: adsGhlStageConfigs.pipelineId, steps: adsGhlStageConfigs.steps, enabled: adsGhlStageConfigs.enabled })
    .from(adsGhlStageConfigs)
    .where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId), eq(adsGhlStageConfigs.pipelineId, pipelineId)))
    .limit(1);
  const denied = stageImpactAccess({ quality, connected: conn.connected, connectionOk: conn.status === 'ok', config: config ?? null });
  if (denied) return denied;

  const events = await db
    .select({
      tenantId: adsGhlStageEvents.tenantId,
      clientId: adsGhlStageEvents.clientId,
      configId: adsGhlStageEvents.configId,
      stageId: adsGhlStageEvents.stageId,
      status: adsGhlStageEvents.status,
      opportunityKey: adsGhlStageEvents.opportunityKey,
      eventKey: adsGhlStageEvents.eventKey,
      occurredAt: adsGhlStageEvents.occurredAt,
      timeSource: adsGhlStageEvents.timeSource,
      leadLinkId: adsGhlStageEvents.leadLinkId,
      match: adsGhlStageEvents.match,
      expiresAt: adsGhlStageEvents.expiresAt,
    })
    .from(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId), eq(adsGhlStageEvents.configId, config.id), gt(adsGhlStageEvents.expiresAt, now)))
    .orderBy(asc(adsGhlStageEvents.receivedAt), asc(adsGhlStageEvents.id))
    // Uno de más para que el modelo detecte el exceso y bloquee en vez de analizar a medias.
    .limit(STAGE_LIMITS.maxEvents + 1);

  const linkIds = [...new Set(events.flatMap((e) => (e.leadLinkId && ATTRIBUTING.has(e.match) ? [e.leadLinkId] : [])))];
  const links = await chunked(linkIds, (part) =>
    db
      .select({
        id: adsLeadLinks.id,
        tenantId: adsLeadLinks.tenantId,
        clientId: adsLeadLinks.clientId,
        leadId: adsLeadLinks.leadId,
        accountId: adsLeadLinks.accountId,
        campaignNativeId: adsLeadLinks.campaignNativeId,
        stageSource: adsLeadLinks.stageSource,
        isTest: adsLeadLinks.isTest,
        expiresAt: adsLeadLinks.expiresAt,
      })
      .from(adsLeadLinks)
      .where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, clientId), inArray(adsLeadLinks.id, part)))
  );
  const leadIds = [...new Set(links.map((l) => l.leadId))];
  const leads = await chunked(leadIds, (part) =>
    db
      .select({ id: clientLeads.id, tenantId: clientLeads.tenantId, clientId: clientLeads.clientId, formId: clientLeads.formId, formName: clientLeads.formName })
      .from(clientLeads)
      .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), inArray(clientLeads.id, part)))
  );
  const targets = await clientAdsTargets(tenantId, clientId);

  const report = buildStageImpact({
    tenantId,
    clientId,
    config: { id: config.id, pipelineId: config.pipelineId, steps: Array.isArray(config.steps) ? config.steps : [], enabled: config.enabled },
    events,
    links,
    leads,
    accounts: targets.accounts.map((a) => ({ id: a.id, name: a.name ?? null })),
    campaigns: targets.campaigns.map((c) => ({ accountId: c.accountId, nativeId: c.nativeId, name: c.name ?? null })),
    now,
  });
  return { state: 'ok', report };
}
