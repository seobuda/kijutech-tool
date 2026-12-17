// Módulo Google Ads · motor de ejecución (ADS-17-EXEC). Contratos de integración para el servidor.
// La pantalla importa SOLO tipos de `@/lib/ads/execution/contract` y la vista de `@/lib/ads/execution/view` (sin Node).
// Nada de aquí escribe en Google Ads: el transporte por defecto está bloqueado y el vivo no está autorizado.
export * from '@/lib/ads/execution/contract';
export { TECHNIQUES, MAX_STEP_PCT, MODE_LABEL, type TechniqueSpec } from '@/lib/ads/execution/catalog';
export { previewChange, prepareRevert, detectDrift, readKey, scheduleProblem, MONTH_DAYS } from '@/lib/ads/execution/engine';
export { checkExecOperations, shapeOf, toMicros, MAX_EXEC_OPS, MAX_EXEC_CAMPAIGNS } from '@/lib/ads/execution/operations';
export { issueConfirmation, idempotencyKeyFor, actorProblem, createMemoryConfirmationStore, type ConfirmationStore, type IssueResult } from '@/lib/ads/execution/confirm';
export { executePreview, BLOCKED_TRANSPORT, createSimulatedTransport, IDEMPOTENCY_WINDOW_HOURS, type ExecuteDeps } from '@/lib/ads/execution/adapter';
export { toPreviewView, toExecutionView } from '@/lib/ads/execution/view';
export { fmtMoney, fmtModifier, fmtSlot } from '@/lib/ads/execution/format';
