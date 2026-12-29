'use client';

// Tareas · filtros en la dirección: se comparten y «atrás» funciona. Cambiar uno vuelve a la primera página y cierra la ficha.
import { useOptimistic, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { boton } from '@/components/ui/piezas';

type Campo = { param: string; etiqueta: string; valor: string; opciones: { valor: string; texto: string }[] };

export function Filtros({ campos, buscar, limpiar }: { campos: Campo[]; buscar?: { param: string; etiqueta: string; valor: string }; limpiar?: string }) {
  const router = useRouter();
  const ruta = usePathname();
  const actuales = useSearchParams();
  const [pendiente, empezar] = useTransition();
  const [elegidos, elegirYa] = useOptimistic<Record<string, string>, Record<string, string>>({}, (s, c) => ({ ...s, ...c }));
  const direccion = (cambios: Record<string, string>) => {
    const p = new URLSearchParams(actuales.toString());
    for (const [k, v] of Object.entries(cambios)) if (v) p.set(k, v); else p.delete(k);
    p.delete('pagina');
    p.delete('tarea');
    p.delete('terminar');
    const q = p.toString();
    return q ? `${ruta}?${q}` : ruta;
  };
  // `elegidos` conserva lo que se acaba de cambiar y aún no está en la dirección.
  const ir = (cambio: Record<string, string>) =>
    empezar(() => {
      elegirYa(cambio);
      router.replace(direccion({ ...elegidos, ...cambio }), { scroll: false });
    });
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (buscar) ir({ [buscar.param]: String(new FormData(e.currentTarget).get(buscar.param) ?? '').trim() });
  };
  const hay = campos.some((c) => c.valor && c.valor !== c.opciones[0]?.valor) || Boolean(buscar?.valor);
  const campo = 'min-h-11 min-w-0 rounded-lg border border-input bg-background px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-ring';
  return (
    <div aria-busy={pendiente} className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {campos.map((c) => (
        <label key={c.param} className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          {c.etiqueta}
          <select value={elegidos[c.param] ?? c.valor} onChange={(e) => ir({ [c.param]: e.target.value })} className={campo}>
            {c.opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
          </select>
        </label>
      ))}
      {buscar && (
        <form role="search" onSubmit={onSubmit} className="flex min-w-0 flex-wrap items-center gap-2">
          <label className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            {buscar.etiqueta}
            <input key={buscar.valor} type="search" name={buscar.param} defaultValue={buscar.valor} maxLength={200} className={campo} />
          </label>
          <button type="submit" className={boton()}>Buscar</button>
        </form>
      )}
      {hay && <Link href={limpiar ?? direccion(Object.fromEntries([...campos.map((c) => c.param), ...(buscar ? [buscar.param] : [])].map((k) => [k, ''])))} replace scroll={false} className={boton('borde')}>Quitar filtros</Link>}
    </div>
  );
}
