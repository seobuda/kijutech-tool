// Módulo Google Ads · etapas del CRM por oportunidad (ADS-17). Contratos de integración y piezas puras del modelo.
// Cada agente añade aquí las exportaciones de su archivo (store, webhook…).
export {
  STAGE_DEMO_B2B_LOCATION,
  STAGE_DEMO_B2B_PIPELINE,
  STAGE_DEMO_LOCATION,
  STAGE_DEMO_PIPELINE,
  STAGE_LIMITS,
  STAGE_STEP_KINDS,
  STAGE_TIME_SOURCES,
  normalizeStatus,
  opportunityKey,
  parseOccurredAt,
  stageDemo,
  stageDemoB2B,
  stageEventDedupKey,
  stageReport,
  validateStageConfig,
  validateStageEvent,
  type StageConfig,
  type StageEvent,
  type StageReport,
  type StageReportBlocked,
  type StageReportPair,
  type StageReportStage,
  type StageReportTransition,
  type StageStep,
  type StageValidation,
} from '@/lib/ads/stages/model';

// STORE (ADS-17-STORE): solo tipos (se borran al compilar; el almacén es server-only). Ingesta: ingestStageEvent en
// `@/lib/ads/stages/store`. Pantalla: acciones de `@/lib/ads/stages/actions` (view: getAdsStagesAction,
// getAdsStageReportAction, simulateAdsStagesAction · admin: saveAdsStageConfigAction, deleteAdsStageConfigAction,
// rotateAdsStageSecretAction, revokeAdsStageSecretAction, deleteAdsStageEventsAction).
export type {
  StageAuthInput,
  StageConfigView,
  StageIngestOutcome,
  StageMatch,
  StageMatchTotals,
  StageReportResult,
  StageSimResult,
  StageView
} from '@/lib/ads/stages/store';
