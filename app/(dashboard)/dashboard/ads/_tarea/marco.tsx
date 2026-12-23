// Google Ads v2 · marco de «Qué hacer»: la lista numerada a la izquierda y la tarea abierta a la derecha. Lo comparten la ficha
// de la tarea y «Qué hacer» de una cuenta. Presentación pura.
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Tarea } from '@/lib/ads/tareas-v2';
import { TareaVista } from '../_ui/tarea';
import { Titulo } from '../_ui/v2';

const enlace = 'inline-flex min-h-11 items-center rounded-lg px-3.5 text-sm font-semibold hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring';

export function CabeceraQueHacer({ contexto, base, hacer, espera, hecho }: { contexto: ReactNode; /** Pantalla donde están las tres partes. */ base: string; hacer: number; espera: number; /** null: no se ha podido contar. */ hecho?: number | null }) {
  return (
    <Titulo
      contexto={contexto}
      acciones={
        <nav aria-label="Partes de Qué hacer" className="flex flex-wrap gap-1 rounded-xl border bg-card p-1">
          <Link href={base} className={enlace}>Por hacer · {hacer}</Link>
          <Link href={`${base}#esperando`} className={enlace}>Esperando · {espera}</Link>
          {hecho !== undefined && <Link href={`${base}#hecho`} className={enlace}>Hecho y su resultado{hecho === null ? '' : ` · ${hecho}`}</Link>}
        </nav>
      }
    >
      Qué hacer
    </Titulo>
  );
}

export function ListaYPanel({ hacer, duda, activa, children, sinAmbito, enCuenta }: { enCuenta?: string; hacer: Tarea[]; duda: Tarea[]; activa: string | null; children: ReactNode; sinAmbito?: boolean }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <nav aria-label="Tareas" className="order-2 space-y-2.5 lg:order-1">
        {hacer.length ? hacer.map((t, i) => <TareaVista key={t.id} t={t} modo="lista" numero={i + 1} activa={t.id === activa} sinAmbito={sinAmbito} enCuenta={enCuenta} />) : <p className="text-sm text-muted-foreground">Nada por hacer.</p>}
        {duda.length > 0 && (
          <>
            <h2 className="pt-2 text-sm font-semibold text-muted-foreground">En duda</h2>
            {duda.map((t) => <TareaVista key={t.id} t={t} modo="lista" activa={t.id === activa} sinAmbito={sinAmbito} enCuenta={enCuenta} />)}
          </>
        )}
      </nav>
      <div className="order-1 min-w-0 lg:order-2">{children}</div>
    </div>
  );
}
