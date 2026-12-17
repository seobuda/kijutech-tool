// Módulo Google Ads · oportunidades del CRM (ADS-17-OPORT): alternativa sin conexión, un CSV ANONIMIZADO exportado del
// CRM. Regla PURA (sin base de datos ni red); el texto se lee en memoria y no se guarda. Se prueba en
// tests/ads-opportunities.test.ts.
//
// Columnas (cabecera en castellano o inglés; separador «,» o «;»):
//   ref (obligatoria, opaca) · alta (obligatoria) · etapa · estado · fecha_etapa · fecha_estado · envio · valor · embudo
// Privacidad: si una columna no reconocida parece de datos personales (nombre, correo, teléfono…), el archivo se rechaza
// entero; si una celda parece un correo o un teléfono, se rechaza esa fila. Nunca se repite el valor en el mensaje.
// Fechas: ISO (2026-03-04) siempre; con barras (04/03/2026) solo si el orden día/mes se deduce del propio archivo o se
// indica, nunca se adivina. Año con dos cifras: rechazado.
import { plausibleDate, type OppRecord } from '@/lib/ads/opportunities/rules';
import type { OppStatus } from '@/lib/ads/opportunities/contract';

export const CSV_MAX_BYTES = 5_000_000;
export const CSV_MAX_ROWS = 20_000;

export type DateOrder = 'dmy' | 'mdy';
export type CsvResult =
  | { ok: true; records: OppRecord[]; stageLabels: Record<string, string>; rejected: { line: number; reason: string }[]; warnings: string[]; dateOrder: DateOrder | null }
  | { ok: false; error: string };

type Field = 'ref' | 'alta' | 'etapa' | 'estado' | 'fecha_etapa' | 'fecha_estado' | 'envio' | 'valor' | 'embudo';

const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

const ALIASES: Record<string, Field> = {
  ref: 'ref', referencia: 'ref', id: 'ref', opportunity_id: 'ref', id_oportunidad: 'ref',
  alta: 'alta', creado: 'alta', creada: 'alta', fecha_alta: 'alta', created: 'alta', created_at: 'alta', fecha_creacion: 'alta',
  etapa: 'etapa', stage: 'etapa', etapa_actual: 'etapa', pipeline_stage: 'etapa',
  estado: 'estado', status: 'estado',
  fecha_etapa: 'fecha_etapa', stage_changed_at: 'fecha_etapa', last_stage_change_at: 'fecha_etapa',
  fecha_estado: 'fecha_estado', status_changed_at: 'fecha_estado', last_status_change_at: 'fecha_estado', fecha_ganada: 'fecha_estado', won_at: 'fecha_estado',
  envio: 'envio', submission: 'envio', submission_id: 'envio', id_envio: 'envio',
  valor: 'valor', value: 'valor', monetary_value: 'valor', importe: 'valor',
  embudo: 'embudo', pipeline: 'embudo', pipeline_id: 'embudo'
};

const PII_TOKENS = new Set(['email', 'mail', 'correo', 'telefono', 'phone', 'movil', 'mobile', 'nombre', 'name', 'apellido', 'apellidos', 'contacto', 'contact', 'direccion', 'address', 'dni', 'nif', 'ip', 'whatsapp', 'tel']);
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// Teléfono dentro de un texto libre (etapa, embudo): 9 cifras o más con separadores habituales.
const PHONE_IN_TEXT = /(?:\+\d{1,3}[\s.-]?)?\b\d{2,3}(?:[\s.-]?\d{2,3}){2,4}\b/;
// Una referencia que es entera un número de 9 a 15 cifras (o empieza por «+») puede ser un teléfono: se rechaza por prudencia.
const PHONE_CELL = /^\+?[\d\s.\-()]{9,22}$/;
const digits = (v: string) => (v.match(/\d/g) ?? []).length;

const STATUS: Record<string, OppStatus> = {
  open: 'abierta', abierta: 'abierta', abierto: 'abierta',
  won: 'ganada', ganada: 'ganada', ganado: 'ganada', venta: 'ganada',
  lost: 'perdida', perdida: 'perdida', perdido: 'perdida',
  abandoned: 'abandonada', abandonada: 'abandonada', abandonado: 'abandonada'
};

/** Separa una línea CSV respetando comillas dobles (y «""» como comilla escapada). */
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

/** Divide el texto en registros: un salto de línea dentro de comillas no corta el registro. */
function records(text: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let cur = '';
  let q = false;
  let line = 1;
  let start = 1;
  for (const ch of text) {
    if (ch === '"') q = !q;
    if ((ch === '\n' || ch === '\r') && !q) {
      if (ch === '\n') {
        if (cur.trim()) out.push({ line: start, text: cur });
        cur = '';
        line++;
        start = line;
      }
      continue;
    }
    if (ch === '\n') line++;
    cur += ch;
  }
  if (cur.trim()) out.push({ line: start, text: cur });
  return out;
}

const SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const ISO = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Orden día/mes que se deduce de las fechas con barras del archivo: 'dmy', 'mdy', 'ambiguo' o 'contradictorio'. */
export function inferDateOrder(values: string[]): DateOrder | 'ambiguo' | 'contradictorio' | 'ninguna' {
  let dmy = false;
  let mdy = false;
  let any = false;
  for (const v of values) {
    const m = SLASH.exec(v.trim());
    if (!m) continue;
    any = true;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b <= 12) dmy = true;
    if (b > 12 && a <= 12) mdy = true;
  }
  if (!any) return 'ninguna';
  if (dmy && mdy) return 'contradictorio';
  return dmy ? 'dmy' : mdy ? 'mdy' : 'ambiguo';
}

/** Lee una fecha; las horas sin zona se leen como UTC y una fecha sin hora, a mediodía UTC (no cambia de día). */
export function parseCsvDate(v: string, order: DateOrder | null, now: Date): Date | null | 'ambigua' {
  const s = v.trim();
  if (!s) return null;
  if (ISO.test(s)) {
    // 2026-02-31 no existe (algunos motores lo pasan al 3 de marzo): se comprueba el día antes de leerla.
    const [y, mo, d] = s.slice(0, 10).split('-').map(Number);
    const check = new Date(Date.UTC(y, mo - 1, d));
    if (mo < 1 || mo > 12 || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
    const withZone = s.length === 10 ? `${s}T12:00:00Z` : /Z|[+-]\d{2}:?\d{2}$/.test(s) ? s.replace(' ', 'T') : `${s.replace(' ', 'T')}Z`;
    return plausibleDate(withZone, now);
  }
  const m = SLASH.exec(s);
  if (!m) return null;
  if (m[3].length !== 4) return null;
  if (!order) return 'ambigua';
  const [a, b, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [day, month] = order === 'dmy' ? [a, b] : [b, a];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const hasTime = m[4] !== undefined;
  const d = new Date(Date.UTC(y, month - 1, day, hasTime ? Number(m[4]) : 12, hasTime ? Number(m[5]) : 0, hasTime && m[6] ? Number(m[6]) : 0));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null; // 31/02 no existe
  return plausibleDate(d, now);
}

/** Importe: «1.234,56», «1234.56» o «1234». Negativo o ilegible → null. */
export function parseAmount(v: string): number | null {
  let s = v.trim().replace(/[€$\s]/g, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** ¿Parece un correo o un teléfono? `free`: texto libre (busca dentro); si no, la celda entera es el identificador. */
export function looksPersonal(v: string, free: boolean): boolean {
  const s = v.trim();
  if (!s) return false;
  if (EMAIL_RE.test(s)) return true;
  if (free) return PHONE_IN_TEXT.test(s) && digits(s) >= 9;
  return PHONE_CELL.test(s) && digits(s) >= 9 && digits(s) <= 15;
}

export function parseOpportunityCsv(text: string, opts: { now: Date; dateOrder?: DateOrder | null }): CsvResult {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'El archivo está vacío.' };
  if (text.length > CSV_MAX_BYTES) return { ok: false, error: 'El archivo es demasiado grande (máximo 5 MB).' };
  const lines = records(text.replace(/^﻿/, ''));
  if (lines.length < 2) return { ok: false, error: 'El archivo no tiene filas de datos.' };
  if (lines.length - 1 > CSV_MAX_ROWS) return { ok: false, error: `Demasiadas filas (máximo ${CSV_MAX_ROWS}).` };
  const head = lines[0].text;
  const sep = (head.match(/;/g) ?? []).length > (head.match(/,/g) ?? []).length ? ';' : ',';
  const headers = splitCsvLine(head, sep).map(norm);
  const col = new Map<Field, number>();
  const ignored: string[] = [];
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i];
    const f = ALIASES[h];
    if (f) {
      if (col.has(f)) return { ok: false, error: `La columna «${f}» está repetida.` };
      col.set(f, i);
      continue;
    }
    if (PII_TOKENS.has(h) || h.split('_').some((t) => PII_TOKENS.has(t))) return { ok: false, error: `La columna ${i + 1} parece de datos personales: quítala del archivo antes de subirlo.` };
    ignored.push(h || `columna ${i + 1}`);
  }
  if (!col.has('ref') || !col.has('alta')) return { ok: false, error: 'Faltan columnas obligatorias: «ref» y «alta».' };
  const rows = lines.slice(1).map((l) => ({ line: l.line, cells: splitCsvLine(l.text, sep) }));
  const get = (cells: string[], f: Field) => (col.has(f) ? (cells[col.get(f)!] ?? '') : '');
  // Orden de las fechas con barras: del propio archivo; lo indicado por quien sube solo vale si no lo contradice.
  const dateValues = rows.flatMap((r) => (['alta', 'fecha_etapa', 'fecha_estado'] as Field[]).map((f) => get(r.cells, f)));
  const inferred = inferDateOrder(dateValues);
  if (inferred === 'contradictorio') return { ok: false, error: 'Las fechas mezclan día/mes y mes/día: exporta el archivo con fechas ISO (AAAA-MM-DD).' };
  let order: DateOrder | null = null;
  if (inferred === 'dmy' || inferred === 'mdy') {
    if (opts.dateOrder && opts.dateOrder !== inferred) return { ok: false, error: 'El orden de fechas indicado no coincide con las fechas del archivo.' };
    order = inferred;
  } else if (inferred === 'ambiguo') {
    if (!opts.dateOrder) return { ok: false, error: 'No se puede saber si las fechas son día/mes o mes/día: indica el orden o usa fechas ISO (AAAA-MM-DD).' };
    order = opts.dateOrder;
  }
  const out: OppRecord[] = [];
  const rejected: { line: number; reason: string }[] = [];
  const stageLabels: Record<string, string> = {};
  const seen = new Set<string>();
  let invalidOptionalDates = 0;
  for (const { line, cells } of rows) {
    const idCells = (['ref', 'envio'] as Field[]).map((f) => get(cells, f));
    const freeCells = (['etapa', 'estado', 'embudo'] as Field[]).map((f) => get(cells, f));
    const known = new Set(col.values());
    if (idCells.some((c) => looksPersonal(c, false)) || freeCells.some((c) => looksPersonal(c, true)) || cells.some((c, i) => !known.has(i) && EMAIL_RE.test(c))) {
      rejected.push({ line, reason: 'Parece llevar un correo o un teléfono: fila descartada.' });
      continue;
    }
    const ref = get(cells, 'ref').slice(0, 100);
    if (!ref) {
      rejected.push({ line, reason: 'Sin referencia.' });
      continue;
    }
    if (seen.has(ref)) {
      rejected.push({ line, reason: 'Referencia repetida: se usa la primera.' });
      continue;
    }
    const parsedCreated = parseCsvDate(get(cells, 'alta'), order, opts.now);
    if (!(parsedCreated instanceof Date)) {
      rejected.push({ line, reason: 'Fecha de alta vacía, ilegible o fuera de rango.' });
      continue;
    }
    const created: Date = parsedCreated;
    const rawStatus = norm(get(cells, 'estado'));
    const status: OppStatus | undefined = rawStatus ? STATUS[rawStatus] : 'abierta';
    if (!status) {
      rejected.push({ line, reason: 'Estado desconocido (abierta, ganada, perdida o abandonada).' });
      continue;
    }
    const optDate = (f: Field): Date | null => {
      const raw = get(cells, f);
      if (!raw) return null;
      const d = parseCsvDate(raw, order, opts.now);
      if (!(d instanceof Date) || d.getTime() < created.getTime() - 60_000) {
        invalidOptionalDates++;
        return null;
      }
      return d;
    };
    const stageText = get(cells, 'etapa').slice(0, 80);
    const stageId = stageText ? norm(stageText).slice(0, 100) || null : null;
    if (stageId && !stageLabels[stageId]) stageLabels[stageId] = stageText;
    const rawValue = get(cells, 'valor');
    const value = rawValue ? parseAmount(rawValue) : null;
    seen.add(ref);
    out.push({
      key: ref,
      contactKey: null,
      pipelineId: get(cells, 'embudo').slice(0, 100) || null,
      stageId,
      stageLabel: stageText || null,
      status,
      createdAt: created,
      stageEnteredAt: optDate('fecha_etapa'),
      statusChangedAt: optDate('fecha_estado'),
      submissionRef: get(cells, 'envio').slice(0, 100) || null,
      value
    });
  }
  const warnings: string[] = [];
  if (ignored.length) warnings.push(`Columnas ignoradas: ${ignored.slice(0, 10).join(', ')}.`);
  if (invalidOptionalDates) warnings.push(`${invalidOptionalDates} fecha(s) de etapa o de estado no eran fiables y se han dejado sin fecha.`);
  if (!col.has('fecha_estado')) warnings.push('Sin «fecha_estado»: las ventas no tendrán fecha exacta.');
  return { ok: true, records: out, stageLabels, rejected: rejected.slice(0, 200), warnings, dateOrder: order };
}
