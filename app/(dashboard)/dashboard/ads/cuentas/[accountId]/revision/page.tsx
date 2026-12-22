import { ResumenAnterior } from '../resumen-anterior';
export const dynamic = 'force-dynamic';
type P = { params: Promise<{ accountId: string }>; searchParams?: Promise<Record<string, string | undefined>> };
export default async function RevisionPage({ params, searchParams }: P) {
  return <ResumenAnterior params={params} searchParams={Promise.resolve({ ...(await searchParams), vista: 'revision' })} />;
}
