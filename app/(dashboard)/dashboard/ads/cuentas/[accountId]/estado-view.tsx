// Google Ads · Cuenta · Resumen · vista «Estado» (piloto PA-PRES-01, 1 dic 2026). Pregunta: ¿cómo está esta cuenta y qué
// tengo que hacer en ella ahora? Tres bloques: cifras y acuerdo · hallazgos abiertos · campañas (solo las activas por
// defecto). Las reglas pasaron arriba el 3 dic como «Vigilancia de la cuenta» (watch-panel.tsx, en resumen-top).
// Presentación pura: recibe los datos y el permiso por propiedades, sin consultas ni guard (los hace la página).
import Link from 'next/link';
import { Inbox, Target } from 'lucide-react';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import type { AccountDetail } from '@/lib/ads/views';
import type { VisibilityView } from '@/lib/ads/share-views';
import type { GoldenCaseView } from '@/lib/ads/signals';
import { day, money } from '@/lib/ads/format';
import { MEASUREMENT_TITLE } from '@/lib/ads/glossary';
import { FindingCard } from '../../finding-card';
import { GoldenCasesList } from '../../golden-cases';
import { Block } from '../../block';
import { ProvisionalGoalButton } from './account-actions';
import { CampaignsTable } from './visibility-section';
import { CampaignsToggle } from './campaigns-toggle';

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
  const g = d.goal;
  const activeCamps = (visibility?.table ?? []).filter((c) => c.status === 'ENABLED');
  const otherCamps = (visibility?.table ?? []).filter((c) => c.status !== 'ENABLED');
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
                <>Las comprobaciones no ven nada en esta cuenta. Mira arriba, en «Vigilancia de la cuenta», si alguna quedó sin comprobar: eso no es «todo bien».</>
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
          {/* 3 dic (Enric): por defecto solo las activas; las que están en pausa, con un clic. */}
          <Section title={`Campañas (${activeCamps.length} activa${activeCamps.length === 1 ? '' : 's'}${otherCamps.length ? ` · ${otherCamps.length} en pausa` : ''})`}>
            <CampaignsToggle
              nActive={activeCamps.length}
              nOther={otherCamps.length}
              otherSpent={otherCamps.filter((c) => c.cost30 > 0).length}
              active={<CampaignsTable view={{ ...visibility, table: activeCamps }} />}
              all={<CampaignsTable view={visibility} />}
            />
          </Section>
        </Block>
      )}

    </div>
  );
}
