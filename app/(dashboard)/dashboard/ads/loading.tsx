// Google Ads · carga de cualquier pantalla del módulo (U17): esqueleto en vez de pantalla en blanco mientras el servidor
// prepara los datos (todas las páginas son dinámicas). Las pestañas del módulo siguen visibles encima.
import { PageContainer } from '@/components/ui/page';

export default function AdsLoading() {
  return (
    <PageContainer>
      <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Cargando Google Ads">
        <div className="h-8 w-80 max-w-full rounded bg-muted" />
        <div className="h-4 w-96 max-w-full rounded bg-muted" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-muted" />
          ))}
        </div>
        <div className="h-48 rounded-xl bg-muted" />
        <div className="h-48 rounded-xl bg-muted" />
      </div>
    </PageContainer>
  );
}
