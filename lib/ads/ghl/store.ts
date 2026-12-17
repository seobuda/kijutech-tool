import 'server-only';

// Módulo Google Ads · GoHighLevel multiformulario: lectura y configuración con base de datos (ADS-17-GHL, 17 dic 2026).
// Funciones internas: quien las llama ya comprobó el permiso (lib/ads/ghl/actions.ts). El token, el id de la subcuenta y
// los datos de los contactos nunca salen de aquí. Todo va por el núcleo (lib/core/connections.ts): Ads no habla con
// GoHighLevel directamente ni guarda nada en la conexión salvo su reparto, que el núcleo valida y versiona.
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns } from '@/lib/db/schema';
import { ConnectionError, ghlFormRouting, ghlFormsView, refreshGhlForms, saveGhlFormRouting } from '@/lib/core/connections';
import {
  ADS_GHL_CONSUMER,
  ingestConfig,
  mappingsToRoutes,
  routesToMappings,
  simulateDeliveries,
  syntheticSubmissions,
  validateMappings,
  SIM_MAX_SUBMISSIONS,
  type AdsFormMapping,
  type AdsGhlAccount,
  type AdsGhlCampaign,
  type AdsGhlIngestConfig,
  type AdsGhlState,
  type MappingError,
  type SimResult
} from '@/lib/ads/ghl/rules';

export class AdsGhlError extends Error {
  constructor(
    public readonly userMessage: string,
    public readonly errors: MappingError[] = []
  ) {
    super(userMessage);
    this.name = 'AdsGhlError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asAdsError = (e: unknown): unknown => (e instanceof ConnectionError ? new AdsGhlError(e.userMessage) : e);

/** Cuentas reales (no simuladas) de ESTE cliente y sus campañas, siempre filtradas por tenant y cliente. */
export async function clientAdsTargets(tenantId: string, clientId: string): Promise<{ accounts: AdsGhlAccount[]; campaigns: AdsGhlCampaign[] }> {
  if (!UUID.test(clientId)) return { accounts: [], campaigns: [] };
  const accounts = await db
    .select({ id: adsAccounts.id, name: adsAccounts.name, customerId: adsAccounts.customerId })
    .from(adsAccounts)
    .where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.clientId, clientId), eq(adsAccounts.simulated, false)));
  if (!accounts.length) return { accounts, campaigns: [] };
  const campaigns = await db
    .select({ accountId: adsCampaigns.accountId, nativeId: adsCampaigns.nativeId, name: adsCampaigns.name })
    .from(adsCampaigns)
    .where(and(eq(adsCampaigns.tenantId, tenantId), inArray(adsCampaigns.accountId, accounts.map((a) => a.id))));
  return { accounts, campaigns };
}

export type AdsGhlView = {
  state: AdsGhlState;
  connection: { status: 'ok' | 'error' | null; lastSyncAt: string | null; lastError: string | null; formsTruncated: boolean };
  /** Formularios de la subcuenta con su asignación (mapped = entra en Ads). */
  forms: { id: string; name: string; mapped: boolean; accountId: string | null; campaignNativeId: string | null }[];
  /** Asignaciones de formularios que ya no aparecen en GoHighLevel (siguen aplicándose a envíos antiguos). */
  orphanMappings: AdsFormMapping[];
  accounts: AdsGhlAccount[];
  campaigns: AdsGhlCampaign[];
  /** Versión del reparto: se devuelve al guardar (concurrencia optimista). */
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
};

/** Vista para la pantalla: sin token, sin id de subcuenta, sin contactos. Lanza AdsGhlError si el cliente no es del tenant. */
export async function getAdsGhlView(tenantId: string, clientId: string): Promise<AdsGhlView> {
  if (!UUID.test(clientId)) throw new AdsGhlError('Cliente no encontrado.');
  let fv: Awaited<ReturnType<typeof ghlFormsView>>;
  try {
    fv = await ghlFormsView(tenantId, clientId);
  } catch (e) {
    throw asAdsError(e);
  }
  const targets = await clientAdsTargets(tenantId, clientId);
  const routing = fv.connected ? await ghlFormRouting(tenantId, clientId, ADS_GHL_CONSUMER) : null;
  const mappings = routing ? routesToMappings(routing.routes) : [];
  const byForm = new Map(mappings.map((m) => [m.formId, m]));
  const formIds = new Set(fv.forms.map((f) => f.id));
  const state: AdsGhlState = !fv.connected ? 'desconectado' : fv.status === 'error' ? 'error' : mappings.length ? 'configurado' : 'sin_configurar';
  return {
    state,
    connection: { status: fv.status, lastSyncAt: fv.lastSyncAt, lastError: fv.lastError, formsTruncated: fv.formsTruncated },
    forms: fv.forms.map((f) => {
      const m = byForm.get(f.id);
      return { id: f.id, name: f.name, mapped: Boolean(m), accountId: m?.accountId ?? null, campaignNativeId: m?.campaignNativeId ?? null };
    }),
    orphanMappings: mappings.filter((m) => !formIds.has(m.formId)),
    accounts: targets.accounts,
    campaigns: targets.campaigns,
    version: routing?.version ?? 0,
    updatedAt: routing?.updatedAt ?? null,
    updatedBy: routing?.updatedBy ?? null
  };
}

/**
 * Guarda el reparto completo (lo que no va en la lista deja de entrar en Ads). Lista vacía = sin configurar (Ads vuelve a
 * ingerir como antes). Comprueba en el servidor que cada formulario es de la subcuenta y cada cuenta y campaña de este
 * cliente; si otra persona guardó antes, no pisa su cambio.
 */
export async function saveAdsGhlMappings(tenantId: string, clientId: string, input: unknown, expectedVersion: number, by: string): Promise<{ version: number; mapped: number }> {
  if (!UUID.test(clientId)) throw new AdsGhlError('Cliente no encontrado.');
  try {
    const fv = await ghlFormsView(tenantId, clientId);
    if (!fv.connected) throw new AdsGhlError('Este cliente no tiene GoHighLevel conectado (ficha → Webs y cuentas → Conexiones).');
    const routing = await ghlFormRouting(tenantId, clientId, ADS_GHL_CONSUMER);
    const targets = await clientAdsTargets(tenantId, clientId);
    const v = validateMappings(input, { formIds: new Set(fv.forms.map((f) => f.id)), keepFormIds: new Set(Object.keys(routing?.routes ?? {})), ...targets });
    if (!v.ok) throw new AdsGhlError(v.errors.length === 1 ? v.errors[0].error : `Hay ${v.errors.length} formularios con problemas.`, v.errors);
    const saved = await saveGhlFormRouting(tenantId, clientId, ADS_GHL_CONSUMER, mappingsToRoutes(v.mappings), { expectedVersion: Math.trunc(Number(expectedVersion)), by });
    return { version: saved.version, mapped: v.mappings.length };
  } catch (e) {
    throw asAdsError(e);
  }
}

/** Vuelve a leer la lista de formularios de GoHighLevel (solo lectura, por el núcleo). No toca el reparto. */
export async function refreshAdsGhlForms(tenantId: string, clientId: string): Promise<{ forms: number; truncated: boolean }> {
  if (!UUID.test(clientId)) throw new AdsGhlError('Cliente no encontrado.');
  try {
    return await refreshGhlForms(tenantId, clientId);
  } catch (e) {
    throw asAdsError(e);
  }
}

/**
 * Configuración que usa el sumidero de leads. Sin conexión o sin reparto: modo «todos» (comportamiento anterior). Una
 * conexión quitada borra su reparto con ella.
 */
export async function adsGhlIngest(tenantId: string, clientId: string): Promise<{ cfg: AdsGhlIngestConfig; accounts: AdsGhlAccount[]; campaigns: AdsGhlCampaign[] }> {
  const [routing, targets] = await Promise.all([ghlFormRouting(tenantId, clientId, ADS_GHL_CONSUMER), clientAdsTargets(tenantId, clientId)]);
  return { cfg: ingestConfig(routing ? routesToMappings(routing.routes) : []), ...targets };
}

/**
 * Simulador de entregas: con el reparto GUARDADO (o uno propuesto, validado igual que al guardar) y envíos sintéticos (o
 * los que se le pasen), dice qué entraría en Ads. Solo lee la base de datos; no escribe ni llama a GoHighLevel.
 */
export async function simulateAdsGhl(tenantId: string, clientId: string, opts: { submissions?: unknown[] | null; proposed?: unknown } = {}): Promise<SimResult & { mode: 'guardado' | 'propuesto' }> {
  const view = await getAdsGhlView(tenantId, clientId);
  const targets = { accounts: view.accounts, campaigns: view.campaigns };
  let mappings: AdsFormMapping[] = [...view.forms.filter((f) => f.mapped).map((f) => ({ formId: f.id, accountId: f.accountId, campaignNativeId: f.campaignNativeId })), ...view.orphanMappings];
  let mode: 'guardado' | 'propuesto' = 'guardado';
  if (opts.proposed !== undefined) {
    const v = validateMappings(opts.proposed, { formIds: new Set(view.forms.map((f) => f.id)), keepFormIds: new Set(view.orphanMappings.map((m) => m.formId)), ...targets });
    if (!v.ok) throw new AdsGhlError(v.errors[0]?.error ?? 'Reparto no válido.', v.errors);
    mappings = v.mappings;
    mode = 'propuesto';
  }
  if (opts.submissions != null && (!Array.isArray(opts.submissions) || opts.submissions.length > SIM_MAX_SUBMISSIONS)) throw new AdsGhlError(`El simulador acepta hasta ${SIM_MAX_SUBMISSIONS} envíos.`);
  const forms = view.forms.map((f) => ({ id: f.id, name: f.name }));
  const raws = opts.submissions ?? syntheticSubmissions(forms, mappings);
  return { ...simulateDeliveries(raws, ingestConfig(mappings), targets.accounts, targets.campaigns, forms), mode };
}
