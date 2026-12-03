'use client';

// Tabla de la Cartera de Google Ads: una fila por cuenta seguida, ordenable por cualquier columna. En gris lo que no se
// pudo comprobar. Las cifras van en la moneda de cada cuenta: nunca se suman entre monedas.
// U9 (revisión del 29 nov): buscador por cuenta, número o cliente, filtros rápidos y la primera columna fija al desplazar.
// 5C: formato y glosario comunes (lib/ads/format.ts y glossary.ts); dos carencias, «sin datos» y «no comprobado»;
// las explicaciones en un desplegable accesible (no solo al pasar el ratón); ayer y la tendencia de 7 días (F4); los
// filtros y el orden viven en la URL (F2), así que al volver de una cuenta siguen puestos.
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
import { day, money as fmtMoney, NONE, num, trend } from '@/lib/ads/format';
import { resumenHref } from '@/lib/ads/vistas';
import { MEASUREMENT_LABEL, UNCHECKED } from '@/lib/ads/glossary';
import { accountHealth, HEALTH_ORDER } from '@/lib/ads/cartera-health';
import { targetTone, TONE_MARK, TONE_TEXT } from '@/lib/ads/metric-rules';
import { cn } from '@/lib/utils';
import { Explain } from '../explain';

type Key = CarteraSortKey;

const ACTOR: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: NONE };
const MEAS_ORDER: Record<PortfolioRow['measurement'], number> = { rota: 0, no_comprobado: 1, sin_evaluar: 2, sin_datos: 3, sana: 4 };
const money = (v: number | null, cur: string | null) => fmtMoney(v, cur);
const healthOf = (r: PortfolioRow) =>
  accountHealth({ checked: r.checked, urgentFindings: r.urgentFindings, decideFindings: r.decideFindings, measurement: r.measurement, paceRatio: r.paceRatio, paceReliable: r.paceComplete && !r.pacePending, paceBand: r.paceBand, reviewOverdue: r.reviewOverdue, noLeads: r.cost30 > 0 && r.conv30 === 0, cpl30: r.cpl30, conv30: r.conv30, target: r.target, simulated: r.simulated });
const DOT = { mal: 'bg-destructive', sin_comprobar: 'bg-muted-foreground/40', vigilar: 'bg-warning-strong', bien: 'bg-success' } as const;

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

export function CarteraTable({ rows, shares = {} }: { rows: PortfolioRow[]; /** Tanda 6.2: «Sale en» de cada cuenta (cuota de 30 días de Búsqueda). */ shares?: Record<string, PortfolioShare> }) {
  const pathname = usePathname();
  const params = useSearchParams();
  // F2: el filtro y el orden arrancan de la URL y se apuntan en ella al cambiar (sin volver a pedir la página al
  // servidor: `history.replaceState`), así que al volver de una cuenta con «atrás» siguen puestos.
  const [initial] = useState(() => carteraFromQuery(params));
  const [filter, setFilterState] = useState<CarteraFilter>(initial.filter);
  const [sort, setSortState] = useState<CarteraSort>(initial.sort);
  const remember = (f: CarteraFilter, s: CarteraSort) => {
    try {
      const q = carteraToQuery(f, s);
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

  // Bloque 4 (3 dic): «¿qué cuenta necesita atención?» de la cartera entera, SIN IA (directiva de optimización: la Salud ya
  // lo calcula por cuenta). Recuento por estado y las peores primero, con sus motivos (REDISENO-ADS §10.4).
  const ranked = rows
    .map((r) => ({ r, h: healthOf(r) }))
    .filter((x) => x.h.level !== 'bien')
    .sort((a, b) => HEALTH_ORDER[a.h.level] - HEALTH_ORDER[b.h.level] || Number(a.r.simulated) - Number(b.r.simulated) || b.h.reasons.length - a.h.reasons.length);
  const healthCounts = rows.reduce((m, r) => ((m[healthOf(r).level] = (m[healthOf(r).level] ?? 0) + 1), m), {} as Record<string, number>);
  return (
    <div className="-m-5">
      {rows.length > 0 && (
        <section aria-label="Necesitan atención" className="border-b px-5 py-3 text-sm">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">Necesitan atención</span>
            {(['mal', 'sin_comprobar', 'vigilar', 'bien'] as const).map((lv) => (
              <span key={lv} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className={`size-2 rounded-full ${DOT[lv]}`} aria-hidden />
                {healthCounts[lv] ?? 0} {lv === 'mal' ? 'mal' : lv === 'sin_comprobar' ? 'sin comprobar' : lv === 'vigilar' ? 'vigilar' : 'bien'}
              </span>
            ))}
          </p>
          {ranked.length === 0 ? (
            <p className="mt-1 text-muted-foreground">Ninguna: todas las cuentas están bien.</p>
          ) : (
            <ol className="mt-2 space-y-1">
              {ranked.slice(0, 5).map(({ r, h }) => (
                <li key={r.accountId} className="flex flex-wrap items-baseline gap-x-2">
                  <span className={`size-2 shrink-0 translate-y-[-1px] rounded-full ${DOT[h.level]}`} aria-hidden />
                  <Link href={`/dashboard/ads/cuentas/${r.accountId}`} className="font-medium underline-offset-2 hover:underline">
                    {r.name}
                  </Link>
                  <span className="text-xs text-muted-foreground">
                    {h.label}
                    {h.reasons.length ? ` · ${h.reasons.slice(0, 3).join('; ')}` : ''}
                  </span>
                </li>
              ))}
              {ranked.length > 5 && <li className="text-xs text-muted-foreground">y {ranked.length - 5} más: ordena la tabla por «Salud».</li>}
            </ol>
          )}
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
        <label className="relative w-full max-w-72">
          <span className="sr-only">Buscar por cuenta, número o cliente</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" className="h-8 pl-8" placeholder="Buscar cuenta, número o cliente" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        </label>
        {chip(filter.urgent, `Con urgentes (${counts.urgent})`, () => setFilter({ ...filter, urgent: !filter.urgent }))}
        {chip(filter.reviewOverdue, `Revisión vencida (${counts.reviewOverdue})`, () => setFilter({ ...filter, reviewOverdue: !filter.reviewOverdue }))}
        {chip(filter.unchecked, `No comprobadas (${counts.unchecked})`, () => setFilter({ ...filter, unchecked: !filter.unchecked }))}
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
      <table className="w-full min-w-[1420px] text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            {th('name', 'Cuenta')}
            {th('health', 'Salud')}
            {th('client', 'Cliente y nivel')}
            {th('spent', 'Gasto del mes', true)}
            {th('pace', 'Ritmo', true)}
            {th('cpl', 'CPL 30 días', true)}
            {th('conv7', 'Conv. 7 días', true)}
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
            const pct = r.paceRatio !== null ? Math.round((r.paceRatio - 1) * 100) : null;
            const fmt = (v: number) => money(v, r.currency);
            const cpl = cplText(cplCell(r), fmt);
            const spent = checkedCount(r.spentMonth, r.checked, fmt);
            const conv7 = checkedCount(r.conv7, r.checked, (v) => num(v));
            const found = checkedCount(r.openFindings, r.checked);
            const tr7 = r.checked ? trend(r.conv7, r.conv7Prev) : null;
            const meas = MEASUREMENT_LABEL[r.measurement];
            const share = shares[r.accountId];
            const health = healthOf(r);
            // E8: el CPL frente al objetivo con el sistema visual común (color y signo; nunca solo color).
            const cplTone = cpl.tone === 'danger' ? 'bad' : r.checked && r.target && r.target.kind !== 'linea_base' ? targetTone(r.cpl30, r.target.value, 'max') : 'none';
            return (
              <tr key={r.accountId} className={gray ? 'border-b bg-muted/40 text-muted-foreground' : 'border-b'}>
                <td className={`sticky left-0 z-10 border-r px-3 py-2.5 ${gray ? 'bg-muted' : 'bg-card'}`}>
                  <Link href={`/dashboard/ads/cuentas/${r.accountId}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                    {r.name}
                  </Link>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {r.customerIdLabel} ·{' '}
                    <Link href={`/dashboard/ads/cuentas/${r.accountId}/rendimiento`} className="text-brand underline-offset-2 hover:underline">
                      Rendimiento
                    </Link>
                    {' · '}
                    <ExpertAsk accountId={r.accountId} accountName={r.name} section="cartera" compact />
                  </div>
                  {gray && (
                    <Explain label={UNCHECKED} className="text-warning-strong">
                      {r.problems.length ? `Faltan datos al día: ${r.problems.join(', ')}.` : 'Faltan datos al día.'} Sus cifras pueden estar atrasadas y un 0 no es un 0.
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
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {spent.text}
                  {spent.note && <div className="text-xs text-warning-strong">{spent.note}</div>}
                  {/* F4: ayer, solo si el día está completo (nunca un 0 que no es). */}
                  <div className="text-xs text-muted-foreground">{r.yesterday ? `ayer ${money(r.yesterday.cost, r.currency)} · ${num(r.yesterday.conv)} conv.` : !r.checked ? `ayer: ${UNCHECKED}` : 'ayer: sin datos aún'}</div>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {pct === null ? NONE : (
                    <span className={Math.abs(pct) > 10 ? 'font-medium text-warning-strong' : ''}>
                      {pct > 0 ? '+' : ''}
                      {pct} %
                    </span>
                  )}
                  <div className="text-xs text-muted-foreground">{r.reference ? (r.reference.mode === 'acuerdo' ? 'vs. acordado' : 'vs. presupuestos') : ''}{!r.paceComplete ? ' · faltan días' : r.pacePending ? ' · presupuesto recién cambiado' : ''}</div>
                  <Explain className="ml-auto w-fit">
                    {r.reference ? `Proyección a fin de mes ${money(r.projection, r.currency)} frente a ${money(r.reference.amount, r.currency)} (${r.reference.mode === 'acuerdo' ? 'presupuesto acordado' : 'suma de presupuestos diarios'}).` : 'Sin presupuesto de referencia: ni acuerdo ni presupuestos diarios.'}
                  </Explain>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  <span className={cn(cpl.tone === 'muted' && 'text-muted-foreground', cplTone !== 'none' && cplTone !== 'neutral' && ['font-medium', TONE_TEXT[cplTone]])}>
                    {cpl.text}
                    {cplTone !== 'none' && TONE_MARK[cplTone] && (
                      <>
                        <span className="ml-1 text-[10px]" aria-hidden>
                          {TONE_MARK[cplTone]}
                        </span>
                        <span className="sr-only">{cpl.tone === 'danger' ? ' (sin leads)' : cplTone === 'good' ? ' (dentro del objetivo)' : cplTone === 'warn' ? ' (algo por encima del objetivo)' : ' (por encima del objetivo)'}</span>
                      </>
                    )}
                  </span>
                  {cpl.note && <div className="text-xs text-warning-strong">{cpl.note}</div>}
                  <div className="text-xs text-muted-foreground">
                    {r.target ? (r.target.kind === 'linea_base' ? `frente a su línea base ${money(r.target.value, r.currency)}, sin objetivo de negocio` : `objetivo ${r.target.kind === 'provisional' ? 'provisional ' : ''}${money(r.target.value, r.currency)}`) : 'sin referencia'}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {conv7.text}
                  {conv7.note && <div className="text-xs text-warning-strong">{conv7.note}</div>}
                  {/* F4: tendencia en cifras, no en porcentaje (con pocos leads, el porcentaje engaña). */}
                  {tr7 && (
                    <div className={`text-xs ${tr7.dir === 'down' ? 'text-warning-strong' : 'text-muted-foreground'}`}>
                      {tr7.dir === 'none' ? tr7.text : `${tr7.dir === 'up' ? '▲' : tr7.dir === 'down' ? '▼' : '='} ${tr7.text}`}
                    </div>
                  )}
                </td>
                {/* Tanda 6.2: en cuántas búsquedas sale (30 días, Búsqueda); «sin cifra» o «sin Búsqueda», nunca un 0 inventado. */}
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {share ? (
                    <>
                      <span className={share.is === null ? 'text-muted-foreground' : ''}>{share.text}</span>
                      {share.budgetLost !== null && share.budgetLost >= 0.1 && <div className="text-xs text-warning-strong">sin presupuesto en {Math.round(share.budgetLost * 100)} de cada 100</div>}
                      <Explain className="ml-auto w-fit">{share.note}</Explain>
                    </>
                  ) : (
                    NONE
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={meas.tone}>{meas.label}</Badge>
                  <Explain>{r.measurementNote ? `${meas.why} ${r.measurementNote}` : meas.why}</Explain>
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
                      <Badge tone="neutral">pendiente · sin auditar</Badge>
                      <Explain>La auditoría de higiene se hace sola cuando la cuenta tiene sus datos; también se puede pasar desde la cuenta.</Explain>
                    </>
                  ) : r.audit.state === 'por_leer' ? (
                    <>
                      <Badge tone="warning">pendiente · {r.audit.pending} a corregir</Badge>
                      <div className="mt-0.5 text-muted-foreground">auditoría del {day(r.audit.at)}, sin leer</div>
                    </>
                  ) : (
                    <>
                      <Badge tone={r.audit.pending ? 'outline' : 'success'}>hecha{r.audit.pending ? ` · ${r.audit.pending} a corregir` : ''}</Badge>
                      <div className="mt-0.5 text-muted-foreground">auditoría del {day(r.audit.at)}, leída</div>
                    </>
                  )}
                  {r.audit.regressed > 0 && <Badge className="ml-1" tone="danger">{r.audit.regressed} reapareció</Badge>}
                  {r.audit.confirmar > 0 && <div className="mt-0.5 text-muted-foreground">{r.audit.confirmar} por confirmar en la ficha</div>}
                </td>
                <td className="px-3 py-2.5 text-xs">{r.lastChange ? `${day(r.lastChange.at)} · ${ACTOR[r.lastChange.actor] ?? r.lastChange.actor}${r.lastChange.email ? ` (${r.lastChange.email})` : ''}` : NONE}</td>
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
      </table>
    </div>
      )}
    </div>
  );
}
