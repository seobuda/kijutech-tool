import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/page';
import { PaginaAds } from '../../../_ui/pagina';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { agreementView } from '@/lib/ads/revision-views';
import { AgreementFormView } from './agreement-form';
import { VersionesAcuerdo } from './versiones';
import { day, money as fmtMoney } from '@/lib/ads/format';
import { OUTCOME_LABEL } from '@/lib/ads/revision-rules';

export const dynamic = 'force-dynamic';

const money = (v: number | null | undefined, cur: string | null) => fmtMoney(v, cur, { decimals: 2 });
const when = (iso: string) => day(iso, { year: true });

// Google Ads · acuerdo de objetivos por cliente (NEG-01; paso 7). Formulario con versiones: la fórmula del CPL máximo, la
// banda de presupuesto, la capacidad, el calendario comercial, las reglas del cliente, la calidad de cada dato y quién lo
// pactó. Ver: `view`. Preparar un borrador: `edit`. Pactar: `admin` (Ads v2, provisional).
export default async function AdsAgreementPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const [canEdit, isAdmin] = await Promise.all([checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok)]);
  const v = await agreementView(user.tenantId, accountId, isAdmin);
  if (!v) notFound();
  const current = v.versions[0] ?? null;
  return (
    <PaginaAds className="space-y-6">
      {/* Piloto PA-PRES-01: cuenta y cliente, en la cabecera de la cuenta (layout); volver, en las sub-pestañas. Se queda el
          aviso SIMULADO propio de esta pantalla (dice que no se guarda). */}
      <h2 className="sr-only">Acuerdo de objetivos</h2>
      <p className="text-xs text-muted-foreground">De aquí cuelgan todos los umbrales: el CPL máximo sale de la economía del cliente, no se escribe a mano.</p>
      {v.simulated && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Acuerdo de muestra para una cuenta inventada: se puede probar la fórmula, pero no se guarda.
        </div>
      )}
      {v.triggers.length > 0 && (
        <div role="status" className="rounded-xl border bg-muted/50 px-4 py-3 text-sm">
          <strong>Toca revisar el acuerdo:</strong> {v.triggers.map((t) => t.label).join(' ')}
        </div>
      )}
      {/* ADS-17-PLAN: primero, la lectura compacta del acuerdo vigente; debajo, editarlo por grupos plegables. */}
      {v.hasCurrent && (
        <Section title={`Acuerdo vigente${v.currentKind === 'provisional' ? ' (provisional)' : ''}`} actions={current ? <Badge tone={current.kind === 'acordado' ? 'success' : 'warning'}>v{current.version} · desde {current.validFrom}</Badge> : null}>
          <dl id="vigente" className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">CPL máximo de medios</dt>
              <dd className="font-semibold tabular-nums">{money(v.breakdown.cplMax, v.currency)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Presupuesto habitual</dt>
              <dd className="tabular-nums">
                {money(v.form.budgetUsual, v.currency)}/mes
                {canEdit && (v.form.budgetMin !== null || v.form.budgetMax !== null) && (
                  <span className="block text-xs text-muted-foreground">
                    banda {money(v.form.budgetMin, v.currency)} – {money(v.form.budgetMax, v.currency)}
                  </span>
                )}
              </dd>
            </div>
            {canEdit && (
              <div>
                <dt className="text-xs text-muted-foreground">Qué compra · servicios</dt>
                <dd>
                  {OUTCOME_LABEL[v.form.outcome]}
                  <span className="block text-xs text-muted-foreground">{v.form.services.map((s) => s.name.trim()).filter(Boolean).join(', ') || 'sin servicios'}{v.form.capacityPerWeek ? ` · capacidad ${v.form.capacityPerWeek}/sem.` : ''}</span>
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted-foreground">Pactado con</dt>
              <dd>
                {(current?.agreedBy ?? v.form.agreedWith) || '—'}
                <span className="block text-xs text-muted-foreground">{v.form.agreedOn ? when(v.form.agreedOn) : 'sin fecha'}</span>
              </dd>
            </div>
          </dl>
        </Section>
      )}
      <Section
        title={v.hasCurrent ? 'Editar el acuerdo' : 'Pactar el acuerdo'}
        description={
          v.hasCurrent
            ? 'Abre el grupo que cambie. «Guardar borrador» no toca el acuerdo vigente; «Pactar y activar» lo deja como versión nueva y la anterior se conserva.'
            : v.currentKind === 'provisional'
              ? 'Hoy rige un objetivo provisional (supuesto congelado). Al guardar el acuerdo real, lo sustituye.'
              : 'Sin acuerdo: el CPL de la cuenta se compara con su propia línea base. Rellena lo que el cliente sepa y marca la calidad de cada dato.'
        }
      >
        {canEdit ? (
          <AgreementFormView accountId={v.accountId} initial={v.form} currency={v.currency} leadsPerMonth={v.leadsPerMonth} canSave={v.canSave && isAdmin} cannotSave={v.cannotSave ?? (isAdmin ? null : 'Pactarlo lo hace tu responsable.')} feeHidden={v.feeHidden} needsReason={v.versions.length > 0} baseVersion={current?.version ?? null} storedCplMax={v.breakdown.cplMax} collapsed={v.hasCurrent} />
        ) : (
          <p className="text-sm text-muted-foreground">Hace falta permiso de edición para cambiar el acuerdo. CPL máximo vigente: {money(v.breakdown.cplMax, v.currency)}.</p>
        )}
      </Section>
      <Section title="Versiones" description="Cada cambio del acuerdo, con quién lo pactó, cuándo y por qué.">
        <VersionesAcuerdo v={v} />
      </Section>
    </PaginaAds>
  );
}
