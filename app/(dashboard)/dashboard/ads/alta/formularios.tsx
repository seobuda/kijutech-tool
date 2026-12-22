'use client';

// Google Ads v2 · los pasos del alta que se guardan aquí: cliente, tipo de cuenta y seguirla. Nada escribe en Google Ads.
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { cn } from '@/lib/utils';
import { linkAdsAccountAction, setAdsAccountTrackedAction } from '@/lib/ads/actions';
import { setAdsAccountTypeAction } from '@/lib/ads/alta-cuenta-actions';
import { boton } from '../_ui/v2';

type R = { ok: true } | { ok: false; error: string };
function useGuardar() {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const guardar = (accion: () => Promise<R>) =>
    start(async () => {
      try {
        const r = await accion();
        setError(r.ok ? null : r.error);
      } catch {
        setError('No se pudo guardar. Recarga la página y prueba otra vez.');
      }
      router.refresh();
    });
  return { pendiente, guardar, aviso: error && <p role="alert" className="text-sm text-destructive">{error}</p> };
}

export function ElegirCliente({ accountId, clientes, actual, propuesto }: { accountId: string; clientes: { id: string; name: string }[]; actual: string | null; propuesto: { id: string; motivo: string } | null }) {
  const g = useGuardar();
  const [id, setId] = useState(actual ?? propuesto?.id ?? '');
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Cliente" className="min-h-11 min-w-56 rounded-lg border border-input bg-background px-3 text-sm" value={id} disabled={g.pendiente} onChange={(e) => setId(e.target.value)}>
          <option value="">Elige el cliente</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" className={boton('principal')} disabled={g.pendiente || !id || id === actual} onClick={() => g.guardar(() => linkAdsAccountAction(accountId, id))}>Guardar y seguir</button>
      </div>
      {!actual && propuesto && <p className="text-sm text-muted-foreground">Propuesta de Brain: {propuesto.motivo}. Compruébala antes de guardar.</p>}
      {g.aviso}
    </div>
  );
}

const TIPOS = [
  { valor: 'contactos', titulo: 'Que le contacten', texto: 'Formularios y llamadas. Verás «leads».' },
  { valor: 'tienda', titulo: 'Vender en su tienda online', texto: 'Pedidos. Verás «ventas» e ingresos.' }
] as const;
export function ElegirTipo({ accountId, actual }: { accountId: string; actual: 'contactos' | 'tienda' | null }) {
  const g = useGuardar();
  // Sin elegir, ninguna opción viene marcada: Brain no lo adivina.
  const [tipo, setTipo] = useState<string | null>(actual);
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Qué quiere conseguir" className="grid gap-2 sm:grid-cols-2">
        {TIPOS.map((t) => (
          <label key={t.valor} className={cn('flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm', tipo === t.valor ? 'border-brand' : 'border-input')}>
            <input type="radio" name={`tipo-${accountId}`} className="mt-1 accent-brand" checked={tipo === t.valor} disabled={g.pendiente} onChange={() => setTipo(t.valor)} />
            <span><b>{t.titulo}</b><span className="block text-muted-foreground">{t.texto}</span></span>
          </label>
        ))}
      </div>
      <button type="button" className={boton('principal')} disabled={g.pendiente || !tipo || tipo === actual} onClick={() => g.guardar(() => setAdsAccountTypeAction(accountId, tipo))}>Guardar y seguir</button>
      {g.aviso}
    </div>
  );
}

export function Seguir({ accountId }: { accountId: string }) {
  const g = useGuardar();
  return (
    <div className="space-y-2">
      <button type="button" className={boton('secundario')} disabled={g.pendiente} onClick={() => g.guardar(() => setAdsAccountTrackedAction(accountId, true))}>Empezar a descargar sus datos</button>
      {g.aviso}
    </div>
  );
}
