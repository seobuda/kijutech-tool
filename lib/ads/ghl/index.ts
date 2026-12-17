// Módulo Google Ads · GoHighLevel multiformulario — CONTRATO DE INTEGRACIÓN (ADS-17-GHL, 17 dic 2026).
//
// Este índice es seguro para el navegador: solo exporta reglas puras y tipos. El acceso a datos va en
// `@/lib/ads/ghl/store` (server-only) y las pantallas llaman a las acciones de `@/lib/ads/ghl/actions`.
//
// ── Para quien construya la pantalla ────────────────────────────────────────────────────────────────────────────────
// Acciones ('use server'; todas devuelven `{ ok: true, … } | { ok: false, error, errors? }`):
//   getAdsGhlConfigAction(clientId)                         permiso view  → { view: AdsGhlView }
//   refreshAdsGhlFormsAction(clientId)                      permiso edit  → { forms, truncated }  (lee GoHighLevel)
//   saveAdsGhlMappingsAction(clientId, mappings, version)   permiso admin → { version, mapped }
//   simulateAdsGhlDeliveriesAction(clientId, { submissions?, proposed? })
//                                                           permiso view  → { result: SimResult & { mode } }
// `mappings` = AdsFormMapping[] ({ formId, accountId | null, campaignNativeId | null }). Se guarda el reparto ENTERO:
// lo que no va en la lista deja de entrar en Ads. Lista vacía = «sin_configurar». `version` es la de la vista
// (concurrencia optimista: si otra persona guardó antes, error «recarga la página»). `errors` trae el problema por
// formulario (formId) para marcarlo en la fila.
//
// Estados de la vista (AdsGhlView.state):
//   desconectado   El cliente no tiene GoHighLevel: enlazar a la ficha → Webs y cuentas → Conexiones (solo admin).
//   error          La conexión falló la última vez (connection.lastError, ya en lenguaje de usuario).
//   sin_configurar Conectado sin reparto: Ads ingiere como antes (todos los formularios, campaña solo por evidencia).
//   configurado    Solo entran en Ads los formularios asignados.
// `orphanMappings`: formularios asignados que ya no aparecen en GoHighLevel (siguen valiendo para envíos antiguos).
// `connection.formsTruncated`: la subcuenta tiene más de GHL_FORMS_MAX formularios; los demás no se listan.
// `accounts` solo trae cuentas reales vinculadas a ESTE cliente; `campaigns`, las de esas cuentas.
//
// Qué NO devuelve nunca: token, id de la subcuenta (locationId), contactos, nombres, correos, teléfonos ni
// identificadores de clic (el simulador solo dice si hay uno: hasClickId).
//
// ── Para quien toque el sumidero o el núcleo ────────────────────────────────────────────────────────────────────────
// - El núcleo (lib/core/connections.ts) sigue guardando TODOS los envíos en client_leads. El reparto solo decide qué
//   pasa a ads_lead_links (lib/ads/lead-store.ts → adsLeadSink → decideIngest). Otros consumidores no se ven afectados.
// - El reparto vive en client_connections.detail.formRouting.ads = { version, updatedAt, updatedBy, routes:
//   { [formId]: { a: accountId | null, c: campaignNativeId | null } } }. El núcleo valida que el formulario es de la
//   subcuenta; Ads, que la cuenta y la campaña son del cliente (tenant + cliente, cuentas no simuladas).
// - Quitar la conexión borra el reparto con ella. Cambiar el token de la MISMA subcuenta lo conserva; cambiar de
//   subcuenta lo descarta. Las descargas fusionan la lista de formularios con `detail` (no pisan el reparto).
// - Atribución: la campaña sale de kj_cid / utm_campaign dentro de la cuenta asignada (campaignBy «id» / «nombre»). La
//   campaña fijada en el formulario solo se aplica con evidencia de clic de Google y queda como campaignBy «form». Sin
//   evidencia, el lead entra sin campaña. Una cuenta asignada que ya no es del cliente → entra sin cuenta.
// - Idempotencia: ads_lead_links es único por lead (onConflictDoNothing); el simulador cuenta una vez cada id repetido.
// - Paginación: GET /forms/?skip&limit (50 por página, hasta GHL_FORMS_MAX); se para si una página no trae nada nuevo.
//   Sin verificar contra una subcuenta real con más de 50 formularios.
//
// Sin verificar todavía: el máximo real de `limit` en /forms/ y que `skip` se respete en todas las subcuentas.

export {
  ADS_GHL_CONSUMER,
  INGEST_REASON_LABEL,
  MAX_FORM_MAPPINGS,
  SIM_MAX_SUBMISSIONS,
  decideIngest,
  googlePaidEvidence,
  ingestConfig,
  mappingsToRoutes,
  routesToMappings,
  simulateDeliveries,
  syntheticSubmissions,
  validateMappings,
  type AdsFormMapping,
  type AdsGhlAccount,
  type AdsGhlCampaign,
  type AdsGhlIngestConfig,
  type AdsGhlState,
  type IngestDecision,
  type IngestReason,
  type LeadForDecision,
  type MappingContext,
  type MappingError,
  type SimResult,
  type SimRow
} from '@/lib/ads/ghl/rules';
export { GHL_FORMS_MAX, GHL_FORMS_PAGE, type GhlForm } from '@/lib/core/leads-rules';
export type { AdsGhlView } from '@/lib/ads/ghl/store';
