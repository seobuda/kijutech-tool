'use client';

// Mapa de contenidos · una acción con su «guardando», su resultado a la vista y el refresco de la página.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useAutoRefresh } from '@/components/ui/auto-refresh';
import { boton } from '@/components/ui/piezas';
import { refreshInventoryAction } from '@/lib/seo/inventario-actions';

type Resultado = { ok: true; message: string; id?: string } | { ok: false; error: string };
export function useAccion() {
  const router = useRouter();
  const [aviso, setAviso] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendiente, start] = useTransition();
  const lanzar = (accion: () => Promise<Resultado>, despues?: () => void) =>
    start(async () => {
      const r = await accion().catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setAviso({ ok: r.ok, text: r.ok ? r.message : r.error });
      if (r.ok) despues?.();
      router.refresh();
    });
  const mensaje = aviso && <p role={aviso.ok ? 'status' : 'alert'} className={aviso.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>{aviso.text}</p>;
  return { lanzar, pendiente, mensaje };
}

export function ActualizarMapa({ projectId, enMarcha, tipo = 'secundario' }: { projectId: string; enMarcha: boolean; tipo?: 'principal' | 'secundario' }) {
  const router = useRouter();
  const { lanzar, pendiente, mensaje } = useAccion();
  useAutoRefresh(() => router.refresh(), 15_000, enMarcha);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!enMarcha && mensaje}
      <button type="button" disabled={pendiente || enMarcha} onClick={() => lanzar(() => refreshInventoryAction(projectId))} className={boton(tipo)}>
        {enMarcha ? 'Actualizando el mapa…' : 'Actualizar el mapa'}
      </button>
    </div>
  );
}
