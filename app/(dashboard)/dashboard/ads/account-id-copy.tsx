'use client';

// U5 (revisión del 29 nov): el número de cuenta de Google Ads, copiable, junto a cada botón que abre Google Ads. Mientras el
// enlace profundo (G4) no se pruebe con una sesión real, Google abre la última cuenta usada: hay que comprobar el número
// arriba en Google Ads antes de pegar o cambiar nada.
import { useState } from 'react';
import { ClipboardCopy } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function AccountIdCopy({ label }: { label: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'error'>('idle');
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <code className="rounded bg-muted px-1.5 py-0.5 font-mono tabular-nums">{label}</code>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={`Copiar el número de cuenta ${label}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(label);
            setState('ok');
            setTimeout(() => setState('idle'), 2500);
          } catch {
            setState('error');
          }
        }}
      >
        <ClipboardCopy aria-hidden /> {state === 'ok' ? 'Copiado' : state === 'error' ? 'No se pudo: cópialo a mano' : 'Copiar número'}
      </Button>
    </span>
  );
}
