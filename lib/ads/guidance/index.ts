// Google Ads · contratos de integración de la guía operativa del manual (ADS-17-GUIA). Puro: sirve en servidor, en
// cliente y en las pruebas. Ningún contrato escribe en Google Ads ni amplía permisos.
export { TECHNIQUES, PRIORITY_IDS, BLOCK_LABEL, STATE_LABEL, CADENCE_LABEL } from '@/lib/ads/guidance/catalog';
export type { Technique, GuideBlock, GuideState, GuideCadence, GuideTarget } from '@/lib/ads/guidance/catalog';
export { TARGET_LABEL, targetHref, isAccountId } from '@/lib/ads/guidance/links';
export { buildGuidance, filterGuidance, guidanceCounts, prepText, GUIDE_STATUS_LABEL, GUIDE_FILTER_LABEL, EVIDENCE_MAX } from '@/lib/ads/guidance/evaluate';
export type { GuideItem, GuideRow, GuideStatus, GuideEvidence, GuideLink, GuideFilter } from '@/lib/ads/guidance/evaluate';
