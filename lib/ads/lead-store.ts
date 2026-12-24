import 'server-only';

// Módulo Google Ads · leads (paquete D): base de datos, interruptores, sumidero del núcleo, lista semanal, marcas, captura
// (MED-05, MED-15) y purga. Diseño: docs/ads/DISENO-TECNICO-ADS.md «Paso leads». Funciones internas: quien las llama ya
// comprobó el permiso. Nada de aquí envía nada a un cliente: la lista se ENTREGA al núcleo cuando una persona pulsa
// «Enviar», y el núcleo aplica su política de aprobación.
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsGhlStageEvents, adsLandingUrls, adsLeadClients, adsLeadLinks, adsLeadLists, adsLeadSettings, adsLeadUploads, clientLeads, clients, type AdsLeadClientRow, type AdsLeadSettingsRow } from '@/lib/db/schema';
import { decrypt, encrypt } from '@/lib/ai/encryption';
import { maskSecret } from '@/lib/auth/mask';
import { createClientMessage } from '@/lib/core/comms';
import type { NewLeadClick } from '@/lib/core/capabilities';
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { keyHint, parseServiceAccountKey, type ServiceAccountKey } from '@/lib/ads/rules';
import { checkableLandingUrl } from '@/lib/ads/landing-url';
import { LEAD_CAPTURE_MARKERS } from '@/lib/ads/lead-capture-script';
import { adsGhlIngest } from '@/lib/ads/ghl/store';
import { decideIngest } from '@/lib/ads/ghl/rules';
import type { StageSyncDeps, StageSyncReport } from '@/lib/ads/stages/sync';
import {
  clickLeak,
  clickPlatform,
  expiresAt,
  isInvalidReason,
  isStage,
  isTestClick,
  landingCarryVerdict,
  leadGate,
  LIST_MAX,
  mondayOf,
  parseListReply,
  RETENTION,
  testClickCode,
  weeklyListDraft,
  type InvalidReason,
  type LeadClientSwitches,
  type LeadStage,
  type LegalState
} from '@/lib/ads/lead-rules';

export class AdsLeadError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsLeadError';
  }
}

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
export const REVOKE_PURGE_DAYS = 30;
export const REPLY_KEEP_DAYS = 30;
/** Marca de un lead suprimido (stage_source): su fila queda vacía como lápida. */
export const SUPPRESSED = 'suprimid';

// --- Ajustes de la cuenta ---------------------------------------------------------------------------------------------

export async function getLeadSettings(tenantId: string): Promise<AdsLeadSettingsRow | null> {
  const [r] = await db.select().from(adsLeadSettings).where(eq(adsLeadSettings.tenantId, tenantId)).limit(1);
  return r ?? null;
}

export async function upsertLeadSettings(tenantId: string, patch: Partial<typeof adsLeadSettings.$inferInsert>): Promise<void> {
  await db
    .insert(adsLeadSettings)
    .values({ tenantId, ...patch, updatedAt: new Date() })
    .onConflictDoUpdate({ target: adsLeadSettings.tenantId, set: { ...patch, updatedAt: new Date() } });
}

export const legalOf = (s: AdsLeadSettingsRow | null): LegalState => ({ done: Boolean(s?.legalDone), by: s?.legalBy ?? null, at: s?.legalAt?.toISOString() ?? null, note: s?.legalNote ?? null });

export async function setLegal(tenantId: string, done: boolean, note: string, by: string): Promise<void> {
  const n = note.trim().slice(0, 1000);
  if (done && n.length < 5) throw new AdsLeadError('Escribe con qué asesoría y en qué fecha se hizo la consulta legal.');
  await upsertLeadSettings(tenantId, { legalDone: done, legalBy: by, legalAt: new Date(), legalNote: n || null, updatedBy: by });
}

export async function saveDmKey(tenantId: string, text: string | null, by: string): Promise<string | null> {
  const raw = String(text ?? '').trim();
  if (!raw) {
    await upsertLeadSettings(tenantId, { dmKeyEncrypted: null, dmKeyIv: null, dmKeyHint: null, updatedBy: by });
    return null;
  }
  const parsed = parseServiceAccountKey(raw);
  if (!parsed.ok) throw new AdsLeadError(parsed.error);
  const { encrypted, iv } = encrypt(JSON.stringify(parsed.key));
  const hint = keyHint(parsed.key, maskSecret);
  await upsertLeadSettings(tenantId, { dmKeyEncrypted: encrypted, dmKeyIv: iv, dmKeyHint: hint, updatedBy: by });
  return hint;
}

export function dmKeyOf(s: AdsLeadSettingsRow | null): ServiceAccountKey | null {
  if (!s?.dmKeyEncrypted || !s.dmKeyIv) return null;
  try {
    return JSON.parse(decrypt(s.dmKeyEncrypted, s.dmKeyIv)) as ServiceAccountKey;
  } catch {
    return null;
  }
}

export async function saveLeadValues(tenantId: string, v: { retentionMonths?: number; planPerWeek?: number; qualifiedValue?: number; currency?: string }, by: string): Promise<void> {
  const patch: Partial<typeof adsLeadSettings.$inferInsert> = { updatedBy: by };
  if (v.retentionMonths !== undefined) {
    const n = Math.round(Number(v.retentionMonths));
    if (!Number.isFinite(n) || n < RETENTION.min || n > RETENTION.max) throw new AdsLeadError(`La conservación va de ${RETENTION.min} a ${RETENTION.max} meses.`);
    patch.retentionMonths = n;
  }
  if (v.planPerWeek !== undefined) {
    const n = Math.round(Number(v.planPerWeek));
    if (!Number.isFinite(n) || n < 1 || n > 3) throw new AdsLeadError('El saneamiento va de 1 a 3 cuentas por semana.');
    patch.planPerWeek = n;
  }
  if (v.qualifiedValue !== undefined) {
    const n = Number(v.qualifiedValue);
    if (!Number.isFinite(n) || n < 0 || n > 100_000) throw new AdsLeadError('El valor del lead cualificado va de 0 a 100.000.');
    patch.qualifiedValue = n.toFixed(2);
  }
  if (v.currency !== undefined) {
    const c = String(v.currency).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(c)) throw new AdsLeadError('La moneda va en tres letras (EUR).');
    patch.currency = c;
  }
  await upsertLeadSettings(tenantId, patch);
}

// --- Interruptores por cliente ----------------------------------------------------------------------------------------

export async function getLeadClient(tenantId: string, clientId: string): Promise<AdsLeadClientRow | null> {
  if (!isUuid(clientId)) return null;
  const [r] = await db.select().from(adsLeadClients).where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.clientId, clientId))).limit(1);
  return r ?? null;
}

export const switchesOf = (r: AdsLeadClientRow | null): LeadClientSwitches => ({
  authorized: Boolean(r?.authorized),
  sensitive: r?.sensitive ?? null,
  sensitiveCaptureAllowed: Boolean(r?.sensitiveCaptureAllowed),
  weeklyList: Boolean(r?.weeklyList),
  uploadEnabled: Boolean(r?.uploadEnabled),
  nativeOffConfirmed: Boolean(r?.nativeOffConfirmed)
});

export async function upsertLeadClient(tenantId: string, clientId: string, patch: Partial<typeof adsLeadClients.$inferInsert>): Promise<void> {
  const [own] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  if (!own) throw new AdsLeadError('Cliente no encontrado.');
  await db
    .insert(adsLeadClients)
    .values({ tenantId, clientId, ...patch, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [adsLeadClients.tenantId, adsLeadClients.clientId], set: { ...patch, updatedAt: new Date() } });
}

/** Cuentas reales (no simuladas) vinculadas a un cliente. */
export async function clientAccounts(tenantId: string, clientId: string) {
  return db
    .select({ id: adsAccounts.id, customerId: adsAccounts.customerId, name: adsAccounts.name, currency: adsAccounts.currency, timeZone: adsAccounts.timeZone })
    .from(adsAccounts)
    .where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.clientId, clientId), eq(adsAccounts.simulated, false)));
}

// --- Sumidero del núcleo (L.3) ----------------------------------------------------------------------------------------

/**
 * Recibe del núcleo los leads de una página de la descarga de GoHighLevel. Sin los dos interruptores, descarta todo (no
 * queda nada). Con ellos, guarda el enlace; los identificadores de clic SOLO si además el sector no lo bloquea y el
 * visitante dio su consentimiento (auditoría Opus, punto 7). Idempotente por lead.
 */
export async function adsLeadSink(tenantId: string, clientId: string, leads: NewLeadClick[]): Promise<void> {
  if (!leads.length) return;
  const [settings, client] = await Promise.all([getLeadSettings(tenantId), getLeadClient(tenantId, clientId)]);
  const gate = leadGate(legalOf(settings), switchesOf(client));
  // El código de la prueba de instalación se reconoce aunque no se guarde nada.
  const testCode = testClickCode(clientId);
  const testSeen = leads.some((l) => l.gclid && l.gclid.toUpperCase().startsWith(testCode));
  if (testSeen && client && !client.captureVerifiedAt && gate.quality) await upsertLeadClient(tenantId, clientId, { captureVerifiedAt: new Date() });
  if (!gate.quality) return;
  // ADS-17-GHL: con reparto de formularios, solo entran los formularios asignados (los demás se quedan en client_leads del
  // núcleo, que no se toca) y la cuenta sale del reparto. Sin reparto, el comportamiento de siempre (decideIngest «todos»).
  const { cfg, accounts, campaigns } = await adsGhlIngest(tenantId, clientId);
  const months = settings?.retentionMonths ?? RETENTION.default;
  const decided = leads.map((l) => ({ l, d: decideIngest({ formId: l.formId, channel: l.channel, gclid: l.gclid, gbraid: l.gbraid, wbraid: l.wbraid, utm: l.utm }, cfg, accounts, campaigns) })).filter((x) => x.d.ingest);
  if (!decided.length) return;
  const rows = decided.map(({ l, d }) => {
    const keepIds = gate.capture && l.consent === 'granted';
    const isTest = isTestClick(l.gclid);
    return {
      tenantId,
      clientId,
      leadId: l.leadId,
      accountId: d.accountId,
      campaignNativeId: d.campaignNativeId,
      campaignBy: d.campaignBy,
      platform: clickPlatform(l),
      hasClickId: Boolean(l.gclid || l.gbraid || l.wbraid || l.msclkid || l.fbclid),
      gclid: keepIds ? l.gclid : null,
      gbraid: keepIds ? l.gbraid : null,
      wbraid: keepIds ? l.wbraid : null,
      clickAt: keepIds ? l.clickAt : null,
      utm: Object.fromEntries(Object.entries(l.utm).filter(([k]) => k.startsWith('utm_') || k === 'kj_cid')),
      consent: l.consent,
      personalization: l.personalization,
      submittedAt: l.submittedAt,
      isTest,
      expiresAt: expiresAt(l.submittedAt, months)
    };
  });
  await db.insert(adsLeadLinks).values(rows).onConflictDoNothing({ target: adsLeadLinks.leadId });
}

/** Enlace de un lead (lo crea sin identificadores si el lead llegó antes de la autorización). */
async function ensureLink(tenantId: string, clientId: string, leadId: string, months: number): Promise<string | null> {
  const [l] = await db.select({ id: adsLeadLinks.id }).from(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.leadId, leadId))).limit(1);
  if (l) return l.id;
  const [lead] = await db.select({ id: clientLeads.id, submittedAt: clientLeads.submittedAt, hasGclid: clientLeads.hasGclid }).from(clientLeads).where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), eq(clientLeads.id, leadId))).limit(1);
  if (!lead) return null;
  const [ins] = await db
    .insert(adsLeadLinks)
    .values({ tenantId, clientId, leadId, submittedAt: lead.submittedAt, hasClickId: lead.hasGclid, platform: lead.hasGclid ? 'google' : 'ninguna', expiresAt: expiresAt(lead.submittedAt, months) })
    .onConflictDoNothing({ target: adsLeadLinks.leadId })
    .returning({ id: adsLeadLinks.id });
  if (ins) return ins.id;
  const [again] = await db.select({ id: adsLeadLinks.id }).from(adsLeadLinks).where(eq(adsLeadLinks.leadId, leadId)).limit(1);
  return again?.id ?? null;
}

// --- Marcas (manual y desde la lista) ---------------------------------------------------------------------------------

export type MarkInput = { stage: LeadStage; invalidReason?: InvalidReason | null; value?: number | null; service?: string | null };

function cleanMark(m: MarkInput): { stage: LeadStage; invalidReason: InvalidReason | null; value: string | null; service: string | null } {
  if (!isStage(m.stage)) throw new AdsLeadError('Etapa no válida.');
  const reason = m.stage === 'no_valido' ? (isInvalidReason(m.invalidReason) ? m.invalidReason : 'otro') : null;
  let value: string | null = null;
  if (m.value !== undefined && m.value !== null && String(m.value) !== '') {
    const n = Number(m.value);
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw new AdsLeadError('El valor va de 0 a 10.000.000.');
    value = n.toFixed(2);
  }
  const service = m.service ? String(m.service).trim().slice(0, 120) || null : null;
  return { stage: m.stage, invalidReason: reason, value, service };
}

export async function markLink(tenantId: string, linkId: string, m: MarkInput, by: string): Promise<void> {
  if (!isUuid(linkId)) throw new AdsLeadError('Lead no encontrado.');
  const [l] = await db.select({ clientId: adsLeadLinks.clientId }).from(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.id, linkId))).limit(1);
  if (!l) throw new AdsLeadError('Lead no encontrado.');
  const [s, c] = await Promise.all([getLeadSettings(tenantId), getLeadClient(tenantId, l.clientId)]);
  if (!leadGate(legalOf(s), switchesOf(c)).quality) throw new AdsLeadError('Este cliente no tiene los leads activados (consulta legal y autorización).');
  const v = cleanMark(m);
  await db.update(adsLeadLinks).set({ ...v, stageSource: 'manual', stageBy: by.slice(0, 120), stageAt: new Date() }).where(and(eq(adsLeadLinks.id, linkId), sql`${adsLeadLinks.stageSource} IS DISTINCT FROM ${SUPPRESSED}`));
}

// --- Lista semanal (L.5) ----------------------------------------------------------------------------------------------

const weekLabel = (ymd: string) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`));

/** Prepara (si no existe) el borrador de la semana pasada para cada cliente con la lista encendida. No envía nada. */
export async function prepareWeeklyLists(tenantId: string, now = new Date()): Promise<{ created: number }> {
  const s = await getLeadSettings(tenantId);
  if (!s?.legalDone) return { created: 0 };
  const rows = await db.select().from(adsLeadClients).where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.authorized, true), eq(adsLeadClients.weeklyList, true)));
  const thisMonday = mondayOf(now);
  const week = new Date(`${thisMonday}T00:00:00Z`);
  week.setUTCDate(week.getUTCDate() - 7);
  const weekYmd = week.toISOString().slice(0, 10);
  let created = 0;
  for (const r of rows) {
    if (!leadGate(legalOf(s), switchesOf(r)).weeklyList) continue;
    created += (await createListFor(tenantId, r.clientId, weekYmd)) ? 1 : 0;
  }
  return { created };
}

export async function createListFor(tenantId: string, clientId: string, weekYmd: string): Promise<boolean> {
  const [c] = await db.select({ name: clients.name }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  if (!c) return false;
  const from = new Date(`${weekYmd}T00:00:00Z`);
  const to = new Date(from.getTime() + 7 * 86_400_000);
  const leads = await db
    .select({ id: clientLeads.id, at: clientLeads.submittedAt, formName: clientLeads.formName, page: clientLeads.pageUrl, channel: clientLeads.channel })
    .from(clientLeads)
    .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), gte(clientLeads.submittedAt, from), lt(clientLeads.submittedAt, to)))
    .orderBy(desc(clientLeads.submittedAt))
    .limit(200);
  if (!leads.length) return false;
  const picked = leads.slice(0, LIST_MAX).sort((a, b) => a.at.getTime() - b.at.getTime());
  const items = picked.map((l, i) => ({ n: i + 1, leadId: l.id, at: l.at.toISOString(), formName: l.formName, page: l.page, channel: l.channel }));
  const d = weeklyListDraft(c.name, weekLabel(weekYmd), items.map((x) => ({ ...x, at: new Date(x.at) })), Math.max(0, leads.length - LIST_MAX));
  const ins = await db.insert(adsLeadLists).values({ tenantId, clientId, week: weekYmd, items, omitted: Math.max(0, leads.length - LIST_MAX), subject: d.subject, body: d.body }).onConflictDoNothing().returning({ id: adsLeadLists.id });
  return ins.length > 0;
}

export async function getList(tenantId: string, listId: string) {
  if (!isUuid(listId)) return null;
  const [l] = await db.select().from(adsLeadLists).where(and(eq(adsLeadLists.tenantId, tenantId), eq(adsLeadLists.id, listId))).limit(1);
  return l ?? null;
}

/** Una persona envía la lista: se entrega al núcleo (política de aprobación del cliente). Nunca la envía la herramienta sola. */
export async function sendList(tenantId: string, listId: string, edit: { subject?: string; body?: string }, user: { id: number; name: string }): Promise<{ status: string; recipients: string[] }> {
  const l = await getList(tenantId, listId);
  if (!l) throw new AdsLeadError('Lista no encontrada.');
  if (l.status !== 'borrador') throw new AdsLeadError('Esta lista ya no es un borrador.');
  const [s, c] = await Promise.all([getLeadSettings(tenantId), getLeadClient(tenantId, l.clientId)]);
  if (!leadGate(legalOf(s), switchesOf(c)).weeklyList) throw new AdsLeadError('La lista semanal no está activa para este cliente.');
  const subject = (edit.subject ?? l.subject).trim().slice(0, 300);
  const body = (edit.body ?? l.body).trim().slice(0, 20000);
  const r = await createClientMessage({ tenantId, clientId: l.clientId, kind: 'preguntas', subject, body, author: { kind: 'persona', name: user.name, userId: user.id }, dedupeKey: `ads-leads:lista:${l.id}`, forceApproval: true }); // M4 (auditoría 11 dic): texto libre con permiso edit
  if (!r.ok) throw new AdsLeadError(r.detail);
  await db.update(adsLeadLists).set({ status: 'enviada', subject, body, messageId: r.id, sentBy: user.name.slice(0, 120), sentAt: new Date(), updatedAt: new Date() }).where(eq(adsLeadLists.id, l.id));
  return { status: r.status, recipients: r.recipients };
}

/** La persona la envía por otro canal (WhatsApp): queda «enviada» sin mensaje del núcleo y marcará a mano. */
export async function markListSentElsewhere(tenantId: string, listId: string, by: string): Promise<void> {
  const l = await getList(tenantId, listId);
  if (!l || l.status !== 'borrador') throw new AdsLeadError('Esta lista ya no es un borrador.');
  await db.update(adsLeadLists).set({ status: 'enviada', sentBy: by.slice(0, 120), sentAt: new Date(), updatedAt: new Date() }).where(eq(adsLeadLists.id, l.id));
}

export async function discardList(tenantId: string, listId: string): Promise<void> {
  const l = await getList(tenantId, listId);
  if (!l || l.status === 'cerrada') throw new AdsLeadError('Esta lista ya está cerrada.');
  await db.update(adsLeadLists).set({ status: 'descartada', updatedAt: new Date() }).where(eq(adsLeadLists.id, l.id));
}

/** Oyente del núcleo: une la respuesta del cliente a su lista y propone (sin marcar) qué números eran buenos. */
export async function onClientReply(r: { tenantId: string; messageId: string; kind: string; text: string }): Promise<void> {
  if (r.kind !== 'preguntas') return;
  const [l] = await db.select().from(adsLeadLists).where(and(eq(adsLeadLists.tenantId, r.tenantId), eq(adsLeadLists.messageId, r.messageId))).limit(1);
  if (!l || l.status === 'cerrada' || l.status === 'descartada') return;
  const text = String(r.text ?? '').slice(0, 4000);
  const sug = parseListReply(text, l.items.length);
  await db.update(adsLeadLists).set({ status: 'respondida', replyText: text, repliedAt: new Date(), suggestion: sug as unknown as Record<string, number[]>, updatedAt: new Date() }).where(eq(adsLeadLists.id, l.id));
}

/** Guarda la respuesta pegada a mano (llegó por otro canal) y calcula la propuesta. */
export async function pasteReply(tenantId: string, listId: string, text: string): Promise<void> {
  const l = await getList(tenantId, listId);
  if (!l || l.status === 'cerrada' || l.status === 'descartada') throw new AdsLeadError('Esta lista ya está cerrada.');
  const t = String(text ?? '').slice(0, 4000);
  await db.update(adsLeadLists).set({ status: 'respondida', replyText: t, repliedAt: new Date(), suggestion: parseListReply(t, l.items.length) as unknown as Record<string, number[]>, updatedAt: new Date() }).where(eq(adsLeadLists.id, l.id));
}

/**
 * Una persona confirma las marcas de la lista. «Bueno» de la lista = VÁLIDO (no cualificado: auditoría Opus, punto 14,
 * para no subir a Google como cualificado un «bueno» de un correo); «venta» = venta. Cierra la lista.
 */
/** Lote 6A (U22): `close` = false guarda las marcas sin cerrar la lista («Guardar marcas»); true las guarda y la cierra. */
/**
 * Guarda las marcas de la lista (y la cierra con `close`). Lote final (revisor de la tanda 6, BAJO): «nuevo» en un contacto
 * ya marcado desde una lista quita esa marca (vuelve a «nuevo»), salvo que ya tenga una subida a Google (allí no se retira):
 * esos se cuentan en `kept`. Una marca puesta a mano en el lead (no desde una lista) no se toca.
 */
export async function confirmListMarks(tenantId: string, listId: string, marks: { n: number; stage: LeadStage; invalidReason?: InvalidReason | null }[], by: string, opts: { close?: boolean } = {}): Promise<{ marked: number; closed: boolean; reverted: number; kept: number }> {
  const l = await getList(tenantId, listId);
  if (!l || l.status === 'cerrada' || l.status === 'descartada') throw new AdsLeadError('Esta lista ya está cerrada.');
  const [s, c] = await Promise.all([getLeadSettings(tenantId), getLeadClient(tenantId, l.clientId)]);
  if (!leadGate(legalOf(s), switchesOf(c)).quality) throw new AdsLeadError('Este cliente no tiene los leads activados.');
  let marked = 0;
  let reverted = 0;
  let kept = 0;
  for (const m of marks.slice(0, LIST_MAX)) {
    const item = l.items.find((i) => i.n === Number(m.n));
    if (!item) continue;
    if (m.stage === 'nuevo') {
      const [link] = await db.select({ id: adsLeadLinks.id, stage: adsLeadLinks.stage, stageSource: adsLeadLinks.stageSource }).from(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.leadId, item.leadId))).limit(1);
      if (!link || link.stage === 'nuevo' || link.stageSource !== 'lista') continue;
      // Revisor: una sola sentencia (si entre medias se crea una subida, no se revierte).
      const done = await db
        .update(adsLeadLinks)
        .set({ stage: 'nuevo', invalidReason: null, stageSource: 'lista', stageBy: by.slice(0, 120), stageAt: new Date() })
        .where(and(eq(adsLeadLinks.id, link.id), eq(adsLeadLinks.stageSource, 'lista'), sql`NOT EXISTS (SELECT 1 FROM ${adsLeadUploads} WHERE ${adsLeadUploads.linkId} = ${link.id})`))
        .returning({ id: adsLeadLinks.id });
      if (done.length) reverted++;
      else kept++;
      continue;
    }
    const v = cleanMark({ stage: m.stage, invalidReason: m.invalidReason ?? null });
    const linkId = await ensureLink(tenantId, l.clientId, item.leadId, s?.retentionMonths ?? RETENTION.default);
    if (!linkId) continue;
    await db.update(adsLeadLinks).set({ stage: v.stage, invalidReason: v.invalidReason, stageSource: 'lista', stageBy: by.slice(0, 120), stageAt: new Date() }).where(and(eq(adsLeadLinks.id, linkId), sql`${adsLeadLinks.stageSource} IS DISTINCT FROM ${SUPPRESSED}`));
    marked++;
  }
  const close = opts.close !== false;
  if (close) await db.update(adsLeadLists).set({ status: 'cerrada', confirmedBy: by.slice(0, 120), confirmedAt: new Date(), updatedAt: new Date() }).where(eq(adsLeadLists.id, l.id));
  else await db.update(adsLeadLists).set({ updatedAt: new Date() }).where(eq(adsLeadLists.id, l.id));
  return { marked, closed: close, reverted, kept };
}

// --- Captura: MED-05 y MED-15 (L.3) -----------------------------------------------------------------------------------

/** MED-05 con datos del núcleo (sin datos personales): leads de Google de 30 días con y sin identificador. */
export async function clickLeakFor(tenantId: string, clientId: string, now = new Date()) {
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [r] = await db
    .select({
      google: sql<number>`count(*) FILTER (WHERE ${clientLeads.hasGclid} OR lower(coalesce(${clientLeads.utm}->>'utm_source', '')) LIKE 'google%')::int`,
      withId: sql<number>`count(*) FILTER (WHERE ${clientLeads.hasGclid})::int`
    })
    .from(clientLeads)
    .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), gte(clientLeads.submittedAt, since)));
  return { google: Number(r?.google ?? 0), withId: Number(r?.withId ?? 0), ...clickLeak(Number(r?.google ?? 0), Number(r?.withId ?? 0)) };
}

/** Sigue redirecciones (hasta 5) con el rastreador seguro del núcleo. */
async function followWith(fetcher: Fetcher, url: string) {
  let current = url;
  for (let hops = 0; hops <= 5; hops++) {
    const r = await fetcher(current);
    if (r.status >= 300 && r.status < 400 && r.location) {
      try {
        current = new URL(r.location, current).toString();
      } catch {
        return { finalUrl: null, status: r.status, error: 'Redirección no válida', html: null, hops };
      }
      continue;
    }
    return { finalUrl: current, status: r.status || null, error: r.error ?? null, html: r.body, hops };
  }
  return { finalUrl: null, status: null, error: 'Demasiadas redirecciones', html: null, hops: 5 };
}

/** MED-15 automático: las 5 landings con más gasto del cliente, pedidas con un identificador de prueba. Semanal. */
export async function checkCaptureLandings(tenantId: string, clientId: string, fetcher: Fetcher = safeFetcher): Promise<{ checked: number; carrying: number; script: number }> {
  const accounts = await clientAccounts(tenantId, clientId);
  if (!accounts.length) return { checked: 0, carrying: 0, script: 0 };
  const urls = await db
    .select({ url: adsLandingUrls.url })
    .from(adsLandingUrls)
    .where(inArray(adsLandingUrls.accountId, accounts.map((a) => a.id)))
    .orderBy(desc(sql`coalesce(${adsLandingUrls.cost7d}, 0)`))
    .limit(5);
  let checked = 0;
  const testId = `KJTESTMED15${Date.now().toString(36)}`;
  const results: { url: string; carries: boolean | null; script: string | null; note: string }[] = [];
  for (const u of urls) {
    // La misma dirección que comprueba landing.ts (sin marcas de Google). Si no la hay, no se pide nada ni se afirma nada.
    const c = checkableLandingUrl(u.url);
    if (!c.ok) {
      results.push({ url: u.url.replace(/[?#].*$/, '').slice(0, 300), carries: null, script: null, note: `No comprobable: ${c.reason}.` });
      continue;
    }
    const x = new URL(c.url);
    x.searchParams.set('gclid', testId);
    checked++;
    const r = await followWith(fetcher, x.toString());
    const v = landingCarryVerdict(r, LEAD_CAPTURE_MARKERS, testId);
    results.push({ url: c.url.replace(/[?#].*$/, '').slice(0, 300), carries: v.carries, script: v.script, note: v.note });
  }
  await upsertLeadClient(tenantId, clientId, { captureCheck: { at: new Date().toISOString(), results } });
  return { checked, carrying: results.filter((r) => r.carries).length, script: results.filter((r) => r.script === 'visible').length };
}

// --- Supresión y purga (L.4; auditoría Opus, puntos 8, 9 y 11) ---------------------------------------------------------

/**
 * ADS-17-RETENTION: almacén de etapas cargado bajo demanda. stages/store.ts importa SUPPRESSED de este archivo; un import
 * estático cerraría el ciclo al cargar el módulo.
 */
const stageStore = () => import('@/lib/ads/stages/store');
const STAGE_CHUNK = 500;

/**
 * Borra los eventos de etapa de unos enlaces de lead Y los de las mismas oportunidades que no tienen enlace (lead_link_id
 * es ON DELETE SET NULL; un evento «sin_envio», «ambiguo» o ya desenlazado de la misma persona tampoco se queda). Siempre
 * acotado a la cuenta y al cliente de cada oportunidad. Se llama ANTES de borrar los enlaces.
 */
async function deleteStageEventsForLinks(tenantId: string, linkIds: string[]): Promise<number> {
  let deleted = 0;
  const ids = [...new Set(linkIds.filter(isUuid))];
  for (let i = 0; i < ids.length; i += STAGE_CHUNK) {
    const chunk = ids.slice(i, i + STAGE_CHUNK);
    const opps = await db
      .selectDistinct({ clientId: adsGhlStageEvents.clientId, opp: adsGhlStageEvents.opportunityKey })
      .from(adsGhlStageEvents)
      .where(and(eq(adsGhlStageEvents.tenantId, tenantId), inArray(adsGhlStageEvents.leadLinkId, chunk)));
    const byClient = new Map<string, string[]>();
    for (const o of opps) byClient.set(o.clientId, [...(byClient.get(o.clientId) ?? []), o.opp]);
    const related: SQL[] = [inArray(adsGhlStageEvents.leadLinkId, chunk)];
    for (const [clientId, keys] of byClient) related.push(and(eq(adsGhlStageEvents.clientId, clientId), inArray(adsGhlStageEvents.opportunityKey, keys)) as SQL);
    const r = await db
      .delete(adsGhlStageEvents)
      .where(and(eq(adsGhlStageEvents.tenantId, tenantId), or(...related)))
      .returning({ id: adsGhlStageEvents.id });
    deleted += r.length;
  }
  return deleted;
}

/** Eventos de etapa de un cliente: por el almacén de etapas; si el cliente ya no es de la cuenta, borrado acotado directo. */
async function deleteClientStages(tenantId: string, clientId: string): Promise<number> {
  const { deleteClientStageEvents, AdsStageError } = await stageStore();
  try {
    return (await deleteClientStageEvents(tenantId, clientId)).deleted;
  } catch (e) {
    if (!(e instanceof AdsStageError)) throw e;
    if (!isUuid(clientId)) return 0;
    const r = await db
      .delete(adsGhlStageEvents)
      .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId)))
      .returning({ id: adsGhlStageEvents.id });
    return r.length;
  }
}

/**
 * Borra el enlace de un lead (supresión a petición). Lo ya subido a Google no se puede retirar: queda anotado. También
 * borra sus eventos de etapa (ADS-17-RETENTION), incluidos los de la misma oportunidad que quedaron sin enlace.
 */
export async function suppressLink(tenantId: string, linkId: string, by: string): Promise<{ uploaded: boolean; stageEvents: number }> {
  if (!isUuid(linkId)) throw new AdsLeadError('Lead no encontrado.');
  const ups = await db.select({ id: adsLeadUploads.id, status: adsLeadUploads.status }).from(adsLeadUploads).where(and(eq(adsLeadUploads.tenantId, tenantId), eq(adsLeadUploads.linkId, linkId)));
  const uploaded = ups.some((u) => ['enviada', 'confirmada', 'desconocido'].includes(u.status));
  if (ups.length) await db.update(adsLeadUploads).set({ suppressedNote: `Suprimido por ${by.slice(0, 80)} el ${new Date().toISOString().slice(0, 10)}${uploaded ? '; ya enviado a Google, que no permite retirarlo' : ''}.`, updatedAt: new Date() }).where(inArray(adsLeadUploads.id, ups.map((u) => u.id)));
  // Se vacía en vez de borrar: la fila hace de lápida para que la siguiente descarga (ventana solapada) no lo vuelva a
  // guardar (el sumidero no pisa una fila existente). Sin identificadores, UTM, campaña, valor ni servicio.
  const del = await db
    .update(adsLeadLinks)
    .set({ gclid: null, gbraid: null, wbraid: null, clickAt: null, utm: {}, campaignNativeId: null, campaignBy: null, accountId: null, hasClickId: false, platform: 'ninguna', consent: 'denied', personalization: 'denied', value: null, currency: null, service: null, stageSource: SUPPRESSED, stageBy: by.slice(0, 120), stageAt: new Date() })
    .where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.id, linkId)))
    .returning({ id: adsLeadLinks.id });
  if (!del.length) throw new AdsLeadError('Lead no encontrado.');
  // Después de la lápida: la ingesta de etapas ya rechaza el lead suprimido, así que no entra nada nuevo entre medias.
  const stageEvents = await deleteStageEventsForLinks(tenantId, [linkId]);
  return { uploaded, stageEvents };
}

/**
 * Borra todos los datos de leads de un cliente en este módulo (eventos de etapa, enlaces y listas). No toca el CRM, el
 * núcleo, los embudos ni el secreto del workflow. Los eventos van primero: al borrar el enlace quedarían sin él.
 */
export async function deleteClientLeadData(tenantId: string, clientId: string): Promise<{ links: number; lists: number; stageEvents: number }> {
  const stageEvents = await deleteClientStages(tenantId, clientId);
  const links = await db.delete(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, clientId))).returning({ id: adsLeadLinks.id });
  const lists = await db.delete(adsLeadLists).where(and(eq(adsLeadLists.tenantId, tenantId), eq(adsLeadLists.clientId, clientId))).returning({ id: adsLeadLists.id });
  return { links: links.length, lists: lists.length, stageEvents };
}

export type LeadPurgeResult = {
  expired: number;
  revoked: number;
  replies: number;
  /** Eventos de etapa borrados: de enlaces caducados o revocados, y la purga propia del almacén de etapas. */
  stages: { linked: number; expired: number; unauthorized: number; suppressed: number };
  /**
   * ADS-17-SYNC: conciliación de eventos de etapa pendientes con su lead (una pasada, tras la purga). Solo conteos.
   * Ausente si está apagada o no hay clientes candidatos; 'error' si falló: la purga ya está hecha y no se ve afectada.
   */
  stageLinks?: StageSyncReport | 'error';
};

/** ADS-17-SYNC: conciliación periódica cargada bajo demanda (stages/sync.ts importa de este archivo). */
const stageSync = () => import('@/lib/ads/stages/sync');

/**
 * Purga diaria: enlaces caducados, clientes con la autorización retirada hace > 30 días (salvo retención anotada), textos
 * de respuesta y eventos de etapa (ADS-17-RETENTION: los de esos enlaces y purgeStageEvents del almacén de etapas).
 */
export async function purgeLeadData(tenantId: string, now = new Date(), opts: { stageLinks?: StageSyncDeps } = {}): Promise<LeadPurgeResult> {
  const expiredIds = (await db.select({ id: adsLeadLinks.id }).from(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tenantId), lte(adsLeadLinks.expiresAt, now)))).map((r) => r.id);
  let linked = await deleteStageEventsForLinks(tenantId, expiredIds);
  const expired: { id: string }[] = [];
  for (let i = 0; i < expiredIds.length; i += STAGE_CHUNK) {
    expired.push(...(await db.delete(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tenantId), inArray(adsLeadLinks.id, expiredIds.slice(i, i + STAGE_CHUNK)), lte(adsLeadLinks.expiresAt, now))).returning({ id: adsLeadLinks.id })));
  }
  const revokedClients = await db
    .select({ clientId: adsLeadClients.clientId })
    .from(adsLeadClients)
    .where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.authorized, false), isNotNull(adsLeadClients.revokedAt), lte(adsLeadClients.revokedAt, new Date(now.getTime() - REVOKE_PURGE_DAYS * 86_400_000)), isNull(adsLeadClients.purgeHoldNote)));
  let revoked = 0;
  for (const c of revokedClients) {
    const d = await deleteClientLeadData(tenantId, c.clientId);
    revoked += d.links;
    linked += d.stageEvents;
  }
  const replies = await db
    .update(adsLeadLists)
    .set({ replyText: null, updatedAt: now })
    .where(and(eq(adsLeadLists.tenantId, tenantId), isNotNull(adsLeadLists.replyText), lte(adsLeadLists.repliedAt, new Date(now.getTime() - REPLY_KEEP_DAYS * 86_400_000))))
    .returning({ id: adsLeadLists.id });
  // Al final: la purga de leads ya ha terminado si la de etapas falla (el planificador registra el error del paso).
  const { purgeStageEvents } = await stageStore();
  const st = await purgeStageEvents(tenantId, now);
  const result: LeadPurgeResult = { expired: expired.length, revoked, replies: replies.length, stages: { linked, ...st } };
  // ADS-17-SYNC: una sola pasada al día, después de purgar (no se enlazan eventos que se iban a borrar). Apagada salvo
  // ADS_GHL_EVENTS_ENABLED=1; GoHighLevel solo se lee. Si falla, la purga ya hecha se devuelve igual.
  try {
    const { syncStageLinks } = await stageSync();
    const sync = await syncStageLinks(tenantId, now, { mode: 'aplicar', ...opts.stageLinks });
    // Apagada o sin clientes candidatos no deja rastro en el resultado (mismo resultado que antes de ADS-17-SYNC).
    if (sync.state !== 'apagado' && sync.clients.candidates > 0) result.stageLinks = sync;
  } catch (e) {
    console.error('[ads/leads] fallo en la conciliación de etapas', e instanceof Error ? e.name : 'desconocido');
    result.stageLinks = 'error';
  }
  return result;
}

// --- Lecturas para las pantallas --------------------------------------------------------------------------------------

export async function linksFor(tenantId: string, clientId: string, since: Date) {
  return db
    .select()
    .from(adsLeadLinks)
    .where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, clientId), gte(adsLeadLinks.submittedAt, since), sql`${adsLeadLinks.stageSource} IS DISTINCT FROM ${SUPPRESSED}`))
    .orderBy(desc(adsLeadLinks.submittedAt));
}

export async function listsFor(tenantId: string, clientId: string, limit = 8) {
  return db.select().from(adsLeadLists).where(and(eq(adsLeadLists.tenantId, tenantId), eq(adsLeadLists.clientId, clientId))).orderBy(desc(adsLeadLists.week)).limit(limit);
}

export async function leadClientRows(tenantId: string) {
  return db.select().from(adsLeadClients).where(eq(adsLeadClients.tenantId, tenantId)).orderBy(asc(adsLeadClients.clientId));
}
