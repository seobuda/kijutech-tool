// Módulo Google Ads · GoHighLevel multiformulario: reglas puras (ADS-17-GHL, 17 dic 2026). Sin base de datos ni red: se
// prueban en tests/ads-ghl.test.ts. Contrato completo en lib/ads/ghl/index.ts.
//
// Qué decide esto:
//  - Qué formularios de GoHighLevel entran en Ads y a qué cuenta (y, opcionalmente, campaña) se asignan.
//  - Qué hace el sumidero de Ads con cada envío (decideIngest). El núcleo guarda TODOS los envíos en client_leads; este
//    filtro solo decide qué pasa a ads_lead_links.
// Atribución honesta: la campaña sale de la evidencia del clic (kj_cid / utm_campaign dentro de la cuenta asignada). La
// campaña fijada en el formulario solo se usa si el envío trae evidencia de clic de Google, y queda marcada como «form»
// (asignada por formulario, no medida). Un envío orgánico de un formulario asignado entra sin campaña.
import { GHL_FORM_ID, leadClickData, parseGhlSubmission, type GhlForm } from '@/lib/core/leads-rules';
import { resolveCampaign } from '@/lib/ads/lead-rules';

/** Clave del consumidor en el reparto del núcleo (`client_connections.detail.formRouting.ads`). */
export const ADS_GHL_CONSUMER = 'ads';
export const MAX_FORM_MAPPINGS = 200;
export const SIM_MAX_SUBMISSIONS = 200;

export type AdsFormMapping = { formId: string; accountId: string | null; campaignNativeId: string | null };
export type AdsGhlAccount = { id: string; name: string | null; customerId: string };
export type AdsGhlCampaign = { accountId: string; nativeId: string; name: string | null };
/**
 * desconectado: el cliente no tiene GoHighLevel. error: la conexión falló la última vez. sin_configurar: conectado sin
 * reparto (Ads ingiere como antes: todos los envíos, campaña solo por evidencia). configurado: solo los formularios asignados.
 */
export type AdsGhlState = 'desconectado' | 'error' | 'sin_configurar' | 'configurado';
export type AdsGhlIngestConfig = { mode: 'todos' | 'por_formulario'; mappings: Map<string, AdsFormMapping> };

export type IngestReason = 'sin_configurar' | 'asignado' | 'sin_formulario' | 'formulario_no_asignado' | 'cuenta_no_valida' | 'campana_no_valida' | 'repetido';
export type IngestDecision = {
  ingest: boolean;
  reason: IngestReason;
  accountId: string | null;
  campaignNativeId: string | null;
  /** id / nombre: medida por la evidencia del clic. form: asignada por el formulario con clic de Google. */
  campaignBy: 'id' | 'nombre' | 'form' | null;
};
export const INGEST_REASON_LABEL: Record<IngestReason, string> = {
  sin_configurar: 'Sin reparto: entra como hasta ahora',
  asignado: 'Formulario asignado',
  sin_formulario: 'El envío no dice de qué formulario viene',
  formulario_no_asignado: 'Formulario no asignado a Ads (se queda en Clientes)',
  cuenta_no_valida: 'La cuenta asignada ya no es de este cliente: entra sin cuenta',
  campana_no_valida: 'La campaña asignada ya no existe en la cuenta: entra sin campaña',
  repetido: 'Envío repetido: ya se contó (idempotente)'
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CAMPAIGN_ID = /^\d{5,20}$/;

// --- Reparto: ida y vuelta con el núcleo ------------------------------------------------------------------------------

/** Del reparto opaco del núcleo (`{ a, c }`) a mapeos de Ads. Descarta lo que no tenga forma válida. */
export function routesToMappings(routes: Record<string, Record<string, string | null>>): AdsFormMapping[] {
  return Object.entries(routes ?? {})
    .filter(([formId]) => GHL_FORM_ID.test(formId))
    .map(([formId, r]) => ({
      formId,
      accountId: typeof r?.a === 'string' && UUID.test(r.a) ? r.a : null,
      campaignNativeId: typeof r?.a === 'string' && typeof r?.c === 'string' && CAMPAIGN_ID.test(r.c) ? r.c : null
    }));
}

export function mappingsToRoutes(mappings: AdsFormMapping[]): Record<string, Record<string, string | null>> {
  return Object.fromEntries(mappings.map((m) => [m.formId, { a: m.accountId, c: m.campaignNativeId }]));
}

export function ingestConfig(mappings: AdsFormMapping[]): AdsGhlIngestConfig {
  return mappings.length ? { mode: 'por_formulario', mappings: new Map(mappings.map((m) => [m.formId, m])) } : { mode: 'todos', mappings: new Map() };
}

// --- Validación de lo que llega de la pantalla -------------------------------------------------------------------------

export type MappingContext = {
  /** Formularios de la subcuenta conectada. */
  formIds: Set<string>;
  /** Formularios ya asignados (pueden seguir aunque hayan desaparecido de GoHighLevel). */
  keepFormIds: Set<string>;
  /** Cuentas reales vinculadas a ESTE cliente (tenant + cliente comprobados en el servidor). */
  accounts: AdsGhlAccount[];
  campaigns: AdsGhlCampaign[];
};
export type MappingError = { formId: string | null; error: string };

/** Valida el reparto entero. Toda pertenencia (formulario, cuenta, campaña) se comprueba contra datos del servidor. */
export function validateMappings(input: unknown, ctx: MappingContext): { ok: true; mappings: AdsFormMapping[] } | { ok: false; errors: MappingError[] } {
  if (!Array.isArray(input)) return { ok: false, errors: [{ formId: null, error: 'Reparto no válido.' }] };
  if (input.length > MAX_FORM_MAPPINGS) return { ok: false, errors: [{ formId: null, error: `Como mucho ${MAX_FORM_MAPPINGS} formularios.` }] };
  const accounts = new Set(ctx.accounts.map((a) => a.id));
  const errors: MappingError[] = [];
  const seen = new Set<string>();
  const out: AdsFormMapping[] = [];
  for (const raw of input) {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const formId = typeof r.formId === 'string' ? r.formId.trim() : '';
    if (!GHL_FORM_ID.test(formId)) {
      errors.push({ formId: null, error: 'Formulario no válido.' });
      continue;
    }
    if (seen.has(formId)) {
      errors.push({ formId, error: 'Formulario repetido.' });
      continue;
    }
    seen.add(formId);
    if (!ctx.formIds.has(formId) && !ctx.keepFormIds.has(formId)) {
      errors.push({ formId, error: 'Este formulario no es de la subcuenta conectada (actualiza la lista de formularios).' });
      continue;
    }
    const accountId = typeof r.accountId === 'string' && r.accountId.trim() ? r.accountId.trim() : null;
    const campaignNativeId = r.campaignNativeId == null ? null : String(r.campaignNativeId).trim() || null;
    if (accountId && (!UUID.test(accountId) || !accounts.has(accountId))) {
      errors.push({ formId, error: 'La cuenta no está vinculada a este cliente.' });
      continue;
    }
    if (campaignNativeId) {
      if (!accountId) {
        errors.push({ formId, error: 'Para fijar una campaña, elige antes la cuenta.' });
        continue;
      }
      if (!CAMPAIGN_ID.test(campaignNativeId) || !ctx.campaigns.some((c) => c.accountId === accountId && c.nativeId === campaignNativeId)) {
        errors.push({ formId, error: 'La campaña no es de la cuenta elegida.' });
        continue;
      }
    }
    out.push({ formId, accountId, campaignNativeId });
  }
  return errors.length ? { ok: false, errors } : { ok: true, mappings: out };
}

// --- Decisión de ingesta -----------------------------------------------------------------------------------------------

export type LeadForDecision = { formId: string | null; channel: string; gclid: string | null; gbraid: string | null; wbraid: string | null; utm: Record<string, string> };

/** Evidencia de clic de anuncio de Google: identificador de clic, o canal de pago con utm_source de Google. */
export function googlePaidEvidence(l: LeadForDecision): boolean {
  if (l.gclid || l.gbraid || l.wbraid) return true;
  return l.channel === 'pago' && /^google/i.test((l.utm.utm_source ?? '').trim());
}

const skip = (reason: IngestReason): IngestDecision => ({ ingest: false, reason, accountId: null, campaignNativeId: null, campaignBy: null });

/** Qué hace el sumidero de Ads con un envío. Nunca inventa una campaña sin evidencia. */
export function decideIngest(l: LeadForDecision, cfg: AdsGhlIngestConfig, accounts: AdsGhlAccount[], campaigns: AdsGhlCampaign[]): IngestDecision {
  if (cfg.mode === 'todos') {
    // Comportamiento anterior, sin cambios (cliente sin reparto): campaña por evidencia, cuenta por la campaña o la única.
    const camp = resolveCampaign(l.utm, campaigns);
    const accountId = camp ? (campaigns.find((c) => c.nativeId === camp.nativeId)?.accountId ?? null) : accounts.length === 1 ? accounts[0].id : null;
    return { ingest: true, reason: 'sin_configurar', accountId, campaignNativeId: camp?.nativeId ?? null, campaignBy: camp?.by ?? null };
  }
  if (!l.formId) return skip('sin_formulario');
  const m = cfg.mappings.get(l.formId);
  if (!m) return skip('formulario_no_asignado');
  if (m.accountId && !accounts.some((a) => a.id === m.accountId)) return { ingest: true, reason: 'cuenta_no_valida', accountId: null, campaignNativeId: null, campaignBy: null };
  const pool = m.accountId ? campaigns.filter((c) => c.accountId === m.accountId) : campaigns;
  const camp = resolveCampaign(l.utm, pool);
  if (camp) {
    const accountId = m.accountId ?? pool.find((c) => c.nativeId === camp.nativeId)?.accountId ?? null;
    return { ingest: true, reason: 'asignado', accountId, campaignNativeId: camp.nativeId, campaignBy: camp.by };
  }
  if (m.accountId && m.campaignNativeId) {
    if (!pool.some((c) => c.nativeId === m.campaignNativeId)) return { ingest: true, reason: 'campana_no_valida', accountId: m.accountId, campaignNativeId: null, campaignBy: null };
    if (googlePaidEvidence(l)) return { ingest: true, reason: 'asignado', accountId: m.accountId, campaignNativeId: m.campaignNativeId, campaignBy: 'form' };
  }
  return { ingest: true, reason: 'asignado', accountId: m.accountId, campaignNativeId: null, campaignBy: null };
}

// --- Simulador de entregas en memoria (sin tráfico, sin escrituras) -----------------------------------------------------

export type SimRow = {
  externalId: string;
  formId: string | null;
  formName: string | null;
  channel: string;
  hasClickId: boolean;
  consent: 'granted' | 'denied' | 'unknown';
  duplicate: boolean;
  decision: IngestDecision;
};
export type SimResult = {
  rows: SimRow[];
  totals: { received: number; invalid: number; duplicates: number; ingested: number; skipped: number; withCampaign: number; byReason: Partial<Record<IngestReason, number>> };
  note: string;
};

/**
 * Pasa envíos (con la forma de /forms/submissions) por el mismo parser del núcleo y la misma decisión del sumidero. No
 * guarda nada ni llama a nadie. Nunca devuelve contacto, nombre, correo, teléfono ni identificadores de clic: solo si hay.
 * Un envío repetido (mismo id) cuenta una vez, como en la base de datos.
 */
export function simulateDeliveries(raws: unknown[], cfg: AdsGhlIngestConfig, accounts: AdsGhlAccount[], campaigns: AdsGhlCampaign[], forms: GhlForm[] = []): SimResult {
  const names = new Map(forms.map((f) => [f.id, f.name]));
  const list = Array.isArray(raws) ? raws.slice(0, SIM_MAX_SUBMISSIONS) : [];
  const seen = new Set<string>();
  const rows: SimRow[] = [];
  let invalid = 0;
  for (const raw of list) {
    const p = parseGhlSubmission(raw);
    if (!p) {
      invalid++;
      continue;
    }
    const c = leadClickData(raw);
    const duplicate = seen.has(p.externalId);
    seen.add(p.externalId);
    const decision = duplicate ? skip('repetido') : decideIngest({ formId: p.formId, channel: p.channel, gclid: c.gclid, gbraid: c.gbraid, wbraid: c.wbraid, utm: c.utm }, cfg, accounts, campaigns);
    rows.push({
      externalId: p.externalId.slice(0, 64),
      formId: p.formId,
      formName: p.formId ? (names.get(p.formId) ?? null) : null,
      channel: p.channel,
      hasClickId: Boolean(c.gclid || c.gbraid || c.wbraid || c.msclkid || c.fbclid),
      consent: c.consent,
      duplicate,
      decision
    });
  }
  const unique = rows.filter((r) => !r.duplicate);
  const byReason: Partial<Record<IngestReason, number>> = {};
  for (const r of unique) byReason[r.decision.reason] = (byReason[r.decision.reason] ?? 0) + 1;
  return {
    rows,
    totals: {
      received: list.length,
      invalid,
      duplicates: rows.length - unique.length,
      ingested: unique.filter((r) => r.decision.ingest).length,
      skipped: unique.filter((r) => !r.decision.ingest).length,
      withCampaign: unique.filter((r) => r.decision.campaignNativeId).length,
      byReason
    },
    note: 'Simulación en memoria: no se guarda nada ni se llama a GoHighLevel ni a Google.'
  };
}

/**
 * Envíos sintéticos para el simulador (deterministas, sin datos personales): por cada formulario, uno de pago con
 * identificador de clic y la campaña asignada si la hay, uno orgánico y uno repetido; más uno sin formulario y uno de un
 * formulario desconocido. Los identificadores llevan el prefijo SIM para que no se confundan con reales.
 */
export function syntheticSubmissions(forms: GhlForm[], mappings: AdsFormMapping[], now = new Date()): unknown[] {
  const out: unknown[] = [];
  const at = (minsAgo: number) => new Date(now.getTime() - minsAgo * 60_000).toISOString();
  const byForm = new Map(mappings.map((m) => [m.formId, m]));
  forms.slice(0, 20).forEach((f, i) => {
    // En los pares, el clic trae la campaña (kj_cid); en los impares no, para ver la campaña fijada por el formulario.
    const cid = i % 2 === 0 ? (byForm.get(f.id)?.campaignNativeId ?? null) : null;
    const paid = { id: `SIM-${i}-pago`, formId: f.id, createdAt: at(60 + i), others: { gclid: `SIMGCLID_${i}_abcdef`, kj_consent: 'granted', eventData: { source: 'Paid Search', url_params: { utm_source: 'google', utm_medium: 'cpc', ...(cid ? { kj_cid: cid } : {}) }, page: { url: 'https://web.ejemplo/landing' } } } };
    out.push(paid, { id: `SIM-${i}-org`, formId: f.id, createdAt: at(120 + i), others: { eventData: { source: 'Organic Search', page: { url: 'https://web.ejemplo/blog' } } } }, paid);
  });
  out.push({ id: 'SIM-sin-form', createdAt: at(30), others: { eventData: { source: 'Direct traffic' } } });
  out.push({ id: 'SIM-otro-form', formId: 'formulario-desconocido', createdAt: at(40), others: { eventData: { source: 'Social media' } } });
  return out;
}
