'use client';

import { CircleAlert, CircleCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

/** El resultado de una acción, junto a lo que se ha pulsado. */
export function AvisoAccion({ aviso, lento }: { aviso: { ok: boolean; texto: string } | null; lento: boolean }) {
  if (!aviso) return lento ? <p role="status" className="text-sm text-muted-foreground">Está tardando más de lo normal.</p> : null;
  const Icono = aviso.ok ? CircleCheck : CircleAlert;
  return (
    <p role={aviso.ok ? 'status' : 'alert'} className={cn('flex items-start gap-1.5 text-sm', aviso.ok ? 'text-success' : 'text-destructive')}>
      <Icono className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{aviso.texto}</span>
    </p>
  );
}
