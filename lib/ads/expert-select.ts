// Módulo Google Ads · rediseño E9a (2 dic 2026; docs/ads/REDISENO-ADS.md §10.2 y §10.3): las vistas del experto, puras.
// Reciben lo que ya calculan las pantallas (perfView, whyData, hallazgos, lote de términos) y devuelven el paquete con las
// cifras por referencia. Aquí están las reglas de selección (qué palabra «gasta sin convertir» de verdad, qué es «CPL alto»):
// el modelo nunca decide eso, solo lo explica.
import { PackageBuilder, type ExpertPackage } from '@/lib/ads/expert-package';
import type { ExpertContext, ExpertViewKey } from '@/lib/ads/expert-questions';
import { formatMetric } from '@/lib/ads/metric-rules';
import { perfHref } from '@/lib/ads/perf-rules';
import { withPeriod } from '@/lib/ads/periodo';
import type { PerfView, PerfViewRow } from '@/lib/ads/perf-views';
import type { WhyData } from '@/lib/ads/why-data';
import type { FindingGuide } from '@/lib/ads/finding-guide';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dayText = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
export const periodText = (from: string, to: string) => `del ${dayText(from)} al ${dayText(to)}, días cerrados`;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const money = (v: unknown, cur: string | null) => formatMetric('money', num(v), cur);
const int = (v: unknown) => formatMetric('int', num(v));
const pct = (v: unknown) => formatMetric('ratio', num(v));
const share = (v: unknown) => formatMetric('share', num(v));
const dec = (v: unknown) => formatMetric('decimal', num(v));

/** Conversiones que se esperarían con esos clics a la tasa de la cuenta. Con 3 o más esperadas, cero es llamativo
 *  (Poisson: P(0 | λ=3) ≈ 5 %); con menos, puede ser mala suerte. */
export const NOTABLE_EXPECTED = 3;
export const TOP_N = 10;

export type ExpertMeta = { accountName: string; accountId: string; currency: string | null };

const base = (q: string, m: ExpertMeta) => new PackageBuilder(q, m.accountName);
/** Revisor E9: las etiquetas de las cifras nombran por referencia («gasto de n3»), nunca con el nombre crudo (no fiable). */
const lab = (b: PackageBuilder, name: unknown) => b.name(String(name ?? '')).replace(/[{}]/g, '');

/** Aviso de cobertura de Rendimiento (grupos, palabras y anuncios solo desde su primera descarga). */
/** R2 / D2: faltan días del periodo; las métricas base y sus ratios llegan a null (nunca se leen como cero). */
const incomplete = (v: PerfView) => v.coverage?.complete === false;
const unknownConversions = (rows: PerfViewRow[]) => rows.some((r) => num(r.conversions) == null);

function perfMissing(v: PerfView): string | null {
  if (v.state === 'sin_descargar') return 'Grupos, palabras y anuncios aún no se han descargado para esta cuenta (se descargan una vez al día, a mediodía).';
  if (v.state === 'solo_pmax') return 'La cuenta no tiene campañas de Búsqueda: no hay palabras clave ni grupos que analizar.';
  const parts: string[] = [];
  // Sin dígitos: el modelo no debe copiar cifras que no vayan por referencia.
  if (incomplete(v)) parts.push('faltan días por descargar dentro del periodo, así que aún no se dispone de gasto, clics, conversiones ni CPL (que no haya cifra no significa que sea cero)');
  if (v.coverageFrom) parts.push('el detalle solo existe desde su primera descarga, así que el periodo empieza más tarde (en Rendimiento se puede pedir el periodo completo)');
  // 3 dic: decir que se pone al día solo (si no, la IA proponía «descargar de nuevo el informe», que nadie puede hacer).
  if (v.lastDay) parts.push(v.levelError ? 'la última descarga de este nivel falló; se reintenta en la pasada de mediodía y, si sigue fallando, hay que revisarla en Rendimiento' : 'la última descarga de este nivel se quedó atrás y se pone al día sola en la pasada diaria de mediodía (no hay que hacer nada)');
  return parts.length ? `Ojo: ${parts.join('; ')}.` : null;
}

const rate = (t: PerfViewRow | null, a: string, b: string) => {
  const x = num(t?.[a]);
  const y = num(t?.[b]);
  return x != null && y && y > 0 ? x / y : null;
};

/** Palabras (o grupos) con gasto y sin conversiones; «llamativas» si con su volumen de clics ya se esperarían 3 o más. */
export function selectNoConversion(rows: PerfViewRow[], totals: PerfViewRow | null) {
  // Sin ninguna conversión en la cuenta no hay tasa con la que comparar (suele ser la medición, no las palabras).
  const cr = rate(totals, 'conversions', 'clicks') || null;
  const list = rows
    .filter((r) => num(r.conversions) === 0 && (num(r.cost) ?? 0) > 0)
    .map((r) => {
      const clicks = num(r.clicks);
      return { r, expected: cr != null && clicks != null ? clicks * cr : null };
    })
    .sort((a, b) => (num(b.r.cost) ?? 0) - (num(a.r.cost) ?? 0));
  return { cr, notable: list.filter((x) => x.expected != null && x.expected >= NOTABLE_EXPECTED), rest: list.filter((x) => !(x.expected != null && x.expected >= NOTABLE_EXPECTED)) };
}

/** CPL alto: frente al objetivo pactado (+15 %, como la Cartera) o, sin objetivo, 1,5 veces el CPL de la cuenta. */
export function selectHighCpl(rows: PerfViewRow[], totals: PerfViewRow | null, target: number | null) {
  const ref = target ?? (num(totals?.cpl) != null ? (num(totals?.cpl) as number) : null);
  if (ref == null) return { ref: null, against: null as 'objetivo' | 'cuenta' | null, list: [] as PerfViewRow[] };
  const limit = target != null ? target * 1.15 : ref * 1.5;
  const list = rows.filter((r) => (num(r.conversions) ?? 0) > 0 && (num(r.cpl) ?? 0) > limit).sort((a, b) => (num(b.cost) ?? 0) - (num(a.cost) ?? 0));
  return { ref, against: target != null ? ('objetivo' as const) : ('cuenta' as const), list };
}

function perfPackage(view: ExpertViewKey, v: PerfView, m: ExpertMeta, ctx: ExpertContext): ExpertPackage {
  const cur = v.currency;
  const period = periodText(v.from, v.to);
  const missing = perfMissing(v);
  const rows = v.rows;
  const t = v.totals;
  // Sin dígitos en títulos ni textos fijos: el modelo no debe copiar cifras que no vayan por referencia.
  const count = (shown: number, total: number) => (total > shown ? ' (solo las de más peso)' : '');

  if (view === 'campanas') {
    const b = base('¿Cómo va cada campaña?', m);
    if (incomplete(v) || (rows.length > 0 && num(t?.cost) == null)) {
      // Sin gasto conocido no hay ranking: las campañas van en el orden recibido. El enlace lleva los días pedidos.
      const pending = [
        'Aún no se dispone del gasto, las conversiones ni el CPL del periodo: no se puede decir qué campaña va mejor o peor.',
        ...rows.slice(0, TOP_N).map((r) => `${b.name(String(r.name))}: cifras del periodo pendientes.`)
      ];
      if (v.target != null) pending.push(`Objetivo pactado: ${b.fact('CPL objetivo pactado', money(v.target, cur))}.`);
      return b
        .block('Datos pendientes', period, pending, missing ?? 'Faltan las cifras totales del periodo.')
        .link('Ver en Rendimiento', withPeriod(perfHref(m.accountId, 'campanas', ctx.days), v.maturity?.query ?? { p: String(ctx.days) }))
        .build();
    }
    const top = [...rows].sort((a, c) => (num(c.cost) ?? 0) - (num(a.cost) ?? 0)).slice(0, TOP_N);
    const lines = [
      `Total de la cuenta: gasto ${b.fact('gasto total', money(t?.cost, cur))}, conversiones ${b.fact('conversiones totales', dec(t?.conversions))}, CPL ${b.fact('CPL de la cuenta', money(t?.cpl, cur))}${v.target != null ? `, objetivo pactado ${b.fact('CPL objetivo pactado', money(v.target, cur))}` : ', sin objetivo de CPL pactado'}.`,
      ...top.map((r) => `${b.name(String(r.name))}: gasto ${b.fact(`gasto de ${lab(b, r.name)}`, money(r.cost, cur))}, conversiones ${b.fact(`conversiones de ${lab(b, r.name)}`, dec(r.conversions))}, CPL ${b.fact(`CPL de ${lab(b, r.name)}`, money(r.cpl, cur))}.`)
    ];
    return b.block(`Campañas por gasto${count(top.length, rows.length)}`, period, lines, rows.length ? missing : 'No hay campañas con gasto en el periodo.').link('Ver en Rendimiento', perfHref(m.accountId, 'campanas', ctx.days)).build();
  }

  if (view === 'cuota_perdida') {
    const b = base('¿Dónde perdemos impresiones?', m);
    const shared = rows.filter((r) => num(r.is) != null);
    // Las cuotas tienen evidencia propia: valen aunque falte el gasto, pero entonces no se ordenan por él.
    const costKnown = !incomplete(v) && shared.every((r) => num(r.cost) != null);
    const withShare = (costKnown ? [...shared].sort((a, c) => (num(c.cost) ?? 0) - (num(a.cost) ?? 0)) : shared).slice(0, TOP_N);
    const shareMissing = withShare.length
      ? costKnown ? null : 'No se dispone del gasto completo del periodo: las campañas no van ordenadas por gasto. Las cuotas mostradas sí son válidas.'
      : incomplete(v) ? missing : 'Google aún no ha dado la foto de cuota de esta cuenta, o no tiene campañas de Búsqueda.';
    const lines = withShare.map(
      (r) =>
        `${b.name(String(r.name))}: cuota ${b.fact(`cuota de impresiones de ${lab(b, r.name)}`, share(r.is))}, perdida por presupuesto ${b.fact(`cuota perdida por presupuesto de ${lab(b, r.name)}`, share(r.budgetLost))}, perdida por ranking ${b.fact(`cuota perdida por ranking de ${lab(b, r.name)}`, share(r.rankLost))}, en la parte superior ${b.fact(`parte superior de ${lab(b, r.name)}`, share(r.top))}.`
    );
    lines.push('Perdida por presupuesto = el anuncio dejó de salir porque se acabó el presupuesto del día; por ranking = pujas o calidad insuficientes.');
    return b
      .block('Cuota de impresiones por campaña', period, lines, shareMissing)
      .link('Ver en Rendimiento', perfHref(m.accountId, 'campanas', ctx.days))
      .build();
  }

  if (view === 'kw_sin_convertir' || view === 'grupos_peores') {
    const isKw = view === 'kw_sin_convertir';
    const b = base(isKw ? '¿Qué palabras gastan sin convertir?' : '¿Qué grupo de anuncios va peor?', m);
    const sel = selectNoConversion(rows, t);
    const lines: string[] = [];
    if (sel.cr != null) lines.push(`Tasa de conversión de la cuenta en el periodo: ${b.fact('tasa de conversión de la cuenta', pct(sel.cr))}.`);
    else if (num(t?.conversions) === 0) lines.push('La cuenta no tiene ninguna conversión en el periodo: antes que mirar palabras, conviene revisar que la medición funcione (formulario, llamadas, etiqueta).');
    else lines.push('No se dispone de la tasa de conversión de la cuenta en el periodo: no se puede saber si no convertir es llamativo, ni afirmar que la cuenta no tenga conversiones.');
    if (unknownConversions(rows)) lines.push('Hay filas sin cifra de conversiones: no se cuentan como filas sin conversiones.');
    const notable = sel.notable.slice(0, TOP_N);
    for (const x of notable)
      lines.push(`${b.name(String(x.r.name))} (${b.name(String(x.r.sub ?? ''))}): gasta ${b.fact(`gasto de ${lab(b, x.r.name)}`, money(x.r.cost, cur))} con ${b.fact(`clics de ${lab(b, x.r.name)}`, int(x.r.clicks))} clics y ninguna conversión; con la tasa de la cuenta se esperarían ${b.fact(`conversiones esperadas de ${lab(b, x.r.name)}`, dec(x.expected))}. Es llamativo, no mala suerte.`);
    if (!notable.length && sel.cr != null && !unknownConversions(rows)) lines.push('Ninguna llega a un volumen de clics en el que no convertir sea llamativo.');
    if (sel.rest.length && sel.cr != null) {
      const cost = sel.rest.reduce((s, x) => s + (num(x.r.cost) ?? 0), 0);
      lines.push(`Otras ${b.fact('número de las demás sin conversiones', int(sel.rest.length))} sin conversiones suman ${b.fact('gasto de las demás sin conversiones', money(cost, cur))}, pero con un volumen que aún no permite concluir: puede ser mala suerte, mejor esperar.`);
    }
    if (!isKw) {
      const high = selectHighCpl(rows, t, v.target);
      for (const r of high.list.slice(0, 5)) lines.push(`${b.name(String(r.name))}: CPL ${b.fact(`CPL de ${lab(b, r.name)}`, money(r.cpl, cur))} con ${b.fact(`conversiones de ${lab(b, r.name)}`, dec(r.conversions))} conversiones, por encima ${high.against === 'objetivo' ? 'del objetivo' : 'del CPL de la cuenta'} (${b.fact(high.against === 'objetivo' ? 'CPL objetivo pactado' : 'CPL de la cuenta', money(high.ref, cur))}).`);
    }
    return b
      .block(isKw ? `Palabras clave con gasto y sin conversiones${count(notable.length, sel.notable.length)}` : 'Grupos de anuncios sin conversiones o con CPL alto', period, lines, missing)
      .link('Ver en Rendimiento', perfHref(m.accountId, isKw ? 'palabras' : 'grupos', ctx.days))
      .build();
  }

  if (view === 'kw_cpl_alto') {
    const b = base('¿Qué palabras tienen el CPL más alto?', m);
    const high = selectHighCpl(rows, t, v.target);
    const lines: string[] = [];
    if (high.ref == null) lines.push(num(t?.conversions) === 0 ? 'No hay objetivo de CPL ni conversiones en la cuenta: no hay con qué comparar.' : 'No hay objetivo de CPL pactado y no se dispone del CPL de la cuenta: no hay con qué comparar.');
    else lines.push(high.against === 'objetivo' ? `Objetivo de CPL pactado: ${b.fact('CPL objetivo pactado', money(high.ref, cur))}; se señalan las que lo superan claramente (más de un quince por ciento).` : `Sin objetivo pactado: se comparan con el CPL de la cuenta (${b.fact('CPL de la cuenta', money(high.ref, cur))}) y se señalan las que lo superan en la mitad o más.`);
    for (const r of high.list.slice(0, TOP_N)) {
      const fewConv = (num(r.conversions) ?? 0) < 3;
      lines.push(`${b.name(String(r.name))}: CPL ${b.fact(`CPL de ${lab(b, r.name)}`, money(r.cpl, cur))}, gasto ${b.fact(`gasto de ${lab(b, r.name)}`, money(r.cost, cur))}, conversiones ${b.fact(`conversiones de ${lab(b, r.name)}`, dec(r.conversions))}${fewConv ? ' (pocas conversiones: el CPL aún puede moverse mucho)' : ''}.`);
    }
    if (high.ref != null && !high.list.length) lines.push(unknownConversions(rows) ? 'Faltan cifras de conversiones: no se puede saber si alguna palabra supera ese límite.' : 'Ninguna palabra con conversiones supera ese límite.');
    return b.block(`Palabras clave con CPL alto${count(Math.min(TOP_N, high.list.length), high.list.length)}`, period, lines, missing).link('Ver en Rendimiento', perfHref(m.accountId, 'palabras', ctx.days)).build();
  }

  if (view === 'calidad_baja') {
    const b = base('¿Qué palabras tienen mal nivel de calidad?', m);
    const low = rows.filter((r) => num(r.qs) != null && (num(r.qs) as number) < 4).sort((a, c) => (num(c.cost) ?? 0) - (num(a.cost) ?? 0));
    const lines = low.slice(0, TOP_N).map((r) => `${b.name(String(r.name))}: nivel de calidad ${b.fact(`nivel de calidad de ${lab(b, r.name)}`, formatMetric('qs', num(r.qs)))} sobre diez, gasto ${b.fact(`gasto de ${lab(b, r.name)}`, money(r.cost, cur))}, CTR ${b.fact(`CTR de ${lab(b, r.name)}`, pct(r.ctr))}.`);
    if (!low.length) lines.push('Ninguna palabra con nivel de calidad conocido está en tres o menos.');
    lines.push('Un nivel bajo encarece cada clic: suele deberse a un anuncio que no habla de la palabra o a una página de destino que no responde a la búsqueda.');
    return b.block(`Palabras con nivel de calidad bajo${count(Math.min(TOP_N, low.length), low.length)}`, v.qsDay ? `foto del ${dayText(v.qsDay)}` : period, lines, missing).link('Ver en Rendimiento', perfHref(m.accountId, 'palabras', ctx.days)).build();
  }

  if (view === 'anuncios_flojos') {
    const b = base('¿Qué anuncios flojean?', m);
    const ctrAcc = rate(t, 'clicks', 'impressions');
    const weak = rows
      .filter((r) => r.strength === 'Baja' || r.strength === 'Media' || (ctrAcc != null && (num(r.impressions) ?? 0) >= 500 && (num(r.ctr) ?? 1) < ctrAcc * 0.6))
      .sort((a, c) => (num(c.cost) ?? 0) - (num(a.cost) ?? 0));
    const lines = [ctrAcc != null ? `CTR medio de los anuncios: ${b.fact('CTR medio de los anuncios', pct(ctrAcc))}.` : 'No se dispone del CTR medio de los anuncios: solo se mira la calidad del anuncio.'];
    for (const r of weak.slice(0, TOP_N))
      lines.push(`${b.name(String(r.name))} (${b.name(String(r.sub ?? ''))}): calidad del anuncio ${r.strength ? b.name(String(r.strength)) : 'sin dato'}, CTR ${b.fact(`CTR de ${lab(b, r.name)}`, pct(r.ctr))} con ${b.fact(`impresiones de ${lab(b, r.name)}`, int(r.impressions))} impresiones, gasto ${b.fact(`gasto de ${lab(b, r.name)}`, money(r.cost, cur))}.`);
    if (!weak.length) lines.push(ctrAcc != null ? 'Ningún anuncio tiene calidad baja o media ni un CTR muy por debajo de la media con volumen suficiente.' : 'Ningún anuncio con calidad conocida la tiene baja o media.');
    return b.block(`Anuncios con calidad baja o CTR bajo${count(Math.min(TOP_N, weak.length), weak.length)}`, period, lines, missing).link('Ver en Rendimiento', perfHref(m.accountId, 'anuncios', ctx.days)).build();
  }

  // 'fila': una fila elegida en Rendimiento frente al total de su nivel.
  const b = base('¿Qué pasa con esta fila?', m);
  const r = ctx.row ? rows.find((x) => x.id === ctx.row?.id) : null;
  if (!r) return b.block('Fila elegida', period, [], 'No se encuentra esa fila en el periodo elegido (sin gasto ni impresiones, o aún sin descargar).').build();
  const lines = incomplete(v) ? [
    `${b.name(String(r.name))} (${b.name(String(r.sub ?? ''))}): aún no se dispone de sus cifras del periodo ni de la media de su nivel${v.target != null ? `; objetivo pactado ${b.fact('CPL objetivo pactado', money(v.target, cur))}` : ''}.`
  ] : [
    `${b.name(String(r.name))} (${b.name(String(r.sub ?? ''))}): gasto ${b.fact('gasto de la fila', money(r.cost, cur))}, clics ${b.fact('clics de la fila', int(r.clicks))}, CTR ${b.fact('CTR de la fila', pct(r.ctr))}, CPC ${b.fact('CPC de la fila', money(r.cpc, cur))}, conversiones ${b.fact('conversiones de la fila', dec(r.conversions))}, tasa de conversión ${b.fact('tasa de conversión de la fila', pct(r.convRate))}, CPL ${b.fact('CPL de la fila', money(r.cpl, cur))}.`,
    `Media de su nivel: CTR ${b.fact('CTR medio del nivel', pct(t?.ctr))}, CPC ${b.fact('CPC medio del nivel', money(t?.cpc, cur))}, tasa de conversión ${b.fact('tasa de conversión media del nivel', pct(t?.convRate))}, CPL ${b.fact('CPL medio del nivel', money(t?.cpl, cur))}${v.target != null ? `; objetivo pactado ${b.fact('CPL objetivo pactado', money(v.target, cur))}` : ''}.`
  ];
  if (num(r.qs) != null) lines.push(`Nivel de calidad: ${b.fact('nivel de calidad de la fila', formatMetric('qs', num(r.qs)))} sobre diez.`);
  if (num(r.is) != null) lines.push(`Cuota de impresiones: ${b.fact('cuota de impresiones de la fila', share(r.is))}; perdida por ranking ${b.fact('cuota perdida por ranking de la fila', share(r.rankLost))}.`);
  if (num(r.conversions) === 0) {
    const cr = rate(t, 'conversions', 'clicks');
    const clicks = num(r.clicks);
    const exp = cr != null && clicks != null ? clicks * cr : null;
    if (exp != null) lines.push(`Con la tasa de su nivel se esperarían ${b.fact('conversiones esperadas de la fila', dec(exp))} conversiones: ${exp >= NOTABLE_EXPECTED ? 'no convertir ya es llamativo' : 'aún puede ser mala suerte'}.`);
  }
  return b.block('Fila elegida frente a su nivel', period, lines, missing).link('Ver en Rendimiento', perfHref(m.accountId, ctx.row?.level ?? 'campanas', ctx.days)).build();
}

export function perfExpertPackage(view: ExpertViewKey, v: PerfView, m: ExpertMeta, ctx: ExpertContext): ExpertPackage {
  return perfPackage(view, v, m, ctx);
}

/** «¿Por qué?» de conversiones o CPL: la cadena de causas, la lectura por reglas y qué campañas sumaron o restaron. */
export function whyExpertPackage(metric: 'conversiones' | 'cpl', d: WhyData | null, m: ExpertMeta): ExpertPackage {
  const b = base(metric === 'cpl' ? '¿Por qué ha cambiado el CPL?' : '¿Por qué han cambiado las conversiones?', m);
  const page = `/dashboard/ads/cuentas/${m.accountId}/porque?m=${metric}`;
  const href = d ? withPeriod(page, d.maturity.query) : `${page}&p=30`;
  if (d?.status === 'pending') {
    return b.block('Sin días maduros', null, [], 'El periodo elegido aún no incluye días maduros.').link('Ver el «¿por qué?»', href).build();
  }
  if (!d?.view) {
    const reason =
      d && !d.cur.period.compare
        ? 'Comparación desactivada: se ha elegido ver el periodo sin compararlo con el anterior.'
        : d?.gap
          ? 'Hay días sin datos o en curso en uno de los dos periodos: la comparación saldría falseada.'
          : 'No hay cifras de los dos periodos para comparar.';
    return b.block('Comparación de periodos', d?.periodLabel ?? null, [], reason).link('Ver el «¿por qué?»', href).build();
  }
  const v = d.view;
  const cur = d.cur.currency;
  const chain = v.chain.map(
    (l, i) =>
      `${i === 0 ? 'Resultado' : 'Causa'} · ${l.label}: antes ${b.fact(`${l.label} antes`, formatMetric(l.kind, l.before, cur))}, ahora ${b.fact(`${l.label} ahora`, formatMetric(l.kind, l.after, cur))}, cambio ${b.fact(`cambio de ${l.label}`, l.change)}${i > 0 ? (l.significant ? ' (pesa en el cambio)' : ' (dentro de lo normal)') : ''}.`
  );
  const reading = v.reading.map((t, i) => b.fact(`lectura por reglas ${i + 1}`, t));
  const movers = [...v.helped.map((x) => ({ x, how: 'ayudó' })), ...v.hurt.map((x) => ({ x, how: 'restó' }))].map(({ x, how }) => `${b.name(x.name)} ${how}: ${b.fact(`cambio de ${lab(b, x.name)}`, x.text)}.`);
  b.block('Cadena de causas', d.periodLabel, chain)
    .block('Lectura (escrita por reglas, sin IA)', null, reading, v.caveat ? `Limitación: ${v.caveat}` : null)
    .block('Campañas que más sumaron o restaron', d.periodLabel, movers, d.prev ? (movers.length ? null : 'Ninguna campaña cambia de forma visible.') : 'No se pudo leer el periodo anterior por campaña.');
  b.block('Aviso fijo', null, ['Se dejan fuera los dos últimos días: sus conversiones aún pueden llegar y parecerían una caída que no es.']);
  return b.link('Ver el «¿por qué?»', href).build();
}

export type ExpertFinding = { kind: string; severity: string; title: string; status: string; firstSeenAt: Date; guide: FindingGuide | null };

const SEV: Record<string, number> = { alta: 0, media: 1, baja: 2 };
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;

/** Hallazgos abiertos de la cuenta (sin silenciados), lo más grave primero, con su guía. Los correos se quitan. */
export function findingsExpertPackage(findings: ExpertFinding[], m: ExpertMeta, hoyHref: string): ExpertPackage {
  const b = base('¿Qué es lo más urgente de esta cuenta?', m);
  const open = findings.filter((f) => f.status === 'abierto').sort((a, c) => (SEV[a.severity] ?? 9) - (SEV[c.severity] ?? 9) || a.firstSeenAt.getTime() - c.firstSeenAt.getTime());
  const lines: string[] = [];
  for (const f of open.slice(0, TOP_N)) {
    const title = f.title.replace(EMAIL, '[correo]');
    const sev = f.severity === 'alta' ? 'URGENTE' : f.severity === 'media' ? 'importante' : 'menor';
    lines.push(`${sev}: ${b.name(title)}${f.guide ? `. Por qué importa: ${b.fact(`por qué importa (${f.kind})`, f.guide.why)} Qué hacer: ${b.fact(`qué hacer (${f.kind})`, f.guide.steps.slice(0, 3).join(' '))}` : ''}`);
  }
  const silenced = findings.filter((f) => f.status === 'silenciado').length;
  return b
    .block(`Avisos abiertos${open.length > TOP_N ? ' (solo los más graves)' : ''}`, null, lines.length ? [`Avisos abiertos en total: ${b.fact('avisos abiertos', formatMetric('int', open.length))}.`, ...lines] : ['No hay avisos abiertos en esta cuenta.'], silenced ? 'Hay avisos silenciados que no se enseñan aquí.' : null)
    .link('Ver en Hoy', hoyHref)
    .build();
}

export type ExpertTermProposal = { text: string; motive: string; motiveLabel: string; cost: number; clicks: number; conversions: number; decision: string; reason: string; campaignName: string | null };

/** Términos propuestos como negativos en el lote abierto (o el último), por gasto, con el motivo de la regla o del juez. */
export function termsExpertPackage(batch: { periodFrom: string; periodTo: string } | null, proposals: ExpertTermProposal[], m: ExpertMeta, currency: string | null, href: string): ExpertPackage {
  const b = base('¿Qué términos de búsqueda debería negativizar?', m);
  if (!batch) return b.block('Términos de búsqueda', null, [], 'Aún no hay ningún lote de términos para esta cuenta.').link('Ver Términos', href).build();
  const pend = proposals.filter((p) => p.decision === 'pendiente').sort((a, c) => c.cost - a.cost);
  const lines = pend.slice(0, TOP_N).map((p) => `${b.name(p.text)} (${b.name(p.motiveLabel)}${p.campaignName ? `, campaña ${b.name(p.campaignName)}` : ''}): gasto ${b.fact(`gasto de ${lab(b, p.text)}`, formatMetric('money', p.cost, currency))}, clics ${b.fact(`clics de ${lab(b, p.text)}`, formatMetric('int', p.clicks))}, conversiones ${b.fact(`conversiones de ${lab(b, p.text)}`, formatMetric('decimal', p.conversions))}. Motivo: ${b.name(p.reason || p.motiveLabel)}.`);
  if (pend.length) lines.unshift(`Pendientes en total: ${b.fact('propuestas pendientes', formatMetric('int', pend.length))}.`);
  else lines.push('No quedan propuestas pendientes en el lote.');
  lines.push('Nada se negativiza solo: cada propuesta la aprueba una persona en Términos.');
  return b.block(`Propuestas de negativas pendientes${pend.length > TOP_N ? ' (solo las de más gasto)' : ''}`, periodText(batch.periodFrom, batch.periodTo).replace(', días cerrados', ''), lines).link('Ver Términos', href).build();
}
