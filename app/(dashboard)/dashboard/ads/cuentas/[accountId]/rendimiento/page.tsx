import Link from 'next/link';
import { spendWithoutConversions } from '@/lib/ads/ppc-opportunities';
import { notFound } from 'next/navigation';
import { EmptyState } from '@/components/ui/page';
import { PaginaAds } from '../../../_ui/pagina';
import { ViewSelect } from '../../../_ui/view-select';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getAccount } from '@/lib/ads/store';
import { perfView } from '@/lib/ads/perf-views';
import { nivelesEnFrase, parsePerfQuery, perfHref, PERF_LEVEL_LABEL, PERF_LEVELS, type PerfLevel } from '@/lib/ads/perf-rules';
import { METRICS } from '@/lib/ads/metric-rules';
import { day, money } from '@/lib/ads/format';
import { datosHref } from '@/lib/ads/datos';
import { periodParams, periodQuery, withPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { planHref } from '@/lib/ads/vistas';
import { OpenPeriodPicker, PeriodPicker } from '../../../_ui/period-picker';
import { Panel } from '../../../_ui/panel';
import { PerfTable, type PerfColumn } from '../../../_ui/perf-table';
import { BackfillButton } from './backfill-button';

export const dynamic = 'force-dynamic';

// Rediseño Ads · E7 (docs/ads/REDISENO-ADS.md §5 y §9): la mesa de trabajo de Eury. Una tabla por nivel (campañas, grupos,
// palabras clave, anuncios) con lo de cada día sumado en el periodo y, aparte, las cuotas de ese mismo periodo
// (cuota, parte superior, primera posición y perdida por ranking). Ordenable por cualquier columna, con totales y CSV. Solo el
// CPL se colorea (frente al CPL máximo del acuerdo) y el nivel de calidad por tramos. Solo lectura, sin llamadas a Google.
// R2 / D2: sumas y cuotas son del mismo periodo maduro (lib/ads/periodo.ts). Campañas: foto exacta de Google o estimación con
// los datos diarios. Grupos y palabras: solo foto exacta de 30 días. Sin fuente para el periodo, la cuota queda sin dato.

const base: PerfColumn[] = [
  { key: 'impressions', label: 'Impr.', help: METRICS.impressions.help, kind: 'int' },
  { key: 'clicks', label: 'Clics', help: METRICS.clicks.help, kind: 'int' },
  { key: 'ctr', label: 'CTR', help: METRICS.ctr.help, kind: 'ratio' },
  { key: 'cpc', label: 'CPC medio', help: METRICS.cpc.help, kind: 'money' },
  { key: 'cost', label: 'Coste', help: METRICS.cost.help, kind: 'money' },
  { key: 'conversions', label: 'Conv.', help: METRICS.conversions.help, kind: 'decimal' },
  { key: 'convRate', label: 'Tasa conv.', help: METRICS.convRate.help, kind: 'ratio' },
  { key: 'cpl', label: 'CPL', help: METRICS.cpl.help, kind: 'money', tone: 'cplVsTarget' }
];
const shares = (budget: boolean): PerfColumn[] => [
  { key: 'is', label: 'Cuota', help: `${METRICS.impressionShare.help} Es la del periodo; un guion indica que no está disponible.`, kind: 'share' },
  { key: 'top', label: '% sup.', help: METRICS.topPct.help, kind: 'share' },
  { key: 'absTop', label: '% 1.ª', help: METRICS.absTopPct.help, kind: 'share' },
  { key: 'rankLost', label: 'Perd. ranking', help: METRICS.lostRank.help, kind: 'share' },
  ...(budget ? [{ key: 'budgetLost', label: 'Perd. presup.', help: METRICS.lostBudget.help, kind: 'share' } as PerfColumn] : [])
];
// Ayuda de las cuotas: solo en los niveles que tienen esas columnas.
const SHARE_HELP: Partial<Record<PerfLevel, string>> = {
  campanas: ' Las cuotas son del mismo periodo: foto exacta de Google o estimación con los datos diarios. Un guion indica que no están disponibles.',
  grupos: ' Las cuotas son del mismo periodo y solo salen si hay foto exacta de Google de 30 días. Un guion indica que no están disponibles.',
  palabras: ' Las cuotas son del mismo periodo y solo salen si hay foto exacta de Google de 30 días. Un guion indica que no están disponibles.'
};
const COLUMNS: Record<PerfLevel, PerfColumn[]> = {
  campanas: [{ key: 'name', label: 'Campaña', hrefKey: 'href', subKey: 'sub', minWidth: 220 }, ...base, ...shares(true)],
  grupos: [{ key: 'name', label: 'Grupo de anuncios', subKey: 'sub', minWidth: 220 }, ...base, ...shares(false)],
  palabras: [
    { key: 'name', label: 'Palabra clave', subKey: 'sub', minWidth: 220 },
    { key: 'match', label: 'Concordancia' },
    { key: 'qs', label: 'Nivel de calidad', help: METRICS.qs.help, kind: 'qs', tone: 'qs' },
    ...base,
    ...shares(false)
  ],
  anuncios: [
    { key: 'name', label: 'Anuncio (primer título)', subKey: 'sub', minWidth: 240 },
    { key: 'strength', label: 'Eficacia', help: 'La nota de Google al anuncio adaptable (títulos y descripciones): Baja, Media, Buena o Excelente.' },
    { key: 'adType', label: 'Tipo' },
    ...base
  ],
  // Bloque 3 (3 dic): los términos tal cual los descarga Términos, y dispositivos y redes.
  terminos: [{ key: 'name', label: 'Término de búsqueda', subKey: 'sub', minWidth: 260 }, ...base],
  dispositivos: [{ key: 'name', label: 'Dispositivo · red', minWidth: 220 }, ...base]
};
const ASK_LEVELS: PerfLevel[] = ['campanas', 'grupos', 'palabras', 'anuncios'];

export default async function AdsPerfPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ nivel?: string; revisar?: string } & RawPeriodQuery> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const sp = await searchParams;
  const { level } = parsePerfQuery({ nivel: sp.nivel });
  // Selector de fechas (4 dic 2026): últimos N días, este mes, mes pasado o fechas a mano (lib/ads/periodo.ts).
  const v = await perfView(user.tenantId, accountId, { level, days: 30, period: periodQuery(sp, 30) });
  if (!v) notFound();
  // `perfView` da siempre `maturity`; `period` solo cubre las vistas hechas a mano, donde es opcional.
  const requested = v.maturity?.requested ?? (v.state === 'pendiente' ? null : v.period);
  if (!requested) notFound();
  // Los enlaces llevan lo pedido, no el recorte: cada pantalla aplica la misma regla de fechas.
  const pq = v.maturity?.query ?? periodParams(requested);
  const today = v.state === 'pendiente' ? v.today : (v.today ?? v.to);
  const header = (
    <>
      <h2 className="sr-only">Rendimiento · {PERF_LEVEL_LABEL[level]}</h2>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        <nav aria-label="Nivel" className="flex flex-wrap gap-1">
          <ViewSelect label="Nivel" value={level} options={PERF_LEVELS.map(l=>({
            value:l, label:PERF_LEVEL_LABEL[l], href:withPeriod(perfHref(accountId, l, 30), pq)
          }))}/>
          <Link href={withPeriod(datosHref(accountId), pq)} className="rounded-md border border-dashed px-2.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            Por días →
          </Link>
        </nav>
      </div>
      <PeriodPicker period={requested} maturity={v.maturity} today={today} compare={false} />
    </>
  );

  if (v.state === 'pendiente') {
    return (
      <PaginaAds className="space-y-4">
        {header}
        <EmptyState
          title="Sin días maduros"
          description="El periodo elegido aún no incluye días maduros."
          action={<OpenPeriodPicker />}
        />
      </PaginaAds>
    );
  }

  const canEdit = (await checkPermission('edit')).ok;
  // Faltan días del periodo: las métricas llegan vacías y no se preparan cambios sobre ellas.
  const incomplete = v.coverage?.complete === false;
  const account = canEdit && v.state==='ok' && !v.coverageFrom && !v.lastDay && !v.levelError && !incomplete
    ? await getAccount(user.tenantId,accountId) : null;
  const wasted = level==='palabras' && sp.revisar==='gasto';
  const backfillable = canEdit && Boolean(v.coverageFrom) && (level === 'grupos' || level === 'palabras' || level === 'anuncios');

  return (
    <PaginaAds className="space-y-4">
      {header}

      {v.coverage?.complete === false && (
        <p role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          Datos pendientes: {v.coverage.coveredDays} de {v.coverage.expectedDays} días completos.
        </p>
      )}
      {wasted && <aside className="rounded-lg border p-3 text-sm">
        <h3 className="font-medium">Palabras con gasto y cero conversiones</h3>
        <p>Comprueba los clics y el plazo de conversión antes de decidir si conviene pausar una palabra.</p>
        <Link className="text-brand underline" href={withPeriod(perfHref(accountId,'palabras',30),pq)}>Ver todas las palabras</Link>
      </aside>}
      {canEdit && (v.lastDay || v.coverageFrom || v.levelError || incomplete) && <p className="text-sm">
        Los cambios por fila están bloqueados hasta completar los datos del periodo. <a className="font-medium text-brand underline" href="#actualizar-cuenta">Ir a comprobar cambios</a>
      </p>}
      {sp.revisar==='ranking' && level==='palabras' && <aside className="rounded-lg border p-3 text-sm">
        <h3 className="font-semibold">Pérdida de visibilidad por ranking</h3>
        <p>Empieza por las palabras con más gasto. Compara su calidad, coste y conversiones. Una calidad baja invita a revisar el anuncio y la página de destino antes de subir la puja.</p>
        {account?.simulated===false && <p>En la palabra que quieras revisar, pulsa «Preparar cambio» para comprobar la puja y el grupo.</p>}
        <Link className="text-brand underline" href={withPeriod(`/dashboard/ads/cuentas/${accountId}`,pq)}>Volver al resumen</Link>
      </aside>}
      {sp.revisar==='presupuesto' && level==='campanas' && <aside className="rounded-lg border p-3 text-sm">
        <h3 className="font-semibold">Pérdida de visibilidad por presupuesto</h3>
        <p>Localiza las campañas que pierden búsquedas por presupuesto. Comprueba la medición y el coste por lead frente al objetivo antes de plantear un aumento.</p>
        <Link className="text-brand underline" href={planHref(accountId, 'dinero')}>Revisar escenarios en Técnicas y ensayos</Link>
      </aside>}

      {v.state === 'sin_descargar' ? (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
          {v.levelError
            ? `La última descarga de ${PERF_LEVEL_LABEL[level].toLowerCase()} falló (${v.levelError}); se vuelve a intentar en la pasada de mediodía. Mientras tanto, las campañas sí están.`
            : v.blockedBy
              ? `La primera descarga quedó a medias: falló la de ${v.blockedBy.map((b) => `${nivelesEnFrase([b.level])} (${b.error})`).join(' y ')}. Se vuelve a intentar en la pasada de mediodía. Mientras tanto, las campañas sí están.`
            : level === 'terminos'
              ? 'Los términos de búsqueda se descargan con el lote de Términos (una vez a la semana): todavía no hay ninguno de esta cuenta. Mientras tanto, las campañas sí están.'
              : level === 'dispositivos'
                ? 'Dispositivos y redes se descargan una vez al día, en la pasada de mediodía (la primera trae 92 días): vuelve después de esa pasada. Mientras tanto, las campañas sí están.'
                : 'Los grupos, las palabras clave y los anuncios se descargan una vez al día, en la pasada de mediodía. La primera trae los últimos 32 días: vuelve después de esa pasada. Mientras tanto, las campañas sí están.'}
        </p>
      ) : v.state === 'solo_pmax' ? (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
          Esta cuenta solo tiene campañas de Máximo rendimiento: no tienen grupos de anuncios ni palabras clave que desglosar (Google decide dónde y con qué sale). Mira las campañas.
        </p>
      ) : (
        <>
        {v.note && <p className="rounded-xl border bg-card px-4 py-2 text-sm text-muted-foreground">{v.note}</p>}
        {(v.coverageFrom || v.lastDay) && (
          <p role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
            {v.coverageFrom && `Hay datos de ${PERF_LEVEL_LABEL[level].toLowerCase()} desde el ${day(v.coverageFrom)} (se empezaron a descargar entonces): el periodo pedido empieza antes, así que las cifras no cuadran con las de Campañas del mismo periodo. `}
            {v.lastDay && `La última descarga buena es del ${day(v.lastDay)}: faltan los días siguientes${v.levelError ? ` (la última falló: ${v.levelError}; se reintenta en la pasada de mediodía)` : ''}.`}
            {backfillable && (
              <span className="mt-2 block">
                <BackfillButton accountId={accountId} />
              </span>
            )}
          </p>
        )}
        <Panel
          title={PERF_LEVEL_LABEL[level]}
          help={`${incomplete ? 'Faltan días del periodo: las métricas a las que les falta alguno quedan vacías, sin sumas parciales.' : 'Cada fila suma los días del periodo; CTR y tasa de conversión se recalculan de las sumas.'}${SHARE_HELP[level] ?? ''} Pulsa una cabecera para ordenar.`}
          action={
            <span className="text-xs text-muted-foreground">
              {day(v.from)} – {day(v.to)}
              {v.target ? ` · CPL máximo ${money(v.target, v.currency)}` : ' · sin CPL máximo pactado'}
              {v.shareDay ? ` · foto de cuotas descargada el ${day(v.shareDay)}` : ''}
              {v.qsDay ? ` · nivel de calidad del ${day(v.qsDay)}` : ''}
            </span>
          }
          bodyClassName="px-0 pb-0 sm:px-4 sm:pb-4"
        >
          <PerfTable
            key={`${accountId}:${level}:${v.from}:${v.to}:${wasted}`}
            changes={account?.simulated===false ? {account:{id:accountId,name:account.name??account.customerId,simulated:false},level,period:`${day(v.from)} – ${day(v.to)}`}:undefined}
            columns={COLUMNS[level]}
            rows={wasted ? (incomplete ? [] : spendWithoutConversions(v.rows)) : v.rows}
            totals={wasted || incomplete ? null : v.totals}
            currency={v.currency}
            target={v.target}
            defaultSort={{ key: 'cost', dir: 'desc' }}
            csvName={`rendimiento-${level}-${v.from}-${v.to}`}
            askLevel={ASK_LEVELS.includes(level) ? (level as 'campanas' | 'grupos' | 'palabras' | 'anuncios') : undefined}
            empty={wasted ? (incomplete ? 'No se puede valorar gasto sin conversiones hasta completar datos.' : 'No hay palabras con gasto y cero conversiones en los datos disponibles.') : level === 'campanas' ? 'Ninguna campaña con impresiones en este periodo.' : 'Nada con impresiones en este periodo.'}
          />
        </Panel>
        </>
      )}
    </PaginaAds>
  );
}
