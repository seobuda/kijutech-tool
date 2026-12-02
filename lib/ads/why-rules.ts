// Módulo Google Ads · rediseño (E4, 2 dic 2026, docs/ads/REDISENO-ADS.md §9): el «¿por qué?» de una cifra de resultado
// (conversiones o CPL) entre dos periodos, con los datos que ya descargamos (campaña × día). Puro, sin servidor.
//
// - La pregunta llega ya hecha («¿Qué ha movido las conversiones en los últimos 30 días frente a los 30 anteriores?»):
//   Eury no tiene que saber formularla.
// - La cadena de causas reutiliza la descomposición del motor (decomposeKpi de plan-stats.ts: reparto exacto con logaritmos
//   y umbral de ruido de Poisson): solo se señala un eslabón si su cambio supera el ruido.
// - La explicación se escribe por reglas, en frases, y siempre dice qué parte NO es significativa («dentro de lo normal»).
// - Las campañas: qué sumó y qué restó (diferencia absoluta), para saber dónde mirar.
import { decomposeKpi, type FactorKey, type PeriodTotals } from '@/lib/ads/plan-stats';
import { deltaText, formatMetric, type MetricKind } from '@/lib/ads/metric-rules';
import { usableShare } from '@/lib/ads/share';

export type WhyMetric = 'conversiones' | 'cpl';
export const WHY_METRICS: WhyMetric[] = ['conversiones', 'cpl'];

export type WhyTotals = { cost: number; impressions: number; clicks: number; conversions: number; share: number | null };
export type WhyCampaign = { id: string; name: string; before: WhyTotals | null; after: WhyTotals | null };

export type WhyLink = { key: string; label: string; kind: MetricKind; before: number | null; after: number | null; change: string | null; significant: boolean; good: boolean | null; help: string };
export type WhyMover = { id: string; name: string; diff: number; text: string };
export type WhyView = {
  question: string;
  headline: string;
  /** Eslabones de arriba (el resultado) abajo (sus causas). */
  chain: WhyLink[];
  /** Frases de lectura, en orden de importancia. */
  reading: string[];
  helped: WhyMover[];
  hurt: WhyMover[];
  /** Por qué la explicación es limitada (pocos datos), si lo es. */
  caveat: string | null;
};

const eligibleOf = (t: WhyTotals) => {
  const s = usableShare(t.share);
  return s ? t.impressions / s : null;
};
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const fmt = (k: MetricKind, v: number | null, cur: string | null) => formatMetric(k, v, cur);

/** Cambio en texto: % relativo en cifras, puntos en ratios. */
function changeText(kind: MetricKind, before: number | null, after: number | null): string | null {
  if (before == null || after == null) return null;
  if (kind === 'ratio' || kind === 'share') return deltaText({ value: Math.round((after - before) * 1000) / 10, unit: 'p.' });
  if (before === 0) return null;
  const p = ((after - before) / Math.abs(before)) * 100;
  return deltaText({ value: Math.abs(p) < 10 ? Math.round(p * 10) / 10 : Math.round(p), unit: '%' });
}

const FACTOR_LABEL: Record<FactorKey, string> = {
  elegibles: 'búsquedas posibles (demanda)',
  cuota: 'cuota de impresiones',
  impresiones: 'impresiones',
  ctr: 'CTR (de cada 100 que ven el anuncio, cuántos entran)',
  cr: 'tasa de conversión (de cada 100 clics, cuántos dejan el contacto)',
  cpc: 'CPC'
};
const FACTOR_READING: Record<FactorKey, { up: string; down: string }> = {
  elegibles: { up: 'Hay más búsquedas de lo que ofrece el cliente: la demanda ha subido.', down: 'Hay menos búsquedas de lo que ofrece el cliente: la demanda ha bajado (temporada, festivos o mercado), no es un fallo de la cuenta.' },
  cuota: { up: 'Los anuncios salen en más búsquedas de las posibles: ganan visibilidad.', down: 'Los anuncios salen en menos búsquedas de las posibles: mira la pérdida por presupuesto y por ranking en «Sale en».' },
  impresiones: { up: 'Los anuncios se han mostrado más veces.', down: 'Los anuncios se han mostrado menos veces (Google no da la cuota para separar demanda y visibilidad).' },
  ctr: { up: 'Los anuncios atraen más clics de quien los ve.', down: 'Los anuncios atraen menos clics: revisa los textos, la posición y si han entrado competidores.' },
  cr: { up: 'De cada clic salen más contactos: la página o la oferta convierten mejor.', down: 'De cada clic salen menos contactos: revisa la página de destino, el formulario y los términos de búsqueda (y la medición).' },
  cpc: { up: 'Cada clic cuesta más.', down: 'Cada clic cuesta menos.' }
};

export function whyExplain(metric: WhyMetric, before: WhyTotals, after: WhyTotals, campaigns: WhyCampaign[], ctx: { currency: string | null; periodLabel: string }): WhyView {
  const cur = ctx.currency;
  const question = metric === 'conversiones' ? `¿Qué ha movido las conversiones en ${ctx.periodLabel}?` : `¿Qué ha movido el CPL en ${ctx.periodLabel}?`;
  const pb: PeriodTotals = { impressions: before.impressions, clicks: before.clicks, cost: before.cost, conversions: before.conversions, eligible: eligibleOf(before) };
  const pa: PeriodTotals = { impressions: after.impressions, clicks: after.clicks, cost: after.cost, conversions: after.conversions, eligible: eligibleOf(after) };
  // Revisor (E4): decomposeKpi solo trae ruido de Poisson para CTR, tasa e impresiones. Demanda y cuota se estiman con la
  // cuota de Google (ruidosa de por sí): suelo del 5 % (en logaritmo) o el de las impresiones si es mayor, para no afirmar
  // «ha bajado la demanda» con un 0,4 % de cambio.
  const shareNoise = Math.max(0.05, before.impressions > 0 && after.impressions > 0 ? Math.sqrt(1 / before.impressions + 1 / after.impressions) : 1);
  const dec = decomposeKpi(pb, pa, { elegibles: shareNoise, cuota: shareNoise, impresiones: 0.05 });
  const sig = new Set(dec.mode === 'lmdi' ? dec.factors.filter((f) => f.significant).map((f) => f.key) : []);
  const link = (key: string, label: string, kind: MetricKind, b: number | null, a: number | null, factor: FactorKey | null, upIsGood: boolean | null, help: string): WhyLink => ({
    key,
    label,
    kind,
    before: b,
    after: a,
    change: changeText(kind, b, a),
    significant: factor ? sig.has(factor) : false,
    good: b != null && a != null && upIsGood !== null && a !== b ? (a > b) === upIsGood : null,
    help
  });

  const cplB = ratio(before.cost, before.conversions);
  const cplA = ratio(after.cost, after.conversions);
  const crB = ratio(before.conversions, before.clicks);
  const crA = ratio(after.conversions, after.clicks);
  const cpcB = ratio(before.cost, before.clicks);
  const cpcA = ratio(after.cost, after.clicks);
  const chain: WhyLink[] =
    metric === 'conversiones'
      ? [
          link('conversiones', 'Conversiones', 'decimal', before.conversions, after.conversions, null, true, 'El resultado: búsquedas posibles × cuota × CTR × tasa de conversión.'),
          ...(pb.eligible != null && pa.eligible != null
            ? [
                link('elegibles', 'Búsquedas posibles', 'int', Math.round(pb.eligible), Math.round(pa.eligible), 'elegibles', null, 'Veces que el anuncio podía haber salido (impresiones ÷ cuota). Mide la demanda.'),
                link('cuota', 'Cuota de impresiones', 'share', usableShare(before.share), usableShare(after.share), 'cuota', true, 'De esas búsquedas, en cuántas salió.')
              ]
            : [link('impresiones', 'Impresiones', 'int', before.impressions, after.impressions, 'impresiones', null, 'Veces que se mostró un anuncio.')]),
          link('ctr', 'CTR', 'ratio', ratio(before.clicks, before.impressions), ratio(after.clicks, after.impressions), 'ctr', true, 'Clics ÷ impresiones.'),
          link('cr', 'Tasa de conversión', 'ratio', crB, crA, 'cr', true, 'Conversiones ÷ clics.')
        ]
      : [
          link('cpl', 'CPL', 'money', cplB, cplA, null, false, 'El resultado: CPC ÷ tasa de conversión. Sube si los clics se encarecen o si convierten menos.'),
          link('cpc', 'CPC medio', 'money', cpcB, cpcA, null, false, 'Lo que cuesta cada clic (subasta, puja, calidad).'),
          link('cr', 'Tasa de conversión', 'ratio', crB, crA, 'cr', true, 'Conversiones ÷ clics.')
        ];

  // CPL: el CPC no está en la descomposición de conversiones. Se marca si cambia un 10 % o más Y hay base (100 clics en cada
  // periodo, como la tasa de conversión en metric-rules): con pocos clics, un 10 % es ruido (revisor E4).
  if (metric === 'cpl' && cpcB && cpcA && before.clicks >= 100 && after.clicks >= 100 && Math.abs(cpcA / cpcB - 1) >= Math.max(0.1, Math.sqrt(1 / before.clicks + 1 / after.clicks))) chain[1].significant = true;

  const reading: string[] = [];
  let caveat: string | null = null;
  const head = chain[0];
  const headline =
    head.change == null
      ? `${head.label}: ${fmt(head.kind, head.after, cur)} (sin comparación posible).`
      : `${head.label}: ${fmt(head.kind, head.before, cur)} → ${fmt(head.kind, head.after, cur)} (${head.change}).`;
  if (dec.mode === 'sin_datos') {
    caveat = `No se puede repartir el cambio: ${dec.reason}.`;
  } else if (dec.mode === 'aditiva') {
    // Solo ocurre con 0 conversiones ahora: no hay logaritmos, se reparte en dos sumandos.
    if (metric === 'cpl') caveat = 'Sin conversiones en el periodo: no hay CPL que explicar. Mira el «¿por qué?» de las conversiones.';
    const parts = [
      dec.missingByClicks > 0.05 ? `unas ${formatMetric('decimal', dec.missingByClicks)} por tener menos clics` : null,
      dec.missingByConversion > 0.05 ? `unas ${formatMetric('decimal', dec.missingByConversion)} porque los clics de ahora no han convertido` : null
    ].filter(Boolean);
    reading.push(`Antes hubo ${formatMetric('decimal', dec.expected)} conversiones y ahora ninguna${parts.length ? `: se pierden ${parts.join(' y ')}` : ''}. Comprueba primero que la medición funciona (etiqueta y formulario).`);
  } else {
    const order = metric === 'cpl' ? (['cr'] as FactorKey[]).filter((k) => sig.has(k)) : dec.order;
    if (metric === 'cpl' && chain[1].significant && cpcB && cpcA) reading.push(cpcA > cpcB ? FACTOR_READING.cpc.up + ' Mira en la cuenta si se han subido pujas, si ha bajado el nivel de calidad o si hay más competencia.' : FACTOR_READING.cpc.down);
    for (const k of order) {
      const f = dec.factors.find((x) => x.key === k)!;
      reading.push(`${f.ln > 0 ? FACTOR_READING[k].up : FACTOR_READING[k].down}${dec.showPercent && f.share != null && metric === 'conversiones' ? ` (explica en torno al ${Math.round(Math.abs(f.share) * 100)} % del cambio)` : ''}`);
    }
    const quiet = (metric === 'conversiones' ? dec.factors : dec.factors.filter((f) => f.key === 'cr')).filter((f) => !f.significant).map((f) => FACTOR_LABEL[f.key]);
    if (quiet.length) reading.push(`Dentro de lo normal (cambian, pero no más que el ruido): ${quiet.join(', ')}.`);
    if (!reading.length) reading.push('Ningún eslabón cambia más que el ruido: con estos volúmenes, la diferencia puede ser azar.');
    if (!dec.showPercent && metric === 'conversiones') caveat = 'Con menos de 30 conversiones en el periodo anterior se da el orden de las causas, no porcentajes.';
  }

  const { helped, hurt } = whyMovers(metric, campaigns, { cplBefore: cplB ?? null, currency: cur });
  return { question, headline, chain, reading, helped, hurt, caveat };
}

/** Qué sumó y qué restó entre dos periodos (campañas, dispositivo y red, palabras): conversiones de más o de menos; para el
 *  CPL, el aporte al cambio ≈ conversiones extra valoradas al CPL de antes menos el gasto extra. Las 3 de cada lado. */
export function whyMovers(metric: WhyMetric, items: WhyCampaign[], ctx: { cplBefore: number | null; currency: string | null }, top = 3): { helped: WhyMover[]; hurt: WhyMover[] } {
  const cplB = ctx.cplBefore;
  const cur = ctx.currency;
  const movers: WhyMover[] = items
    .map((c) => {
      const b = c.before ?? { cost: 0, impressions: 0, clicks: 0, conversions: 0, share: null };
      const a = c.after ?? { cost: 0, impressions: 0, clicks: 0, conversions: 0, share: null };
      if (metric === 'conversiones') {
        const diff = a.conversions - b.conversions;
        return { id: c.id, name: c.name, diff, text: `${formatMetric('decimal', b.conversions)} → ${formatMetric('decimal', a.conversions)} conversiones` };
      }
      // CPL: aporte al cambio del CPL de la cuenta ≈ gasto extra frente a conversiones extra, valorado al CPL de antes.
      const diff = cplB ? (a.conversions - b.conversions) * cplB - (a.cost - b.cost) : 0;
      return { id: c.id, name: c.name, diff, text: `gasto ${formatMetric('money', b.cost, cur)} → ${formatMetric('money', a.cost, cur)} · conversiones ${formatMetric('decimal', b.conversions)} → ${formatMetric('decimal', a.conversions)}` };
    })
    .filter((m) => Math.abs(m.diff) > 0.05);
  return { helped: movers.filter((m) => m.diff > 0).sort((x, y) => y.diff - x.diff).slice(0, top), hurt: movers.filter((m) => m.diff < 0).sort((x, y) => x.diff - y.diff).slice(0, top) };
}
