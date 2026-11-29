import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, History, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, PageContainer, PageHeader, Section } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { agreementView } from '@/lib/ads/revision-views';
import { AgreementFormView } from './agreement-form';

export const dynamic = 'force-dynamic';

const QUALITY: Record<string, string> = { crm: 'medido en CRM', cliente: 'declarado por el cliente', sector: 'supuesto de sector' };
const money = (v: number | null, cur: string | null) => {
  if (v === null) return '—';
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: 2 });
  } catch {
    return v.toFixed(2);
  }
};
const when = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', year: 'numeric' });

// Google Ads · acuerdo de objetivos por cliente (NEG-01; paso 7). Formulario con versiones: la fórmula del CPL máximo, la
// banda de presupuesto, la capacidad, el calendario comercial, las reglas del cliente, la calidad de cada dato y quién lo
// pactó. Ver: `view`. Guardar: `edit` (la cuota de agencia, solo `admin`).
export default async function AdsAgreementPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const [canEdit, isAdmin] = await Promise.all([checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok)]);
  const v = await agreementView(user.tenantId, accountId, isAdmin);
  if (!v) notFound();
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Target}
        title="Acuerdo de objetivos"
        description={`${v.accountName}${v.clientName ? ` · cliente ${v.clientName}` : ''}. De aquí cuelgan todos los umbrales: el CPL máximo sale de la economía del cliente, no se escribe a mano.`}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href={`/dashboard/ads/cuentas/${v.accountId}`}>
              <ArrowLeft aria-hidden /> Volver a la cuenta
            </Link>
          </Button>
        }
      />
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
      <Section
        title={v.hasCurrent ? `Acuerdo vigente${v.currentKind === 'provisional' ? ' (provisional)' : ''}` : 'Pactar el acuerdo'}
        description={
          v.hasCurrent
            ? 'Cambia lo que haga falta y guárdalo: queda como versión nueva y la anterior se conserva.'
            : v.currentKind === 'provisional'
              ? 'Hoy rige un objetivo provisional (supuesto congelado). Al guardar el acuerdo real, lo sustituye.'
              : 'Sin acuerdo: el CPL de la cuenta se compara con su propia línea base. Rellena lo que el cliente sepa y marca la calidad de cada dato.'
        }
      >
        {canEdit ? (
          <AgreementFormView accountId={v.accountId} initial={v.form} currency={v.currency} leadsPerMonth={v.leadsPerMonth} canSave={v.canSave} cannotSave={v.cannotSave} feeHidden={v.feeHidden} needsReason={v.versions.length > 0} storedCplMax={v.breakdown.cplMax} />
        ) : (
          <p className="text-sm text-muted-foreground">Hace falta permiso de edición para cambiar el acuerdo. CPL máximo vigente: {money(v.breakdown.cplMax, v.currency)}.</p>
        )}
      </Section>
      <Section title="Versiones" description="Cada cambio del acuerdo, con quién lo pactó, cuándo y por qué.">
        {v.versions.length ? (
          <ul className="-m-5 divide-y text-sm">
            {v.versions.map((x) => (
              <li key={x.version} className="flex flex-wrap items-start justify-between gap-2 px-5 py-2">
                <span>
                  <Badge tone={x.kind === 'acordado' ? 'success' : 'warning'}>
                    v{x.version} · {x.kind}
                  </Badge>{' '}
                  CPL {money(x.cplMax, v.currency)}
                  {x.quality ? ` (${QUALITY[x.quality] ?? x.quality})` : ''} · {money(x.budgetUsual, v.currency)}/mes
                  {x.reason && <span className="block text-xs text-muted-foreground">Motivo: {x.reason}</span>}
                </span>
                <span className="text-xs text-muted-foreground">
                  desde {x.validFrom}
                  {x.agreedBy ? ` · ${x.agreedBy}` : ''} · guardada el {when(x.createdAt)}
                  {x.creator ? ` por ${x.creator}` : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={History} title="Sin versiones guardadas" description={v.simulated ? 'Las cuentas simuladas no guardan acuerdos.' : 'La primera versión aparecerá aquí al guardar el acuerdo.'} className="py-8" />
        )}
      </Section>
    </PageContainer>
  );
}
