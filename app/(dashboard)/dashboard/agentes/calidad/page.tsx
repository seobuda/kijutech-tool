import Link from 'next/link';
import { Gauge, ListChecks, Wrench } from 'lucide-react';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { wireApp } from '@/lib/app-wiring';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import { deliverableTypes } from '@/lib/ai/quality/registry';
import { criteriaOf, listReviews, qualitySettings, rubricHistory, typeCalibration } from '@/lib/ai/quality/judge';
import { qualityCards } from '@/lib/ai/quality/card';
import { listFixes, listIssues } from '@/lib/ai/quality/mechanic';
import { CALIBRATION, effectiveMode, MODE_LABEL, type CriterionResult, type RubricMode } from '@/lib/ai/quality/rules';
import { ActivateRubricButton, DisputeButton, FixButtons, IssueButtons, ReviewLatestButton, RubricForm } from './calidad-client';

export const dynamic = 'force-dynamic';

const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d) : '—');
const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)} %`);
const usd = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${x.toFixed(3).replace('.', ',')} $`);
const OUTCOME: Record<string, string> = { aprobado: 'aprobado tal cual', corregido: 'corregido', rechazado: 'rechazado' };
const FIX_STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'success' | 'danger' | 'warning' }> = {
  preparando: { label: 'Examinándose', tone: 'info' },
  probada: { label: 'Probada', tone: 'info' },
  propuesta: { label: 'Lista para decidir', tone: 'warning' },
  aplicada: { label: 'Aplicada', tone: 'success' },
  rechazada: { label: 'Descartada', tone: 'neutral' },
  fallida: { label: 'Sin arreglo', tone: 'danger' }
};
const ISSUE_STATUS: Record<string, string> = { abierta: 'Abierto', probando: 'Probando arreglo', propuesta: 'Arreglo propuesto', resuelta: 'Resuelto', descartada: 'Descartado' };

// Equipo → Agentes de IA → Calidad (agencia autónoma, fase 2): rúbricas, fichas por agente, revisiones del juez, problemas
// agrupados y arreglos de prompts. Con «Agencia: juez de calidad» apagada se puede preparar todo, pero no se revisa nada.
export default async function CalidadPage() {
  const user = await requirePagePermission('admin');
  wireApp(); // tipos de entregable de cada módulo
  const types = deliverableTypes();
  const [settings, cards, reviews, issues, fixes, su, perType] = await Promise.all([
    qualitySettings(user.tenantId),
    qualityCards(user.tenantId, 30),
    listReviews(user.tenantId, { limit: 25 }),
    listIssues(user.tenantId, 20),
    listFixes(user.tenantId, 15),
    checkPermission('users'),
    Promise.all(types.map(async (t) => ({ t, history: await rubricHistory(user.tenantId, t.key, 6), cal: await typeCalibration(user.tenantId, t.key) })))
  ]);
  const isSuper = su.ok;
  const typeLabel = (k: string) => types.find((t) => t.key === k)?.label ?? k;

  return (
    <div className="space-y-5">
      <div className={`rounded-xl border p-4 text-sm ${settings.on ? 'bg-card' : 'border-dashed bg-muted/40'}`}>
        {settings.on ? (
          <p>
            <Badge tone="success">Encendido</Badge> El juez revisa el {settings.samplePct} % por defecto de lo que producen los agentes en los tipos con rúbrica encendida, con un tope de{' '}
            {settings.dailyUsd} $ al día. Mecánico de prompts: {settings.mechanic ? 'encendido' : 'apagado'}. Nada de esto bloquea trabajo: el juez solo anota hasta estar calibrado.
          </p>
        ) : (
          <p>
            <Badge tone="neutral">Apagado</Badge> El juez no revisa nada. Puedes preparar las rúbricas aquí; empiezan a funcionar al encender «Agencia: juez de calidad y mecánico» en{' '}
            <Link className="underline" href="/dashboard/operaciones/automatizaciones">
              Sistema → Automatizaciones
            </Link>
            .
          </p>
        )}
      </div>

      <Section
        title="Rúbricas por tipo de entregable"
        description={`Qué mira el juez en cada cosa que producen los agentes. Editar guarda una versión nueva. El juez nace en sombra: solo cuenta cuando coincide con vuestras decisiones en el ${Math.round(CALIBRATION.minAgreement * 100)} % de al menos ${CALIBRATION.minCases} casos.`}
      >
        {types.length === 0 ? (
          <EmptyState className="m-5" icon={ListChecks} title="No hay tipos de entregable registrados" description="Los registra cada módulo al arrancar la aplicación." />
        ) : (
          <ul className="divide-y">
            {perType.map(({ t, history, cal }) => {
              const active = history.find((r) => r.status === 'activa') ?? null;
              const drafts = history.filter((r) => r.status === 'borrador');
              const mode = (active?.mode ?? 'apagado') as RubricMode;
              const eff = effectiveMode(mode, cal.calibrated);
              const criteria = criteriaOf(active, t);
              return (
                <li key={t.key} className="space-y-2 px-5 py-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {t.label} <span className="font-normal text-muted-foreground">· {t.module}</span>
                      </p>
                      <p className="text-muted-foreground">
                        {active ? `Rúbrica v${active.version} · ${MODE_LABEL[mode]}` : 'Sin rúbrica guardada: criterios por defecto, apagado'}
                        {mode !== 'apagado' && eff !== mode ? ' · cuenta como «en sombra» hasta calibrar' : ''} · acuerdo con vosotros: {cal.pct === null ? 'sin datos' : `${pct(cal.pct)} en ${cal.n} casos`}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {criteria.map((c) => `${c.label}${c.must ? ' (obligatorio)' : ''}`).join(' · ')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={eff === 'apagado' ? 'neutral' : eff === 'sombra' ? 'info' : 'success'}>{eff === 'apagado' ? 'Apagado' : eff === 'sombra' ? 'En sombra' : 'Calibrado'}</Badge>
                      <ReviewLatestButton typeKey={t.key} disabled={!settings.on} />
                      <RubricForm
                        typeKey={t.key}
                        typeLabel={t.label}
                        canOtherProvider={isSuper}
                        initial={{
                          title: active?.title ?? '',
                          criteria: criteria.map((c) => ({ key: c.key, label: c.label, weight: c.weight, kind: c.kind, must: Boolean(c.must) })),
                          passScore: active ? Number(active.passScore) : 0.7,
                          mode,
                          samplePct: active?.samplePct ?? settings.samplePct,
                          judgeProvider: active?.judgeProvider ?? 'anthropic',
                          judgeModel: active?.judgeModel ?? ''
                        }}
                      />
                    </div>
                  </div>
                  {drafts.length > 0 && (
                    <ul className="space-y-1 rounded-lg border bg-muted/30 p-2 text-xs">
                      {drafts.map((d) => (
                        <li key={d.id} className="flex items-center justify-between gap-2">
                          <span>
                            Borrador v{d.version} · {MODE_LABEL[d.mode as RubricMode]} · guardado {fmt(d.createdAt)}
                          </span>
                          <ActivateRubricButton id={d.id} />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Ficha de calidad por agente" description="Últimos 30 días. Solo cuentan las revisiones de un juez de otra familia de modelo que el que lo escribió.">
        {cards.length === 0 ? (
          <EmptyState className="m-5" icon={Gauge} title="Aún no hay revisiones" description="Activa una rúbrica en modo sombra: el juez empezará a revisar una muestra y aquí verás la ficha de cada agente." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-2 font-medium">Agente</th>
                  <th className="px-3 py-2 font-medium">Revisiones</th>
                  <th className="px-3 py-2 font-medium">Nota media</th>
                  <th className="px-3 py-2 font-medium">Aprueba el juez</th>
                  <th className="px-3 py-2 font-medium">Acuerdo juez-persona</th>
                  <th className="px-3 py-2 font-medium">Aprobado sin tocar</th>
                  <th className="px-3 py-2 font-medium">Coste por revisión</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {cards.map((c) => (
                  <tr key={c.agentKey}>
                    <td className="px-5 py-2 font-medium">
                      {c.agentKey} {c.drift && <Badge tone="warning">Baja tras un cambio</Badge>}
                    </td>
                    <td className="px-3 py-2">{c.reviews}</td>
                    <td className="px-3 py-2">{pct(c.avgScore)}</td>
                    <td className="px-3 py-2">{pct(c.passedPct)}</td>
                    <td className="px-3 py-2">{c.agreementN ? `${pct(c.agreementPct)} (${c.agreementN})` : '—'}</td>
                    <td className="px-3 py-2">{pct(c.humanApprovedPct)}</td>
                    <td className="px-3 py-2">{usd(c.costPerReview)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Últimas revisiones" description="Si el juez se equivoca, márcalo: cuenta como desacuerdo para su calibración.">
        {reviews.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">Aún no hay revisiones: activa el modo sombra en una rúbrica (y el interruptor) o pulsa «Revisar el último».</p>
        ) : (
          <ul className="divide-y">
            {reviews.map((r) => {
              const failed = ((r.criteria ?? []) as CriterionResult[]).filter((c) => !c.pass);
              return (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-medium">
                      {typeLabel(r.deliverableType)} · {r.agentKey ?? 'sin agente'}{' '}
                      <span className="font-normal text-muted-foreground">
                        · {r.mode === 'previo' ? 'antes de aprobar' : r.mode === 'muestreo' ? 'muestra' : 'a mano'} · {fmt(r.createdAt)}
                      </span>
                    </p>
                    <p className="text-muted-foreground">
                      {r.status === 'hecha' ? `Nota ${pct(Number(r.score))} · ${r.passed ? 'cumple' : 'no cumple'}` : r.status === 'omitida' ? 'Omitida' : 'Error'}
                      {r.judgeModel ? ` · juez ${r.judgeModel}` : ''}
                      {r.producerModel ? ` · escrito por ${r.producerModel}` : ''}
                      {!r.independent && r.status === 'hecha' ? ' · no independiente (no cuenta)' : ''}
                      {r.humanOutcome ? ` · vosotros: ${OUTCOME[r.humanOutcome] ?? r.humanOutcome}` : ''}
                    </p>
                    {failed.length > 0 && <p className="text-xs">{failed.map((c) => `✗ ${c.label}: ${c.reason}`).join(' · ')}</p>}
                    {r.error && <p className="text-xs text-destructive">{r.error}</p>}
                  </div>
                  {r.status === 'hecha' && <DisputeButton id={r.id} disputed={r.judgeDisputed} />}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Problemas que se repiten" description="Suspensos del mismo criterio con motivos parecidos. El mecánico solo propone un arreglo si el prompt tiene examen y puede añadirle el caso que falló.">
        {issues.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">Ninguno todavía. Aparecen cuando el juez suspende varias veces por lo mismo (con el mecánico encendido).</p>
        ) : (
          <ul className="divide-y">
            {issues.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{i.title}</p>
                  <p className="text-muted-foreground">
                    {typeLabel(i.deliverableType)} · {i.occurrences} veces · prompt {i.promptKey ?? 'sin prompt editable'} · visto por última vez {fmt(i.lastSeen)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={i.status === 'resuelta' ? 'success' : i.status === 'descartada' ? 'neutral' : 'info'}>{ISSUE_STATUS[i.status] ?? i.status}</Badge>
                  {(i.status === 'abierta' || i.status === 'propuesta') && <IssueButtons id={i.id} canPrepare={i.status === 'abierta' && settings.on} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Arreglos de prompts" description="Con la nota del examen antes y después. Aplicar cambia el prompt activo: solo un super_admin, con un clic.">
        {fixes.length === 0 ? (
          <EmptyState className="m-5" icon={Wrench} title="Sin arreglos" description="Pulsa «Preparar arreglo» en un problema que se repite, o enciende el mecánico en el interruptor." />
        ) : (
          <ul className="divide-y">
            {fixes.map((f) => (
              <li key={f.id} className="space-y-2 px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {f.promptKey ?? 'Sin prompt'} {f.baseVersion !== null ? <span className="font-normal text-muted-foreground">· sobre la versión {f.baseVersion}</span> : null}
                    </p>
                    <p className="text-muted-foreground">
                      Examen: {f.scoreBefore !== null ? pct(Number(f.scoreBefore)) : '—'} → {f.scoreAfter !== null ? pct(Number(f.scoreAfter)) : '—'} · {fmt(f.createdAt)}
                    </p>
                    {f.error && <p className="text-xs">{f.error}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={FIX_STATUS[f.status]?.tone ?? 'neutral'}>{FIX_STATUS[f.status]?.label ?? f.status}</Badge>
                    <FixButtons id={f.id} status={f.status} isSuper={isSuper} />
                  </div>
                </div>
                {f.rationale && !isSuper && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{f.rationale}</p>}
                {f.proposedSystem && isSuper && (
                  <details className="rounded-lg border bg-muted/30 p-2 text-xs">
                    <summary className="cursor-pointer font-medium">Ver cambio</summary>
                    {f.rationale && <p className="mt-2 whitespace-pre-wrap">{f.rationale}</p>}
                    <p className="mt-2 font-medium">System prompt propuesto</p>
                    <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap">{f.proposedSystem}</pre>
                    <p className="mt-2 font-medium">Plantilla de usuario propuesta</p>
                    <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap">{f.proposedUser}</pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
