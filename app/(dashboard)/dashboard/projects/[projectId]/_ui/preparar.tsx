'use client';

// Lo que Brain prepara para copiar (31 dic 2026): pide, espera y enseña. Si se sale de la pantalla, al volver sigue ahí.
import { useEffect, useState, useTransition } from 'react';
import { boton } from '@/components/ui/piezas';
import { estadoPreparadoAction } from '@/lib/seo/prepara/actions';
import { diaMes, type Estado } from '@/lib/seo/prepara/rules';

const SIN_CONEXION = 'No se pudo conectar. Prueba otra vez.';
export function usePreparar(projectId: string, inicial: Estado | null) {
  const [estado, setEstado] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [enviando, start] = useTransition();
  const espera = estado?.estado === 'en_curso' ? estado.id : null;
  useEffect(() => {
    if (!espera) return;
    let vivo = true;
    let fallos = 0;
    const t = setInterval(async () => {
      const r = await estadoPreparadoAction(projectId, espera).catch(() => null);
      if (!vivo) return;
      // Un corte suelto no corta la espera.
      if (!r) return void (++fallos > 5 && (setError(SIN_CONEXION), setEstado(null)));
      fallos = 0;
      if (!r.ok) return void (setError(r.error), setEstado(null));
      if (r.estado.estado === 'hecho') setEstado(r.estado);
    }, 3000);
    return () => { vivo = false; clearInterval(t); };
  }, [espera, projectId]);
  const pedir = (fn: () => Promise<{ ok: true; id: string } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn().catch(() => ({ ok: false as const, error: SIN_CONEXION }));
      if (r.ok) setEstado({ id: r.id, estado: 'en_curso', el: new Date().toISOString(), resultado: null });
      else setError(r.error);
    });
  const resultado = estado?.resultado ?? null;
  // Lo que ya estaba al entrar lleva su fecha: puede ser de hace semanas.
  const previo = inicial && estado?.id === inicial.id && inicial.estado === 'hecho' ? inicial.el : null;
  return { pedir, id: estado?.id ?? '', previo, ocupado: enviando || espera !== null, resultado: resultado?.ok ? resultado : null, error: error ?? (resultado && !resultado.ok ? resultado.error : null) };
}

/** Debajo del botón: que está en ello, o por qué no ha salido. */
export function Marcha({ ocupado, error }: { ocupado: boolean; error: string | null }) {
  return (
    <>
      <p role="status" className={ocupado ? 'text-sm text-muted-foreground' : 'sr-only'}>{ocupado ? 'Brain está escribiendo. Tarda uno o dos minutos.' : ''}</p>
      {error && !ocupado && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </>
  );
}

export const Fecha = ({ el }: { el: string | null }) => (el ? <p className="text-sm text-muted-foreground">Preparado el {diaMes(el)}</p> : null);

export function Copiar({ texto, children }: { texto: string; children: string }) {
  const [estado, setEstado] = useState<'' | 'ok' | 'mal'>('');
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setEstado('ok');
    } catch {
      setEstado('mal');
    }
    setTimeout(() => setEstado(''), 3000);
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={copiar} className={boton()}>{estado === 'ok' ? 'Copiado' : children}</button>
      <span role="status" className="text-sm text-muted-foreground">{estado === 'mal' ? 'No se pudo copiar: selecciona el texto.' : ''}</span>
    </span>
  );
}
