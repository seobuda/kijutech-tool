// Módulo Google Ads · rediseño (E2 v2, 2 dic 2026, docs/ads/REDISENO-ADS.md §2-§3 y §9): reglas puras de presentación de
// cifras. Sin servidor: lo usan las pantallas (también componentes de cliente) y las pruebas.
//
// Decisiones tras la auditoría de Fable (§9):
//  - Solo se COLOREAN las cifras de resultado (conversiones, CPL, tasa de conversión) y frente a un objetivo. Las de
//    diagnóstico (impresiones, clics, CTR, CPC, cuotas, parte superior) van neutras: se explican con una frase de lectura
//    (lib/ads/reading-rules.ts), no con verde/rojo — en lead gen local con puja a CPA, «primera posición baja» en rojo
//    empujaría a subir pujas sin motivo.
//  - Los ratios se comparan en PUNTOS (cuota 20 % → 25 % = «+5 p.»), no en % relativo.
//  - Cada métrica tiene base mínima y umbral de ruido: por debajo, «dentro de lo normal» en gris.
//  - Sin comparación si el periodo tiene días sin datos o en curso (`withheld` de lib/ads/datos.ts).
//  - Las cuotas usan los centinelas de Google («menos del 10 %», «más del 90 %», lib/ads/share.ts); el CSV, el de
//    lib/ads/datos-csv.ts (neutraliza fórmulas); el CPL sin leads, lib/ads/cpl-display.ts.
import { money, num, pct, NONE } from '@/lib/ads/format';
import { formatShare, usableShare } from '@/lib/ads/share';

export type MetricKind = 'money' | 'int' | 'decimal' | 'ratio' | 'share' | 'qs';
export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'none';
export type MetricRole = 'resultado' | 'diagnostico';

export type MetricDef = {
  key: string;
  label: string;
  /** Etiqueta corta para cabeceras de tabla. */
  short?: string;
  kind: MetricKind;
  role: MetricRole;
  /** Solo en resultados: true si subir es bueno. Diagnóstico: null (no se colorea). */
  upIsGood: boolean | null;
  /** Base mínima del periodo anterior para comparar. Cifras: la propia métrica. CPL: conversiones; tasa de conversión: clics
   *  (las pasa quien llama en `base`; sin base, no se compara). */
  minBase: number;
  /** Cambio por debajo del cual es «dentro de lo normal» (% relativo; en ratios, puntos). */
  noise: number;
  /** Qué es, en una línea (ayuda «(?)»). */
  help: string;
};

export const METRICS = {
  cost: { key: 'cost', label: 'Gasto', kind: 'money', role: 'diagnostico', upIsGood: null, minBase: 20, noise: 10, help: 'Lo que se ha gastado en Google Ads en el periodo.' },
  conversions: { key: 'conversions', label: 'Conversiones', short: 'Conv.', kind: 'decimal', role: 'resultado', upIsGood: true, minBase: 10, noise: 20, help: 'Leads o acciones que cuenta Google Ads (acciones principales).' },
  cpl: { key: 'cpl', label: 'CPL', kind: 'money', role: 'resultado', upIsGood: false, minBase: 10, noise: 15, help: 'Gasto ÷ conversiones: lo que cuesta cada lead. Se compara con el CPL máximo del acuerdo.' },
  convRate: { key: 'convRate', label: 'Tasa de conversión', short: 'Tasa conv.', kind: 'ratio', role: 'resultado', upIsGood: true, minBase: 100, noise: 1.5, help: 'Conversiones ÷ clics: de cada 100 clics, cuántos dejan el contacto.' },
  impressions: { key: 'impressions', label: 'Impresiones', short: 'Impr.', kind: 'int', role: 'diagnostico', upIsGood: null, minBase: 300, noise: 15, help: 'Veces que se mostró un anuncio.' },
  clicks: { key: 'clicks', label: 'Clics', kind: 'int', role: 'diagnostico', upIsGood: null, minBase: 30, noise: 15, help: 'Veces que alguien hizo clic en un anuncio.' },
  ctr: { key: 'ctr', label: 'CTR', kind: 'ratio', role: 'diagnostico', upIsGood: null, minBase: 0, noise: 1, help: 'Clics ÷ impresiones: de cada 100 que ven el anuncio, cuántos hacen clic.' },
  cpc: { key: 'cpc', label: 'CPC medio', short: 'CPC', kind: 'money', role: 'diagnostico', upIsGood: null, minBase: 0, noise: 10, help: 'Gasto ÷ clics: lo que cuesta de media cada clic.' },
  impressionShare: { key: 'impressionShare', label: 'Cuota de impresiones', short: 'Cuota', kind: 'share', role: 'diagnostico', upIsGood: null, minBase: 0, noise: 5, help: 'De todas las veces que el anuncio podía salir, en cuántas salió.' },
  lostBudget: { key: 'lostBudget', label: 'Perdida por presupuesto', short: 'Perd. presup.', kind: 'share', role: 'diagnostico', upIsGood: null, minBase: 0, noise: 5, help: 'Veces que no salió porque se acabó el presupuesto del día.' },
  lostRank: { key: 'lostRank', label: 'Perdida por ranking', short: 'Perd. ranking', kind: 'share', role: 'diagnostico', upIsGood: null, minBase: 0, noise: 5, help: 'Veces que no salió porque la puja o la calidad del anuncio no alcanzaban (ranking del anuncio).' },
  topPct: { key: 'topPct', label: '% en parte superior', short: '% sup.', kind: 'ratio', role: 'diagnostico', upIsGood: null, minBase: 0, noise: 5, help: 'De sus impresiones, qué parte salió encima de los resultados orgánicos.' },
  absTopPct: { key: 'absTopPct', label: '% primera posición', short: '% 1.ª', kind: 'ratio', role: 'diagnostico', upIsGood: null, minBase: 0, noise: 5, help: 'De sus impresiones, qué parte salió la primera de todas.' },
  qs: { key: 'qs', label: 'Nivel de calidad', short: 'QS', kind: 'qs', role: 'diagnostico', upIsGood: null, minBase: 0, noise: 0.5, help: 'Nota de 1 a 10 de Google: CTR esperado, relevancia del anuncio y experiencia en la página. Media ponderada por impresiones.' }
} satisfies Record<string, MetricDef>;
export type MetricKey = keyof typeof METRICS;

/** Cifra escrita según su tipo («—» si no hay dato; nunca confunde 0 con sin dato). Cuotas con los centinelas de Google. */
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
    case 'share':
      return formatShare(v);
    case 'qs':
      return num(v, 1);
  }
}

export type Delta = {
  /** % relativo (cifras) o puntos (ratios y cuotas). */
  value: number;
  unit: '%' | 'p.';
  tone: Tone;
  arrow: 'up' | 'down' | 'flat';
  /** Por debajo del umbral de ruido: «dentro de lo normal». */
  normal: boolean;
};

/**
 * Variación frente al periodo anterior, honesta. null si no se puede comparar: sin dato, base 0 o por debajo de la mínima,
 * cuota en el centinela de Google (valor inexacto) o periodo con días sin datos o en curso (`withheld`).
 */
export function delta(m: MetricDef, now: number | null | undefined, prev: number | null | undefined, opts: { withheld?: boolean; base?: number | null } = {}): Delta | null {
  if (opts.withheld) return null;
  if (now == null || prev == null || !Number.isFinite(now) || !Number.isFinite(prev)) return null;
  const isRatio = m.kind === 'ratio' || m.kind === 'share';
  if (m.kind === 'share' && (usableShare(now) == null || usableShare(prev) == null)) return null;
  // CPL y tasa de conversión se miden sobre su denominador (conversiones, clics): sin él, no se compara.
  const needsBase = m.key === 'cpl' || m.key === 'convRate';
  const base = needsBase ? (opts.base ?? null) : (opts.base ?? (isRatio ? null : Math.abs(prev)));
  if (needsBase && base == null && m.minBase > 0) return null;
  if (base != null && base < m.minBase) return null;
  let value: number;
  let unit: Delta['unit'];
  if (isRatio || m.kind === 'qs') {
    value = m.kind === 'qs' ? Math.round((now - prev) * 10) / 10 : Math.round((now - prev) * 1000) / 10;
    unit = 'p.';
  } else {
    if (prev === 0) return null;
    const p = ((now - prev) / Math.abs(prev)) * 100;
    value = Math.abs(p) < 10 ? Math.round(p * 10) / 10 : Math.round(p);
    unit = '%';
  }
  const arrow = value === 0 ? 'flat' : value > 0 ? 'up' : 'down';
  const normal = Math.abs(value) < m.noise;
  const tone: Tone = normal || arrow === 'flat' || m.upIsGood === null ? 'neutral' : (arrow === 'up') === m.upIsGood ? 'good' : 'bad';
  return { value, unit, tone, arrow, normal };
}

/** «+12 %», «−3,5 %», «+5 p.» (signo menos tipográfico). */
export function deltaText(d: Pick<Delta, 'value' | 'unit'>): string {
  const abs = Math.abs(d.value).toLocaleString('es-ES', { maximumFractionDigits: 1 });
  const unit = d.unit === '%' ? ' %' : ' p.';
  return d.value > 0 ? `+${abs}${unit}` : d.value < 0 ? `−${abs}${unit}` : `0${unit}`;
}

/**
 * Color frente a un objetivo. Para un máximo (CPL máximo): por debajo = bien; hasta `margin` por encima = vigilar; más = mal.
 * Para un mínimo: al revés. Sin objetivo o sin dato: 'none'.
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

/** Signo que acompaña al color (el color nunca es la única señal). */
export const TONE_MARK: Record<Tone, string> = { good: '✓', warn: '!', bad: '✕', neutral: '', none: '' };

/** Clases de Tailwind por tono, con los tokens del tema (claro y oscuro). */
export const TONE_TEXT: Record<Tone, string> = {
  good: 'text-success',
  warn: 'text-warning-strong',
  bad: 'text-destructive',
  neutral: 'text-muted-foreground',
  none: 'text-muted-foreground'
};
export const TONE_SOFT: Record<Tone, string> = { good: 'bg-success-soft', warn: 'bg-warning-soft', bad: 'bg-destructive-soft', neutral: '', none: '' };
