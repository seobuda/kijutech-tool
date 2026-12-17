// ADS-17-LAB · contratos de integración del laboratorio de Google Ads (T19, T26, T42, T48, T50).
//
// Este índice solo reexporta lo puro (sin servidor ni base de datos): sirve en componentes de cliente, pruebas y reglas.
// Puntos de entrada de servidor (no se reexportan aquí para no arrastrar código de servidor al navegador):
//  - `@/lib/ads/lab/actions`  → acciones web con permiso (view: leer, simular, vista previa; edit: guardar y apuntar).
//  - `@/lib/ads/lab/service`  → funciones internas por tenant (labView, importAuctionReport, createLabExperimentFor…).
//  - `@/lib/ads/lab/store`    → almacén en `ads_plan_data` con tipos «lab_*», separado por cliente (sin migración).
// Nada del laboratorio escribe en Google Ads: el cuerpo de la API es una vista previa (`sendable: false`).

export { AdsLabError } from '@/lib/ads/lab/errors';
export {
  AUCTION_LIMITS,
  AUCTION_METRIC_LABELS,
  AUCTION_METRICS,
  AUCTION_RULES,
  analyzeAuctions,
  cleanDomain,
  parseAuctionCsv,
  parseAuctionPercent,
  parseAuctionPeriod,
  type AuctionAnalysis,
  type AuctionCell,
  type AuctionLocale,
  type AuctionMetric,
  type AuctionParse,
  type AuctionRow,
  type AuctionScope,
  type AuctionSignal,
  type AuctionSignalKey,
  type CompetitorSummary
} from '@/lib/ads/lab/auctions';
export {
  LAB_KIND_LABELS,
  LAB_RULES,
  LAB_VERDICT_LABELS,
  alternateCalendar,
  buildLabExperiment,
  cancelLabExperiment,
  designAds,
  designAlternate,
  designNative,
  evaluateLabExperiment,
  finishLabExperiment,
  labApiPayload,
  recordAlternateWeek,
  recordArms,
  simulateLabExperiment,
  startLabExperiment,
  validateAdVariant,
  type AdVariant,
  type AlternatePlanLine,
  type AlternateWeek,
  type ArmTotals,
  type LabDesign,
  type LabEvaluation,
  type LabExperiment,
  type LabExperimentInput,
  type LabExperimentKind,
  type LabMetric,
  type LabNativeType,
  type LabPayloadPreview,
  type LabPayloadStep,
  type LabSimulation,
  type LabStatus,
  type LabSubject,
  type LabVerdict
} from '@/lib/ads/lab/experiments';
export {
  SERVICE_RULES,
  analyzeServiceEconomics,
  buildServiceEconomics,
  serviceCplCaps,
  type ServiceAnalysis,
  type ServiceEconomics,
  type ServiceEconomicsAnalysis,
  type ServiceEconomicsInput,
  type ServiceEconomicsSet,
  type ServiceMixSignal,
  type ServiceVerdict
} from '@/lib/ads/lab/service-economics';
export { comparePoissonRates, compareProportions, poissonUnitsPerArm, proportionUnitsPerArm, splitPoissonWeeks, type Comparison } from '@/lib/ads/lab/stats';
export type { LabAuctionImportView, LabExperimentView, LabServicesView, LabView } from '@/lib/ads/lab/service';
