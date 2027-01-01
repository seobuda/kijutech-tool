'use client';

// SEO · el piloto automático de un cliente: si está encendido, qué hace y por qué no avanza. Lo cambia un administrador.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Chip, boton } from '@/components/ui/piezas';
import type { EstadoPiloto } from '@/lib/seo/piloto/piloto';
import { ponerPilotoAction } from '@/lib/seo/tareas-actions';

export function Piloto({ projectId, estado, puede }: { projectId: string; estado: EstadoPiloto; puede: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  return (
    <section aria-label="Piloto automático" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">Piloto automático <Chip tono={estado.on ? 'bien' : 'neutro'}>{estado.on ? 'Encendido' : 'Apagado'}</Chip></p>
        <p className="text-sm text-muted-foreground">{estado.on ? 'Prepara las tareas que sabe hacer. Nada se publica sin tu visto bueno.' : puede ? 'Brain prepararía por su cuenta las tareas que sabe hacer, para que las apruebes.' : 'Lo enciende un administrador.'}</p>
        {estado.nota && <p className="text-sm [overflow-wrap:anywhere]">{estado.nota}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      {puede && (
        <button
          type="button"
          disabled={pendiente}
          className={boton()}
          onClick={() =>
            start(async () => {
              const r = await ponerPilotoAction(projectId, !estado.on).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
              setError(r.ok ? null : r.error);
              router.refresh();
            })
          }
        >
          {pendiente ? 'Un momento…' : estado.on ? 'Apagar el piloto' : 'Encender el piloto'}
        </button>
      )}
    </section>
  );
}
