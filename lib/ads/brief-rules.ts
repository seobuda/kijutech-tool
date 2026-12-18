// Módulo Google Ads · rediseño (E3, 2 dic 2026, docs/ads/REDISENO-ADS.md §5): el «resumen del periodo» de la cuenta en
// tres frases con cifras — lo que va bien, lo que falla y la acción principal — para no tener que mirarlo todo. Calculado
// con reglas (sin IA): la IA (E7) solo lo mejorará con contexto. Puro, sin servidor.
//
// Reglas de honestidad: sin datos suficientes no se afirma nada («sin datos suficientes para…»); un cambio solo se cita si
// la base del periodo anterior es suficiente; la acción sale del hallazgo abierto más grave, si lo hay.
import { delta, deltaText, formatMetric, METRICS, targetTone } from '@/lib/ads/metric-rules';

export type BriefInput = {
  currency: string | null;
  /** Cifras del periodo y del anterior (null = sin dato). */
  cur: { cost: number | null; conversions: number | null; cpl: number | null; ctr: number | null; cpc: number | null; share: number | null; budgetLost: number | null; rankLost: number | null };
  prev: { cost: number | null; conversions: number | null; cpl: number | null; ctr: number | null; cpc: number | null } | null;
  /** CPL de referencia (acordado, provisional o línea base) y su tipo. */
  target: { value: number; kind: 'acordado' | 'provisional' | 'linea_base' } | null;
  /** Hallazgo abierto más grave (título ya en frase). */
  topFinding: { title: string; href: string } | null;
  /** Medición rota o sin comprobar (no se afirma nada de leads si la medición falla). */
  measurementOk: boolean | null;
  /** Algún periodo tiene días sin datos o en curso: no se citan variaciones (como en las tarjetas). */
  withheld?: boolean;
};

export type BriefLine = { kind: 'bien' | 'mal' | 'accion' | 'nota'; text: string; href?: string; review?: 'ranking'|'presupuesto'|'cpl'|'conversiones'|'medicion' };

const TARGET_LABEL = { acordado: 'objetivo acordado', provisional: 'objetivo provisional', linea_base: 'su línea base' } as const;

export function periodBrief(i: BriefInput): BriefLine[] {
  const out: BriefLine[] = [];
  const m = (v: number | null) => formatMetric('money', v, i.currency);
  if (i.measurementOk === false) {
    out.push({ kind: 'mal', review: 'medicion', text: 'La medición de conversiones no es fiable ahora mismo: las cifras de leads y CPL pueden estar mal.' });
  }
  if (i.cur.cost == null) {
    // Sin dato no es «sin gasto»: no se afirma nada (revisor, 2 dic 2026).
    out.push({ kind: 'nota', text: 'Sin datos suficientes del periodo elegido para resumir la cuenta.' });
    if (i.topFinding) out.push({ kind: 'accion', text: i.topFinding.title, href: i.topFinding.href });
    return out;
  }
  if (i.cur.cost === 0) {
    out.push({ kind: 'nota', text: 'Sin gasto en el periodo: no hay rendimiento que resumir.' });
    if (i.topFinding) out.push({ kind: 'accion', text: i.topFinding.title, href: i.topFinding.href });
    return out;
  }

  // 1. Lo que va bien (lo mejor que se pueda decir con base suficiente).
  const conv = delta(METRICS.conversions, i.cur.conversions, i.prev?.conversions ?? null, { withheld: i.withheld });
  const cpl = delta(METRICS.cpl, i.cur.cpl, i.prev?.cpl ?? null, { base: i.prev?.conversions ?? null, withheld: i.withheld });
  const tTone = i.target ? targetTone(i.cur.cpl, i.target.value, 'max') : 'none';
  const good: string[] = [];
  if (i.cur.conversions != null && i.cur.conversions > 0) {
    good.push(`${formatMetric('decimal', i.cur.conversions)} conversiones${i.cur.cpl != null ? ` a ${m(i.cur.cpl)} de CPL` : ''}${conv && conv.tone === 'good' && !conv.normal ? ` (${deltaText(conv)} frente al periodo anterior)` : ''}`);
  }
  if (tTone === 'good' && i.target) good.push(`por debajo de ${TARGET_LABEL[i.target.kind]} (${m(i.target.value)})`);
  if (good.length && i.measurementOk !== false) out.push({ kind: 'bien', text: capital(good.join(', ')) + '.' });

  // 2. Lo que falla (lo más caro primero).
  if (i.measurementOk !== false && tTone === 'bad' && i.target) {
    out.push({ kind: 'mal', review: 'cpl', text: `El CPL (${m(i.cur.cpl)}) está por encima de ${TARGET_LABEL[i.target.kind]} (${m(i.target.value)})${cpl && cpl.tone === 'bad' && !cpl.normal ? ` y ha subido un ${deltaText(cpl).replace('+', '')}` : ''}.` });
  } else if (i.measurementOk !== false && cpl && cpl.tone === 'bad' && !cpl.normal) {
    out.push({ kind: 'mal', review: 'cpl', text: `El CPL ha subido un ${deltaText(cpl).replace('+', '')} (${m(i.prev?.cpl ?? null)} → ${m(i.cur.cpl)}).` });
  } else if (i.measurementOk !== false && i.cur.conversions === 0) {
    out.push({ kind: 'mal', review: 'conversiones', text: `${m(i.cur.cost)} gastados sin ninguna conversión en el periodo.` });
  }
  // La cuota explica el porqué de la visibilidad: se cita la pérdida más grande si es relevante.
  const lb = i.cur.budgetLost ?? 0;
  const lr = i.cur.rankLost ?? 0;
  if (Math.max(lb, lr) >= 0.2 && i.cur.share != null) {
    const why = lb >= lr ? 'por presupuesto (se acaba antes de tiempo)' : 'por ranking';
    out.push({ kind: 'mal', review: lb >= lr ? 'presupuesto' : 'ranking', text: `Apareces en el ${formatMetric('share', i.cur.share)} de las búsquedas posibles. Se pierde el ${formatMetric('ratio', Math.max(lb, lr))} ${why}.` });
  }

  // 3. La acción principal.
  if (i.topFinding) out.push({ kind: 'accion', text: i.topFinding.title, href: i.topFinding.href });
  else if (i.cur.share == null && Math.max(lb,lr)>=0.2) {
    out.push(lb>=lr
      ? {kind:'accion', review:'presupuesto', text:'Se pierden búsquedas por presupuesto.'}
      : {kind:'accion', review:'ranking', text:'Se pierden búsquedas por ranking.'});
  }

  if (!out.length) out.push({ kind: 'nota', text: 'Sin cambios destacables en el periodo.' });
  return out.slice(0, 4);
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
