'use client';

// U5 (revisión del 29 nov): el número de cuenta de Google Ads, copiable, junto a cada botón que abre Google Ads. Mientras el
// enlace profundo (G4) no se pruebe con una sesión real, Google abre la última cuenta usada: hay que comprobar el número
// arriba en Google Ads antes de pegar o cambiar nada.
import { useState } from 'react';
import { Check, ClipboardCopy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const ERROR = 'No se pudo: cópialo a mano';

/** `compact`: el propio número es el botón (barra de la cuenta). */
export function AccountIdCopy({ label, compact }: { label: string; compact?: boolean }) {
  const [state, setState] = useState<'idle' | 'ok' | 'error'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(label);
      setState('ok');
      setTimeout(() => setState('idle'), 2500);
    } catch {
      setState('error');
    }
  };
  if (compact) {
    const Icon = state === 'ok' ? Check : ClipboardCopy;
    return (
      <span className="inline-flex flex-wrap items-center gap-x-1.5">
        {/* En móvil el área táctil es de 44 px sin que crezca la barra. */}
        <button
          type="button"
          onClick={copy}
          aria-label={`Copiar el número de cuenta ${label}`}
          className="-my-3 inline-flex min-h-11 items-center gap-1.5 rounded-md whitespace-nowrap tabular-nums hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:my-0 md:min-h-9"
        >
          {label}
          <Icon className={cn('size-3.5', state === 'ok' && 'text-success')} aria-hidden />
        </button>
        <span role="status" className={state === 'error' ? 'text-destructive' : 'sr-only'}>
          {state === 'ok' ? 'Copiado' : state === 'error' ? ERROR : ''}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <code className="rounded bg-muted px-1.5 py-0.5 font-mono tabular-nums">{label}</code>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={`Copiar el número de cuenta ${label}`}
        onClick={copy}
      >
        <ClipboardCopy aria-hidden /> {state === 'ok' ? 'Copiado' : state === 'error' ? ERROR : 'Copiar número'}
      </Button>
    </span>
  );
}
