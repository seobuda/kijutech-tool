import { PaginaAds } from '../../../_ui/pagina';

export default function Loading(){
  return <PaginaAds><section role="status" className="space-y-3 text-sm">
    Comprobando datos de la cuenta…
    {[1,2,3].map(n=><div key={n} className="h-16 animate-pulse rounded-lg bg-muted" />)}
  </section></PaginaAds>;
}
