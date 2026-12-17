'use client';

// Google Ads · pestaña «Datos»: piezas de cliente. Descargar el CSV de la tabla visible (se arma en el navegador con lo que
// ya está pintado: sin acciones de servidor), el gráfico de la serie diaria (SVG propio, sin librería, como el de
// Rendimiento: una sola escala, línea de 2 px y la comparación discontinua) y la tabla de campañas ordenable.
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { day as fmtDay, money, NONE, num, pct } from '@/lib/ads/format';
import { lostShort, shareShort, sortByMetric, toCsv, type CsvValue } from '@/lib/ads/datos-csv';
import {
  HOUR_MATRIX_CSV_DECIMALS,
  HOUR_MATRIX_CSV_HEADERS,
  HOUR_MATRIX_METRIC_LABEL,
  HOUR_MATRIX_METRICS,
  HOURLY_CONV_PROVISIONAL,
  hourCellValue,
  hourMatrixCsvRows,
  hourMatrixMax,
  isConversionMetric,
  isPartialCell,
  WEEKDAY_SHORT,
  type HourCellValue,
  type HourMatrix,
  type HourMatrixMetric,
  type HourMatrixMode
} from '@/lib/ads/hour-matrix';
import { STICKY_COL, STICKY_HEAD, TABLE_BOX } from './table-styles';

type MetricKey = 'cost' | 'impressions' | 'clicks' | 'ctr' | 'cpc' | 'conversions' | 'convRate' | 'cpl' | 'share' | 'budgetLost' | 'rankLost';
type MetricValues = Partial<Record<MetricKey, number | null>>;

export function CsvButton({ filename, headers, rows, decimals }: { filename: string; headers: string[]; rows: CsvValue[][]; decimals?: number[] }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={!rows.length}
      onClick={() => {
        const blob = new Blob([toCsv(headers, rows, decimals)], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }}
    >
      <Download aria-hidden /> Descargar CSV
    </Button>
  );
}

const CHART_METRICS: { key: MetricKey; label: string }[] = [
  { key: 'cost', label: 'Gasto' },
  { key: 'clicks', label: 'Clics' },
  { key: 'conversions', label: 'Conversiones' },
  { key: 'convRate', label: 'Tasa de conversión' },
  { key: 'cpl', label: 'CPL' },
  { key: 'impressions', label: 'Impresiones' },
  { key: 'ctr', label: 'CTR' },
  { key: 'cpc', label: 'CPC' },
  { key: 'share', label: 'Cuota' },
  { key: 'budgetLost', label: 'Perdida presupuesto' },
  { key: 'rankLost', label: 'Perdida ranking' }
];

function formatter(key: MetricKey, currency: string | null): (v: number | null) => string {
  if (key === 'cost' || key === 'cpc' || key === 'cpl') return (v) => money(v, currency);
  if (key === 'ctr' || key === 'convRate') return (v) => pct(v, 1);
  if (key === 'budgetLost' || key === 'rankLost') return (v) => lostShort(v);
  if (key === 'share') return (v) => shareShort(v);
  if (key === 'conversions') return (v) => num(v, 1);
  return (v) => num(v, 0);
}

export type ChartDay = { day: string; v: MetricValues | null; prevDay: string | null; p: MetricValues | null; marked: boolean };

/** Serie diaria de una cifra (se elige arriba) frente al mismo día del periodo anterior. Los días sin datos cortan la línea. */
export function DailyChart({ days, currency, compare }: { days: ChartDay[]; currency: string | null; compare: boolean }) {
  const [key, setKey] = useState<MetricKey>('cost');
  const [hover, setHover] = useState<number | null>(null);
  const fmt = formatter(key, currency);
  const pts = days.map((d) => ({ day: d.day, value: d.v ? (d.v[key] ?? null) : null, prevDay: d.prevDay, prev: compare && d.p ? (d.p[key] ?? null) : null, marked: d.marked }));
  const hasPrev = pts.some((p) => p.prev !== null);
  const vals = pts.flatMap((p) => [p.value, p.prev]).filter((v): v is number => v !== null);
  const max = Math.max(['ctr', 'convRate', 'share', 'budgetLost', 'rankLost'].includes(key) ? 0.01 : 1, ...vals) * 1.08;
  const n = pts.length;
  const x = (i: number) => (n <= 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 100 - (v / max) * 100;
  const path = (k: 'value' | 'prev') => {
    let d = '';
    let pen = false;
    pts.forEach((p, i) => {
      const v = p[k];
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)} `;
      pen = true;
    });
    return d.trim();
  };
  const label = CHART_METRICS.find((m) => m.key === key)!.label;
  const every = Math.max(1, Math.ceil(n / 7));
  const h = hover !== null ? pts[hover] : null;
  return (
    <figure className="min-w-0 space-y-2">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Cifra del gráfico" className="flex flex-wrap gap-1">
          {CHART_METRICS.map((m) => (
            <Button key={m.key} type="button" size="sm" variant={m.key === key ? 'default' : 'outline'} aria-pressed={m.key === key} onClick={() => setKey(m.key)}>
              {m.label}
            </Button>
          ))}
        </div>
        <span className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-[var(--chart-2)]" />
            Este periodo
          </span>
          {hasPrev && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed border-muted-foreground/60" />
              Periodo anterior
            </span>
          )}
        </span>
      </figcaption>
      <div
        className="relative h-44 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        tabIndex={0}
        aria-label={`${label} por día: usa las flechas para recorrer los días`}
        onMouseLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((v) => Math.min(n - 1, (v ?? -1) + 1));
          else if (e.key === 'ArrowLeft') setHover((v) => Math.max(0, (v ?? n) - 1));
          else if (e.key === 'Escape') setHover(null);
          else return;
          e.preventDefault();
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" role="img" aria-label={`${label} por día`}>
          {[0.25, 0.5, 0.75].map((g) => (
            <line key={g} x1="0" x2="100" y1={100 - g * 100} y2={100 - g * 100} stroke="var(--border)" strokeOpacity="0.6" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          ))}
          {pts.map((p, i) => (p.marked ? <line key={`m${i}`} x1={x(i)} x2={x(i)} y1="0" y2="100" stroke="var(--brand)" strokeOpacity="0.5" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" /> : null))}
          {hasPrev && <path d={path('prev')} fill="none" stroke="var(--muted-foreground)" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
          <path d={path('value')} fill="none" stroke="var(--chart-2)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2="100" stroke="var(--foreground)" strokeOpacity="0.25" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          <line x1="0" x2="100" y1="100" y2="100" stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        {h && h.value !== null && <span className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-[var(--chart-2)]" style={{ left: `${x(hover!)}%`, top: `${y(h.value)}%` }} />}
        <div className="absolute inset-0 flex">
          {pts.map((p, i) => (
            <div key={p.day} className="h-full flex-1" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
          ))}
        </div>
        {h && (
          <div className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md" style={{ left: `${Math.min(80, Math.max(20, x(hover!)))}%`, transform: 'translate(-50%, calc(-100% - 6px))' }}>
            <div className="font-medium">{fmtDay(h.day, { year: true })}</div>
            <div className="text-muted-foreground">
              {label}: <span className="font-medium text-foreground tabular-nums">{h.value === null ? 'sin datos' : fmt(h.value)}</span>
            </div>
            {hasPrev && h.prevDay && (
              <div className="text-muted-foreground">
                {fmtDay(h.prevDay)}: <span className="tabular-nums">{h.prev === null ? 'sin datos' : fmt(h.prev)}</span>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground" aria-hidden>
        {pts.map((p, i) => (i % every === 0 || i === n - 1 ? <span key={p.day}>{fmtDay(p.day)}</span> : null))}
      </div>
      {/* Recorte del 12 dic (R16): el máximo de la escala, como etiqueta del eje; las marcas, en una leyenda corta. */}
      <p className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>máx. {fmt(max / 1.08)}</span>
        <span>┊ festivo o cambio</span>
      </p>
    </figure>
  );
}

// --- Tabla de campañas ordenable -----------------------------------------------------------------------------------------

export type CampaignTableRow = { nativeId: string; name: string; channel: string | null; status: string | null; href: string; m: Record<MetricKey, number | null> | null };
type SortKey = MetricKey | 'name';

const COLS: { key: SortKey; label: string; num: boolean }[] = [
  { key: 'name', label: 'Campaña', num: false },
  { key: 'cost', label: 'Gasto', num: true },
  { key: 'impressions', label: 'Impresiones', num: true },
  { key: 'clicks', label: 'Clics', num: true },
  { key: 'ctr', label: 'CTR', num: true },
  { key: 'cpc', label: 'CPC', num: true },
  { key: 'conversions', label: 'Conversiones', num: true },
  { key: 'convRate', label: 'Tasa conv.', num: true },
  { key: 'cpl', label: 'CPL', num: true },
  { key: 'share', label: 'Cuota', num: true },
  { key: 'budgetLost', label: 'Perdida presup.', num: true },
  { key: 'rankLost', label: 'Perdida ranking', num: true }
];
const CHANNEL: Record<string, string> = { SEARCH: 'Búsqueda', PERFORMANCE_MAX: 'Máximo rendimiento', DISPLAY: 'Display', VIDEO: 'Vídeo', SHOPPING: 'Shopping', DEMAND_GEN: 'Demand Gen' };
const STATUS: Record<string, string> = { ENABLED: 'activa', PAUSED: 'pausada', REMOVED: 'quitada' };

export function CampaignTable({ rows, currency, filename }: { rows: CampaignTableRow[]; currency: string | null; filename: string }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'cost', dir: 'desc' });
  const sorted = useMemo(() => sortByMetric(rows, sort.key, sort.dir), [rows, sort]);
  const f = (k: MetricKey) => formatter(k, currency);
  const csvRows: CsvValue[][] = sorted.map((r) => [r.name, r.nativeId, CHANNEL[r.channel ?? ''] ?? r.channel, STATUS[r.status ?? ''] ?? r.status, r.m?.cost, r.m?.impressions, r.m?.clicks, r.m?.ctr, r.m?.cpc, r.m?.conversions, r.m?.convRate, r.m?.cpl, r.m?.share, r.m?.budgetLost, r.m?.rankLost]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">La cuota y las pérdidas de cuota solo se muestran para Búsqueda.</p>
        <CsvButton filename={filename} headers={['Campaña', 'Id', 'Tipo', 'Estado', 'Gasto', 'Impresiones', 'Clics', 'CTR', 'CPC', 'Conversiones', 'Tasa de conversión', 'CPL', 'Cuota de impresiones', 'Perdida por presupuesto', 'Perdida por ranking']} rows={csvRows} decimals={[0, 0, 0, 0, 2, 0, 0, 4, 2, 2, 4, 2, 4, 4, 4]} />
      </div>
      <div className={TABLE_BOX}>
        <table className="w-full text-sm">
          <thead className={STICKY_HEAD}>
            <tr>
              {COLS.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={`px-3 py-2 font-medium ${c.num ? 'text-right' : 'sticky left-0 z-20 bg-muted text-left'}`}>
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === 'desc' ? 'asc' : c.key === 'name' && s.key !== 'name' ? 'asc' : 'desc' }))}>
                      {c.label}
                      {active && (sort.dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y">
            {sorted.map((r) => (
              <tr key={r.nativeId}>
                <th scope="row" className={`${STICKY_COL} min-w-40 px-3 py-1.5 text-left font-normal`}>
                  <Link href={r.href} className="underline-offset-2 hover:underline" title="Ver esta campaña por días">
                    {r.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {CHANNEL[r.channel ?? ''] ?? r.channel ?? 'tipo desconocido'} · {STATUS[r.status ?? ''] ?? r.status ?? 'estado desconocido'}
                  </span>
                </th>
                {COLS.slice(1).map((c) => (
                  <td key={c.key} className="px-3 py-1.5 text-right tabular-nums">
                    {r.m ? ((c.key === 'share' || c.key === 'budgetLost' || c.key === 'rankLost') && r.channel !== 'SEARCH' ? <span className="text-muted-foreground">{NONE}</span> : f(c.key as MetricKey)(r.m[c.key as MetricKey])) : NONE}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// --- Matriz día de la semana × hora (ADS-17-DATOS) ---------------------------------------------------------------------

function fmtHourValue(v: HourCellValue, metric: HourMatrixMetric, mode: HourMatrixMode, currency: string | null): string {
  if (v.kind === 'sin_datos') return NONE;
  if (v.kind === 'sin_dato_conversiones') return 'sin dato';
  if (v.kind === 'sin_conversiones') return 'sin conv.';
  if (metric === 'cost' || metric === 'cpl') return money(v.value, currency);
  if (metric === 'conversions') return num(v.value, 1);
  return num(v.value, mode === 'media' ? 1 : 0);
}

/**
 * Matriz hora × día de la semana del periodo, con la cifra que se elija. Las horas van en filas y los días en columnas para
 * que quepa en el móvil (8 columnas). «—»: no se vio ningún día (no es 0). «*»: solo se vieron algunos de sus días. Más
 * intenso = cifra más alta; sin juicio de bueno o malo y sin recomendar excluir.
 */
export function HourMatrixGrid({ matrix, currency, filename }: { matrix: HourMatrix; currency: string | null; filename: string }) {
  const [metric, setMetric] = useState<HourMatrixMetric>('cost');
  const [mode, setMode] = useState<HourMatrixMode>('total');
  const effMode: HourMatrixMode = metric === 'cpl' ? 'total' : mode;
  const max = useMemo(() => hourMatrixMax(matrix, metric, effMode), [matrix, metric, effMode]);
  const csvRows = useMemo(() => hourMatrixCsvRows(matrix), [matrix]);
  const label = HOUR_MATRIX_METRIC_LABEL[metric];
  return (
    <figure className="min-w-0 space-y-2">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {/* ADS-17-DATOS: en el móvil, el rótulo visible deja claro que los botones cambian la cifra de la matriz. */}
          <div role="group" aria-label="Cifra de la matriz" className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs text-muted-foreground" aria-hidden>
              Ver
            </span>
            {HOUR_MATRIX_METRICS.map((k) => (
              <Button key={k} type="button" size="sm" variant={k === metric ? 'default' : 'outline'} aria-pressed={k === metric} onClick={() => setMetric(k)}>
                {HOUR_MATRIX_METRIC_LABEL[k]}
              </Button>
            ))}
          </div>
          {metric !== 'cpl' && (
            <div role="group" aria-label="Total o media" className="flex gap-1">
              <Button type="button" size="sm" variant={mode === 'total' ? 'default' : 'outline'} aria-pressed={mode === 'total'} onClick={() => setMode('total')}>
                Total
              </Button>
              <Button type="button" size="sm" variant={mode === 'media' ? 'default' : 'outline'} aria-pressed={mode === 'media'} onClick={() => setMode('media')}>
                Media por día
              </Button>
            </div>
          )}
        </div>
        <CsvButton filename={filename} headers={HOUR_MATRIX_CSV_HEADERS} rows={csvRows} decimals={HOUR_MATRIX_CSV_DECIMALS} />
      </figcaption>
      {/* ADS-17-DATOS (auditoría de datos): antes de leer conversiones o CPL, siempre a la vista; resaltado al elegirlas. */}
      <p role="note" className={`text-sm ${isConversionMetric(metric) ? 'text-warning-strong' : 'text-muted-foreground'}`}>
        Conversiones y CPL: {HOURLY_CONV_PROVISIONAL}
      </p>
      <div className={TABLE_BOX}>
        <table className="w-full text-xs">
          <caption className="sr-only">
            {label}
            {isConversionMetric(metric) ? ' (provisional, intradía)' : ''} por hora y día de la semana{effMode === 'media' ? ', media por día con datos' : ''}
          </caption>
          <thead className={STICKY_HEAD}>
            <tr>
              <th scope="col" className="sticky left-0 z-20 bg-muted px-2 py-2 text-left font-medium">
                Hora
              </th>
              {matrix.weekdayTotals.map((t) => (
                <th key={t.weekday} scope="col" className="px-2 py-2 text-right font-medium">
                  {WEEKDAY_SHORT[t.weekday]}
                  <span className="block font-normal tabular-nums" aria-label={`${t.daysSeen} de ${t.daysTotal} días con datos`}>
                    {t.daysSeen}/{t.daysTotal} d
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.cells.map((row, h) => (
              <tr key={h} className="border-t">
                <th scope="row" className={`${STICKY_COL} px-2 py-1 text-left font-normal tabular-nums`}>
                  {String(h).padStart(2, '0')}:00
                </th>
                {row.map((c) => {
                  const v = hourCellValue(c.sums, c.daysCovered, metric, effMode);
                  const partial = isPartialCell(c);
                  const share = v.kind === 'valor' && max > 0 ? v.value / max : 0;
                  const text = fmtHourValue(v, metric, effMode, currency);
                  const why = v.kind === 'sin_datos' ? 'sin datos' : v.kind === 'sin_dato_conversiones' ? `sin dato de conversiones, ${c.daysCovered} de ${c.daysTotal} días con datos` : `${text}${isConversionMetric(metric) ? ' provisional' : ''}, ${c.daysCovered} de ${c.daysTotal} días con datos`;
                  return (
                    <td
                      key={c.weekday}
                      className={`px-2 py-1 text-right tabular-nums whitespace-nowrap ${v.kind === 'valor' ? '' : 'text-muted-foreground'}`}
                      style={share > 0 ? { backgroundColor: `color-mix(in oklab, var(--chart-2) ${Math.round(8 + share * 37)}%, transparent)` } : undefined}
                      aria-label={`${WEEKDAY_SHORT[c.weekday]} ${String(h).padStart(2, '0')}:00, ${why}`}
                    >
                      {text}
                      {partial ? '*' : ''}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 bg-muted/30 font-medium">
            <tr>
              <th scope="row" className={`${STICKY_COL} px-2 py-1.5 text-left`}>
                Total
              </th>
              {matrix.weekdayTotals.map((t) => {
                const v = hourCellValue(t.sums, t.daysSeen, metric, effMode);
                return (
                  <td key={t.weekday} className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                    {fmtHourValue(v, metric, effMode, currency)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{NONE} sin datos (no es 0) · «sin dato»: Google no dio las conversiones (no es 0) · * no se vieron todos sus días · color más intenso, cifra más alta</p>
    </figure>
  );
}
