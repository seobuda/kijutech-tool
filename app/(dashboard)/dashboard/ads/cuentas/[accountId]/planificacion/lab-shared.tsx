'use client';

// ADS-17-LABUI · piezas comunes del laboratorio en Planificación → Resultados (experimentos manuales y rentabilidad por
// servicio). Carga perezosa: nada se pide al servidor hasta abrir el plegado. Las acciones de `lib/ads/lab/actions.ts`
// comprueban el permiso en el servidor y separan por tenant y cliente; aquí solo se pinta lo que devuelven.
import { useState, useTransition } from 'react';
import type { ReactNode } from 'react';
import { day } from '@/lib/ads/format';
import { getAdsLabViewAction } from '@/lib/ads/lab/actions';
import type { LabView } from '@/lib/ads/lab';

export type LabMsg = { ok: boolean; text: string } | null;
export type LabOk = { ok: true; message?: string };
export type LabFail = { ok: false; error: string };

export const LAB_SELECT = 'h-8 rounded-md border bg-background px-2 text-sm';
export const LAB_TEXTAREA = 'min-h-16 w-full rounded-md border bg-background p-2 text-sm';

const ISO_DAY = /\b(\d{4}-\d{2}-\d{2})\b/g;

/** Los textos del laboratorio traen fechas AAAA-MM-DD; en pantalla van como «21 dic». */
export function labDates(text: string | null | undefined): string {
  return (text ?? '').replace(ISO_DAY, (_, d: string) => day(d));
}

/** Etiqueta de campo con «*» si es obligatorio (Regla de UX mínima). */
export function LabField({ label, required, children, className }: { label: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-xs ${className ?? ''}`}>
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      {children}
    </label>
  );
}

/** Ejecuta una acción con su mensaje; devuelve el resultado para que quien llama actualice su estado. */
export function useLabRun() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<LabMsg>(null);
  const run = <R extends LabOk>(fn: () => Promise<R | LabFail>, onOk?: (r: R) => void, okText?: string) =>
    start(async () => {
      try {
        const r = await fn();
        if (r.ok === true) {
          const ok = r as R;
          setMsg({ ok: true, text: ok.message || okText || 'Hecho.' });
          onOk?.(ok);
        } else setMsg({ ok: false, text: (r as LabFail).error });
      } catch {
        setMsg({ ok: false, text: 'No se pudo completar. Vuelve a intentarlo.' });
      }
    });
  return { pending, msg, setMsg, run };
}

/** Vista del laboratorio de una cuenta, cargada al abrir el plegado (o la que se pasa, en pruebas). */
export function useLabView(accountId: string, initial: LabView | null) {
  const [view, setView] = useState<LabView | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const load = () =>
    start(async () => {
      try {
        const r = await getAdsLabViewAction(accountId);
        if (r.ok) {
          setView(r.view);
          setError(null);
        } else setError(r.error);
      } catch {
        setError('No se pudo cargar. Vuelve a intentarlo.');
      }
    });
  const onToggle = (open: boolean) => {
    if (open && !view && !loading) load();
  };
  return { view, setView, error, loading, load, onToggle };
}
