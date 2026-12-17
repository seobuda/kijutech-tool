// Google Ads · Recorrido de la medición (ADS-17-TAGS). Contrato de integración: lo que otros encargos pueden usar.
// Todo es puro y apto para el navegador (sin base de datos, red, secretos ni importaciones de servidor).
//  - Para alimentar una etapa desde otra comprobación (huella de etiquetas, formulario vivo, entrega al CRM): construir
//    `TraceSignal` con el `accountId` de la cuenta; `traceStatus` ignora las señales de otra cuenta.
//  - Para un control nuevo de la auditoría: añadirlo a `TRACE_CONTROL_STAGE` con su motivo.
export {
  DEFAULT_SCENARIO,
  isScenario,
  isTraceStage,
  SCENARIO_KEY_LABEL,
  SCENARIO_KEYS,
  SCENARIO_OPTION_LABEL,
  SCENARIO_OPTIONS,
  TRACE_PRESETS,
  TRACE_STAGE_LABEL,
  TRACE_STAGE_TECHNIQUE,
  TRACE_STAGES,
  type ScenarioKey,
  type TraceScenario,
  type TraceStage
} from '@/lib/ads/trace/model';
export { simulateJourney, type SimResult, type SimStep, type StepOutcome } from '@/lib/ads/trace/simulate';
export {
  compareWithSimulation,
  evidenceAgeDays,
  evidenceText,
  MANUAL_RESULT_LABEL,
  MANUAL_RESULTS,
  manualOk,
  sanitizeEvidenceNote,
  signalsFromAudit,
  STAGE_STATE_LABEL,
  TRACE_CONTROL_STAGE,
  TRACE_EVIDENCE_MAX_DAYS,
  TRACE_FIRES_MAX,
  TRACE_NOTE_MAX,
  traceStatus,
  validateManualEvidence,
  type ManualEvidence,
  type ManualResult,
  type StageState,
  type StageStatus,
  type TraceAuditItem,
  type TraceSignal
} from '@/lib/ads/trace/evidence';
