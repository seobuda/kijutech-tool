// Módulo Google Ads · presentación de Hoy, la tarjeta del hallazgo y Cartera (lote 4A de la revisión del 29 nov:
// U6, U8, U9, U12 y el P3 del resumen semanal). Funciones puras, sin dependencias de servidor: las usan las pantallas
// (también componentes de cliente) y las pruebas. No deciden nada del motor: solo ordenan, cuentan, filtran y redactan.
import { weeklyAccountText, type WeekAccount } from '@/lib/ads/revision-rules';

const TZ = 'Europe/Madrid';

// --- Fechas para la gestora -----------------------------------------------------------------------------------------

const ymdIn = (d: Date, tz = TZ) => d.toLocaleDateString('sv-SE', { timeZone: tz });

/** «28 nov» para un día AAAA-MM-DD. */
export function dayEs(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'short' });
}

/** «hoy 06:30», «ayer 06:30» o «27 nov 06:30» (hora de Madrid). */
export function whenEs(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  const day = ymdIn(d);
  const today = ymdIn(now);
  const yesterday = ymdIn(new Date(now.getTime() - 86_400_000));
  if (day === today) return `hoy ${hm}`;
  if (day === yesterday) return `ayer ${hm}`;
  return `${dayEs(day)} ${hm}`;
}

// --- U12: de cuándo son los datos -----------------------------------------------------------------------------------

export type DataFreshness = {
  /** Último día completo más reciente entre las cuentas (AAAA-MM-DD) o `null` si ninguna tiene un día completo. */
  completeUntil: string | null;
  /** Cuentas con un último día completo más antiguo (o ninguno). */
  behind: number;
  /** Última descarga de métricas que fue bien (ISO) o `null`. */
  lastDownload: string | null;
  text: string;
};

/**
 * «Datos completos hasta el 28 nov · última descarga hoy 06:30», y si alguna cuenta va por detrás, cuántas. Nunca dice
 * más de lo que hay: sin ningún día completo, lo dice.
 */
export function dataFreshness(input: { lastComplete: (string | null)[]; lastDownloads: (string | null)[] }, now: Date = new Date()): DataFreshness {
  const days = input.lastComplete.filter((d): d is string => Boolean(d)).sort();
  const completeUntil = days.length ? days[days.length - 1] : null;
  const behind = completeUntil ? input.lastComplete.filter((d) => !d || d < completeUntil).length : input.lastComplete.length;
  const downloads = input.lastDownloads.filter((d): d is string => Boolean(d)).sort();
  const lastDownload = downloads.length ? downloads[downloads.length - 1] : null;
  const parts = [
    completeUntil ? `Datos completos hasta el ${dayEs(completeUntil)}` : 'Aún no hay ningún día completo descargado',
    lastDownload ? `última descarga ${whenEs(lastDownload, now)}` : 'sin ninguna descarga correcta'
  ];
  if (completeUntil && behind > 0) parts.push(`${behind} cuenta${behind > 1 ? 's van' : ' va'} más atrasada${behind > 1 ? 's' : ''}`);
  return { completeUntil, behind, lastDownload, text: parts.join(' · ') };
}

// --- U6: Hoy en treinta segundos ------------------------------------------------------------------------------------

/** Orden de las bandas de Hoy: lo urgente arriba; lo técnico (solo administración) va al final, fuera de esta lista. */
export const TODAY_ORDER = ['urgente', 'vencido', 'por_decidir', 'tareas', 'lotes', 'esperando', 'seguimiento'] as const;
export type TodayBand = (typeof TODAY_ORDER)[number];
export const TODAY_BAND_LABEL: Record<TodayBand, string> = {
  urgente: 'Urgente',
  vencido: 'Vencido',
  por_decidir: 'Por decidir',
  tareas: 'Tareas por aprobar',
  lotes: 'Lotes de términos',
  esperando: 'Esperando a terceros',
  seguimiento: 'En seguimiento'
};

type Len = { length: number };
export type TodayCountsInput = { urgent: Len; overdue: Len; decide: { decisions: Len; fyi: Len; below: Len }; lots: Len; waiting: Len; following: Len };

export function todayCounts(v: TodayCountsInput, proposals: number): Record<TodayBand, number> {
  return {
    urgente: v.urgent.length,
    vencido: v.overdue.length,
    por_decidir: v.decide.decisions.length + v.decide.fyi.length + v.decide.below.length,
    tareas: proposals,
    lotes: v.lots.length,
    esperando: v.waiting.length,
    seguimiento: v.following.length
  };
}

/**
 * Las bandas con algo, en el orden de Hoy, para la línea de arriba («2 urgentes · 1 vencido · 4 por decidir»).
 * `mine`: la vista está filtrada con «Solo lo mío» (nunca verde: puede haber hallazgos de otras personas).
 * `blindRules`: cuentas con alguna regla «no comprobado» aunque sus fuentes estén sanas (el verde no afirma «todas
 * comprobadas» si las hay; el tono sigue verde porque «el lead no llega» sale «no comprobado» en toda cuenta sin CRM).
 */
export function todayHeadline(
  c: Record<TodayBand, number>,
  cov: { checked: number; total: number; evaluated: boolean; mine?: boolean; blindRules?: number } = { checked: 1, total: 1, evaluated: true }
): { tone: 'danger' | 'warning' | 'success'; text: string; bands: { band: TodayBand; count: number; label: string }[] } {
  const bands = TODAY_ORDER.filter((b) => c[b] > 0 && b !== 'seguimiento').map((b) => ({ band: b, count: c[b], label: `${c[b]} ${bandWord(b, c[b])}` }));
  const pending = c.vencido + c.por_decidir + c.tareas + c.lotes > 0;
  // «Cero frente a sin dato»: sin evaluación o con cuentas sin comprobar, «nada pendiente» nunca sale en verde.
  const blind = !cov.evaluated || cov.checked < cov.total;
  const tone = c.urgente > 0 ? 'danger' : pending || blind || cov.mine ? 'warning' : 'success';
  const rest = c.vencido > 0 ? `Empieza por lo vencido (${c.vencido}): ya pasó su fecha.` : 'Lo demás puede esperar a que lo mires con calma.';
  let text: string;
  if (c.urgente > 0) text = cov.mine ? `${c.urgente} urgente${c.urgente > 1 ? 's' : ''} tuyo${c.urgente > 1 ? 's' : ''}: empieza por ahí.` : `${c.urgente} urgente${c.urgente > 1 ? 's' : ''}: empieza por ahí.`;
  else if (!cov.evaluated) text = 'Las reglas aún no se han evaluado: que no haya nada no significa que todo esté bien.';
  else if (bands.length) text = cov.mine ? `Nada urgente tuyo. ${rest}` : `Nada urgente${blind ? ` en las ${cov.checked} cuentas comprobadas` : ''}. ${rest}`;
  else if (cov.mine) text = 'Nada tuyo pendiente hoy. Estás viendo solo lo tuyo: puede haber hallazgos de otras personas.';
  else if (blind) text = `Sin hallazgos en ${cov.checked === 1 ? 'la cuenta comprobada' : `las ${cov.checked} cuentas comprobadas`}; ${cov.total - cov.checked} no se ${cov.total - cov.checked === 1 ? 'pudo' : 'pudieron'} comprobar.`;
  else if (cov.blindRules) text = `Nada pendiente hoy. En ${cov.blindRules} cuenta${cov.blindRules > 1 ? 's' : ''} alguna regla quedó sin comprobar (mira «ver cuáles no»).`;
  else text = 'Nada pendiente hoy: todas las cuentas comprobadas y sin hallazgos.';
  return { tone, text, bands };
}

function bandWord(b: TodayBand, n: number): string {
  const pl = n > 1;
  switch (b) {
    case 'urgente':
      return pl ? 'urgentes' : 'urgente';
    case 'vencido':
      return pl ? 'vencidos' : 'vencido';
    case 'por_decidir':
      return 'por decidir';
    case 'tareas':
      return pl ? 'tareas por aprobar' : 'tarea por aprobar';
    case 'lotes':
      return pl ? 'lotes de términos' : 'lote de términos';
    case 'esperando':
      return 'esperando a terceros';
    case 'seguimiento':
      return 'en seguimiento';
  }
}

/** Una línea de cobertura: «23 de 25 cuentas comprobadas · evaluado hoy 09:12». */
export function coverageLine(c: { checked: number; total: number }, evaluatedAt: string | null, now: Date = new Date()): string {
  const acc = `${c.checked} de ${c.total} cuenta${c.total === 1 ? '' : 's'} comprobada${c.total === 1 ? '' : 's'}`;
  return `${acc} · ${evaluatedAt ? `evaluado ${whenEs(evaluatedAt, now)}` : 'aún sin evaluar'}`;
}

// --- U8: respuestas del hallazgo, tres a la vista y el resto en «Otra respuesta» -------------------------------------------------

export type ResponseKey = 'hecho' | 'lo_hago_yo' | 'esperando_cliente' | 'cliente_lo_quiere' | 'ya_lo_sabia' | 'no_es_problema' | 'posponer' | 'encargar';
export type ResponseOption = { key: ResponseKey; label: string; needs?: 'reason' | 'until' | 'days' | 'untilOptional'; hint: string; primary: boolean };

/** Las ocho respuestas (las mismas claves que el motor; solo cambian los textos de los botones). */
export const RESPONSE_OPTIONS: ResponseOption[] = [
  { key: 'hecho', label: 'Ya está arreglado', primary: true, hint: 'Ya lo has arreglado en Google Ads. La herramienta lo comprueba sola: si deja de verlo, lo cierra; si a los 2 días sigue ahí, vuelve como vencido.' },
  { key: 'lo_hago_yo', label: 'Lo arreglo yo', primary: true, hint: 'Te lo quedas tú: tienes 2 días para arreglarlo en Google Ads. Si deja de verlo, lo cierra sola; si no, vuelve como vencido.' },
  { key: 'esperando_cliente', label: 'Esperando al cliente…', needs: 'until', primary: true, hint: 'Pasa a «Esperando a terceros» hasta la fecha que pongas; si sigue ahí ese día, vuelve como vencido.' },
  { key: 'encargar', label: 'Crear tarea…', needs: 'untilOptional', primary: false, hint: 'Crea una tarea en ClickUp para el equipo (en la lista de ese cliente) con el hallazgo dentro. No vuelve a pedir atención hasta la entrega (7 días si no pones fecha). Si la cuenta no tiene cliente vinculado, solo queda anotado.' },
  { key: 'posponer', label: 'Posponer', needs: 'days', primary: false, hint: 'Vuelve dentro de 1, 7 o 28 días. Se puede posponer como mucho dos veces.' },
  { key: 'ya_lo_sabia', label: 'Ya lo sabía', primary: false, hint: 'Se guarda sin cambiar nada y no vuelve a salir en 7 días.' },
  { key: 'cliente_lo_quiere', label: 'El cliente lo quiere así', needs: 'reason', primary: false, hint: 'Escribe en una frase qué quiere el cliente: no se vuelve a avisar de esta causa en un año.' },
  { key: 'no_es_problema', label: 'No es un problema', needs: 'reason', primary: false, hint: 'Explica por qué: no se vuelve a avisar de esta causa en 90 días.' }
];

// --- U9: buscar y filtrar en Cartera ----------------------------------------------------------------------------------

export type CarteraFilter = { q: string; urgent: boolean; reviewOverdue: boolean; unchecked: boolean; levels: string[] };
export const EMPTY_FILTER: CarteraFilter = { q: '', urgent: false, reviewOverdue: false, unchecked: false, levels: [] };

export type FilterableRow = { name: string; customerIdLabel: string; clientName: string | null; level: string | null; checked: boolean; urgentFindings: number; reviewOverdue: boolean };

/** Minúsculas, sin tildes ni guiones, para buscar «clinica» o «1234567890» igual que «Clínica» o «123-456-7890». */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[-\s]+/g, ' ')
    .trim();
}

const compact = (s: string) => normalizeSearch(s).replace(/ /g, '');

/** Filtros combinados con «y»; los niveles entre sí con «o». Busca en cuenta, número y cliente. */
export function filterPortfolio<T extends FilterableRow>(rows: T[], f: CarteraFilter): T[] {
  const q = normalizeSearch(f.q);
  const qc = compact(f.q);
  return rows.filter((r) => {
    if (q) {
      const hay = [r.name, r.clientName ?? ''].map(normalizeSearch).some((x) => x.includes(q)) || (qc.length >= 3 && compact(r.customerIdLabel).includes(qc));
      if (!hay) return false;
    }
    if (f.urgent && r.urgentFindings === 0) return false;
    if (f.reviewOverdue && !r.reviewOverdue) return false;
    if (f.unchecked && r.checked) return false;
    if (f.levels.length && !f.levels.includes(r.level ?? '')) return false;
    return true;
  });
}

export function activeFilters(f: CarteraFilter): number {
  return (f.q.trim() ? 1 : 0) + (f.urgent ? 1 : 0) + (f.reviewOverdue ? 1 : 0) + (f.unchecked ? 1 : 0) + f.levels.length;
}

// --- P3: resumen semanal por cuenta (sin casar por prefijo del nombre) ------------------------------------------------

export type WeekRow = { accountId: string; name: string; churn: WeekAccount['churn']; text: string };

/** Una fila por cuenta con novedad, con SU texto (por identificador, no por nombre); y cuántas sin novedad. */
export function weekSummaryRows(accounts: (WeekAccount & { accountId: string })[]): { rows: WeekRow[]; quiet: number; risky: { accountId: string; name: string }[] } {
  const rows: WeekRow[] = [];
  let quiet = 0;
  for (const a of accounts) {
    const text = weeklyAccountText(a);
    if (text === null) quiet++;
    else rows.push({ accountId: a.accountId, name: a.name, churn: a.churn, text });
  }
  return { rows, quiet, risky: accounts.filter((a) => a.churn !== 'verde').map((a) => ({ accountId: a.accountId, name: a.name })) };
}
