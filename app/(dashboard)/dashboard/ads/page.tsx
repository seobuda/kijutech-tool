import Link from 'next/link';
import { Activity, CircleCheck, CircleDashed, Inbox, Megaphone, TriangleAlert, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { todayView } from '@/lib/ads/views';
import { shadowBadge } from '@/lib/ads/diagnosis-views';
import { coverageLine, HACER_BANDS, hoyTabCounts, technicalAccountCount, TODAY_BAND_LABEL, todayCounts, todayHeadline, type TodayBand } from '@/lib/ads/hoy-cartera';
import { respondedToday } from '@/lib/ads/findings-store';
import { money } from '@/lib/ads/format';
import type { FindingView } from '@/lib/ads/views';
import { GLOSSARY, SAFETY_NOTE, HEALTH_LABEL as HEALTH_WORD, ownSourcesDownText, SHADOW } from '@/lib/ads/glossary';
import { hoyHref, HOY_VISTAS, parseVista, visibleVistas } from '@/lib/ads/vistas';
import { canApproveAdsTasks, filterTodayView, myFindingIds, tasksTodayView } from '@/lib/ads/avisos-views';
import { ViewTabs } from './view-tabs';
import { MovedNotice } from './moved-notice';
import { ActividadView, diagText, EsperaView, HacerView, TecnicoView, type CardCtx } from './hoy-views';
import { BandejaIndex, type BandejaItem } from './bandeja-index';

export const dynamic = 'force-dynamic';

const HEALTH_LABEL = HEALTH_WORD as Record<'sana' | 'atrasada' | 'caida' | 'sin_datos', string>;
const HEADLINE_TONE = { danger: 'border-destructive/40 bg-destructive-soft', warning: 'border-warning-strong/30 bg-warning-soft', success: 'bg-success-soft' } as const;

// Google Ads · Hoy (paso 2; diseño §6-7 e investigación 7.2-7.3; U6 del 29 nov; piloto PA-PRES-01 del 1 dic 2026). Arriba,
// el resumen de hoy en cuatro líneas como mucho (qué es urgente, de cuándo son los datos, lo pendiente aparte y la
// cobertura) y debajo cuatro vistas con `?vista=`, cada una con su pregunta (lib/ads/vistas.ts): «Por hacer» (por
// defecto: Urgente → Vencido → Por decidir → Tareas → Lotes), «En espera», «Actividad» y «Técnico» (solo administración).
// «Solo lo mío» (`mio=1`) viaja con todas las pestañas. Sin llamadas a Google.
export default async function AdsHomePage({ searchParams }: { searchParams?: Promise<{ mio?: string; vista?: string; detalle?: string }> }) {
  const user = await requirePagePermission('view');
  const sp = (await searchParams) ?? {};
  const [full, isAdmin, canEdit] = await Promise.all([todayView(user.tenantId), checkPermission('admin').then((r) => r.ok), checkPermission('edit').then((r) => r.ok)]);
  const vista = parseVista(HOY_VISTAS, sp.vista, { isAdmin });
  // --- Avisos y tareas (29 nov 2026): filtro «lo mío» (los hallazgos cuyo aviso te toca) y «Tareas por aprobar».
  const mio = sp.mio === '1';
  const detalle = sp.detalle === '1';
  const mine = mio ? await myFindingIds(user.tenantId, user.id) : null;
  const view = mine ? filterTodayView(full, mine.ids) : full;
  // Las tareas se piden en todas las vistas (es una consulta pequeña): el titular y el recuento de «Por hacer» tienen que
  // decir lo mismo en las cuatro (CA2). Decisión del ejecutor, a reevaluar por Fable (el diseño las pedía solo en «Por hacer»).
  const [proposals, canApprove] = await Promise.all([tasksTodayView(user.tenantId), canEdit ? canApproveAdsTasks(user) : Promise.resolve(false)]);
  // --- fin Avisos y tareas
  const { coverage, accounts, changes } = view;
  // Paso 6: diagnóstico de caídas en sombra (lo que habría avisado y lo que te falta puntuar).
  const diag = await shadowBadge(user.tenantId, user.id).catch(() => null);
  // B1 (Fable, tanda 4): con «Solo lo mío» las tareas por aprobar (que son de todos) no cuentan ni se pintan.
  const counts = todayCounts(view, mine ? 0 : proposals.length);
  const headline = todayHeadline(counts, { checked: coverage.checked, total: coverage.total, evaluated: Boolean(view.evaluatedAt), mine: Boolean(mine), blindRules: view.unchecked.accounts, canApprove });
  const technicalAccounts = technicalAccountCount(view.technical);
  const tabCounts = hoyTabCounts(counts, { mine: Boolean(mine), technical: technicalAccounts });
  const unchecked = coverage.accounts.filter((a) => !a.checked);
  const ctx: CardCtx = { canEdit, proposed: mine ? [] : proposals.map((p) => p.findingId), mio, detalle };
  const ready = coverage.configured && coverage.syncEnabled && accounts.length > 0;
  // «Ir a» (I1): solo en «Por hacer» y con dos bandas o más de esa vista.
  const jump = headline.bands.filter((b) => (HACER_BANDS as readonly string[]).includes(b.band));
  // «Pendiente aparte»: lo que no es de esta vista pero no puede quedar escondido (M4: el diagnóstico sale también con
  // caídas ya puntuadas, durante la sombra).
  const showDiag = Boolean(diag && (diag.pending > 0 || diag.wouldAlert > 0));
  const readOnly = !canEdit && tabCounts.hacer > 0;
  // E5: «Por hacer» como bandeja (lista a la izquierda en pantalla ancha, las tarjetas de siempre a la derecha).
  const bandeja = ready && vista === 'hacer' && tabCounts.hacer > 0;
  // Revisor E5: el avance es del equipo, así que con «Solo lo mío» no se enseña; si la consulta falla, se registra y no se pinta.
  const reviewedToday =
    bandeja && !mine
      ? await respondedToday(user.tenantId).catch((e) => {
          console.error('[ads] Hoy: revisados hoy', e);
          return null;
        })
      : null;
  const row = (band: TodayBand) => (f: FindingView): BandejaItem => ({
    id: f.id,
    title: f.title,
    meta: [f.accountName, f.exposure !== null ? `${money(f.exposure, f.currency)}/día en riesgo` : null, f.daysOpen === 0 ? 'hoy' : `${f.daysOpen} d`].filter(Boolean).join(' · '),
    severity: f.severity,
    band,
    bandLabel: TODAY_BAND_LABEL[band]
  });
  const bandejaItems: BandejaItem[] = bandeja
    ? [
        ...view.urgent.map(row('urgente')),
        ...view.overdue.map(row('vencido')),
        ...[...view.decide.decisions, ...view.decide.fyi, ...view.decide.below].map(row('por_decidir')),
        ...(proposals.length && !mine ? [{ id: 'tareas', title: `${proposals.length} tarea${proposals.length === 1 ? '' : 's'} por aprobar`, meta: '', severity: 'media', band: 'tareas', bandLabel: TODAY_BAND_LABEL.tareas, anchor: 'tareas' }] : []),
        ...(view.lots.length ? [{ id: 'lotes', title: `${view.lots.length} lote${view.lots.length === 1 ? '' : 's'} de términos`, meta: view.lots.map((f) => f.accountName).filter(Boolean).slice(0, 3).join(' · '), severity: 'baja', band: 'lotes', bandLabel: TODAY_BAND_LABEL.lotes, anchor: 'lotes' }] : [])
      ]
    : [];
  const tabs = visibleVistas(HOY_VISTAS, isAdmin).map((v) => ({
    key: v.key,
    label: v.label,
    href: hoyHref(v.key, { mio, detalle }),
    count: v.key === 'hacer' ? tabCounts.hacer : v.key === 'espera' ? tabCounts.espera : v.key === 'tecnico' ? tabCounts.tecnico : null,
    warn: (v.key === 'hacer' && counts.urgente > 0) || (v.key === 'tecnico' && tabCounts.tecnico > 0)
  }));

  const actions = (
    <Button asChild variant={mio ? 'default' : 'outline'} size="sm">
      <Link href={hoyHref(vista, { mio: !mio, detalle })} aria-pressed={mio}>
        <UserRound aria-hidden /> {mio ? 'Viendo lo mío · ver todo' : 'Solo lo mío'}
      </Link>
    </Button>
  );

  return (
    <PageContainer className="space-y-5">
      <PageHeader icon={Megaphone} title="Google Ads · Hoy" actions={actions} />

      {coverage.mode === 'sim' && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Estas cuentas y cifras son inventadas (modo simulado para desarrollo y pruebas). Nunca se vinculan a clientes ni generan avisos.
        </div>
      )}

      {!coverage.configured ? (
        <EmptyState
          icon={Megaphone}
          title="Google Ads aún no está conectado"
          description={isAdmin ? 'Conecta con Google (o activa el modo simulado para probar), elige las cuentas de los clientes y activa la descarga.' : 'Un administrador tiene que conectar la cuenta de la agencia (Google Ads → Ajustes).'}
          action={isAdmin ? <Button asChild><Link href="/dashboard/ads/ajustes/conexion">Conectar con Google</Link></Button> : undefined}
        />
      ) : (
        <>
          {/* U6: en treinta segundos, en cuatro líneas como mucho. Sale en las cuatro vistas. */}
          {coverage.syncEnabled && (
            <section aria-label="Resumen de hoy" className={`space-y-1.5 rounded-xl border px-4 py-3 text-sm ${HEADLINE_TONE[headline.tone]}`}>
              <p className="flex items-start gap-2 text-base font-semibold">
                {headline.tone === 'danger' ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden /> : headline.tone === 'success' ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <Inbox className="mt-0.5 size-5 shrink-0" aria-hidden />}
                {headline.text}
              </p>
              <p className="text-xs text-muted-foreground">
                {view.freshness.text}.
                {view.shadow && (
                  <>
                    {' '}
                    · <strong>{SHADOW.notices}</strong>: {SHADOW.noticesText}
                    {isAdmin ? (
                      <>
                        {' '}
                        en <Link className="underline" href="/dashboard/ads/ajustes?vista=avisos#avisos">Ajustes</Link>
                      </>
                    ) : null}
                    .
                  </>
                )}
              </p>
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
              <details className="text-xs text-muted-foreground">
                <summary className={`cursor-pointer ${unchecked.length || view.unchecked.lines.length ? 'font-medium text-warning-strong' : ''}`}>
                  {coverageLine(coverage, view.evaluatedAt)}
                  {unchecked.length || view.unchecked.lines.length ? ' · ver cuáles no' : ' · ver detalle'}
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
                      <p>Reglas que no se pudieron comprobar ({view.unchecked.accounts} cuenta{view.unchecked.accounts === 1 ? '' : 's'}):</p>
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
            </section>
          )}

          {!coverage.syncEnabled && (
            <EmptyState icon={Activity} title="La descarga está apagada" description="Mientras esté apagada no se comprueba ninguna cuenta." action={isAdmin ? <Button asChild><Link href="/dashboard/ads/ajustes">Activar la descarga</Link></Button> : undefined} />
          )}

          {coverage.syncEnabled && !accounts.length && (
            <EmptyState icon={CircleDashed} title="Aún no hay cuentas" description="La primera descarga de la lista de cuentas tarda unos minutos. Si no aparece ninguna, revisa la conexión con Google y las cuentas elegidas." action={isAdmin ? <Button asChild variant="outline"><Link href="/dashboard/ads/ajustes/conexion">Revisar la conexión</Link></Button> : undefined} />
          )}

          {/* --- Avisos y tareas (29 nov 2026) --- */}
          {mine && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-brand-soft px-4 py-3 text-sm">
              <span>
                <strong>Solo lo tuyo{mine.name ? ` (${mine.name})` : ''}:</strong>{' '}
                {mine.target ? `los hallazgos cuyo aviso te toca con el reparto actual (${mine.ids.size}).` : 'tu usuario no tiene ficha de equipo enlazada, así que no te toca ningún aviso. Pide que la enlacen en Operaciones → Equipo.'}
              </span>
              <Button asChild size="sm" variant="outline">
                <Link href={hoyHref(vista, { detalle })}>Ver todo</Link>
              </Button>
            </div>
          )}
          {/* --- fin Avisos y tareas --- */}

          {ready && (
            <div className="space-y-2">
              <ViewTabs tabs={tabs} active={vista} label="Vistas de Hoy" />
              {vista === 'hacer' && jump.length >= 2 && (
                <nav aria-label="Ir a" className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">Ir a:</span>
                  {jump.map((b) => (
                    <a key={b.band} href={`#${b.band}`} className={`rounded-full border bg-card px-2.5 py-0.5 font-medium underline-offset-2 hover:underline ${b.band === 'urgente' ? 'border-destructive/50 text-destructive' : ''}`}>
                      {b.label}
                    </a>
                  ))}
                </nav>
              )}
            </div>
          )}
          {/* I5: tras responder, «Ver» y «Deshacer» aunque la tarjeta se haya ido a «En espera». Hijo directo del
              contenedor de la página (no dentro del bloque de pestañas): un elemento sticky solo se pega mientras su
              contenedor está en pantalla (segunda vuelta del auditor UX, S1). */}
          {ready && <MovedNotice key={vista} esperaHref={hoyHref('espera', { mio, detalle })} />}

          {ready && vista === 'hacer' &&
            (bandeja ? (
              <div className="lg:grid lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)] lg:items-start lg:gap-5">
                <div className="hidden lg:block">
                  <BandejaIndex items={bandejaItems} reviewedToday={reviewedToday} remaining={tabCounts.hacer} />
                </div>
                <div className="min-w-0 space-y-5">
                  <HacerView view={view} decideTotal={counts.por_decidir} proposals={proposals} canApprove={canApprove} mine={Boolean(mine)} total={tabCounts.hacer} waiting={tabCounts.espera} ctx={ctx} />
                </div>
              </div>
            ) : (
              <HacerView view={view} decideTotal={counts.por_decidir} proposals={proposals} canApprove={canApprove} mine={Boolean(mine)} total={tabCounts.hacer} waiting={tabCounts.espera} ctx={ctx} />
            ))}
          {ready && vista === 'espera' && <EsperaView waiting={view.waiting} following={view.following} ctx={ctx} />}
          {ready && vista === 'actividad' && <ActividadView changes={changes} diag={diag} mio={mio} />}
          {ready && vista === 'tecnico' && isAdmin && <TecnicoView coverage={coverage} technical={view.technical} ctx={ctx} />}

          {/* 5C (U19): las palabras de esta pantalla, una para cada cosa. P13: la nota de seguridad, primera línea. */}
          <details className="rounded-xl border bg-card p-4 text-sm shadow-xs">
            <summary className="cursor-pointer font-semibold">Palabras de esta pantalla</summary>
            <p className="mt-3 text-muted-foreground">{SAFETY_NOTE}</p>
            <dl className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-[max-content_1fr]">
              {GLOSSARY.map((g) => (
                <div key={g.term} className="contents">
                  <dt className="font-medium">{g.term}</dt>
                  <dd className="text-muted-foreground">{g.meaning}</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </PageContainer>
  );
}
