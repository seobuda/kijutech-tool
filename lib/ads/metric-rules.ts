// Módulo Google Ads · rediseño (E2, 2 dic 2026, docs/ads/REDISENO-ADS.md §2-§3): reglas puras de presentación de cifras.
// Qué es cada métrica, si subir es bueno o malo, la variación frente al periodo anterior y el color frente a un objetivo.
// Sin servidor ni importaciones de módulos: lo usan las pantallas (también componentes de cliente) y las pruebas.
//
// Principio: el color dice si es BUENO o MALO, no si sube o baja (un CPL que sube es rojo; un CTR que sube es verde).
import { money, num, pct, NONE } from '@/lib/ads/format';

export type MetricKind = 'money' | 'int' | 'decimal' | 'ratio' | 'qs';
export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'none';

export type MetricDef = {
  key: string;
  label: string;
  /** Etiqueta corta para cabeceras de tabla. */
  short?: string;
  kind: MetricKind;
  /** true: subir es bueno · false: subir es malo · null: ni bueno ni malo (gasto, impresiones). */
  upIsGood: boolean | null;
  /** Explicación de una línea para la ayuda «(?)». */
  help: string;
};

export const METRICS: Record<string, MetricDef> = {
  cost: { key: 'cost', label: 'Gasto', kind: 'money', upIsGood: null, help: 'Lo que se ha gastado en Google Ads en el periodo.' },
  impressions: { key: 'impressions', label: 'Impresiones', short: 'Impr.', kind: 'int', upIsGood: true, help: 'Veces que se mostró un anuncio.' },
  clicks: { key: 'clicks', label: 'Clics', kind: 'int', upIsGood: true, help: 'Veces que alguien hizo clic en un anuncio.' },
  ctr: { key: 'ctr', label: 'CTR', kind: 'ratio', upIsGood: true, help: 'Clics ÷ impresiones: qué parte de quien ve el anuncio hace clic.' },
  cpc: { key: 'cpc', label: 'CPC medio', short: 'CPC', kind: 'money', upIsGood: false, help: 'Gasto ÷ clics: lo que cuesta de media cada clic.' },
  conversions: { key: 'conversions', label: 'Conversiones', short: 'Conv.', kind: 'decimal', upIsGood: true, help: 'Leads o acciones que cuenta Google Ads (acciones principales).' },
  convRate: { key: 'convRate', label: 'Tasa de conversión', short: 'Tasa conv.', kind: 'ratio', upIsGood: true, help: 'Conversiones ÷ clics.' },
  cpl: { key: 'cpl', label: 'CPL', kind: 'money', upIsGood: false, help: 'Gasto ÷ conversiones: lo que cuesta cada lead. Se compara con el CPL máximo del acuerdo.' },
  impressionShare: { key: 'impressionShare', label: 'Cuota de impresiones', short: 'Cuota', kind: 'ratio', upIsGood: true, help: 'De todas las veces que el anuncio podía salir, en cuántas salió.' },
  lostBudget: { key: 'lostBudget', label: 'Cuota perdida (presupuesto)', short: 'Perdida presup.', kind: 'ratio', upIsGood: false, help: 'Veces que no salió porque se acabó el presupuesto.' },
  lostRank: { key: 'lostRank', label: 'Cuota perdida (ranking)', short: 'Perdida ranking', kind: 'ratio', upIsGood: false, help: 'Veces que no salió por puja o calidad insuficientes (ranking del anuncio).' },
  topShare: { key: 'topShare', label: 'Cuota parte superior', short: 'Sup.', kind: 'ratio', upIsGood: true, help: 'De las veces que podía salir arriba (encima de los resultados), en cuántas salió.' },
  absTopShare: { key: 'absTopShare', label: 'Cuota primera posición', short: 'Sup. abs.', kind: 'ratio', upIsGood: true, help: 'De las veces que podía salir el primero, en cuántas salió.' },
  topPct: { key: 'topPct', label: '% en parte superior', short: '% sup.', kind: 'ratio', upIsGood: true, help: 'De sus impresiones, qué parte salió encima de los resultados.' },
  absTopPct: { key: 'absTopPct', label: '% primera posición', short: '% abs.', kind: 'ratio', upIsGood: true, help: 'De sus impresiones, qué parte salió la primera.' },
  qs: { key: 'qs', label: 'Nivel de calidad', short: 'QS', kind: 'qs', upIsGood: true, help: 'Nota de 1 a 10 de Google: CTR esperado, relevancia del anuncio y experiencia en la página.' }
};

/** Cifra escrita según su tipo («—» si no hay dato; nunca confunde 0 con sin dato). */
export function formatMetric(kind: MetricKind, v: number | null | undefined, currency?: string | null): string {
  if (v == null || !Number.isFinite(v)) return NONE;
  switch (kind) {
    case 'money':
      return money(v, currency);
    case 'int':
      return num(Math.round(v), 0);
    case 'decimal':
      return num(v, Math.abs(v) < 10 ? 1 : 0);
    case 'ratio':
      return pct(v, Math.abs(v) < 0.1 ? 1 : 0);
    case 'qs':
      return num(v, 1);
  }
}

export type Delta = { pct: number; tone: Tone; arrow: 'up' | 'down' | 'flat' };

/**
 * Variación frente al periodo anterior, honesta: null si no se puede comparar (sin dato, base 0 o base demasiado pequeña:
 * con 12 clics un −40 % es ruido). `minBase` se mide sobre la base del periodo anterior.
 */
export function delta(now: number | null | undefined, prev: number | null | undefined, upIsGood: boolean | null, minBase = 0): Delta | null {
  if (now == null || prev == null || !Number.isFinite(now) || !Number.isFinite(prev)) return null;
  if (prev === 0 || Math.abs(prev) < minBase) return null;
  const p = ((now - prev) / Math.abs(prev)) * 100;
  const rounded = Math.abs(p) < 10 ? Math.round(p * 10) / 10 : Math.round(p);
  const arrow = rounded === 0 ? 'flat' : rounded > 0 ? 'up' : 'down';
  const tone: Tone = arrow === 'flat' || upIsGood === null ? 'neutral' : (arrow === 'up') === upIsGood ? 'good' : 'bad';
  return { pct: rounded, tone, arrow };
}

/** «+12 %», «−3,5 %» (signo menos de verdad), «0 %». */
export function deltaText(d: Delta): string {
  const abs = Math.abs(d.pct).toLocaleString('es-ES', { maximumFractionDigits: 1 });
  return d.pct > 0 ? `+${abs} %` : d.pct < 0 ? `−${abs} %` : '0 %';
}

/**
 * Color frente a un objetivo. Para un máximo (CPL máximo): por debajo = bien; hasta `margin` por encima = vigilar; más = mal.
 * Para un mínimo (cuota objetivo): al revés. Sin objetivo o sin dato: 'none'.
 */
export function targetTone(value: number | null | undefined, target: number | null | undefined, type: 'max' | 'min', margin = 0.15): Tone {
  if (value == null || target == null || !Number.isFinite(value) || !Number.isFinite(target) || target <= 0) return 'none';
  if (type === 'max') return value <= target ? 'good' : value <= target * (1 + margin) ? 'warn' : 'bad';
  return value >= target ? 'good' : value >= target * (1 - margin) ? 'warn' : 'bad';
}

/** Nivel de calidad por tramos de Google: 1-3 pobre, 4-6 normal, 7-10 bueno. */
export function qsTone(qs: number | null | undefined): Tone {
  if (qs == null || !Number.isFinite(qs)) return 'none';
  return qs >= 7 ? 'good' : qs >= 4 ? 'warn' : 'bad';
}

/** Clases de Tailwind por tono (texto y fondo suave), con los tokens del tema (claro y oscuro). */
export const TONE_TEXT: Record<Tone, string> = {
  good: 'text-success',
  warn: 'text-warning-strong',
  bad: 'text-destructive',
  neutral: 'text-muted-foreground',
  none: 'text-muted-foreground'
};
export const TONE_SOFT: Record<Tone, string> = {
  good: 'bg-success-soft',
  warn: 'bg-warning-soft',
  bad: 'bg-destructive-soft',
  neutral: '',
  none: ''
};

/** CSV con separador «;» y coma decimal (lo que abre Excel en español sin preguntar), con BOM para los acentos. */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v == null) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [headers, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
}
