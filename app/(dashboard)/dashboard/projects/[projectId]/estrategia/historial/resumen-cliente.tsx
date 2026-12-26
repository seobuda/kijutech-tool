'use client';

// Estrategia SEO · resumen para el cliente (26 dic 2026). Prepara un texto que la persona revisa, copia y envía. No envía nada.
// Lo usan el Historial y la estrategia activa: <ResumenCliente projectId={…} />.
import { useId, useState, useTransition } from 'react';
import { boton } from '@/components/ui/piezas';
import { clientSummaryAction } from '@/lib/seo/estrategia/historial-actions';

export function ResumenCliente({ projectId }: { projectId: string }) {
  const id = useId();
  const [texto, setTexto] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendiente, start] = useTransition();
  const preparar = () =>
    start(async () => {
      const r = await clientSummaryAction(projectId).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setMsg(r.ok ? null : { ok: false, text: r.error });
      if (r.ok) setTexto(r.text);
    });
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto ?? '');
      setMsg({ ok: true, text: 'Copiado. Revísalo antes de enviarlo.' });
    } catch {
      setMsg({ ok: false, text: 'El navegador no deja copiar: selecciona el texto y cópialo a mano.' });
    }
  };
  return (
    <div className="w-full space-y-3">
      {texto == null ? (
        <button type="button" disabled={pendiente} onClick={preparar} className={boton('borde')}>{pendiente ? 'Un momento…' : 'Preparar resumen'}</button>
      ) : (
        <>
          <label htmlFor={id} className="block text-sm font-semibold">Texto para el cliente</label>
          <textarea id={id} value={texto} onChange={(e) => setTexto(e.target.value)} rows={14} className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring" />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copiar()} className={boton('principal')}>Copiar texto</button>
            <button type="button" onClick={() => { setTexto(null); setMsg(null); }} className={boton('borde')}>Cerrar</button>
          </div>
        </>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>{msg.text}</p>}
    </div>
  );
}
