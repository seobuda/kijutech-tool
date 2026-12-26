'use client';

// Estrategia SEO · formularios que llaman al servidor sin perder lo escrito si falla (26 dic 2026).
import { useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export type Res = { ok: true; message?: string } | { ok: false; error: string };
export const CAMPO = 'block min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring sm:text-sm';

export function useAccion() {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** `despues` solo corre si ha ido bien: ahí, y solo ahí, se vacía el formulario. */
  const ir = (fn: () => Promise<Res>, despues?: () => void) =>
    start(async () => {
      const r = await fn().catch(() => ({ ok: false as const, error: 'No se pudo conectar. Lo escrito sigue aquí: prueba otra vez.' }));
      setMsg(r.ok ? { ok: true, text: r.message ?? 'Guardado.' } : { ok: false, text: r.error });
      if (r.ok) {
        despues?.();
        router.refresh();
      }
    });
  return { pendiente, msg, setMsg, ir };
}

/** Resultado junto al botón. Si falta el cliente del proyecto, lleva a donde se pone. */
export function Mensaje({ msg, projectId }: { msg: { ok: boolean; text: string } | null; projectId?: string }) {
  if (!msg) return null;
  const falta = !msg.ok && projectId && /cliente asignado|asigna\w* .*cliente|sin cliente/i.test(msg.text);
  return (
    <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>
      {msg.text}
      {falta && <> <Link href={`/dashboard/projects/${projectId}/edit`} className="font-semibold underline underline-offset-2">Editar proyecto</Link></>}
    </p>
  );
}

export const Etiqueta = ({ texto, opcional, children, className }: { texto: string; opcional?: boolean; children: ReactNode; className?: string }) => (
  <label className={`block space-y-1 text-sm font-medium ${className ?? ''}`}>
    <span>{texto}{opcional && <span className="font-normal text-muted-foreground"> (opcional)</span>}</span>
    {children}
  </label>
);
