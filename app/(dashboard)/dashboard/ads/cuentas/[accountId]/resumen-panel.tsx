// Google Ads · Resumen de la cuenta · «panel de la cuenta» (4 dic 2026, pedido de Enric; plan y decisiones en
// docs/ads/REFERENCIA-PANEL-2026-12-04.md). Debajo del gráfico «Día a día», una rejilla de dos columnas (2/3 y 1/3 desde
// `lg`; una sola en móvil) con las piezas de la respuesta a «¿cómo está esta cuenta?»:
//   IZQUIERDA  «Dónde se va el dinero» (palabras clave que más gastan · ritmo del mes)
//              «Qué ha cambiado» (campañas frente al periodo anterior · mini «¿por qué?» · cambios en la cuenta)
//              «Por dispositivo y red» (dos barras apiladas por tarjeta: gasto e impresiones; debajo, a todo el ancho,
//              canales de Máximo rendimiento, o una línea si la cuenta no tiene campañas de ese tipo)
//   DERECHA    auditoría · recomendaciones de Google · nivel de calidad · páginas de destino · ideas rápidas
// Presentación pura (sin consultas ni permiso: los hace la página). Cada tarjeta recibe SU dato: null = su lectura falló y
// dice «No se pudo cargar», sin tumbar a las demás; sin datos, lo dice (nunca un cero falso). El color nunca va solo
// (siempre cifra o palabra), los gráficos son barras CSS con `aria-label` y las cifras salen de lib/ads/format.ts.
import Link from 'next/link';
import { motivoSinRitmo } from '@/lib/ads/cartera-rules';
import { googleChange } from '@/lib/ads/ppc-context';
import { PpcContext } from '../../ppc-context';
import { ArrowDownRight, ArrowUpRight, Minus, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AccountDetail } from '@/lib/ads/views';
import { day, money, num, plural, when } from '@/lib/ads/format';
import { formatMetric, qsTone, TONE_TEXT, type Tone } from '@/lib/ads/metric-rules';
import { perfHref } from '@/lib/ads/perf-rules';
import { withPeriod, type PeriodQuery } from '@/lib/ads/periodo';
import { NO_MATURE_DAYS_LABEL } from '@/lib/ads/period-labels';
import { mesHref, resumenHref } from '@/lib/ads/vistas';
import {
  auditCard,
  campaignChanges,
  changeSummary,
  landingCard,
  paceCard,
  pmaxChannels,
  recommendationsCard,
  recLabel,
  qualityCard,
  panelWords,
  quickIdeas,
  segmentSplits,
  topKeywords,
  type PanelAudit,
  type PanelChangeGroup,
  type PanelKeywords,
  type PanelLanding,
  type PanelPmax,
  type PanelRange,
  type PanelQuality,
  type PanelRecommendations,
  type PanelSegments,
  type PanelWhy,
  type PeriodChange,
  type ResumenPanelData,
  type SegmentSplit
} from '@/lib/ads/resumen-panel-rules';
import { Panel, SectionLabel } from '../../_ui/panel';

/** Filas a la vista en «Campañas: cambio frente al periodo anterior» y problemas en «Páginas de destino». */
export const PANEL_CAMPAIGN_ROWS = 6;
export const PANEL_LANDING_ROWS = 3;
/** Tipos de recomendación a la vista en cada grupo del cribado («Recomendaciones de Google»). */
export const PANEL_REC_ROWS = 4;

const TONE_BG: Record<Tone, string> = { good: 'bg-success', warn: 'bg-warning-strong', bad: 'bg-destructive', neutral: 'bg-brand', none: 'bg-brand' };
// Tramos de las barras apiladas: colores del tema que llegan a 3:1 en claro y en oscuro (chart-1 y chart-4 no llegan en claro). El mismo tramo, el mismo color en las dos barras.
const PART_BG = ['bg-brand', 'bg-chart-2', 'bg-chart-3', 'bg-warning-strong', 'bg-chart-5'];

// --- Piezas comunes ------------------------------------------------------------------------------------------------------

function Unavailable() {
  return <p className="text-sm text-muted-foreground">No se pudo cargar. Recarga la página en un momento.</p>;
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-xs text-muted-foreground">{children}</p>;
}

/** Barra de una sola parte (0-100) con su texto alternativo. */
function Bar({ pct, label, tone = 'neutral', className }: { pct: number; label: string; tone?: Tone; className?: string }) {
  const w = Math.max(0, Math.min(100, pct));
  return (
    <div role="img" aria-label={label} className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}>
      <div className={cn('h-full rounded-full', TONE_BG[tone])} style={{ width: `${w}%` }} />
    </div>
  );
}

/** Barra apilada: cada tramo con su color de gráfico; el reparto va en el texto alternativo y en la leyenda. */
function StackedBar({ parts, label, colors = PART_BG }: { parts: { label: string; pct: number }[]; label: string; colors?: string[] }) {
  return (
    <div role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.pct} %`).join(', ')}`} className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
      {parts.map((p, i) => (p.pct > 0 ? <span key={`${i}-${p.label}`} className={cn('h-full', colors[i % colors.length])} style={{ width: `${p.pct}%` }} /> : null))}
    </div>
  );
}

function Change({ c, tone = 'neutral', what }: { c: PeriodChange | null; tone?: Tone; what: string }) {
  if (!c) return <span className="text-xs text-muted-foreground">sin comparación</span>;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs tabular-nums', tone === 'good' || tone === 'bad' ? cn('font-medium', TONE_TEXT[tone]) : 'text-muted-foreground')}>
      {c.arrow === 'up' ? <ArrowUpRight className="size-3.5" aria-hidden /> : c.arrow === 'down' ? <ArrowDownRight className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
      {c.text}
      <span className="sr-only"> de {what} frente al periodo anterior</span>
    </span>
  );
}

/** Constante de Google sin traducir (p. ej. FORECASTING_SET_TARGET_CPA): nunca en pantalla. */
const RAW_CODE = /^[A-Z0-9_]+$/;
const TH = 'pb-1.5 text-left text-xs font-medium text-muted-foreground';
/**
 * Qué parte del periodo cubre el detalle (solo si empieza tarde). Recorte del 12 dic (R3, skill contenido-interfaz): hasta
 * qué día llegó la última descarga buena ya no va al pie de cada tarjeta, sino una vez al inicio del panel (`freshnessLine`).
 */
export function coverageNote(k: { coverageFrom: string | null; lastDay: string | null }, all: string = 'los 30 días'): string | null {
  return k.coverageFrom ? `Solo hay detalle desde el ${day(k.coverageFrom)}: todavía no cubre ${all}.` : null;
}

/**
 * Una sola línea para todo el panel (recorte del 12 dic, R3 y auditoría U5): qué detalle va atrasado (`lastDay` solo viene
 * cuando la última descarga buena va por detrás del periodo, lib/ads/resumen-panel.ts) y cuál empieza dentro del periodo
 * (`coverageFrom`, lo normal en una cuenta recién dada de alta). Antes, una nota al pie de hasta cinco tarjetas.
 */
export function freshnessLine(p: Pick<ResumenPanelData, 'keywords' | 'segments' | 'pmax'>): string | null {
  const field = (x: unknown, k: 'lastDay' | 'coverageFrom'): string | null => {
    if (!x || typeof x !== 'object' || (x as { state?: string }).state !== 'ok') return null;
    return (x as Record<string, string | null | undefined>)[k] ?? null;
  };
  const named: [string, unknown][] = [
    ['palabras clave', p.keywords],
    ['dispositivos y redes', p.segments],
    ['Máximo rendimiento', p.pmax]
  ];
  const line = (k: 'lastDay' | 'coverageFrom', head: string, joinWord: string) => {
    const parts = named.map(([n, x]) => [n, field(x, k)] as const).filter((x): x is readonly [string, string] => Boolean(x[1]));
    if (!parts.length) return null;
    if (new Set(parts.map((x) => x[1])).size === 1) return `${head}: ${parts.map((x) => x[0]).join(', ')} ${joinWord} el ${day(parts[0][1])}.`;
    return `${head}: ${parts.map(([n, v]) => `${n} ${joinWord} el ${day(v)}`).join(' · ')}.`;
  };
  const out = [line('lastDay', 'Detalle atrasado', 'hasta'), line('coverageFrom', 'Detalle parcial', 'desde')].filter(Boolean);
  return out.length ? out.join(' ') : null;
}

// --- Dónde se va el dinero -----------------------------------------------------------------------------------------------

export function KeywordsCard({ k, accountId, currency, per }: { k: PanelKeywords | null; accountId: string; currency: string | null; /** Periodo del selector de fechas (sin él, los últimos 30 días). */ per?: PanelRange | null }) {
  const pw = panelWords(per);
  const top = k?.state === 'ok' ? topKeywords(k.rows) : null;
  return (
    <Panel
      title="Palabras clave que más gastan"
      help={`Las 5 palabras clave con más gasto en ${pw.last}${per ? '' : ' cerrados'}. La barra compara su gasto con la que más gasta. CPL = gasto ÷ conversiones; «—» si no ha traído ninguna.`}
      footer={{ href: withPeriod(perfHref(accountId, 'palabras', 30), per?.q), label: 'Ver tabla completa' }}
    >
      {!k ? (
        <Unavailable />
      ) : k.state === 'sin_descargar' ? (
        <Empty>Aún no se han descargado las palabras clave.</Empty>
      ) : k.state === 'solo_pmax' ? (
        <Empty>Esta cuenta no tiene campañas de Búsqueda.</Empty>
      ) : !top || top.items.length === 0 ? (
        <Empty>
          Ninguna palabra clave ha gastado en {pw.last}.{coverageNote(k, pw.all) ? ` ${coverageNote(k, pw.all)}` : ''}
        </Empty>
      ) : (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th scope="col" className={TH}>Palabra clave</th>
                <th scope="col" className={cn(TH, 'text-right')}>Gasto</th>
                <th scope="col" className={cn(TH, 'pl-3 text-right')}>Conv.</th>
                <th scope="col" className={cn(TH, 'pl-3 text-right')}>CPL</th>
              </tr>
            </thead>
            <tbody>
              {top.items.map((r) => (
                <tr key={r.id} className="border-t align-top">
                  <th scope="row" className="max-w-0 py-1.5 pr-3 text-left font-normal">
                    <span className="block truncate font-medium">{r.name}</span>
                    <Bar pct={r.bar} label={`${r.name}: ${money(r.cost, currency)}, ${num(r.share * 100, 0)} % del gasto en palabras clave`} className="mt-1" />
                  </th>
                  <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{money(r.cost, currency)}</td>
                  <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">{formatMetric('decimal', r.conversions)}</td>
                  <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">{formatMetric('money', r.cpl, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Note>
            {top.spending > top.items.length ? `${top.items.length} de ${plural(top.spending, 'palabra clave', 'palabras clave')} con gasto · ` : ''}
            {money(top.totalCost, currency)} en palabras clave {pw.within}.
          </Note>
        </>
      )}
    </Panel>
  );
}

export function PacePanel({ row, accountId, currency }: { row: AccountDetail['row']; accountId: string; currency: string | null }) {
  const p = row ? paceCard(row, motivoSinRitmo(row)) : null;
  const refWord = p?.reference ? (p.reference.mode === 'acuerdo' ? 'lo acordado' : 'la suma de presupuestos') : null;
  return (
    <Panel
      title="Ritmo del mes"
      help="Lo gastado en lo que va de mes, cómo acabaría el mes si sigue así (proyección) y con qué se compara: el presupuesto mensual del acuerdo o, si no hay, la suma de los presupuestos diarios. Incluye días que aún no cuentan."
      footer={{ href: mesHref(accountId, 'cierre'), label: 'Ver el mes' }}
    >
      {!p ? (
        <Empty>Aún no hay datos de gasto de este mes para esta cuenta.</Empty>
      ) : (
        <>
          <p className="text-2xl font-semibold leading-tight tabular-nums tracking-tight">{money(p.spent, currency)}</p>
          <p className="text-xs text-muted-foreground">gasto operativo del mes · incluye días que aún no cuentan</p>
          {p.reference && p.spentBar !== null && (
            <div
              role="img"
              aria-label={`Gastado ${p.spentBar} % de ${refWord}${p.projectedBar === null ? '' : `; la proyección llega al ${p.projectedBar} %${p.deviation && p.over ? ' o más' : ''}`}`}
              className="relative mt-3 h-2.5 w-full overflow-hidden rounded-full bg-muted"
            >
              {p.projectedBar !== null && <div className="absolute inset-y-0 left-0 rounded-full border border-brand bg-brand/30" style={{ width: `${p.projectedBar}%` }} />}
              <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${p.spentBar}%` }} />
            </div>
          )}
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Proyección a fin de mes</dt>
              <dd className="tabular-nums">{p.projection === null ? p.note : money(p.projection, currency)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Referencia{refWord ? ` (${refWord})` : ''}</dt>
              <dd className="tabular-nums">{p.reference ? money(p.reference.amount, currency) : 'sin referencia'}</dd>
            </div>
            {p.deviation && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Ritmo</dt>
                <dd className="font-medium tabular-nums">
                  {p.deviation} · {p.deviation.startsWith('0') ? 'en línea con' : p.over ? 'por encima de' : 'por debajo de'} {refWord}
                </dd>
              </div>
            )}
          </dl>
          {p.projection !== null && row?.paceHasta && <p className="mt-1 text-xs text-muted-foreground">Con datos hasta el {day(row.paceHasta)}.</p>}
        </>
      )}
    </Panel>
  );
}

// --- Qué ha cambiado -----------------------------------------------------------------------------------------------------

export function CampaignChangesCard({ w, accountId, currency, per }: { w: PanelWhy | null; accountId: string; currency: string | null; /** Periodo del selector de fechas (sin él, los últimos 30 días). */ per?: PanelRange | null }) {
  const compare = Boolean(w && !w.gap && w.hasPrev);
  const rows = w ? campaignChanges(w.campaigns, { compare, currency }) : [];
  const shown = rows.slice(0, PANEL_CAMPAIGN_ROWS);
  return (
    <Panel
      title="Campañas: cambio frente al periodo anterior"
      help="Gasto y conversiones de cada campaña frente al periodo anterior, sin los 2 últimos días (aún reciben conversiones). Con menos de 10 conversiones antes, el cambio va en unidades."
      footer={{ href: withPeriod(`/dashboard/ads/cuentas/${accountId}/porque?m=conversiones&p=30`, per?.q), label: 'Ver el mismo periodo en «¿por qué?»' }}
    >
      {!w ? (
        <Unavailable />
      ) : rows.length === 0 ? (
        <Empty>Ninguna campaña ha gastado en {w.periodLabel}.</Empty>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th scope="col" className={TH}>Campaña</th>
                  <th scope="col" className={cn(TH, 'pl-3 text-right')}>Gasto</th>
                  <th scope="col" className={cn(TH, 'pl-2 text-right')}>Cambio</th>
                  <th scope="col" className={cn(TH, 'pl-3 text-right')}>Conv.</th>
                  <th scope="col" className={cn(TH, 'pl-2 text-right')}>Cambio</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id} className="border-t">
                    <th scope="row" className="max-w-[14rem] truncate py-1.5 text-left font-medium">{c.name}</th>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">{money(c.cost, currency)}</td>
                    <td className="whitespace-nowrap py-1.5 pl-2 text-right"><Change c={c.costChange} what="gasto" /></td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">{formatMetric('decimal', c.conversions)}</td>
                    <td className="whitespace-nowrap py-1.5 pl-2 text-right"><Change c={c.convChange} tone={c.convTone} what="conversiones" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Note>
            {[rows.length > shown.length ? `+${plural(rows.length - shown.length, 'campaña')}` : null, w.periodLabel, compare ? null : w.gap ? 'sin comparar: días sin datos' : 'sin comparar: no se pudo leer el periodo anterior'].filter(Boolean).join(' · ')}
          </Note>
        </>
      )}
    </Panel>
  );
}

export function WhyMiniCard({ w, accountId, currency, per }: { w: PanelWhy | null; accountId: string; currency: string | null; /** Periodo del selector de fechas (sin él, los últimos 30 días). */ per?: PanelRange | null }) {
  const [result, ...factors] = w?.chain ?? [];
  return (
    <Panel
      title="¿Por qué han cambiado las conversiones?"
      help="El resultado y, debajo, los factores que lo explican (demanda o impresiones, CTR y tasa de conversión). «Pesa» = su cambio supera el ruido normal; «normal» = no se puede afirmar que haya cambiado."
      footer={{ href: withPeriod(`/dashboard/ads/cuentas/${accountId}/porque?m=conversiones&p=30`, per?.q), label: 'Ver la explicación completa' }}
    >
      {!w ? (
        <Unavailable />
      ) : !result ? (
        <Empty>
          {w.gap ? 'No se compara: hay días sin datos.' : 'Aún no hay dos periodos completos de datos.'} Periodo: {w.periodLabel}.
        </Empty>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-medium">{result.label}:</span>{' '}
            <span className="tabular-nums">
              {formatMetric(result.kind, result.before, currency)} → {formatMetric(result.kind, result.after, currency)}
            </span>
            {result.change && <span className="ml-1.5 font-semibold tabular-nums">{result.change}</span>}
          </p>
          <ul className="mt-2 space-y-1.5 border-l-2 pl-3">
            {factors.map((f) => (
              <li key={f.key} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span>{f.label}</span>
                <span className="tabular-nums">
                  {f.change ?? 'sin dato'}{' '}
                  <span className={cn('text-xs', f.significant ? 'font-semibold text-foreground' : 'text-muted-foreground')}>· {f.significant ? 'pesa' : 'normal'}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

export function ChangesCard({ groups, accountId, per }: { groups: PanelChangeGroup[] | null; accountId: string; /** Periodo del selector de fechas (sin él, los últimos 30 días). */ per?: PanelRange | null }) {
  const pw = panelWords(per);
  const s = groups ? changeSummary(groups) : null;
  return (
    <Panel
      title="Cambios en la cuenta"
      help={`Cuántos cambios recoge el historial de Google Ads en ${pw.last} (los haga la agencia, el cliente o Google) y de qué tipo son los más frecuentes.`}
      footer={{ href: resumenHref(accountId, 'revision', 'cambios'), label: 'Ver la línea de tiempo en Revisión' }}
    >
      {!s ? (
        <Unavailable />
      ) : s.total === 0 ? (
        <Empty>El historial descargado no tiene ningún cambio en {pw.last}.</Empty>
      ) : (
        <>
          <p className="text-2xl font-semibold leading-tight tabular-nums tracking-tight">{num(s.total, 0)}</p>
          <p className="text-xs text-muted-foreground">{s.total === 1 ? 'cambio' : 'cambios'} {pw.within}</p>
          <ul className="mt-3 space-y-2">
            {s.top.map((t) => (
              <li key={t.label} className="text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">{t.label}</span>
                  <span className="shrink-0 tabular-nums">
                    {num(t.n, 0)} <span className="text-xs text-muted-foreground">· {t.pct} %</span>
                  </span>
                </div>
                <Bar pct={t.pct} label={`${t.label}: ${t.n} de ${s.total} cambios`} className="mt-1" />
              </li>
            ))}
          </ul>
          {s.others > 0 && <Note>Y {plural(s.others, 'cambio')} de otros tipos.</Note>}
        </>
      )}
    </Panel>
  );
}

// --- Por dispositivo y red -----------------------------------------------------------------------------------------------

function SplitBody({ split, currency }: { split: SegmentSplit; currency: string | null }) {
  return (
    <>
      <div className="space-y-2.5">
        <div>
          <p className="mb-1 flex justify-between text-xs text-muted-foreground">
            <span>Gasto</span>
            <span className="tabular-nums">{money(split.totalCost, currency)}</span>
          </p>
          <StackedBar parts={split.cost} label="Reparto del gasto" />
        </div>
        <div>
          <p className="mb-1 flex justify-between text-xs text-muted-foreground">
            <span>Impresiones</span>
            <span className="tabular-nums">{num(split.totalImpressions, 0)}</span>
          </p>
          <StackedBar parts={split.impressions} label="Reparto de las impresiones" />
        </div>
      </div>
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr>
            <th scope="col" className={TH}><span className="sr-only">Tramo</span></th>
            <th scope="col" className={cn(TH, 'text-right')}>Gasto</th>
            <th scope="col" className={cn(TH, 'pl-3 text-right')}>Impr.</th>
          </tr>
        </thead>
        <tbody>
          {split.cost.map((p, i) => (
            <tr key={`${i}-${p.label}`} className="border-t">
              <th scope="row" className="py-1 text-left font-normal">
                <span className={cn('mr-2 inline-block size-2.5 rounded-sm align-baseline', PART_BG[i % PART_BG.length])} aria-hidden />
                {p.label}
              </th>
              <td className="py-1 text-right tabular-nums">{p.pct} %</td>
              <td className="py-1 pl-3 text-right tabular-nums">{split.impressions[i]?.pct ?? 0} %</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function SegmentCard({ which, s, accountId, currency, per }: { which: 'devices' | 'networks'; s: PanelSegments | null; accountId: string; currency: string | null; per?: PanelRange | null }) {
  const pw = panelWords(per);
  const split = s?.state === 'ok' ? segmentSplits(s.rows)[which] : null;
  const devices = which === 'devices';
  return (
    <Panel
      title={devices ? 'Dispositivos' : 'Redes'}
      help={
        devices
          ? `Cómo se reparten el gasto y las impresiones de ${pw.last} entre móvil, ordenador, tableta y televisión. Si un dispositivo se lleva mucho más gasto que impresiones, sus clics salen más caros.`
          : `Cómo se reparten el gasto y las impresiones de ${pw.last} entre la búsqueda de Google, sus socios de búsqueda, Display y YouTube.`
      }
      footer={{ href: withPeriod(perfHref(accountId, 'dispositivos', 30), per?.q), label: 'Ver en Rendimiento' }}
    >
      {!s ? (
        <Unavailable />
      ) : s.state !== 'ok' ? (
        <Empty>Aún no se ha descargado el detalle por dispositivo y red.</Empty>
      ) : !split || split.cost.length === 0 ? (
        <Empty>Sin gasto ni impresiones por dispositivo y red en {pw.last}.</Empty>
      ) : (
        <>
          <SplitBody split={split} currency={currency} />
        </>
      )}
    </Panel>
  );
}
export function DevicesCard(p: { s: PanelSegments | null; accountId: string; currency: string | null; per?: PanelRange | null }) {
  return <SegmentCard which="devices" {...p} />;
}
export function NetworksCard(p: { s: PanelSegments | null; accountId: string; currency: string | null; per?: PanelRange | null }) {
  return <SegmentCard which="networks" {...p} />;
}

// Tramo «Redes sin reconocer»: gris, para que no se confunda con ninguna red conocida.
const UNKNOWN_BG = 'bg-muted-foreground';

/**
 * Canales de Máximo rendimiento: cómo se reparten gasto, impresiones y conversiones de esas campañas entre redes. Si la cuenta
 * no tiene campañas de ese tipo, una sola línea (no una tarjeta vacía de media pantalla). Si Google lo da todo como «varias
 * redes», se dice y no se pinta un reparto.
 */
export function PmaxChannelsCard({ x, accountId, currency, per, className }: { x: PanelPmax | null; accountId: string; currency: string | null; /** Periodo del selector de fechas (sin él, los últimos 30 días). */ per?: PanelRange | null; className?: string }) {
  const pw = panelWords(per);
  if (x?.state === 'sin_pmax') {
    return (
      <p className={cn('text-xs text-muted-foreground', className)} data-tarjeta="canales-pmax">
        Sin campañas de Máximo rendimiento.
      </p>
    );
  }
  const c = x?.state === 'ok' ? pmaxChannels(x.rows) : null;
  const colors = c?.kind === 'reparto' ? c.parts.map((p, i) => (p.known ? PART_BG[i % PART_BG.length] : UNKNOWN_BG)) : [];
  const withConv = c?.kind === 'reparto' && c.totals.conversions > 0;
  const of = (which: 'cost' | 'impressions' | 'conversions') => (c?.kind === 'reparto' ? c.parts.map((p) => ({ label: p.label, pct: p.pct[which] })) : []);
  const totalsLine = (t: { cost: number; impressions: number; conversions: number }) => `${money(t.cost, currency)} de gasto, ${num(t.impressions, 0)} impresiones y ${formatMetric('decimal', t.conversions)} conversiones`;
  return (
    <Panel
      title="Canales de Máximo rendimiento"
      help={`Reparto de gasto, impresiones y conversiones de Máximo rendimiento por red en ${pw.last}. Si Google no separa las redes, no se pinta reparto.`}
      footer={{ href: withPeriod(perfHref(accountId, 'dispositivos', 30), per?.q), label: 'Ver «Dispositivos y redes» en Rendimiento' }}
      className={className}
    >
      {!x ? (
        <Unavailable />
      ) : x.state !== 'ok' ? (
        <Empty>Aún no se ha descargado el reparto por redes de Máximo rendimiento.</Empty>
      ) : !c || c.kind === 'vacio' ? (
        <Empty>
          {x.campaigns === 1 ? 'La campaña de Máximo rendimiento no tiene' : `Las ${num(x.campaigns, 0)} campañas de Máximo rendimiento no tienen`} gasto ni impresiones en {pw.last}.
        </Empty>
      ) : c.kind === 'mixto' ? (
        <>
          <p className="text-sm">
            Google da {c.mixedPct >= 100 ? `${c.byCost ? 'todo el gasto' : 'todas las impresiones'}` : `el ${c.mixedPct} % ${c.byCost ? 'del gasto' : 'de las impresiones'}`} como «varias redes»: sin reparto.
          </p>
          <Note>
            En {pw.last}: {totalsLine(c.totals)} en {plural(x.campaigns, 'campaña')} de Máximo rendimiento.
          </Note>
        </>
      ) : (
        <>
          <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
            <div className="space-y-2.5">
              <div>
                <p className="mb-1 flex justify-between text-xs text-muted-foreground">
                  <span>Gasto</span>
                  <span className="tabular-nums">{money(c.totals.cost, currency)}</span>
                </p>
                {c.totals.cost > 0 ? <StackedBar parts={of('cost')} colors={colors} label="Reparto del gasto de Máximo rendimiento" /> : <p className="text-xs text-muted-foreground">Sin gasto en el periodo.</p>}
              </div>
              <div>
                <p className="mb-1 flex justify-between text-xs text-muted-foreground">
                  <span>Impresiones</span>
                  <span className="tabular-nums">{num(c.totals.impressions, 0)}</span>
                </p>
                {c.totals.impressions > 0 ? <StackedBar parts={of('impressions')} colors={colors} label="Reparto de las impresiones de Máximo rendimiento" /> : <p className="text-xs text-muted-foreground">Sin impresiones en el periodo.</p>}
              </div>
              <div>
                <p className="mb-1 flex justify-between text-xs text-muted-foreground">
                  <span>Conversiones</span>
                  <span className="tabular-nums">{formatMetric('decimal', c.totals.conversions)}</span>
                </p>
                {withConv ? <StackedBar parts={of('conversions')} colors={colors} label="Reparto de las conversiones de Máximo rendimiento" /> : <p className="text-xs text-muted-foreground">Sin conversiones en el periodo.</p>}
              </div>
            </div>
            <table className="w-full self-start text-sm">
              <thead>
                <tr>
                  <th scope="col" className={TH}>Red</th>
                  <th scope="col" className={cn(TH, 'text-right')}>Gasto</th>
                  <th scope="col" className={cn(TH, 'pl-3 text-right')}>Impr.</th>
                  {withConv && <th scope="col" className={cn(TH, 'pl-3 text-right')}>Conv.</th>}
                </tr>
              </thead>
              <tbody>
                {c.parts.map((p, i) => (
                  <tr key={`${i}-${p.label}`} className="border-t">
                    <th scope="row" className="py-1 text-left font-normal">
                      <span className={cn('mr-2 inline-block size-2.5 rounded-sm align-baseline', colors[i])} aria-hidden />
                      {p.label}
                    </th>
                    <td className="py-1 text-right tabular-nums">{c.totals.cost > 0 ? `${p.pct.cost} %` : '—'}</td>
                    <td className="py-1 pl-3 text-right tabular-nums">{c.totals.impressions > 0 ? `${p.pct.impressions} %` : '—'}</td>
                    {withConv && <td className="py-1 pl-3 text-right tabular-nums">{p.pct.conversions} %</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.unknown.length > 0 && (
            <Note>
              {/* Ningún código de Google en crudo (tanda 2): se suman como «Otras redes»; el código queda en data-red. */}
              <span data-red={c.unknown.map((u) => u.network).join(',')}>
                Otras redes: {money(c.unknown.reduce((s, u) => s + u.cost, 0), currency)} · {formatMetric('decimal', c.unknown.reduce((s, u) => s + u.conversions, 0))} conv.
              </span>
            </Note>
          )}
          {c.mixedPct !== null && (
            <Note>
              {c.mixedPct} % {c.byCost ? 'del gasto' : 'de las impresiones'} en «varias redes», sin repartir.
            </Note>
          )}
          <Note>
            {plural(x.campaigns, 'campaña')} de Máximo rendimiento · {pw.last}.
          </Note>
        </>
      )}
    </Panel>
  );
}

// --- Columna derecha -----------------------------------------------------------------------------------------------------

const AUDIT_PARTS = [
  { key: 'mal', word: 'a corregir', bg: 'bg-destructive' },
  { key: 'confirmar', word: 'por confirmar en la ficha', bg: 'bg-warning-strong' },
  { key: 'noComprobado', word: 'sin comprobar', bg: 'bg-muted-foreground' },
  { key: 'bien', word: 'bien', bg: 'bg-success' }
] as const;

export function AuditPanel({ a, accountId }: { a: PanelAudit | null; accountId: string }) {
  const c = a?.date ? auditCard(a) : null;
  return (
    <Panel
      title="Auditoría"
      help="Controles de la auditoría de higiene vigente: bien, a corregir, por confirmar y sin comprobar."
      footer={{ href: resumenHref(accountId, 'revision', 'dinero'), label: 'Ver la auditoría en Revisión' }}
    >
      {!a ? (
        <Unavailable />
      ) : !c || c.total === 0 ? (
        <Empty>Esta cuenta aún no tiene auditoría. Se lanza desde la vista Revisión.</Empty>
      ) : (
        <>
          <p className="text-2xl font-semibold leading-tight tabular-nums tracking-tight">
            {num(c.bien, 0)} <span className="text-sm font-medium text-muted-foreground">de {num(c.total, 0)} controles bien</span>
          </p>
          <p className="text-xs text-muted-foreground">auditoría del {day(a.date)}</p>
          <div className="mt-3">
            <StackedBar parts={AUDIT_PARTS.map((p) => ({ label: p.word, pct: c.pct[p.key] }))} colors={AUDIT_PARTS.map((p) => p.bg)} label="Reparto de los controles de la auditoría" />
          </div>
          <ul className="mt-2 space-y-0.5 text-sm">
            {AUDIT_PARTS.filter((p) => c[p.key] > 0).map((p) => (
              <li key={p.key} className="flex items-center gap-2">
                <span className={cn('size-2.5 rounded-sm', p.bg)} aria-hidden />
                <span className="font-semibold tabular-nums">{num(c[p.key], 0)}</span>
                <span className="text-muted-foreground">{p.word}</span>
              </li>
            ))}
          </ul>
          {c.regressed > 0 && <p className="mt-2 text-xs font-medium text-destructive">{c.regressed === 1 ? '1 punto ya corregido ha reaparecido.' : `${num(c.regressed, 0)} puntos ya corregidos han reaparecido.`}</p>}
          {a.top.length > 0 && (
            <>
              <p className="mt-3 text-xs font-medium text-muted-foreground">A corregir primero</p>
              <ul className="mt-1 space-y-1.5 text-sm">
                {a.top.map((i) => (
                  <li key={i.id} className="leading-snug">
                    <span className="font-medium">{i.label}:</span> {i.title}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Panel>
  );
}

/**
 * Recomendaciones de Google: el nivel de optimización en grande (dejando claro qué mide) y las pendientes cribadas con el
 * criterio de la auditoría. Es la última foto semanal: no depende del periodo del selector de fechas.
 */
export function RecommendationsPanel({ r, accountId, now, account }: { account?:{id:string;name:string;simulated:boolean}; r: PanelRecommendations | null; accountId: string; /** Momento de la carga (ISO). */ now: string }) {
  const c = r?.state === 'ok' ? recommendationsCard(r, now) : null;
  return (
    <Panel
      title="Recomendaciones de Google"
      help="El nivel de optimización de Google mide cuánto se siguen sus recomendaciones, no el rendimiento. Debajo, las pendientes cribadas: higiene (revisar antes de aplicar), gasto (descartar con motivo) y otras. Foto semanal."
      footer={{ href: resumenHref(accountId, 'revision', 'dinero'), label: 'Ver el cribado en la auditoría' }}
    >
      {!r ? (
        <Unavailable />
      ) : r.state === 'sin_descargar' ? (
        <Empty>Aún no se han descargado las recomendaciones de Google de esta cuenta.</Empty>
      ) : r.state === 'no_comprobado' ? (
        <Empty>
          Sin comprobar: la descarga del {day(r.at)} falló. Se reintenta con la próxima auditoría.
        </Empty>
      ) : !c ? null : (
        <>
          {c.scorePct !== null ? (
            <>
              <p className="text-2xl font-semibold leading-tight tabular-nums tracking-tight">
                {c.scorePct} % <span className="text-sm font-medium text-muted-foreground">de nivel de optimización</span>
              </p>
              <Bar pct={c.scorePct} label={`Nivel de optimización de Google: ${c.scorePct} %`} className="mt-2" />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Sin nivel de optimización de Google.</p>
          )}
          {c.total === 0 ? (
            <p className="mt-3 text-sm">Sin recomendaciones pendientes.</p>
          ) : (
            <>
              <p className="mt-3 text-xs font-medium text-muted-foreground">{plural(c.total, 'recomendación pendiente', 'recomendaciones pendientes')}, cribadas</p>
              <ul className="mt-1 space-y-2.5 text-sm">
                {c.groups.map((g) => (
                  <li key={g.key}>
                    <p className="flex items-baseline justify-between gap-3">
                      <span className="font-medium">
                        {g.title} <span className="text-xs font-normal text-muted-foreground">· {account && g.key==='util'?'revisar antes de aplicar':g.hint}</span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{num(g.total, 0)}</span>
                    </p>
                    {g.total === 0 ? (
                      <p className="text-xs text-muted-foreground">{g.key === 'util' ? 'Nada de higiene pendiente.' : 'Ninguna.'}</p>
                    ) : (
                      <ul className="mt-0.5 space-y-0.5">
                        {/* Recorte del 12 dic (R7): un tipo sin traducción no enseña la constante de Google; se suma en «Otros tipos». */}
                        {g.types.filter((t) => !RAW_CODE.test(t.label)).slice(0, PANEL_REC_ROWS).map((t) => (
                          <li key={t.label} className="flex items-baseline justify-between gap-3 text-muted-foreground">
                            <div className="min-w-0 break-words">{t.label}
                              {account && !c.stale && g.key==='util' && <PpcContext account={account}
                                allowed={r.types.filter(x=>x.n>0 && recLabel(x.type)===t.label).flatMap(x=>googleChange(x.type))}
                                label="Revisar propuesta" source={{title:t.label,lines:[
                                  `Google Ads · ${day(r.at)} · ${t.n} pendientes en la cuenta`,
                                  'Google solo indica el tipo de recomendación. Verifica la campaña y el recurso antes de preparar tu cambio.'
                                ]}}/>}
                            </div>
                            <span className="shrink-0 text-xs tabular-nums">{num(t.n, 0)}</span>
                          </li>
                        ))}
                        {(() => {
                          const named = g.types.filter((t) => !RAW_CODE.test(t.label));
                          const raw = g.types.filter((t) => RAW_CODE.test(t.label)).reduce((a, t) => a + t.n, 0);
                          const more = Math.max(0, named.length - PANEL_REC_ROWS);
                          return more > 0 || raw > 0 ? <li className="text-xs text-muted-foreground">{[more > 0 ? `+${plural(more, 'tipo')}` : null, raw > 0 ? `otros tipos · ${num(raw, 0)}` : null].filter(Boolean).join(' · ')}</li> : null;
                        })()}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          <Note>
            Foto del {day(r.at)} · semanal{c.stale ? <span className="text-warning-strong"> · antigua</span> : null}
          </Note>
        </>
      )}
    </Panel>
  );
}

const QS_WORD: Record<Tone, string> = { good: 'bueno', warn: 'normal', bad: 'pobre', neutral: '', none: '' };
const QS_BAND_BG = ['bg-destructive', 'bg-warning-strong', 'bg-success'];
// Componentes: por encima de la media (verde), en la media (gris) y por debajo (rojo), con su porcentaje escrito.
const QS_COMPONENT_BG = ['bg-success', 'bg-muted-foreground', 'bg-destructive'];

export function QualityPanel({ q, accountId }: { q: PanelQuality | null; accountId: string }) {
  const c = q && q.rows.length ? qualityCard(q.rows) : null;
  const tone = qsTone(c?.avg ?? null);
  return (
    <Panel
      title="Nivel de calidad"
      help="Media ponderada por impresiones. Tramos: 1-3 pobre, 4-6 normal, 7-10 bueno."
      footer={{ href: perfHref(accountId, 'palabras', 30), label: 'Ver la nota de cada palabra' }}
    >
      {!q ? (
        <Unavailable />
      ) : !c ? (
        <Empty>Aún no hay ninguna foto del nivel de calidad.</Empty>
      ) : c.avg === null ? (
        <Empty>Foto del {day(q.day)}: {plural(c.total, 'palabra', 'palabras')}, ninguna con nota de Google.</Empty>
      ) : (
        <>
          <p className="text-2xl font-semibold leading-tight tabular-nums tracking-tight">
            <span className={TONE_TEXT[tone]}>{formatMetric('qs', c.avg)}</span> <span className="text-sm font-medium text-muted-foreground">de 10 · {QS_WORD[tone]}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {c.byImpressions ? '' : 'media por palabra · '}{c.withQs} de {plural(c.total, 'palabra', 'palabras')} con nota · foto del {day(q.day)}
          </p>
          <div className="mt-3">
            <StackedBar parts={c.bands.map((b) => ({ label: `nota ${b.label}`, pct: b.pct }))} colors={QS_BAND_BG} label={`Reparto por tramos${c.byImpressions ? ' (por impresiones)' : ''}`} />
          </div>
          <ul className="mt-2 space-y-0.5 text-sm">
            {c.bands.map((b, i) => (
              <li key={b.key} className="flex items-center gap-2">
                <span className={cn('size-2.5 rounded-sm', QS_BAND_BG[i])} aria-hidden />
                <span className="w-12 font-semibold tabular-nums">{b.pct} %</span>
                <span className="text-muted-foreground">
                  nota {b.label} ({['pobre', 'normal', 'bueno'][i]}) · {plural(b.keywords, 'palabra', 'palabras')}
                </span>
              </li>
            ))}
          </ul>
          {c.components.length > 0 && (
            <div className="mt-3 space-y-2.5 border-t pt-3">
              {c.components.map((k) => (
                <div key={k.key}>
                  <p className="text-sm font-medium">{k.label}</p>
                  <StackedBar
                    parts={[
                      { label: 'por encima de la media', pct: k.above },
                      { label: 'en la media', pct: k.average },
                      { label: 'por debajo de la media', pct: k.below }
                    ]}
                    colors={QS_COMPONENT_BG}
                    label={k.label}
                  />
                  <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                    por encima {k.above} % · en la media {k.average} % · <span className={cn(k.below >= 50 && 'font-medium text-destructive')}>por debajo {k.below} %</span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

const shortUrl = (u: string) => u.replace(/^https?:\/\//i, '').replace(/\/$/, '');

export function LandingPanel({ rows, accountId, currency, now }: { rows: PanelLanding[] | null; accountId: string; currency: string | null; /** Momento de la carga (ISO). */ now: string }) {
  const c = rows ? landingCard(rows, now) : null;
  const last = c?.lastCheckedAt ? `Última comprobación: ${when(c.lastCheckedAt, new Date(now))}${c.stale ? ' · antigua' : ''}` : null;
  return (
    <Panel
      title="Páginas de destino"
      help="Páginas con gasto en 7 días, comprobadas en horario de servicio. Con problema: no responde dos veces seguidas o ha perdido el formulario. Las que bloquean robots quedan sin comprobar."
      footer={{ href: resumenHref(accountId, 'estado', 'reglas'), label: 'Ver la vigilancia de la cuenta' }}
    >
      {!c ? (
        <Unavailable />
      ) : c.watched === 0 ? (
        <Empty>Aún no hay páginas de destino con gasto.</Empty>
      ) : c.checked === 0 ? (
        <Empty>
          {c.pending > 0 ? `${plural(c.pending, 'página')} con gasto, aún sin comprobar.` : `Ninguna de las ${plural(c.watched, 'página')} con gasto se ha podido comprobar (bloquean a los robots).`}
          {last ? ` ${last}` : ''}
        </Empty>
      ) : (
        <>
          <p className="text-2xl font-semibold leading-tight tabular-nums tracking-tight">
            <span className={c.tone === 'bad' ? 'text-destructive' : c.tone === 'good' ? 'text-success' : undefined}>{num(c.problems.length, 0)}</span>{' '}
            <span className="text-sm font-medium text-muted-foreground">
              con problema de {plural(c.checked, 'comprobada')}
            </span>
          </p>
          <Bar pct={Math.round((c.problems.length / c.checked) * 100)} tone={c.tone} label={`${c.problems.length} de ${c.checked} páginas comprobadas tienen problema`} className="mt-2" />
          {c.problems.length > 0 ? (
            <ul className="mt-3 space-y-2 text-sm">
              {c.problems.slice(0, PANEL_LANDING_ROWS).map((p) => (
                <li key={p.url} className="min-w-0">
                  <span className="block truncate font-medium">{shortUrl(p.url)}</span>
                  <span className="text-xs text-destructive">{p.reason}</span>
                  <span className="text-xs text-muted-foreground"> · {money(p.cost7d, currency)} en 7 días</span>
                </li>
              ))}
            </ul>
          ) : c.toConfirm > 0 ? (
            <p className="mt-2 text-sm">
              {c.ok === 1 ? '1 responde bien' : `${num(c.ok, 0)} responden bien`}, {c.toConfirm === 1 ? '1 falló una vez' : `${num(c.toConfirm, 0)} fallaron una vez`} (por confirmar)
            </p>
          ) : c.stale ? (
            <p className="mt-2 text-sm">Todas las comprobadas respondían bien en la última comprobación.</p>
          ) : (
            <p className="mt-2 text-sm text-success">Todas las comprobadas responden bien.</p>
          )}
          <Note>
            {[
              c.problems.length > PANEL_LANDING_ROWS ? `+${num(c.problems.length - PANEL_LANDING_ROWS, 0)} con problema` : null,
              c.problems.length > 0 && c.toConfirm > 0 ? `${num(c.toConfirm, 0)} por confirmar` : null,
              c.unverifiable > 0 ? `${num(c.unverifiable, 0)} ${c.unverifiable === 1 ? 'bloquea' : 'bloquean'} robots` : null,
              c.pending > 0 ? `${num(c.pending, 0)} sin comprobar` : null,
              last
            ]
              .filter(Boolean)
              .join(' · ')}
          </Note>
        </>
      )}
    </Panel>
  );
}

export function IdeasPanel({ k, q, accountId, currency, per, pending = false, query }: { k: PanelKeywords | null; /** La misma foto que la tarjeta «Nivel de calidad». */ q: PanelQuality | null; accountId: string; currency: string | null; /** Periodo de las cifras (sin él, los últimos 30 días). */ per?: PanelRange | null; /** Sin días maduros: solo se usa la foto de calidad. */ pending?: boolean; /** Lo pedido en el selector, para los enlaces (sin él, el de `per`). */ query?: PeriodQuery }) {
  const pw = pending ? null : panelWords(per);
  const linkQuery = query ?? per?.q;
  const ideas = quickIdeas({ keywords: !pending && k?.state === 'ok' ? k.rows : null, quality: q, currency, since: k?.coverageFrom ?? null, within: pw?.within ?? 'en el periodo' });
  return (
    <Panel
      title="Ideas rápidas"
      help={
        pw
          ? `Datos sueltos de las palabras clave de ${pw.last} y de la última foto del nivel de calidad, calculados por reglas (sin IA). Solo se dice lo que hay datos para afirmar, y con pocos clics o poco gasto no se colorea; son pistas de dónde mirar, no conclusiones.`
          : 'Datos sueltos de la última foto del nivel de calidad, calculados por reglas (sin IA). Son pistas de dónde mirar, no conclusiones.'
      }
      footer={{ href: withPeriod(perfHref(accountId, 'palabras', 30), linkQuery), label: 'Ver palabras clave en Rendimiento' }}
    >
      {!k && !q ? (
        <Unavailable />
      ) : ideas.length === 0 ? (
        <Empty>{pending ? 'Sin pistas de calidad disponibles.' : k?.state === 'ok' ? 'Aún sin datos suficientes de palabras clave para afirmar nada.' : 'Aún sin datos: las ideas salen de las palabras clave y de su nivel de calidad, que todavía no se han descargado o no existen en esta cuenta.'}</Empty>
      ) : (
        <>
          <ul className="space-y-3">
            {ideas.map((i) => (
              <li key={i.key} className="text-sm leading-snug">
                <p>
                  {i.text}
                  {i.key==='gasto_sin_conversiones' && i.pct>0 && <Link className="block py-1 font-medium text-brand underline" href={withPeriod(perfHref(accountId,'palabras',30)+'&revisar=gasto',linkQuery)}>Revisar palabras sin conversiones</Link>}
                  {i.weak && <span className="text-xs text-muted-foreground"> Pocos datos todavía: tómalo como pista.</span>}
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  <Bar pct={i.pct} tone={i.tone} label={i.barLabel} />
                  <span className={cn('w-10 shrink-0 text-right text-xs font-semibold tabular-nums', TONE_TEXT[i.tone === 'neutral' ? 'none' : i.tone])}>{i.pct} %</span>
                </div>
              </li>
            ))}
          </ul>
          {!k && !pending && <Note>No se pudieron cargar las palabras clave: solo sale lo del nivel de calidad.</Note>}
        </>
      )}
    </Panel>
  );
}

// --- El panel ------------------------------------------------------------------------------------------------------------

/** Etiqueta neutral en lugar de unas tarjetas que no aplican (no es un error ni falta de datos; ResumenTop ya lo explica). */
function StateLabel({ children }: { children: React.ReactNode }) {
  return <p className="self-start rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}

export function ResumenPanel({ d, p, canEdit=false }: { canEdit?:boolean; d: AccountDetail; p: ResumenPanelData | null }) {
  const id = d.account.id;
  const cur = p?.currency ?? d.row?.currency ?? d.account.currency;
  if (!p) return <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">No se ha podido cargar el panel de la cuenta. Recarga la página.</p>;
  // Las estadísticas solo con días maduros; lo operativo (ritmo, cambios, salud) se enseña siempre.
  const ready = p.status === 'ready' ? p : null;
  const per = ready?.period ?? null;
  const fresh = ready ? freshnessLine(ready) : null;
  const noComparison = !ready ? NO_MATURE_DAYS_LABEL : !p.maturity.requested.compare ? 'Comparación desactivada' : null;
  return (
    <div className="space-y-2">
    {fresh && (
      <p data-frescura="" className="flex items-center gap-1.5 text-sm font-medium text-warning-strong">
        <TriangleAlert className="size-4 shrink-0" aria-hidden /> {fresh}
      </p>
    )}
    <div className="grid gap-4 lg:grid-cols-3" data-panel="cuenta">
      <div className="min-w-0 space-y-5 lg:col-span-2">
        <div>
          <SectionLabel>Dónde se va el dinero</SectionLabel>
          <div className="grid gap-4 md:grid-cols-2">
            {ready ? <KeywordsCard k={ready.keywords} accountId={id} currency={cur} per={per} /> : <StateLabel>{NO_MATURE_DAYS_LABEL}</StateLabel>}
            <PacePanel row={d.row} accountId={id} currency={cur} />
          </div>
        </div>
        <details className="rounded-xl border bg-card p-3">
          <summary className="cursor-pointer font-semibold">Qué ha cambiado</summary>
          <div className="mt-3">
          <div className="space-y-4">
            {noComparison ? <StateLabel>{noComparison}</StateLabel> : <CampaignChangesCard w={p.why} accountId={id} currency={cur} per={per} />}
            <div className="grid gap-4 md:grid-cols-2">
              {!noComparison && <WhyMiniCard w={p.why} accountId={id} currency={cur} per={per} />}
              {/* Los cambios se cuentan en las fechas pedidas, sin recortar: su rótulo también. */}
              <ChangesCard groups={p.changes} accountId={id} per={p.changesPeriod} />
            </div>
          </div>
          </div>
        </details>
        <details className="rounded-xl border bg-card p-3">
          <summary className="cursor-pointer font-semibold">Por dispositivo y red</summary>
          <div className="mt-3">
          {ready ? (
            <div className="grid gap-4 md:grid-cols-2">
              <DevicesCard s={ready.segments} accountId={id} currency={cur} per={per} />
              <NetworksCard s={ready.segments} accountId={id} currency={cur} per={per} />
              <PmaxChannelsCard x={ready.pmax} accountId={id} currency={cur} per={per} className="md:col-span-2" />
            </div>
          ) : (
            <StateLabel>{NO_MATURE_DAYS_LABEL}</StateLabel>
          )}
          </div>
        </details>
      </div>
      <div className="min-w-0">
        <SectionLabel>Salud de la cuenta</SectionLabel>
        <div className="space-y-4">
          <AuditPanel a={p.audit} accountId={id} />
          <RecommendationsPanel account={canEdit && !d.simulatedMode && !d.account.simulated ? {id,name:d.account.name??d.account.customerIdLabel,simulated:false}:undefined} r={p.recommendations} accountId={id} now={p.now} />
          <QualityPanel q={p.quality} accountId={id} />
          <LandingPanel rows={p.landings} accountId={id} currency={cur} now={p.now} />
          <IdeasPanel k={p.keywords} q={p.quality} accountId={id} currency={cur} per={per} pending={!ready} query={p.maturity.query} />
        </div>
      </div>
    </div>
    </div>
  );
}
