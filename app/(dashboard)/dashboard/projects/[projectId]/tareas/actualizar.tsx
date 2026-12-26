'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { boton } from '@/components/ui/piezas';
import { syncTasksAction } from '@/lib/seo/tareas-actions';

export function ActualizarTareas({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendiente, start] = useTransition();
  return (
    <span className="flex flex-wrap items-center gap-2">
      {msg && <span role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}>{msg.text}</span>}
      <button
        type="button"
        disabled={pendiente}
        className={boton()}
        onClick={() =>
          start(async () => {
            const r = await syncTasksAction(projectId).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
            setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
            router.refresh();
          })
        }
      >
        {pendiente ? 'Actualizando…' : 'Actualizar tareas'}
      </button>
    </span>
  );
}
