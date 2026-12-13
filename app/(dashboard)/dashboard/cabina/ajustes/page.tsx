import Link from 'next/link';
import { Settings2 } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/permissions';
import { PageContainer, PageHeader, Section } from '@/components/ui/page';
import { FlashScope } from '@/components/ui/flash';
import { PILOT_FAMILIES, PILOT_FAMILY_LABEL } from '@/lib/core/capabilities';
import { getPilots, getTrapEvery, tenantPeople } from '@/lib/operaciones/cabina';
import { PilotsForm, TrapEveryForm } from './forms';

export const dynamic = 'force-dynamic';

// Pilotos (modelo operativo §2.1): quién pilota cada familia de trabajo (titular y suplente) y cada cuánto sale una
// tarjeta trampa (§6.5). Solo administración.
export default async function CabinaAjustesPage() {
  const user = await requirePagePermission('admin');
  const [pilots, people, every] = await Promise.all([getPilots(user.tenantId), tenantPeople(user.tenantId), getTrapEvery(user.tenantId)]);
  return (
    <FlashScope>
      <PageContainer className="space-y-5">
        <PageHeader
          icon={Settings2}
          title="Pilotos"
          actions={
            <Link href="/dashboard/cabina" className="text-sm text-brand underline-offset-2 hover:underline">
              Volver a Mi cabina
            </Link>
          }
        />
        <Section title="Quién pilota cada familia" description="El titular decide y verifica; el suplente cubre sus ausencias. La administración puede siempre.">
          <PilotsForm families={PILOT_FAMILIES.map((f) => ({ key: f, label: PILOT_FAMILY_LABEL[f] }))} initial={pilots} people={people} />
        </Section>
        <Section title="Tarjetas trampa" description="Una tarjeta con un error a propósito, solo para pilotos. Nunca ejecuta nada.">
          <TrapEveryForm initial={every} />
        </Section>
      </PageContainer>
    </FlashScope>
  );
}
