// Google Ads · Datos → Por horas: conversiones separadas en llamadas y formularios (ADS-17-DATOS18, T12/T13). Puro: sin base
// de datos ni red; corre en el navegador.
//
// Por qué un CSV y no la API: la herramienta no guarda hora × acción de conversión (`ads_hourly_campaign` trae las
// conversiones juntas y `ads_daily_conversion` va por día, sin hora). Una lectura GAQL nueva en cada visita gastaría cupo
// y necesita una consulta registrada fuera de esta carpeta. La alternativa: la gestora descarga de Google Ads el informe
// «Hora del día × Acción de conversión» y lo abre aquí. El archivo se lee EN MEMORIA, en su navegador: no se sube ni se
// guarda, y no sale de la pestaña.
//
// Coste: con el segmento de acción de conversión Google no da coste ni clics (no tienen sentido por acción).
// Aquí NO se reparte el coste entre acciones: solo se cuentan conversiones por franja (el coste está en la matriz).

export type ConvKind = 'llamada' | 'formulario' | 'otra';
export const CONV_KINDS: ConvKind[] = ['llamada', 'formulario', 'otra'];
export const CONV_KIND_LABEL: Record<ConvKind, string> = { llamada: 'Llamadas', formulario: 'Formularios', otra: 'Otras' };

const CALL_TYPES = new Set(['AD_CALL', 'CLICK_TO_CALL', 'WEBSITE_CALL', 'STORE_CALL', 'UPLOAD_CALLS', 'GOOGLE_HOSTED_CALL', 'CALL_FROM_ADS']);
const FORM_TYPES = new Set(['GOOGLE_ADS_LEAD_FORM', 'LEAD_FORM_SUBMIT']);
const CALL_CATEGORIES = new Set(['PHONE_CALL_LEAD']);
const FORM_CATEGORIES = new Set(['SUBMIT_LEAD_FORM', 'CONTACT', 'REQUEST_QUOTE', 'BOOK_APPOINTMENT', 'QUALIFIED_LEAD', 'CONVERTED_LEAD', 'IMPORTED_LEAD', 'SIGNUP']);
const CALL_WORDS = /llamad|\bcall|tel[eé]fono|phone|\btlf\b|whatsapp-call/i;
const FORM_WORDS = /formulario|\bform|contacto|contact|\blead|solicitud|presupuesto|quote|cita|reserva|booking|submit/i;

/** Llamada, formulario u otra: primero por tipo y categoría de la acción (lo que dice Google); sin ellos, por el nombre. */
export function classifyAction(a: { name?: string | null; type?: string | null; category?: string | null }): ConvKind {
  const type = (a.type ?? '').toUpperCase();
  const cat = (a.category ?? '').toUpperCase();
  if (CALL_TYPES.has(type) || CALL_CATEGORIES.has(cat)) return 'llamada';
  if (FORM_TYPES.has(type) || FORM_CATEGORIES.has(cat)) return 'formulario';
  const name = a.name ?? '';
  if (CALL_WORDS.test(name)) return 'llamada';
  if (FORM_WORDS.test(name)) return 'formulario';
  return 'otra';
}

/** Clave para casar el nombre del CSV con el de la acción guardada (sin mayúsculas, acentos ni espacios dobles). */
export const actionKey = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

// --- Lectura del CSV ---------------------------------------------------------------------------------------------------

export type HourActionRow = { hour: number; action: string; conversions: number; day: string | null; weekday: number | null; campaign: string | null };
export type CsvProblem = 'vacio' | 'sin_cabecera' | 'demasiado_grande' | 'sin_filas';
export type ParsedHourCsv =
  | { ok: true; rows: HourActionRow[]; skipped: number; metric: 'conversiones' | 'todas'; hasDay: boolean; hasCampaign: boolean; truncated: boolean }
  | { ok: false; problem: CsvProblem; missing?: string[] };

/** Límites del archivo (en memoria del navegador). */
export const CSV_MAX_BYTES = 8 * 1024 * 1024;
export const CSV_MAX_ROWS = 200_000;

const HEADERS = {
  hour: ['hora del dia', 'hora', 'hour of day', 'hour'],
  action: ['accion de conversion', 'conversion action', 'nombre de la accion de conversion', 'conversion action name'],
  conv: ['conversiones', 'conversions', 'conv.'],
  all: ['todas las conversiones', 'all conversions', 'all conv.', 'todas las conv.'],
  day: ['dia', 'fecha', 'day', 'date'],
  weekday: ['dia de la semana', 'day of week'],
  campaign: ['campana', 'campaign']
};

const norm = (s: string) => actionKey(s.replace(/^﻿/, '').replace(/^"|"$/g, ''));

/** Separa una línea CSV con comillas dobles (también "" dentro de un campo). */
export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/** Cifra de un informe de Google Ads en español o en inglés: «1.234,5», «1,234.5», «12», «--» (null). */
export function parseNumber(raw: string): number | null {
  let s = raw.replace(/[\s %€$]/g, '');
  if (!s || s === '--' || s === '-' || s === '—') return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  // Solo comas: «1,234» o «12,345,678» es millar (inglés); «1,5» o «0,333» es decimal (español).
  else if (lastComma > -1) s = /^[1-9]\d{0,2}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  // Solo puntos: «1.234» o «12.345.678» es millar (español); «1.5» es decimal (inglés).
  else if (lastDot > -1 && /^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}

/** «2026-12-01», «1/12/2026» o «01.12.2026» → YYYY-MM-DD (null si no se entiende). */
export function parseDay(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

const WEEKDAYS: Record<string, number> = { domingo: 0, sunday: 0, lunes: 1, monday: 1, martes: 2, tuesday: 2, miercoles: 3, wednesday: 3, jueves: 4, thursday: 4, viernes: 5, friday: 5, sabado: 6, saturday: 6 };

function findCol(header: string[], names: string[]): number {
  return header.findIndex((h) => names.includes(h));
}

/**
 * Lee el informe descargado de Google Ads (CSV con coma, punto y coma o tabulador; las primeras líneas de título se saltan
 * hasta la cabecera). Se queda con hora, acción y conversiones (o «Todas las conversiones» si no hay la otra); el día y la
 * campaña, si vienen. Las filas «Total…» y las que no se entienden se saltan y se cuentan.
 */
export function parseHourActionCsv(text: string): ParsedHourCsv {
  if (!text || !text.trim()) return { ok: false, problem: 'vacio' };
  if (text.length > CSV_MAX_BYTES) return { ok: false, problem: 'demasiado_grande' };
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  let headerAt = -1;
  let sep = ',';
  let header: string[] = [];
  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    for (const s of ['\t', ';', ',']) {
      const h = splitCsvLine(lines[i], s).map(norm);
      if (findCol(h, HEADERS.hour) > -1 && findCol(h, HEADERS.action) > -1) {
        headerAt = i;
        sep = s;
        header = h;
        break;
      }
    }
    if (headerAt > -1) break;
  }
  if (headerAt < 0) {
    const first = splitCsvLine(lines.find((l) => l.trim()) ?? '', lines[0]?.includes('\t') ? '\t' : lines[0]?.includes(';') ? ';' : ',').map(norm);
    const missing = [findCol(first, HEADERS.hour) < 0 ? 'Hora del día' : null, findCol(first, HEADERS.action) < 0 ? 'Acción de conversión' : null].filter((x): x is string => Boolean(x));
    return { ok: false, problem: 'sin_cabecera', missing };
  }
  const iHour = findCol(header, HEADERS.hour);
  const iAction = findCol(header, HEADERS.action);
  const iConv = findCol(header, HEADERS.conv);
  const iAll = findCol(header, HEADERS.all);
  const iMetric = iConv > -1 ? iConv : iAll;
  if (iMetric < 0) return { ok: false, problem: 'sin_cabecera', missing: ['Conversiones'] };
  const iDay = findCol(header, HEADERS.day);
  const iWeek = findCol(header, HEADERS.weekday);
  const iCamp = findCol(header, HEADERS.campaign);
  const rows: HourActionRow[] = [];
  let skipped = 0;
  let truncated = false;
  for (let i = headerAt + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (rows.length >= CSV_MAX_ROWS) {
      truncated = true;
      break;
    }
    const c = splitCsvLine(line, sep);
    if (/^total/i.test(c[0] ?? '') || /^total/i.test(c[iHour] ?? '')) continue;
    const hour = parseNumber(c[iHour] ?? '');
    const action = (c[iAction] ?? '').trim();
    const conv = parseNumber(c[iMetric] ?? '');
    if (hour === null || !Number.isInteger(hour) || hour < 0 || hour > 23 || !action || action === '--' || conv === null || conv < 0) {
      skipped++;
      continue;
    }
    const wk = iWeek > -1 ? WEEKDAYS[norm(c[iWeek] ?? '')] : undefined;
    rows.push({ hour, action: action.slice(0, 200), conversions: conv, day: iDay > -1 ? parseDay(c[iDay] ?? '') : null, weekday: wk ?? null, campaign: iCamp > -1 ? (c[iCamp] ?? '').slice(0, 255) || null : null });
  }
  if (!rows.length) return { ok: false, problem: 'sin_filas' };
  return { ok: true, rows, skipped, metric: iConv > -1 ? 'conversiones' : 'todas', hasDay: iDay > -1, hasCampaign: iCamp > -1, truncated };
}

/** Bytes del archivo → texto: UTF-16 (la «exportación para Excel» de Google Ads, con BOM) o UTF-8. */
export function decodeCsvBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  return new TextDecoder('utf-8').decode(bytes);
}

// --- Franjas ------------------------------------------------------------------------------------------------------------

export type BandSize = 1 | 3;
export type HourActionBand = { from: number; to: number; byKind: Record<ConvKind, number>; total: number };
export type HourActionTable = {
  bands: HourActionBand[];
  totals: Record<ConvKind, number> & { total: number };
  actions: { name: string; kind: ConvKind; conversions: number; known: boolean }[];
  /** Filas que se quedaron fuera por el filtro de campaña o de fechas. */
  outOfScope: number;
  days: { first: string | null; last: string | null; distinct: number };
};

const zeroKinds = (): Record<ConvKind, number> => ({ llamada: 0, formulario: 0, otra: 0 });

/**
 * Agrupa las conversiones por franja (1 o 3 horas) y tipo. `known` casa el nombre con las acciones guardadas de la cuenta
 * (y su tipo); si no, se clasifica por el nombre. Filtros opcionales: campaña (nombre exacto) y fechas (si el CSV trae día).
 */
export function buildHourActionTable(rows: HourActionRow[], o: { band?: BandSize; known?: { name: string; kind: ConvKind }[]; campaign?: string | null; from?: string | null; to?: string | null; kinds?: ConvKind[] } = {}): HourActionTable {
  const band = o.band ?? 3;
  const kindOf = new Map((o.known ?? []).map((a) => [actionKey(a.name), a.kind]));
  const bands: HourActionBand[] = Array.from({ length: 24 / band }, (_, i) => ({ from: i * band, to: i * band + band - 1, byKind: zeroKinds(), total: 0 }));
  const totals = { ...zeroKinds(), total: 0 };
  const actions = new Map<string, { name: string; kind: ConvKind; conversions: number; known: boolean }>();
  const daySet = new Set<string>();
  const wantKinds = new Set(o.kinds?.length ? o.kinds : CONV_KINDS);
  const wantCampaign = o.campaign ? actionKey(o.campaign) : null;
  let outOfScope = 0;
  for (const r of rows) {
    if (wantCampaign && r.campaign !== null && actionKey(r.campaign) !== wantCampaign) {
      outOfScope++;
      continue;
    }
    if (r.day && ((o.from && r.day < o.from) || (o.to && r.day > o.to))) {
      outOfScope++;
      continue;
    }
    const k = actionKey(r.action);
    const known = kindOf.has(k);
    const kind = known ? kindOf.get(k)! : classifyAction({ name: r.action });
    const a = actions.get(k) ?? { name: r.action, kind, conversions: 0, known };
    a.conversions += r.conversions;
    actions.set(k, a);
    if (r.day) daySet.add(r.day);
    if (!wantKinds.has(kind)) continue;
    const b = bands[Math.floor(r.hour / band)];
    b.byKind[kind] += r.conversions;
    b.total += r.conversions;
    totals[kind] += r.conversions;
    totals.total += r.conversions;
  }
  const sortedDays = [...daySet].sort();
  return {
    bands,
    totals,
    actions: [...actions.values()].sort((x, y) => y.conversions - x.conversions),
    outOfScope,
    days: { first: sortedDays[0] ?? null, last: sortedDays[sortedDays.length - 1] ?? null, distinct: sortedDays.length }
  };
}

/** Contraste con lo guardado (`ads_daily_conversion` del mismo periodo): cuadra si la diferencia es ≤ 5 % o ≤ 1 conversión. */
export type KindCheck = { kind: ConvKind; csv: number; stored: number | null; matches: boolean | null };
export function compareWithStored(t: HourActionTable, stored: Record<ConvKind, number> | null): KindCheck[] {
  return CONV_KINDS.map((kind) => {
    const csv = t.totals[kind];
    const s = stored ? stored[kind] : null;
    if (s === null) return { kind, csv, stored: null, matches: null };
    const diff = Math.abs(csv - s);
    return { kind, csv, stored: s, matches: diff <= 1 || (s > 0 && diff / s <= 0.05) };
  });
}

export const bandLabel = (b: { from: number; to: number }) => (b.from === b.to ? `${String(b.from).padStart(2, '0')}:00` : `${String(b.from).padStart(2, '0')}–${String(b.to + 1).padStart(2, '0')} h`);

export const HOUR_ACTION_CSV_HEADERS = ['Franja', 'Llamadas', 'Formularios', 'Otras', 'Total'];
export function hourActionCsvRows(t: HourActionTable): (string | number)[][] {
  return [...t.bands.map((b) => [bandLabel(b), b.byKind.llamada, b.byKind.formulario, b.byKind.otra, b.total]), ['Total', t.totals.llamada, t.totals.formulario, t.totals.otra, t.totals.total]];
}

// --- Simulación ---------------------------------------------------------------------------------------------------------

/**
 * Filas sintéticas para una cuenta simulada (nunca para una real): llamadas en horario de oficina y formularios repartidos,
 * también de noche. Deterministas (semilla) para que la pantalla y las pruebas vean siempre lo mismo.
 */
export function syntheticHourActionRows(o: { from: string; days?: number; seed?: number }): HourActionRow[] {
  const days = Math.max(1, Math.min(31, o.days ?? 14));
  let s = (o.seed ?? 17) >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
  const start = Date.parse(`${o.from}T00:00:00Z`);
  const out: HourActionRow[] = [];
  for (let d = 0; d < days; d++) {
    const day = new Date(start + d * 86_400_000).toISOString().slice(0, 10);
    for (let h = 0; h < 24; h++) {
      const office = h >= 9 && h <= 19;
      const call = office ? Math.round(rnd() * 2) : rnd() < 0.05 ? 1 : 0;
      const form = rnd() < (office ? 0.35 : h >= 21 || h <= 1 ? 0.25 : 0.06) ? 1 : 0;
      if (call) out.push({ hour: h, action: 'Llamadas desde anuncios (simulada)', conversions: call, day, weekday: null, campaign: null });
      if (form) out.push({ hour: h, action: 'Formulario de contacto (simulada)', conversions: form, day, weekday: null, campaign: null });
    }
  }
  return out;
}
