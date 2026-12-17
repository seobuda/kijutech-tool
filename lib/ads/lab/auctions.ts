// ADS-17-LAB · T19 informe de subastas (Estadísticas de subastas). La API no lo devuelve (investigación §9.2): la persona
// lo descarga de Google Ads y lo pega o lo sube aquí. Puro y sin dependencias: lo usan el servidor y las pruebas.
//
// Acepta (hasta unos 900 KB) el CSV en castellano o en inglés, con coma, punto y coma o tabulador, con BOM, con las líneas de título que
// Google pone encima de la cabecera y con segmento opcional por fecha y por campaña. Los nombres exactos de las columnas
// en castellano salen de varias versiones de la interfaz: verificar con una descarga real (sin verificar).
//
// Cifras: «45,23 %», «45.23%», «0,45», «< 10 %», «> 90 %» y «--» (sin dato, nunca 0). Todo se guarda en fracción (0-1).
// Google solo enseña a los competidores por encima de un umbral: el informe no es la lista completa.

import { parseEsNumber } from '@/lib/ads/es-number';

export type AuctionLocale = 'es' | 'en';
export type AuctionMetric = 'impressionShare' | 'overlapRate' | 'positionAboveRate' | 'topOfPageRate' | 'absTopOfPageRate' | 'outrankingShare';
export const AUCTION_METRICS: AuctionMetric[] = ['impressionShare', 'overlapRate', 'positionAboveRate', 'topOfPageRate', 'absTopOfPageRate', 'outrankingShare'];

export const AUCTION_METRIC_LABELS: Record<AuctionMetric, string> = {
  impressionShare: 'Cuota de impresiones',
  overlapRate: 'Coincidencia',
  positionAboveRate: 'Por encima de ti',
  topOfPageRate: 'Parte superior',
  absTopOfPageRate: 'Primera posición',
  outrankingShare: 'Les superas'
};

/** Una cifra del informe. `bound`: «< 10 %» (lt) o «> 90 %» (gt); `value` es entonces el límite, no la cifra exacta. */
export type AuctionCell = { value: number | null; bound: 'lt' | 'gt' | null };
export type AuctionRow = { domain: string; isSelf: boolean; period: string | null; campaign: string | null; metrics: Record<AuctionMetric, AuctionCell> };

export type AuctionParse =
  | { ok: true; locale: AuctionLocale; rows: AuctionRow[]; columns: AuctionMetric[]; periods: string[]; campaigns: string[]; warnings: string[] }
  | { ok: false; error: string };

// 900.000 caracteres: por debajo del límite de 1 MB del cuerpo de una acción de Next (no está ampliado en next.config).
export const AUCTION_LIMITS = { maxChars: 900_000, maxRows: 5000, maxDomains: 300, maxPeriods: 60, maxCampaigns: 100 } as const;

/** Umbrales de las señales (fracciones o puntos porcentuales en fracción). Editables aquí; criterio, no regla de Google. */
export const AUCTION_RULES = {
  newOverlapMin: 0.1, // un competidor nuevo cuenta si coincide al menos en el 10 % de las subastas
  growPp: 0.1, // crece si su cuota sube 10 puntos o más entre el primer y el último periodo
  abovePositionMin: 0.5, // «te supera» si queda por encima en la mitad o más…
  aboveOverlapMin: 0.2, // …de las subastas en las que coincidís (al menos el 20 %)
  brandOverlapMin: 0.1, // en marca, coincidir en el 10 % ya es pujar por la marca
  selfDropPp: 0.1 // tu cuota baja 10 puntos o más
} as const;

// --- Cabeceras ----------------------------------------------------------------------------------------------------------

/** minúsculas, sin acentos, solo letras y números separados por un espacio. */
export function normalizeHeader(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type ColumnKey = AuctionMetric | 'domain' | 'period' | 'campaign';
const ALIASES: { key: ColumnKey; locale: AuctionLocale; names: string[] }[] = [
  { key: 'domain', locale: 'en', names: ['display url domain', 'domain'] },
  { key: 'domain', locale: 'es', names: ['dominio de la url visible', 'dominio de url visible', 'dominio de la url de visualizacion', 'dominio de url de visualizacion', 'dominio de la url mostrada', 'dominio'] },
  { key: 'absTopOfPageRate', locale: 'en', names: ['abs top of page rate', 'absolute top of page rate', 'abs top of page'] },
  {
    key: 'absTopOfPageRate',
    locale: 'es',
    names: ['porcentaje de parte superior absoluta de la pagina', 'tasa de parte superior absoluta de la pagina', 'porcentaje de impresiones en la parte superior absoluta de la pagina', 'porcentaje de la parte superior absoluta de la pagina']
  },
  { key: 'topOfPageRate', locale: 'en', names: ['top of page rate', 'top of page'] },
  { key: 'topOfPageRate', locale: 'es', names: ['porcentaje de parte superior de la pagina', 'tasa de parte superior de la pagina', 'porcentaje de impresiones en la parte superior de la pagina', 'porcentaje de la parte superior de la pagina'] },
  { key: 'impressionShare', locale: 'en', names: ['impression share', 'impr share'] },
  { key: 'impressionShare', locale: 'es', names: ['cuota de impresiones', 'porcentaje de impresiones'] },
  { key: 'overlapRate', locale: 'en', names: ['overlap rate'] },
  { key: 'overlapRate', locale: 'es', names: ['porcentaje de coincidencia', 'tasa de coincidencia', 'porcentaje de superposicion', 'tasa de superposicion'] },
  { key: 'positionAboveRate', locale: 'en', names: ['position above rate'] },
  { key: 'positionAboveRate', locale: 'es', names: ['tasa de posicion superior', 'porcentaje de posicion superior', 'porcentaje de posiciones superiores', 'tasa de posiciones superiores'] },
  { key: 'outrankingShare', locale: 'en', names: ['outranking share'] },
  { key: 'outrankingShare', locale: 'es', names: ['cuota de superacion', 'porcentaje de superacion', 'cuota de clasificacion superior'] },
  { key: 'period', locale: 'en', names: ['day', 'week', 'month', 'quarter', 'year', 'date'] },
  { key: 'period', locale: 'es', names: ['dia', 'semana', 'mes', 'trimestre', 'ano', 'fecha'] },
  { key: 'campaign', locale: 'en', names: ['campaign'] },
  { key: 'campaign', locale: 'es', names: ['campana'] }
];

function matchHeader(raw: string): { key: ColumnKey; locale: AuctionLocale } | null {
  const h = normalizeHeader(raw);
  if (!h) return null;
  for (const a of ALIASES) for (const n of a.names) if (h === n || h.startsWith(`${n} `)) return { key: a.key, locale: a.locale };
  return null;
}

const SELF_NAMES = new Set(['you', 'tu', 'usted', 'yo', 'tu dominio', 'su dominio', 'your domain', 'you your domain']);

// --- CSV --------------------------------------------------------------------------------------------------------------

/** Lector de CSV con comillas («""» dentro de un campo entre comillas). */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function detectDelimiter(text: string): string {
  // Se cuenta en las primeras líneas (las de título no llevan separadores; la cabecera sí).
  const sample = text.split(/\r?\n/).slice(0, 12).join('\n');
  const count = (d: string) => sample.split(d).length - 1;
  const options = ['\t', ';', ','].map((d) => ({ d, n: count(d) }));
  options.sort((a, b) => b.n - a.n);
  return options[0].n > 0 ? options[0].d : ',';
}

// --- Cifras y periodos -----------------------------------------------------------------------------------------------

const NO_DATA = new Set(['', '-', '--', '—', '–', 'n/a', 'na', 'n d', 'nd', 'sin datos']);

/** Cifra del informe en fracción. Devuelve null si no se entiende (y el llamante avisa). */
export function parseAuctionPercent(raw: string, locale: AuctionLocale): AuctionCell | null {
  const t = raw.replace(/ /g, ' ').trim();
  if (NO_DATA.has(t.toLowerCase())) return { value: null, bound: null };
  let bound: AuctionCell['bound'] = null;
  let s = t;
  if (/^</.test(s)) {
    bound = 'lt';
    s = s.slice(1);
  } else if (/^>/.test(s)) {
    bound = 'gt';
    s = s.slice(1);
  }
  const hasPct = s.includes('%');
  s = s.replace(/[%\s]/g, '');
  if (!s) return null;
  let n: number | null;
  if (locale === 'en') n = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^-?\.\d+$/.test(s) ? Number(s.replace(/,/g, '')) : null;
  else n = parseEsNumber(s);
  if (n === null || !Number.isFinite(n) || n < 0) return null;
  const frac = hasPct || n > 1 ? n / 100 : n;
  if (frac > 1.0000001) return null;
  return { value: Math.round(Math.min(1, frac) * 1e6) / 1e6, bound };
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12, ene: 1, abr: 4, ago: 8, dic: 12 };
const iso = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
};

/** Periodo en ISO si se entiende («2026-12-01», «01/12/2026» en castellano, «12/1/2026» en inglés, «Dec 1, 2026», «1 dic 2026»). */
export function parseAuctionPeriod(raw: string, locale: AuctionLocale): string | null {
  const t = raw.trim().replace(/^(week of|semana del?|semana de)\s+/i, '');
  if (!t) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(t);
  if (m) return locale === 'en' ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(t);
  if (m && MONTHS[m[1].toLowerCase()]) return iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  m = /^(\d{1,2})\s+(?:de\s+)?([a-z]{3})[a-z]*\.?\s+(?:de\s+)?(\d{4})$/i.exec(t.normalize('NFD').replace(/[̀-ͯ]/g, ''));
  if (m && MONTHS[m[2].toLowerCase()]) return iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  return null;
}

/** Dominio limpio («https://www.Ejemplo.es/x» → «ejemplo.es»). null si no parece un dominio. */
export function cleanDomain(raw: string): string | null {
  const d = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(d) && d.length <= 253 ? d : null;
}

const cleanText = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// --- Importador ------------------------------------------------------------------------------------------------------

export function parseAuctionCsv(input: string): AuctionParse {
  if (typeof input !== 'string' || !input.trim()) return { ok: false, error: 'El archivo está vacío.' };
  if (input.length > AUCTION_LIMITS.maxChars) return { ok: false, error: 'El archivo es demasiado grande (máximo unos 900 KB). Descarga un periodo más corto o menos segmentos.' };
  const warnings: string[] = [];
  let text = input.replace(/^﻿/, '');
  if (text.includes('\u0000')) {
    // UTF-16 leído como UTF-8 (la descarga «CSV» de Google a veces lo es): se quitan los nulos.
    text = text.replace(/\u0000/g, '').replace(/^﻿|^￾|^ÿþ|^þÿ/, '');
    warnings.push('El archivo venía en UTF-16; se ha leído quitando los caracteres nulos.');
  }
  const delimiter = detectDelimiter(text);
  const table = parseDelimited(text, delimiter);
  const headerIdx = table.findIndex((r, i) => i < 30 && r.some((c) => matchHeader(c)?.key === 'domain'));
  if (headerIdx === -1) return { ok: false, error: 'No encuentro la columna del dominio. ¿Es el informe de «Estadísticas de subastas»?' };

  const header = table[headerIdx];
  const cols = new Map<ColumnKey, number>();
  const votes = { es: 0, en: 0 };
  header.forEach((h, i) => {
    const m = matchHeader(h);
    if (!m || cols.has(m.key)) return;
    cols.set(m.key, i);
    votes[m.locale]++;
  });
  const columns = AUCTION_METRICS.filter((k) => cols.has(k));
  if (!columns.length) return { ok: false, error: 'No encuentro ninguna cifra del informe (cuota de impresiones, coincidencia…).' };
  // Desempate por el estilo de las cifras: «45,2 %» es castellano.
  let locale: AuctionLocale = votes.es > votes.en ? 'es' : 'en';
  if (votes.es === votes.en) {
    const firstMetric = cols.get(columns[0])!;
    const sample = table.slice(headerIdx + 1, headerIdx + 6).map((r) => r[firstMetric] ?? '');
    locale = sample.some((s) => /\d,\d/.test(s)) ? 'es' : 'en';
  }
  const missing = AUCTION_METRICS.filter((k) => !cols.has(k));
  if (missing.length) warnings.push(`Faltan columnas: ${missing.map((k) => AUCTION_METRIC_LABELS[k]).join(', ')}.`);

  const dataRows = table.slice(headerIdx + 1).filter((r) => r.some((c) => c.trim() !== ''));
  if (dataRows.length > AUCTION_LIMITS.maxRows) return { ok: false, error: `Demasiadas filas (${dataRows.length}; máximo ${AUCTION_LIMITS.maxRows}). Descarga menos segmentos.` };

  const rows: AuctionRow[] = [];
  const seen = new Set<string>();
  const periodsSeen: string[] = [];
  const campaignsSeen: string[] = [];
  let badCells = 0;
  let badDomains = 0;
  let unparsedPeriods = 0;
  let duplicates = 0;
  for (const r of dataRows) {
    const rawDomain = (r[cols.get('domain')!] ?? '').trim();
    if (!rawDomain) continue;
    const norm = normalizeHeader(rawDomain);
    // Filas de total o de pie («Total», «Totales») que algunas descargas añaden: no son competidores.
    if (/^total/.test(norm)) continue;
    const isSelf = SELF_NAMES.has(norm);
    const domain = isSelf ? 'tu cuenta' : cleanDomain(rawDomain);
    if (!domain) {
      badDomains++;
      continue;
    }
    let period: string | null = null;
    if (cols.has('period')) {
      const rawPeriod = cleanText(r[cols.get('period')!] ?? '', 40);
      period = rawPeriod ? (parseAuctionPeriod(rawPeriod, locale) ?? rawPeriod) : null;
      if (rawPeriod && period === rawPeriod) unparsedPeriods++;
    }
    const campaign = cols.has('campaign') ? cleanText(r[cols.get('campaign')!] ?? '', 120) || null : null;
    const key = `${domain}|${period ?? ''}|${campaign ?? ''}`;
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    const metrics = {} as Record<AuctionMetric, AuctionCell>;
    for (const k of AUCTION_METRICS) {
      if (!cols.has(k)) {
        metrics[k] = { value: null, bound: null };
        continue;
      }
      const cell = parseAuctionPercent(r[cols.get(k)!] ?? '', locale);
      if (cell === null) badCells++;
      metrics[k] = cell ?? { value: null, bound: null };
    }
    if (period !== null && !periodsSeen.includes(period)) periodsSeen.push(period);
    if (campaign !== null && !campaignsSeen.includes(campaign)) campaignsSeen.push(campaign);
    rows.push({ domain, isSelf, period, campaign, metrics });
  }
  if (!rows.length) return { ok: false, error: 'El informe no tiene filas con dominio.' };
  const domains = new Set(rows.map((r) => r.domain));
  if (domains.size > AUCTION_LIMITS.maxDomains) return { ok: false, error: `Demasiados dominios (${domains.size}; máximo ${AUCTION_LIMITS.maxDomains}).` };
  if (periodsSeen.length > AUCTION_LIMITS.maxPeriods) return { ok: false, error: `Demasiados periodos (${periodsSeen.length}; máximo ${AUCTION_LIMITS.maxPeriods}). Usa semanas o meses.` };
  if (campaignsSeen.length > AUCTION_LIMITS.maxCampaigns) return { ok: false, error: `Demasiadas campañas (${campaignsSeen.length}; máximo ${AUCTION_LIMITS.maxCampaigns}).` };
  if (badCells) warnings.push(`${badCells} cifra(s) no se entendieron y quedan «sin dato».`);
  if (badDomains) warnings.push(`${badDomains} fila(s) sin un dominio válido se han saltado.`);
  if (duplicates) warnings.push(`${duplicates} fila(s) repetidas se han saltado.`);
  if (unparsedPeriods) warnings.push('Algún periodo no es una fecha reconocible: se ordena tal como venía.');
  if (!rows.some((r) => r.isSelf)) warnings.push('No aparece tu fila («Tú» / «You»): no se puede comparar tu cuota.');
  const allIso = periodsSeen.every((p) => /^\d{4}-\d{2}-\d{2}$/.test(p));
  const periods = allIso ? [...periodsSeen].sort() : periodsSeen;
  return { ok: true, locale, rows, columns, periods, campaigns: campaignsSeen, warnings };
}

// --- Análisis --------------------------------------------------------------------------------------------------------

export type AuctionScope = 'general' | 'marca';
export type CompetitorSummary = {
  domain: string;
  metrics: Record<AuctionMetric, AuctionCell>;
  /** Cambio de la cuota de impresiones entre el primer y el último periodo (fracción). null sin dos periodos exactos. */
  shareChange: number | null;
  isNew: boolean;
  periodsSeen: number;
};
export type AuctionSignalKey = 'competidor_nuevo' | 'competidor_crece' | 'te_supera' | 'pujan_marca' | 'cuota_propia_baja' | 'datos_parciales';
export type AuctionSignal = { key: AuctionSignalKey; level: 'alto' | 'medio' | 'info'; domain: string | null; text: string; technique: 'T19' | 'T25' | 'T17' };
export type AuctionAnalysis = {
  scope: AuctionScope;
  campaign: string | null;
  latestPeriod: string | null;
  periods: string[];
  self: { metrics: Record<AuctionMetric, AuctionCell>; shareChange: number | null } | null;
  competitors: CompetitorSummary[];
  signals: AuctionSignal[];
  comparedWith: 'periodos' | 'importacion_anterior' | null;
  notes: string[];
};

const pct = (v: number) => `${Math.round(v * 100)} %`;
const pp = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)} puntos`;
const exact = (c: AuctionCell | undefined): number | null => (c && c.bound === null && c.value !== null ? c.value : null);

/** Media simple de las celdas de varias filas (entre campañas no hay impresiones para ponderar). */
function meanCells(rows: AuctionRow[]): Record<AuctionMetric, AuctionCell> {
  const out = {} as Record<AuctionMetric, AuctionCell>;
  for (const k of AUCTION_METRICS) {
    const cells = rows.map((r) => r.metrics[k]).filter((c) => c.value !== null);
    if (!cells.length) out[k] = { value: null, bound: null };
    else if (cells.length === 1) out[k] = { ...cells[0] };
    else {
      const allLt = cells.every((c) => c.bound === 'lt');
      const allGt = cells.every((c) => c.bound === 'gt');
      const v = cells.reduce((s, c) => s + (c.value as number), 0) / cells.length;
      out[k] = { value: Math.round(v * 1e6) / 1e6, bound: allLt ? 'lt' : allGt ? 'gt' : null };
    }
  }
  return out;
}

/**
 * Lectura del informe: por competidor (último periodo si hay fechas), tendencia de la cuota y señales cortas. Si no hay
 * periodos, compara con la importación anterior del mismo ámbito cuando se pasa.
 */
export function analyzeAuctions(rows: AuctionRow[], opts: { scope?: AuctionScope; campaign?: string | null; periods?: string[]; previous?: AuctionRow[] | null } = {}): AuctionAnalysis {
  const scope = opts.scope ?? 'general';
  const campaign = opts.campaign ?? null;
  const notes: string[] = [];
  const pick = (rs: AuctionRow[]) => (campaign ? rs.filter((r) => r.campaign === campaign) : rs);
  const sel = pick(rows);
  const periods = opts.periods?.length ? opts.periods.filter((p) => sel.some((r) => r.period === p)) : [...new Set(sel.map((r) => r.period).filter((p): p is string => p !== null))];
  const latest = periods.length ? periods[periods.length - 1] : null;
  const first = periods.length > 1 ? periods[0] : null;
  if (!campaign && new Set(sel.map((r) => r.campaign).filter(Boolean)).size > 1) notes.push('Varias campañas juntas: media simple entre campañas (Google no da las impresiones para ponderar).');

  const byDomain = new Map<string, AuctionRow[]>();
  for (const r of sel) byDomain.set(r.domain, [...(byDomain.get(r.domain) ?? []), r]);
  const inPeriod = (rs: AuctionRow[], p: string | null) => (p === null ? rs : rs.filter((r) => r.period === p));

  const prevByDomain = new Map<string, AuctionRow[]>();
  const usePrevious = !first && opts.previous && opts.previous.length > 0;
  if (usePrevious) for (const r of pick(opts.previous!)) prevByDomain.set(r.domain, [...(prevByDomain.get(r.domain) ?? []), r]);

  const summarize = (domain: string, rs: AuctionRow[]) => {
    const current = inPeriod(rs, latest);
    const metrics = meanCells(current.length ? current : rs);
    let shareChange: number | null = null;
    let isNew = false;
    if (first) {
      const a = exact(meanCells(inPeriod(rs, first)).impressionShare);
      const b = exact(metrics.impressionShare);
      if (a !== null && b !== null && inPeriod(rs, first).length) shareChange = Math.round((b - a) * 1e6) / 1e6;
      const earlier = rs.filter((r) => r.period !== latest);
      isNew = current.length > 0 && earlier.length === 0;
    } else if (usePrevious) {
      const prev = prevByDomain.get(domain);
      if (!prev) isNew = true;
      else {
        const a = exact(meanCells(prev).impressionShare);
        const b = exact(metrics.impressionShare);
        if (a !== null && b !== null) shareChange = Math.round((b - a) * 1e6) / 1e6;
      }
    }
    return { metrics, shareChange, isNew, periodsSeen: new Set(rs.map((r) => r.period)).size, current: current.length > 0 };
  };

  let self: AuctionAnalysis['self'] = null;
  const competitors: CompetitorSummary[] = [];
  for (const [domain, rs] of byDomain) {
    const s = summarize(domain, rs);
    if (rs[0].isSelf) self = { metrics: s.metrics, shareChange: s.shareChange };
    else if (s.current || !latest) competitors.push({ domain, metrics: s.metrics, shareChange: s.shareChange, isNew: s.isNew, periodsSeen: s.periodsSeen });
  }
  competitors.sort((a, b) => (b.metrics.overlapRate.value ?? -1) - (a.metrics.overlapRate.value ?? -1) || (b.metrics.impressionShare.value ?? -1) - (a.metrics.impressionShare.value ?? -1) || a.domain.localeCompare(b.domain));

  const signals: AuctionSignal[] = [];
  for (const c of competitors) {
    const overlap = exact(c.metrics.overlapRate);
    const above = exact(c.metrics.positionAboveRate);
    if (scope === 'marca' && overlap !== null && overlap >= AUCTION_RULES.brandOverlapMin)
      signals.push({ key: 'pujan_marca', level: 'alto', domain: c.domain, text: `${c.domain} aparece en el ${pct(overlap)} de tus subastas de marca: mantener la campaña de marca (T25).`, technique: 'T25' });
    if (c.isNew && (overlap ?? 0) >= AUCTION_RULES.newOverlapMin)
      signals.push({ key: 'competidor_nuevo', level: 'medio', domain: c.domain, text: `Competidor nuevo: ${c.domain} (coincide en el ${pct(overlap!)}).`, technique: 'T19' });
    if (c.shareChange !== null && c.shareChange >= AUCTION_RULES.growPp)
      signals.push({ key: 'competidor_crece', level: 'medio', domain: c.domain, text: `${c.domain} gana cuota (${pp(c.shareChange)}).`, technique: 'T17' });
    if (overlap !== null && above !== null && overlap >= AUCTION_RULES.aboveOverlapMin && above >= AUCTION_RULES.abovePositionMin)
      signals.push({ key: 'te_supera', level: 'medio', domain: c.domain, text: `${c.domain} queda por encima en el ${pct(above)} de las subastas que compartís.`, technique: 'T19' });
  }
  if (self && self.shareChange !== null && self.shareChange <= -AUCTION_RULES.selfDropPp)
    signals.push({ key: 'cuota_propia_baja', level: 'alto', domain: null, text: `Tu cuota baja ${pp(self.shareChange)}. Antes de culpar a la competencia, mira presupuesto y cambios propios (T17, T20).`, technique: 'T17' });
  const partial = competitors.filter((c) => c.metrics.impressionShare.bound === 'lt').length;
  if (partial) signals.push({ key: 'datos_parciales', level: 'info', domain: null, text: `${partial} competidor(es) con cuota «< 10 %»: la cifra exacta no se conoce.`, technique: 'T19' });
  const order = { alto: 0, medio: 1, info: 2 } as const;
  signals.sort((a, b) => order[a.level] - order[b.level]);
  notes.push('Google solo enseña a los competidores por encima de un umbral: no es la lista completa.');
  return { scope, campaign, latestPeriod: latest, periods, self, competitors, signals, comparedWith: first ? 'periodos' : usePrevious ? 'importacion_anterior' : null, notes };
}
