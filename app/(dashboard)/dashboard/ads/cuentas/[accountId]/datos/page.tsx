import { Titulo } from '../../../_ui/v2';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CalendarDays, Clock, Table2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, StatCard } from '@/components/ui/page';
import { PaginaAds } from '../../../_ui/pagina';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { PpcContext } from '../../../ppc-context';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { datosView, type DatosBase, type DatosReady } from '@/lib/ads/datos-views';
import type React from 'react';
import { changeActorLabel, DAY_STATUS_LABEL, datosHref, HOURLY_KEEP_DAYS, METRIC_LABEL, type DatosQuery, type DatosVista, type Delta, type DayRow, type MetricKey } from '@/lib/ads/datos';
import { HOURLY_CONV_CSV_SUFFIX, HOURLY_CONV_PROVISIONAL, hourMatrixEmptyReason, type HourMatrixEmpty } from '@/lib/ads/hour-matrix';
import { horaDe } from '@/lib/ads/dias-frescos';
import { lostShort, shareShort, type CsvValue } from '@/lib/ads/datos-csv';
import { day as fmtDay, dayRange, money, NONE, num, pct } from '@/lib/ads/format';
import { OpenPeriodPicker, PeriodPicker } from '../../../_ui/period-picker';
import { CampaignTable, CsvButton, DailyChart, HourMatrixGrid, type CampaignTableRow, type ChartDay } from './datos-ui';
import { hourMatrixView, type HourMatrixView } from './hour-matrix-data';
import { STICKY_COL, STICKY_HEAD, TABLE_BOX } from './table-styles';
import { DeviceTableView, HourActionPanel } from './breakdown-ui';
import { deviceBreakdownData, hourActionContext, type DeviceBreakdownData, type HourActionContext } from '@/lib/ads/breakdown/data';
import { ViewTabs } from '../../../view-tabs';
import { Explain } from '../../../explain';

export const dynamic = 'force-dynamic';

// Google Ads · pestaña «Datos» de una cuenta (29 nov 2026, petición de Enric para Eury): ver por días, por campaña, por
// acción de conversión y por horas lo que ya está descargado, para comprobar lo que dicen los hallazgos y diagnosticar.
// Solo lectura (permiso «view»), sin llamadas a Google y sin acciones de servidor: el periodo, la campaña y la vista van en
// la URL (se puede enlazar, y los hallazgos enlazan aquí con sus fechas), y el CSV se arma en el navegador.

const WEEKDAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
// ADS-17-DATOS: etiquetas cortas para que a 390 px «Por horas» se vea sin desplazar la fila de pestañas.
const VISTAS: { key: DatosVista; label: string }[] = [
  { key: 'dias', label: 'Por días' },
  { key: 'campanas', label: 'Por campaña' },
  { key: 'conversiones', label: 'Por conversión' },
  { key: 'horas', label: 'Por horas' }
];
const STATUS_TONE: Record<string, 'warning' | 'neutral' | 'info'> = { incompleto: 'warning', sin_confirmar: 'neutral', sin_datos: 'neutral', en_curso: 'info' };
const RATIO_KEYS: MetricKey[] = ['ctr', 'convRate', 'share', 'budgetLost', 'rankLost'];

function fmtMetric(key: MetricKey, v: number | null | undefined, cur: string | null): string {
  if (v === null || v === undefined) return NONE;
  if (key === 'cost' || key === 'cpc' || key === 'cpl') return money(v, cur);
  if (key === 'ctr' || key === 'convRate') return pct(v, 1);
  if (key === 'share') return shareShort(v);
  if (key === 'budgetLost' || key === 'rankLost') return lostShort(v);
  if (key === 'conversions') return num(v, 1);
  return num(v, 0);
}

/** «+120 € (+15 %) frente a 800 €», «+1,2 puntos (antes 4,1 %)» o «sin datos del periodo anterior». Sin juicio de bueno o malo. */
function deltaText(key: MetricKey, d: Delta, cur: string | null): string {
  if (d.prev === null) return 'sin datos del periodo anterior';
  // Fable: con días sin datos o hoy en curso en un lado, las sumas no se restan.
  if (d.withheld) return `antes ${fmtMetric(key, d.prev, cur)} · sin diferencia: hay días sin datos o en curso`;
  // «Menos del 10 %» o «más del 90 %» no son cifras exactas: sin diferencia numérica (revisor).
  const inexact = (x: number) => (key === 'share' && x <= 0.1) || ((key === 'share' || key === 'budgetLost' || key === 'rankLost') && Math.abs(x - 0.9001) < 5e-5);
  if (d.cur === null || d.diff === null || inexact(d.cur) || inexact(d.prev)) return `antes ${fmtMetric(key, d.prev, cur)}`;
  if (d.diff === 0) return `igual que antes (${fmtMetric(key, d.prev, cur)})`;
  const sign = d.diff > 0 ? '+' : '−';
  if (RATIO_KEYS.includes(key)) return `${sign}${num(Math.abs(d.diff) * 100, 1)} puntos (antes ${fmtMetric(key, d.prev, cur)})`;
  const abs = key === 'cost' || key === 'cpc' || key === 'cpl' ? money(Math.abs(d.diff), cur) : num(Math.abs(d.diff), key === 'conversions' ? 1 : 0);
  return `${sign}${abs}${d.ratio !== null ? ` (${sign}${pct(Math.abs(d.ratio))})` : ''} frente a ${fmtMetric(key, d.prev, cur)}`;
}

function DayMarks({ r }: { r: DayRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      {r.status !== 'completo' && (
        <Badge tone={STATUS_TONE[r.status] ?? 'neutral'} title={r.status === 'sin_datos' ? 'No se ha descargado: no es un cero.' : r.status === 'incompleto' ? 'La descarga lo vio a medias: las cifras pueden quedarse cortas.' : r.status === 'sin_confirmar' ? 'Hay cifras, pero la descarga no ha confirmado que estén todas.' : 'Las cifras de hoy siguen subiendo.'}>
          {DAY_STATUS_LABEL[r.status]}
        </Badge>
      )}
      {r.events.map((e, i) => (
        <Badge key={i} tone={e.kind === 'festivo' ? 'info' : 'neutral'} title={e.title}>
          {e.kind === 'festivo' ? 'festivo' : e.kind === 'google' ? 'cambio de Google' : 'calendario'}: {e.title.length > 28 ? `${e.title.slice(0, 27)}…` : e.title}
        </Badge>
      ))}
      {r.changes.map((c) => (
        <Badge key={c.actor} tone="warning" title={`${changeActorLabel(c.actor).hint} Míralos en la ficha de la cuenta o en Google Ads.`}>
          {c.n} cambio{c.n > 1 ? 's' : ''} {changeActorLabel(c.actor).label}
        </Badge>
      ))}
      {r.campaignOff && <Badge tone="neutral">campaña {r.campaignOff}</Badge>}
    </span>
  );
}

export default async function AdsDatosPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<DatosQuery> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const q = await searchParams;
  const v = await datosView(user.tenantId, accountId, q);
  if (!v) notFound();
  // R2: las cifras del periodo solo existen con días maduros. Sin ellos quedan la cabecera, los filtros y la observación
  // operativa de un día («Por horas»); no se consulta ni se propone nada con las fechas pedidas.
  const ready: DatosReady | null = v.status === 'ready' ? v : null;
  // ADS-17-DATOS: la matriz del periodo solo se lee en «Por horas» (de ads_hourly_campaign, sin llamar a Google). Si falla,
  // se dice en la sección y el resto de la pantalla sigue.
  const hm: HourMatrixView | null | 'error' =
    ready && ready.vista === 'horas'
      ? await hourMatrixView(user.tenantId, ready.accountId, { from: ready.period.from, to: ready.period.to, campaign: ready.campaign }).catch((e) => {
          console.error('[ads] datos · matriz por horas:', e instanceof Error ? e.message : e);
          return 'error' as const;
        })
      : null;
  // ADS-17-DATOS18: dispositivo (en «Por campaña») y contexto de llamadas y formularios (en «Por horas»). Solo lo guardado,
  // por tenant y cuenta; si una lectura falla, su sección lo dice y el resto sigue.
  const scope = ready ? { from: ready.period.from, to: ready.period.to, campaign: ready.campaign } : null;
  const fail = (what: string) => (e: unknown) => {
    console.error(`[ads] datos · ${what}:`, e instanceof Error ? e.message : e);
    return 'error' as const;
  };
  const dev: DeviceBreakdownData | null | 'error' = scope && v.vista === 'campanas' ? await deviceBreakdownData(user.tenantId, v.accountId, scope).catch(fail('dispositivo')) : null;
  const hac: HourActionContext | null | 'error' = scope && v.vista === 'horas' ? await hourActionContext(user.tenantId, v.accountId, scope).catch(fail('llamadas y formularios')) : null;
  // ADS-17-DATOS: un `?dia=` válido en la URL (los avisos enlazan así) pone el detalle de ese día arriba; sin él, la matriz
  // del periodo va primero y el día queda plegado. Solo se arrastra `dia` en los enlaces si llegó explícito.
  const matrix = hm && hm!=='error' ? hm.matrix : null;
  const segments = dev && dev!=='error' && !dev.campaignUnknown && dev.facts.length ? dev.coverage : null;
  const options = matrix?.total && !matrix.daysOutside && matrix.daysSeen===matrix.days && !matrix.daysPartial &&
    !matrix.includesToday && !matrix.total.convMissing ? [1,2,3,4,5,6] :
    segments?.matches && !segments.error && segments.daysWithData===segments.days ? [24,25,26,27,28] :
    ready?.vista==='conversiones' && ready.byAction?.columns.length ? [59,60,61,65] : [];
  const canReview = ready !== null && options.length>0 && !ready.totals.daysGap && !ready.simulated && !ready.campaignUnknown && (await checkPermission('edit')).ok;
  const diaExplicit = v.vista === 'horas' && typeof q.dia === 'string' && v.hourly?.day === q.dia;
  // Lo pedido, no el recorte: selector, enlaces y formularios conservan el significado de la URL.
  const p = v.maturity.requested;
  // Selector de fechas (4 dic 2026): «este mes» y «mes pasado» viajan como `p`, igual que los «últimos N días».
  const custom = p.key === 'custom';
  const quick = p.preset ?? (p.key === 'custom' ? null : (p.key as 'mes' | 'mes_pasado'));
  /** Enlace a esta misma pantalla cambiando lo que se pida y conservando lo demás. */
  const link = (over: { vista?: DatosVista; preset?: number | null; from?: string | null; to?: string | null; campaign?: string | null; compare?: boolean; dia?: string | null }) =>
    datosHref(v.accountId, {
      vista: over.vista ?? v.vista,
      ...(over.preset !== undefined ? { preset: over.preset } : custom ? { from: p.from, to: p.to } : { preset: quick }),
      ...(over.from !== undefined ? { from: over.from, to: over.to } : {}),
      campaign: over.campaign !== undefined ? over.campaign : v.campaign,
      compare: over.compare ?? p.compare,
      dia: over.dia !== undefined ? over.dia : diaExplicit ? (v.hourly?.day ?? null) : null
    });
  // Los CSV del periodo llevan las fechas que cuentan; el de un día (HoursView) solo usa el número de cuenta y su día.
  const customerDigits = v.customerIdLabel.replace(/\D/g, '');
  const slug = ready ? `${customerDigits}_${ready.period.from}_${ready.period.to}${ready.campaign ? `_${ready.campaign}` : ''}` : customerDigits;

  return (
    <PaginaAds className="space-y-6">
      {/* Piloto PA-PRES-01: la cabecera de la cuenta (layout) dice qué cuenta es y si es simulada. */}
      <Titulo>Datos de la cuenta</Titulo>

      {/* Piloto PA-PRES-01 (§3.6 del diseño v2): el periodo es una barra, no una sección. Siempre a la vista, en texto, las
          fechas, la campaña y la comparación (I7: «Ver estos datos» llega con su periodo a la vista y sin formulario abierto).
          Los periodos rápidos son un filtro, no una fila de pestañas. El formulario va plegado; se abre solo con un aviso. */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* 4 dic 2026: el selector de fechas común (el mismo del Resumen, Rendimiento y «¿por qué?»). */}
          <PeriodPicker period={p} maturity={v.maturity} today={v.today} note={v.campaignName ? `campaña «${v.campaignName}»` : 'todas las campañas'} />
        </div>
        {v.campaignUnknown && <p className="text-sm text-warning-strong">Esa campaña no está en esta cuenta: se enseñan todas.</p>}
        <details className="text-sm" open={Boolean(v.campaignUnknown)}>
          <summary className="cursor-pointer text-sm text-muted-foreground underline-offset-2 hover:underline">Cambiar de campaña</summary>
          {/* Formulario GET: desde/hasta, campaña y comparación van a la URL (enlazable) sin acciones de servidor. */}
          <form method="get" className="mt-2 flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 text-sm">
            <input type="hidden" name="vista" value={v.vista} />
            {custom ? (
              <>
                <input type="hidden" name="desde" value={p.from} />
                <input type="hidden" name="hasta" value={p.to} />
              </>
            ) : (
              <input type="hidden" name="p" value={p.key} />
            )}
            {!p.compare && <input type="hidden" name="comparar" value="0" />}
            {diaExplicit && v.hourly && <input type="hidden" name="dia" value={v.hourly.day} />}
            <label className="grid gap-1">
              <span className="text-xs text-muted-foreground">Campaña</span>
              <select name="campana" defaultValue={v.campaign ?? ''} className="h-9 max-w-72 rounded-md border bg-background px-2">
                <option value="">Todas las campañas</option>
                {v.campaigns.map((c) => (
                  <option key={c.nativeId} value={c.nativeId}>
                    {c.name}
                    {c.removed ? ' (quitada)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" size="sm">
              Aplicar
            </Button>
          </form>
        </details>
      </div>

      <ViewTabs tabs={VISTAS.map((t) => ({ key: t.key, label: t.label, href: link({ vista: t.key }) }))} active={v.vista} label="Vistas de los datos" />

      {canReview && ready && ready.totals.m && <PpcContext account={{id:v.accountId,name:v.accountName,simulated:v.simulated}}
        allowed={options} campaignId={v.campaign??undefined}
        label={matrix?'Revisar horarios y pujas':segments?'Revisar dispositivos y redes':'Revisar objetivos de conversión'}
        source={{title:v.campaignName??v.accountName,lines:[
          `${dayRange(ready.period.from,ready.period.to)} · ${ready.totals.m.clicks} clics · ${money(ready.totals.m.cost,v.currency)} · ${ready.totals.m.conversions} conversiones`,
          matrix?'Contrasta cada franja con las llamadas y los formularios antes de excluirla.':segments?'Comprueba el gasto y las conversiones de cada dispositivo y red.':'Contrasta las acciones con el embudo del cliente.'
        ]}}/>}

      {/* Sin días maduros, el detalle de un día sigue disponible: es observación operativa, no una cifra del periodo. */}
      {!ready && v.vista === 'horas' && v.hourly && <HoursView v={v} slug={slug} link={link} />}
      {!ready && (
        <EmptyState
          title="Sin días maduros"
          description="El periodo elegido aún no incluye días maduros."
          action={<OpenPeriodPicker />}
        />
      )}

      {ready?.vista === 'dias' && <DaysView v={ready} slug={slug} />}
      {ready?.vista === 'campanas' && (
        <>
          <CampaignsView v={ready} slug={slug} link={link} />
          <DeviceSection v={ready} dev={dev} slug={slug} />
        </>
      )}
      {ready?.vista === 'conversiones' && <ConversionsView v={ready} slug={slug} />}
      {ready?.vista === 'horas' &&
        (diaExplicit ? (
          <>
            <HoursView v={ready} slug={slug} link={link} />
            <HourMatrixSection v={ready} hm={hm} slug={slug} link={link} folded />
            <HourActionSection v={ready} hac={hac} slug={slug} />
          </>
        ) : (
          <>
            <HourMatrixSection v={ready} hm={hm} slug={slug} link={link} />
            <HourActionSection v={ready} hac={hac} slug={slug} />
            <HoursView v={ready} slug={slug} link={link} folded />
          </>
        ))}
    </PaginaAds>
  );
}

// --- Por días ------------------------------------------------------------------------------------------------------------

const DAY_COLS: MetricKey[] = ['cost', 'impressions', 'clicks', 'ctr', 'cpc', 'conversions', 'convRate', 'cpl', 'share', 'budgetLost', 'rankLost'];
const SHORT: Partial<Record<MetricKey, string>> = { convRate: 'Tasa conv.', share: 'Cuota', budgetLost: 'Perdida presup.', rankLost: 'Perdida ranking' };
/** Supervisión F7: en la tira, el nombre entero (las abreviaturas de SHORT, solo en la cabecera de la tabla). */
const stripLabel = (k: MetricKey) => (k === 'share' ? 'Sale en (cuota de impresiones, Búsqueda)' : k === 'budgetLost' || k === 'rankLost' ? `${METRIC_LABEL[k]} (Búsqueda)` : METRIC_LABEL[k]);
const HINT: Partial<Record<MetricKey, string>> = {
  convRate: 'Conversiones ÷ clics',
  share: 'Cuota de impresiones de Búsqueda, ponderada por las búsquedas en las que se podía salir',
  budgetLost: 'Parte de esas búsquedas perdida porque se acabó el presupuesto del día',
  rankLost: 'Parte de esas búsquedas perdida por falta de fuerza del anuncio (puja o calidad)'
};
const DECIMALS: Partial<Record<MetricKey, number>> = { impressions: 0, clicks: 0, ctr: 4, convRate: 4, share: 4, budgetLost: 4, rankLost: 4 };

function DaysView({ v, slug }: { v: DatosReady; slug: string }) {
  const cur = v.currency;
  const t = v.totals;
  // Piloto PA-PRES-01 (§3.6): 4 cifras destacadas y las otras 7 en una tira secundaria siempre visible (no plegada: un
  // hallazgo de cuota o de pérdida por presupuesto encuentra su cifra sin clic).
  const cards: MetricKey[] = ['cost', 'conversions', 'cpl', 'clicks'];
  const strip: MetricKey[] = ['impressions', 'ctr', 'convRate', 'cpc', 'share', 'budgetLost', 'rankLost'];
  const chart: ChartDay[] = v.days.map((d, i) => {
    const prev = v.prevDays?.[i] ?? null;
    return { day: d.day, v: d.m, prevDay: prev?.day ?? null, p: prev?.m ?? null, marked: d.events.length > 0 || d.changes.length > 0 };
  });
  const csvRows: CsvValue[][] = v.days.map((d) => [
    d.day,
    DAY_STATUS_LABEL[d.status],
    ...DAY_COLS.map((k) => d.m?.[k]),
    d.m?.convByConvDate,
    [...d.events.map((e) => e.title), ...d.changes.map((c) => `${c.n} cambio(s) ${changeActorLabel(c.actor).label}`), ...(d.campaignOff ? [`campaña ${d.campaignOff}`] : [])].join(' · ')
  ]);
  if (t.m) csvRows.push(['Total', `${t.daysWithData} de ${t.days} días con cifra`, ...DAY_COLS.map((k) => t.m![k]), t.m.convByConvDate, '']);
  if (v.prevTotals?.m) {
    const m = v.prevTotals.m;
    csvRows.push([`Periodo anterior (${v.period.prevFrom} a ${v.period.prevTo})`, `${v.prevTotals.daysWithData} de ${v.prevTotals.days} días con cifra`, ...DAY_COLS.map((k) => m[k]), m.convByConvDate, '']);
  }
  const csvHeaders = ['Día', 'Estado', ...DAY_COLS.map((k) => METRIC_LABEL[k]), 'Conversiones por día de conversión', 'Marcas'];
  const csvDecimals = [0, 0, ...DAY_COLS.map((k) => DECIMALS[k] ?? 2), 2, 0];
  return (
    <div className="space-y-6">
      {!t.m ? (
        <EmptyState icon={CalendarDays} title="No hay datos de este periodo" description="Ningún día del periodo se ha descargado todavía (no es un cero). Prueba con otro periodo o mira en la ficha de la cuenta cuándo fue la última descarga." />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((k) => (
              <StatCard key={k} label={k === 'conversions' ? 'Conversiones (día del clic)' : METRIC_LABEL[k]} value={fmtMetric(k, t.m![k], cur)} hint={v.deltas ? deltaText(k, v.deltas[k], cur) : undefined} />
            ))}
          </div>
          <ul aria-label="Otras cifras del periodo" className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
            {strip.map((k) => (
              <li key={k} className="flex items-baseline gap-1.5">
                <span className="text-xs text-muted-foreground">{stripLabel(k)}</span>
                <strong className="tabular-nums">{fmtMetric(k, t.m![k], cur)}</strong>
                {(v.deltas || HINT[k]) && (
                  <Explain label={v.deltas ? 'frente a antes' : 'qué es'}>
                    {HINT[k] && <span className="block">{HINT[k]}.</span>}
                    {v.deltas && <span className="block">{deltaText(k, v.deltas[k], cur)}</span>}
                  </Explain>
                )}
              </li>
            ))}
          </ul>
          {t.daysNotComplete > 0 && (
            <p role="status" className="flex items-start gap-2 text-sm text-warning-strong">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t.daysNotComplete} de {t.days} días no están completos (sin datos, a medias, sin confirmar o en curso): los totales pueden quedarse cortos. Cada día lo dice en su fila.
            </p>
          )}
          {v.prevTotals && v.prevTotals.daysNotComplete > 0 && v.prevTotals.m && <p className="text-xs text-muted-foreground">El periodo anterior tiene {v.prevTotals.daysNotComplete} día(s) no completos: la comparación es aproximada.</p>}
          <Section title="Serie diaria" description="Elige la cifra. La línea discontinua es el mismo día del periodo anterior.">
            <DailyChart days={chart} currency={cur} compare={v.period.compare} />
          </Section>
        </>
      )}
      <Section
        title="Día a día"
        summary={`Conversiones por día del clic (como Google Ads) y, aparte, por día de la conversión. La cuota y lo perdido por presupuesto y por ranking son de las campañas de Búsqueda, ponderados por las búsquedas en las que se podía salir. Los cambios cuentan todos: de la agencia, del cliente, de Google, de una herramienta y de autor desconocido.${!v.eventsKnown ? ' No se pudo leer el calendario: faltan las marcas de festivos.' : ''}${!v.changesKnown ? ' No se pudo leer el historial de cambios: faltan sus marcas (no quiere decir que no los hubiera).' : ''}`}
        actions={<CsvButton filename={`datos_dias_${slug}.csv`} headers={csvHeaders} rows={csvRows} decimals={csvDecimals} />}
      >
        <div className={TABLE_BOX}>
          <table className="w-full text-sm">
            <thead className={STICKY_HEAD}>
              <tr>
                <th scope="col" className="sticky left-0 z-20 bg-muted px-3 py-2 text-left font-medium">
                  Día
                </th>
                {DAY_COLS.map((k) => (
                  <th key={k} scope="col" className="px-3 py-2 text-right font-medium">
                    {HINT[k] ? <Explain label={SHORT[k] ?? METRIC_LABEL[k]}>{HINT[k]}</Explain> : SHORT[k] ?? METRIC_LABEL[k]}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  <Explain label="Conv. día conv.">Conversiones agrupadas por la fecha en que ocurrieron.</Explain>
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Marcas
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {[...v.days].reverse().map((d) => (
                <tr key={d.day} className={d.m ? undefined : 'text-muted-foreground'}>
                  <th scope="row" className={`${STICKY_COL} px-3 py-1.5 text-left font-normal whitespace-nowrap`}>
                    {WEEKDAY[d.weekday]} {fmtDay(d.day)}
                  </th>
                  {DAY_COLS.map((k) => (
                    <td key={k} className="px-3 py-1.5 text-right tabular-nums">
                      {d.m ? fmtMetric(k, d.m[k], v.currency) : NONE}
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right tabular-nums">{d.m ? num(d.m.convByConvDate, 1) : NONE}</td>
                  <td className="px-3 py-1.5">
                    <DayMarks r={d} />
                  </td>
                </tr>
              ))}
            </tbody>
            {t.m && (
              <tfoot className="border-t-2 bg-muted/30 font-medium">
                <tr>
                  <th scope="row" className="px-3 py-1.5 text-left">
                    Total ({t.daysWithData} de {t.days} días con cifra)
                  </th>
                  {DAY_COLS.map((k) => (
                    <td key={k} className="px-3 py-1.5 text-right tabular-nums">
                      {fmtMetric(k, t.m![k], v.currency)}
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(t.m.convByConvDate, 1)}</td>
                  <td />
                </tr>
                {v.prevTotals && (
                  <tr className="font-normal text-muted-foreground">
                    <th scope="row" className="px-3 py-1.5 text-left font-normal">
                      Periodo anterior ({dayRange(v.period.prevFrom, v.period.prevTo)})
                    </th>
                    {DAY_COLS.map((k) => (
                      <td key={k} className="px-3 py-1.5 text-right tabular-nums">
                        {fmtMetric(k, v.prevTotals!.m?.[k], v.currency)}
                      </td>
                    ))}
                    <td className="px-3 py-1.5 text-right tabular-nums">{v.prevTotals.m ? num(v.prevTotals.m.convByConvDate, 1) : NONE}</td>
                    <td className="px-3 py-1.5 text-xs">{v.prevTotals.m ? `${v.prevTotals.daysWithData} de ${v.prevTotals.days} días con cifra` : 'sin datos'}</td>
                  </tr>
                )}
              </tfoot>
            )}
          </table>
        </div>
      </Section>
    </div>
  );
}

// --- Por campaña -----------------------------------------------------------------------------------------------------------

function CampaignsView({ v, slug, link }: { v: DatosReady; slug: string; link: (o: { vista?: DatosVista; campaign?: string | null }) => string }) {
  const rows: CampaignTableRow[] = (v.byCampaign ?? []).map((r) => ({ nativeId: r.nativeId, name: r.name, channel: r.channel, status: r.status, href: link({ vista: 'dias', campaign: r.nativeId }), m: r.m }));
  return (
    <Section title="Por campaña" description={`${dayRange(v.period.from, v.period.to)}. Todas las campañas de la cuenta (el filtro de campaña no se aplica aquí). Pulsa una columna para ordenar y un nombre para verla por días.`}>
      {rows.length ? (
        <CampaignTable rows={rows} currency={v.currency} filename={`datos_campanas_${slug}.csv`} />
      ) : (
        <EmptyState icon={Table2} title="No hay campañas con datos en este periodo" description="La cuenta no tiene campañas descargadas o ninguna tuvo actividad en estas fechas. Prueba con un periodo más largo." />
      )}
      {v.totals.daysNotComplete > 0 && <p className="mt-2 text-xs text-muted-foreground">{v.totals.daysNotComplete} día(s) del periodo no están completos: las cifras pueden quedarse cortas.</p>}
    </Section>
  );
}

// --- Por dispositivo (ADS-17-DATOS18, T36) -----------------------------------------------------------------------------------

function DeviceSection({ v, dev, slug }: { v: DatosReady; dev: DeviceBreakdownData | null | 'error'; slug: string }) {
  const title = 'Por dispositivo';
  const scope = v.campaignName ? `campaña «${v.campaignName}»` : 'todas las campañas';
  if (dev === 'error' || dev === null)
    return (
      <Section title={title}>
        <EmptyState icon={TriangleAlert} title="No se pudo leer el desglose" description="El resto de la pantalla sí está bien. Vuelve a cargar en un rato." />
      </Section>
    );
  const c = dev.coverage;
  if (dev.campaignUnknown || !dev.facts.length) {
    return (
      <Section title={title} summary={`${dayRange(v.period.from, v.period.to)} · ${scope}`}>
        <EmptyState
          icon={Table2}
          title={!c.since || !c.lastOk ? 'Aún sin desglose por dispositivo' : 'Sin datos por dispositivo en este periodo'}
          description={!c.since || !c.lastOk ? 'La descarga de dispositivos todavía no ha corrido en esta cuenta.' : 'Ningún día del periodo tiene desglose (no es un cero).'}
        />
      </Section>
    );
  }
  const gaps = [
    c.daysWithData < c.days ? `${c.daysWithData} de ${diasN(c.days)} con desglose` : `${diasN(c.days)} con desglose`,
    c.matches === false ? 'no cuadra con el diario' : c.matches ? 'cuadra con el diario' : null,
    c.lastOk && c.lastOk < v.period.to ? `hasta el ${fmtDay(c.lastOk)}` : null,
    c.error ? 'la última descarga falló' : null
  ].filter(Boolean);
  const warn = c.daysWithData < c.days || c.matches === false || Boolean(c.error);
  return (
    <Section
      title={title}
      summary={`${dayRange(v.period.from, v.period.to)} · ${scope}`}
      description="Sale del desglose campaña × dispositivo × red que ya se descarga. «Frente al resto» marca un CPL de más de 1,5 veces el del resto. Exige 10 conversiones en cada lado y tasas claramente distintas. Describe; no propone pujas."
    >
      <div className="space-y-3">
        <p role="status" className={`flex flex-wrap items-center gap-1.5 text-sm ${warn ? 'text-warning-strong' : 'text-muted-foreground'}`}>
          {v.simulated && <Badge tone="info">cuenta simulada</Badge>}
          {gaps.join(' · ')}.
        </p>
        <DeviceTableView facts={dev.facts} currency={v.currency} filename={`datos_dispositivo_${slug}.csv`} />
      </div>
    </Section>
  );
}

// --- Por acción de conversión ----------------------------------------------------------------------------------------------

function ConversionsView({ v, slug }: { v: DatosReady; slug: string }) {
  const pv = v.byAction!;
  const headers = ['Día', 'Estado', ...pv.columns.map((c) => `${c.name} (${c.primary ? 'principal' : 'secundaria'})`)];
  const csvRows: CsvValue[][] = pv.rows.map((r) => [r.day, DAY_STATUS_LABEL[r.status], ...r.cells.map((c) => c.value)]);
  csvRows.push(['Total', '', ...pv.columns.map((c) => c.total)]);
  return (
    <div className="space-y-6">
      <Section title="Acciones de conversión" description="Principal: cuenta en «Conversiones» y en el CPL. Secundaria: solo en «Todas las conversiones» (se enseña esa cifra).">
        {pv.columns.length ? (
          <ul className="divide-y rounded-lg border text-sm">
            {pv.columns.map((c) => (
              <li key={c.resourceName} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="flex flex-wrap items-center gap-1.5">
                  {c.name}
                  <Badge tone={c.primary ? 'success' : 'neutral'}>{c.primary ? 'principal' : 'secundaria'}</Badge>
                  {c.unclassified && (
                    <Badge tone="warning" title="Aún no se ha descargado la ficha de esta acción: principal o secundaria se deduce de si suma «Conversiones».">
                      sin clasificar
                    </Badge>
                  )}
                  {c.lagNote && (
                    <Badge tone="warning" title={c.lagNote}>
                      <Clock className="size-3" aria-hidden /> llega con retraso
                    </Badge>
                  )}
                </span>
                <span className="tabular-nums">{num(c.total, 1)} en el periodo</span>
                {c.lagNote && <span className="w-full text-xs text-muted-foreground">{c.lagNote}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Table2} title="Ninguna acción registró conversiones en este periodo" description={v.totals.m ? 'Los días descargados tienen 0 conversiones en todas las acciones.' : 'No hay días descargados en este periodo (no es un cero).'} />
        )}
      </Section>
      {pv.columns.length > 0 && (
        <Section title="Por día y acción" description="«*»: días que esa acción aún puede recibir (importadas o subidas): un 0 ahí puede no ser definitivo." actions={<CsvButton filename={`datos_conversiones_${slug}.csv`} headers={headers} rows={csvRows} />}>
          <div className={TABLE_BOX}>
            <table className="w-full text-sm">
              <thead className={STICKY_HEAD}>
                <tr>
                  <th scope="col" className="sticky left-0 z-20 bg-muted px-3 py-2 text-left font-medium">
                    Día
                  </th>
                  {pv.columns.map((c) => (
                    <th key={c.resourceName} scope="col" className="px-3 py-2 text-right font-medium">
                      {c.name}
                      <span className="block font-normal">{c.primary ? 'principal' : 'secundaria'}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {[...pv.rows].reverse().map((r) => (
                  <tr key={r.day}>
                    <th scope="row" className={`${STICKY_COL} px-3 py-1.5 text-left font-normal whitespace-nowrap`}>
                      {fmtDay(r.day)} {r.status !== 'completo' && <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{DAY_STATUS_LABEL[r.status]}</Badge>}
                    </th>
                    {r.cells.map((c, i) => (
                      <td key={i} className="px-3 py-1.5 text-right tabular-nums">
                        {c.value === null ? NONE : num(c.value, 1)}
                        {c.late && <><span aria-hidden>*</span><span className="sr-only"> Aún puede cambiar</span></>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 bg-muted/30 font-medium">
                <tr>
                  <th scope="row" className="px-3 py-1.5 text-left">
                    Total
                  </th>
                  {pv.columns.map((c) => (
                    <td key={c.resourceName} className="px-3 py-1.5 text-right tabular-nums">
                      {num(c.total, 1)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </Section>
      )}
    </div>
  );
}

// --- Por horas: matriz del periodo (ADS-17-DATOS) ----------------------------------------------------------------------------

/**
 * Sección normal o plegada (ADS-17-DATOS). Plegada, el título y la línea corta van en el `summary` y el contenido se abre
 * con un clic; la ayuda del «(?)» se omite y las acciones (CSV) pasan dentro, para no anidar tarjetas.
 */
function Panel({ fold, title, description, summary, actions, children }: { fold?: boolean; title: string; description?: string; summary?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  if (!fold)
    return (
      <Section title={title} description={description} summary={summary} actions={actions}>
        {children}
      </Section>
    );
  return (
    <details className="rounded-xl border bg-card shadow-xs">
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-2 gap-y-0.5 px-5 py-3 text-sm">
        <span className="font-semibold">{title}</span>
        {summary && <span className="text-muted-foreground">{summary}</span>}
      </summary>
      <div className="space-y-3 border-t p-5">
        {actions && <div className="flex flex-wrap justify-end gap-2">{actions}</div>}
        {children}
      </div>
    </details>
  );
}

const diasN = (n: number) => `${n} día${n === 1 ? '' : 's'}`;

/** Título y texto del estado vacío de la matriz, sin fechas ISO: los días van con el formato corto de la pantalla. */
function emptyText(e: HourMatrixEmpty): { title: string; description: string; today?: boolean } {
  switch (e.kind) {
    case 'sin_historico':
      return { title: 'Aún sin datos por horas', description: 'Esta cuenta todavía no tiene descargas por horas.' };
    case 'historico_reciente':
      return e.startsToday
        ? { title: 'Histórico por horas recién iniciado', description: 'Empezó hoy: el periodo es anterior. Mira hoy o vuelve mañana.', today: true }
        : { title: 'Histórico por horas recién iniciado', description: `Empezó el ${fmtDay(e.firstDay)}: el periodo es anterior. Elige uno desde ese día.` };
    case 'fuera_de_lo_guardado':
      return { title: 'Periodo fuera de lo guardado', description: `Por horas solo se guardan los últimos ${e.keepDays} días. Elige un periodo más reciente.` };
    case 'futuro':
      return { title: 'Periodo aún por llegar', description: 'Ningún día del periodo ha empezado todavía.' };
    default:
      return { title: 'Sin datos por horas en este periodo', description: 'Ningún día del periodo se descargó por horas (no es un cero).' };
  }
}

function HourMatrixSection({ v, hm, slug, link, folded }: { v: DatosReady; hm: HourMatrixView | null | 'error'; slug: string; link: (o: { dia?: string | null }) => string; folded?: boolean }) {
  const title = 'Semana × hora';
  const scope = v.campaignName ? `campaña «${v.campaignName}»` : 'todas las campañas';
  if (hm === 'error' || hm === null) {
    return (
      <Panel fold={folded} title={title}>
        <EmptyState icon={TriangleAlert} title="No se pudo leer la matriz" description="El resto de la pantalla sí está bien. Vuelve a cargar en un rato." />
      </Panel>
    );
  }
  const m = hm.matrix;
  const empty = hourMatrixEmptyReason(m, hm.firstHourlyDay, v.today, HOURLY_KEEP_DAYS);
  if (!m.from || !m.to || empty) {
    const t = emptyText(empty ?? { kind: 'sin_dias_vistos' });
    return (
      <Panel fold={folded} title={title} summary={`${dayRange(v.period.from, v.period.to)} · ${scope}`}>
        <EmptyState
          icon={Clock}
          title={t.title}
          description={t.description}
          action={
            t.today ? (
              <Button asChild size="sm" variant="outline">
                <Link href={link({ dia: v.today })}>Ver hoy hora a hora</Link>
              </Button>
            ) : undefined
          }
        />
      </Panel>
    );
  }
  const notes = [
    `${m.daysSeen} de ${diasN(m.days)} con datos`,
    m.daysPartial ? `${m.daysPartial} a medias` : null,
    m.daysBeforeHistory ? `${diasN(m.daysBeforeHistory)} antes de empezar el histórico por horas` : null,
    m.daysOld ? `${diasN(m.daysOld)} fuera (solo se guardan ${HOURLY_KEEP_DAYS})` : null,
    m.includesToday ? 'hoy, en curso' : null,
    m.total?.convMissing ? `${m.total.convMissing} fila${m.total.convMissing === 1 ? '' : 's'} sin dato de conversiones` : null
  ].filter(Boolean);
  return (
    <Panel fold={folded} title={title} summary={`${dayRange(m.from, m.to)} · ${scope}`} description="Horas en filas y días de la semana en columnas. «Cómo se cuenta», al pie.">
      <div className="space-y-3">
        <p role="status" className={`text-sm ${m.daysSeen < m.days || m.daysPartial || m.total?.convMissing ? 'text-warning-strong' : 'text-muted-foreground'}`}>
          {notes.join(' · ')}.
        </p>
        <HourMatrixGrid matrix={m} currency={v.currency} filename={`datos_horas_matriz_${slug}.csv`} />
        <p className="text-sm text-muted-foreground">Describe lo que pasó; no es una recomendación de excluir horas. Con pocos días por celda, una diferencia puede ser azar.</p>
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground underline-offset-2 hover:underline">Cómo se cuenta</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Sale de la descarga por horas que ya se guarda; no se pide nada nuevo a Google.</li>
            <li>Un día cuenta hasta la última hora que vio la descarga, con unas 2 horas de retraso. Las horas siguientes quedan sin datos.</li>
            <li>Una hora vista sin filas es 0: Google no devuelve horas sin impresiones.</li>
            <li>Las conversiones van a la hora del clic. Son lo que vio el latido ese día: las tardías no se añaden después.</li>
            <li>«sin dato»: Google no dio las conversiones de alguna fila. No se cuenta como 0 ni se calcula el CPL.</li>
            <li>Horas de la cuenta ({hm.timeZone}).</li>
          </ul>
        </details>
      </div>
    </Panel>
  );
}

// --- Por horas: llamadas y formularios (ADS-17-DATOS18, T12/T13) ------------------------------------------------------------

function HourActionSection({ v, hac, slug }: { v: DatosReady; hac: HourActionContext | null | 'error'; slug: string }) {
  const title = 'Llamadas y formularios por hora';
  const scope = v.campaignName ? `campaña «${v.campaignName}»` : 'todas las campañas';
  // Plegada: es una lectura de apoyo que necesita un archivo; la matriz sigue siendo lo primero.
  return (
    <Panel fold title={title} summary={`${dayRange(v.period.from, v.period.to)} · ${scope}`}>
      {hac === 'error' || hac === null ? (
        <EmptyState icon={TriangleAlert} title="No se pudo preparar la lectura" description="El resto de la pantalla sí está bien. Vuelve a cargar en un rato." />
      ) : (
        <HourActionPanel known={hac.actions} stored={hac.stored} simulated={v.simulated} from={v.period.from} to={v.period.to} campaignName={hac.campaignName} filename={`datos_llamadas_formularios_${slug}.csv`} />
      )}
    </Panel>
  );
}

// --- Por horas -------------------------------------------------------------------------------------------------------------

function HoursView({ v, slug, link, folded }: { v: DatosBase; slug: string; link: (o: { vista?: DatosVista; dia?: string | null }) => string; folded?: boolean }) {
  const h = v.hourly!;
  const requested = v.maturity.requested;
  const st = h.state;
  const cur = v.currency;
  return (
    <Panel
      fold={folded}
      title={folded ? 'Un día hora a hora' : `Un día hora a hora · ${fmtDay(h.day, { year: true })}`}
      summary={folded ? fmtDay(h.day, { year: true }) : undefined}
      description={`Solo se guardan los últimos ${HOURLY_KEEP_DAYS} días, y solo desde que se sigue la cuenta: se descargan cada hora del día en curso (de 7 a 23) con unas 2 horas de retraso.`}
      actions={st.ok ? <CsvButton filename={`datos_horas_${slug.split('_')[0]}_${h.day}${v.campaign ? `_${v.campaign}` : ''}.csv`} headers={['Hora', 'Impresiones', 'Clics', 'CTR', 'Gasto', 'CPC', `Conversiones${HOURLY_CONV_CSV_SUFFIX}`]}rows={st.rows.map((r) => [`${String(r.hour).padStart(2, '0')}:00`, r.m?.impressions, r.m?.clicks, r.m?.ctr, r.m?.cost, r.m?.cpc, r.m?.conversions])} decimals={[0, 0, 0, 4, 2, 2, 2]} /> : undefined}
    >
      <div className="space-y-3">
        <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
          <input type="hidden" name="vista" value="horas" />
          {requested.key === 'custom' ? (
            <>
              <input type="hidden" name="desde" value={requested.from} />
              <input type="hidden" name="hasta" value={requested.to} />
            </>
          ) : (
            <input type="hidden" name="p" value={requested.key} />
          )}
          {v.campaign && <input type="hidden" name="campana" value={v.campaign} />}
          {!requested.compare && <input type="hidden" name="comparar" value="0" />}
          <label className="grid gap-1">
            <span className="text-xs text-muted-foreground">Día</span>
            <input type="date" name="dia" defaultValue={h.day} min={h.minDay} max={v.today} className="h-9 rounded-md border bg-background px-2" />
          </label>
          <Button type="submit" size="sm">
            Ver ese día
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={link({ dia: v.today })}>Hoy</Link>
          </Button>
        </form>
        {!st.ok ? (
          <EmptyState icon={Clock} title="Sin datos por horas de ese día" description={st.reason} />
        ) : (
          <>
            {/* ADS-17-DATOS (auditoría de datos): antes de la tabla, que se lea antes que las conversiones. */}
            <p role="note" className="text-sm text-warning-strong">
              Conversiones: {HOURLY_CONV_PROVISIONAL}
            </p>
            {st.partial && <p className="text-sm text-muted-foreground">{h.lectura?.at ? <>Leído a las {horaDe(h.lectura.at)}{h.lectura.atrasada && <span className="text-warning-strong"> (atrasado)</span>}; horas completas hasta las {String(st.lastHour).padStart(2, '0')}:59.</> : <>Datos hasta las {String(st.lastHour).padStart(2, '0')}:59.</>} Las horas siguientes no se descargaron (—): no son ceros. Una hora anterior sin filas es un 0 (no hubo impresiones).</p>}
            <div className={TABLE_BOX}>
              <table className="w-full text-sm">
                <thead className={STICKY_HEAD}>
                  <tr>
                    {['Hora', 'Impresiones', 'Clics', 'CTR', 'Gasto', 'CPC', 'Conversiones'].map((c, i) => (
                      <th key={c} scope="col" className={`px-3 py-2 font-medium ${i ? 'text-right' : 'text-left'}`}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {st.rows.map((r) => (
                    <tr key={r.hour} className={r.m ? undefined : 'text-muted-foreground'}>
                      <th scope="row" className="px-3 py-1 text-left font-normal tabular-nums">
                        {String(r.hour).padStart(2, '0')}:00
                      </th>
                      <td className="px-3 py-1 text-right tabular-nums">{r.m ? num(r.m.impressions, 0) : NONE}</td>
                      <td className="px-3 py-1 text-right tabular-nums">{r.m ? num(r.m.clicks, 0) : NONE}</td>
                      <td className="px-3 py-1 text-right tabular-nums">{r.m ? pct(r.m.ctr, 1) : NONE}</td>
                      <td className="px-3 py-1 text-right tabular-nums">{r.m ? money(r.m.cost, cur) : NONE}</td>
                      <td className="px-3 py-1 text-right tabular-nums">{r.m ? money(r.m.cpc, cur) : NONE}</td>
                      <td className="px-3 py-1 text-right tabular-nums">{r.m ? num(r.m.conversions, 1) : NONE}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 bg-muted/30 font-medium">
                  <tr>
                    <th scope="row" className="px-3 py-1.5 text-left">
                      Suma de las horas
                    </th>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(st.totals.impressions, 0)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(st.totals.clicks, 0)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{pct(st.totals.impressions > 0 ? st.totals.clicks / st.totals.impressions : null, 1)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{money(st.totals.cost, cur)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{money(st.totals.clicks > 0 ? st.totals.cost / st.totals.clicks : null, cur)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(st.totals.conversions, 1)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              {h.daily ? `${h.day === v.today ? 'La descarga diaria, sin cerrar,' : 'El día entero (descarga diaria)'} suma ${money(h.daily.cost, cur)}, ${num(h.daily.clicks, 0)} clics y ${num(h.daily.impressions, 0)} impresiones; si no coincide con la suma de las horas, la diferencia son las horas que el latido no llegó a ver.` : 'La descarga diaria de este día aún no está: solo hay lo que vio el latido.'}
            </p>
          </>
        )}
      </div>
    </Panel>
  );
}
