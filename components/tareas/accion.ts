'use client';

// Tareas · toda acción responde igual: se apaga lo pulsado, se dice qué ha pasado y la pantalla se pone al día (ESPECIFICACION-TAREAS §6).
import { useCallback, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { RespuestaTarea } from './tipos';

export { AvisoAccion } from './accion-aviso';
export type AvisoTarea = { ok: boolean; texto: string } | null;
export type Rechazo = Extract<RespuestaTarea, { ok: false }> | null;
const LENTO_MS = 8000;
export const SIN_RESPUESTA = 'No sabemos si se guardó. Mira la tarea antes de repetirlo.';

/** `fn` arranca dentro de la transición: ahí se puede adelantar el cambio con useOptimistic. */
export function useAccionTarea() {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const [lento, setLento] = useState(false);
  const [aviso, setAviso] = useState<AvisoTarea>(null);
  useEffect(() => {
    if (!pendiente) return;
    const t = setTimeout(() => setLento(true), LENTO_MS);
    return () => {
      clearTimeout(t);
      setLento(false);
    };
  }, [pendiente]);
  const enviar = useCallback((fn: () => Promise<RespuestaTarea>, alBien?: () => void, alMal?: (r: Rechazo) => void) => {
    setAviso(null);
    empezar(async () => {
      const r = await (async () => fn())().catch(() => null);
      if (r?.ok) {
        setAviso({ ok: true, texto: r.message });
        alBien?.();
      } else {
        setAviso({ ok: false, texto: r ? r.error : SIN_RESPUESTA });
        alMal?.(r ?? null);
      }
      router.refresh();
    });
  }, [router]);
  return { pendiente, lento, aviso, setAviso, enviar };
}
