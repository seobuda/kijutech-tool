'use client';

// SEO v2 · error en una pantalla del espacio SEO: mensaje genérico, reintentar y salida a Mi día. El detalle va al registro.
import { useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Pantalla } from '@/components/ui/piezas';
import { usePageError } from '@/components/error-reporter';
import { NEW_VERSION_TEXT, NEW_VERSION_TITLE } from '@/components/new-version';

export default function SeoError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Al registro central de errores (el servidor ya guarda su parte con el mismo digest).
  const { stale } = usePageError(error, 'Página de error de SEO');
  return (
    <Pantalla>
      {/* data-pagina-error: la marca que buscan las pruebas «pantallas-*» del despliegue (lib/operaciones/sim/pantallas-rules.ts). */}
      <div role="alert" data-pagina-error="" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-xl border p-6 text-center">
        <AlertTriangle className="size-6 text-warning-strong" aria-hidden />
        <p className="font-medium">{stale ? NEW_VERSION_TITLE : 'No se ha podido cargar esta pantalla de SEO.'}</p>
        <p className="text-sm text-muted-foreground">{stale ? NEW_VERSION_TEXT : 'Puede ser un fallo puntual. Si se repite, avisa: queda registrado para revisarlo.'}</p>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              stale
                ? window.location.reload()
                : start(() => {
                    router.refresh();
                    reset();
                  })
            }
          >
            <RefreshCw aria-hidden /> {stale ? 'Recargar' : pending ? 'Reintentando…' : 'Reintentar'}
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/seo">Ir a Mi día</Link>
          </Button>
        </div>
      </div>
    </Pantalla>
  );
}
