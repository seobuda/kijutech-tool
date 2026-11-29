// Google Ads · carga de la ficha de una cuenta y de sus pantallas (U17): la ficha lanza varias consultas y el guion de
// revisión; mientras tanto, un esqueleto con la forma de la ficha (cifras, hallazgos y secciones) bajo las sub-pestañas.
import { PageContainer } from '@/components/ui/page';

export default function AdsAccountLoading() {
  return (
    <PageContainer>
      <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Cargando la cuenta">
        <div className="h-8 w-72 max-w-full rounded bg-muted" />
        <div className="h-4 w-64 max-w-full rounded bg-muted" />
        <div className="h-9 w-full rounded bg-muted" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-muted" />
          ))}
        </div>
        <div className="h-40 rounded-xl bg-muted" />
        <div className="h-64 rounded-xl bg-muted" />
      </div>
    </PageContainer>
  );
}
