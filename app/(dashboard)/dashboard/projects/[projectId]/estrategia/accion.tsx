'use client';

// Estrategia SEO · formularios que llaman al servidor sin perder lo escrito si falla (26 dic 2026).
import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Falta } from '@/lib/seo/estrategia/contrato';
import { FALTA } from './vista';

export type Res = { ok: true; message?: string; aplicado?: boolean; /** Lo que no ha salido del todo, en tono de aviso. */ aviso?: string } | { ok: false; error: string; falta?: Falta };
export const CAMPO = 'block min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring sm:text-sm';

/** `neutro`: ha ido bien, pero no ha cambiado nada. */
type Msg = { ok: boolean; text: string; falta?: Falta; neutro?: boolean; aviso?: string };
const Decir = createContext<((m: Msg) => void) | null>(null);
const Dicho = createContext<Msg | null>(null);

/** Guarda el resultado por encima de la propuesta: al aprobar o rechazar, su bloque desaparece y el mensaje no puede irse con él. */
export function ConResultado({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<Msg | null>(null);
  return <Decir value={setMsg}><Dicho value={msg}>{children}</Dicho></Decir>;
}
export function Resultado({ projectId }: { projectId: string }) {
  const msg = useContext(Dicho);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (msg) ref.current?.focus(); }, [msg]);
  return <div ref={ref} tabIndex={-1} className={msg ? 'scroll-mt-20 rounded-xl border bg-card px-4 py-3.5' : 'hidden'}><Mensaje msg={msg} projectId={projectId} /></div>;
}

export function useAccion() {
  const router = useRouter();
  const decir = useContext(Decir);
  const [pendiente, start] = useTransition();
  const [msg, setMsg] = useState<Msg | null>(null);
  /** `despues` solo corre si ha ido bien. `arriba`: el resultado se dice en la cabecera, porque este bloque va a desaparecer. `siFalla`: además, se recarga lo que se ve, por si lo ha cambiado otra persona. */
  const ir = (fn: () => Promise<Res>, despues?: () => void, arriba?: boolean, siFalla?: () => void) =>
    start(async () => {
      const r = await fn().catch(() => ({ ok: false as const, error: 'No se pudo conectar. Lo escrito sigue aquí: prueba otra vez.', falta: undefined }));
      const m: Msg = r.ok ? { ok: true, text: r.message ?? 'Guardado.', neutro: r.aplicado === false, aviso: r.aviso } : { ok: false, text: r.error, falta: r.falta };
      const sube = Boolean(arriba && decir && m.ok && !m.neutro);
      if (sube) decir!(m);
      setMsg(sube ? null : m);
      if (r.ok) {
        if (!m.neutro) despues?.();
        router.refresh();
      } else if (siFalla) {
        siFalla();
        router.refresh();
      }
    });
  return { pendiente, msg, setMsg, ir };
}

/** Resultado junto al botón. Si falta algo antes, lleva a donde se pone. */
export function Mensaje({ msg, projectId }: { msg: Msg | null; projectId?: string }) {
  if (!msg) return null;
  const falta = msg.falta && projectId ? FALTA[msg.falta] : null;
  const parrafo = (
    <p role={msg.ok ? 'status' : 'alert'} className={!msg.ok ? 'text-sm text-destructive' : msg.neutro ? 'text-sm' : 'text-sm text-success'}>
      {msg.text}
      {falta && <> <Link href={falta.href(projectId!)} className="font-semibold underline underline-offset-2">{falta.donde}</Link></>}
    </p>
  );
  return msg.aviso ? <div className="space-y-1">{parrafo}<p role="status" className="text-sm text-warning-strong">{msg.aviso}</p></div> : parrafo;
}

export const Etiqueta = ({ texto, opcional, children, className }: { texto: string; opcional?: boolean; children: ReactNode; className?: string }) => (
  <label className={`block space-y-1 text-sm font-medium ${className ?? ''}`}>
    <span>{texto}{opcional && <span className="font-normal text-muted-foreground"> (opcional)</span>}</span>
    {children}
  </label>
);
