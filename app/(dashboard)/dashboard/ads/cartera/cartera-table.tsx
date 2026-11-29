'use client';

// Tabla de la Cartera de Google Ads: una fila por cuenta seguida, ordenable por cualquier columna. En gris lo que no se
// pudo comprobar (MED-00). Las cifras van en la moneda de cada cuenta: nunca se suman entre monedas.
// U9 (revisión del 29 nov): buscador por cuenta, número o cliente, filtros rápidos y la primera columna fija al desplazar.
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import type { PortfolioRow } from '@/lib/ads/views';
import { checkedCount, cplCell, cplSortValue, cplText } from '@/lib/ads/cpl-display';
import { activeFilters, EMPTY_FILTER, filterPortfolio, type CarteraFilter } from '@/lib/ads/hoy-cartera';

/** P3: las columnas de texto se ordenan de la A a la Z al primer clic; las de cifras, de peor (mayor) a mejor. */
const TEXT_KEYS = new Set<Key>(['name', 'client']);

type Key = 'name' | 'client' | 'spent' | 'pace' | 'cpl' | 'conv7' | 'measurement' | 'findings' | 'audit' | 'change' | 'review' | 'next';

const ACTOR: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: '—' };
const MEAS: Record<PortfolioRow['measurement'], { label: string; tone: 'success' | 'danger' | 'neutral' | 'warning' }> = {
  sana: { label: 'sana', tone: 'success' },
  rota: { label: 'rota', tone: 'danger' },
  sin_datos: { label: 'sin datos para afirmar', tone: 'neutral' },
  no_comprobado: { label: 'no comprobada', tone: 'warning' },
  sin_evaluar: { label: 'sin evaluar', tone: 'neutral' }
};
const MEAS_ORDER: Record<PortfolioRow['measurement'], number> = { rota: 0, no_comprobado: 1, sin_evaluar: 2, sin_datos: 3, sana: 4 };
const money = (v: number | null, cur: string | null) => {
  if (v === null) return '—';
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: v >= 100 ? 0 : 2 });
  } catch {
    return v.toFixed(2);
  }
};
const day = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short' }) : '—');

function value(r: PortfolioRow, k: Key): string | number {
  switch (k) {
    case 'name':
      return r.name.toLowerCase();
    case 'client':
      return `${r.level ?? 'Z'}${(r.clientName ?? 'zzz').toLowerCase()}`;
    case 'spent':
      return r.spentMonth;
    case 'pace':
      return r.paceRatio ?? -1;
    case 'cpl':
      // U4: gastar sin leads es lo peor (va primero al ordenar de peor a mejor); sin datos y sin comprobar, al final.
      return cplSortValue(cplCell(r));
    case 'conv7':
      return r.conv7;
    case 'measurement':
      return MEAS_ORDER[r.measurement];
    case 'findings':
      return r.urgentFindings * 1000 + r.openFindings;
    case 'audit':
      // Primero lo que reapareció, luego lo pendiente (sin auditar o por leer) con más «mal».
      return r.audit.regressed * 10_000 + (r.audit.state === 'leida' ? 0 : 1000) + (r.audit.state === 'sin_auditar' ? 500 : 0) + r.audit.pending;
    case 'change':
      return r.lastChange?.at ?? '';
    case 'review':
      return r.lastReview?.at ?? '';
    case 'next':
      return r.nextReview ?? '0000';
  }
}

export function CarteraTable({ rows }: { rows: PortfolioRow[] }) {
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: 'findings', dir: -1 });
  const [filter, setFilter] = useState<CarteraFilter>(EMPTY_FILTER);
  const levels = useMemo(() => [...new Set(rows.map((r) => r.level).filter((l): l is string => Boolean(l)))].sort(), [rows]);
  const counts = useMemo(
    () => ({
      urgent: rows.filter((r) => r.urgentFindings > 0).length,
      reviewOverdue: rows.filter((r) => r.reviewOverdue).length,
      unchecked: rows.filter((r) => !r.checked).length
    }),
    [rows]
  );
  const sorted = useMemo(() => filterPortfolio(rows, filter).sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
  }), [rows, sort, filter]);
  const nFilters = activeFilters(filter);
  const th = (k: Key, label: string, right = false) => {
    const active = sort.key === k;
    const Icon = active ? (sort.dir === 1 ? ArrowUp : ArrowDown) : ArrowUpDown;
    const first = k === 'name';
    return (
      <th className={`px-3 py-2 font-medium ${right ? 'text-right' : ''} ${first ? 'sticky left-0 z-10 bg-card' : ''}`} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
        <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort({ key: k, dir: active ? (sort.dir === 1 ? -1 : 1) : TEXT_KEYS.has(k) ? 1 : -1 })}>
          {label} <Icon className="size-3" aria-hidden />
        </button>
      </th>
    );
  };
  const chip = (on: boolean, label: string, toggle: () => void) => (
    <Button type="button" size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} className="h-7 rounded-full px-3" onClick={toggle}>
      {label}
    </Button>
  );

  return (
    <div className="-m-5">
      <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
        <label className="relative w-full max-w-72">
          <span className="sr-only">Buscar por cuenta, número o cliente</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" className="h-8 pl-8" placeholder="Buscar cuenta, número o cliente" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        </label>
        {chip(filter.urgent, `Con urgentes (${counts.urgent})`, () => setFilter({ ...filter, urgent: !filter.urgent }))}
        {chip(filter.reviewOverdue, `Revisión vencida (${counts.reviewOverdue})`, () => setFilter({ ...filter, reviewOverdue: !filter.reviewOverdue }))}
        {chip(filter.unchecked, `Sin comprobar (${counts.unchecked})`, () => setFilter({ ...filter, unchecked: !filter.unchecked }))}
        {levels.map((l) =>
          chip(filter.levels.includes(l), `Nivel ${l}`, () => setFilter({ ...filter, levels: filter.levels.includes(l) ? filter.levels.filter((x) => x !== l) : [...filter.levels, l] }))
        )}
        {nFilters > 0 && (
          <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setFilter(EMPTY_FILTER)}>
            <X aria-hidden /> Quitar filtros
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground" role="status">
          {nFilters > 0 ? `${sorted.length} de ${rows.length} cuentas` : `${rows.length} cuentas`}
        </span>
      </div>
      {sorted.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-muted-foreground">
          Ninguna cuenta cumple estos filtros.{' '}
          <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => setFilter(EMPTY_FILTER)}>
            Quitar filtros
          </Button>
        </div>
      ) : (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1220px] text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            {th('name', 'Cuenta')}
            {th('client', 'Cliente y nivel')}
            {th('spent', 'Gasto del mes', true)}
            {th('pace', 'Ritmo', true)}
            {th('cpl', 'CPL 30 días', true)}
            {th('conv7', 'Conv. 7 días', true)}
            {th('measurement', 'Medición')}
            {th('findings', 'Hallazgos', true)}
            {th('audit', 'Auditoría')}
            {th('change', 'Último cambio')}
            {th('review', 'Última revisión')}
            {th('next', 'Próxima')}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const gray = !r.checked;
            const pct = r.paceRatio !== null ? Math.round((r.paceRatio - 1) * 100) : null;
            const fmt = (v: number) => money(v, r.currency);
            const cpl = cplText(cplCell(r), fmt);
            const spent = checkedCount(r.spentMonth, r.checked, fmt);
            const conv7 = checkedCount(r.conv7, r.checked, (v) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 }));
            const found = checkedCount(r.openFindings, r.checked);
            return (
              <tr key={r.accountId} className={gray ? 'border-b bg-muted/40 text-muted-foreground' : 'border-b'} title={gray ? `Sin comprobar: ${r.problems.join(', ')}` : undefined}>
                <td className={`sticky left-0 z-10 border-r px-3 py-2.5 ${gray ? 'bg-muted' : 'bg-card'}`}>
                  <Link href={`/dashboard/ads/cuentas/${r.accountId}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                    {r.name}
                  </Link>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {r.customerIdLabel}
                    {gray && <span className="ml-1">· sin comprobar</span>}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  {r.clientName ? <span>{r.clientName}</span> : <span className="text-muted-foreground">{r.simulated ? 'simulada' : 'sin vincular'}</span>}
                  {r.level ? <Badge className="ml-1.5" tone="outline">Nivel {r.level}</Badge> : r.clientName ? <span className="ml-1.5 text-xs text-muted-foreground">sin nivel</span> : null}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {spent.text}
                  {spent.note && <div className="text-xs text-warning-strong">{spent.note}</div>}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums" title={r.reference ? `Proyección ${money(r.projection, r.currency)} frente a ${money(r.reference.amount, r.currency)} (${r.reference.mode === 'acuerdo' ? 'presupuesto acordado' : 'suma de presupuestos'})` : 'Sin presupuesto de referencia'}>
                  {pct === null ? '—' : (
                    <span className={Math.abs(pct) > 10 ? 'font-medium text-warning-strong' : ''}>
                      {pct > 0 ? '+' : ''}
                      {pct} %
                    </span>
                  )}
                  <div className="text-xs text-muted-foreground">{r.reference ? (r.reference.mode === 'acuerdo' ? 'vs. acordado' : 'vs. presupuestos') : ''}{!r.paceComplete ? ' · faltan días' : r.pacePending ? ' · presupuesto recién cambiado' : ''}</div>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  <span className={cpl.tone === 'danger' ? 'font-medium text-destructive' : cpl.tone === 'muted' ? 'text-muted-foreground' : ''}>{cpl.text}</span>
                  {cpl.note && <div className="text-xs text-warning-strong">{cpl.note}</div>}
                  <div className="text-xs text-muted-foreground">
                    {r.target ? (r.target.kind === 'linea_base' ? `frente a su línea base ${money(r.target.value, r.currency)}, sin objetivo de negocio` : `objetivo ${r.target.kind === 'provisional' ? 'provisional ' : ''}${money(r.target.value, r.currency)}`) : 'sin referencia'}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {conv7.text}
                  {conv7.note && <div className="text-xs text-warning-strong">{conv7.note}</div>}
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={MEAS[r.measurement].tone} title={r.measurementNote ?? undefined}>
                    {MEAS[r.measurement].label}
                  </Badge>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {r.openFindings === 0 ? (
                    <>
                      {found.text}
                      {found.note && <div className="text-xs text-warning-strong">{found.note}</div>}
                    </>
                  ) : (
                    <span>
                      {r.openFindings}
                      {r.urgentFindings > 0 && <Badge className="ml-1" tone="danger">{r.urgentFindings} urgente{r.urgentFindings > 1 ? 's' : ''}</Badge>}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-xs">
                  {r.audit.state === 'sin_auditar' ? (
                    <Badge tone="neutral" title="La auditoría de higiene se hace sola cuando la cuenta tiene sus datos; también desde la cuenta.">pendiente · sin auditar</Badge>
                  ) : r.audit.state === 'por_leer' ? (
                    <Badge tone="warning" title={`Auditoría del ${day(r.audit.at)}: falta leerla`}>pendiente · {r.audit.pending} mal</Badge>
                  ) : (
                    <Badge tone={r.audit.pending ? 'outline' : 'success'} title={`Auditoría del ${day(r.audit.at)}, leída`}>hecha{r.audit.pending ? ` · ${r.audit.pending} abiertos` : ''}</Badge>
                  )}
                  {r.audit.regressed > 0 && <Badge className="ml-1" tone="danger">{r.audit.regressed} reapareció</Badge>}
                  {r.audit.confirmar > 0 && <div className="mt-0.5 text-muted-foreground">{r.audit.confirmar} por confirmar en la ficha</div>}
                </td>
                <td className="px-3 py-2.5 text-xs">{r.lastChange ? `${day(r.lastChange.at)} · ${ACTOR[r.lastChange.actor] ?? r.lastChange.actor}${r.lastChange.email ? ` (${r.lastChange.email})` : ''}` : '—'}</td>
                <td className="px-3 py-2.5 text-xs">{r.lastReview ? `${day(r.lastReview.at)}${r.lastReview.by ? ` · ${r.lastReview.by}` : ''}` : <span className="text-muted-foreground">nunca</span>}</td>
                <td className="px-3 py-2.5 text-xs">{r.reviewOverdue ? <Badge tone="warning">{r.nextReview ? `vencida (${day(r.nextReview)})` : 'pendiente'}</Badge> : day(r.nextReview)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
      )}
    </div>
  );
}
