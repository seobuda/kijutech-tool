'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { sendClientError } from '@/components/error-reporter';
import { isStaleDeploymentError } from '@/components/new-version';
import { CircleIcon } from 'lucide-react';

// Página de error genérica: nunca muestra el detalle técnico (eso queda solo en los logs
// del servidor; `error.digest` es el código para localizarlo allí).
export default function ErrorPage({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Al registro central de errores (el servidor ya guarda su parte con el mismo digest).
  // Una pestaña con la versión anterior tras un despliegue no es un fallo: no se informa y se ofrece recargar (24 dic 2026).
  // «Reintentar» no serviría: volvería a llamar a la acción que ya no existe.
  const stale = isStaleDeploymentError(error);
  useEffect(() => {
    if (stale) return;
    sendClientError('pantalla', error.message || 'Página de error', error.stack ?? null, error.digest ?? null);
  }, [error, stale]);
  return (
    // data-pagina-error: la marca que buscan las pruebas «pantallas-*» (lib/operaciones/sim/pantallas-rules.ts).
    <div data-pagina-error="" className="flex items-center justify-center min-h-[100dvh]">
      <div className="max-w-md space-y-6 p-4 text-center">
        <div className="flex justify-center">
          <CircleIcon className="size-12 text-brand" />
        </div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">{stale ? 'Hay una versión nueva' : 'Algo ha fallado'}</h1>
        <p className="text-base text-muted-foreground">
          {stale
            ? 'La herramienta se ha actualizado y la última acción no se ha completado. Recarga la página y repítela.'
            : `No hemos podido completar la acción. Inténtalo de nuevo y, si sigue pasando, avisa al administrador${error.digest ? ` indicando este código: ${error.digest}` : ''}.`}
        </p>
        <div className="flex justify-center gap-3">
          <button
            onClick={stale ? () => window.location.reload() : reset}
            className="py-2 px-4 rounded-full text-sm font-medium text-white bg-brand hover:bg-brand/90"
          >
            {stale ? 'Recargar' : 'Reintentar'}
          </button>
          <Link
            href="/dashboard"
            className="py-2 px-4 border border-input rounded-full text-sm font-medium text-foreground/80 bg-card hover:bg-muted"
          >
            Ir al panel
          </Link>
        </div>
      </div>
    </div>
  );
}
