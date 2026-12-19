'use client';

// Rediseño Ads (E2 v2, docs/ads/REDISENO-ADS.md §3 y §9): tabla de rendimiento. Columnas DECLARATIVAS (sin funciones:
// la usan páginas de servidor), una cifra por celda alineada a la derecha, cabecera y primera columna fijas, orden por
// columna, fila de totales (los ratios llegan ya recalculados, nunca sumados), color solo en resultados frente al objetivo y
// en el nivel de calidad, con un signo además del color. La primera celda es un enlace (teclado y lector de pantalla), no
// un clic en la fila. CSV con el exportador común (neutraliza fórmulas, lib/ads/datos-csv.ts).
import { PpcContext } from '../ppc-context';
import { rowChange } from '@/lib/ads/ppc-context';
import type { PerfLevel } from '@/lib/ads/perf-rules';
import { money } from '@/lib/ads/format';
import { useMemo, useState, useRef } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, Download, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatMetric, qsTone, targetTone, TONE_MARK, TONE_SOFT, TONE_TEXT, type MetricKind, type Tone } from '@/lib/ads/metric-rules';
import { toCsv } from '@/lib/ads/datos-csv';
import { InfoTip } from '../info-tip';
import { EXPERT_ASK_EVENT, type ExpertAskEventDetail, type ExpertLevel } from '@/lib/ads/expert-questions';

export type PerfColumn = {
  key: string;
  label: string;
  help?: string;
  /** Tipo de cifra; sin tipo, texto (alineado a la izquierda). */
  kind?: MetricKind;
  /** Color de la celda: CPL frente al objetivo de la tabla, o nivel de calidad por tramos. */
  tone?: 'cplVsTarget' | 'qs';
  /** Columna de texto cuyo valor enlaza a `row[hrefKey]`. */
  hrefKey?: string;
  /** Texto pequeño debajo, desde `row[subKey]` (p. ej. el tipo de campaña). */
  subKey?: string;
  minWidth?: number;
};

export type PerfRow = { id: string } & Record<string, string | number | null | undefined>;

export function PerfTable({
  columns,
  rows,
  totals,
  currency,
  target,
  defaultSort,
  csvName,
  selectedId,
  maxRows = 200,
  empty = 'No hay datos en este periodo.',
  askLevel,
  changes,
  className
}: {
  columns: PerfColumn[];
  rows: PerfRow[];
  totals?: Partial<PerfRow> | null;
  currency?: string | null;
  /** CPL máximo para colorear las columnas `tone: 'cplVsTarget'`. */
  target?: number | null;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  csvName?: string;
  selectedId?: string | null;
  /** Tope de filas visibles («ver todas» las muestra). */
  maxRows?: number;
  empty?: React.ReactNode;
  /** E9c: con nivel, cada fila lleva «preguntar a la IA por esta fila» (abre el panel de la cuenta con la fila elegida). */
  askLevel?: ExpertLevel;
  changes?: {account:{id:string;name:string;simulated:boolean}; level:PerfLevel; period:string};
  className?: string;
}) {
  const [review,setReview] = useState<{id:string;seq:number}>();
  const row = review && rows.find(r=>r.id===review.id);
  const resource = changes && row && rowChange(changes.level,row);
  const changeRef = useRef<HTMLDivElement>(null);
  const askAbout = (r: PerfRow) => {
    if (!askLevel) return;
    const detail: ExpertAskEventDetail = { level: askLevel, rowId: r.id, name: String(r.name ?? r.id) };
    window.dispatchEvent(new CustomEvent(EXPERT_ASK_EVENT, { detail }));
  };
  const [sort, setSort] = useState(defaultSort ?? null);
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (x == null && y == null) return 0;
      if (x == null) return 1; // los vacíos, siempre al final
      if (y == null) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es')) * dir;
    });
  }, [rows, sort]);
  const visible = all ? sorted : sorted.slice(0, maxRows);

  const toneOf = (c: PerfColumn, r: Partial<PerfRow>): Tone => {
    const v = r[c.key];
    if (typeof v !== 'number') return 'none';
    if (c.tone === 'cplVsTarget') return targetTone(v, target, 'max');
    if (c.tone === 'qs') return qsTone(v);
    return 'none';
  };

  const download = () => {
    const csv = toCsv(
      columns.map((c) => c.label),
      sorted.map((r) => columns.map((c) => r[c.key] ?? null)),
      columns.map((c) => (c.kind === 'ratio' || c.kind === 'share' ? 4 : 2))
    );
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${csvName ?? 'google-ads'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const value = (c: PerfColumn, r: Partial<PerfRow>) => (c.kind ? formatMetric(c.kind, typeof r[c.key] === 'number' ? (r[c.key] as number) : null, currency) : (r[c.key] ?? ''));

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
      <div ref={changeRef} tabIndex={-1} className="scroll-mt-24 focus:outline-none">
        {changes && row && resource && <PpcContext key={review?.seq} initiallyOpen label={`Revisar cambio · ${row.name}`}
          {...resource} account={changes.account} source={{title:String(row.name),lines:[
            String(row.sub??''), `${changes.period} · ${row.clicks} clics · ${money(Number(row.cost),currency??null)} · ${row.conversions} conversiones`,
            resource.campaignId?'Revisión manual. Comprueba el estado actual y el objetivo antes de cambiar nada.':'Cifras de la cuenta. Comprueba a qué campaña corresponde antes de elegirla.'
          ].filter(Boolean)}}/>}
      </div>
      <div className="max-h-[70vh] overflow-auto rounded-lg border">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-20 bg-muted">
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
            {visible.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {empty}
                </td>
              </tr>
            )}
            {visible.map((r) => (
              <tr key={r.id} className={cn('group', selectedId === r.id && '[&>td]:bg-accent')}>
                {columns.map((c, i) => {
                  const t = toneOf(c, r);
                  const href = c.hrefKey ? r[c.hrefKey] : null;
                  const sub = c.subKey ? r[c.subKey] : null;
                  const colored = t !== 'none' && t !== 'neutral';
                  return (
                    <td
                      key={c.key}
                      className={cn(
                        'h-10 border-b px-3 tabular-nums',
                        c.kind ? 'whitespace-nowrap text-right' : 'text-left',
                        i === 0 && 'sticky left-0 z-10 bg-card font-medium',
                        colored ? [TONE_SOFT[t], TONE_TEXT[t], 'font-medium'] : 'group-hover:bg-accent/60'
                      )}
                    >
                      {href ? (
                        <Link href={String(href)} className="hover:underline focus-visible:underline">
                          {value(c, r)}
                        </Link>
                      ) : (
                        value(c, r)
                      )}
                      {i===0 && changes && rowChange(changes.level,r) && (
                        <button type="button" className="ml-2 min-h-8 rounded-md border px-2 text-xs font-medium text-brand hover:bg-accent"
                          aria-label={`Preparar cambio · ${r.name}`} onClick={()=>{
                            if(!document.dispatchEvent(new Event('ads:before-change',{cancelable:true})))return;
                            document.dispatchEvent(new Event('ads:open-change'));
                            setReview(prev=>({id:r.id,seq:(prev?.seq??0)+1}));
                            requestAnimationFrame(()=>{changeRef.current?.focus();changeRef.current?.scrollIntoView({block:'start'});});
                          }}>Preparar cambio</button>
                      )}
                      {i === 0 && askLevel && (
                        <button type="button" onClick={() => askAbout(r)} className="ml-1.5 inline-flex rounded p-0.5 align-middle text-brand opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Preguntar a la IA por ${String(r.name ?? r.id)}`} title="Preguntar a la IA por esta fila">
                          <Sparkles className="size-3.5" aria-hidden />
                        </button>
                      )}
                      {colored && TONE_MARK[t] && <span className="ml-1 text-xs" aria-label={t === 'good' ? 'bien' : t === 'warn' ? 'vigilar' : 'mal'}>{TONE_MARK[t]}</span>}
                      {sub && <span className="block text-xs font-normal text-muted-foreground">{sub}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {totals && visible.length > 0 && (
            <tfoot className="sticky bottom-0 z-20 bg-muted">
              <tr>
                {columns.map((c, i) => (
                  <td key={c.key} className={cn('border-t px-3 py-2 text-sm font-semibold tabular-nums', c.kind ? 'text-right' : 'text-left', i === 0 && 'sticky left-0 bg-muted')}>
                    {i === 0 ? 'Total' : c.kind ? value(c, totals) : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {!all && sorted.length > maxRows && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 text-sm font-medium text-brand hover:underline">
          Ver las {sorted.length} filas
        </button>
      )}
    </div>
  );
}
