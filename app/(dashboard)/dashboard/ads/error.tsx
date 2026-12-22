'use client';

// Google Ads · error en una pantalla del módulo (U17): mensaje genérico con «Reintentar» (vuelve a pedir los datos al
// servidor) y salida a Hoy, en vez de la pantalla de error de la aplicación. El detalle va al registro del servidor.
import { useEffect, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ui/page';
import { sendClientError } from '@/components/error-reporter';

export default function AdsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Al registro central de errores (el servidor ya guarda su parte con el mismo digest).
  useEffect(() => {
    sendClientError('pantalla', error.message || 'Página de error de Google Ads', error.stack ?? null, error.digest ?? null);
  }, [error]);
  return (
    <PageContainer>
      {/* data-pagina-error: la marca que buscan las pruebas «pantallas-*» del despliegue (lib/operaciones/sim/pantallas-rules.ts). */}
      <div role="alert" data-pagina-error="" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-xl border p-6 text-center">
        <AlertTriangle className="size-6 text-warning-strong" aria-hidden />
        <p className="font-medium">No se ha podido cargar esta pantalla de Google Ads.</p>
        <p className="text-sm text-muted-foreground">Puede ser un fallo puntual. Si se repite, avisa: queda registrado para revisarlo.</p>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              start(() => {
                router.refresh();
                reset();
              })
            }
          >
            <RefreshCw aria-hidden /> {pending ? 'Reintentando…' : 'Reintentar'}
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/ads">Ir a Mi día</Link>
          </Button>
        </div>
      </div>
    </PageContainer>
  );
}
