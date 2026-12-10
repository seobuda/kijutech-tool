// Google Ads · Hoy · franja de arriba (4 dic 2026, petición de Enric: el mismo lenguaje visual que el panel de la cuenta).
// Sustituye al bloque de texto «Resumen de hoy» sin perder nada de lo que decía:
//  - El titular de hoy sigue siendo lo primero y lo más visible; debajo, el modo de prueba de los avisos y «Pendiente
//    aparte» (cuentas sin vigilar, diagnóstico de caídas, acceso de lectura).
//  - Cuatro tarjetas: «Por hacer» (número y bandas, cada una con su ancla), «Salud de la cartera» (reparto por nivel, estado
//    de hoy), «Últimos 7 días» (gasto, conversiones y CPL de la cartera frente a los 7 anteriores; las monedas no se suman y
//    con días sin datos no se compara) y «Datos al día» (cuentas comprobadas, de cuándo son los datos y el detalle de la
//    cobertura, con las reglas sin comprobar y «después del clic»).
// Hoy no lleva selector de fechas: es una bandeja, no un periodo. Presentación pura (sin consultas): la página hace las
// lecturas y el permiso; si la salud o las cifras de 7 días fallan, su tarjeta lo dice y el resto sigue.
import Link from 'next/link';
import { CalendarRange, CircleCheck, DatabaseZap, HeartPulse, Inbox, ListTodo, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TodayView } from '@/lib/ads/views';
import type { CoverageSummary } from '@/lib/ads/health';
import { coverageLine, type TodayBand } from '@/lib/ads/hoy-cartera';
import { HEALTH_LABEL as HEALTH_WORD, ownSourcesDownText, SHADOW } from '@/lib/ads/glossary';
import { dayRange } from '@/lib/ads/format';
import { METRICS } from '@/lib/ads/metric-rules';
import { hoyHref } from '@/lib/ads/vistas';
import type { CarteraFigures, HealthSummary } from '@/lib/ads/cartera-rules';
import { diagText, type DiagBadge } from './hoy-views';
import { Panel } from './_ui/panel';
import { FigureRow } from './_ui/figure-row';
import { HealthAttention, HealthSplit } from './_ui/health-split';

const HEALTH_LABEL = HEALTH_WORD as Record<'sana' | 'atrasada' | 'caida' | 'sin_datos', string>;
const HEADLINE_TONE = { danger: 'border-destructive/40 bg-destructive-soft', warning: 'border-warning-strong/30 bg-warning-soft', success: 'bg-success-soft' } as const;

export type HoyFranjaProps = {
  headline: { tone: 'danger' | 'warning' | 'success'; text: string };
  /** Lo que hay en «Por hacer» (lo mismo que cuenta su pestaña) y sus bandas con algo. */
  hacer: number;
  bands: { band: TodayBand; count: number; label: string }[];
  view: Pick<TodayView, 'freshness' | 'shadow' | 'evaluatedAt' | 'unchecked' | 'afterClick'>;
  coverage: CoverageSummary;
  /** Hay cuentas seguidas: se pintan las tarjetas. Sin cuentas, solo el titular y la cobertura. */
  hasAccounts: boolean;
  isAdmin: boolean;
  mio: boolean;
  detalle: boolean;
  technicalAccounts: number;
  diag: DiagBadge;
  showDiag: boolean;
  readOnly: boolean;
  /** Salud de toda la cartera (estado de hoy); null si no se pudo leer. */
  health: HealthSummary | null;
  /** Cifras de los últimos 7 días cerrados frente a los 7 anteriores; null si no se pudieron leer. */
  week: CarteraFigures | null;
};

export function HoyFranja({ headline, hacer, bands, view, coverage, hasAccounts, isAdmin, mio, detalle, technicalAccounts, diag, showDiag, readOnly, health, week }: HoyFranjaProps) {
  const unchecked = coverage.accounts.filter((a) => !a.checked);
  const blind = unchecked.length > 0 || view.unchecked.lines.length > 0;
  // El detalle de la cobertura de siempre (qué cuentas no, qué reglas no y «después del clic»).
  const coverageDetails = (
    <details className="text-xs text-muted-foreground">
      <summary className={`cursor-pointer ${blind ? 'font-medium text-warning-strong' : ''}`}>
        {coverageLine(coverage, view.evaluatedAt)}
        {blind ? ' · ver cuáles no' : ' · ver detalle'}
      </summary>
      <div className="mt-2 space-y-2">
        <p>Una cuenta sin datos al día no cuenta como «bien»: sus reglas dicen «no comprobado».</p>
        {unchecked.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5">
            {unchecked.map((a) => (
              <li key={a.accountId}>
                <Link className="font-medium text-foreground underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.accountId}`}>
                  {a.name ?? a.customerId}
                </Link>
                : {a.problems.map((p) => `${p.label} ${HEALTH_LABEL[p.health]}`).join(', ')}
              </li>
            ))}
          </ul>
        )}
        {view.unchecked.lines.length > 0 && (
          <>
            <p>
              Reglas que no se pudieron comprobar ({view.unchecked.accounts} cuenta{view.unchecked.accounts === 1 ? '' : 's'}):
            </p>
            <ul className="list-disc space-y-0.5 pl-5">
              {view.unchecked.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </>
        )}
        {view.afterClick.total > 0 && (
          <p>
            Después del clic: entrega del lead comprobada en {view.afterClick.lead} de {view.afterClick.total} cuentas y llamadas en {view.afterClick.calls} de {view.afterClick.total}.
            {view.afterClick.lead < view.afterClick.total ? ' En las demás falta el CRM (GoHighLevel en la ficha del cliente) o sus datos no están al día: eso no es «todo bien».' : ''}
          </p>
        )}
      </div>
    </details>
  );
  const manyCurrencies = (week?.totals.length ?? 0) > 1;

  return (
    <section aria-label="Resumen de hoy" className="space-y-3">
      {/* U6: el titular, lo primero y lo más visible. Sale en las cuatro vistas. */}
      <div className={`space-y-1.5 rounded-xl border px-4 py-3 text-sm ${HEADLINE_TONE[headline.tone]}`}>
        <p className="flex items-start gap-2 text-lg font-semibold leading-snug">
          {headline.tone === 'danger' ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden /> : headline.tone === 'success' ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <Inbox className="mt-0.5 size-5 shrink-0" aria-hidden />}
          {headline.text}
        </p>
        {view.shadow && (
          <p className="text-xs text-muted-foreground">
            <strong>{SHADOW.notices}</strong>: {SHADOW.noticesText}
            {isAdmin ? (
              <>
                {' '}
                en{' '}
                <Link className="underline" href="/dashboard/ads/ajustes?vista=avisos#avisos">
                  Ajustes
                </Link>
              </>
            ) : null}
            .
          </p>
        )}
        {(technicalAccounts > 0 || showDiag || readOnly) && (
          <p className="text-xs font-medium text-warning-strong">
            Pendiente aparte:{' '}
            {technicalAccounts > 0 && (
              <>
                {/* T6 (Fable, tanda 4): «fuente propia» es jerga nuestra; se dice en cuentas. */}
                {ownSourcesDownText(technicalAccounts)}{' '}
                {isAdmin ? (
                  <Link className="underline" href={hoyHref('tecnico', { mio, detalle })}>
                    Ver en Técnico
                  </Link>
                ) : (
                  'Avisa a administración.'
                )}{' '}
              </>
            )}
            {showDiag && diag && (
              <>
                {diag.enabled ? SHADOW.diagnosisOn : SHADOW.diagnosisTesting}: {diagText(diag)}{' '}
                <Link className="underline" href="/dashboard/ads/hallazgos">
                  {diag.pending ? 'Puntuar' : 'Ver el diagnóstico'}
                </Link>{' '}
              </>
            )}
            {readOnly && <span className="font-normal text-muted-foreground">Tienes acceso de lectura: para responder a los hallazgos hace falta permiso de edición.</span>}
          </p>
        )}
        {/* Sin cuentas no hay tarjetas: la frescura y la cobertura se quedan aquí, como siempre. */}
        {!hasAccounts && (
          <>
            <p className="text-xs text-muted-foreground">{view.freshness.text}.</p>
            {coverageDetails}
          </>
        )}
      </div>

      {hasAccounts && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Panel
            title="Por hacer"
            icon={<ListTodo />}
            help={`Lo que pide una respuesta hoy${mio ? ' (solo lo tuyo)' : ''}: lo urgente, lo vencido, lo que hay que decidir, las tareas por aprobar y los lotes de términos. Cada línea salta a su banda. Lo que espera a un tercero o está en seguimiento va en «En espera».`}
            footer={{ href: hoyHref('hacer', { mio, detalle }), label: 'Ver «Por hacer»' }}
          >
            <p className="flex items-baseline gap-2">
              <span className={cn('text-[26px] font-semibold leading-tight tabular-nums tracking-tight', hacer === 0 && 'text-muted-foreground')}>{hacer}</span>
              <span className="text-xs text-muted-foreground">{mio ? (hacer === 1 ? 'tuyo' : 'tuyos') : hacer === 1 ? 'pendiente' : 'pendientes'}</span>
            </p>
            {bands.length ? (
              <ul className="mt-2 space-y-1 text-sm">
                {bands.map((b) => (
                  <li key={b.band}>
                    <Link href={hoyHref('hacer', { mio, detalle, hash: b.band })} className={cn('inline-flex min-h-6 items-center font-medium underline-offset-2 hover:underline', b.band === 'urgente' && 'text-destructive')}>
                      {b.band === 'urgente' && <TriangleAlert className="mr-1 inline size-3.5 -translate-y-px" aria-hidden />}
                      {b.label}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Nada por hacer ahora mismo.</p>
            )}
          </Panel>

          <Panel
            title="Salud de la cartera"
            icon={<HeartPulse />}
            help="Cómo está hoy cada cuenta seguida, de toda la cartera (no solo lo tuyo). «Mal»: pierde dinero o no mide. «Sin comprobar»: faltan datos al día, y eso no es «bien». «Vigilar»: algo por decidir, el ritmo del mes se sale o la revisión está vencida."
            footer={{ href: '/dashboard/ads/cartera?o=health&d=desc', label: 'Ver la Cartera' }}
          >
            {!health ? (
              <p role="status" className="text-sm text-warning-strong">
                No se pudo cargar la salud de la cartera. El resto de la página sigue.
              </p>
            ) : health.total === 0 ? (
              <p className="text-sm text-muted-foreground">Aún no hay cuentas seguidas.</p>
            ) : (
              <>
                <HealthSplit summary={health} />
                {health.ranked.length > 0 && (
                  <div className="mt-3 border-t pt-2.5">
                    <HealthAttention summary={health} max={3} href={(id) => `/dashboard/ads/cuentas/${id}`} />
                  </div>
                )}
              </>
            )}
          </Panel>

          <Panel
            title="Últimos 7 días"
            icon={<CalendarRange />}
            help="Gasto, conversiones y CPL de toda la cartera en los 7 días cerrados (hasta ayer) frente a los 7 anteriores. El CPL se calcula de las sumas, no es una media. Las monedas no se suman. Si alguna cuenta tiene días sin datos, no se compara. Los 2 últimos días aún pueden recibir conversiones."
            action={week ? <span className="text-xs text-muted-foreground">{dayRange(week.range.from, week.range.to)}</span> : undefined}
            footer={{ href: '/dashboard/ads/cartera?p=7', label: 'Ver en la Cartera' }}
          >
            {!week ? (
              <p role="status" className="text-sm text-warning-strong">
                No se han podido leer las cifras de los últimos 7 días. El resto de la página sigue.
              </p>
            ) : week.totals.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aún no hay cuentas con cifras.</p>
            ) : (
              <div className="space-y-3">
                {week.totals.map((t) => (
                  <div key={t.currency}>
                    {manyCurrencies && (
                      <p className="text-xs font-semibold">
                        {t.currency} <span className="font-normal text-muted-foreground">· {t.accounts} cuenta{t.accounts === 1 ? '' : 's'}</span>
                      </p>
                    )}
                    {t.cur ? (
                      <dl className="divide-y">
                        <FigureRow def={METRICS.cost} value={t.cur.cost} prev={t.prev?.cost ?? null} withheld={t.gap} currency={t.currency} />
                        <FigureRow def={METRICS.conversions} value={t.cur.conversions} prev={t.prev?.conversions ?? null} withheld={t.gap} />
                        <FigureRow def={METRICS.cpl} value={t.cur.cpl} prev={t.prev?.cpl ?? null} base={t.prev?.conversions ?? null} withheld={t.gap} currency={t.currency} />
                      </dl>
                    ) : (
                      <p className="text-sm text-muted-foreground">Sin cifras de estos días: faltan por descargar.</p>
                    )}
                    {t.cur && t.gap && (
                      <p className="mt-1 text-xs text-warning-strong">
                        Sin comparación: {t.gapAccounts} cuenta{t.gapAccounts === 1 ? '' : 's'} con días sin datos en alguna de las dos semanas.
                      </p>
                    )}
                  </div>
                ))}
                {manyCurrencies && <p className="text-xs text-muted-foreground">Las monedas no se suman entre sí.</p>}
              </div>
            )}
          </Panel>

          <Panel
            title="Datos al día"
            icon={<DatabaseZap />}
            help="En cuántas cuentas seguidas están al día todas las descargas (solo esas se dan por comprobadas), hasta qué día hay datos completos y cuándo se evaluaron las reglas. Despliega el detalle para ver qué cuentas y qué reglas quedaron sin comprobar."
          >
            <p className="flex items-baseline gap-2">
              <span className={cn('text-[26px] font-semibold leading-tight tabular-nums tracking-tight', coverage.checked < coverage.total && 'text-warning-strong')}>
                {coverage.checked} de {coverage.total}
              </span>
              <span className="text-xs text-muted-foreground">cuenta{coverage.total === 1 ? '' : 's'} comprobada{coverage.total === 1 ? '' : 's'}</span>
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{view.freshness.text}.</p>
            <div className="mt-2">{coverageDetails}</div>
          </Panel>
        </div>
      )}
    </section>
  );
}
