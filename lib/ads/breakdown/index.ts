// Google Ads · desgloses de la pestaña Datos (ADS-17-DATOS18): contratos de integración.
//  - device.ts: tabla por dispositivo (T36) con filtro de red, regla de evidencia y cobertura. Puro.
//  - hour-action.ts: llamadas y formularios por franja (T12/T13) desde un CSV leído en memoria del navegador. Puro.
//  - data.ts: lecturas de servidor por tenant y cuenta (importar directamente desde una página de servidor, no desde aquí,
//    para que este índice sirva también en componentes de cliente). Aquí solo se reexportan sus tipos.
export {
  buildDeviceTable,
  DEVICE_CPL_RATIO,
  DEVICE_CSV_DECIMALS,
  DEVICE_CSV_HEADERS,
  DEVICE_LABEL,
  DEVICE_MIN_CONV,
  DEVICE_ORDER,
  deviceCoverage,
  deviceCsvRows,
  deviceEvidence,
  evidenceText,
  NETWORK_FILTERS,
  networkGroup,
  spanDays,
  wilson,
  type DeviceCoverage,
  type DeviceEvidence,
  type DeviceFact,
  type DeviceRow,
  type DeviceTable,
  type NetworkFilter
} from '@/lib/ads/breakdown/device';
export {
  actionKey,
  bandLabel,
  buildHourActionTable,
  classifyAction,
  compareWithStored,
  CONV_KIND_LABEL,
  CONV_KINDS,
  CSV_MAX_BYTES,
  CSV_MAX_ROWS,
  decodeCsvBytes,
  HOUR_ACTION_CSV_HEADERS,
  hourActionCsvRows,
  parseDay,
  parseHourActionCsv,
  parseNumber,
  splitCsvLine,
  syntheticHourActionRows,
  type BandSize,
  type ConvKind,
  type CsvProblem,
  type HourActionBand,
  type HourActionRow,
  type HourActionTable,
  type KindCheck,
  type ParsedHourCsv
} from '@/lib/ads/breakdown/hour-action';
export type { DeviceBreakdownData, HourActionContext } from '@/lib/ads/breakdown/data';
