'use client';

// SEO v2 · botón que llama a una acción del servidor y dice qué ha pasado. Con `confirma`, pide un segundo clic en la página.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { boton } from '@/components/ui/piezas';

type Res = { ok: true; message: string } | { ok: false; error: string };
export function BotonAccion({ accion, children, tipo = 'secundario', confirma }: { accion: () => Promise<Res>; children: string; tipo?: 'principal' | 'secundario' | 'borde'; confirma?: string }) {
  const router = useRouter();
  const [seguro, setSeguro] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendiente, start] = useTransition();
  const ir = () =>
    start(async () => {
      const r = await accion().catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
      setSeguro(false);
      router.refresh();
    });
  return (
    <div className="space-y-2">
      {seguro && confirma ? (
        <div className="space-y-2 rounded-xl border border-brand p-3">
          <p className="max-w-prose text-sm">{confirma}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pendiente} onClick={ir} className={boton('principal')}>{pendiente ? 'Un momento…' : 'Sí, adelante'}</button>
            <button type="button" disabled={pendiente} onClick={() => setSeguro(false)} className={boton('borde')}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={pendiente} onClick={() => (confirma ? setSeguro(true) : ir())} className={boton(tipo)}>{pendiente ? 'Un momento…' : children}</button>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>{msg.text}</p>}
    </div>
  );
}
