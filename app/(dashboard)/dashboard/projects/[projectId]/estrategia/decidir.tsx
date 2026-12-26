'use client';

// Estrategia SEO · lo que decide un administrador: proponer, aprobar, pedir cambios, rechazar, cancelar y cambiar una apuesta.
// Ocultar el botón no es la barrera: cada acción comprueba el permiso en el servidor.
import { useState } from 'react';
import { boton } from '@/components/ui/piezas';
import { approveStrategyAction, cancelCycleAction, proposeStrategyAction, rejectStrategyAction, requestChangesAction } from '@/lib/seo/estrategia-actions';
import { decideChangeAction } from '@/lib/seo/estrategia/seguimiento-actions';
import { CAMPO, Etiqueta, Mensaje, useAccion } from './accion';

export function Proponer({ projectId, texto = 'Proponer estrategia', tipo = 'principal' }: { projectId: string; texto?: string; tipo?: 'principal' | 'borde' }) {
  const { pendiente, msg, ir } = useAccion();
  return (
    <div className="space-y-2">
      <button type="button" disabled={pendiente} onClick={() => ir(() => proposeStrategyAction(projectId))} className={boton(tipo)}>{pendiente ? 'Preparando la propuesta…' : texto}</button>
      <Mensaje msg={msg} projectId={projectId} />
    </div>
  );
}

type Modo = 'aprobar' | 'cambios' | 'rechazar';
export function Decidir({ projectId, proposalId, sinObjetivo, espera }: { projectId: string; proposalId: string; sinObjetivo: boolean; espera: boolean }) {
  const { pendiente, msg, setMsg, ir } = useAccion();
  const [modo, setModo] = useState<Modo | null>(null);
  const [motivo, setMotivo] = useState('');
  const corto = motivo.trim().length < 5;
  const abre = (m: Modo) => { setModo(m); setMsg(null); };
  const cierra = () => { setModo(null); setMotivo(''); };
  return (
    <div className="space-y-3">
      {!modo && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={sinObjetivo || pendiente} aria-describedby={sinObjetivo ? 'falta-objetivo' : undefined} onClick={() => abre('aprobar')} className={boton('principal')}>Aprobar</button>
          <button type="button" disabled={pendiente} onClick={() => abre('cambios')} className={boton()}>Pedir cambios</button>
          <button type="button" disabled={pendiente} onClick={() => abre('rechazar')} className={boton('borde')}>Rechazar</button>
        </div>
      )}
      {sinObjetivo && !modo && <p id="falta-objetivo" className="text-sm text-muted-foreground">Para aprobar falta el <a href="#objetivo" className="font-semibold underline underline-offset-2">objetivo del cliente</a>.</p>}
      {modo === 'aprobar' && (
        <div className="space-y-3 rounded-xl border border-brand p-4">
          <p className="max-w-prose text-sm">{espera ? 'Empieza al acabar la estrategia actual.' : 'Se aprueban todos sus trabajos.'} Cada encargo sale solo, dos semanas antes de su fecha.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" autoFocus disabled={pendiente} onClick={() => ir(() => approveStrategyAction(projectId, proposalId), cierra)} className={boton('principal')}>{pendiente ? 'Aprobando…' : 'Sí, aprobar'}</button>
            <button type="button" disabled={pendiente} onClick={cierra} className={boton('borde')}>Volver</button>
          </div>
        </div>
      )}
      {(modo === 'cambios' || modo === 'rechazar') && (
        <form onSubmit={(e) => { e.preventDefault(); ir(() => (modo === 'cambios' ? requestChangesAction : rejectStrategyAction)(projectId, proposalId, motivo.trim()), cierra); }} className="space-y-3 rounded-xl border border-brand p-4">
          <Etiqueta texto={modo === 'cambios' ? 'Qué quieres cambiar' : 'Por qué la rechazas'}><textarea autoFocus required rows={3} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></Etiqueta>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pendiente || corto} className={boton('principal')}>{pendiente ? 'Un momento…' : modo === 'cambios' ? 'Pedir cambios' : 'Rechazar'}</button>
            <button type="button" disabled={pendiente} onClick={() => setModo(null)} className={boton('borde')}>Volver</button>
          </div>
        </form>
      )}
      <Mensaje msg={msg} projectId={projectId} />
    </div>
  );
}

/** Cambio de una apuesta: «Aceptar», o «Seguir igual» con motivo. */
export function DecidirCambio({ projectId, proposalId }: { projectId: string; proposalId: string }) {
  const { pendiente, msg, ir } = useAccion();
  const [modo, setModo] = useState<'aceptar' | 'seguir' | null>(null);
  const [motivo, setMotivo] = useState('');
  return (
    <div className="space-y-3">
      {!modo && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setModo('aceptar')} className={boton('principal')}>Aceptar el cambio</button>
          <button type="button" onClick={() => setModo('seguir')} className={boton()}>Seguir igual</button>
        </div>
      )}
      {modo === 'aceptar' && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand p-4">
          <p className="w-full max-w-prose text-sm">Cambia solo esta apuesta. Las demás siguen igual.</p>
          <button type="button" autoFocus disabled={pendiente} onClick={() => ir(() => decideChangeAction(projectId, proposalId, true, ''), () => setModo(null))} className={boton('principal')}>{pendiente ? 'Cambiando…' : 'Sí, cambiar'}</button>
          <button type="button" disabled={pendiente} onClick={() => setModo(null)} className={boton('borde')}>Volver</button>
        </div>
      )}
      {modo === 'seguir' && (
        <form onSubmit={(e) => { e.preventDefault(); ir(() => decideChangeAction(projectId, proposalId, false, motivo.trim()), () => { setModo(null); setMotivo(''); }); }} className="space-y-3 rounded-xl border border-brand p-4">
          <Etiqueta texto="Por qué seguimos igual"><textarea autoFocus required rows={2} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></Etiqueta>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pendiente || motivo.trim().length < 5} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Seguir igual'}</button>
            <button type="button" disabled={pendiente} onClick={() => setModo(null)} className={boton('borde')}>Volver</button>
          </div>
        </form>
      )}
      <Mensaje msg={msg} />
    </div>
  );
}

export function Cancelar({ projectId, cycleId }: { projectId: string; cycleId: string }) {
  const { pendiente, msg, ir } = useAccion();
  const [motivo, setMotivo] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); ir(() => cancelCycleAction(projectId, cycleId, motivo.trim()), () => setMotivo('')); }} className="space-y-3">
      <p className="max-w-prose">Se retira lo que no se ha encargado. Lo que ya está en marcha sigue.</p>
      <Etiqueta texto="Por qué se cancela"><input required maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></Etiqueta>
      <button type="submit" disabled={pendiente || motivo.trim().length < 5} className={boton('borde')}>{pendiente ? 'Cancelando…' : 'Cancelar la estrategia'}</button>
      <Mensaje msg={msg} />
    </form>
  );
}
