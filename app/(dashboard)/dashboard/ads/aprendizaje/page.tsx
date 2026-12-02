import Link from 'next/link';
import { ArrowLeft, Briefcase, GraduationCap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { agencyView } from '@/lib/ads/plan-views';
import { VERDICT_LABEL } from '@/lib/ads/plan-labels';
import { usefulnessView } from '@/lib/ads/usefulness';
import { UsefulnessView } from './usefulness-view';
import { expertUsage } from '@/lib/ads/expert';
import { day as fmtDay } from '@/lib/ads/format';

export const dynamic = 'force-dynamic';

const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`);
const eur = (v: number | null) => (v === null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 2 }));

// Google Ads · Aprendizaje de la agencia (paso final; investigación 5.3, 6.2 y 8). Memoria de resultados medidos por tipo
// de acción (con caducidad de 12 meses, nunca conclusiones en prosa), lo aplicado y su resultado, experimentos, y la
// referencia del sector (solo búsqueda de no marca y solo celdas con 3 o más cuentas; uso interno, decisión 22). AGE-01
// (cuota frente a horas) solo para administradores.
export default async function AdsLearningPage() {
  const user = await requirePagePermission('view');
  const isAdmin = (await checkPermission('admin')).ok;
  // Revisor: si la tasa de útiles falla, el resto de Aprendizaje se enseña igual.
  const [v, useful, expert] = await Promise.all([
    agencyView(user.tenantId, isAdmin),
    usefulnessView(user.tenantId).catch((e) => {
      console.error('[ads] tasa de avisos útiles:', e instanceof Error ? e.message : e);
      return null;
    }),
    // E9d: si falla, el resto de Aprendizaje se enseña igual.
    expertUsage(user.tenantId).catch((e) => {
      console.error('[ads] uso de «Pregunta a la IA»:', e instanceof Error ? e.message : e);
      return null;
    })
  ]);
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={GraduationCap}
        title="Aprendizaje de Google Ads"
        description="Qué ha funcionado de verdad en la agencia (medido contra su predicción), los experimentos y la referencia de cada sector. Uso interno."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads">
                <ArrowLeft aria-hidden /> Hoy
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/cartera">
                <Briefcase aria-hidden /> Cartera
              </Link>
            </Button>
          </div>
        }
      />
      {v.simulated && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cifras de cuentas inventadas (y de dos «pares» simulados por sector para que la referencia tenga 3 cuentas).
        </div>
      )}

      <Section
        title="Avisos útiles"
        description="Qué parte de cada aviso sirvió de verdad, según lo que respondió la gente. Si un aviso es ruidoso, se propone un umbral más callado; lo aprueba una persona de administración, nunca cambia solo."
      >
        {useful ? <UsefulnessView view={useful} isAdmin={isAdmin} /> : <p className="text-sm text-destructive">No se pudo calcular la tasa de avisos útiles ahora mismo (detalle en el registro). Recarga en un momento.</p>}
      </Section>

      <Section
        title="«Pregunta a la IA»: qué se pregunta y qué no sabe responder"
        description="Este mes. Lo que no supo responder (últimos 30 días) dice qué vista o qué palabras faltan en el catálogo. Las cifras de las respuestas las calcula siempre el código."
      >
        {!expert ? (
          <p className="text-sm text-destructive">No se pudo leer el uso del chat ahora mismo (detalle en el registro). Recarga en un momento.</p>
        ) : (
          <div className="space-y-4 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              {expert.gate.mode === 'real' ? <Badge tone="success">IA encendida</Badge> : <Badge tone="warning">Sin IA: responde la plantilla</Badge>}
              {expert.gate.reason && <span className="text-muted-foreground">{expert.gate.reason}.</span>}
            </p>
            <p className="text-xs text-muted-foreground">
              El chat puede gastar como mucho {eur(expert.month.chatCapUsd)} $ al mes: su parte de los {eur(expert.month.capUsd)} $ del tope de IA de Google Ads (el resto queda para el juez de términos y el redactor).
            </p>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              {[
                ['Preguntas', String(expert.month.total)],
                ['Redactadas por IA', String(expert.month.ia)],
                ['Sin IA (plantilla)', String(expert.month.plantilla)],
                ['Sin vista', String(expert.month.sinVista)],
                ['Con error', String(expert.month.error)],
                ['En curso', String(expert.month.enCurso)],
                ['Gasto del chat', `${eur(expert.month.costUsd)} $ de ${eur(expert.month.chatCapUsd)} $`]
              ].map(([k, val]) => (
                <div key={k} className="rounded-lg border px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="text-base font-semibold tabular-nums">{val}</dd>
                </div>
              ))}
            </dl>
            {expert.topPresets.length > 0 && (
              <div>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">Preguntas preestablecidas más usadas</h3>
                <ul className="space-y-0.5">
                  {expert.topPresets.map((q) => (
                    <li key={q.text} className="flex justify-between gap-3">
                      <span>{q.text}</span>
                      <span className="tabular-nums text-muted-foreground">{q.n}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <h3 className="mb-1 text-xs font-medium text-muted-foreground">Lo que no supo responder (últimos 30 días)</h3>
              {expert.unanswered.length ? (
                <ul className="divide-y rounded-lg border">
                  {expert.unanswered.map((q, i) => (
                    <li key={i} className="flex flex-wrap justify-between gap-x-3 px-3 py-2">
                      <span className="min-w-0">«{q.text}»</span>
                      <span className="text-xs text-muted-foreground">
                        {q.account ?? 'cuenta'} · {q.section} · {fmtDay(q.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">Nada todavía: todas las preguntas han encontrado su vista.</p>
              )}
            </div>
          </div>
        )}
      </Section>

      <Section title="Memoria de resultados por tipo de acción" description="Solo resultados medidos de los últimos 12 meses. Con estos volúmenes, «no concluyente» será lo más frecuente, y se dice. Nunca deja de proponer algo por esto: solo lo enseña junto a la propuesta.">
        {v.memory.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1">Acción</th>
                <th>Funcionó</th>
                <th>No concluyente</th>
                <th>Perjudicó</th>
              </tr>
            </thead>
            <tbody>
              {v.memory.map((m) => (
                <tr key={m.actionKey} className="border-t">
                  <td className="py-1">{m.actionKey.replace(/_/g, ' ')}</td>
                  <td>{m.funciono}</td>
                  <td>{m.no_concluyente}</td>
                  <td>{m.perjudico}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted-foreground">Aún no hay nada medido. Cada propuesta de riesgo medio o alto aplicada se evalúa al cerrar su ventana (28 días por defecto, más 3 de madurez).</p>
        )}
      </Section>

      <Section title="Referencia del sector" description="Medianas por cuenta de búsqueda sin marca (90 días) y punto de partida bayesiano de la tasa de conversión. Solo celdas con 3 o más cuentas: con una o dos no hay benchmark.">
        {v.sectors.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1">Sector</th>
                <th>Cuentas</th>
                <th>CPC</th>
                <th>CTR</th>
                <th>Tasa de conv.</th>
                <th>CPL</th>
                <th>Punto de partida</th>
              </tr>
            </thead>
            <tbody>
              {v.sectors.map((s) => (
                <tr key={`${s.sector}-${s.campaignType}`} className="border-t">
                  <td className="py-1">{s.sector}</td>
                  <td>{s.nAccounts}</td>
                  <td>{eur(s.cpc)}</td>
                  <td>{pct(s.ctr)}</td>
                  <td>{pct(s.cr)}</td>
                  <td>{eur(s.cpl)}</td>
                  <td>{s.prior ? `${pct(s.prior.mu)} · fuerza ${s.prior.m}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted-foreground">Ningún sector llega a 3 cuentas con datos.</p>
        )}
        {Object.keys(v.sectorCounts).length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Cuentas por sector: {Object.entries(v.sectorCounts).map(([k, n]) => `${k} ${n}`).join(' · ')}.
          </p>
        )}
      </Section>

      <Section title="Lo aplicado y su resultado" description="De planificación, de la auditoría y del lote de términos. Control: experimento, campañas no tocadas de la cuenta o, si no hay, antes y después.">
        {v.outcomes.length ? (
          <ul className="-m-5 divide-y text-sm">
            {v.outcomes.map((o) => (
              <li key={o.id} className="px-5 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {o.account} · {o.title}
                  </span>
                  <Badge tone={o.verdict === 'funciono' ? 'success' : o.verdict === 'perjudico' ? 'danger' : 'neutral'}>{o.verdict ? (VERDICT_LABEL[o.verdict] ?? o.verdict) : o.status === 'sin_datos' ? 'sin datos' : `se mide el ${o.evalOn}`}</Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {o.capability} · aplicado el {o.appliedOn}. {o.note ?? ''}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nada aplicado con predicción todavía.</p>
        )}
      </Section>

      <Section title="Experimentos" description="Siempre dentro de una cuenta: entre cuentas no hay potencia y no se puede explicar a un cliente por qué no recibió una mejora.">
        {v.experiments.length ? (
          <ul className="-m-5 divide-y text-sm">
            {v.experiments.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
                <span>
                  {e.account} · {e.title}
                </span>
                <span className="text-xs text-muted-foreground">
                  {e.startsOn} → {e.endsOn} · {e.verdict ? (VERDICT_LABEL[e.verdict] ?? e.verdict) : e.status}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Ninguno todavía.</p>
        )}
      </Section>

      {v.profitability && (
        <Section title="Horas y rentabilidad por cuenta (solo administradores)" description="Cuota del contrato frente a las horas del mes de los encargos del cliente. La línea base se mide antes de sacar conclusiones.">
          {v.profitability.length ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-1">Cliente</th>
                  <th>Cuota al mes</th>
                  <th>Horas del mes</th>
                  <th>Ingreso por hora</th>
                </tr>
              </thead>
              <tbody>
                {v.profitability.map((p) => (
                  <tr key={p.client} className="border-t">
                    <td className="py-1">{p.client}</td>
                    <td>{eur(p.fee)}</td>
                    <td>{p.hoursMonth === null ? '—' : p.hoursMonth.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</td>
                    <td>{eur(p.perHour)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-muted-foreground">Ninguna cuenta de Ads vinculada a un cliente (las simuladas nunca se vinculan).</p>
          )}
        </Section>
      )}
    </PageContainer>
  );
}
