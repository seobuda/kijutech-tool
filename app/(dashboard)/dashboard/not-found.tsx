import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageContainer, PageHeader } from '@/components/ui/page';

// «No encontrada» dentro del panel: con la columna de siempre, para poder seguir (la general, app/not-found.tsx, no la lleva).
export default function DashboardNotFound() {
  return (
    <PageContainer>
      <PageHeader title="Página no encontrada" className="mb-6" />
      <EmptyState
        icon={SearchX}
        title="No existe o ha cambiado de sitio"
        description="Elige otra sección en el menú o vuelve al inicio."
        action={<Button asChild><Link href="/dashboard">Volver al inicio</Link></Button>}
      />
    </PageContainer>
  );
}
