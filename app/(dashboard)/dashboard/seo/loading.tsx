// SEO v2 · carga de cualquier pantalla del espacio SEO: esqueleto en vez de pantalla en blanco.
import { Pantalla } from '@/components/ui/piezas';

export default function SeoLoading() {
  return (
    <Pantalla>
      <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Cargando SEO">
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
    </Pantalla>
  );
}
