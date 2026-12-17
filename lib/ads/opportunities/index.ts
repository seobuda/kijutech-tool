// Módulo Google Ads · oportunidades del CRM (ADS-17-OPORT): contratos de integración.
// Este índice solo exporta lo que es seguro en cualquier lado (tipos, constantes y reglas puras): un componente puede
// importarlo. La lectura de GoHighLevel y de la base de datos es solo de servidor y se importa aparte, desde
// lib/ads/opportunities/source.ts (loadOpportunitySnapshot; quien llama comprueba antes el permiso `view`).
export * from '@/lib/ads/opportunities/contract';
export {
  arbiterMonths,
  buildOpportunitySnapshot,
  businessLeadsByMonth,
  closeRateView,
  dedupeRecords,
  effectiveStage,
  emptySnapshot,
  lagCurve,
  matchSubmissions,
  normalizeGhlOpportunity,
  parseGhlPipelines,
  qualifiedEvent,
  suggestStage,
  toQLeads,
  wonEvent,
  workRows,
  type OppRecord,
  type SnapshotInput,
  type StageEvent,
  type SubmissionRef,
  type WorkRow
} from '@/lib/ads/opportunities/rules';
export { parseOpportunityCsv, inferDateOrder, parseCsvDate, parseAmount, looksPersonal, CSV_MAX_BYTES, CSV_MAX_ROWS, type CsvResult, type DateOrder } from '@/lib/ads/opportunities/csv';
export { simulatedOpportunities, SIM_STAGE_LABELS, SIM_STAGE_MAP, type SimOpportunities } from '@/lib/ads/opportunities/fixtures';
