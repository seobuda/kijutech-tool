'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { boton } from '@/components/ui/piezas';

/** `que`: qué se copia, para quien no ve la dirección de al lado. */
export function Copiar({ texto, etiqueta = 'Copiar', que = 'la dirección' }: { texto: string; etiqueta?: string; que?: string }) {
  const [estado, setEstado] = useState<'nada' | 'bien' | 'mal'>('nada');
  useEffect(() => {
    if (estado === 'nada') return;
    const t = setTimeout(() => setEstado('nada'), 2500);
    return () => clearTimeout(t);
  }, [estado]);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setEstado('bien');
    } catch {
      setEstado('mal');
    }
  };
  const Icono = estado === 'bien' ? Check : Copy;
  return (
    <button type="button" onClick={copiar} className={boton('borde', 'relative shrink-0 px-3')}>
      <Icono className="size-4" aria-hidden />
      <span aria-live="polite">{estado === 'bien' ? 'Copiado' : estado === 'mal' ? 'No se pudo copiar' : etiqueta}</span>
      {estado === 'nada' && <span className="sr-only"> {que}</span>}
    </button>
  );
}
