import 'server-only';

// Módulo Google Ads · Etapas de GoHighLevel — ALMACÉN (ADS-17-STORE, 17 dic 2026). Migración 0115 (aditiva).
//
// Qué hace:
//  - ingestStageEvent: recibe un StageEvent ya leído por la ruta (lib/ads/stages/webhook.ts) y decide si se guarda.
//  - Configuración por tenant + cliente + embudo (etapas permitidas y su significado), secreto del workflow por cliente
//    (solo su hash SHA-256; rotar y revocar es de admin), informe agrupado (stageReport de model.ts), simulador en memoria,
//    retención y borrado.
// Qué NO hace nunca: enviar nada, llamar a GoHighLevel o Google, cambiar la marca del lead (ads_lead_links.stage), activar
// la subida offline ni inventar fechas. Funciones internas: quien las llama ya comprobó el permiso (actions.ts), salvo
// ingestStageEvent, cuya autenticación es la propia petición (firma verificada por la ruta o secreto del cliente).
//
// Datos mínimos y pseudónimos: no se guarda el id de la subcuenta, ni el contacto, ni el id de la oportunidad, del evento o
// del envío en claro. La oportunidad y el evento se guardan como HMAC-SHA256 con AUTH_SECRET y el cliente como contexto
// (un mismo id en dos clientes da claves distintas). El envío solo sirve para enlazar con ads_lead_links (lead_link_id).
//
// Puertas, en este orden (ninguna se salta):
//  1. Subcuenta: locationId conectada a UN solo cliente (client_connections, kind gohighlevel). Si no hay o hay varias:
//     firmado → 'ignored' (GoHighLevel no debe reintentar); workflow → 'unauthorized'.
//  2. Autenticación: firmado = la ruta ya verificó la firma Ed25519; workflow = hash del secreto activo de ESE cliente,
//     comparado en tiempo constante. Sin secreto activo → 'unauthorized'.
//  3. Cliente autorizado para leads en Ads (ads_lead_clients.authorized); embudo configurado y ENCENDIDO; etapa de la
//     lista; estado open|won|lost|abandoned; fecha ISO con zona, ≤ 5 min en el futuro y ≤ 180 días atrás. Si no → 'ignored'.
//  4. Idempotencia y anti-reenvío dentro de una transacción con candado por oportunidad: mismo eventId → 'duplicate';
//     mismo contenido (embudo, etapa, estado, oportunidad, fecha) → 'duplicate'; mismo estado y etapa que el evento
//     anterior de la oportunidad → 'duplicate' (un reenvío no cuenta dos veces). Firmado SIN webhookId (su hora es la de
//     recepción, no sirve para ordenar): si la oportunidad ya tiene un evento con esa etapa y ese estado en el embudo, en
//     cualquier fecha → 'duplicate'. Así un reenvío tardío (de GoHighLevel o de quien capture el cuerpo firmado) nunca
//     añade nada; el precio es que una vuelta real a una etapa ya vista por ese canal no se registra.
//  5. Enlace con el lead: submissionId EXACTO contra client_leads (gohighlevel) + ads_lead_links del cliente. Sin
//     submissionId, se hereda el enlace de eventos anteriores de la oportunidad si es único. Antes de decidir, la fila de
//     ads_lead_links se BLOQUEA (FOR NO KEY UPDATE) y se relee: eso serializa dos oportunidades que apuntan al mismo envío
//     (la segunda ve la atribución de la primera → 'ambiguo') y la supresión (suppressLink actualiza esa fila: o espera a
//     que el evento se guarde y luego lo borra, o el evento ve la lápida). Lead suprimido → 'ignored' sin guardar.
//     Conflictos (otra oportunidad ya en ese lead, o la oportunidad ya enlazada a otro) → 'ambiguo', sin enlace.
//     Orden de candados (igual en reconcile.ts): oportunidad (advisory) → fila del enlace. Solo una fila por transacción.
//
// Subcuenta: las claves pseudónimas llevan la subcuenta como contexto (además del cliente). Si el cliente se reconecta a
// otra subcuenta, sus eventos nuevos no heredan enlaces, ni anti-reenvío, ni se mezclan con los de la anterior.
//
// Sin verificar: cambiar AUTH_SECRET rompe la continuidad de las claves pseudónimas; client_leads no guarda la subcuenta,
// así que el envío exacto se busca en todo el cliente (los id de envío de GoHighLevel son únicos, no comprobado).
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, notInArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageConfigs, adsGhlStageEvents, adsGhlStageSecrets, adsLeadClients, adsLeadLinks, adsLeadSettings, clientConnections, clientLeads, clients } from '@/lib/db/schema';
import { SUPPRESSED } from '@/lib/ads/lead-store';
import { expiresAt as retentionEnd, RETENTION } from '@/lib/ads/lead-rules';
import { STAGE_LIMITS, parseOccurredAt, stageDemo, stageReport, validateStageConfig, type StageConfig, type StageEvent, type StageReport, type StageStep } from '@/lib/ads/stages/model';

// ── Contrato ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export type StageAuthInput = { kind: 'signed' } | { kind: 'workflow'; secret: string };
export type StageIngestOutcome = 'accepted' | 'duplicate' | 'ignored' | 'unauthorized';
export type StageMatch = 'exacto' | 'heredado' | 'sin_envio' | 'no_encontrado' | 'ambiguo';

export const STAGE_STATUS_SET = ['open', 'won', 'lost', 'abandoned'] as const;
export const STAGE_MAX_PIPELINES = 10;
export const STAGE_REPORT_MAX_DAYS = 400;
export const STAGE_SIM_MAX_EVENTS = 500;
const FUTURE_SKEW_MS = 5 * 60_000;
const MAX_AGE_MS = 180 * 86_400_000;
const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{32,256}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** locationId del informe: nunca el real (no sale de la base de datos y un informe es siempre de un solo cliente). */
const REPORT_LOCATION = 'cliente';

export class AdsStageError extends Error {
  constructor(
    public readonly userMessage: string,
    public readonly errors: string[] = []
  ) {
    super(userMessage);
    this.name = 'AdsStageError';
  }
}

/** Embudo guardado, tal como lo ve la pantalla (sin datos personales). */
export type StageConfigView = StageConfig & { version: number; updatedAt: string; updatedBy: string | null; events: number; lastEventAt: string | null };

export type StageView = {
  /** desconectado: sin GoHighLevel; sin_autorizar: el cliente no autorizó leads en Ads; sin_configurar; configurado; activo. */
  state: 'desconectado' | 'sin_autorizar' | 'sin_configurar' | 'configurado' | 'activo';
  connection: { connected: boolean; status: 'ok' | 'error' | null };
  authorized: boolean;
  configs: StageConfigView[];
  /** Solo si hay secreto activo y cuándo se creó: el valor no se guarda y no vuelve nunca. */
  secret: { active: boolean; createdAt: string | null; createdBy: string | null };
  retentionMonths: number;
  limits: { maxPipelines: number; maxSteps: number };
};

export type StageMatchTotals = { events: number; exacto: number; heredado: number; sin_envio: number; no_encontrado: number; ambiguo: number };
export type StageReportResult = { report: StageReport; matches: StageMatchTotals; days: number; truncated: boolean };
export type StageSimResult = { mode: 'demo' | 'guardado' | 'propuesto'; report: StageReport; note: string };

// ── Utilidades puras (exportadas para las pruebas) ────────────────────────────────────────────────────────────────────

function hmacKey(): string {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error('AUTH_SECRET no configurado');
  return s;
}

/** Clave pseudónima de 64 hex, con el cliente como contexto. */
export function pseudonym(label: string, clientId: string, value: string): string {
  return createHmac('sha256', hmacKey()).update(`ads-stage:${label}:${clientId}:${value}`).digest('hex');
}

/** Clave de la oportunidad: cliente y subcuenta como contexto (la misma id en otra subcuenta del cliente no se mezcla). */
export function stageOpportunityKey(clientId: string, locationId: string, opportunityId: string): string {
  return pseudonym('opp', clientId, `${locationId}\u0000${opportunityId}`);
}

/**
 * Autoría que se guarda y se muestra (updatedBy, createdBy, revokedBy): nunca un correo. Si el texto lleva una @, se
 * sustituye por una etiqueta neutra. Se aplica al escribir y al leer (filas antiguas).
 */
export function safeActor(by: string | null | undefined): string | null {
  if (typeof by !== 'string') return null;
  const s = by.trim();
  if (!s) return null;
  return s.includes('@') ? 'Persona del equipo' : s.slice(0, 120);
}

export function hashStageSecret(secret: string): string {
  return createHash('sha256').update(`ads-stage-secret:${secret}`).digest('hex');
}

/** Comparación en tiempo constante de dos hash hex (misma longitud siempre: 64). */
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === 32 && y.length === 32 && timingSafeEqual(x, y);
}

/** Secreto nuevo para el workflow: 43 caracteres aleatorios base64url con prefijo (cumple el formato de la ruta). */
export function newStageSecret(): string {
  return `kjst_${randomBytes(32).toString('base64url')}`;
}

export type CheckedEvent = { ok: true; status: (typeof STAGE_STATUS_SET)[number]; occurredMs: number } | { ok: false; reason: string };

/** Comprobación estricta del evento (defensa en profundidad: la ruta ya valida). Nunca rellena una fecha que falta. */
export function checkStageEvent(e: StageEvent, now: Date): CheckedEvent {
  if (!e || typeof e !== 'object') return { ok: false, reason: 'evento' };
  for (const k of ['locationId', 'pipelineId', 'stageId', 'opportunityId'] as const) if (typeof e[k] !== 'string' || !ID_RE.test(e[k])) return { ok: false, reason: k };
  for (const k of ['contactId', 'submissionId', 'eventId'] as const) if (e[k] !== null && e[k] !== undefined && (typeof e[k] !== 'string' || !ID_RE.test(e[k] as string))) return { ok: false, reason: k };
  const status = typeof e.status === 'string' ? e.status.trim().toLowerCase() : '';
  if (!(STAGE_STATUS_SET as readonly string[]).includes(status)) return { ok: false, reason: 'status' };
  if (e.timeSource !== 'exact' && e.timeSource !== 'observed') return { ok: false, reason: 'timeSource' };
  const ms = parseOccurredAt(e.occurredAt);
  if (ms === null) return { ok: false, reason: 'occurredAt' };
  if (ms > now.getTime() + FUTURE_SKEW_MS || ms < now.getTime() - MAX_AGE_MS) return { ok: false, reason: 'occurredAt' };
  return { ok: true, status: status as (typeof STAGE_STATUS_SET)[number], occurredMs: ms };
}

const CONFIG_ERROR_TEXT: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^config$/, () => 'Configuración no válida.'],
  [/^pipelineId$/, () => 'El id del embudo no es válido (letras, números, _ . : -).'],
  [/^enabled$/, () => 'Indica si el embudo está encendido.'],
  [/^steps$/, () => 'Añade al menos una etapa.'],
  [/^steps_too_many$/, () => `Como mucho ${STAGE_LIMITS.maxSteps} etapas.`],
  [/^steps\[(\d+)\]\.id_duplicate$/, (m) => `Etapa ${Number(m[1]) + 1}: id repetido.`],
  [/^steps\[(\d+)\]\.id$/, (m) => `Etapa ${Number(m[1]) + 1}: id no válido.`],
  [/^steps\[(\d+)\]\.label$/, (m) => `Etapa ${Number(m[1]) + 1}: escribe un nombre de hasta ${STAGE_LIMITS.maxLabelLength} caracteres.`],
  [/^steps\[(\d+)\]\.kind$/, (m) => `Etapa ${Number(m[1]) + 1}: tipo no válido.`],
  [/^steps\[(\d+)\]$/, (m) => `Etapa ${Number(m[1]) + 1}: no válida.`],
  [/^won_multiple$/, () => 'Solo una etapa puede ser la de venta.']
];
const configErrorText = (code: string) => {
  for (const [re, f] of CONFIG_ERROR_TEXT) {
    const m = code.match(re);
    if (m) return f(m);
  }
  return 'Configuración no válida.';
};

/** Normaliza y valida lo que llega de la pantalla. Más estricto que el modelo: los id deben poder llegar por la ruta. */
export function normalizeStageConfig(input: unknown): { ok: true; config: StageConfig } | { ok: false; errors: string[] } {
  const r = (input && typeof input === 'object' && !Array.isArray(input) ? input : null) as Record<string, unknown> | null;
  if (!r) return { ok: false, errors: [configErrorText('config')] };
  const steps = Array.isArray(r.steps)
    ? r.steps.map((s) => {
        const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
        return { id: typeof o.id === 'string' ? o.id.trim() : o.id, label: typeof o.label === 'string' ? o.label.trim() : o.label, kind: o.kind };
      })
    : r.steps;
  const candidate = { pipelineId: typeof r.pipelineId === 'string' ? r.pipelineId.trim() : r.pipelineId, steps, enabled: r.enabled };
  const v = validateStageConfig(candidate);
  const codes = v.ok ? [] : [...v.errors];
  if (typeof candidate.pipelineId === 'string' && !ID_RE.test(candidate.pipelineId) && !codes.includes('pipelineId')) codes.push('pipelineId');
  if (Array.isArray(steps)) steps.forEach((s, i) => typeof s.id === 'string' && !ID_RE.test(s.id) && !codes.some((c) => c.startsWith(`steps[${i}].id`)) && codes.push(`steps[${i}].id`));
  if (codes.length) return { ok: false, errors: [...new Set(codes.map(configErrorText))] };
  return { ok: true, config: candidate as StageConfig };
}

/** Puertas para ENCENDER un embudo (apagado se puede guardar siempre). */
export function enableGateErrors(config: StageConfig, ctx: { connected: boolean; authorized: boolean }): string[] {
  if (!config.enabled) return [];
  const out: string[] = [];
  if (!ctx.connected) out.push('Conecta antes GoHighLevel en la ficha del cliente (Webs y cuentas → Conexiones).');
  if (!ctx.authorized) out.push('El cliente no tiene autorizados los leads en Ads.');
  if (!config.steps.some((s) => s.kind === 'qualified' || s.kind === 'won')) out.push('Marca al menos una etapa como cualificada o de venta.');
  return out;
}

/**
 * Eventos sintéticos para el simulador (deterministas, sin datos reales, prefijo SIM): seis oportunidades que avanzan un
 * número distinto de etapas, una perdida, una ganada por estado y un reintento con el mismo eventId.
 */
export function syntheticStageEvents(config: StageConfig, now = new Date()): StageEvent[] {
  const out: StageEvent[] = [];
  const steps = config.steps;
  if (!steps.length) return out;
  const at = (opp: number, step: number) => new Date(now.getTime() - (20 - opp) * 86_400_000 + step * 3_600_000).toISOString();
  let n = 0;
  const ev = (opp: number, step: number, status: string, eventId?: string): StageEvent => ({
    locationId: 'SIM-LOC',
    pipelineId: config.pipelineId,
    stageId: steps[step].id,
    opportunityId: `SIM-opp-${opp}`,
    contactId: null,
    submissionId: null,
    status,
    occurredAt: at(opp, step),
    timeSource: 'exact',
    eventId: eventId ?? `SIM-evt-${++n}`
  });
  for (let opp = 0; opp < 6; opp++) {
    const reach = Math.min(steps.length, 1 + Math.floor((opp * steps.length) / 5));
    for (let s = 0; s < reach; s++) out.push(ev(opp, s, s === reach - 1 && opp === 1 ? 'lost' : s === steps.length - 1 && steps[s].kind === 'won' ? 'won' : 'open'));
  }
  out.push({ ...out[0] });
  return out;
}

// ── Base de datos: comunes ────────────────────────────────────────────────────────────────────────────────────────────

async function ownClient(tenantId: string, clientId: string): Promise<boolean> {
  if (!UUID.test(clientId)) return false;
  const [c] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  return Boolean(c);
}

async function requireClient(tenantId: string, clientId: string): Promise<void> {
  if (!(await ownClient(tenantId, clientId))) throw new AdsStageError('Cliente no encontrado.');
}

async function ghlConnection(tenantId: string, clientId: string): Promise<{ status: 'ok' | 'error' } | null> {
  const [c] = await db
    .select({ status: clientConnections.status })
    .from(clientConnections)
    .where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel'), isNotNull(clientConnections.externalId)))
    .limit(1);
  return c ? { status: c.status === 'error' ? 'error' : 'ok' } : null;
}

async function clientAuthorized(tenantId: string, clientId: string): Promise<boolean> {
  const [r] = await db.select({ authorized: adsLeadClients.authorized }).from(adsLeadClients).where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.clientId, clientId))).limit(1);
  return Boolean(r?.authorized);
}

async function retentionMonths(tenantId: string): Promise<number> {
  const [s] = await db.select({ m: adsLeadSettings.retentionMonths }).from(adsLeadSettings).where(eq(adsLeadSettings.tenantId, tenantId)).limit(1);
  return s?.m ?? RETENTION.default;
}

const toConfig = (r: typeof adsGhlStageConfigs.$inferSelect): StageConfig => ({ pipelineId: r.pipelineId, steps: (r.steps ?? []) as StageStep[], enabled: r.enabled });

// ── Ingesta ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export type StageTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Tx = StageTx;

/**
 * Guarda un evento de etapa si pasa todas las puertas (ver cabecera). Idempotente y transaccional. No cambia la marca
 * del lead ni activa la subida. 'unauthorized' solo para el canal workflow; el firmado, si la subcuenta no es nuestra o
 * es ambigua, queda 'ignored'.
 */
export async function ingestStageEvent(event: StageEvent, auth: StageAuthInput, opts: { now?: Date } = {}): Promise<StageIngestOutcome> {
  const now = opts.now ?? new Date();
  const signed = auth?.kind === 'signed';
  const deny: StageIngestOutcome = signed ? 'ignored' : 'unauthorized';
  if (!signed && (auth?.kind !== 'workflow' || typeof auth.secret !== 'string')) return 'unauthorized';
  const locationId = event && typeof event === 'object' ? event.locationId : null;
  if (typeof locationId !== 'string' || !ID_RE.test(locationId)) return deny;

  // 1. Subcuenta conectada a un único cliente (en toda la base: una subcuenta no puede alimentar a dos clientes).
  const owners = await db
    .select({ tenantId: clientConnections.tenantId, clientId: clientConnections.clientId })
    .from(clientConnections)
    .where(and(eq(clientConnections.kind, 'gohighlevel'), eq(clientConnections.externalId, locationId)))
    .limit(2);

  // 2. Autenticación del workflow: se calcula el hash siempre, haya o no cliente (tiempo parecido en los dos casos).
  if (!signed) {
    const secret = (auth as { secret: string }).secret;
    const given = hashStageSecret(SECRET_RE.test(secret) ? secret : '');
    let ok = false;
    if (owners.length === 1 && SECRET_RE.test(secret)) {
      const rows = await db
        .select({ h: adsGhlStageSecrets.secretHash })
        .from(adsGhlStageSecrets)
        .where(and(eq(adsGhlStageSecrets.tenantId, owners[0].tenantId), eq(adsGhlStageSecrets.clientId, owners[0].clientId), isNull(adsGhlStageSecrets.revokedAt)));
      for (const r of rows) if (sameHash(given, r.h)) ok = true;
    }
    if (!ok) return 'unauthorized';
  } else if (owners.length !== 1) return 'ignored';
  const { tenantId, clientId } = owners[0];

  // 3. Calidad: evento válido, cliente autorizado, embudo encendido y etapa conocida.
  const checked = checkStageEvent(event, now);
  if (!checked.ok) return 'ignored';
  if (!(await clientAuthorized(tenantId, clientId))) return 'ignored';
  const [cfgRow] = await db
    .select()
    .from(adsGhlStageConfigs)
    .where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId), eq(adsGhlStageConfigs.pipelineId, event.pipelineId)))
    .limit(1);
  if (!cfgRow || !cfgRow.enabled) return 'ignored';
  const cfg = toConfig(cfgRow);
  if (!validateStageConfig(cfg).ok || !cfg.steps.some((s) => s.id === event.stageId)) return 'ignored';

  const oppKey = stageOpportunityKey(clientId, locationId, event.opportunityId);
  const eventKey = event.eventId ? pseudonym('evt', clientId, `${locationId}\u0000${event.eventId}`) : null;
  const contentKey = pseudonym('content', clientId, [locationId, event.pipelineId, event.stageId, checked.status, event.opportunityId, String(checked.occurredMs), event.timeSource].join('\u0000'));
  const occurredAt = new Date(checked.occurredMs);
  const months = await retentionMonths(tenantId);

  // 4-5. Transacción con candado por (cliente, oportunidad): idempotencia, anti-reenvío y enlace sin carreras.
  return db.transaction(async (tx): Promise<StageIngestOutcome> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${clientId}), hashtext(${oppKey}))`);
    const dup = await tx
      .select({ id: adsGhlStageEvents.id })
      .from(adsGhlStageEvents)
      .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId), eventKey ? sql`(${adsGhlStageEvents.eventKey} = ${eventKey} OR ${adsGhlStageEvents.contentKey} = ${contentKey})` : eq(adsGhlStageEvents.contentKey, contentKey)))
      .limit(1);
    if (dup.length) return 'duplicate';
    const [prev] = await tx
      .select({ stageId: adsGhlStageEvents.stageId, status: adsGhlStageEvents.status })
      .from(adsGhlStageEvents)
      .where(and(eq(adsGhlStageEvents.clientId, clientId), eq(adsGhlStageEvents.configId, cfgRow.id), eq(adsGhlStageEvents.opportunityKey, oppKey), lte(adsGhlStageEvents.occurredAt, occurredAt)))
      .orderBy(desc(adsGhlStageEvents.occurredAt), desc(adsGhlStageEvents.receivedAt))
      .limit(1);
    if (prev && prev.stageId === event.stageId && prev.status === checked.status) return 'duplicate';
    // Firmado sin webhookId: la hora es la de recepción y no ordena nada; una etapa y estado ya vistos es un reenvío.
    if (signed && !eventKey) {
      const [seen] = await tx
        .select({ id: adsGhlStageEvents.id })
        .from(adsGhlStageEvents)
        .where(
          and(
            eq(adsGhlStageEvents.tenantId, tenantId),
            eq(adsGhlStageEvents.clientId, clientId),
            eq(adsGhlStageEvents.configId, cfgRow.id),
            eq(adsGhlStageEvents.opportunityKey, oppKey),
            eq(adsGhlStageEvents.stageId, event.stageId),
            eq(adsGhlStageEvents.status, checked.status)
          )
        )
        .limit(1);
      if (seen) return 'duplicate';
    }

    const m = await resolveMatch(tx, tenantId, clientId, oppKey, event.submissionId ?? null);
    if (m === 'suprimido') return 'ignored';

    const inserted = await tx
      .insert(adsGhlStageEvents)
      .values({
        tenantId,
        clientId,
        configId: cfgRow.id,
        stageId: event.stageId,
        status: checked.status,
        opportunityKey: oppKey,
        eventKey,
        contentKey,
        occurredAt,
        timeSource: event.timeSource,
        authKind: signed ? 'signed' : 'workflow',
        leadLinkId: m.linkId,
        match: m.match,
        receivedAt: now,
        expiresAt: retentionEnd(now, months)
      })
      .onConflictDoNothing()
      .returning({ id: adsGhlStageEvents.id });
    return inserted.length ? 'accepted' : 'duplicate';
  });
}

/**
 * Bloquea la fila del enlace (FOR NO KEY UPDATE) y la relee dentro de la transacción. Es el mismo bloqueo que toma el
 * UPDATE de suppressLink sobre esa fila, y el que se toma aquí y en reconcile.ts antes de atribuir el lead a una
 * oportunidad: dos atribuciones al mismo lead, o una atribución y una supresión, nunca se cruzan. Se llama SIEMPRE después
 * del candado de la oportunidad (mismo orden en todas partes) y para una sola fila por transacción. Exportada para
 * reconcile.ts; interna (server-only).
 */
export async function lockStageLink(tx: Tx, tenantId: string, clientId: string, linkId: string): Promise<{ id: string; suppressed: boolean } | null> {
  const [l] = await tx
    .select({ id: adsLeadLinks.id, stageSource: adsLeadLinks.stageSource })
    .from(adsLeadLinks)
    .where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, clientId), eq(adsLeadLinks.id, linkId)))
    .for('no key update')
    .limit(1);
  return l ? { id: l.id, suppressed: l.stageSource === SUPPRESSED } : null;
}

/** Enlace exacto con el lead de Ads. Nunca elige entre dos: si hay conflicto, sin enlace. */
async function resolveMatch(tx: Tx, tenantId: string, clientId: string, oppKey: string, submissionId: string | null): Promise<{ linkId: string | null; match: StageMatch } | 'suprimido'> {
  const priorRows = await tx
    .selectDistinct({ linkId: adsGhlStageEvents.leadLinkId })
    .from(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId), eq(adsGhlStageEvents.opportunityKey, oppKey), isNotNull(adsGhlStageEvents.leadLinkId)));
  const prior = priorRows.map((r) => r.linkId!).filter(Boolean);

  if (!submissionId) {
    if (prior.length > 1) return { linkId: null, match: 'ambiguo' };
    if (prior.length === 1) {
      // Heredado: también se bloquea y se relee (la supresión pudo llegar después del evento anterior).
      const l = await lockStageLink(tx, tenantId, clientId, prior[0]);
      if (!l) return { linkId: null, match: 'sin_envio' };
      if (l.suppressed) return 'suprimido';
      return { linkId: l.id, match: 'heredado' };
    }
    return { linkId: null, match: 'sin_envio' };
  }

  const rows = await tx
    .select({ id: adsLeadLinks.id })
    .from(clientLeads)
    .innerJoin(adsLeadLinks, and(eq(adsLeadLinks.leadId, clientLeads.id), eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, clientId)))
    .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), eq(clientLeads.provider, 'gohighlevel'), eq(clientLeads.externalId, submissionId)))
    .limit(2);
  if (rows.length > 1) return { linkId: null, match: 'ambiguo' };
  if (!rows.length) return { linkId: null, match: 'no_encontrado' };
  // Bloqueo y relectura: a partir de aquí ninguna otra oportunidad puede atribuirse este lead ni suprimirlo a la vez.
  const link = await lockStageLink(tx, tenantId, clientId, rows[0].id);
  if (!link) return { linkId: null, match: 'no_encontrado' };
  if (link.suppressed) return 'suprimido';
  if (prior.length && (prior.length > 1 || prior[0] !== link.id)) return { linkId: null, match: 'ambiguo' };
  const [other] = await tx
    .select({ id: adsGhlStageEvents.id })
    .from(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId), eq(adsGhlStageEvents.leadLinkId, link.id), ne(adsGhlStageEvents.opportunityKey, oppKey)))
    .limit(1);
  if (other) return { linkId: null, match: 'ambiguo' };
  return { linkId: link.id, match: 'exacto' };
}

// ── Configuración (pantalla) ──────────────────────────────────────────────────────────────────────────────────────────

/** Vista para la pantalla: sin subcuenta, sin secreto, sin claves de oportunidad. */
export async function getStageView(tenantId: string, clientId: string): Promise<StageView> {
  await requireClient(tenantId, clientId);
  const [conn, authorized, months] = await Promise.all([ghlConnection(tenantId, clientId), clientAuthorized(tenantId, clientId), retentionMonths(tenantId)]);
  const rows = await db.select().from(adsGhlStageConfigs).where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId))).orderBy(adsGhlStageConfigs.createdAt);
  const counts = rows.length
    ? await db
        .select({ configId: adsGhlStageEvents.configId, n: sql<number>`count(*)::int`, last: sql<string | null>`to_char(max(${adsGhlStageEvents.occurredAt}), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')` })
        .from(adsGhlStageEvents)
        .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId)))
        .groupBy(adsGhlStageEvents.configId)
    : [];
  const byConfig = new Map(counts.map((c) => [c.configId, c]));
  const [secret] = await db
    .select({ createdAt: adsGhlStageSecrets.createdAt, createdBy: adsGhlStageSecrets.createdBy })
    .from(adsGhlStageSecrets)
    .where(and(eq(adsGhlStageSecrets.tenantId, tenantId), eq(adsGhlStageSecrets.clientId, clientId), isNull(adsGhlStageSecrets.revokedAt)))
    .limit(1);
  const configs: StageConfigView[] = rows.map((r) => {
    const c = byConfig.get(r.id);
    const last = c?.last ? new Date(c.last) : null;
    return { ...toConfig(r), version: r.version, updatedAt: r.updatedAt.toISOString(), updatedBy: safeActor(r.updatedBy), events: Number(c?.n ?? 0), lastEventAt: last ? last.toISOString() : null };
  });
  const state: StageView['state'] = !conn ? 'desconectado' : !authorized ? 'sin_autorizar' : !configs.length ? 'sin_configurar' : configs.some((c) => c.enabled) ? 'activo' : 'configurado';
  return {
    state,
    connection: { connected: Boolean(conn), status: conn?.status ?? null },
    authorized,
    configs,
    secret: { active: Boolean(secret), createdAt: secret?.createdAt.toISOString() ?? null, createdBy: safeActor(secret?.createdBy) },
    retentionMonths: months,
    limits: { maxPipelines: STAGE_MAX_PIPELINES, maxSteps: STAGE_LIMITS.maxSteps }
  };
}

/**
 * Guarda un embudo (alta o cambio). Concurrencia optimista: `expectedVersion` 0 para uno nuevo, o la versión de la vista.
 * Encender exige conexión, cliente autorizado y una etapa cualificada o de venta.
 */
export async function saveStageConfig(tenantId: string, clientId: string, input: unknown, expectedVersion: number, by: string): Promise<{ version: number }> {
  await requireClient(tenantId, clientId);
  const v = normalizeStageConfig(input);
  if (!v.ok) throw new AdsStageError(v.errors.length === 1 ? v.errors[0] : `Hay ${v.errors.length} problemas en el embudo.`, v.errors);
  const cfg = v.config;
  const gates = enableGateErrors(cfg, { connected: Boolean(await ghlConnection(tenantId, clientId)), authorized: await clientAuthorized(tenantId, clientId) });
  if (gates.length) throw new AdsStageError(gates[0], gates);
  const expected = Math.trunc(Number(expectedVersion));
  const who = safeActor(by);
  const steps = cfg.steps.map((s) => ({ id: s.id, label: s.label, kind: s.kind }));
  const where = and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId), eq(adsGhlStageConfigs.pipelineId, cfg.pipelineId));
  if (!Number.isFinite(expected) || expected < 0) throw new AdsStageError('Versión no válida: recarga la página.');
  if (expected === 0) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(adsGhlStageConfigs).where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId)));
    if (Number(n) >= STAGE_MAX_PIPELINES) throw new AdsStageError(`Como mucho ${STAGE_MAX_PIPELINES} embudos por cliente.`);
    const ins = await db.insert(adsGhlStageConfigs).values({ tenantId, clientId, pipelineId: cfg.pipelineId, steps, enabled: cfg.enabled, version: 1, updatedBy: who }).onConflictDoNothing().returning({ version: adsGhlStageConfigs.version });
    if (!ins.length) throw new AdsStageError('Este embudo ya existe: recarga la página.');
    return { version: ins[0].version };
  }
  const up = await db
    .update(adsGhlStageConfigs)
    .set({ steps, enabled: cfg.enabled, version: sql`${adsGhlStageConfigs.version} + 1`, updatedBy: who, updatedAt: new Date() })
    .where(and(where, eq(adsGhlStageConfigs.version, expected)))
    .returning({ version: adsGhlStageConfigs.version });
  if (!up.length) throw new AdsStageError('Otra persona cambió este embudo: recarga la página.');
  return { version: up[0].version };
}

/** Borra un embudo y TODOS sus eventos (cascada). */
export async function deleteStageConfig(tenantId: string, clientId: string, pipelineId: string): Promise<{ deleted: boolean }> {
  await requireClient(tenantId, clientId);
  if (typeof pipelineId !== 'string' || !ID_RE.test(pipelineId)) throw new AdsStageError('Embudo no válido.');
  const r = await db
    .delete(adsGhlStageConfigs)
    .where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId), eq(adsGhlStageConfigs.pipelineId, pipelineId)))
    .returning({ id: adsGhlStageConfigs.id });
  return { deleted: r.length > 0 };
}

/**
 * Crea un secreto nuevo para el workflow y revoca el anterior en la misma transacción. Devuelve el valor UNA sola vez
 * (para pegarlo en GoHighLevel); aquí solo queda su hash.
 */
export async function rotateStageSecret(tenantId: string, clientId: string, by: string): Promise<{ secret: string; createdAt: string }> {
  await requireClient(tenantId, clientId);
  if (!(await ghlConnection(tenantId, clientId))) throw new AdsStageError('Conecta antes GoHighLevel en la ficha del cliente.');
  const secret = newStageSecret();
  const who = safeActor(by);
  try {
    const row = await db.transaction(async (tx) => {
      await tx
        .update(adsGhlStageSecrets)
        .set({ revokedAt: new Date(), revokedBy: who })
        .where(and(eq(adsGhlStageSecrets.tenantId, tenantId), eq(adsGhlStageSecrets.clientId, clientId), isNull(adsGhlStageSecrets.revokedAt)));
      const [r] = await tx.insert(adsGhlStageSecrets).values({ tenantId, clientId, secretHash: hashStageSecret(secret), createdBy: who }).returning({ createdAt: adsGhlStageSecrets.createdAt });
      return r;
    });
    return { secret, createdAt: row.createdAt.toISOString() };
  } catch {
    throw new AdsStageError('Otra persona cambió el secreto a la vez: inténtalo de nuevo.');
  }
}

/** Revoca el secreto activo: el workflow deja de poder escribir al momento. */
export async function revokeStageSecret(tenantId: string, clientId: string, by: string): Promise<{ revoked: boolean }> {
  await requireClient(tenantId, clientId);
  const r = await db
    .update(adsGhlStageSecrets)
    .set({ revokedAt: new Date(), revokedBy: safeActor(by) })
    .where(and(eq(adsGhlStageSecrets.tenantId, tenantId), eq(adsGhlStageSecrets.clientId, clientId), isNull(adsGhlStageSecrets.revokedAt)))
    .returning({ id: adsGhlStageSecrets.id });
  return { revoked: r.length > 0 };
}

// ── Informe y simulador ───────────────────────────────────────────────────────────────────────────────────────────────

/** Informe agrupado de un embudo con los eventos guardados (stageReport de model.ts) y cómo se enlazaron con los leads. */
export async function stageReportFor(tenantId: string, clientId: string, pipelineId: string, days = 90, now = new Date()): Promise<StageReportResult> {
  await requireClient(tenantId, clientId);
  if (typeof pipelineId !== 'string' || !ID_RE.test(pipelineId)) throw new AdsStageError('Embudo no válido.');
  const d = Math.max(1, Math.min(STAGE_REPORT_MAX_DAYS, Math.trunc(Number(days)) || 90));
  const [cfgRow] = await db.select().from(adsGhlStageConfigs).where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId), eq(adsGhlStageConfigs.pipelineId, pipelineId))).limit(1);
  if (!cfgRow) throw new AdsStageError('Este embudo no está configurado.');
  const rows = await db
    .select({ id: adsGhlStageEvents.id, stageId: adsGhlStageEvents.stageId, status: adsGhlStageEvents.status, opp: adsGhlStageEvents.opportunityKey, occurredAt: adsGhlStageEvents.occurredAt, timeSource: adsGhlStageEvents.timeSource, match: adsGhlStageEvents.match })
    .from(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId), eq(adsGhlStageEvents.configId, cfgRow.id), gte(adsGhlStageEvents.occurredAt, new Date(now.getTime() - d * 86_400_000))))
    .orderBy(adsGhlStageEvents.receivedAt)
    .limit(STAGE_LIMITS.maxEvents + 1);
  const truncated = rows.length > STAGE_LIMITS.maxEvents;
  const used = rows.slice(0, STAGE_LIMITS.maxEvents);
  // Ni la subcuenta ni el id real de la oportunidad: la clave pseudónima basta para agrupar.
  const events: StageEvent[] = used.map((r) => ({ locationId: REPORT_LOCATION, pipelineId, stageId: r.stageId, opportunityId: r.opp.slice(0, 64), contactId: null, submissionId: null, status: r.status, occurredAt: r.occurredAt.toISOString(), timeSource: r.timeSource as StageEvent['timeSource'], eventId: r.id }));
  const matches: StageMatchTotals = { events: used.length, exacto: 0, heredado: 0, sin_envio: 0, no_encontrado: 0, ambiguo: 0 };
  for (const r of used) if (r.match in matches) matches[r.match as StageMatch]++;
  return { report: stageReport(events, toConfig(cfgRow)), matches, days: d, truncated };
}

/**
 * Simulador en memoria: con el embudo guardado (`pipelineId`), uno propuesto (validado igual que al guardar) o el
 * ejemplo de demostración si no hay ninguno. Sin `events`, eventos sintéticos. No escribe nada ni llama a nadie.
 */
export async function simulateStages(tenantId: string, clientId: string, opts: { pipelineId?: string | null; proposed?: unknown; events?: unknown[] | null } = {}): Promise<StageSimResult> {
  await requireClient(tenantId, clientId);
  if (opts.events != null && (!Array.isArray(opts.events) || opts.events.length > STAGE_SIM_MAX_EVENTS)) throw new AdsStageError(`El simulador acepta hasta ${STAGE_SIM_MAX_EVENTS} eventos.`);
  let config: StageConfig;
  let mode: StageSimResult['mode'];
  let demoEvents: StageEvent[] | null = null;
  if (opts.proposed !== undefined) {
    const v = normalizeStageConfig(opts.proposed);
    if (!v.ok) throw new AdsStageError(v.errors[0], v.errors);
    config = { ...v.config, enabled: true };
    mode = 'propuesto';
  } else if (opts.pipelineId) {
    if (!ID_RE.test(opts.pipelineId)) throw new AdsStageError('Embudo no válido.');
    const [r] = await db.select().from(adsGhlStageConfigs).where(and(eq(adsGhlStageConfigs.tenantId, tenantId), eq(adsGhlStageConfigs.clientId, clientId), eq(adsGhlStageConfigs.pipelineId, opts.pipelineId))).limit(1);
    if (!r) throw new AdsStageError('Este embudo no está configurado.');
    config = { ...toConfig(r), enabled: true };
    mode = 'guardado';
  } else {
    const demo = stageDemo();
    config = demo.config;
    demoEvents = demo.events;
    mode = 'demo';
  }
  const events = (opts.events as StageEvent[] | null | undefined) ?? demoEvents ?? syntheticStageEvents(config);
  return { mode, report: stageReport(events, config), note: 'Simulación en memoria: no se guarda nada ni se llama a GoHighLevel ni a Google.' };
}

// ── Retención y borrado ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Purga de una cuenta: eventos caducados, de clientes que ya no autorizan leads en Ads y enlazados a leads suprimidos.
 * La llamará el planificador de leads de Ads (conexión pendiente, fuera de este encargo).
 */
export async function purgeStageEvents(tenantId: string, now = new Date()): Promise<{ expired: number; unauthorized: number; suppressed: number }> {
  const expired = await db.delete(adsGhlStageEvents).where(and(eq(adsGhlStageEvents.tenantId, tenantId), lte(adsGhlStageEvents.expiresAt, now))).returning({ id: adsGhlStageEvents.id });
  const allowed = (await db.select({ clientId: adsLeadClients.clientId }).from(adsLeadClients).where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.authorized, true)))).map((r) => r.clientId);
  const unauthorized = await db
    .delete(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), ...(allowed.length ? [notInArray(adsGhlStageEvents.clientId, allowed)] : [])))
    .returning({ id: adsGhlStageEvents.id });
  const gone = (await db.select({ id: adsLeadLinks.id }).from(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.stageSource, SUPPRESSED)))).map((r) => r.id);
  let suppressed = 0;
  for (let i = 0; i < gone.length; i += 500) {
    const r = await db.delete(adsGhlStageEvents).where(and(eq(adsGhlStageEvents.tenantId, tenantId), inArray(adsGhlStageEvents.leadLinkId, gone.slice(i, i + 500)))).returning({ id: adsGhlStageEvents.id });
    suppressed += r.length;
  }
  return { expired: expired.length, unauthorized: unauthorized.length, suppressed };
}

/** Borra todos los eventos de un cliente (a petición). Conserva los embudos y el secreto. */
export async function deleteClientStageEvents(tenantId: string, clientId: string): Promise<{ deleted: number }> {
  await requireClient(tenantId, clientId);
  const r = await db.delete(adsGhlStageEvents).where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId))).returning({ id: adsGhlStageEvents.id });
  return { deleted: r.length };
}
