// Módulo Google Ads · Datos → Por horas: matriz día de la semana × hora del periodo (ADS-17-DATOS, 17 dic 2026). PURO (sin
// red ni base de datos): las filas salen de `ads_hourly_campaign`, que ya guarda el latido (lib/ads/sync.ts), sin llamadas
// nuevas a Google. La lectura está en app/(dashboard)/dashboard/ads/cuentas/[accountId]/datos/hour-matrix-data.ts.
//
// Honestidad del dato, igual que en lib/ads/datos.ts:
//  - Un día solo cuenta si la descarga por horas lo vio (la cuenta tuvo filas ese día). Dentro de ese día, las horas hasta la
//    última que se da por buena (última descarga menos el retraso) son 0 si no hay filas; las posteriores no se saben.
//  - Una celda sin ningún día visto es «sin datos» (null), nunca 0. Si solo se vieron algunos de sus días, es «parcial».
//  - El CPL sin conversiones no es 0 ni infinito: «sin conversiones».
//  - La matriz describe; no recomienda excluir horas ni días (eso lo decide la persona, con más contexto).
//  - Conversiones y CPL son capturas intradía provisionales: el latido solo refresca el día local y las conversiones tardías
//    NO vuelven a estas filas. Una fila con conversiones null («Google no dio la cifra») no es 0: la celda queda «sin dato
//    de conversiones» (ni conversiones ni CPL), aunque coste y clics sí se enseñen.
//
// Sin importaciones a propósito: lo usa también el componente de cliente y lib/ads/rules.ts trae `node:crypto`.

function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function isYmd(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v;
}

export const HOUR_MATRIX_METRICS = ['cost', 'clicks', 'conversions', 'cpl'] as const;
export type HourMatrixMetric = (typeof HOUR_MATRIX_METRICS)[number];
export const HOUR_MATRIX_METRIC_LABEL: Record<HourMatrixMetric, string> = { cost: 'Coste', clicks: 'Clics', conversions: 'Conversiones', cpl: 'CPL' };
/** Total del periodo o media por día con datos (los lunes vistos pueden ser 8 y los martes 9: la media los iguala). */
export type HourMatrixMode = 'total' | 'media';

/** Lunes primero (calendario español). Índices de `Date.getUTCDay()`. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const WEEKDAY_SHORT: Record<number, string> = { 0: 'dom', 1: 'lun', 2: 'mar', 3: 'mié', 4: 'jue', 5: 'vie', 6: 'sáb' };

/**
 * `conversions`: suma de las cifras conocidas. `convMissing`: filas (campaña × día × hora) sin cifra de conversiones; si es
 * mayor que 0, las conversiones y el CPL de esa celda o total no se saben (no se enseñan como una suma corta).
 */
export type HourCellSums = { impressions: number; clicks: number; cost: number; conversions: number; convMissing: number };
export const ZERO_HOUR_SUMS: HourCellSums = { impressions: 0, clicks: 0, cost: 0, conversions: 0, convMissing: 0 };

/**
 * Suma de un día y una hora (ya filtrada por campaña si la hay). `conversions` null = ninguna fila trajo la cifra.
 * `convMissing`: filas sin cifra dentro de la suma (si falta, 1 cuando `conversions` es null y 0 si no).
 */
export type HourRowIn = { day: string; hour: number; impressions: number; clicks: number; cost: number; conversions: number | null; convMissing?: number };

/**
 * Aviso de las conversiones por horas (matriz, un día y CSV). Va ANTES de las cifras: son capturas del latido, que solo
 * refresca el día local; lo que Google atribuya después no vuelve a estas filas.
 */
export const HOURLY_CONV_PROVISIONAL = 'capturas intradía provisionales. Pueden faltar conversiones tardías: no vuelven a estas filas. No sirven para excluir horas.';
/** Sufijo de los encabezados de CSV con conversiones o CPL por horas. */
export const HOURLY_CONV_CSV_SUFFIX = ' (provisional, intradía)';
/**
 * Lo que la descarga vio de un día, a nivel de cuenta (todas las campañas, también con una campaña elegida: si la cuenta
 * tuvo filas y esa campaña no, la campaña hizo 0). `lastSeenHour`: última hora con filas. `lastSyncHour`: hora local de la
 * última descarga de ese día (24 + retraso si se descargó ya al día siguiente); null si no se sabe.
 */
export type HourDayCoverageIn = { day: string; lastSeenHour: number; lastSyncHour: number | null };

export type HourCell = {
  hour: number;
  weekday: number;
  /** null = ningún día de esta celda se vio: sin datos (no es un 0). */
  sums: HourCellSums | null;
  /** Días de este día de la semana en los que esta hora se vio. */
  daysCovered: number;
  /** Días de este día de la semana en la ventana. */
  daysTotal: number;
};

export type HourMatrix = {
  /** Ventana real: el periodo recortado a los días que se guardan por horas y a hoy. null si no queda ningún día. */
  from: string | null;
  to: string | null;
  /** Días del periodo que no entran (más antiguos que lo que se guarda o anteriores al primer día por horas). */
  daysOutside: number;
  /** De ellos: más antiguos que los días que se guardan por horas. */
  daysOld: number;
  /** De ellos: dentro de lo que se guarda, pero anteriores al primer día con datos por horas (histórico recién iniciado). */
  daysBeforeHistory: number;
  /** De ellos: posteriores a hoy. */
  daysFuture: number;
  /** Días de la ventana. */
  days: number;
  /** Días que la descarga por horas vio (con alguna hora). */
  daysSeen: number;
  /** Días vistos a medias (la última hora buena es anterior a las 23). */
  daysPartial: number;
  /** La ventana incluye hoy (sus cifras siguen subiendo). */
  includesToday: boolean;
  /** cells[i] = fila de la hora i (0-23); cada una con los 7 días de la semana en el orden de WEEK_ORDER. */
  cells: HourCell[][];
  /** Total por día de la semana (orden de WEEK_ORDER): suma de las horas vistas. */
  weekdayTotals: { weekday: number; sums: HourCellSums | null; daysSeen: number; daysTotal: number }[];
  /** Total de la ventana (null si no se vio nada). */
  total: HourCellSums | null;
};

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
const add = (a: HourCellSums, b: HourCellSums): HourCellSums => ({
  impressions: a.impressions + b.impressions,
  clicks: a.clicks + b.clicks,
  cost: a.cost + b.cost,
  conversions: a.conversions + b.conversions,
  convMissing: a.convMissing + b.convMissing
});
const round = (s: HourCellSums): HourCellSums => ({ impressions: s.impressions, clicks: s.clicks, cost: r2(s.cost), conversions: r4(s.conversions), convMissing: s.convMissing });
const fin = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** Fila de entrada → sumas. Conversiones null o no numéricas cuentan como «sin cifra», nunca como 0. */
function rowSums(r: HourRowIn): HourCellSums {
  const known = typeof r.conversions === 'number' && Number.isFinite(r.conversions);
  const missing = Number.isInteger(r.convMissing) && (r.convMissing as number) >= 0 ? (r.convMissing as number) : known ? 0 : 1;
  return { impressions: fin(r.impressions), clicks: fin(r.clicks), cost: fin(r.cost), conversions: known ? (r.conversions as number) : 0, convMissing: known ? missing : Math.max(1, missing) };
}
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Última hora que se da por buena de un día (misma regla que `hourlyDay` de lib/ads/datos.ts). */
export function coveredLastHour(lastSeenHour: number, lastSyncHour: number | null, lagHours: number): number {
  return Math.min(23, Math.max(lastSeenHour, lastSyncHour === null ? lastSeenHour : lastSyncHour - lagHours));
}

/**
 * Ventana de la matriz: el periodo recortado a los días guardados por horas (`keepDays`, HOURLY_KEEP_DAYS de
 * lib/ads/datos.ts), al primer día por horas y a hoy.
 */
export function hourMatrixWindow(from: string, to: string, today: string, firstHourlyDay: string | null, keepDays: number): { from: string; to: string } | null {
  if (!firstHourlyDay || !isYmd(firstHourlyDay)) return null;
  const keepFrom = addDays(today, -keepDays);
  const f = [from, keepFrom, firstHourlyDay].reduce((a, b) => (a > b ? a : b));
  const t = to > today ? today : to;
  return f <= t ? { from: f, to: t } : null;
}

export type BuildHourMatrixInput = {
  from: string;
  to: string;
  today: string;
  firstHourlyDay: string | null;
  /** Días que se guardan por horas (HOURLY_KEEP_DAYS). */
  keepDays: number;
  lagHours: number;
  rows: HourRowIn[];
  coverage: HourDayCoverageIn[];
};

/** Días entre a y b, ambos incluidos (0 si a > b). */
function countDays(a: string, b: string): number {
  return a <= b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1 : 0;
}
const maxYmd = (...d: string[]) => d.reduce((a, b) => (a > b ? a : b));
const minYmd = (...d: string[]) => d.reduce((a, b) => (a < b ? a : b));

/** Por qué quedan fuera los días del periodo: viejos (más de `keepDays`), anteriores al histórico por horas o futuros. */
function outsideSplit(x: Pick<BuildHourMatrixInput, 'from' | 'to' | 'today' | 'firstHourlyDay' | 'keepDays'>): { daysOld: number; daysBeforeHistory: number; daysFuture: number } {
  if (!isYmd(x.from) || !isYmd(x.to) || !isYmd(x.today) || x.from > x.to) return { daysOld: 0, daysBeforeHistory: 0, daysFuture: 0 };
  const keepFrom = addDays(x.today, -x.keepDays);
  const daysFuture = countDays(maxYmd(x.from, addDays(x.today, 1)), x.to);
  const daysOld = countDays(x.from, minYmd(x.to, x.today, addDays(keepFrom, -1)));
  // Sin primer día por horas, todo lo guardable es «antes del histórico» (aún no hay ninguno).
  const histEnd = x.firstHourlyDay && isYmd(x.firstHourlyDay) ? addDays(x.firstHourlyDay, -1) : x.today;
  const daysBeforeHistory = countDays(maxYmd(x.from, keepFrom), minYmd(x.to, x.today, histEnd));
  return { daysOld, daysBeforeHistory, daysFuture };
}

export function buildHourMatrix(x: BuildHourMatrixInput): HourMatrix {
  const periodDays = x.from <= x.to ? countDays(x.from, x.to) : 0;
  const win = isYmd(x.from) && isYmd(x.to) ? hourMatrixWindow(x.from, x.to, x.today, x.firstHourlyDay, x.keepDays) : null;
  const split = outsideSplit(x);
  const cells: HourCell[][] = Array.from({ length: 24 }, (_, h) => WEEK_ORDER.map((w) => ({ hour: h, weekday: w, sums: null, daysCovered: 0, daysTotal: 0 })));
  const col = new Map<number, number>(WEEK_ORDER.map((w, i): [number, number] => [w, i]));
  const empty: HourMatrix = {
    from: null,
    to: null,
    daysOutside: periodDays,
    ...split,
    days: 0,
    daysSeen: 0,
    daysPartial: 0,
    includesToday: false,
    cells,
    weekdayTotals: WEEK_ORDER.map((w) => ({ weekday: w, sums: null, daysSeen: 0, daysTotal: 0 })),
    total: null
  };
  if (!win) return empty;

  const cov = new Map<string, number>();
  for (const c of x.coverage) {
    if (c.day < win.from || c.day > win.to) continue;
    cov.set(c.day, coveredLastHour(c.lastSeenHour, c.lastSyncHour, x.lagHours));
  }
  const byKey = new Map<string, HourCellSums>();
  for (const r of x.rows) {
    if (r.day < win.from || r.day > win.to || !Number.isInteger(r.hour) || r.hour < 0 || r.hour > 23) continue;
    const k = `${r.day}|${r.hour}`;
    byKey.set(k, add(byKey.get(k) ?? ZERO_HOUR_SUMS, rowSums(r)));
    // Defensa: una fila prueba que esa hora se vio aunque la cobertura no llegue.
    cov.set(r.day, Math.max(cov.get(r.day) ?? -1, r.hour));
  }

  const totals = WEEK_ORDER.map((w) => ({ weekday: w, sums: null as HourCellSums | null, daysSeen: 0, daysTotal: 0 }));
  let days = 0;
  let daysSeen = 0;
  let daysPartial = 0;
  let total: HourCellSums | null = null;
  for (let d = win.from; d <= win.to; d = addDays(d, 1)) {
    days++;
    const ci = col.get(weekdayOf(d))!;
    const last = cov.get(d);
    totals[ci].daysTotal++;
    for (let h = 0; h < 24; h++) cells[h][ci].daysTotal++;
    if (last === undefined || last < 0) continue;
    daysSeen++;
    totals[ci].daysSeen++;
    if (last < 23) daysPartial++;
    for (let h = 0; h <= last; h++) {
      const cell = cells[h][ci];
      const s = byKey.get(`${d}|${h}`) ?? ZERO_HOUR_SUMS;
      cell.sums = add(cell.sums ?? ZERO_HOUR_SUMS, s);
      cell.daysCovered++;
      totals[ci].sums = add(totals[ci].sums ?? ZERO_HOUR_SUMS, s);
      total = add(total ?? ZERO_HOUR_SUMS, s);
    }
  }
  for (const row of cells) for (const c of row) if (c.sums) c.sums = round(c.sums);
  for (const t of totals) if (t.sums) t.sums = round(t.sums);
  return {
    from: win.from,
    to: win.to,
    daysOutside: Math.max(0, periodDays - days),
    ...split,
    days,
    daysSeen,
    daysPartial,
    includesToday: win.to >= x.today,
    cells,
    weekdayTotals: totals,
    total: total ? round(total) : null
  };
}

/**
 * Por qué la matriz sale vacía (null si tiene algún día visto). Distingue la cuenta sin histórico, el histórico por horas
 * recién iniciado (empieza después del periodo; p. ej. hoy, con el periodo «ayer»), el periodo más antiguo que lo guardado,
 * el periodo futuro y los días de la ventana sin descarga. Ninguno es un 0.
 */
export type HourMatrixEmpty =
  | { kind: 'sin_historico' }
  | { kind: 'historico_reciente'; firstDay: string; startsToday: boolean }
  | { kind: 'fuera_de_lo_guardado'; keepDays: number }
  | { kind: 'futuro' }
  | { kind: 'sin_dias_vistos' };

export function hourMatrixEmptyReason(m: Pick<HourMatrix, 'from' | 'daysSeen' | 'daysOld' | 'daysBeforeHistory' | 'daysFuture'>, firstHourlyDay: string | null, today: string, keepDays: number): HourMatrixEmpty | null {
  if (m.from && m.daysSeen > 0) return null;
  if (!firstHourlyDay || !isYmd(firstHourlyDay)) return { kind: 'sin_historico' };
  if (m.from) return { kind: 'sin_dias_vistos' };
  // Sin ventana: manda lo que explica los días que sí podían guardarse (el histórico empezó después).
  if (m.daysBeforeHistory > 0) return { kind: 'historico_reciente', firstDay: firstHourlyDay, startsToday: firstHourlyDay >= today };
  if (m.daysOld > 0) return { kind: 'fuera_de_lo_guardado', keepDays };
  if (m.daysFuture > 0) return { kind: 'futuro' };
  return { kind: 'sin_dias_vistos' };
}

/**
 * Qué enseña una celda: sin datos (no se vio), sin dato de conversiones (alguna fila llegó sin cifra: ni conversiones ni
 * CPL), sin conversiones (CPL con 0 conversiones conocidas) o una cifra.
 */
export type HourCellValue = { kind: 'sin_datos' } | { kind: 'sin_dato_conversiones' } | { kind: 'sin_conversiones' } | { kind: 'valor'; value: number };

/** La cifra depende de las conversiones (que son provisionales y pueden faltar). */
export const isConversionMetric = (metric: HourMatrixMetric) => metric === 'conversions' || metric === 'cpl';

/**
 * Cifra de una celda o de un total. `media`: coste, clics y conversiones entre los días vistos (el CPL es un cociente y no
 * cambia). `daysCovered` = 0 o sin sumas → sin datos. Con alguna fila sin cifra de conversiones, conversiones y CPL no se
 * calculan (una suma corta parecería un dato).
 */
export function hourCellValue(sums: HourCellSums | null, daysCovered: number, metric: HourMatrixMetric, mode: HourMatrixMode = 'total'): HourCellValue {
  if (!sums || daysCovered <= 0) return { kind: 'sin_datos' };
  if (isConversionMetric(metric) && sums.convMissing > 0) return { kind: 'sin_dato_conversiones' };
  if (metric === 'cpl') return sums.conversions > 0 ? { kind: 'valor', value: sums.cost / sums.conversions } : { kind: 'sin_conversiones' };
  const v = sums[metric];
  return { kind: 'valor', value: mode === 'media' ? v / daysCovered : v };
}

/** Celda parcial: se vio en algunos de sus días, no en todos. */
export function isPartialCell(c: Pick<HourCell, 'daysCovered' | 'daysTotal'>): boolean {
  return c.daysCovered > 0 && c.daysCovered < c.daysTotal;
}

/** Máximo de la cifra elegida entre las celdas con valor (para la intensidad del color). 0 si no hay ninguna. */
export function hourMatrixMax(m: HourMatrix, metric: HourMatrixMetric, mode: HourMatrixMode = 'total'): number {
  let max = 0;
  for (const row of m.cells)
    for (const c of row) {
      const v = hourCellValue(c.sums, c.daysCovered, metric, mode);
      if (v.kind === 'valor' && v.value > max) max = v.value;
    }
  return max;
}

/**
 * Filas del CSV de la matriz (formato largo: una fila por día de la semana y hora, con todas las cifras). Conversiones y CPL
 * van vacíos si la celda no se vio o si alguna fila llegó sin cifra de conversiones; la última columna dice cuántas.
 */
export function hourMatrixCsvRows(m: HourMatrix): (string | number | null)[][] {
  const line = (label: string, hour: string, sums: HourCellSums | null, covered: number, total: number): (string | number | null)[] => {
    const conv = hourCellValue(sums, covered, 'conversions');
    const cpl = hourCellValue(sums, covered, 'cpl');
    return [label, hour, covered, total, sums?.impressions ?? null, sums?.clicks ?? null, sums?.cost ?? null, conv.kind === 'valor' ? conv.value : null, cpl.kind === 'valor' ? cpl.value : null, sums ? sums.convMissing : null];
  };
  const out: (string | number | null)[][] = [];
  for (let i = 0; i < WEEK_ORDER.length; i++)
    for (let h = 0; h < 24; h++) {
      const c = m.cells[h][i];
      out.push(line(WEEKDAY_SHORT[c.weekday], `${String(h).padStart(2, '0')}:00`, c.sums, c.daysCovered, c.daysTotal));
    }
  if (m.total) out.push(line('Total', '', m.total, m.daysSeen, m.days));
  return out;
}
export const HOUR_MATRIX_CSV_HEADERS = [
  'Día de la semana',
  'Hora',
  'Días con datos',
  'Días del periodo',
  'Impresiones',
  'Clics',
  'Coste',
  `Conversiones${HOURLY_CONV_CSV_SUFFIX}`,
  `CPL${HOURLY_CONV_CSV_SUFFIX}`,
  'Filas sin dato de conversiones'
];
export const HOUR_MATRIX_CSV_DECIMALS = [0, 0, 0, 0, 0, 0, 2, 2, 2, 0];
