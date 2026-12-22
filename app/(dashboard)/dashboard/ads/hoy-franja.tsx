// Google Ads · Hoy · franja de arriba (4 dic 2026, petición de Enric: el mismo lenguaje visual que el panel de la cuenta).
// Sustituye al bloque de texto «Resumen de hoy» sin perder nada de lo que decía:
//  - El titular de hoy sigue siendo lo primero y lo más visible; debajo, el modo de prueba de los avisos y «Pendiente
//    aparte» (cuentas sin vigilar, diagnóstico de caídas, acceso de lectura).
//  - Cuatro tarjetas: «Por hacer» (número y bandas, cada una con su ancla), «Salud de la cartera» (reparto por nivel, estado
//    de hoy), «Últimos 7 días» (gasto, conversiones y CPL de la cartera frente a los 7 anteriores; las monedas no se suman y
//    con días sin datos no se compara) y «Datos al día» (cuentas comprobadas, de cuándo son los datos y el detalle de la
//    cobertura, con las reglas sin comprobar y «después del clic»).
// ADS-17-FRANJA (17 dic 2026): a 1440 px la franja pasaba de 700 px y alejaba la primera acción. Las listas se pliegan
// (cuentas de la salud tras la peor, monedas tras la primera), las bandas van en fila y los estados comparten línea.
// Hoy no lleva selector de fechas: es una bandeja, no un periodo. Presentación pura (sin consultas): la página hace las
// lecturas y el permiso; si la salud o las cifras de 7 días fallan, su tarjeta lo dice y el resto sigue.
import Link from 'next/link';
import { CalendarRange, CircleCheck, DatabaseZap, HeartPulse, Inbox, ListTodo, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TodayView } from '@/lib/ads/views';
import type { CoverageSummary } from '@/lib/ads/health';
import { coverageLine, evaluatedLine, type TodayBand } from '@/lib/ads/hoy-cartera';
import { HEALTH_HELP, HEALTH_LABEL as HEALTH_WORD, ownSourcesDownText, SHADOW } from '@/lib/ads/glossary';
import { dayRange } from '@/lib/ads/format';
import { maturePeriodLabel, PROVISIONAL_LABEL } from '@/lib/ads/period-labels';
import { METRICS } from '@/lib/ads/metric-rules';
import { hoyHref } from '@/lib/ads/vistas';
import type { CarteraFigures, HealthSummary } from '@/lib/ads/cartera-rules';
import { diagText, type DiagBadge } from './hoy-views';
import { Panel } from './_ui/panel';
import { FigureRow } from './_ui/figure-row';
import { HEALTH_DOT, HealthAttention, HealthSplit } from './_ui/health-split';

const HEALTH_LABEL = HEALTH_WORD as Record<'sana' | 'atrasada' | 'caida' | 'sin_datos', string>;
const HEADLINE_TONE = { danger: 'border-destructive/40 bg-destructive-soft', warning: 'border-warning-strong/30 bg-warning-soft', success: 'bg-success-soft' } as const;

const accountsText = (n: number) => `${n} cuenta${n === 1 ? '' : 's'}`;

/** Por qué un total no se compara: cuentas sin días maduros (normal) y cuentas con días sin datos (falta descarga). */
const gapReasons = (t: CarteraFigures['totals'][number]) =>
  [t.pendingAccounts > 0 ? `${accountsText(t.pendingAccounts)} sin días maduros` : null, t.gapAccounts > 0 ? `${accountsText(t.gapAccounts)} con días sin datos` : null].filter(Boolean).join(' · ');

/** Las fechas de las cifras de 7 días. Sin un rango común no se enseña ninguno: cada cuenta tiene el suyo. */
function weekRangeText(week: CarteraFigures): string | null {
  if (week.range) {
    const range = dayRange(week.range.from, week.range.to);
    if (!week.maturity) return `${range} · ${PROVISIONAL_LABEL}`;
    // Con rango común, todas las cuentas se rotulan igual: vale la primera.
    const first = Array.from(week.maturity.accounts.values())[0];
    return first ? maturePeriodLabel(first) : range;
  }
  if (!week.maturity || week.maturity.status === 'empty') return null;
  return week.maturity.status === 'pending' ? 'Sin días maduros' : 'Cifras maduras por cuenta, sin los 2 últimos días';
}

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
  // Con las tarjetas a la vista, «N de M cuentas comprobadas» ya es la cifra grande: el resumen no la repite.
  const coverageDetails = (full: boolean) => (
    <details className="text-xs text-muted-foreground">
      {/* Naranja solo si falla una descarga nuestra; las reglas sin comprobar son un estado gris (auditoría UX, tanda 2). */}
      <summary className={`cursor-pointer ${unchecked.length > 0 ? 'font-medium text-warning-strong' : ''}`}>
        {full ? coverageLine(coverage, view.evaluatedAt) : evaluatedLine(view.evaluatedAt)}
        {blind ? ' · ver cuáles no' : ' · ver detalle'}
      </summary>
      <div className="mt-2 space-y-2">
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
            {view.afterClick.lead < view.afterClick.total ? ' En las demás falta el CRM o sus datos no están al día.' : ''}
          </p>
        )}
      </div>
    </details>
  );
  const manyCurrencies = (week?.totals.length ?? 0) > 1;
  const weekRange = week ? weekRangeText(week) : null;
  // Lo que hay que avisar de las monedas plegadas: huecos de datos o, si no, cuentas sin días maduros.
  const foldedGaps = week?.totals.slice(1).some((t) => t.gapAccounts > 0) ?? false;
  const foldedPending = week?.totals.slice(1).some((t) => t.pendingAccounts > 0) ?? false;
  // La cuenta que más atención pide (ya vienen de peor a mejor).
  const worst = health?.ranked[0] ?? null;
  // Las tres cifras de 7 días de una moneda (gasto, conversiones y CPL), sin comparar si hay días sin datos.
  const figuresOf = (t: CarteraFigures['totals'][number]) => (
    <div key={t.currency}>
      {manyCurrencies && (
        <p className="text-xs font-semibold text-foreground">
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
        <p className="text-sm text-muted-foreground">{t.pendingAccounts > 0 && t.pendingAccounts === t.accounts ? 'Sin días maduros.' : 'Sin cifras de estos días: faltan por descargar.'}</p>
      )}
      {t.cur && t.gap && (
        <p className={cn('mt-1 text-xs', t.gapAccounts > 0 ? 'text-warning-strong' : 'text-muted-foreground')}>
          {t.withData < t.accounts ? `Total parcial: ${t.withData} de ${accountsText(t.accounts)} con cifras. ` : ''}
          Sin comparación: {gapReasons(t)}
        </p>
      )}
    </div>
  );

  return (
    <section aria-label="Resumen de hoy" className="space-y-3">
      {/* U6: el titular, lo primero y lo más visible. Sale en las cuatro vistas. */}
      <div className={`space-y-1 rounded-xl border px-4 py-2.5 text-sm ${HEADLINE_TONE[headline.tone]}`}>
        <p className="flex items-start gap-2 text-[15px] font-semibold leading-snug">
          {headline.tone === 'danger' ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden /> : headline.tone === 'success' ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <Inbox className="mt-0.5 size-5 shrink-0" aria-hidden />}
          {headline.text}
        </p>
        {/* ADS-17-FRANJA: modo sombra y solo lectura comparten línea (dos estados, no pendientes). */}
        {(view.shadow || readOnly) && (
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
            {view.shadow && (
              <p>
                <strong>{SHADOW.notices}</strong>: {SHADOW.noticesText}
                {isAdmin ? (
                  <>
                    {' · '}
                    <Link className="underline" href="/dashboard/ads/ajustes?vista=avisos#avisos">
                      Encender en Ajustes
                    </Link>
                  </>
                ) : null}
              </p>
            )}
            {/* Solo lectura no es un pendiente: va aparte (auditoría UX, tanda 2). */}
            {readOnly && <p>Solo lectura: no puedes responder hallazgos.</p>}
          </div>
        )}
        {(technicalAccounts > 0 || (showDiag && diag)) && (
          <div className="flex flex-wrap items-baseline gap-x-2 text-xs font-medium text-warning-strong">
            <span>Pendiente aparte:</span>
            {/* Un asunto por elemento (tanda 2 del recorte): antes iban seguidos en un solo párrafo de ~40 palabras. */}
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {technicalAccounts > 0 && (
                <li>
                  {/* T6 (Fable, tanda 4): «fuente propia» es jerga nuestra; se dice en cuentas. */}
                  {ownSourcesDownText(technicalAccounts)}{' '}
                  {isAdmin ? (
                    <Link className="underline" href={hoyHref('tecnico', { mio, detalle })}>
                      Ver en Técnico
                    </Link>
                  ) : (
                    'Avisa a administración.'
                  )}
                </li>
              )}
              {showDiag && diag && (
                <li>
                  {diag.enabled ? SHADOW.diagnosisOn : SHADOW.diagnosisTesting} · {diagText(diag)}{' '}
                  <Link className="underline" href="/dashboard/ads/hallazgos">
                    {diag.pending ? 'Ir a puntuar' : 'Ver el diagnóstico'}
                  </Link>
                </li>
              )}
            </ul>
          </div>
        )}
        {/* Sin cuentas no hay tarjetas: la frescura y la cobertura se quedan aquí, como siempre. */}
        {!hasAccounts && (
          <>
            <p className="text-xs text-muted-foreground">{view.freshness.text}.</p>
            {coverageDetails(true)}
          </>
        )}
      </div>

      {hasAccounts && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Panel
            title="Por hacer"
            icon={<ListTodo />}
            help={`${mio ? 'Solo lo tuyo. ' : ''}Urgente, vencido, por decidir, tareas por aprobar y lotes de términos. Lo que espera a terceros o está en seguimiento va en «En espera».`}
            footer={{ href: hoyHref('hacer', { mio, detalle }), label: 'Ver «Por hacer»' }}
          >
            <p className="flex items-baseline gap-2">
              <span className={cn('text-2xl font-semibold leading-tight tabular-nums tracking-tight', hacer === 0 && 'text-muted-foreground')}>{hacer}</span>
              <span className="text-xs text-muted-foreground">{mio ? (hacer === 1 ? 'tuyo' : 'tuyos') : hacer === 1 ? 'pendiente' : 'pendientes'}</span>
            </p>
            {bands.length ? (
              // ADS-17-FRANJA: las bandas en fila (antes una por línea), en el orden de prioridad que traen.
              <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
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
            help={`Estado de hoy de toda la cartera. ${HEALTH_HELP}`}
            footer={{ href: '/dashboard/ads/cartera?o=health&d=desc', label: 'Ver la Cartera' }}
          >
            {!health ? (
              <p role="status" className="text-sm text-warning-strong">
                No se pudo cargar. Recarga la página.
              </p>
            ) : health.total === 0 ? (
              <p className="text-sm text-muted-foreground">Aún no hay cuentas seguidas.</p>
            ) : (
              <>
                <HealthSplit summary={health} />
                {/* ADS-17-FRANJA: antes, tres cuentas con sus motivos una debajo de otra (la tarjeta más alta de la fila).
                    Ahora la peor a la vista, en una línea, y el resto con sus motivos plegado. */}
                {worst && (
                  <div className="mt-2 border-t pt-2 text-sm">
                    <p className="flex min-w-0 items-center gap-2">
                      <span className={cn('size-2 shrink-0 rounded-full', HEALTH_DOT[worst.h.level])} aria-hidden />
                      <Link href={`/dashboard/ads/cuentas/${worst.r.accountId}`} className="inline-flex min-h-6 min-w-0 items-center font-medium underline-offset-2 hover:underline">
                        <span className="truncate">{worst.r.name}</span>
                      </Link>
                      <span className="shrink-0 text-xs text-muted-foreground">{worst.h.label}</span>
                    </p>
                    <details className="mt-1 text-xs text-muted-foreground">
                      <summary className="cursor-pointer">{health.ranked.length > 1 ? `Motivos y ${health.ranked.length - 1} más` : 'Motivos'}</summary>
                      <div className="mt-1.5">
                        <HealthAttention summary={health} max={5} href={(id) => `/dashboard/ads/cuentas/${id}`} moreHint="el resto, en la Cartera" />
                      </div>
                    </details>
                  </div>
                )}
              </>
            )}
          </Panel>

          <Panel
            title="Últimos 7 días"
            icon={<CalendarRange />}
            help="7 días maduros frente a los 7 anteriores: sin hoy ni los 2 últimos días cerrados, que aún reciben conversiones. CPL = gasto ÷ conversiones de la cartera. Sin comparación si alguna cuenta tiene días sin datos o aún no tiene días maduros."
            action={weekRange ? <span className="text-xs text-muted-foreground">{weekRange}</span> : undefined}
            footer={{ href: '/dashboard/ads/cartera?p=7', label: 'Ver en la Cartera' }}
          >
            {!week ? (
              <p role="status" className="text-sm text-warning-strong">
                No se pudo cargar. Recarga la página.
              </p>
            ) : week.totals.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aún no hay cuentas con cifras.</p>
            ) : (
              // ADS-17-FRANJA: con varias monedas, la primera a la vista y las demás plegadas (antes, tres cifras por moneda
              // una debajo de otra). Un hueco de datos en una moneda plegada se avisa en el propio resumen.
              <div className="space-y-2">
                {figuresOf(week.totals[0])}
                {manyCurrencies && (
                  <details className="text-xs text-muted-foreground">
                    <summary className={cn('cursor-pointer', foldedGaps && 'font-medium text-warning-strong')}>
                      Las monedas no se suman entre sí. Ver {week.totals.length - 1} más
                      {foldedGaps ? ' (con huecos)' : foldedPending ? ' (con cuentas sin días maduros)' : ''}
                    </summary>
                    <div className="mt-2 space-y-3">{week.totals.slice(1).map(figuresOf)}</div>
                  </details>
                )}
              </div>
            )}
          </Panel>

          <Panel
            title="Datos al día"
            icon={<DatabaseZap />}
            help="Cuentas con todas las descargas al día: solo esas cuentan como comprobadas."
          >
            <p className="flex items-baseline gap-2">
              <span className={cn('text-2xl font-semibold leading-tight tabular-nums tracking-tight', coverage.checked < coverage.total && 'text-warning-strong')}>
                {coverage.checked} de {coverage.total}
              </span>
              <span className="text-xs text-muted-foreground">cuenta{coverage.total === 1 ? '' : 's'} comprobada{coverage.total === 1 ? '' : 's'}</span>
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{view.freshness.text}.</p>
            <div className="mt-2">{coverageDetails(false)}</div>
          </Panel>
        </div>
      )}
    </section>
  );
}
