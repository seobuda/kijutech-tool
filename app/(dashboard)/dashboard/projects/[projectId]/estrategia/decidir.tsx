'use client';

// Estrategia SEO · lo que decide un administrador: proponer, aprobar, pedir cambios, rechazar, cancelar y cambiar una apuesta.
// Ocultar el botón no es la barrera: cada acción comprueba el permiso en el servidor.
import { useState } from 'react';
import { boton } from '@/components/ui/piezas';
import { approvePendingAction, approveStrategyAction, cancelCycleAction, proposeStrategyAction, rejectStrategyAction, requestChangesAction } from '@/lib/seo/estrategia-actions';
import { decideChangeAction } from '@/lib/seo/estrategia/seguimiento-actions';
import type { Falta, StrategyBet } from '@/lib/seo/estrategia/contrato';
import { CAMPO, Etiqueta, Mensaje, useAccion } from './accion';
import { FALTA, enumera } from './vista';

export function Proponer({ projectId, texto = 'Proponer estrategia', tipo = 'principal' }: { projectId: string; texto?: string; tipo?: 'principal' | 'borde' }) {
  const { pendiente, msg, ir } = useAccion();
  return (
    <div className="space-y-2">
      <button type="button" disabled={pendiente} onClick={() => ir(() => proposeStrategyAction(projectId), undefined, true)} className={boton(tipo)}>{pendiente ? 'Preparando la propuesta…' : texto}</button>
      <Mensaje msg={msg} projectId={projectId} />
    </div>
  );
}

type Modo = 'aprobar' | 'cambios' | 'rechazar';
const PANEL = 'space-y-3 border-t border-brand pt-4';

/** Pedir cambios: Brain sabe quitar apuestas y temas. Lo demás se deja escrito en una nota y no cambia la propuesta. */
function PedirCambios({ projectId, proposalId, version, bets, volver, rechazar }: { projectId: string; proposalId: string; version: string; bets: StrategyBet[]; volver: () => void; rechazar: () => void }) {
  const { pendiente, msg, ir } = useAccion();
  const [quita, setQuita] = useState<string[]>([]);
  const [temas, setTemas] = useState<string[]>([]);
  const [nota, setNota] = useState('');
  const pon = (xs: string[], k: string) => (xs.includes(k) ? xs.filter((x) => x !== k) : [...xs, k]);
  const nada = !quita.length && !temas.length;
  const casilla = (id: string, texto: string, marcada: boolean, cambia: () => void, fija?: boolean) => <label key={id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5 shrink-0" checked={marcada} disabled={fija} onChange={cambia} /><span className="[overflow-wrap:anywhere]">{texto}</span></label>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); ir(() => requestChangesAction(projectId, proposalId, { bets: quita, topics: temas, note: nota.trim() || null }, version), volver, true, () => { setQuita([]); setTemas([]); }); }} className={PANEL}>
      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">Qué quitamos</legend>
        {bets.map((b) => (
          <div key={b.key}>
            {casilla(b.key, b.title, quita.includes(b.key), () => { setQuita((xs) => pon(xs, b.key)); setTemas((xs) => xs.filter((k) => !b.topics.some((t) => t.key === k))); })}
            {b.topics.length > 1 && !quita.includes(b.key) && <details className="pl-7 text-sm"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold focus-visible:outline-2 focus-visible:outline-ring">Solo algún tema</summary>{b.topics.map((t) => casilla(t.key, t.title, temas.includes(t.key), () => setTemas((xs) => pon(xs, t.key))))}</details>}
          </div>
        ))}
      </fieldset>
      <Etiqueta texto="Nota" opcional><textarea rows={2} maxLength={1500} value={nota} onChange={(e) => setNota(e.target.value)} className={CAMPO} /></Etiqueta>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pendiente || (nada && nota.trim().length < 5)} className={boton('principal')}>{pendiente ? 'Un momento…' : nada ? 'Guardar la nota' : 'Quitar y rehacer'}</button>
        <button type="button" disabled={pendiente} onClick={volver} className={boton('borde')}>Volver</button>
      </div>
      <Mensaje msg={msg} projectId={projectId} />
      {msg?.neutro && <p className="flex flex-wrap items-center gap-2 text-sm">¿Quieres otra distinta?<button type="button" onClick={rechazar} className={boton('borde')}>Rechaza y pide otra</button></p>}
    </form>
  );
}

/** `version`: la que se tiene delante. Si alguien la ha cambiado, el servidor no decide y aquí se recarga. */
export function Decidir({ projectId, proposalId, version, bets, falta, espera }: { projectId: string; proposalId: string; version: string; bets: StrategyBet[]; falta: Falta[]; espera: boolean }) {
  const { pendiente, msg, setMsg, ir } = useAccion();
  const [modo, setModo] = useState<Modo | null>(null);
  const [motivo, setMotivo] = useState('');
  const abre = (m: Modo) => { setModo(m); setMsg(null); };
  const cierra = () => { setModo(null); setMotivo(''); };
  const donde = [...new Map(falta.map((f) => [FALTA[f].href(projectId), FALTA[f].donde]))];
  return (
    <div className="space-y-3">
      {!modo && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={falta.length > 0 || pendiente} aria-describedby={falta.length ? 'falta-aprobar' : undefined} onClick={() => abre('aprobar')} className={boton('principal')}>Aprobar</button>
          <button type="button" disabled={pendiente} onClick={() => abre('cambios')} className={boton()}>Pedir cambios</button>
          <button type="button" disabled={pendiente} onClick={() => abre('rechazar')} className={boton('borde')}>Rechazar</button>
        </div>
      )}
      {falta.length > 0 && !modo && <p id="falta-aprobar" className="flex flex-wrap items-center gap-x-3 text-sm"><strong>Para aprobar {falta.length > 1 || falta[0] === 'horas' ? 'faltan' : 'falta'} {enumera(falta.map((f) => FALTA[f].text))}.</strong>{donde.map(([href, texto]) => <a key={href} href={href} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2">{texto}</a>)}</p>}
      {modo === 'aprobar' && (
        <div className={PANEL}>
          <p className="max-w-prose text-sm">{espera ? 'Empieza al acabar la estrategia actual.' : 'Se aprueban todos sus trabajos.'} Cada encargo sale solo, dos semanas antes de su fecha.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" autoFocus disabled={pendiente} onClick={() => ir(() => approveStrategyAction(projectId, proposalId, version), cierra, true, cierra)} className={boton('principal')}>{pendiente ? 'Aprobando…' : 'Sí, aprobar'}</button>
            <button type="button" disabled={pendiente} onClick={cierra} className={boton('borde')}>Volver</button>
          </div>
        </div>
      )}
      {modo === 'cambios' && <PedirCambios projectId={projectId} proposalId={proposalId} version={version} bets={bets} volver={cierra} rechazar={() => abre('rechazar')} />}
      {modo === 'rechazar' && (
        <form onSubmit={(e) => { e.preventDefault(); ir(() => rejectStrategyAction(projectId, proposalId, motivo.trim()), cierra, true); }} className={PANEL}>
          <Etiqueta texto="Por qué la rechazas"><textarea autoFocus required rows={3} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></Etiqueta>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pendiente || motivo.trim().length < 5} className={boton('principal')}>{pendiente ? 'Un momento…' : 'Rechazar'}</button>
            <button type="button" disabled={pendiente} onClick={() => setModo(null)} className={boton('borde')}>Volver</button>
          </div>
        </form>
      )}
      <Mensaje msg={msg} projectId={projectId} />
    </div>
  );
}

/** Estrategia antigua, sin propuesta: sus trabajos por aprobar se aprueban de una vez. */
export function AprobarPendiente({ projectId, cycleId, n }: { projectId: string; cycleId: string; n: number }) {
  const { pendiente, msg, ir } = useAccion();
  const [seguro, setSeguro] = useState(false);
  return (
    <div className="space-y-2">
      {seguro ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="w-full text-sm">{n === 1 ? 'Se aprueba 1 trabajo.' : `Se aprueban ${n} trabajos.`} Cada encargo sale solo, dos semanas antes de su fecha.</p>
          <button type="button" autoFocus disabled={pendiente} onClick={() => ir(() => approvePendingAction(projectId, cycleId), () => setSeguro(false), true)} className={boton('principal')}>{pendiente ? 'Aprobando…' : n === 1 ? 'Sí, aprobar 1 trabajo' : `Sí, aprobar ${n} trabajos`}</button>
          <button type="button" disabled={pendiente} onClick={() => setSeguro(false)} className={boton('borde')}>Volver</button>
        </div>
      ) : (
        <button type="button" onClick={() => setSeguro(true)} className={boton('principal')}>Aprobar lo pendiente</button>
      )}
      <Mensaje msg={msg} projectId={projectId} />
    </div>
  );
}

/** La aprobada que aún no ha empezado también se puede rechazar. */
export function RechazarAprobada({ projectId, proposalId }: { projectId: string; proposalId: string }) {
  const { pendiente, msg, ir } = useAccion();
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  if (!abierto) return <button type="button" onClick={() => setAbierto(true)} className={boton('borde')}>Rechazar</button>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); ir(() => rejectStrategyAction(projectId, proposalId, motivo.trim()), () => { setMotivo(''); setAbierto(false); }, true); }} className="space-y-3">
      <Etiqueta texto="Por qué la rechazas"><textarea autoFocus required rows={3} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></Etiqueta>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pendiente || motivo.trim().length < 5} className={boton('principal')}>{pendiente ? 'Un momento…' : 'Rechazar'}</button>
        <button type="button" disabled={pendiente} onClick={() => setAbierto(false)} className={boton('borde')}>Volver</button>
      </div>
      <Mensaje msg={msg} />
    </form>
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
        <div className="flex flex-wrap items-center gap-2 border-t border-brand pt-4">
          <p className="w-full max-w-prose text-sm">Cambia solo esta apuesta. Las demás siguen igual.</p>
          <button type="button" autoFocus disabled={pendiente} onClick={() => ir(() => decideChangeAction(projectId, proposalId, true, ''), () => setModo(null), true)} className={boton('principal')}>{pendiente ? 'Cambiando…' : 'Sí, aceptar el cambio'}</button>
          <button type="button" disabled={pendiente} onClick={() => setModo(null)} className={boton('borde')}>Volver</button>
        </div>
      )}
      {modo === 'seguir' && (
        <form onSubmit={(e) => { e.preventDefault(); ir(() => decideChangeAction(projectId, proposalId, false, motivo.trim()), () => { setModo(null); setMotivo(''); }, true); }} className={PANEL}>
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
    <form onSubmit={(e) => { e.preventDefault(); ir(() => cancelCycleAction(projectId, cycleId, motivo.trim()), () => setMotivo(''), true); }} className="space-y-3">
      <p className="max-w-prose">Se retira lo que no se ha encargado. Lo que ya está en marcha sigue.</p>
      <Etiqueta texto="Por qué se cancela"><input required maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></Etiqueta>
      <button type="submit" disabled={pendiente || motivo.trim().length < 5} className={boton('borde')}>{pendiente ? 'Cancelando…' : 'Cancelar la estrategia'}</button>
      <Mensaje msg={msg} />
    </form>
  );
}
