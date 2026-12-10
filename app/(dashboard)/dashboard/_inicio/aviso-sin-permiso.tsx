'use client';

// Aviso de Inicio tras volver de una pantalla sin permiso (tanda 2, H-03 b). Se queda hasta que se cierra (no
// desaparece solo, como el aviso breve de components/ui/flash.tsx) y, al cerrarlo, quita `sin_permiso` de la dirección
// para que recargar no lo repita. Solo lleva el texto ya resuelto en el servidor: ningún dato de la pantalla de origen.
import { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';

export function AvisoSinPermiso({ message }: { message: string }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  const close = () => {
    setOpen(false);
    window.history.replaceState(null, '', '/dashboard');
  };
  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 pt-6 lg:px-8 lg:pt-8">
      <div role="status" className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-foreground">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning-strong" aria-hidden />
        <p className="min-w-0 flex-1">{message}</p>
        <button
          type="button"
          onClick={close}
          className="-m-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-background/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          aria-label="Cerrar el aviso"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
