import { CrumbLabel } from '@/components/app-shell/crumb-label';
import Link from 'next/link';
import { SAFETY_NOTE } from '@/lib/ads/glossary';
import { notFound } from 'next/navigation';
import { ArrowLeft, BellOff, Check, ExternalLink, Minus, Stethoscope, Table2, X } from 'lucide-react';
import { datosHref } from '@/lib/ads/datos';
import { addDays } from '@/lib/ads/rules';
import { Button } from '@/components/ui/button';
import { Badge, PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { hallazgoView } from '@/lib/ads/diagnosis-views';
import { FindingCard } from '../../finding-card';
import { EventForm, ScoreButtons } from '../diagnosis-ui';
import { AccountIdCopy } from '../../account-id-copy';
import { day, num } from '@/lib/ads/format';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, string> = { diagnosticado: 'Con su porqué', no_concluyente: 'No concluyente', anotado: 'Anotado (no avisa)', no_comprobado: 'Sin comprobar', sin_anomalia: 'Sin anomalía' };
const CONF_TONE: Record<string, 'success' | 'info' | 'warning' | 'neutral'> = { alta: 'success', media: 'info', posible: 'warning', baja: 'neutral' };
const SCORE_LABEL: Record<string, string> = { acertado: 'acertado', no_acertado: 'no acertado', no_se: 'no sé' };
const METHOD_LABEL: Record<string, string> = { lmdi: 'Reparto exacto con logaritmos (LMDI): hay volumen para porcentajes.', aditiva: 'Cero leads: se reparte lo que falta entre «faltaron clics» y «los clics no convirtieron».', orden: 'Menos de 30 conversiones en la base: solo el orden de los factores, no porcentajes.', no_disponible: 'No hay volumen para repartir el cambio entre factores.' };
const fmtDay = (d: string) => day(d, { year: true });
const pctChange = (from: number | null, to: number | null) => (from && to ? `${to >= from ? '+' : '−'}${Math.abs(Math.round((to / from - 1) * 100))} %` : '—');
const fmtNum = (v: number | null) => (v === null ? '—' : num(v, v < 1 ? 3 : 1));

function Check3({ v, label }: { v: boolean | null; label: string }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      <span className="sr-only">{v === null ? 'Sin datos para evaluar ' : v ? 'Encaja ' : 'No encaja '}</span>
      {v === null ? <Minus className="size-3 text-muted-foreground" aria-hidden /> : v ? <Check className="size-3 text-success" aria-hidden /> : <X className="size-3 text-destructive" aria-hidden />}
      {label}
    </span>
  );
}

// Google Ads · Hallazgo (paso 6; investigación 4.7 y 7.1): el diagnóstico con su evidencia, lo descartado, lo que no se ha
// podido mirar (con cómo comprobarlo), el enlace a la entidad en Google Ads y las respuestas. Sirve para cualquier
// hallazgo (id de ads_findings) y para un diagnóstico en sombra (id de ads_diagnoses). Sin llamadas a Google.
export default async function AdsFindingPage({ params }: { params: Promise<{ findingId: string }> }) {
  const user = await requirePagePermission('view');
  const { findingId } = await params;
  const [view, canEdit] = await Promise.all([hallazgoView(user.tenantId, findingId, user.id), checkPermission('edit').then((r) => r.ok)]);
  if (!view) notFound();
  const { finding: f, diagnosis: d, meta, account } = view;
  const title = f?.title ?? d?.title ?? 'Hallazgo';
  return (
    <PageContainer className="space-y-6">
      <CrumbLabel label={title} />
      <PageHeader
        icon={Stethoscope}
        title={title}
        description={account ? `${account.name} · cuenta ${account.customerIdLabel}${meta ? ` · diagnóstico del ${fmtDay(meta.asOf)}` : ''}` : 'Hallazgo de toda la agencia'}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={f ? '/dashboard/ads' : '/dashboard/ads/hallazgos'}>
                <ArrowLeft aria-hidden /> {f ? 'Volver a Hoy' : 'Volver al diagnóstico'}
              </Link>
            </Button>
            {account && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/dashboard/ads/cuentas/${account.id}`}>Ficha de la cuenta</Link>
              </Button>
            )}
            {account && (
              <Button asChild variant="outline" size="sm">
                {/* Pestaña Datos con las fechas y la campaña de la evidencia; un diagnóstico, los 14 días que acaban en su fecha. */}
                <Link href={f?.datosHref ?? (meta ? datosHref(account.id, { from: addDays(meta.asOf, -13), to: meta.asOf }) : datosHref(account.id))}>
                  <Table2 aria-hidden /> Ver estos datos
                </Link>
              </Button>
            )}
          </div>
        }
      />
      {account?.simulated && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cuenta y cifras inventadas para desarrollo y pruebas.
        </div>
      )}
      {meta?.shadow && (
        <div role="status" className="flex items-start gap-2 rounded-xl border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          <BellOff className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <strong className="text-foreground">En pruebas.</strong> {meta.wouldAlert ? 'Esto habría salido como hallazgo «Caída de leads», pero no se ha avisado a nadie.' : 'Esto no habría avisado: se guarda para ver qué ha mirado el diagnóstico.'} Puntúalo abajo para decidir cuándo encenderlo.
          </span>
        </div>
      )}

      {f && <FindingCard f={f} canEdit={canEdit} guideOpen />}

      {d && (
        <>
          <Section
            title="El diagnóstico"
            summary={`${STATUS_LABEL[d.status] ?? d.status}${d.confidence ? ` · ${view.confidenceLabels[d.confidence]}` : ''} · comprobadas ${d.coverage.checked} de ${d.coverage.total} ramas${d.fyiReason ? ` · para que lo sepas: ${d.fyiReason}` : ''}${d.reason ? ` · ${d.reason}` : ''}`}
          >
            {d.lines.que ? (
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="font-semibold">Qué pasa.</dt>
                  <dd>{d.lines.que}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Por qué te lo digo ahora.</dt>
                  <dd>{d.lines.porQue}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Qué creo que es y qué he descartado.</dt>
                  <dd>{d.lines.creo}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Qué haría yo.</dt>
                  <dd>{d.lines.haria}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">{d.status === 'sin_anomalia' ? 'Leads y CPL dentro de lo normal para esta cuenta: no hay nada que explicar.' : d.reason ?? 'Sin texto.'}</p>
            )}
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-muted-foreground">El concepto en tres líneas</summary>
              <p className="mt-2 text-muted-foreground">
                Primero se miran los hechos (cuenta, anuncios, página, medición): si hay uno, explica la caída por sí solo. Si no, se comprueba que la caída sea real (no un festivo ni conversiones por llegar) y se
                repasan los cambios con peso en la fecha. Después se reparte el cambio entre impresiones, cuota, CTR, tasa de conversión y CPC, y cada causa se puntúa por fecha, magnitud y contraste.
              </p>
            </details>
          </Section>

          {d.causes.length > 0 && (
            <Section title={`Evidencia (${d.causes.length})`} description="Cada causa candidata con sus datos. Fecha: ¿empieza cuando empieza la caída? Magnitud: ¿explica al menos la mitad? Contraste: ¿lo que no tuvo esa causa no cayó?">
              <ul className="space-y-3 text-sm">
                {d.causes.map((c, i) => (
                  <li key={i} className="rounded-lg border p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {i === 0 && <Badge tone="brand">Principal</Badge>}
                      <Badge tone={CONF_TONE[c.confidence] ?? 'neutral'}>{view.confidenceLabels[c.confidence]}</Badge>
                      <span className="font-medium">{c.label}</span>
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                      {c.evidence.filter(Boolean).map((e, j) => (
                        <li key={j}>{e}</li>
                      ))}
                    </ul>
                    <p className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
                      <Check3 v={c.checks.date} label="fecha" />
                      <Check3 v={c.checks.magnitude} label="magnitud" />
                      <Check3 v={c.checks.contrast} label="contraste" />
                      {c.explains !== null && <span>explica ~{Math.round(c.explains * 100)} %</span>}
                      {c.day && <span>desde el {fmtDay(c.day)}</span>}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {d.facts.length > 0 && (
            <Section title="Hechos duros abiertos" description="Tienen su propio hallazgo y su aviso: aquí solo se citan para no avisar dos veces de la misma causa.">
              <ul className="list-disc space-y-0.5 pl-5 text-sm">
                {d.facts.map((x, i) => (
                  <li key={i}>
                    {x.title} <span className="text-muted-foreground">(desde el {fmtDay(x.since)})</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {d.decomposition.factors.length > 0 && (
            <Section title="Qué factor explica el cambio" summary={`${METHOD_LABEL[d.decomposition.method] ?? ''}${d.decomposition.note ? ` ${d.decomposition.note}` : ''} Semana del ${fmtDay(d.window.from)} al ${fmtDay(d.window.to)} frente a su línea base.`}>
              <div className="-m-5 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-5 py-2 font-medium">Factor</th>
                      <th className="px-3 py-2 font-medium">Antes</th>
                      <th className="px-3 py-2 font-medium">Ahora</th>
                      <th className="px-3 py-2 font-medium">Cambio</th>
                      <th className="px-5 py-2 font-medium">{d.decomposition.method === 'lmdi' || d.decomposition.method === 'aditiva' ? 'Parte' : 'Orden'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.decomposition.factors.map((x, i) => (
                      <tr key={x.key} className={x.significant ? 'border-b' : 'border-b text-muted-foreground'}>
                        <td className="px-5 py-2">
                          {x.label}
                          {!x.significant && <span className="ml-1 text-xs">(dentro de su ruido)</span>}
                        </td>
                        <td className="px-3 py-2 tabular-nums">{fmtNum(x.from)}</td>
                        <td className="px-3 py-2 tabular-nums">{fmtNum(x.to)}</td>
                        <td className="px-3 py-2 tabular-nums">{pctChange(x.from, x.to)}</td>
                        <td className="px-5 py-2 tabular-nums">{x.share !== null && (d.decomposition.method === 'lmdi' || d.decomposition.method === 'aditiva') ? `${Math.round(x.share * 100)} %` : `${i + 1}.º`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}

          {(d.where.length > 0 || d.mix) && (
            <Section title="¿Dónde?" description="Campañas que concentran lo que falta (y, con volumen, si es mezcla de tráfico o tasa de conversión).">
              <ul className="space-y-1 text-sm">
                {d.where.map((w) => (
                  <li key={w.campaign}>
                    «{w.name}»: {fmtNum(w.observed)} frente a ~{fmtNum(w.expected)} esperados · {Math.round(w.share * 100)} % de lo que falta
                  </li>
                ))}
              </ul>
              {d.mix && <p className="mt-2 text-xs text-muted-foreground">{d.mix.note}</p>}
            </Section>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title={`Lo descartado (${d.discarded.length})`} description="Lo que se comprobó con datos y no encaja.">
              {d.discarded.length ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {d.discarded.map((x, i) => (
                    <li key={i}>{x.text}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nada descartado con datos.</p>
              )}
            </Section>
            <Section title={`Lo que no he podido mirar (${d.unchecked.length})`} description="Y cómo comprobarlo tú en cinco minutos.">
              {d.unchecked.length ? (
                <ul className="space-y-2 text-sm">
                  {d.unchecked.map((u) => (
                    <li key={u.branch}>
                      <span className="font-medium">{u.text}.</span> <span className="text-muted-foreground">{u.how}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Se pudo mirar todo.</p>
              )}
            </Section>
          </div>

          {d.observations.length > 0 && (
            <Section title="Contexto de la cuenta" description="Estado de la puja, visibilidad y lo que conviene saber aunque no sea la causa (no son avisos).">
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {d.observations.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Respuestas" description="¿Acertó? Tu puntuación cuenta para decidir cuándo encender el diagnóstico; no cambia ningún umbral por sí sola.">
            <div className="space-y-4">
              {meta && canEdit && <ScoreButtons diagnosisId={meta.id} current={view.myScore?.score ?? null} currentNote={view.myScore?.note ?? null} />}
              {view.scores.length > 0 && (
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {view.scores.map((s, i) => (
                    <li key={i}>
                      <span className="font-medium text-foreground">{s.user ?? '—'}</span>: {SCORE_LABEL[s.score] ?? s.score}
                      {s.note ? ` · «${s.note}»` : ''}
                    </li>
                  ))}
                </ul>
              )}
              {canEdit && account && (
                <div className="space-y-2 border-t pt-4">
                  <h3 className="text-sm font-semibold">¿Cambió algo del cliente? Apúntalo</h3>
                  <p className="text-xs text-muted-foreground">Otra campaña (Meta, radio, buzoneo), precio, horario, quién atiende, una feria, un cierre: el diagnóstico lo usará como causa externa y no culpará a la cuenta.</p>
                  <EventForm accounts={[]} fixedAccount={{ id: account.id, name: account.name }} />
                </div>
              )}
            </div>
          </Section>
        </>
      )}

      {view.links.length > 0 && (
        <Section title="En Google Ads" summary={`Solo para mirar. ${SAFETY_NOTE} Google puede abrir la última cuenta que usaste: comprueba arriba el número antes de tocar nada.`}>
          {view.account && (
            <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              Número de esta cuenta: <AccountIdCopy label={view.account.customerIdLabel} />
            </p>
          )}
          <ul className="flex flex-wrap gap-2">
            {view.links.map((l) => (
              <li key={l.url} className="min-w-0 max-w-full">
                <Button asChild size="sm" variant="outline" className="h-auto min-h-9 max-w-full whitespace-normal py-2 text-left">
                  <a href={l.url} target="_blank" rel="noreferrer">
                    <ExternalLink aria-hidden /> {l.label}
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </PageContainer>
  );
}
