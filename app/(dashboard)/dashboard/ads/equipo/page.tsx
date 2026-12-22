import { requirePagePermission } from '@/lib/auth/permissions';
import AdsHomePage from '../page';
export const dynamic = 'force-dynamic';
type Q = Record<string, string | undefined>;
export default async function EquipoPage({ searchParams }: { searchParams?: Promise<Q> }) {
  await requirePagePermission('admin');
  return <AdsHomePage searchParams={Promise.resolve({ ...(await searchParams), vista: 'tecnico' })} />;
}
