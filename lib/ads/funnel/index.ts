// Módulo Google Ads · embudo después del clic (LAN-07, ADS-17-GA4). Contratos de integración y piezas puras.
export { FORM_EVENTS, FUNNEL_RULES, GA4_PROPERTY_PATTERN, PAID_SEARCH_CHANNEL, type FormEvent, type FunnelData, type FunnelFetchResult, type FunnelPage, type Ga4ReportFn, type Ga4ReportRequest, type Ga4ReportResponse, type MetricSourceReportExtension } from '@/lib/ads/funnel/contract';
export { deepDecode, sanitizePath, sensitiveSegment } from '@/lib/ads/funnel/privacy';
export { asFunnelData, buildFunnelData, fetchAllPages, fetchFunnel, formEventsRequest, funnelErrorDetail, reportRunnerOf, sessionsRequest } from '@/lib/ads/funnel/report';
export { adsByPath, funnelDiagnosis, funnelFindings, type FunnelFinding, type FunnelRow, type FunnelStep } from '@/lib/ads/funnel/rules';
export { SIM_GA4_PROPERTY, simFunnelRows, simGa4ReportRunner } from '@/lib/ads/funnel/sim';
