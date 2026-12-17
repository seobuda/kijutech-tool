// Contratos de integración de las cohortes del CRM (ADS-17-CRM; T11 y T31). Solo lo puro y los tipos: se puede importar
// desde componentes. La lectura de la base de datos está en `@/lib/ads/cohorts/data` (solo servidor) y las acciones web en
// `@/lib/ads/cohorts/actions` (`getCrmCohortsAction`, `previewCrmCohortImportAction`, `simulateCrmCohortsAction`).
export {
  COHORT_RULES,
  COHORT_EVENTS,
  COHORT_LIMITS,
  COHORT_STATUS_LABEL,
  CURVE_DAYS,
  IMPORT_CHANNEL_LABEL,
  IMPORT_LIMITS,
  buildCohortView,
  businessArbiter,
  closedMonths,
  cohortTable,
  daysToMature,
  dedupLeads,
  eventLag,
  maturityAt,
  maturityCurve,
  parseAggregateImport,
  type BusinessArbiter,
  type BusinessMonth,
  type BusinessMonthInput,
  type CohortEvent,
  type CohortEventRow,
  type CohortLead,
  type CohortRow,
  type CohortStatus,
  type CohortView,
  type CurveView,
  type DedupResult,
  type ImportChannel,
  type ImportResult,
  type ImportRow,
  type MaturityCurve
} from '@/lib/ads/cohorts/rules';
export { normalizeSimParams, simBusinessMonths, simCohortLeads, simCohortView, simImportText, type CohortSimParams } from '@/lib/ads/cohorts/sim';
