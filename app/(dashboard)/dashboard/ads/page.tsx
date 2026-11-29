import Link from 'next/link';
import type { ReactNode } from 'react';
import { Activity, BellOff, CircleCheck, CircleDashed, Gauge, Hourglass, Inbox, ListFilter, Megaphone, Stethoscope, TriangleAlert, UserRound, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, PageContainer, PageHeader, Section, StatCard } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { todayView } from '@/lib/ads/views';
import { shadowBadge } from '@/lib/ads/diagnosis-views';
import { coverageLine, todayCounts, todayHeadline, type TodayBand } from '@/lib/ads/hoy-cartera';
import { when } from '@/lib/ads/format';
import { changeLabel, GLOSSARY, HEALTH_LABEL as HEALTH_WORD, ownSourcesDownText, SHADOW } from '@/lib/ads/glossary';
import type { FindingView } from '@/lib/ads/views';
import { FindingCard } from './finding-card';
import { canApproveAdsTasks, filterTodayView, myFindingIds, tasksTodayView } from '@/lib/ads/avisos-views';
import { TaskProposals } from './task-proposals';

export const dynamic = 'force-dynamic';

const HEALTH_TONE = { sana: 'success', atrasada: 'warning', caida: 'danger', sin_datos: 'neutral' } as const;
const HEALTH_LABEL = HEALTH_WORD as Record<'sana' | 'atrasada' | 'caida' | 'sin_datos', string>;
const ACTOR_LABEL: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: '—' };
const HEADLINE_TONE = { danger: 'border-destructive/40 bg-destructive-soft', warning: 'border-warning-strong/30 bg-warning-soft', success: 'bg-success-soft' } as const;

/** Ancla de cada banda (la línea de arriba enlaza a ellas). */
const Band = ({ id, children }: { id: TodayBand; children: ReactNode }) => (
  <div id={id} className="scroll-mt-20">
    {children}
  </div>
);

// Google Ads · Hoy (paso 2; diseño §6-7 e investigación 7.2-7.3; U6 de la revisión del 29 nov): arriba, en una línea, qué
// es urgente y de cuándo son los datos; la cobertura, plegada en otra línea. Luego la bandeja en el orden en que se
// trabaja: Urgente → Vencido → Por decidir (con las tareas por aprobar) → Lotes → Esperando → En seguimiento. Lo técnico
// (cupo de la API, fuentes caídas, responsable técnico) solo para administración y al final. Sin llamadas a Google.
export default async function AdsHomePage({ searchParams }: { searchParams?: Promise<{ mio?: string }> }) {
  const user = await requirePagePermission('view');
  const [full, isAdmin, canEdit] = await Promise.all([todayView(user.tenantId), checkPermission('admin').then((r) => r.ok), checkPermission('edit').then((r) => r.ok)]);
  // --- Avisos y tareas (29 nov 2026): filtro «lo mío» (los hallazgos cuyo aviso te toca) y «Tareas por aprobar».
  const mio = (await searchParams)?.mio === '1';
  const mine = mio ? await myFindingIds(user.tenantId, user.id) : null;
  const view = mine ? filterTodayView(full, mine.ids) : full;
  const [proposals, canApprove] = await Promise.all([tasksTodayView(user.tenantId), canEdit ? canApproveAdsTasks(user) : Promise.resolve(false)]);
  // --- fin Avisos y tareas
  const { coverage, accounts, changes } = view;
  // Paso 6: diagnóstico de caídas en sombra (lo que habría avisado y lo que te falta puntuar).
  const diag = await shadowBadge(user.tenantId, user.id).catch(() => null);
  // B1 (Fable, tanda 4): con «Solo lo mío» las tareas por aprobar (que son de todos) no cuentan ni se pintan, y la
  // cabecera nunca sale en verde. B2: las cuentas con alguna regla «no comprobado» no se dan por comprobadas.
  const counts = todayCounts(view, mine ? 0 : proposals.length);
  // 5C: quien no puede aprobar ve «tareas esperando aprobación» y no le cuentan como pendiente suyo.
  const headline = todayHeadline(counts, { checked: coverage.checked, total: coverage.total, evaluated: Boolean(view.evaluatedAt), mine: Boolean(mine), blindRules: view.unchecked.accounts, canApprove });
  // 5C: la tarjeta de un hallazgo con tarea propuesta pendiente lo dice y enlaza a «Tareas por aprobar».
  const proposed = new Set(mine ? [] : proposals.map((p) => p.findingId));
  const card = (f: FindingView) => <FindingCard key={f.id} f={f} canEdit={canEdit} proposal={proposed.has(f.id) ? { href: '#tareas' } : null} />;
  const shownDecide = view.decide.decisions.length + view.decide.fyi.length;
  const queueTotal = Object.values(counts).reduce((s, n) => s + n, 0);
  const unchecked = coverage.accounts.filter((a) => !a.checked);
  const actions = (
    <div className="flex flex-wrap gap-2">
      {/* Avisos y tareas: «lo mío» = los hallazgos cuyo aviso te toca con el reparto actual. */}
      <Button asChild variant={mio ? 'default' : 'outline'} size="sm">
        <Link href={mio ? '/dashboard/ads' : '/dashboard/ads?mio=1'} aria-pressed={mio}>
          <UserRound aria-hidden /> {mio ? 'Viendo lo mío · ver todo' : 'Solo lo mío'}
        </Link>
      </Button>
      {/* Cartera, Leads y Ajustes van en las pestañas del módulo (layout), no se repiten aquí. */}
    </div>
  );

  return (
    <PageContainer className="space-y-6">
      <PageHeader icon={Megaphone} title="Google Ads · Hoy" description="Lo que pide atención hoy en las cuentas de los clientes, de lo más urgente a lo que puede esperar. La herramienta no cambia nada en Google Ads." actions={actions} />

      {coverage.mode === 'sim' && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Estas cuentas y cifras son inventadas (modo simulado para desarrollo y pruebas). Nunca se vinculan a clientes ni generan avisos.
        </div>
      )}

      {!coverage.configured ? (
        <EmptyState
          icon={Megaphone}
          title="Google Ads aún no está conectado"
          description={isAdmin ? 'Pega la clave de la cuenta de servicio (o «SIM» para probar con datos simulados), el id de la MCC, prueba la conexión y activa la descarga.' : 'Un administrador tiene que conectar la cuenta de la agencia (Google Ads → Ajustes).'}
          action={isAdmin ? <Button asChild><Link href="/dashboard/ads/ajustes">Conectar Google Ads</Link></Button> : undefined}
        />
      ) : (
        <>
          {/* U6: en treinta segundos. Qué es urgente, cuánto hay de cada cosa y de cuándo son los datos. */}
          {coverage.syncEnabled && (
            <section aria-label="Resumen de hoy" className={`space-y-2 rounded-xl border px-4 py-3 text-sm ${HEADLINE_TONE[headline.tone]}`}>
              <p className="flex items-start gap-2 text-base font-semibold">
                {headline.tone === 'danger' ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden /> : headline.tone === 'success' ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <Inbox className="mt-0.5 size-5 shrink-0" aria-hidden />}
                {headline.text}
              </p>
              {headline.bands.length > 0 && (
                <nav aria-label="Ir a" className="flex flex-wrap gap-1.5">
                  {headline.bands.map((b) => (
                    <a key={b.band} href={`#${b.band}`} className={`rounded-full border bg-card px-2.5 py-0.5 font-medium underline-offset-2 hover:underline ${b.band === 'urgente' ? 'border-destructive/50 text-destructive' : ''}`}>
                      {b.label}
                    </a>
                  ))}
                </nav>
              )}
              <p className="text-xs text-muted-foreground">{view.freshness.text}.</p>
              {/* Revisor: quien no es admin no ve el bloque técnico, pero tiene que saber que hay cuentas sin vigilar. */}
              {view.technical.length > 0 && (
                <p className="text-xs font-medium text-warning-strong">
                  {/* T6 (Fable, tanda 4): «fuente propia» es jerga nuestra; se dice en cuentas. */}
                  {ownSourcesDownText(new Set(view.technical.map((f) => f.accountId ?? f.id)).size)}{' '}
                  {isAdmin ? (
                    <a className="underline" href="#tecnico">
                      Ver el detalle técnico
                    </a>
                  ) : (
                    'Avisa a administración.'
                  )}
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

          {coverage.syncEnabled && view.shadow && (
            <p role="status" className="flex items-start gap-2 text-xs text-muted-foreground">
              <BellOff className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                <strong>{SHADOW.notices}:</strong> {SHADOW.noticesText}
                {isAdmin ? (
                  <>
                    {' '}
                    en <Link className="underline" href="/dashboard/ads/ajustes#avisos">Ajustes</Link>
                  </>
                ) : null}
                .
              </span>
            </p>
          )}

          {!coverage.syncEnabled && (
            <EmptyState icon={Activity} title="La descarga está apagada" description="Mientras esté apagada no se comprueba ninguna cuenta." action={isAdmin ? <Button asChild><Link href="/dashboard/ads/ajustes">Activar la descarga</Link></Button> : undefined} />
          )}

          {coverage.syncEnabled && !accounts.length && (
            <EmptyState icon={CircleDashed} title="Aún no hay cuentas" description="La primera descarga de la lista de cuentas de la MCC tarda unos minutos. Si no aparece ninguna, prueba la conexión en Ajustes." action={isAdmin ? <Button asChild variant="outline"><Link href="/dashboard/ads/ajustes">Ir a Ajustes</Link></Button> : undefined} />
          )}

          {/* --- Avisos y tareas (29 nov 2026) --- */}
          {mine && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-brand-soft px-4 py-3 text-sm">
              <span>
                <strong>Solo lo tuyo{mine.name ? ` (${mine.name})` : ''}:</strong>{' '}
                {mine.target ? `los hallazgos cuyo aviso te toca con el reparto actual (${mine.ids.size}).` : 'tu usuario no tiene ficha de equipo enlazada, así que no te toca ningún aviso. Pide que la enlacen en Operaciones → Equipo.'}
              </span>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/ads">Ver todo</Link>
              </Button>
            </div>
          )}
          {/* --- fin Avisos y tareas --- */}

          {coverage.syncEnabled && accounts.length > 0 && queueTotal === 0 && (
            <EmptyState
              icon={Inbox}
              title="Nada que decidir hoy"
              description={view.evaluatedAt ? 'Las reglas no han visto nada en las cuentas comprobadas. Si arriba alguna cuenta sale como no comprobada, eso no es «todo bien».' : 'Aún no hay evaluación. Se hace sola tras cada descarga; un administrador puede forzarla en Ajustes.'}
              action={
                <Button asChild variant="outline">
                  <Link href="/dashboard/ads/cartera">Ver la cartera de cuentas</Link>
                </Button>
              }
            />
          )}

          {view.urgent.length > 0 && (
            <Band id="urgente">
              <Section title={`Urgente (${view.urgent.length})`} description="Pierde dinero cada hora y tiene arreglo ahora: cuenta que no sirve, campaña parada o desbocada, página caída, rechazo en lo que más gasta.">
                <div className="space-y-3">
                  {view.urgent.map(card)}
                </div>
              </Section>
            </Band>
          )}

          {view.overdue.length > 0 && (
            <Band id="vencido">
              <Section title={`Vencido (${view.overdue.length})`} description="Se esperaba, pospuso o dio por hecho, y la fecha ya pasó sin que desaparezca: decide de nuevo.">
                <div className="space-y-3">
                  {view.overdue.map(card)}
                </div>
              </Section>
            </Band>
          )}

          {counts.por_decidir > 0 && (
            <Band id="por_decidir">
              {/* T7 (Fable, tanda 4): con hallazgos plegados, el título dice cuántos se ven de cuántos hay. */}
              <Section
                title={view.decide.below.length ? `Por decidir (${shownDecide} de ${counts.por_decidir})` : `Por decidir (${counts.por_decidir})`}
                description="Como mucho 5 con decisión y 3 «para que lo sepas», de más a menos grave y dinero en riesgo. Los demás, plegados al final de esta banda."
              >
                <div className="space-y-3">
                  {view.decide.decisions.map(card)}
                  {view.decide.fyi.length > 0 && <h3 className="pt-2 text-sm font-semibold">Para que lo sepas</h3>}
                  {view.decide.fyi.map(card)}
                  {view.decide.below.length > 0 && (
                    <details className="rounded-lg border border-dashed p-3">
                      <summary className="cursor-pointer text-sm text-muted-foreground">{view.decide.below.length} más de menor prioridad</summary>
                      <div className="mt-3 space-y-3">
                        {view.decide.below.map(card)}
                      </div>
                    </details>
                  )}
                </div>
              </Section>
            </Band>
          )}

          {proposals.length > 0 && !mine && (
            <Band id="tareas">
              <TaskProposals proposals={proposals} canApprove={canApprove} />
            </Band>
          )}

          {view.lots.length > 0 && (
            <Band id="lotes">
              <Section title={`Lotes de términos (${view.lots.length})`} description="Búsquedas que conviene excluir, una lista por cuenta (semanal en nivel A y B, quincenal en C). Se cierra sola cuando todo está decidido y lo aprobado aparece en Google Ads.">
                <ul className="-m-5 divide-y text-sm">
                  {view.lots.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                      <span>
                        <ListFilter className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
                        {f.title}
                        {f.lines.length > 0 && <span className="block text-xs text-muted-foreground">{f.lines.slice(0, 4).join(' · ')}</span>}
                      </span>
                      {f.accountId && (
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/dashboard/ads/cuentas/${f.accountId}/terminos`}>Abrir el lote</Link>
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </Section>
            </Band>
          )}

          {view.waiting.length > 0 && (
            <Band id="esperando">
              <Section title={`Esperando a terceros (${view.waiting.length})`} description="Esperando al cliente o con una tarea abierta en ClickUp. Vuelven como vencidos si llega la fecha y siguen ahí.">
                <div className="space-y-3">
                  {view.waiting.map(card)}
                </div>
              </Section>
            </Band>
          )}

          {view.following.length > 0 && (
            <Band id="seguimiento">
              <details className="rounded-xl border bg-card p-4 shadow-xs">
                <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                  <Hourglass className="size-4" aria-hidden /> En seguimiento ({view.following.length}): dados por arreglados y pendientes de confirmar, pospuestos y «ya lo sabía»
                </summary>
                <div className="mt-3 space-y-3">
                  {view.following.map(card)}
                </div>
              </details>
            </Band>
          )}

          {diag && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs">
              <span className="flex items-start gap-2">
                <Stethoscope className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  <strong>{diag.enabled ? SHADOW.diagnosisOn : SHADOW.diagnosisTesting}.</strong>{' '}
                  {diag.wouldAlert ? `${diag.wouldAlert} caída${diag.wouldAlert > 1 ? 's' : ''} con su porqué en 14 días${diag.pending ? `; te falta${diag.pending > 1 ? 'n' : ''} ${diag.pending} por puntuar` : '; todas puntuadas'}.` : 'Ninguna caída de leads o subida de CPL en 14 días.'}
                </span>
              </span>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/ads/hallazgos">{diag.pending ? 'Puntuar' : 'Ver el diagnóstico'}</Link>
              </Button>
            </div>
          )}

          {changes.length > 0 && (
            <Section title="Últimos cambios en las cuentas" description="Del historial de cambios de Google Ads, con quién los hizo.">
              <ul className="-m-5 divide-y text-sm">
                {changes.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
                    <span>
                      <span className="font-medium">{c.accountName}</span> · {changeLabel(c.resourceType, c.operation)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {when(c.changeAt)} · {c.userEmail || '—'} <Badge tone="outline">{ACTOR_LABEL[c.actorClass] ?? c.actorClass}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {/* U6: lo técnico, solo administración y al final (la descarga por cuenta está en Cartera y en Ajustes). */}
          {isAdmin && (
            <details id="tecnico" className="scroll-mt-20 rounded-xl border bg-card p-4 shadow-xs" open={view.technical.length > 0}>
              <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <Wrench className="size-4" aria-hidden /> Técnico (solo administración){view.technical.length ? `: ${view.technical.length} descarga${view.technical.length > 1 ? 's' : ''} nuestra${view.technical.length > 1 ? 's' : ''} sin datos` : ''}
              </summary>
              <div className="mt-3 space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <StatCard label="Descarga" value={coverage.syncEnabled ? 'Activada' : 'Apagada'} icon={Activity} tone={coverage.syncEnabled ? 'brand' : 'neutral'} hint={coverage.mode === 'sim' ? 'Modo simulado' : 'Cuenta de servicio'} />
                  <StatCard label="Cuentas de la MCC" value={coverage.mcc ? HEALTH_LABEL[coverage.mcc.health] : 'sin datos'} icon={CircleDashed} tone={coverage.mcc ? HEALTH_TONE[coverage.mcc.health] : 'neutral'} hint={coverage.mcc?.lastError ?? 'Lista de cuentas y vínculo con la ficha'} />
                  <StatCard label="Cupo de la API hoy" value={`${coverage.usage.operations} / ${coverage.usage.budget}`} icon={Gauge} tone={coverage.usage.operations >= coverage.usage.budget * 0.8 ? 'warning' : 'neutral'} hint="Operaciones del día (hora del Pacífico)" />
                </div>
                {view.technical.length > 0 ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">Descargas nuestras que fallaron: mientras tanto, esas cuentas no se vigilan y sus reglas dicen «no comprobado».</p>
                    {view.technical.map(card)}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Ninguna descarga nuestra caída. El detalle por cuenta está en Cartera y en Ajustes.</p>
                )}
              </div>
            </details>
          )}

          {!canEdit && queueTotal > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Wrench className="size-3.5" aria-hidden /> Tienes acceso de lectura: para responder a los hallazgos hace falta permiso de edición.
            </p>
          )}

          {/* 5C (U19): las palabras de esta pantalla, una para cada cosa. */}
          <details className="rounded-xl border bg-card p-4 text-sm shadow-xs">
            <summary className="cursor-pointer font-semibold">Palabras de esta pantalla</summary>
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
