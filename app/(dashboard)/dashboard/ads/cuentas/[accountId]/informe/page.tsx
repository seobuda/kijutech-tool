import { requirePagePermission } from '@/lib/auth/permissions';
import { InformePantalla } from './pantalla';

export const dynamic = 'force-dynamic';

// Google Ads v2 · Informe al cliente (Informe.dc.html). El contenido está en `pantalla.tsx` porque los enlaces antiguos
// (`/mes?vista=informe`) abren lo mismo.
export default async function InformePage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ mes?: string | string[] }> }) {
  const user = await requirePagePermission('view');
  const [{ accountId }, sp] = await Promise.all([params, searchParams]);
  return InformePantalla({ tenantId: user.tenantId, accountId, pedido: typeof sp.mes === 'string' ? sp.mes : null });
}
