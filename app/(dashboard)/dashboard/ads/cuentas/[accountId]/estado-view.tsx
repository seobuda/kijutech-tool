// Google Ads · Cuenta · Resumen · vista «Estado» (piloto PA-PRES-01, 1 dic 2026). Pregunta: ¿cómo está esta cuenta y qué
// tengo que hacer en ella ahora? Cuatro bloques: cifras y acuerdo · hallazgos abiertos · campañas · reglas (plegado).
// Presentación pura: recibe los datos y el permiso por propiedades, sin consultas ni guard (los hace la página).
import Link from 'next/link';
import { Inbox, ListChecks, Target } from 'lucide-react';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import type { AccountDetail } from '@/lib/ads/views';
import type { VisibilityView } from '@/lib/ads/share-views';
import type { GoldenCaseView } from '@/lib/ads/signals';
import { day, money, num, when } from '@/lib/ads/format';
import { MEASUREMENT_TITLE } from '@/lib/ads/glossary';
import { FindingCard } from '../../finding-card';
import { GoldenCasesList } from '../../golden-cases';
import { Block } from '../../block';
import { Fold } from '../../fold';
import { ProvisionalGoalButton } from './account-actions';
import { CampaignsTable } from './visibility-section';

const OUTCOME = { ok: { label: 'sin problemas', tone: 'success' }, hallazgo: { label: 'con hallazgo', tone: 'danger' }, no_comprobado: { label: 'no comprobada', tone: 'warning' } } as const;

export type EstadoData = {
  d: AccountDetail;
  canEdit: boolean;
  visibility: VisibilityView | null;
  golden: GoldenCaseView[];
  /** «Toca revisar el acuerdo: …» (reviewTriggers), si hay. */
  triggers: { key: string; label: string }[];
  /** Supervisión F14: cuenta simulada con acuerdo de muestra (Revisión y Acuerdo lo enseñan): no decir «Sin objetivo». */
  sampleAgreement?: boolean;
};

export function EstadoView({ d, canEdit, visibility, golden, triggers, sampleAgreement = false }: EstadoData) {
  const a = d.account;
  const r = d.row;
  const live = d.findings.filter((f) => f.status === 'abierto' || f.status === 'silenciado');
  const closed = d.findings.filter((f) => f.status !== 'abierto' && f.status !== 'silenciado');
  const cur = r?.currency ?? a.currency;
  const rules = { ok: d.rules.filter((x) => x.outcome === 'ok').length, bad: d.rules.filter((x) => x.outcome === 'hallazgo').length, blind: d.rules.filter((x) => x.outcome === 'no_comprobado').length };
  const g = d.goal;
  return (
    <div className="space-y-6">
      <Block id="cifras">
        <div className="space-y-3">
          {/* Rediseño E3: gasto, CPL y conversiones están en la tira de arriba (resumen-top); aquí queda la medición en una
              línea, como el acuerdo. */}
          {r && (
            <div id="medicion" className="scroll-mt-32 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border bg-card px-4 py-2.5 text-sm shadow-xs">
              <span className="text-muted-foreground">Medición:</span>
              <Badge tone={r.measurement === 'rota' ? 'danger' : r.measurement === 'sana' ? 'success' : 'neutral'}>{MEASUREMENT_TITLE[r.measurement] ?? MEASUREMENT_TITLE.no_comprobado}</Badge>
              {r.measurementNote && <span className="text-muted-foreground">{r.measurementNote}</span>}
            </div>
          )}
          {/* El acuerdo, en una línea (antes era una sección que duplicaba la pestaña Acuerdo). */}
          <div id="acuerdo" className="scroll-mt-32 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border bg-card px-4 py-2.5 text-sm shadow-xs">
            <Target className="size-4 text-muted-foreground" aria-hidden />
            {g ? (
              <>
                <span>
                  Acuerdo: <Badge tone={g.kind === 'acordado' ? 'success' : 'warning'}>{g.kind === 'acordado' ? 'acordado' : 'provisional (supuesto)'}</Badge> versión {g.version}, desde el {day(g.validFrom)}
                </span>
                <span aria-hidden>·</span>
                <span>
                  CPL máximo <strong>{money(g.cplMax, a.currency)}</strong>
                </span>
                <span aria-hidden>·</span>
                <span>
                  <strong>{money(g.budgetUsual, a.currency)}</strong>/mes
                </span>
                <Link className="ml-auto underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.id}/acuerdo`}>
                  {g.kind === 'acordado' ? 'Ver el acuerdo' : 'Pactar el acuerdo'} →
                </Link>
              </>
            ) : sampleAgreement ? (
              <>
                <span>
                  Acuerdo: <Badge tone="neutral">de muestra (simulado)</Badge>
                </span>
                <Link className="ml-auto underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.id}/acuerdo`}>
                  Ver el acuerdo →
                </Link>
              </>
            ) : (
              <>
                <span className="text-muted-foreground">Sin objetivo: el CPL se compara con su línea base (sin objetivo de negocio).</span>
                {canEdit && <ProvisionalGoalButton accountId={a.id} allowed={d.provisional.allowed} reason={d.provisional.reason} />}
                <Link className="ml-auto underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.id}/acuerdo`}>
                  Pactar el acuerdo →
                </Link>
              </>
            )}
            {triggers.map((t) => (
              <span key={t.key} className="w-full text-xs font-medium text-warning-strong">
                Toca revisar: {t.label}
              </span>
            ))}
          </div>
        </div>
      </Block>

      <Block id="hallazgos">
        <Section title={`Hallazgos abiertos (${live.length})`}>
          {live.length ? (
            <div className="space-y-3">
              {live.map((f) => (
                <FindingCard key={f.id} f={f} canEdit={canEdit} showAccount={false} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Inbox}
              title="Ningún hallazgo abierto"
              description={
                <>
                  Las reglas no ven nada en esta cuenta. Mira en{' '}
                  <a className="underline underline-offset-2" href="#reglas">
                    Reglas
                  </a>{' '}
                  si alguna quedó sin comprobar: eso no es «todo bien».
                </>
              }
              className="py-8"
            />
          )}
          {(golden.length > 0 || closed.length > 0) && (
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
              {golden.length > 0 && (
                <details className="min-w-0 flex-1">
                  <summary className="cursor-pointer text-sm text-muted-foreground">Casos de oro de esta cuenta ({golden.length})</summary>
                  <div className="mt-3">
                    <GoldenCasesList cases={golden} />
                  </div>
                </details>
              )}
              {closed.length > 0 && (
                <details className="min-w-0 flex-1">
                  <summary className="cursor-pointer text-sm text-muted-foreground">Cerrados en los últimos 30 días ({closed.length})</summary>
                  <div className="mt-3 space-y-3">
                    {closed.map((f) => (
                      <FindingCard key={f.id} f={f} canEdit={canEdit} canGolden={canEdit} showAccount={false} />
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
        </Section>
      </Block>

      {visibility && (
        <Block id="campanas">
          <Section title={`Campañas (${visibility.table.length})`}>
            <CampaignsTable view={visibility} />
          </Section>
        </Block>
      )}

      <Fold
        id="reglas"
        block
        title={`Reglas (${d.rules.length})`}
        summary={d.rules.length ? `${rules.ok} sin problemas · ${rules.bad} con hallazgo · ${rules.blind} no comprobada${rules.blind === 1 ? '' : 's'}` : 'Aún sin evaluar: se evalúan solas al terminar cada descarga.'}
      >
        {d.rules.length ? (
          <ul className="-m-5 divide-y text-sm">
            {d.rules.map((x) => (
              <li key={x.rule} className="flex flex-wrap items-start justify-between gap-2 px-5 py-2">
                <span>
                  <ListChecks className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
                  {x.label}
                  {x.reason && <span className="block text-xs text-muted-foreground">{x.reason}</span>}
                </span>
                <span className="text-xs text-muted-foreground">
                  <Badge tone={OUTCOME[x.outcome as keyof typeof OUTCOME]?.tone ?? 'neutral'}>{OUTCOME[x.outcome as keyof typeof OUTCOME]?.label ?? 'no comprobada'}</Badge> {when(x.at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Target} title="Aún sin evaluar" description="Las reglas se evalúan solas al terminar cada descarga." className="py-8" />
        )}
        <p className="mt-6 text-xs text-muted-foreground">«No comprobada» = faltan datos sanos o días completos: la regla no afirma nada.</p>
      </Fold>
    </div>
  );
}
