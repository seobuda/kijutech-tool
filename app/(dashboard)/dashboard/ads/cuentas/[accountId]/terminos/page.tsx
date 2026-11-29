import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer, PageHeader } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { termBatchView } from '@/lib/ads/term-views';
import { TermBatch } from './term-batch';
import { accountWriteView } from '@/lib/ads/writes';
import { ApplySection } from './apply-section';

export const dynamic = 'force-dynamic';

// Google Ads · Lote de términos de una cuenta (paso 4; diseño §14.8): agrupado por motivo con recuento y gasto, aprobar el
// grupo, sacar excepciones, salida lista para pegar y CSV para Editor, y (paquete C) aplicar lo aprobado con un clic y deshacer.
// Lote 6A (U13, G6): en el orden de trabajo, confirmación y «Deshacer» en los grupos delicados, «Marcar como pegadas a mano»
// (solo anota), desglose por campaña al aplicar y vista de fragmentos.
export default async function AdsTermsPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const [view, canEdit] = await Promise.all([termBatchView(user.tenantId, accountId), checkPermission('edit').then((r) => r.ok)]);
  if (!view) notFound();
  // Escritura (paquete C, decisión 9): aplicar lo aprobado con un clic y deshacer.
  const write = await accountWriteView(user.tenantId, view.account.id, user.id);
  // Mejora D7/D8: las de riesgo R2 (frases que a veces venden, cola larga del juez, n-gramas) se pegan a mano.
  const approved = view.groups.flatMap((g) => g.proposals).filter((p) => p.kind === 'negativa' && p.decision === 'aprobada' && !p.appliedAt);
  const approvedIds = approved.filter((p) => p.risk !== 'R2' && p.risk !== 'R3').map((p) => p.id);
  const manualOnly = approved.length - approvedIds.length;
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Megaphone}
        title={`Lote de términos · ${view.account.name}`}
        description={`Cuenta ${view.account.customerIdLabel}${view.account.level ? ` · nivel ${view.account.level}` : ''}. Los términos de búsqueda agrupados por motivo: aprueba el grupo, saca las excepciones y pega lo aprobado en Google Ads.`}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href={`/dashboard/ads/cuentas/${view.account.id}`}>
              <ArrowLeft aria-hidden /> Volver a la cuenta
            </Link>
          </Button>
        }
      />
      {view.account.simulated && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Términos inventados para desarrollo y pruebas; el juez y los embeddings también son simulados (sin gasto de IA).
        </div>
      )}
      {/* Lote 6A (U13): el orden en que se trabaja. Propuestas → lista para pegar y «Aplicar» → sin propuesta → fragmentos →
          listas → estado del lote (plegado). «Aplicar» va junto a la lista para pegar, después de aprobar. */}
      <TermBatch view={view} canEdit={canEdit} apply={view.batch ? <ApplySection write={write} approvedIds={approvedIds} manualOnly={manualOnly} canEdit={canEdit} breakdown={view.applyBreakdown} /> : null} />
    </PageContainer>
  );
}
