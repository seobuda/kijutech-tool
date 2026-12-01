import Link from 'next/link';
import { SAFETY_NOTE } from '@/lib/ads/glossary';
import { notFound } from 'next/navigation';
import { ArrowLeft, Compass, GraduationCap, LineChart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, PageContainer, PageHeader, Section, StatCard } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { planView } from '@/lib/ads/plan-views';
import { LIGHT_LABEL, PLAN_SECTIONS, VERDICT_LABEL } from '@/lib/ads/plan-labels';
import { AccountSettings, ItemCard, PlanHeaderActions } from './plan-section';

export const dynamic = 'force-dynamic';

const when = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const money = (v: number | null, cur: string | null) => {
  if (v === null) return '—';
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: v >= 100 ? 0 : 2 });
  } catch {
    return v.toFixed(2);
  }
};
const TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = { verde: 'success', ambar: 'warning', rojo: 'danger', gris: 'neutral' };

// Google Ads · Planificación de una cuenta (paso 10 y paso final; diseño «Paso planificacion»). Semáforo de escalado,
// escenarios de presupuesto con rango, y la revisión por secciones del guion de revisión de cuenta (5 margen, 4 dinero,
// anuncios, planificación, 6 terceros), más lo aprendido de lo aplicado. Sin llamadas a Google al pintarse.
export default async function AdsPlanPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const [v, canEdit] = await Promise.all([planView(user.tenantId, accountId), checkPermission('edit').then((r) => r.ok)]);
  if (!v) notFound();
  const s = v.summary;
  const cur = v.account.currency;
  const bySection = (k: string) => v.items.filter((i) => i.section === k);
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Compass}
        title={`Planificación · ${v.account.name}`}
        description={`Escenarios, semáforo de escalado y propuestas con su predicción, dentro del guion de revisión de la cuenta. Todo se aplica a mano. ${SAFETY_NOTE}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`/dashboard/ads/cuentas/${v.account.id}`}>
                <ArrowLeft aria-hidden /> Volver a la cuenta
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/aprendizaje">
                <GraduationCap aria-hidden /> Aprendizaje de la agencia
              </Link>
            </Button>
          </div>
        }
      />
      {v.account.simulated && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cuenta inventada para desarrollo y pruebas.
        </div>
      )}

      <Section title="Revisión de planificación" description={v.review ? `Del ${when(v.review.createdAt)}${v.review.createdBy ? ` por ${v.review.createdBy}` : ' (automática)'}; datos del ${v.review.periodFrom} al ${v.review.periodTo}. ${v.review.readAt ? `Leída${v.review.readBy ? ` por ${v.review.readBy}` : ''}.` : 'Sin leer.'} Próxima: ${v.settings.nextReviewOn ?? 'según el nivel del cliente'}.` : 'Se hace sola con la cadencia del nivel del cliente (A cada 7 días, B 14, C 30) cuando la cuenta tiene estructura y métricas descargadas.'}>
        <PlanHeaderActions v={v} canEdit={canEdit} />
        {v.settings.lastError && <p className="mt-2 text-xs text-muted-foreground">Última descarga: {v.settings.lastError}</p>}
      </Section>

      {!v.review || !s ? (
        <EmptyState icon={LineChart} title="Sin revisión de planificación todavía" description={canEdit ? 'Pulsa «Hacer la revisión ahora» o espera a la próxima pasada diaria.' : 'Se creará sola en la próxima pasada diaria.'} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Gasto 30 días (sin marca)" value={money(s.spend30, cur)} hint={`Marca aparte: ${money(s.brandSpend30, cur)}`} />
            <StatCard label="Leads 30 días" value={s.leadsMonth.toLocaleString('es-ES', { maximumFractionDigits: 1 })} hint={`${s.leadsWeek} a la semana`} />
            <StatCard label="CPL 30 días" value={s.cpl30 === null && s.spend30 > 0 ? `sin leads · ${money(s.spend30, cur)} gastados` : s.cpl30 === null ? 'sin datos' : money(s.cpl30, cur)} tone={s.cpl30 === null && s.spend30 > 0 ? 'danger' : 'neutral'} hint={s.cplMax.value ? `Máximo ${money(s.cplMax.value, cur)} (${s.cplMax.note})` : `Sin CPL máximo: ${s.cplMax.note}`} />
            {/* Lote 5A (U10, D12): sin jerga; con solo el histórico no hay cifra del lead de más. */}
            <StatCard label="Coste de conseguir un lead más" value={s.marginalCpl === null ? 'sin estimar' : money(s.marginalCpl, cur)} hint={s.curve ? (s.curve.source === 'simulador' ? 'Estimado con los simuladores de presupuesto de Google' : 'Estimado con el histórico de la cuenta') : 'Hacen falta los simuladores de Google para estimarlo'} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Semáforo para escalar" description="No se propone subir presupuesto ni objetivo hasta que las tres luces estén en verde.">
              <ul className="space-y-2 text-sm">
                {(['medicion', 'calidad', 'capacidad'] as const).map((k) => (
                  <li key={k} className="flex flex-wrap items-start gap-2">
                    <Badge tone={TONE[s.lights[k].state] ?? 'neutral'}>{LIGHT_LABEL[s.lights[k].state] ?? s.lights[k].state}</Badge>
                    <span>
                      <strong>{k === 'medicion' ? 'Medición' : k === 'calidad' ? 'Calidad del lead' : 'Capacidad del cliente'}:</strong> {s.lights[k].why}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm">{s.lights.green ? 'Las tres en verde: se puede hablar de escalar.' : 'Escalado bloqueado.'}</p>
            </Section>
            <Section title="Escenarios de presupuesto" description="Qué pasaría con más o menos presupuesto. El coste del lead DE MÁS se compara con el CPL máximo. Es un argumento para el cliente, no un botón.">
              {s.scenarios.length ? (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="py-1">Escenario</th>
                      <th>Gasto al mes</th>
                      <th>Leads</th>
                      <th>Lead adicional</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.scenarios.map((x) => (
                      <tr key={x.delta} className="border-t">
                        <td className="py-1">{x.delta === 0 ? 'Igual' : `${x.delta > 0 ? '+' : '−'}${Math.abs(Math.round(x.delta * 100))} %`}</td>
                        <td>{money(x.spend, cur)}</td>
                        <td>
                          {x.leadsLow}–{x.leadsHigh}
                          {x.overCapacity && <Badge tone="danger">supera la capacidad</Badge>}
                        </td>
                        <td>{x.delta === 0 || x.marginalCpl === null ? '—' : money(Math.abs(x.marginalCpl), cur)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                // Lote 5A (D12): sin simuladores, la cota de la cuota perdida por presupuesto (y los cambios reales), sin cifra inventada.
                <div className="space-y-2 text-sm">
                  {s.budgetBound ? <p>{s.budgetBound.text}</p> : null}
                  {(s.budgetChanges ?? []).map((c) => (
                    <p key={c} className="text-muted-foreground">
                      {c}
                    </p>
                  ))}
                  <p className="text-muted-foreground">Sin escenario con cifra de leads: {s.curveNote}. No se inventa uno.</p>
                </div>
              )}
              {s.curve && <p className="mt-2 text-xs text-muted-foreground">{s.curve.source === 'simulador' ? 'Estimado con los simuladores de presupuesto de Google' : 'Estimado con el histórico de la cuenta'}: {s.curve.note}.</p>}
            </Section>
          </div>

          <p className="text-sm text-muted-foreground">
            {v.counts.mal} cosas que mirar · {v.counts.info} de información · {v.counts.bien} bien · {v.counts.noComprobado} sin comprobar · {v.counts.apagada} apagadas por volumen.
          </p>

          {PLAN_SECTIONS.map((sec) => {
            const list = bySection(sec.key);
            const main = list.filter((i) => i.status === 'mal' || i.kind === 'argumento' || i.kind === 'borrador' || (i.status === 'info' && i.kind !== 'evidencia'));
            const rest = list.filter((i) => !main.includes(i));
            return (
              <Section key={sec.key} title={sec.label} description={sec.description}>
                {main.length ? (
                  <div className="space-y-3">
                    {main.map((i) => (
                      <ItemCard key={i.id} i={i} canEdit={canEdit} compact={main.length > 4} />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Nada que mirar aquí.</p>
                )}
                {rest.length > 0 && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-sm text-muted-foreground">Todo lo revisado en esta sección ({rest.length}): también lo que está bien, lo informativo y lo que no se pudo comprobar</summary>
                    <div className="mt-3 space-y-2">
                      {rest.map((i) => (
                        <ItemCard key={i.id} i={i} canEdit={canEdit} compact />
                      ))}
                    </div>
                  </details>
                )}
              </Section>
            );
          })}

          <Section title="Revisión trimestral" description="Guion fijo calculado por el código: objetivo frente a resultado, previsión, qué se probó, opciones y lo que tiene que hacer el cliente. Para la reunión; no se envía sola.">
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-xs">{s.quarterly}</pre>
          </Section>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Lo aplicado y su resultado" description="Cada propuesta R2/R3 aplicada, su predicción previa frente a lo medido al cerrar la ventana, con el mejor control disponible.">
          {v.outcomes.length ? (
            <ul className="-m-5 divide-y text-sm">
              {v.outcomes.map((o) => (
                <li key={o.id} className="px-5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{o.title}</span>
                    <Badge tone={o.verdict === 'funciono' ? 'success' : o.verdict === 'perjudico' ? 'danger' : 'neutral'}>{o.verdict ? (VERDICT_LABEL[o.verdict] ?? o.verdict) : o.status === 'sin_datos' ? 'sin datos' : `se mide el ${o.evalOn}`}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Aplicado el {o.appliedOn}. {o.note ?? ''}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nada aplicado con predicción todavía. Al responder «Hecho» a una propuesta R2/R3 (o al verla en el historial de cambios), se medirá sola.</p>
          )}
        </Section>
        <Section title="Experimentos en esta cuenta" description="Una mitad al azar se trata y la otra es el control, 2-4 semanas. Solo dentro de una cuenta.">
          {v.experiments.length ? (
            <ul className="-m-5 divide-y text-sm">
              {v.experiments.map((e) => (
                <li key={e.id} className="px-5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{e.title}</span>
                    <Badge tone={e.status === 'en_curso' ? 'warning' : 'neutral'}>{e.status === 'en_curso' ? `hasta el ${e.endsOn}` : e.verdict ? (VERDICT_LABEL[e.verdict] ?? e.verdict) : e.status}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Tratadas: {e.treated.join(', ')} · control: {e.control.join(', ')}. {e.note ?? ''}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Ninguno. Una recomendación de riesgo bajo que aplica a 4 o más campañas se puede probar en la mitad («Probar en la mitad»).</p>
          )}
        </Section>
      </div>

      <Section title="Ajustes de planificación de esta cuenta" description="Lo que el gestor sabe y la herramienta no: calidad del lead, capacidades de volumen, sector, separaciones con motivo y borradores de anuncio.">
        <AccountSettings v={v} canEdit={canEdit} />
      </Section>

      <Section title="Datos de planificación" description="Cada grupo se pide aparte: si uno falla, solo lo suyo queda «sin comprobar» con el error literal.">
        {v.data.length ? (
          <ul className="grid gap-1 text-xs sm:grid-cols-2">
            {v.data.map((d) => (
              <li key={d.kind}>
                <Badge tone={d.ok ? 'success' : 'warning'}>{d.ok ? 'ok' : 'error'}</Badge> {d.kind} · {when(d.syncedAt)}
                {d.error && <span className="block text-muted-foreground">{d.error.slice(0, 200)}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Aún no se ha descargado nada de planificación.</p>
        )}
      </Section>
    </PageContainer>
  );
}
