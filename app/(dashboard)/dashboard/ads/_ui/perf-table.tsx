'use client';

// Rediseño Ads (E2, docs/ads/REDISENO-ADS.md §3-§4): tabla de rendimiento. Una cifra por celda alineada a la derecha,
// cabecera fija, primera columna fija al desplazar, orden por columna, fila de totales, celdas coloreadas (CPL frente al
// objetivo, nivel de calidad) y CSV. El «por qué» de una fila no va en la celda: `onRowClick` abre un panel lateral.
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatMetric, toCsv, TONE_SOFT, TONE_TEXT, type MetricKind, type Tone } from '@/lib/ads/metric-rules';
import { InfoTip } from '../info-tip';

export type PerfColumn = {
  key: string;
  label: string;
  help?: string;
  /** Tipo de cifra; sin tipo, texto (alineado a la izquierda). */
  kind?: MetricKind;
  /** Color de la celda según su valor (p. ej. CPL frente al objetivo). */
  tone?: (row: PerfRow) => Tone;
  /** Contenido propio de la celda (insignias, enlaces). El CSV usa el valor crudo. */
  render?: (row: PerfRow) => React.ReactNode;
  /** Ancho mínimo en px. */
  minWidth?: number;
};

export type PerfRow = { id: string } & Record<string, string | number | null | undefined>;

export function PerfTable({
  columns,
  rows,
  totals,
  currency,
  defaultSort,
  csvName,
  onRowClick,
  selectedId,
  empty = 'No hay datos en este periodo.',
  className
}: {
  columns: PerfColumn[];
  rows: PerfRow[];
  totals?: Partial<PerfRow> | null;
  currency?: string | null;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  csvName?: string;
  onRowClick?: (row: PerfRow) => void;
  selectedId?: string | null;
  empty?: React.ReactNode;
  className?: string;
}) {
  const [sort, setSort] = useState(defaultSort ?? null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    // Los vacíos van siempre al final, se ordene como se ordene.
    return [...rows].sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es')) * dir;
    });
  }, [rows, sort]);

  const download = () => {
    const csv = toCsv(
      columns.map((c) => c.label),
      sorted.map((r) => columns.map((c) => r[c.key] ?? null))
    );
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${csvName ?? 'google-ads'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cell = (c: PerfColumn, r: Partial<PerfRow>, isTotal = false) => {
    if (c.render && !isTotal) return c.render(r as PerfRow);
    const v = r[c.key];
    if (c.kind) return formatMetric(c.kind, typeof v === 'number' ? v : null, currency);
    return v ?? '';
  };

  return (
    <div className={cn('min-w-0', className)}>
      {csvName && (
        <div className="mb-2 flex justify-end">
          <button type="button" onClick={download} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
            <Download className="size-3.5" aria-hidden />
            Descargar CSV
          </button>
        </div>
      )}
      <div className="max-h-[70vh] overflow-auto rounded-lg border">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur">
            <tr>
              {columns.map((c, i) => {
                const active = sort?.key === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    style={c.minWidth ? { minWidth: c.minWidth } : undefined}
                    aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={cn('border-b px-3 py-2 text-xs font-medium text-muted-foreground', c.kind ? 'text-right' : 'text-left', i === 0 && 'sticky left-0 z-30 bg-muted')}
                  >
                    <span className={cn('inline-flex items-center gap-1', c.kind && 'flex-row-reverse')}>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground"
                        onClick={() => setSort(active ? { key: c.key, dir: sort!.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: c.kind ? 'desc' : 'asc' })}
                      >
                        {c.label}
                        {active && (sort!.dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
                      </button>
                      {c.help && <InfoTip label={`Qué es ${c.label}`}>{c.help}</InfoTip>}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {empty}
                </td>
              </tr>
            )}
            {sorted.map((r) => (
              <tr
                key={r.id}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={cn('group', onRowClick && 'cursor-pointer', selectedId === r.id && '[&>td]:bg-accent')}
              >
                {columns.map((c, i) => {
                  const t = c.tone?.(r) ?? 'none';
                  return (
                    <td
                      key={c.key}
                      className={cn(
                        'h-10 border-b px-3 tabular-nums group-hover:bg-accent/60',
                        c.kind ? 'whitespace-nowrap text-right' : 'text-left',
                        i === 0 && 'sticky left-0 z-10 bg-card font-medium group-hover:bg-accent',
                        t !== 'none' && t !== 'neutral' && [TONE_SOFT[t], TONE_TEXT[t], 'font-medium']
                      )}
                    >
                      {cell(c, r)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {totals && sorted.length > 0 && (
            <tfoot className="sticky bottom-0 z-20 bg-muted/95 backdrop-blur">
              <tr>
                {columns.map((c, i) => (
                  <td key={c.key} className={cn('border-t px-3 py-2 text-sm font-semibold tabular-nums', c.kind ? 'text-right' : 'text-left', i === 0 && 'sticky left-0 bg-muted')}>
                    {i === 0 ? 'Total' : cell(c, totals, true)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
