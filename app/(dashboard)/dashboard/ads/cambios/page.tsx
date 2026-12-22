import AdsHomePage from '../page';
export const dynamic = 'force-dynamic';
type Q = Record<string, string | undefined>;
export default async function CambiosPage({ searchParams }: { searchParams?: Promise<Q> }) {
  return <AdsHomePage searchParams={Promise.resolve({ ...(await searchParams), vista: 'actividad' })} />;
}
