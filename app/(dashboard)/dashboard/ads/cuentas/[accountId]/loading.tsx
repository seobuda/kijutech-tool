// Google Ads · carga de las pantallas de una cuenta (U17; piloto PA-PRES-01). La cabecera de la cuenta y las sub-pestañas
// viven en el layout (salen antes); aquí, solo un esqueleto con la forma del contenido (cifras, hallazgos y secciones).
import { PageContainer } from '@/components/ui/page';

export default function AdsAccountLoading() {
  return (
    <PageContainer>
      <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Cargando la cuenta">
        <div className="h-8 w-64 max-w-full rounded-full bg-muted" />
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
