// Módulo Google Ads · motor de ejecución (ADS-17-EXEC). Formato en castellano de importes, ajustes y franjas. Puro y sin
// dependencias de Node: lo usan el motor y la vista de la pantalla.
import type { DayOfWeek, DeviceKind, ScheduleSlot } from '@/lib/ads/execution/contract';

export const DEVICE_LABEL: Record<DeviceKind, string> = { MOBILE: 'móvil', DESKTOP: 'ordenador', TABLET: 'tableta', CONNECTED_TV: 'televisión' };
export const DAY_LABEL: Record<DayOfWeek, string> = { MONDAY: 'lunes', TUESDAY: 'martes', WEDNESDAY: 'miércoles', THURSDAY: 'jueves', FRIDAY: 'viernes', SATURDAY: 'sábado', SUNDAY: 'domingo' };

export function fmtMoney(n: number, currency: string): string {
  const [int, dec] = Math.abs(n).toFixed(2).split('.');
  const grouped = int.length > 4 ? int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : int;
  return `${n < 0 ? '−' : ''}${grouped},${dec} ${currency}`;
}

export function fmtModifier(m: number | null): string {
  if (m === null || m === 1) return 'sin ajuste';
  if (m === 0) return '−100 % (excluido)';
  const pct = Math.round((m - 1) * 1000) / 10;
  return `${pct > 0 ? '+' : '−'}${String(Math.abs(pct)).replace('.', ',')} %`;
}

const pad = (h: number) => String(h).padStart(2, '0');

export function fmtSlot(s: ScheduleSlot): string {
  return `${pad(s.startHour)}-${pad(s.endHour)} h${s.bidModifier !== null && s.bidModifier !== 1 ? ` (${fmtModifier(s.bidModifier)})` : ''}`;
}
