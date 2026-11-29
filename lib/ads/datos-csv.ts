// Módulo Google Ads · pestaña «Datos»: CSV de la tabla visible y la cuota en palabras cortas. Sin importaciones ni servidor:
// lo usan los componentes de cliente (botón «Descargar CSV») y las pruebas.
//
// El CSV va con punto y coma y coma decimal (lo que abre bien Excel en español), con BOM para los acentos. «Sin datos» va
// como celda vacía; un 0 de verdad, como 0.

export type CsvValue = string | number | null | undefined;

/** Una cifra con coma decimal y sin separador de millar (para que la hoja la lea como número). */
export function csvNumber(v: number, decimals = 2): string {
  const f = Math.round(v * 10 ** decimals) / 10 ** decimals;
  return String(f).replace('.', ',');
}

export function csvCell(v: CsvValue, decimals = 2): string {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return '';
  if (typeof v === 'number') return csvNumber(v, decimals);
  // Un texto que empieza por = + - @ lo ejecutaría la hoja como fórmula (nombres de campaña): se neutraliza con un apóstrofo.
  const s = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV completo (con BOM). `decimals` por columna (por defecto 2; 4 para proporciones como CTR o cuota). */
export function toCsv(headers: string[], rows: CsvValue[][], decimals: number[] = []): string {
  const lines = [headers.map((h) => csvCell(h)).join(';'), ...rows.map((r) => r.map((v, i) => csvCell(v, decimals[i] ?? 2)).join(';'))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** Cuota agregada en texto corto: «62 %», «más del 90 %», «menos del 10 %» o «—» (Google no la da o no cubre). */
export function shareShort(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  if (Math.abs(v - 0.9001) < 5e-5) return 'más del 90 %';
  if (v <= 0.1) return 'menos del 10 %';
  return `${Math.round(Math.min(1, v) * 100)} %`;
}

/** Cuota perdida (presupuesto o ranking) en texto corto: «12 %», «más del 90 %» o «—». Por debajo del 10 % Google sí da la cifra. */
export function lostShort(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  if (Math.abs(v - 0.9001) < 5e-5) return 'más del 90 %';
  return `${Math.round(Math.max(0, Math.min(1, v)) * 100)} %`;
}

/**
 * Orden de la tabla de campañas (pantalla Datos): por nombre o por una cifra; los «sin datos» siempre al final, en
 * cualquier sentido, y a igualdad por nombre.
 */
export function sortByMetric<T extends { name: string; m: Record<string, number | null> | null }>(rows: T[], key: string, dir: 'asc' | 'desc'): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === 'name') return sign * a.name.localeCompare(b.name, 'es');
    const va = a.m?.[key] ?? null;
    const vb = b.m?.[key] ?? null;
    if (va === null && vb === null) return a.name.localeCompare(b.name, 'es');
    if (va === null) return 1;
    if (vb === null) return -1;
    return sign * (va - vb) || a.name.localeCompare(b.name, 'es');
  });
}
