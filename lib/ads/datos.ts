// Módulo Google Ads · pestaña «Datos» de una cuenta (29 nov 2026, petición de Enric para Eury): ver por días, por campaña,
// por acción de conversión y por horas lo que ya está guardado, para comprobar lo que dicen los hallazgos y diagnosticar.
// No es replicar Google Ads: es una vista acotada y de solo lectura. PURO (sin red ni base de datos): periodo de la URL,
// agregación, comparación con el periodo anterior, marcas de cada día y enlace desde un hallazgo. Las lecturas están en
// lib/ads/datos-views.ts.
//
// La honestidad «sin datos» frente a 0 es sagrada: un día con la cobertura confirmada y sin filas es un 0 de verdad; un día
// sin descargar o incompleto no lo es (null, «—»), y los totales dicen cuántos días faltan.
import { addDays, daysBetween, isYmd as looksYmd } from '@/lib/ads/rules';
import { isShareFloor, SHARE_FLOOR, windowShare, type ShareDayRow } from '@/lib/ads/share';
import { isBatchUpload, reportingLagDays, UPLOAD_LAG_MAX } from '@/lib/ads/finding-rules';

// --- Periodo -----------------------------------------------------------------------------------------------------------

/** Fecha AAAA-MM-DD que existe de verdad (un 31 de febrero haría fallar la consulta en Postgres). */
export function isYmd(v: unknown): v is string {
  return looksYmd(v) && addDays(v, 0) === v;
}

export const DATOS_PRESETS = [7, 14, 30, 90] as const;
export type DatosPreset = (typeof DATOS_PRESETS)[number];
/** Tope del periodo: más de 400 días no sirve para diagnosticar y la consulta crecería sin fin. */
export const DATOS_MAX_DAYS = 400;
export const DATOS_DEFAULT_DAYS: DatosPreset = 14;
/** Días con datos por horas: el latido los guarda 60 días (lib/ads/sync.ts, purgeHourly). */
export const HOURLY_KEEP_DAYS = 60;
export const DATOS_VIEWS = ['dias', 'campanas', 'conversiones', 'horas'] as const;
export type DatosVista = (typeof DATOS_VIEWS)[number];

export type DatosQuery = { p?: string; desde?: string; hasta?: string; comparar?: string; campana?: string; vista?: string; dia?: string; metrica?: string };

/** Meses naturales del selector de fechas (4 dic 2026): «este mes» (del día 1 a ayer) y «mes pasado» (entero). */
export const DATOS_MONTH_KEYS = ['mes', 'mes_pasado'] as const;
export type DatosMonthKey = (typeof DATOS_MONTH_KEYS)[number];
/** Qué opción del selector es el periodo: un número de días, un mes natural o fechas a mano. */
export type PeriodKey = `${DatosPreset}` | DatosMonthKey | 'custom';

/** Fechas de un mes natural del selector. «Este mes» acaba ayer (días cerrados); el día 1 solo tiene hoy, en curso. */
export function monthRange(key: DatosMonthKey, today: string): { from: string; to: string } {
  const first = `${today.slice(0, 8)}01`;
  if (key === 'mes') return { from: first, to: today === first ? today : addDays(today, -1) };
  const to = addDays(first, -1);
  return { from: `${to.slice(0, 8)}01`, to };
}

export type Period = {
  from: string;
  to: string;
  days: number;
  preset: DatosPreset | null;
  /** La opción del selector de fechas a la que corresponde (4 dic 2026). */
  key: PeriodKey;
  compare: boolean;
  prevFrom: string;
  prevTo: string;
  /** Qué se corrigió de lo pedido (fechas al revés, futuro, más de 400 días). */
  notice: string | null;
};

/**
 * Periodo de la URL. `p` = 7, 14, 30 o 90 últimos días cerrados (terminan ayer, como «Últimos 7 días» de Google Ads); o
 * `desde`/`hasta` (pueden incluir hoy, que sale marcado «en curso»). Sin nada válido: los últimos 14 días. El periodo
 * anterior es el de la misma duración justo antes; `comparar=0` lo quita.
 */
export function parsePeriod(q: Pick<DatosQuery, 'p' | 'desde' | 'hasta' | 'comparar'>, today: string): Period {
  const yesterday = addDays(today, -1);
  let from: string;
  let to: string;
  let preset: DatosPreset | null = null;
  let key: PeriodKey = 'custom';
  let notice: string | null = null;
  // Selector de fechas (4 dic 2026): `p=mes` y `p=mes_pasado` son meses naturales. Como con los «últimos N días», si llegan
  // además las mismas fechas (un formulario que las reenvía) sigue siendo el mes; con otras fechas mandan las fechas.
  const monthKey = (DATOS_MONTH_KEYS as readonly string[]).includes(q.p ?? '') ? (q.p as DatosMonthKey) : null;
  if (monthKey) {
    const m = monthRange(monthKey, today);
    if ((!q.desde && !q.hasta) || (q.desde === m.from && q.hasta === m.to)) {
      const days = daysBetween(m.from, m.to) + 1;
      const prevTo = addDays(m.from, -1);
      return { from: m.from, to: m.to, days, preset: null, key: monthKey, compare: q.comparar !== '0', prevFrom: addDays(prevTo, -(days - 1)), prevTo, notice: null };
    }
  }
  const presetN = Number(q.p);
  const isPreset = (DATOS_PRESETS as readonly number[]).includes(presetN);
  // El formulario envía siempre las fechas: si son las mismas del periodo rápido, sigue siendo «últimos N días» (revisor:
  // cambiar solo de campaña no debe convertirlo en un rango fijo que se queda atrás al día siguiente).
  const samePreset = isPreset && q.hasta === yesterday && q.desde === addDays(yesterday, -(presetN - 1));
  if ((q.desde || q.hasta) && !samePreset) {
    const okFrom = isYmd(q.desde);
    const okTo = isYmd(q.hasta);
    to = okTo ? q.hasta! : yesterday;
    from = okFrom ? q.desde! : addDays(to, -(DATOS_DEFAULT_DAYS - 1));
    if ((q.desde && !okFrom) || (q.hasta && !okTo)) notice = 'Una de las fechas no era válida: se ha usado la que se podía.';
    if (from > to) {
      [from, to] = [to, from];
      notice = 'Las fechas estaban al revés: se han dado la vuelta.';
    }
    if (to > today) {
      to = today;
      notice = 'No hay datos del futuro: el periodo acaba hoy.';
      if (from > to) from = to;
    }
    if (daysBetween(from, to) + 1 > DATOS_MAX_DAYS) {
      from = addDays(to, -(DATOS_MAX_DAYS - 1));
      notice = `Como mucho se ven ${DATOS_MAX_DAYS} días seguidos: el periodo empieza el ${from}.`;
    }
  } else {
    const n = isPreset ? (presetN as DatosPreset) : DATOS_DEFAULT_DAYS;
    preset = n;
    key = String(n) as PeriodKey;
    to = yesterday;
    from = addDays(to, -(n - 1));
  }
  const days = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(days - 1));
  return { from, to, days, preset, key, compare: q.comparar !== '0', prevFrom, prevTo, notice };
}

/** Días de un periodo, del primero al último. */
export function daysOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length <= DATOS_MAX_DAYS * 2; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Enlace a la pestaña Datos con el periodo, la campaña y la vista (solo los parámetros que no son los de por defecto). */
export function datosHref(accountId: string, o: { from?: string | null; to?: string | null; preset?: number | DatosMonthKey | null; campaign?: string | null; compare?: boolean; vista?: DatosVista | null; dia?: string | null; metrica?: string | null } = {}): string {
  const sp = new URLSearchParams();
  if (o.vista && o.vista !== 'dias') sp.set('vista', o.vista);
  if (o.from && o.to) {
    sp.set('desde', o.from);
    sp.set('hasta', o.to);
  } else if (o.preset && o.preset !== DATOS_DEFAULT_DAYS) sp.set('p', String(o.preset));
  if (o.campaign) sp.set('campana', o.campaign);
  if (o.compare === false) sp.set('comparar', '0');
  if (o.dia) sp.set('dia', o.dia);
  if (o.metrica) sp.set('metrica', o.metrica);
  const s = sp.toString();
  return `/dashboard/ads/cuentas/${accountId}/datos${s ? `?${s}` : ''}`;
}

// --- Cifras ------------------------------------------------------------------------------------------------------------

/** Lo que se suma (todas las cifras de la tabla salen de aquí). */
export type Sums = { cost: number; impressions: number; clicks: number; conversions: number; convByConvDate: number; allConversions: number; value: number };
export const ZERO_SUMS: Sums = { cost: 0, impressions: 0, clicks: 0, conversions: 0, convByConvDate: 0, allConversions: 0, value: 0 };

export type Metrics = Sums & {
  /** Clics ÷ impresiones; null sin impresiones. */
  ctr: number | null;
  /** Coste ÷ clics; null sin clics. */
  cpc: number | null;
  /** Coste ÷ conversiones; null sin conversiones (con gasto y sin leads el CPL no es 0 ni infinito: no hay). */
  cpl: number | null;
  /** Cuota de impresiones de Búsqueda, ponderada por las elegibles (lib/ads/share.ts); null si Google no la da o no cubre. */
  share: number | null;
  /** Conversiones ÷ clics; null sin clics. */
  convRate: number | null;
  /** Parte de las búsquedas elegibles perdida por presupuesto y por ranking (Búsqueda, ponderada por elegibles). */
  budgetLost: number | null;
  rankLost: number | null;
};

/** Cuota y pérdidas de un conjunto de filas (la de `windowShare`). */
export type ShareTriple = { is: number | null; budgetLost: number | null; rankLost: number | null };

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10_000) / 10_000;

export function addSums(a: Sums, b: Sums): Sums {
  return { cost: a.cost + b.cost, impressions: a.impressions + b.impressions, clicks: a.clicks + b.clicks, conversions: a.conversions + b.conversions, convByConvDate: a.convByConvDate + b.convByConvDate, allConversions: a.allConversions + b.allConversions, value: a.value + b.value };
}

/** CTR, CPC y CPL a partir de las sumas (nunca la media de los días: se divide lo sumado). */
export function derive(s: Sums, share: ShareTriple | number | null = null): Metrics {
  const out: Sums = { cost: r2(s.cost), impressions: s.impressions, clicks: s.clicks, conversions: r4(s.conversions), convByConvDate: r4(s.convByConvDate), allConversions: r4(s.allConversions), value: r2(s.value) };
  const sh: ShareTriple = typeof share === 'number' ? { is: share, budgetLost: null, rankLost: null } : (share ?? { is: null, budgetLost: null, rankLost: null });
  return {
    ...out,
    ctr: s.impressions > 0 ? s.clicks / s.impressions : null,
    cpc: s.clicks > 0 ? s.cost / s.clicks : null,
    cpl: s.conversions > 0 ? s.cost / s.conversions : null,
    share: sh.is,
    convRate: s.clicks > 0 ? s.conversions / s.clicks : null,
    budgetLost: sh.budgetLost,
    rankLost: sh.rankLost
  };
}

/** Cuota y pérdidas (presupuesto y ranking) de filas campaña-día de Búsqueda, ponderadas por elegibles (D5). */
export function shareTriple(rows: ShareDayRow[], from: string, to: string): ShareTriple | null {
  const w = windowShare(rows, from, to);
  if (w) return { is: w.is, budgetLost: w.budgetLost, rankLost: w.rankLost };
  // Todas las filas con impresiones en «menos del 10 %»: no hay cifra, pero sí se sabe que es menos del 10 % (no «—»).
  const live = rows.filter((r) => r.day >= from && r.day <= to && r.impressions > 0);
  return live.length && live.every((r) => isShareFloor(r.is)) ? { is: SHARE_FLOOR, budgetLost: null, rankLost: null } : null;
}

/** Solo la cuota (lo mismo que `shareTriple`). */
export function shareOf(rows: ShareDayRow[], from: string, to: string): number | null {
  return shareTriple(rows, from, to)?.is ?? null;
}

// --- Por días ----------------------------------------------------------------------------------------------------------

/**
 * Estado de un día. `completo`: la descarga lo confirmó (sin filas = 0 de verdad). `incompleto`: la descarga lo vio a
 * medias. `sin_confirmar`: hay filas pero no se ha comprobado que estén todas. `sin_datos`: nada descargado. `en_curso`:
 * hoy (las cifras siguen subiendo).
 */
export type DayStatus = 'completo' | 'incompleto' | 'sin_confirmar' | 'sin_datos' | 'en_curso';
export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  completo: 'completo',
  incompleto: 'incompleto',
  sin_confirmar: 'sin confirmar',
  sin_datos: 'sin datos',
  en_curso: 'hoy, en curso'
};

/**
 * Quién hizo los cambios de un día (las cinco clases de `ads_change_events.actor_class`). Fable: todos cuentan para
 * comprobar un hallazgo, también los de Google, los de una herramienta (reglas automáticas, scripts, la API: por ejemplo la
 * pausa por landing caída de esta herramienta) y los de autor desconocido.
 */
export const CHANGE_ACTOR_LABEL: Record<string, { label: string; hint: string }> = {
  agencia: { label: 'de la agencia', hint: 'Hechos por alguien de la agencia.' },
  cliente: { label: 'del cliente', hint: 'Hechos por el cliente u otra persona ajena a la agencia.' },
  google: { label: 'de Google', hint: 'Hechos por Google (recomendaciones aplicadas solas, ajustes automáticos).' },
  herramienta: { label: 'de una herramienta', hint: 'Reglas automáticas, scripts o la API (también esta herramienta, p. ej. una pausa por landing caída).' },
  desconocido: { label: 'de autor desconocido', hint: 'El historial no dice quién los hizo.' }
};
export function changeActorLabel(actor: string): { label: string; hint: string } {
  return CHANGE_ACTOR_LABEL[actor] ?? CHANGE_ACTOR_LABEL.desconocido;
}

export type DayEvent ={ day: string; endDay: string | null; kind: string; title: string };
export type DayChange = { day: string; actor: string; n: number };

export type DayRow = {
  day: string;
  weekday: number;
  status: DayStatus;
  /** null = sin datos (nunca un 0 inventado). */
  m: Metrics | null;
  /** Festivos y fechas del calendario que caen ese día. */
  events: { kind: string; title: string }[];
  /** Cambios de la agencia y del cliente ese día (por quién), del historial de cambios. */
  changes: { actor: string; n: number }[];
  /** Con una campaña elegida: no estaba activa ese día (pausada, quitada…). */
  campaignOff: string | null;
};

export type BuildDaysInput = {
  from: string;
  to: string;
  today: string;
  sums: Map<string, Sums>;
  shareRows: ShareDayRow[];
  /** Cobertura de la cuenta por día (true = completa). Sin entrada: no se descargó. */
  coverage: Map<string, boolean>;
  events?: DayEvent[];
  changes?: DayChange[];
  campaignOff?: Map<string, string>;
};

export function dayStatus(day: string, today: string, cov: boolean | undefined, hasRows: boolean): DayStatus {
  if (day >= today) return 'en_curso';
  if (cov === true) return 'completo';
  if (cov === false) return 'incompleto';
  return hasRows ? 'sin_confirmar' : 'sin_datos';
}

export function buildDays(x: BuildDaysInput): DayRow[] {
  const shareByDay = new Map<string, ShareDayRow[]>();
  for (const r of x.shareRows) (shareByDay.get(r.day) ?? shareByDay.set(r.day, []).get(r.day)!).push(r);
  const changesByDay = new Map<string, { actor: string; n: number }[]>();
  for (const c of x.changes ?? []) (changesByDay.get(c.day) ?? changesByDay.set(c.day, []).get(c.day)!).push({ actor: c.actor, n: c.n });
  return daysOf(x.from, x.to).map((day) => {
    const s = x.sums.get(day);
    const status = dayStatus(day, x.today, x.coverage.get(day), Boolean(s));
    // Un 0 solo si la descarga confirmó el día; si no, sin dato.
    const sums = s ?? (status === 'completo' ? ZERO_SUMS : null);
    const m = sums ? derive(sums, shareTriple(shareByDay.get(day) ?? [], day, day)) : null;
    return {
      day,
      weekday: new Date(`${day}T12:00:00Z`).getUTCDay(),
      status,
      m,
      events: (x.events ?? []).filter((e) => day >= e.day && day <= (e.endDay ?? e.day)).map((e) => ({ kind: e.kind, title: e.title })),
      changes: changesByDay.get(day) ?? [],
      campaignOff: x.campaignOff?.get(day) ?? null
    };
  });
}

export type Totals = {
  m: Metrics | null;
  /** Días con cifra (completos, sin confirmar o en curso con filas). */
  daysWithData: number;
  /** Días que no son «completo» (sin datos, incompletos, sin confirmar o en curso): el total puede quedarse corto. */
  daysNotComplete: number;
  /** Días «sin datos» o «en curso» (hoy): con alguno, las sumas no se comparan con otro periodo (Fable). */
  daysGap: number;
  days: number;
};

/** Totales del periodo: suma de los días con cifra; la cuota, de todas las filas de Búsqueda del periodo. */
export function totalsOf(rows: DayRow[], shareRows: ShareDayRow[], from: string, to: string): Totals {
  let sum: Sums | null = null;
  let withData = 0;
  for (const r of rows) {
    if (!r.m) continue;
    withData++;
    sum = addSums(sum ?? ZERO_SUMS, r.m);
  }
  return { m: sum ? derive(sum, shareTriple(shareRows, from, to)) : null, daysWithData: withData, daysNotComplete: rows.filter((r) => r.status !== 'completo').length, daysGap: rows.filter((r) => r.status === 'sin_datos' || r.status === 'en_curso').length, days: rows.length };
}

export type MetricKey = 'cost' | 'impressions' | 'clicks' | 'ctr' | 'cpc' | 'conversions' | 'convRate' | 'cpl' | 'share' | 'budgetLost' | 'rankLost';
export const METRIC_KEYS: MetricKey[] = ['cost', 'impressions', 'clicks', 'ctr', 'cpc', 'conversions', 'convRate', 'cpl', 'share', 'budgetLost', 'rankLost'];
export const METRIC_LABEL: Record<MetricKey, string> = {
  cost: 'Gasto',
  impressions: 'Impresiones',
  clicks: 'Clics',
  ctr: 'CTR',
  cpc: 'CPC',
  conversions: 'Conversiones',
  convRate: 'Tasa de conversión',
  cpl: 'CPL',
  share: 'Cuota de impresiones',
  budgetLost: 'Perdida por presupuesto',
  rankLost: 'Perdida por ranking'
};
/** Cifras que se suman: con días sin datos o en curso en un lado, su diferencia engaña. Los cocientes sí se comparan. */
export const ADDITIVE_KEYS: MetricKey[] = ['cost', 'impressions', 'clicks', 'conversions'];

/** `withheld`: la diferencia se calla porque un lado tiene días sin datos o en curso (las sumas no son comparables). */
export type Delta = { cur: number | null; prev: number | null; diff: number | null; ratio: number | null; withheld?: boolean };

/** Diferencia frente al periodo anterior: absoluta y relativa (null si falta un lado o el anterior es 0). */
export function deltaOf(cur: number | null | undefined, prev: number | null | undefined): Delta {
  const c = typeof cur === 'number' && Number.isFinite(cur) ? cur : null;
  const p = typeof prev === 'number' && Number.isFinite(prev) ? prev : null;
  if (c === null || p === null) return { cur: c, prev: p, diff: null, ratio: null };
  return { cur: c, prev: p, diff: c - p, ratio: p !== 0 ? c / p - 1 : null };
}

/**
 * Comparación de los totales. Fable: con hoy en curso o con días sin datos en cualquiera de los dos lados, gasto,
 * impresiones, clics y conversiones no se restan (un «−40 %» saldría solo de los días que faltan); CTR, CPC, CPL, tasa y
 * cuotas sí, porque son cocientes de lo que hay.
 */
export function compareTotals(cur: Totals, prev: Totals | null): Record<MetricKey, Delta> {
  const gap = cur.daysGap > 0 || (prev?.daysGap ?? 0) > 0;
  const out = {} as Record<MetricKey, Delta>;
  for (const k of METRIC_KEYS) {
    const d = deltaOf(cur.m?.[k], prev?.m?.[k]);
    out[k] = gap && ADDITIVE_KEYS.includes(k) && d.cur !== null && d.prev !== null ? { ...d, diff: null, ratio: null, withheld: true } : d;
  }
  return out;
}

export type ChartPoint = { day: string; value: number | null; prevDay: string | null; prev: number | null };

/** Serie del gráfico: el día i del periodo frente al día i del anterior. */
export function chartSeries(rows: DayRow[], prevRows: DayRow[] | null, key: MetricKey): ChartPoint[] {
  return rows.map((r, i) => {
    const p = prevRows?.[i] ?? null;
    return { day: r.day, value: r.m ? (r.m[key] ?? null) : null, prevDay: p?.day ?? null, prev: p?.m ? (p.m[key] ?? null) : null };
  });
}

// --- Por campaña -------------------------------------------------------------------------------------------------------

export type CampaignInfo = { nativeId: string; name: string | null; channelType: string | null; status: string | null };
export type CampaignRow = { nativeId: string; name: string; channel: string | null; status: string | null; m: Metrics | null };

/**
 * Una fila por campaña del periodo. Las que no tienen filas: 0 si el periodo tiene algún día confirmado y la campaña no
 * está quitada (no gastó), «sin datos» si no hay nada confirmado. Las quitadas sin filas no salen.
 */
export function campaignRows(camps: CampaignInfo[], sums: Map<string, Sums>, shareRows: ShareDayRow[], from: string, to: string, anyComplete: boolean): CampaignRow[] {
  const shareBy = new Map<string, ShareDayRow[]>();
  for (const r of shareRows) {
    const k = r.campaignNativeId ?? '';
    (shareBy.get(k) ?? shareBy.set(k, []).get(k)!).push(r);
  }
  const out: CampaignRow[] = [];
  for (const c of camps) {
    const s = sums.get(c.nativeId);
    if (!s && c.status === 'REMOVED') continue;
    const base = s ?? (anyComplete ? ZERO_SUMS : null);
    out.push({ nativeId: c.nativeId, name: c.name ?? c.nativeId, channel: c.channelType, status: c.status, m: base ? derive(base, c.channelType === 'SEARCH' ? shareTriple(shareBy.get(c.nativeId) ?? [], from, to) : null) : null });
  }
  return out;
}

// --- Por acción de conversión --------------------------------------------------------------------------------------------

export type ActionInfo = { resourceName: string; name: string | null; type: string | null; category: string | null; primary: boolean | null; include: boolean | null; status: string | null };
export type ActionDayRow = { day: string; action: string; conversions: number; allConversions: number; byConvDate: number };

export type ActionColumn = {
  resourceName: string;
  name: string;
  /** Principal: cuenta en «Conversiones» (y en el CPL). Si no, solo en «Todas las conversiones». */
  primary: boolean;
  /** Aún sin ficha descargada: «principal» se deduce de si tiene conversiones. */
  unclassified: boolean;
  /** Cifra que se enseña: «conversiones» si cuenta, «todas» si no. */
  metric: 'conversions' | 'allConversions';
  /** Días que pueden faltar al final (importada o subida). 0 = etiqueta web u otra sin retraso conocido. */
  lagDays: number;
  /** Aviso de retraso en palabras (null si no hay). */
  lagNote: string | null;
  total: number;
};

/**
 * Aviso de retraso de una acción (mejora N2 de finding-rules.ts): las importadas de Analytics llegan con 1-2 días de
 * retraso; las subidas (archivo o CRM) cuando alguien las sube, hasta 10 días.
 */
export function actionLag(type: string | null): { lagDays: number; lagNote: string | null } {
  if (isBatchUpload({ type })) return { lagDays: UPLOAD_LAG_MAX, lagNote: `Se sube desde fuera (archivo o CRM): los últimos días pueden estar a cero hasta que alguien la suba (hasta ${UPLOAD_LAG_MAX} días).` };
  const lag = reportingLagDays({ type });
  return lag > 0 ? { lagDays: lag, lagNote: `Importada (Analytics u otra app): los últimos ${lag} días pueden estar incompletos.` } : { lagDays: 0, lagNote: null };
}

export type ActionPivot = {
  columns: ActionColumn[];
  rows: { day: string; status: DayStatus; cells: { value: number | null; late: boolean }[] }[];
};

/**
 * Por día y acción. Una celda es 0 si el día está confirmado (o tiene filas de otras acciones) y la acción no convirtió;
 * «sin datos» si el día no se descargó. `late`: el día cae en los días que la acción aún puede recibir (importadas y subidas).
 */
export function actionPivot(days: DayRow[], actionRows: ActionDayRow[], actions: ActionInfo[], today: string): ActionPivot {
  const info = new Map(actions.map((a) => [a.resourceName, a]));
  const seen = new Set(actionRows.map((r) => r.action));
  const cell = new Map<string, ActionDayRow>();
  for (const r of actionRows) cell.set(`${r.day}|${r.action}`, r);
  const columns: ActionColumn[] = [...seen]
    .map((res) => {
      const a = info.get(res);
      const mine = actionRows.filter((r) => r.action === res);
      // Sin ficha todavía (acción sin descargar): no se sabe si es principal; si tiene «conversiones», cuenta (revisor).
      const unclassified = !a || (a.include === null && a.primary === null);
      const primary = unclassified ? mine.some((r) => r.conversions > 0) : Boolean(a.include ?? a.primary);
      const metric: ActionColumn['metric'] = primary ? 'conversions' : 'allConversions';
      const total = mine.reduce((s, r) => s + r[metric], 0);
      return { resourceName: res, name: a?.name ?? res.split('/').pop() ?? res, primary, unclassified, metric, ...actionLag(a?.type ?? null), total: r4(total) };
    })
    .sort((x, y) => Number(y.primary) - Number(x.primary) || y.total - x.total || x.name.localeCompare(y.name, 'es'));
  const rows = days.map((d) => ({
    day: d.day,
    status: d.status,
    cells: columns.map((c) => {
      const r = cell.get(`${d.day}|${c.resourceName}`);
      const late = c.lagDays > 0 && d.day >= addDays(today, -c.lagDays);
      if (r) return { value: r4(r[c.metric]), late };
      return { value: d.status === 'completo' || d.m !== null ? 0 : null, late };
    })
  }));
  return { columns, rows };
}

// --- Por horas ---------------------------------------------------------------------------------------------------------

export type HourSums = { hour: number; impressions: number; clicks: number; cost: number; conversions: number };
export type HourRow = { hour: number; m: { impressions: number; clicks: number; cost: number; conversions: number; ctr: number | null; cpc: number | null } | null };

export type HourlyState =
  | { ok: true; rows: HourRow[]; lastHour: number; partial: boolean; totals: { impressions: number; clicks: number; cost: number; conversions: number } }
  | { ok: false; reason: string };

/**
 * Un día por horas. El latido (lib/ads/sync.ts) solo descarga el día de HOY, en horario de servicio y con unas 2 horas de
 * retraso: las horas posteriores a la última descarga de ese día no se saben («—»), y las anteriores sin filas son 0
 * (Google no devuelve filas sin impresiones). `lastHour`: última hora que se da por buena.
 */
export function hourlyDay(rows: HourSums[], o: { day: string; today: string; lastSyncHour: number | null; lagHours: number; firstHourlyDay: string | null }): HourlyState {
  if (o.day > o.today) return { ok: false, reason: 'Ese día aún no ha llegado.' };
  if (o.day < addDays(o.today, -HOURLY_KEEP_DAYS)) return { ok: false, reason: `Los datos por horas solo se guardan ${HOURLY_KEEP_DAYS} días: elige un día más reciente.` };
  if (!rows.length) {
    if (!o.firstHourlyDay) return { ok: false, reason: 'Esta cuenta todavía no tiene datos por horas: se guardan desde que se sigue la cuenta, cada hora del día en curso.' };
    if (o.day < o.firstHourlyDay) return { ok: false, reason: `No hay datos por horas de ese día: solo existen desde el ${o.firstHourlyDay}, cuando se empezó a seguir la cuenta por horas.` };
    if (o.day === o.today) return { ok: false, reason: 'Todavía no hay datos por horas de hoy: se descargan cada hora entre las 7 y las 23 y llegan con unas 2 horas de retraso.' };
    return { ok: false, reason: 'No hay datos por horas de ese día: la descarga por horas no lo trajo (la cuenta no tuvo impresiones o el latido no se ejecutó).' };
  }
  const by = new Map(rows.map((r) => [r.hour, r]));
  const lastSeen = Math.max(...rows.map((r) => r.hour));
  // Última hora buena: la de la última descarga menos el retraso, nunca antes de la última hora con filas.
  const lastHour = Math.min(23, Math.max(lastSeen, o.lastSyncHour === null ? lastSeen : o.lastSyncHour - o.lagHours));
  const out: HourRow[] = [];
  for (let h = 0; h <= 23; h++) {
    const r = by.get(h);
    if (!r && h > lastHour) {
      out.push({ hour: h, m: null });
      continue;
    }
    const s = r ?? { hour: h, impressions: 0, clicks: 0, cost: 0, conversions: 0 };
    out.push({ hour: h, m: { impressions: s.impressions, clicks: s.clicks, cost: r2(s.cost), conversions: r4(s.conversions), ctr: s.impressions > 0 ? s.clicks / s.impressions : null, cpc: s.clicks > 0 ? s.cost / s.clicks : null } });
  }
  const totals = rows.reduce((t, r) => ({ impressions: t.impressions + r.impressions, clicks: t.clicks + r.clicks, cost: t.cost + r.cost, conversions: t.conversions + r.conversions }), { impressions: 0, clicks: 0, cost: 0, conversions: 0 });
  return { ok: true, rows: out, lastHour, partial: lastHour < 23, totals: { ...totals, cost: r2(totals.cost), conversions: r4(totals.conversions) } };
}

// --- Enlace desde un hallazgo ------------------------------------------------------------------------------------------

/**
 * «Ver estos datos» desde un hallazgo: las fechas de su evidencia (`data.from`/`data.to`), o la fecha concreta que cite
 * (`day`, `pauseDay`, `goneDay`: 10 días antes y 3 después), y su campaña. Sin fechas (la mayoría de las reglas), los 14
 * días que acaban el día en que se vio el hallazgo por última vez (`anchor`, día local de `lastSeenAt`; Fable), no «hoy».
 * Las reglas por horas (parada horaria, cuenta sin impresiones desde las HH, gasto desbocado de hoy) abren «Por horas» en
 * ese día; la de conversiones a cero (medición), «Por acción de conversión».
 */
export function findingDatosHref(accountId: string | null, evidence: unknown, today: string, anchor: string | null = null): string | null {
  if (!accountId) return null;
  const ev = (evidence && typeof evidence === 'object' ? evidence : {}) as { campaignNativeId?: unknown; data?: Record<string, unknown> };
  const data = ev.data && typeof ev.data === 'object' ? ev.data : {};
  const campaign = typeof ev.campaignNativeId === 'string' && /^\d{1,24}$/.test(ev.campaignNativeId) ? ev.campaignNativeId : null;
  const clamp = (d: string) => (d > today ? today : d);
  const seen = isYmd(anchor) ? clamp(anchor) : today;
  let from: string | null = null;
  let to: string | null = null;
  if (isYmd(data.from) && isYmd(data.to) && data.from <= data.to) {
    from = data.from;
    to = clamp(data.to);
  } else {
    const one = [data.day, data.pauseDay, data.goneDay].find((v): v is string => isYmd(v));
    if (one) {
      from = addDays(one, -10);
      to = clamp(addDays(one, 3));
    } else {
      to = seen;
      from = addDays(to, -(DATOS_DEFAULT_DAYS - 1));
    }
  }
  if (from > to) from = to;
  if (daysBetween(from, to) + 1 > DATOS_MAX_DAYS) from = addDays(to, -(DATOS_MAX_DAYS - 1));
  const hourly = data.branch === 'horas' || Array.isArray(data.hours);
  const vista: DatosVista | null = hourly ? 'horas' : data.branch === 'cero' ? 'conversiones' : null;
  return datosHref(accountId, { from, to, campaign, vista, dia: hourly ? seen : null });
}
