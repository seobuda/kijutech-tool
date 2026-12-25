'use client';

// Tabla de la Cartera de Google Ads: una fila por cuenta seguida, ordenable por cualquier columna. En gris lo que no se
// pudo comprobar. Las cifras van en la moneda de cada cuenta: nunca se suman entre monedas.
// U9 (revisión del 29 nov): buscador por cuenta, número o cliente, filtros rápidos y la primera columna fija al desplazar.
// 5C: formato y glosario comunes (lib/ads/format.ts y glossary.ts); dos carencias, «sin datos» y «sin comprobar»;
// las explicaciones en un desplegable accesible (no solo al pasar el ratón); ayer y la tendencia de 7 días (F4); los
// filtros y el orden viven en la URL (F2), así que al volver de una cuenta siguen puestos.
// Panel de la cartera (4 dic 2026): gasto, impresiones, clics, CTR, CPC medio, conversiones y CPL son del periodo elegido
// en el selector de fechas (los rótulos de grupo de la cabecera lo dicen), con una fila de totales por moneda de las cuentas
// que se ven; salud, ritmo del mes, «Sale en», medición, hallazgos, auditoría y revisiones siguen siendo el estado de hoy.
// «Necesitan atención» vive ahora en la tarjeta «Salud de las cuentas» del panel (cartera-panel.tsx), no aquí.
import Link from 'next/link';
import { ExpertAsk } from '../expert-ask';
import { useMemo, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import type { PortfolioRow } from '@/lib/ads/views';
import type { PortfolioShare } from '@/lib/ads/share-views';
import { checkedCount, cplCell, cplSortValue, cplText } from '@/lib/ads/cpl-display';
import { activeFilters, carteraFromQuery, carteraToQuery, EMPTY_FILTER, filterPortfolio, TEXT_SORT_KEYS, type CarteraFilter, type CarteraSort, type CarteraSortKey } from '@/lib/ads/hoy-cartera';
import { conDatosHasta, day, dayRange, money as fmtMoney, NONE, num } from '@/lib/ads/format';
import { resumenHref } from '@/lib/ads/vistas';
import { MEASUREMENT_LABEL, UNCHECKED } from '@/lib/ads/glossary';
import { HEALTH_ORDER } from '@/lib/ads/cartera-health';
import { currencyTotals, motivoSinRitmo, portfolioHealth, type CarteraAccountPeriod, type CurrencyTotal } from '@/lib/ads/cartera-rules';
import { formatMetric, METRICS, targetTone, TONE_MARK, TONE_TEXT } from '@/lib/ads/metric-rules';
import { PERIOD_PARAMS, withPeriod, type PeriodQuery } from '@/lib/ads/periodo';
import { periodChange } from '@/lib/ads/resumen-panel-rules';
import { HEALTH_DOT } from '../_ui/health-split';
import { cn } from '@/lib/utils';
import { Explain } from '../explain';

type Key = CarteraSortKey;

const ACTOR: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: NONE };
const MEAS_ORDER: Record<PortfolioRow['measurement'], number> = { rota: 0, no_comprobado: 1, sin_evaluar: 2, sin_datos: 3, sana: 4 };
const money = (v: number | null, cur: string | null) => fmtMoney(v, cur);
const healthOf = portfolioHealth;
const DOT = HEALTH_DOT;

/** Lo que la tabla necesita saber del periodo elegido: su rótulo, sus fechas, si se compara y sus parámetros de la URL. */
export type CarteraTablePeriod = { label: string; range: string; compare: boolean; q: PeriodQuery };
type Periods = Record<string, CarteraAccountPeriod> | null;

/** ¿Al total de una moneda le falta algo? Cuentas sin cifra, sin días maduros o con días sin datos. */
const isPartial = (t: CurrencyTotal) => t.withData < t.accounts || t.pendingAccounts > 0 || t.gapAccounts > 0;

/** El CPL del periodo con las reglas de siempre («sin leads · 800 € gastados» es lo peor; sin comprobar, «—»). */
const periodCpl = (r: PortfolioRow, p: CarteraAccountPeriod | undefined) => (p?.cur ? cplCell({ checked: r.checked, cpl30: p.cur.cpl, cost30: p.cur.cost, conv30: p.cur.conversions, target: r.target }) : null);

function value(r: PortfolioRow, k: Key, periods: Periods): string | number {
  // Sin cifra en el periodo (o sin poder leerlo): al final al ordenar de mayor a menor, nunca como un 0.
  const cur = periods?.[r.accountId]?.cur ?? null;
  switch (k) {
    case 'name':
      return r.name.toLowerCase();
    case 'client':
      return `${r.level ?? 'Z'}${(r.clientName ?? 'zzz').toLowerCase()}`;
    case 'spent':
      return cur ? cur.cost : -1;
    case 'impr':
      return cur ? cur.impressions : -1;
    case 'clicks':
      return cur ? cur.clicks : -1;
    case 'ctr':
      return cur?.ctr ?? -1;
    case 'cpc':
      return cur?.cpc ?? -1;
    case 'pace':
      return r.paceRatio ?? -1;
    case 'cpl':
      // U4: gastar sin leads es lo peor (va primero al ordenar de peor a mejor); sin datos y sin comprobar, al final.
      return cplSortValue(periodCpl(r, periods?.[r.accountId]) ?? { kind: 'sin_datos' });
    case 'conv7':
      // La clave se llama así por los enlaces guardados: hoy son las conversiones del periodo elegido.
      return cur ? cur.conversions : -1;
    case 'measurement':
      return MEAS_ORDER[r.measurement];
    case 'findings':
      return r.urgentFindings * 1000 + r.openFindings;
    case 'audit':
      // Primero lo que reapareció, luego lo pendiente (sin auditar o por leer) con más «a corregir».
      return r.audit.regressed * 10_000 + (r.audit.state === 'leida' ? 0 : 1000) + (r.audit.state === 'sin_auditar' ? 500 : 0) + r.audit.pending;
    case 'change':
      return r.lastChange?.at ?? '';
    case 'review':
      return r.lastReview?.at ?? '';
    case 'next':
      return r.nextReview ?? '0000';
    case 'health':
      // E8: de peor a mejor (mal, sin comprobar, vigilar, bien); dentro, más motivos antes. Al ordenar «de mayor a menor»
      // sale lo peor primero.
      return (3 - HEALTH_ORDER[healthOf(r).level]) * 100 + healthOf(r).reasons.length;
  }
}

export function CarteraTable({
  rows,
  shares = {},
  periods = null,
  period
}: {
  rows: PortfolioRow[];
  /** Tanda 6.2: «Sale en» de cada cuenta (cuota de 30 días de Búsqueda). */
  shares?: Record<string, PortfolioShare>;
  /** Cifras de cada cuenta en el periodo elegido y en el anterior; null si no se pudieron leer (las columnas salen con «—»). */
  periods?: Periods;
  period?: CarteraTablePeriod;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  // F2: el filtro y el orden arrancan de la URL y se apuntan en ella al cambiar (sin volver a pedir la página al
  // servidor: `history.replaceState`), así que al volver de una cuenta con «atrás» siguen puestos.
  const [initial] = useState(() => carteraFromQuery(params));
  const [filter, setFilterState] = useState<CarteraFilter>(initial.filter);
  const [sort, setSortState] = useState<CarteraSort>(initial.sort);
  const remember = (f: CarteraFilter, s: CarteraSort) => {
    try {
      // El periodo del selector de fechas también vive en la URL: se conserva al apuntar el filtro y el orden.
      const sp = new URLSearchParams(carteraToQuery(f, s));
      const now = new URLSearchParams(window.location.search);
      for (const k of PERIOD_PARAMS) {
        const v = now.get(k);
        if (v) sp.set(k, v);
      }
      const q = sp.toString();
      window.history.replaceState(null, '', q ? `${pathname}?${q}` : pathname);
    } catch {
      // Sin historial (vista previa, navegador raro): el filtro funciona igual, solo no se recuerda.
    }
  };
  const setFilter = (f: CarteraFilter) => {
    setFilterState(f);
    remember(f, sort);
  };
  const setSort = (s: CarteraSort) => {
    setSortState(s);
    remember(filter, s);
  };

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
    const x = value(a, sort.key, periods);
    const y = value(b, sort.key, periods);
    // Revisor (4 dic): una cuenta sin cifra (-1) va siempre al final, se ordene hacia arriba o hacia abajo.
    if (x === -1 || y === -1) return x === y ? 0 : x === -1 ? 1 : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
  }), [rows, sort, filter, periods]);
  // Fila de totales: de las cuentas que se ven (con filtros, las filtradas), una por moneda. Las monedas no se suman.
  const totals = useMemo(() => (periods ? currencyTotals(sorted.map((r) => ({ id: r.accountId, currency: r.currency })), periods) : []), [sorted, periods]);
  const pq = period?.q ?? null;
  const nFilters = activeFilters(filter);
  const th = (k: Key, label: string, right = false) => {
    const active = sort.key === k;
    const Icon = active ? (sort.dir === 1 ? ArrowUp : ArrowDown) : ArrowUpDown;
    const first = k === 'name';
    return (
      <th className={`px-3 py-2 font-medium ${right ? 'text-right' : ''} ${first ? 'sticky left-0 z-10 bg-card' : ''}`} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
        <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort({ key: k, dir: active ? (sort.dir === 1 ? -1 : 1) : TEXT_SORT_KEYS.includes(k) ? 1 : -1 })}>
          {label} <Icon className="size-3" aria-hidden />
        </button>
      </th>
    );
  };
  const chip = (on: boolean, label: string, toggle: () => void) => (
    <Button key={label} type="button" size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} className="h-7 rounded-full px-3" onClick={toggle}>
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
    // Tanda 2 (auditor de UX): con muchas cuentas, la barra horizontal quedaba bajo la última fila y costaba llegar a
    // «Próxima». La tabla tiene su propia altura máxima (65 % de la pantalla, para que quepa con la cabecera y los filtros a 768 px de alto) y scroll vertical, así que la barra se ve
    // siempre al pie del recuadro. Sin cabecera fija (decisión aparte). Con pocas cuentas no cambia nada.
    <div role="region" aria-label="Tabla de cuentas (se desplaza dentro del recuadro)" tabIndex={0} className="relative max-h-[65dvh] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {!periods && (
        <p role="status" className="border-b px-5 py-2 text-xs text-warning-strong">
          No se pudieron leer las cifras del periodo.
        </p>
      )}
      <table className="w-full min-w-[1840px] text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          {/* Qué columnas dependen del periodo elegido y cuáles son el estado de hoy. */}
          <tr className="text-xs">
            <th colSpan={3} className="px-3 pt-2 font-semibold">
              <span className="sr-only">Cuenta</span>
            </th>
            <th colSpan={7} scope="colgroup" className="border-l px-3 pt-2 font-semibold text-foreground">
              Cifras del periodo{period ? ` · ${period.label}` : ''}
              {period && <span className="ml-1.5 font-normal normal-case tracking-normal text-muted-foreground">{period.range}</span>}
            </th>
            <th colSpan={8} scope="colgroup" className="border-l px-3 pt-2 font-semibold text-foreground">
              Estado de hoy <span className="ml-1.5 font-normal normal-case tracking-normal text-muted-foreground">no cambia con el periodo</span>
            </th>
          </tr>
          <tr className="border-b">
            {th('name', 'Cuenta')}
            {th('health', 'Salud')}
            {th('client', 'Cliente y nivel')}
            {th('spent', 'Gasto', true)}
            {th('impr', 'Impr.', true)}
            {th('clicks', 'Clics', true)}
            {th('ctr', 'CTR', true)}
            {th('cpc', 'CPC medio', true)}
            {th('conv7', 'Conv.', true)}
            {th('cpl', 'CPL', true)}
            {th('pace', 'Ritmo del mes', true)}
            <th className="px-3 py-2 text-right font-medium">Sale en</th>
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
            const motivo = motivoSinRitmo(r);
            const pct = r.paceRatio !== null && !motivo ? Math.round((r.paceRatio - 1) * 100) : null;
            const fmt = (v: number) => money(v, r.currency);
            // Cifras del periodo elegido: sin cifra es «—», nunca 0; con días sin datos o en curso, se dice y no se compara.
            const p = periods?.[r.accountId];
            const cur = p?.cur ?? null;
            // Las fechas que de verdad cuentan en esta cuenta: dependen de su zona horaria.
            const effective = p?.status === 'ready' ? (p.maturity?.effective ?? null) : null;
            const cplOf = periodCpl(r, p);
            const cpl = cplOf ? cplText(cplOf, fmt, r.accountType === 'tienda') : { text: NONE, tone: 'muted' as const, note: null };
            const spent = checkedCount(r.spentMonth, r.checked, fmt);
            const found = checkedCount(r.openFindings, r.checked);
            const comparable = Boolean(p && p.cur && p.prev && p.gapCur === 0 && p.gapPrev === 0);
            const convChange = period?.compare && comparable ? periodChange(p!.prev!.conversions, p!.cur!.conversions, METRICS.conversions.minBase, (v) => num(v, 1)) : null;
            const convDown = convChange?.kind === 'pct' && convChange.value <= -METRICS.conversions.noise;
            const meas = MEASUREMENT_LABEL[r.measurement];
            const share = shares[r.accountId];
            const health = healthOf(r);
            // E8: el CPL frente al objetivo con el sistema visual común (color y signo; nunca solo color).
            const cplTone = cpl.tone === 'danger' ? 'bad' : r.checked && cur && r.target && r.target.kind !== 'linea_base' ? targetTone(cur.cpl, r.target.value, 'max') : 'none';
            return (
              <tr key={r.accountId} className={gray ? 'border-b bg-muted/40 text-muted-foreground' : 'border-b'}>
                <td className={`sticky left-0 z-10 border-r px-3 py-2.5 ${gray ? 'bg-muted' : 'bg-card'}`}>
                  <Link href={withPeriod(`/dashboard/ads/cuentas/${r.accountId}`, pq)} className="font-medium text-foreground underline-offset-2 hover:underline">
                    {r.name}
                  </Link>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {r.customerIdLabel} ·{' '}
                    <Link href={withPeriod(`/dashboard/ads/cuentas/${r.accountId}/rendimiento`, pq)} className="text-brand underline-offset-2 hover:underline">
                      Rendimiento
                    </Link>
                    {' · '}
                    <ExpertAsk accountId={r.accountId} accountName={r.name} section="cartera" compact />
                  </div>
                  {gray && (
                    <Explain label="sin comprobar">
                      {r.problems.length ? `${r.problems.join(' · ')}.` : 'Faltan datos al día.'}
                    </Explain>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
                    <span className={cn('size-2.5 shrink-0 rounded-full', DOT[health.level])} aria-hidden />
                    {health.label}
                  </span>
                  {health.reasons.length > 0 && <Explain>{`${health.reasons.join('; ')}.`}</Explain>}
                </td>
                <td className="px-3 py-2.5">
                  {r.clientName ? <span>{r.clientName}</span> : <span className="text-muted-foreground">{r.simulated ? 'simulada' : 'sin vincular'}</span>}
                  {r.level ? <Badge className="ml-1.5" tone="outline">Nivel {r.level}</Badge> : r.clientName ? <span className="ml-1.5 text-xs text-muted-foreground">sin nivel</span> : null}
                </td>
                <td className="border-l px-3 py-2.5 text-right tabular-nums">
                  {cur ? fmt(cur.cost) : NONE}
                  {effective && <div className="whitespace-nowrap text-xs text-muted-foreground">{dayRange(effective.from, effective.to)}</div>}
                  {/* Pendiente no es un fallo de descarga: lo pedido aún no tiene ningún día maduro. */}
                  {p?.status === 'pending' && <div className="text-xs text-muted-foreground">Sin días maduros</div>}
                  {periods && !cur && p?.status !== 'pending' && <div className="text-xs text-warning-strong">sin datos del periodo</div>}
                  {cur && p && p.gapCur > 0 && <div className="text-xs text-warning-strong">{p.gapCur === 1 ? 'falta 1 día' : `faltan ${p.gapCur} días`}</div>}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('int', cur?.impressions)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('int', cur?.clicks)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('ratio', cur?.ctr)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('money', cur?.cpc, r.currency)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {formatMetric('decimal', cur?.conversions)}
                  {/* Frente al periodo anterior; con menos de 10 conversiones antes, en unidades (un porcentaje engañaría). */}
                  {convChange ? (
                    <div className={`text-xs ${convDown ? 'text-warning-strong' : 'text-muted-foreground'}`}>
                      <span aria-hidden>{convChange.arrow === 'up' ? '▲ ' : convChange.arrow === 'down' ? '▼ ' : '= '}</span>
                      {convChange.text}
                      <span className="sr-only"> frente al periodo anterior</span>
                    </div>
                  ) : period?.compare && cur ? (
                    <div className="text-xs text-muted-foreground">sin comparación</div>
                  ) : null}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  <span className={cn(cpl.tone === 'muted' && 'text-muted-foreground', cplTone !== 'none' && cplTone !== 'neutral' && ['font-medium', TONE_TEXT[cplTone]])}>
                    {cpl.text}
                    {cplTone !== 'none' && TONE_MARK[cplTone] && (
                      <>
                        <span className="ml-1 text-xs" aria-hidden>
                          {TONE_MARK[cplTone]}
                        </span>
                        <span className="sr-only">{cpl.tone === 'danger' ? (r.accountType === 'tienda' ? ' (sin ventas)' : ' (sin leads)') : cplTone === 'good' ? ' (dentro del objetivo)' : cplTone === 'warn' ? ' (algo por encima del objetivo)' : ' (por encima del objetivo)'}</span>
                      </>
                    )}
                  </span>
                  {cpl.note && <div className="text-xs text-warning-strong">{cpl.note}</div>}
                  <div className="text-xs text-muted-foreground">
                    {r.target ? (r.target.kind === 'linea_base' ? `base ${money(r.target.value, r.currency)}` : `obj.${r.target.kind === 'provisional' ? ' prov.' : ''} ${money(r.target.value, r.currency)}`) : 'sin referencia'}
                  </div>
                </td>
                <td className="border-l px-3 py-2.5 text-right tabular-nums">
                  {pct === null ? NONE : (
                    <span className={Math.abs(pct) > 10 ? 'font-medium text-warning-strong' : ''}>
                      {pct > 0 ? '+' : ''}
                      {pct} %
                    </span>
                  )}
                  {/* Recorte del 12 dic (C1): bajo el ritmo, solo la excepción; «este mes», «ayer» y la proyección, dentro de «detalle». */}
                  {r.reference && (r.reference.mode === 'presupuestos' || motivo) && (
                    <div className="text-xs text-muted-foreground">{[r.reference.mode === 'presupuestos' ? 'vs. presupuestos' : null, motivo?.corto ?? null].filter(Boolean).join(' · ')}</div>
                  )}
                  <Explain label="detalle" className="ml-auto w-fit">
                    {r.reference && (motivo || r.projection === null) ? `${r.reference.mode === 'acuerdo' ? 'Presupuesto acordado' : 'Suma de presupuestos diarios'}: ${money(r.reference.amount, r.currency)}. ${motivo?.frase ?? ''}` : r.reference ? `Proyección a fin de mes ${money(r.projection, r.currency)} frente a ${money(r.reference.amount, r.currency)} (${r.reference.mode === 'acuerdo' ? 'presupuesto acordado' : 'suma de presupuestos diarios'})${conDatosHasta(r.paceHasta)}.` : 'Sin presupuesto de referencia: ni acuerdo ni presupuestos diarios.'}{' '}
                    Este mes {spent.text}{spent.note ? ` (${spent.note})` : ''}. {r.yesterday ? `Ayer ${money(r.yesterday.cost, r.currency)} · ${num(r.yesterday.conv)} conv.` : !r.checked ? `Ayer: ${UNCHECKED}.` : 'Ayer: sin datos aún.'}{' '}
                    {r.paceHasta ? 'Incluye días que aún pueden cambiar.' : 'Incluye los 2 últimos días, que aún pueden cambiar.'}
                  </Explain>
                </td>
                {/* Tanda 6.2: en cuántas búsquedas sale (30 días, Búsqueda); «sin cifra» o «sin Búsqueda», nunca un 0 inventado. */}
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {share ? (
                    <>
                      <span className={share.is === null ? 'text-muted-foreground' : ''}>{share.text}</span>
                      {share.budgetLost !== null && share.budgetLost >= 0.1 && <div className="text-xs text-warning-strong">sin presupuesto {Math.round(share.budgetLost * 100)} %</div>}
                      <Explain className="ml-auto w-fit">{share.note}</Explain>
                    </>
                  ) : (
                    NONE
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={meas.tone}>{meas.label}</Badge>
                  <Explain>{r.measurementNote && r.measurement !== 'rota' ? `${meas.why} ${r.measurementNote}` : meas.why}</Explain>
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
                    <>
                      <Badge tone="neutral">sin auditar</Badge>
                      <Explain>La auditoría de higiene se hace sola cuando la cuenta tiene sus datos; también se puede pasar desde la cuenta.</Explain>
                    </>
                  ) : r.audit.state === 'por_leer' ? (
                    <>
                      <Badge tone="warning">{r.audit.pending} a corregir</Badge>
                      <div className="mt-0.5 text-muted-foreground">{day(r.audit.at)} · sin leer</div>
                    </>
                  ) : (
                    <>
                      <Badge tone={r.audit.pending ? 'outline' : 'success'}>hecha{r.audit.pending ? ` · ${r.audit.pending} a corregir` : ''}</Badge>
                      <div className="mt-0.5 text-muted-foreground">{day(r.audit.at)}</div>
                    </>
                  )}
                  {r.audit.regressed > 0 && <Badge className="ml-1" tone="danger">{r.audit.regressed} reapareció</Badge>}
                  {r.audit.confirmar > 0 && <div className="mt-0.5 text-muted-foreground">{r.audit.confirmar} por confirmar</div>}
                </td>
                <td className="px-3 py-2.5 text-xs">{r.lastChange ? `${day(r.lastChange.at)} · ${r.lastChange.email && (r.lastChange.actor === 'desconocido' || !ACTOR[r.lastChange.actor]) ? r.lastChange.email : ACTOR[r.lastChange.actor] ?? r.lastChange.actor}` : NONE}</td>
                <td className="px-3 py-2.5 text-xs">{r.lastReview ? `${day(r.lastReview.at)}${r.lastReview.by ? ` · ${r.lastReview.by}` : ''}` : <span className="text-muted-foreground">nunca</span>}</td>
                <td className="px-3 py-2.5 text-xs">
                  {/* Piloto PA-PRES-01 (I4): con la revisión vencida, la celda lleva directa a la vista «Revisión» de la cuenta. */}
                  {r.reviewOverdue ? (
                    <Link href={resumenHref(r.accountId, 'revision')} className="underline-offset-2 hover:underline">
                      <Badge tone="warning">{r.nextReview ? `vencida (${day(r.nextReview)})` : 'pendiente'}</Badge> <span className="sr-only">: hacer la revisión</span>
                    </Link>
                  ) : (
                    day(r.nextReview)
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        {totals.length > 0 && (
          <tfoot>
            {totals.map((t) => (
              <tr key={t.currency} className="border-t bg-muted/40 font-medium">
                <th scope="row" className="sticky left-0 z-10 border-r bg-muted px-3 py-2.5 text-left font-medium">
                  Total en {t.currency}
                  <div className="text-xs font-normal text-muted-foreground">
                    {/* Revisor (4 dic): lo mismo que avisa la tira de cifras de arriba. */}
                    {isPartial(t) && t.cur ? 'Total parcial · ' : ''}
                    {isPartial(t) ? `${t.withData} de ` : ''}
                    {t.accounts} cuenta{t.accounts === 1 ? '' : 's'}
                    {isPartial(t) ? ' con cifras' : ''}
                    {nFilters > 0 ? ' (las filtradas)' : ''}
                    {t.pendingAccounts > 0 ? ` · ${t.pendingAccounts} sin días maduros` : ''}
                    {t.gapAccounts > 0 ? ` · ${t.gapAccounts} con días sin datos` : ''}
                  </div>
                </th>
                <td colSpan={2} className="px-3 py-2.5 text-xs font-normal text-muted-foreground">
                  {totals.length > 1 ? 'Las monedas no se suman entre sí.' : ''}
                </td>
                <td className="border-l px-3 py-2.5 text-right tabular-nums">{formatMetric('money', t.cur?.cost, t.currency)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('int', t.cur?.impressions)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('int', t.cur?.clicks)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('ratio', t.cur?.ctr)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('money', t.cur?.cpc, t.currency)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('decimal', t.cur?.conversions)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{formatMetric('money', t.cur?.cpl, t.currency)}</td>
                <td colSpan={8} className="border-l" />
              </tr>
            ))}
          </tfoot>
        )}
      </table>
    </div>
      )}
    </div>
  );
}
