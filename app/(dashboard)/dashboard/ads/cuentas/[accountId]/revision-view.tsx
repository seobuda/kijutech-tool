// Google Ads · Cuenta · Resumen · vista «Revisión» (piloto PA-PRES-01, 1 dic 2026). Pregunta: hoy toca la revisión, ¿qué
// repaso, en orden, y cómo la cierro? Cinco bloques, los del guion de 7 puntos: 1-3 · 4 · 5 · 6 (después del clic) · 6 y 7.
// Dos plegados de evidencia declarados (excepción escrita en docs/ads/PATRONES-UI-ADS.md §5): la línea de tiempo de cambios
// dentro de 1-3 y la visibilidad campaña a campaña dentro del 5. Presentación pura: datos y permiso por propiedades.
import Link from 'next/link';
import { ClipboardCheck, Compass, History } from 'lucide-react';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import type { AccountDetail } from '@/lib/ads/views';
import type { AuditView } from '@/lib/ads/audit-views';
import type { AccountSignalsView } from '@/lib/ads/signals';
import type { ScriptView } from '@/lib/ads/revision-views';
import type { VisibilityView } from '@/lib/ads/share-views';
import type { marginView } from '@/lib/ads/plan-views';
import { LIGHT_LABEL } from '@/lib/ads/plan-labels';
import { REVIEW_DAYS, REVIEW_DAYS_NO_LEVEL } from '@/lib/ads/finding-rules';
import { changeFieldsText, changeLabel } from '@/lib/ads/glossary';
import { when } from '@/lib/ads/format';
import { resumenHref } from '@/lib/ads/vistas';
import { Block } from '../../block';
import { Fold } from '../../fold';
import { AuditSection } from './audit-section';
import { SignalsSection } from './signals-section';
import { ScriptBottom, ScriptMargin, ScriptTop } from './review-script';
import { ItemCard as PlanItemCard } from './planificacion/plan-section';
import { VisibilitySection } from './visibility-section';

const ACTOR: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: 'sin identificar' };

type Margin = Awaited<ReturnType<typeof marginView>>;

export type RevisionData = {
  d: AccountDetail;
  canEdit: boolean;
  audit: AuditView;
  signals: AccountSignalsView;
  script: ScriptView;
  margin: Margin;
  visibility: VisibilityView | null;
  /** Día de hoy (AAAA-MM-DD, Madrid) para «Después del clic». */
  today: string;
  cierreFuera?: boolean;
};

export function RevisionView({ d, canEdit, audit, signals, script, margin, visibility, today, cierreFuera }: RevisionData) {
  const a = d.account;
  const live = d.findings.filter((f) => f.status === 'abierto' || f.status === 'silenciado');
  const levelLabel = a.level ? `nivel ${a.level}: cada ${REVIEW_DAYS[a.level]} días` : `sin nivel: cada ${REVIEW_DAYS_NO_LEVEL} días`;
  // U14: lo que «Marcar revisada» dará por leído.
  // F13: cuántos cambios en 30 días (la lista trae los últimos 60: si los 60 caen dentro, «60 o más»).
  const cut = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
  const n30 = d.changes.filter((c) => c.at.slice(0, 10) >= cut).length;
  const changes30 = `${n30}${n30 === d.changes.length && n30 >= 60 ? ' o más' : ''} en 30 días`;
  const unread = { audit: Boolean(audit.audit && !audit.audit.readAt), plan: Boolean(margin?.reviewAt && !margin.reviewReadAt) };
  return (
    <div className="space-y-6">
      {/* I4: el punto 1 necesita los hallazgos: una línea (no un bloque) que lleva a ellos antes de «Marcar revisada». */}
      <p className="text-sm">
        Antes de empezar:{' '}
        {live.length ? (
          <Link className="font-medium underline-offset-2 hover:underline" href={resumenHref(a.id, 'estado', 'hallazgos')}>
            {live.length} hallazgo{live.length > 1 ? 's' : ''} abierto{live.length > 1 ? 's' : ''} → verlos
          </Link>
        ) : (
          <span className="text-muted-foreground">ningún hallazgo abierto en esta cuenta.</span>
        )}
        <span className="text-muted-foreground"> · Cadencia: {levelLabel}.</span>
      </p>

      <Block id="guion">
        <Section title="1 a 3 · Medición, ritmo y qué cambió">
          <div className="space-y-4">
            <ScriptTop s={script} d={d} />
            <Fold id="cambios" title={`Línea de tiempo de cambios (${changes30})`} summary="Los últimos cambios del historial de Google Ads, con quién los hizo.">
              {d.changes.length ? (
                <ul className="-m-5 divide-y text-sm">
                  {d.changes.map((c, i) => (
                    <li key={i} className="px-5 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <History className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
                          {changeLabel(c.resourceType, c.operation)}
                          {c.campaign ? ` · ${c.campaign}` : ''}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {when(c.at)} · {c.email || '—'} <Badge tone={c.actor === 'agencia' ? 'outline' : 'warning'}>{ACTOR[c.actor] ?? 'sin identificar'}</Badge>
                        </span>
                      </div>
                      {c.fields.length > 0 && <div className="text-xs text-muted-foreground">{changeFieldsText(c.fields, 4)}</div>}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={ClipboardCheck} title="Sin cambios guardados" description="Aún no se ha descargado el historial de cambios de esta cuenta (o no hubo cambios en 30 días)." className="py-8" />
              )}
            </Fold>
          </div>
        </Section>
      </Block>

      <Block id="dinero">
        <Section title="4 · ¿Dónde se va el dinero sin resultado?">
          <AuditSection account={{id:a.id,name:a.name??a.customerIdLabel,simulated:d.simulatedMode||a.simulated}} accountId={a.id} view={audit} canEdit={canEdit} />
        </Section>
      </Block>

      <Block id="margen">
        <Section title="5 · ¿Dónde hay margen?">
          <div className="space-y-4">
            <ScriptMargin s={script} />
            {margin?.top.length ? (
              <div className="space-y-3">
                {margin.top.map((i) => (
                  <PlanItemCard account={{id:a.id,name:a.name??a.customerIdLabel,simulated:a.simulated,currency:a.currency}} simulated={d.simulatedMode} key={i.id} i={i} canEdit={canEdit} compact />
                ))}
              </div>
            ) : (
              <EmptyState icon={Compass} title={margin?.reviewAt ? 'Nada con margen claro' : 'Sin revisión de planificación todavía'} description={margin?.reviewAt ? 'La revisión de planificación no ve margen que proponer (mira el semáforo en Planificación).' : 'Se hace sola según el nivel del cliente; también desde Planificación → «Hacer la revisión ahora».'} className="py-8" />
            )}
            <p className="text-sm">
              <Link className="underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.id}/planificacion`}>
                Ver la planificación completa
              </Link>
              {margin?.lights && ` · Semáforo para escalar: medición ${LIGHT_LABEL[margin.lights.medicion.state] ?? margin.lights.medicion.state}, calidad del lead ${LIGHT_LABEL[margin.lights.calidad.state] ?? margin.lights.calidad.state}, capacidad ${LIGHT_LABEL[margin.lights.capacidad.state] ?? margin.lights.capacidad.state}.`}
            </p>
            {visibility && (
              <Fold id="visibilidad" title={`Visibilidad (${visibility.campaigns.length} campaña${visibility.campaigns.length === 1 ? '' : 's'})`} summary="¿En cuántas búsquedas salimos y por qué no en más? Lo perdido por presupuesto y por fuerza del anuncio, qué hacer y cuánto costaría. Todo se aplica a mano.">
                <VisibilitySection view={visibility} />
              </Fold>
            )}
          </div>
        </Section>
      </Block>

      <Block id="despues-del-clic">
        <Section title="6 · Después del clic: la evidencia">
          <SignalsSection accountId={a.id} view={signals} canEdit={canEdit} today={today} />
        </Section>
      </Block>

      <Block id="cierre">
        <Section title="6 y 7 · Terceros y cierre">
          <ScriptBottom s={script} d={d} canEdit={canEdit} levelLabel={levelLabel} unread={unread} cierreFuera={cierreFuera} />
        </Section>
      </Block>
    </div>
  );
}
