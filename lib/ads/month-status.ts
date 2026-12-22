import type { CloseCalc, CloseCalcReady } from '@/lib/ads/revision-rules';

/** Una descarga completa no implica que las conversiones del mes hayan madurado. */
export function monthCloseBlockReason(close: CloseCalc): string | null {
  if (close.status === 'pending') return 'Aún no hay días maduros en este mes.';
  if (!close.calendarFinished) return 'El mes sigue en curso.';
  if (!close.monthMature) return 'Faltan días del mes por madurar.';
  if (!close.complete) return `Faltan ${close.missingDays} días del mes por descargar.`;
  return null;
}

export function isFinalizableClose(close: CloseCalc): close is CloseCalcReady {
  return close.status === 'ready' && close.calendarFinished && close.monthMature && close.complete;
}
