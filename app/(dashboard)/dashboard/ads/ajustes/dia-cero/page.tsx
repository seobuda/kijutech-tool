import Link from 'next/link';
import { ArrowLeft, ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { requirePagePermission } from '@/lib/auth/permissions';
import { dayZeroView } from '@/lib/ads/dia-cero';
import { DiaCeroView } from './dia-cero-view';

export const dynamic = 'force-dynamic';

// Google Ads · Ajustes → Día de la cuenta real (solo admin; tanda 6, punto 6.3). La lista de comprobación del plan
// (docs/ads/PLAN-HASTA-CUENTA-REAL.md §4) con el estado de cada paso: lo que la herramienta ve sola (conexión, sonda, cupo,
// cobertura, calibración, interruptores, fichas) y lo que solo puede marcar una persona. En modo simulado se ensaya entero.
export default async function AdsDiaCeroPage() {
  const user = await requirePagePermission('admin');
  const view = await dayZeroView(user.tenantId);
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={ListChecks}
        title="Google Ads · Día de la cuenta real"
        description="La lista del día en que se conecta la primera cuenta real, hasta las dos semanas en sombra y cuándo se enciende cada cosa: cada paso con su estado, lo que comprueba la herramienta sola y lo que es solo de Enric. Para seguirla sin documentos sueltos."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/ajustes">
              <ArrowLeft aria-hidden /> Volver a Ajustes
            </Link>
          </Button>
        }
      />
      <DiaCeroView view={view} />
    </PageContainer>
  );
}
