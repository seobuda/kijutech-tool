'use client';

// SEO · respuestas a una tarea. Los formularios salen debajo del botón: nunca un diálogo del navegador.
import { useState, type FormEvent } from 'react';
import { boton } from '@/components/ui/piezas';
import { AvisoAccion, useAccionTarea } from '@/components/tareas/accion';
import { duracion, opcionesMinutos } from '@/components/tareas/formato';
import { answerTaskAction, assignTaskAction, pedirADireccionAction } from '@/lib/seo/tareas-actions';

type Abierto = 'hecha' | 'direccion' | 'atascado' | 'espera' | 'cliente' | 'no_problema' | null;
const PREGUNTA = {
  direccion: { label: '¿Qué necesitas que mire?', boton: 'Enviar' },
  atascado: { label: '¿En qué te has atascado?', boton: 'Pedir ayuda' },
  cliente: { label: '¿Qué esperas del cliente?', boton: 'Poner en espera' },
  no_problema: { label: '¿Por qué no es un problema?', boton: 'Guardar' }
};
const CAMPO = 'mt-1 rounded-lg border border-input bg-background px-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring';

export function Respuestas({ taskId, status, conEncargo, minutes, faltan, terminar, direccion }: { taskId: string; status: string; conEncargo: boolean; minutes: number; /** Puntos del checklist sin marcar. */ faltan: number; /** Abre directamente «Ya está hecha». */ terminar?: boolean; /** Quién dirige, si no es quien mira. */ direccion?: string | null }) {
  const { pendiente, lento, aviso, enviar: pedir } = useAccionTarea();
  const abierta = status === 'pendiente' || status === 'esperando';
  const [abierto, setAbierto] = useState<Abierto>(terminar ? 'hecha' : null);
  const [nota, setNota] = useState('');
  const [fecha, setFecha] = useState('');
  const [otro, setOtro] = useState('');
  const enviar = (answer: Parameters<typeof answerTaskAction>[1]) => pedir(() => answerTaskAction(taskId, answer), () => { setAbierto(null); setNota(''); });
  const hecha = (minutos?: number) => enviar({ kind: 'hecha', minutes: minutos, completar: faltan > 0 });
  const ver = (a: Abierto) => setAbierto(abierto === a ? null : a);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (abierto === 'direccion') pedir(() => pedirADireccionAction(taskId, nota), () => { setAbierto(null); setNota(''); });
    else if (abierto === 'no_problema') enviar({ kind: 'no_problema', note: nota });
    else if (abierto === 'atascado' || abierto === 'cliente') enviar({ kind: 'esperar', reason: abierto, note: nota, until: fecha || null });
  };
  const pregunta = abierto === 'direccion' || abierto === 'atascado' || abierto === 'cliente' || abierto === 'no_problema' ? PREGUNTA[abierto] : null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {abierta && (
          <>
            <button type="button" disabled={pendiente} aria-expanded={abierto === 'hecha'} onClick={() => ver('hecha')} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Ya está hecha'}</button>
            <button type="button" disabled={pendiente} aria-expanded={abierto === 'atascado'} onClick={() => ver('atascado')} className={boton()}>Necesito ayuda</button>
            {direccion && <button type="button" disabled={pendiente} aria-expanded={abierto === 'direccion'} onClick={() => ver('direccion')} className={boton()}>Que lo vea {direccion}</button>}
            {status === 'pendiente' && <button type="button" disabled={pendiente} aria-expanded={abierto === 'espera' || abierto === 'cliente'} onClick={() => ver(abierto === 'cliente' ? 'cliente' : 'espera')} className={boton()}>Poner en espera</button>}
            <button type="button" disabled={pendiente} aria-expanded={abierto === 'no_problema'} onClick={() => ver('no_problema')} className={boton('borde')}>No es un problema</button>
          </>
        )}
        {status !== 'pendiente' && <button type="button" disabled={pendiente} onClick={() => enviar({ kind: 'reabrir' })} className={boton('borde')}>{status === 'esperando' ? 'Volver a pendiente' : pendiente ? 'Guardando…' : 'Reabrir la tarea'}</button>}
      </div>
      {abierto === 'hecha' && abierta && (
        <div className="space-y-3 rounded-xl border bg-muted/40 p-4">
          {faltan > 0 && <p className="text-sm"><strong>{faltan === 1 ? 'Queda un punto sin marcar.' : `Quedan ${faltan} puntos sin marcar.`}</strong> Si ya está todo, al terminar se {faltan === 1 ? 'marca' : 'marcan'}.</p>}
          <fieldset disabled={pendiente} className="space-y-3">
            <legend className="float-left mb-3 text-sm font-medium">¿Cuánto has tardado?</legend>
            <div className="clear-both flex flex-wrap gap-2">
              {opcionesMinutos(minutes).map((m, i) => <button key={m} type="button" onClick={() => hecha(m)} className={boton(i === 0 ? 'principal' : 'secundario')}>{duracion(m)}{i === 0 && ', lo previsto'}</button>)}
              <button type="button" onClick={() => hecha()} className={boton('borde')}>No lo sé</button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); hecha(Number(otro)); }} className="flex flex-wrap items-end gap-2">
              <label className="text-sm font-medium">
                Otro, en minutos
                <input type="number" inputMode="numeric" min={1} max={1440} step={1} required value={otro} onChange={(e) => setOtro(e.target.value)} className={`${CAMPO} block min-h-11 w-32`} />
              </label>
              <button type="submit" className={boton()}>Guardar</button>
            </form>
          </fieldset>
        </div>
      )}
      {abierto === 'espera' && abierta && (
        <div role="group" aria-label="Poner en espera" className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 p-4">
          <button type="button" disabled={pendiente} onClick={() => enviar({ kind: 'esperar', reason: 'hoy_no' })} className={boton()}>Hasta mañana</button>
          <button type="button" disabled={pendiente} onClick={() => setAbierto('cliente')} className={boton()}>Espero al cliente</button>
        </div>
      )}
      {pregunta && abierta && (
        <form onSubmit={onSubmit} className="space-y-3 rounded-xl border bg-muted/40 p-4">
          <label className="block text-sm font-medium">
            {pregunta.label}
            <textarea required autoFocus minLength={3} maxLength={1000} rows={3} value={nota} onChange={(e) => setNota(e.target.value)} className={`${CAMPO} w-full py-2`} />
          </label>
          {abierto === 'cliente' && (
            <label className="block text-sm font-medium">
              Volver a mirarlo el <span className="font-normal text-muted-foreground">(opcional: en 7 días)</span>
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={`${CAMPO} block min-h-11`} />
            </label>
          )}
          <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : pregunta.boton}</button>
        </form>
      )}
      {conEncargo && abierto === 'hecha' && abierta && <p className="text-sm text-muted-foreground">Brain cierra su encargo de ClickUp cuando esté bien.</p>}
      <AvisoAccion aviso={aviso} lento={lento} />
    </div>
  );
}

/** Quien puede ayudar contesta aquí: la respuesta sale arriba de la tarea y esta vuelve a «Pendiente». */
export function Contestar({ taskId }: { taskId: string }) {
  const { pendiente, lento, aviso, enviar } = useAccionTarea();
  const [nota, setNota] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); enviar(() => answerTaskAction(taskId, { kind: 'responder', note: nota })); }} className="space-y-3">
      <label className="block text-sm font-medium">
        Tu respuesta
        <textarea required minLength={3} maxLength={1000} rows={3} value={nota} onChange={(e) => setNota(e.target.value)} className={`${CAMPO} w-full py-2`} />
      </label>
      <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Responder'}</button>
      <AvisoAccion aviso={aviso} lento={lento} />
    </form>
  );
}

export function Responsable({ taskId, actual, personas }: { taskId: string; actual: string | null; personas: { id: string; name: string }[] }) {
  const { pendiente, lento, aviso, enviar } = useAccionTarea();
  return (
    <>
      <select key={actual ?? ''} aria-label="Responsable" defaultValue={actual ?? ''} disabled={pendiente} onChange={(e) => { const v = e.target.value || null; enviar(() => assignTaskAction(taskId, v)); }} className="min-h-11 w-full max-w-44 rounded-lg border border-input bg-background px-2 text-sm">
        <option value="">Sin asignar</option>
        {personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <AvisoAccion aviso={aviso?.ok ? null : aviso} lento={lento} />
    </>
  );
}
