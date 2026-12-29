// Tareas · fechas, minutos y direcciones. Sin estado ni directiva: vale en servidor y en cliente.
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «2026-12-29» → «29 dic». */
export function formatoFecha(ymd: string | null): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(ymd ?? '');
  return m && MESES[Number(m[1]) - 1] ? `${Number(m[2])} ${MESES[Number(m[1]) - 1]}` : 'Sin fecha';
}

const MADRID = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** ISO → «29 dic, 10:32», siempre con la hora de aquí: sale igual en el servidor y en el navegador. */
export function formatoCuando(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(MADRID.formatToParts(d).map((x) => [x.type, x.value]));
  return `${formatoFecha(`${p.year}-${p.month}-${p.day}`)}, ${p.hour}:${p.minute}`;
}

/** 45 → «45 min»; 60 → «1 h»; 90 → «1 h 30». */
export const duracion = (min: number): string => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`);

/** Lo previsto primero y, después, las tres opciones más cercanas. */
export function opcionesMinutos(previsto: number): number[] {
  const base = Math.max(1, Math.round(previsto) || 30);
  const lejos = (m: number) => Math.abs(Math.log(m / base));
  return [base, ...[10, 15, 30, 45, 60, 90, 120, 180, 240, 360].filter((m) => m !== base).sort((a, b) => lejos(a) - lejos(b)).slice(0, 3).sort((a, b) => a - b)];
}

/** Dirección que se puede abrir y pegar: con «https://» si no lo trae. */
export const enlace = (url: string): string => (/^(https?:\/\/|\/(?!\/))/i.test(url) ? url : `https://${url}`);
/** La ficha se abre ya en «Ya está hecha», con los puntos que faltan. */
/** `vez` distinto en cada pulsación: si no, volver a pulsar el círculo no cambia la dirección y no abre nada. */
export const paraTerminar = (href: string, vez = 1): string => `${href}${href.includes('?') ? '&' : '?'}terminar=${vez}`;
export const sinProtocolo = (url: string): string => url.replace(/^https?:\/\//i, '');
