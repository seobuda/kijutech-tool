'use client';

// SEO · «Que lo haga Brain» en la ficha de la tarea (30 dic 2026). Un botón; el detalle de cada cambio está en su pantalla de revisión.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { AvisoAccion, useAccionTarea } from '@/components/tareas/accion';
import { Avance } from '@/components/ui/avance';
import { boton } from '@/components/ui/piezas';
import type { EjecucionTarea } from '@/lib/seo/tareas/ejecucion';
import { pedirABrainAction } from '@/lib/seo/tareas-actions';

const VIVA = ['programada', 'preparando', 'aplicando', 'deshaciendo'];
const TITULO: Record<string, string> = { programada: 'Brain lo tiene programado', preparando: 'Brain lo está preparando', aplicando: 'Brain está en ello', deshaciendo: 'Brain lo está deshaciendo', lista: 'Listo para aprobar', pausada: 'Brain se ha parado', por_revisar: 'Brain ha terminado: revísalo' };

export function BrainTarea({ taskId, e, puede, abierta }: { taskId: string; e: EjecucionTarea; puede: boolean; abierta: boolean }) {
  const { pendiente, lento, aviso, enviar } = useAccionTarea();
  const router = useRouter();
  const u = e.ultima;
  const viva = Boolean(u && VIVA.includes(u.state));
  useEffect(() => {
    if (!viva) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, 8000);
    return () => clearInterval(t);
  }, [viva, router]);

  if (u && TITULO[u.state]) {
    const { total, hechos, omitidos, fallidos } = u.counts;
    const van = hechos + omitidos + fallidos;
    const nada = u.state === 'por_revisar' && hechos === 0;
    return (
      <section className="space-y-3 rounded-xl border border-brand p-4">
        <h3 role="status" className="text-base font-semibold">{!nada ? TITULO[u.state] : fallidos > 0 ? 'Brain no ha podido hacerlo' : 'Brain ha terminado sin cambios'}</h3>
        {viva && total > 1 && (
          <div className="space-y-1">
            <Avance hechos={van} total={total} />
            <p className="text-sm text-muted-foreground tabular-nums">{van} de {total}</p>
          </div>
        )}
        {nada && fallidos > 0 && <p className="text-sm tabular-nums">{fallidos === 1 ? 'Queda 1' : `Quedan ${fallidos}`} para hacer a mano.</p>}
        {u.state === 'por_revisar' && !nada && <p className="text-sm tabular-nums">{u.cambiado ? `Cambiado: ${u.cambiado}` : `${hechos} de ${total} ${total === 1 ? 'hecho' : 'hechos'}`}{fallidos > 0 && ` · ${fallidos} para hacer a mano`}</p>}
        {u.error && <p className="text-sm [overflow-wrap:anywhere]">{u.error}</p>}
        <Link href={`/dashboard/webs/trabajos/${u.id}`} className={boton(viva ? 'secundario' : 'principal')}>{u.state === 'por_revisar' && !nada ? 'Revisar' : u.state === 'lista' ? 'Ver los cambios' : 'Ver el detalle'}</Link>
      </section>
    );
  }
  const anterior = u && <Link href={`/dashboard/webs/trabajos/${u.id}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2">Lo que hizo Brain</Link>;
  if (!abierta) return anterior || null;
  if (e.tipo === 'brain') {
    return (
      <section className="space-y-3 rounded-xl border border-brand p-4">
        <h3 className="text-base font-semibold">Esto lo puede hacer Brain</h3>
        <p className="text-sm">{e.borrador ? 'Te enseña la página antes de crearla. Queda en borrador: la publicas tú.' : e.antes ? 'Te enseña los cambios antes de publicarlos.' : 'Lo hace, lo comprueba y te lo deja para revisar. Se puede deshacer.'}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {puede ? <button type="button" disabled={pendiente} onClick={() => enviar(() => pedirABrainAction(taskId))} className={boton('principal')}>{pendiente ? 'Un momento…' : e.paginas > 1 ? `Que lo haga Brain · ${e.paginas} ${e.cosa}` : 'Que lo haga Brain'}</button> : <p className="text-sm text-muted-foreground">Lo encarga el responsable de SEO.</p>}
          {anterior}
        </div>
        <AvisoAccion aviso={aviso} lento={lento} />
      </section>
    );
  }
  if (e.tipo === 'no' && e.motivo) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/40 p-4">
        <p className="text-sm">{e.motivo}</p>
        {e.href && puede && <Link href={e.href} className={boton()}>{e.enlace ?? 'Conectar la web'}</Link>}
        {anterior}
      </section>
    );
  }
  return anterior || null;
}
