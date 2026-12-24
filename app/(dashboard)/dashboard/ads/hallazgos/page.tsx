import { EvidenceForm } from './evidence-form';
import Link from 'next/link';
import { ArrowLeft, BellOff, CalendarDays, CircleCheck, Gauge, Inbox, Megaphone, Stethoscope, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, StatCard } from '@/components/ui/page';
import { PaginaAds } from '../_ui/pagina';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { shadowView, READY } from '@/lib/ads/diagnosis-views';
import { DiagnosisControls, EventForm, RemoveEventButton } from './diagnosis-ui';
import { day, money as fmtMoney, when } from '@/lib/ads/format';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, string> = { diagnosticado: 'Con su porqué', no_concluyente: 'No concluyente', anotado: 'Anotado (no avisa)', no_comprobado: 'Sin comprobar', sin_anomalia: 'Sin anomalía' };
const STATUS_TONE: Record<string, 'success' | 'warning' | 'neutral' | 'info' | 'danger'> = { diagnosticado: 'info', no_concluyente: 'warning', anotado: 'neutral', no_comprobado: 'danger', sin_anomalia: 'neutral' };
const SCORE_LABEL: Record<string, string> = { acertado: 'acertado', no_acertado: 'no acertado', no_se: 'no sé' };
const KIND_LABEL: Record<string, string> = { cierre: 'Cierre', festivo: 'Festivo', marketing: 'Otro canal', precio: 'Precio u oferta', otro: 'Negocio', plataforma: 'Google' };
const fmtDay = (d: string) => day(d, { year: true });
const fmtWhen = (iso: string) => when(iso);
const money = (v: number | null | undefined, cur: string | null) => fmtMoney(v, cur, { decimals: 0 });

// Google Ads · Diagnóstico en sombra (paso 6; investigación 13.2 y 7.3): lo que habría avisado el hallazgo 13 «caída de
// leads o subida de CPL, con su porqué», para que Enric y Eury lo puntúen antes de encenderlo; la calibración con 90
// días de histórico; y el calendario que consulta el diagnóstico (cambios de Google, festivos, cierres, negocio del
// cliente). Sin llamadas a Google para pintarse.
export default async function AdsShadowPage() {
  const user = await requirePagePermission('view');
  const [view, isAdmin, canEdit] = await Promise.all([shadowView(user.tenantId, user.id), checkPermission('admin').then((r) => r.ok), checkPermission('edit').then((r) => r.ok)]);
  const { stats } = view;
  const cal = view.state.calibration;
  const proposal = cal?.proposal && (cal.proposal.alfa !== view.thresholds.alfa || cal.proposal.z !== view.thresholds.z) ? cal.proposal : null;
  const alerting = view.items.filter((i) => i.wouldAlert);
  const quiet = view.items.filter((i) => !i.wouldAlert);
  return (
    <PaginaAds className="space-y-6">
      <PageHeader
        icon={Stethoscope}
        title="Diagnóstico de caídas: en pruebas"
        description="Cuando los leads caen o el CPL sube, el diagnóstico dice por qué (lo que encaja, lo descartado y lo que no ha podido mirar). Mientras está en pruebas no avisa a nadie: se guarda lo que habría dicho para puntuarlo."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads">
              <ArrowLeft aria-hidden /> Volver a Hoy
            </Link>
          </Button>
        }
      />
      {view.simulatedMode && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cuentas inventadas con casos que el árbol debe explicar: competidor nuevo (clínica), bajada de presupuesto nuestra (abogados), cambio de Google del 17 ago (reformas), festivo y conversiones que tardan (academia) y medición rota (fontanería).
        </div>
      )}
      {!view.configured ? (
        <EmptyState icon={Megaphone} title="Google Ads aún no está conectado" description="El diagnóstico trabaja sobre lo que descarga Google Ads." action={isAdmin ? <Button asChild><Link href="/dashboard/ads/ajustes">Conectar Google Ads</Link></Button> : undefined} />
      ) : (
        <>
          <Section
            title={view.enabled ? 'Encendido: la caída de leads sale en Hoy' : 'En pruebas: no se avisa a nadie'}
            summary={
              view.enabled
                ? `Encendido${view.state.enabledBy ? ` por ${view.state.enabledBy}` : ''}${view.state.enabledAt ? ` el ${fmtWhen(view.state.enabledAt)}` : ''}. Sigue guardándose cada diagnóstico para poder puntuarlo.`
                : `Para encenderlo, las pruebas deben justificarlo: al menos ${READY.days} días, ${READY.scored} diagnósticos puntuados, un ${READY.accuracy * 100} % de acierto y no más avisos al día que el presupuesto de atención.`
            }
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Días en pruebas (28)" value={String(stats.days)} icon={BellOff} tone={stats.days >= READY.days ? 'success' : 'neutral'} hint="Días con diagnóstico guardado" />
              <StatCard label="Habría avisado" value={`${stats.wouldAlert}`} icon={Gauge} tone={stats.perDay > stats.maxPerDay ? 'warning' : 'neutral'} hint={`${stats.perDay} al día · tope ${stats.maxPerDay}`} />
              <StatCard label="Puntuados" value={`${stats.scored} / ${stats.wouldAlert}`} icon={CircleCheck} tone={stats.scored >= READY.scored ? 'success' : 'neutral'} hint={`Te faltan ${stats.pendingScore} por puntuar`} />
              <StatCard label="Acierto" value={stats.accuracy === null ? '—' : `${Math.round(stats.accuracy * 100)} %`} icon={Target} tone={stats.accuracy === null ? 'neutral' : stats.accuracy >= READY.accuracy ? 'success' : 'warning'} hint={`${stats.acertado} acertados · ${stats.noAcertado} no · ${stats.noSe} no sé`} />
            </div>
            <p className="mt-3 text-sm">{view.ready.ok ? 'Las pruebas ya lo justifican: se puede encender.' : `Todavía no: ${view.ready.reasons.join('; ')}.`}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Las puntuaciones cambian el orden y la presentación, nunca la detección: ningún umbral se mueve solo (APR-07). {view.state.lastRunAt ? `Última pasada: ${fmtWhen(view.state.lastRunAt)}.` : 'Aún no ha pasado: se hace sola cada 2 horas con la descarga encendida.'}
            </p>
            {isAdmin && (
              <div className="mt-3">
                <DiagnosisControls enabled={view.enabled} ready={view.ready.ok} reasons={view.ready.reasons} proposal={proposal} simulated={view.simulatedMode} />
              </div>
            )}
          </Section>

          <Section title="Calibración con 90 días de histórico" description="Se repite la detección como si cada uno de los últimos 90 días fuera hoy, con varios umbrales, para que los avisos quepan en el presupuesto de atención (5.1 y 7.3). Una vez por semana.">
            {cal ? (
              <div className="space-y-2 text-sm">
                <p>{cal.note}</p>
                <div className="-mx-5 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr className="border-b">
                        <th className="px-5 py-2 font-medium">Umbral (α · z)</th>
                        <th className="px-3 py-2 font-medium">Avisos en {cal.days} días</th>
                        <th className="px-5 py-2 font-medium">Al día</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cal.grid.map((g) => (
                        <tr key={`${g.alfa}-${g.z}`} className="border-b last:border-0">
                          <td className="px-5 py-2 tabular-nums">
                            {g.alfa} · {g.z}
                            {g.alfa === view.thresholds.alfa && g.z === view.thresholds.z && <Badge className="ml-2" tone="brand">actual</Badge>}
                            {proposal && g.alfa === proposal.alfa && g.z === proposal.z && <Badge className="ml-2" tone="info">propuesto</Badge>}
                          </td>
                          <td className="px-3 py-2 tabular-nums">{g.alerts}</td>
                          <td className="px-5 py-2 tabular-nums">{g.perDay}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-muted-foreground">Calculada el {fmtWhen(cal.at)} con {cal.accounts} cuenta{cal.accounts === 1 ? '' : 's'}. {proposal ? 'La propuesta la aplica un administrador.' : 'El umbral actual ya cabe en el presupuesto de atención.'}</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Aún no hay calibración: se hace en la primera pasada con datos{isAdmin ? ' o con «Diagnosticar ahora»' : ''}.</p>
            )}
          </Section>

          <Section title={`Habría avisado (${alerting.length})`} description="Los últimos 28 días. Ábrelo, mira la evidencia y puntúa: acertado, no acertado (di qué era) o no sé.">
            {alerting.length === 0 ? (
              <EmptyState icon={Inbox} title="Nada que puntuar" description="En los últimos 28 días ninguna cuenta ha tenido una caída que pasara los umbrales. Abajo, lo que se anotó sin avisar." />
            ) : (
              <ul className="-m-5 divide-y text-sm">
                {alerting.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Badge tone={STATUS_TONE[i.status] ?? 'neutral'}>{STATUS_LABEL[i.status] ?? i.status}</Badge>
                        {i.confidence && <Badge tone="outline">confianza {i.confidence}</Badge>}
                        {i.fyi && <Badge tone="info">Para que lo sepas</Badge>}
                        {i.findingId && <Badge tone="brand">En Hoy</Badge>}
                        <span className="text-muted-foreground">{fmtDay(i.asOf)} · {i.accountName}</span>
                      </div>
                      <Link href={`/dashboard/ads/hallazgos/${i.findingId ?? i.id}`} className="font-medium underline-offset-2 hover:underline">
                        {i.title}
                      </Link>
                      {i.scores.length > 0 && <p className="text-xs text-muted-foreground">{i.scores.map((s) => `${s.user ?? '—'}: ${SCORE_LABEL[s.score] ?? s.score}${s.note ? ` («${s.note}»)` : ''}`).join(' · ')}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
                      {i.exposure !== null && <span>{money(i.exposure, i.currency)} al mes en juego</span>}
                      {canEdit && !i.myScore ? <Badge tone="warning">Te falta puntuarlo</Badge> : i.myScore ? <span>Tú: {SCORE_LABEL[i.myScore]}</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {quiet.length > 0 && (
            <details className="rounded-xl border bg-card p-4 shadow-xs">
              <summary className="cursor-pointer text-sm font-semibold">Anotado sin avisar y sin comprobar ({quiet.length})</summary>
              <ul className="mt-3 divide-y text-sm">
                {quiet.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <Badge tone={STATUS_TONE[i.status] ?? 'neutral'}>{STATUS_LABEL[i.status] ?? i.status}</Badge>{' '}
                      <Link href={`/dashboard/ads/hallazgos/${i.id}`} className="underline-offset-2 hover:underline">
                        {i.title}
                      </Link>
                    </span>
                    <span className="text-xs text-muted-foreground">{fmtDay(i.asOf)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <Section title="Calendario del diagnóstico" description="Lo que el árbol consulta antes de culpar a la cuenta: cambios de Google (GOO-04), festivos y cierres del cliente (no son caídas de verdad) y lo que cambió en su negocio o en otros canales (DIA-07).">
            <div className="space-y-4">
              {canEdit && <EvidenceForm canSave={isAdmin} accounts={view.accounts} simulated={view.simulatedMode} />}
              {canEdit && <EventForm accounts={view.accounts} />}
              <div>
                <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
                  <CalendarDays className="size-4" aria-hidden /> Apuntado por el equipo
                </h3>
                {view.events.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nada apuntado todavía.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {view.events.map((e) => (
                      <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <span>
                          <Badge tone="outline">{KIND_LABEL[e.kind] ?? e.kind}</Badge> {fmtDay(e.day)}
                          {e.endDay ? ` → ${fmtDay(e.endDay)}` : ''} · {e.title} <span className="text-xs text-muted-foreground">({e.accountName ?? 'toda la agencia'}{e.by ? ` · ${e.by}` : ''})</span>
                        </span>
                        {canEdit && (!e.hasEvidence || isAdmin) && <RemoveEventButton id={e.id} />}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">Cambios de Google que ya conoce (investigación 9.5)</summary>
                <ul className="mt-2 space-y-1">
                  {view.platform.map((p) => (
                    <li key={p.day + p.title}>
                      <strong>{fmtDay(p.day)}</strong> · {p.title}. <span className="text-muted-foreground">{p.effect}{p.measuredForLeads ? '' : ' (sin medir en leads: como mucho «posible»)'}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          </Section>
        </>
      )}
    </PaginaAds>
  );
}
