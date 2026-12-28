'use client';

// SEO v2 · lo que Brain ha visto al comprobar una tarea recién hecha: espera el resultado y ofrece qué hacer con él.
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { boton } from '@/components/ui/piezas';
import { acceptTaskAction, answerTaskAction, recheckTaskAction } from '@/lib/seo/tareas-actions';

const CADA_MS = 4000;
const TOPE_MS = 180_000;

/** Alguien está escribiendo una respuesta: refrescar podría cambiar la tarjeta y perder el texto. */
const escribiendo = () => Boolean(document.activeElement?.matches('input, textarea, select')) || [...document.querySelectorAll('main textarea')].some((x) => (x as HTMLTextAreaElement).value.trim());

/** Pide la pantalla otra vez cada pocos segundos hasta que llega el resultado. Con la pestaña oculta o a medio escribir, no. `enfocar`: recoge el foco del botón que acaba de desaparecer. */
export function Comprobando({ texto = 'Suele tardar menos de un minuto.', enfocar }: { texto?: string; enfocar?: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (enfocar && (!document.activeElement || document.activeElement === document.body)) ref.current?.focus({ preventScroll: true });
  }, [enfocar]);
  const [largo, setLargo] = useState(false);
  useEffect(() => {
    const desde = Date.now();
    const id = setInterval(() => {
      if (Date.now() - desde > TOPE_MS) {
        clearInterval(id);
        setLargo(true);
      } else if (!document.hidden && !escribiendo()) router.refresh();
    }, CADA_MS);
    return () => clearInterval(id);
  }, [router]);
  return <p ref={ref} tabIndex={-1} role="status" className="text-sm text-info outline-none">{largo ? 'Está tardando más de lo normal. Brain sigue: vuelve en un rato.' : texto}</p>;
}

/** Tras una comprobación: volver a mirar o darla por buena con un motivo. */
export function TrasComprobar({ taskId, status, aceptar, repetir, quedarse }: { taskId: string; status: string; aceptar: boolean; /** Volver a mirar puede cambiar el resultado. */ repetir: boolean; quedarse: string }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [nota, setNota] = useState('');
  const [mirando, setMirando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  const ir = (accion: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>, luego?: () => void) =>
    start(async () => {
      const r = await accion().catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setError(r.ok ? null : r.error);
      if (r.ok) {
        luego?.();
        // Sin esto, al salir de «Por hacer» la lista pasaría a la siguiente tarea.
        router.replace(quedarse);
        router.refresh();
      }
    });
  // Por hacer: se marca hecha otra vez, sin volver a pedir el tiempo. Hecha sin poder leerse: solo se mira de nuevo.
  const otraVez = () => ir(() => (status === 'hecha' ? recheckTaskAction(taskId) : answerTaskAction(taskId, { kind: 'hecha' })), () => setMirando(true));
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    ir(() => acceptTaskAction(taskId, nota));
  };
  if (mirando) return <Comprobando texto="Comprobando otra vez…" />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {repetir && <button type="button" disabled={pendiente} onClick={otraVez} className={boton('principal')}>{pendiente ? 'Un momento…' : status === 'hecha' ? 'Comprobar otra vez' : 'Ya está: comprobar otra vez'}</button>}
        {aceptar && <button type="button" disabled={pendiente} aria-expanded={abierto} onClick={() => setAbierto(!abierto)} className={boton('borde')}>Está bien así</button>}
      </div>
      {abierto && (
        <form onSubmit={onSubmit} className="space-y-3 border-t pt-3">
          <label className="block text-sm font-medium">
            ¿Por qué está bien así?
            <textarea required minLength={3} maxLength={1000} rows={2} value={nota} onChange={(e) => setNota(e.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring" />
          </label>
          <button type="submit" disabled={pendiente} className={boton('principal')}>Darla por buena</button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
