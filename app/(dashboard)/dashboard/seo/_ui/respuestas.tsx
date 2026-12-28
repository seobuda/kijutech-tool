'use client';

// SEO v2 · respuestas a una tarea. Los formularios salen debajo del botón: nunca un diálogo del navegador.
import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { boton } from '@/components/ui/piezas';
import { answerTaskAction, assignTaskAction } from '@/lib/seo/tareas-actions';
import { minuteOptions } from '@/lib/seo/tareas/rules';
import { minutos } from './minutos';

type Abierto = 'hecha' | 'atascado' | 'cliente' | 'no_problema' | null;
const PREGUNTA: Record<Exclude<Abierto, null | 'hecha'>, { label: string; boton: string }> = {
  atascado: { label: '¿En qué te has atascado?', boton: 'Pedir ayuda' },
  cliente: { label: '¿Qué esperas del cliente?', boton: 'Pasar a «Esperando»' },
  no_problema: { label: '¿Por qué no es un problema?', boton: 'Guardar' }
};

/** `quedarse`: al marcarla hecha se sigue en esta tarea, para ver el resultado; si no, la lista pasaría a la siguiente. */
export function Respuestas({ taskId, status, conEncargo, minutes, quedarse, falta }: { taskId: string; status: string; conEncargo: boolean; minutes: number; quedarse?: string; /** Arriba ya se ofrece comprobarla otra vez. */ falta?: boolean }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState<Abierto>(null);
  const [nota, setNota] = useState('');
  const [fecha, setFecha] = useState('');
  const [otro, setOtro] = useState('');
  const [aviso, setAviso] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendiente, start] = useTransition();
  const enviar = (answer: Parameters<typeof answerTaskAction>[1]) =>
    start(async () => {
      const r = await answerTaskAction(taskId, answer).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setAviso({ ok: r.ok, text: r.ok ? r.message : r.error });
      if (r.ok) {
        setAbierto(null);
        setNota('');
        if (quedarse && answer.kind === 'hecha') router.replace(quedarse);
        router.refresh();
      }
    });
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (abierto === 'no_problema') enviar({ kind: 'no_problema', note: nota });
    else if (abierto && abierto !== 'hecha') enviar({ kind: 'esperar', reason: abierto, note: nota, until: fecha || null });
  };
  const abierta = status === 'pendiente' || status === 'esperando';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {abierta ? (
          <>
            {!falta && <button type="button" disabled={pendiente} aria-expanded={abierto === 'hecha'} onClick={() => setAbierto(abierto === 'hecha' ? null : 'hecha')} className={boton('principal')}>Ya está hecha</button>}
            <button type="button" disabled={pendiente} aria-expanded={abierto === 'atascado'} onClick={() => setAbierto(abierto === 'atascado' ? null : 'atascado')} className={boton()}>Estoy atascado</button>
            {status === 'pendiente' && <button type="button" disabled={pendiente} onClick={() => enviar({ kind: 'esperar', reason: 'hoy_no' })} className={boton()}>Hoy no puedo</button>}
            <button type="button" disabled={pendiente} aria-expanded={abierto === 'cliente'} onClick={() => setAbierto(abierto === 'cliente' ? null : 'cliente')} className={boton()}>Espero al cliente</button>
            <button type="button" disabled={pendiente} aria-expanded={abierto === 'no_problema'} onClick={() => setAbierto(abierto === 'no_problema' ? null : 'no_problema')} className={boton('borde')}>No es un problema</button>
          </>
        ) : null}
        {status !== 'pendiente' && <button type="button" disabled={pendiente} onClick={() => enviar({ kind: 'reabrir' })} className={boton('borde')}>Reabrir la tarea</button>}
      </div>
      {abierto === 'hecha' && abierta && (
        <fieldset disabled={pendiente} className="space-y-3 rounded-xl border bg-muted/40 p-4">
          <legend className="float-left mb-3 text-sm font-medium">¿Cuánto has tardado?</legend>
          <div className="clear-both flex flex-wrap gap-2">
            {minuteOptions(minutes).map((m, i) => (
              <button key={m} type="button" onClick={() => enviar({ kind: 'hecha', minutes: m })} className={boton(i === 0 ? 'principal' : 'secundario')}>{minutos(m)}{i === 0 && ', lo previsto'}</button>
            ))}
            <button type="button" onClick={() => enviar({ kind: 'hecha' })} className={boton('borde')}>No lo sé</button>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); enviar({ kind: 'hecha', minutes: Number(otro) }); }} className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-medium">
              Otro, en minutos
              <input type="number" inputMode="numeric" min={1} max={1440} step={1} required value={otro} onChange={(e) => setOtro(e.target.value)} className="mt-1 block min-h-11 w-32 rounded-lg border border-input bg-background px-3 text-base font-normal" />
            </label>
            <button type="submit" className={boton()}>Guardar</button>
          </form>
        </fieldset>
      )}
      {abierto && abierto !== 'hecha' && (
        <form onSubmit={onSubmit} className="space-y-3 rounded-xl border bg-muted/40 p-4">
          <label className="block text-sm font-medium">
            {PREGUNTA[abierto].label}
            <textarea required minLength={3} maxLength={1000} rows={3} value={nota} onChange={(e) => setNota(e.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring" />
          </label>
          {abierto === 'cliente' && (
            <label className="block text-sm font-medium">
              Volver a mirarlo el <span className="font-normal text-muted-foreground">(opcional: en 7 días)</span>
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="mt-1 block min-h-11 rounded-lg border border-input bg-background px-3 text-base font-normal" />
            </label>
          )}
          <button type="submit" disabled={pendiente} className={boton('principal')}>{PREGUNTA[abierto].boton}</button>
        </form>
      )}
      {conEncargo && abierta && <p className="text-sm text-muted-foreground">Tiene encargo: Brain lo cierra en ClickUp cuando esté bien.</p>}
      {aviso && <p role={aviso.ok ? 'status' : 'alert'} className={aviso.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>{aviso.text}</p>}
    </div>
  );
}

/** Quien puede ayudar contesta aquí: la respuesta sale arriba de la tarea y esta vuelve a «Por hacer». */
export function Contestar({ taskId }: { taskId: string }) {
  const router = useRouter();
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await answerTaskAction(taskId, { kind: 'responder', note: nota }).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setError(r.ok ? null : r.error);
      if (r.ok) router.refresh();
    });
  };
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <label className="block text-sm font-medium">
        Tu respuesta
        <textarea required minLength={3} maxLength={1000} rows={3} value={nota} onChange={(e) => setNota(e.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring" />
      </label>
      <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Enviando…' : 'Responder'}</button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}

export function Responsable({ taskId, actual, personas }: { taskId: string; actual: string | null; personas: { id: string; name: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      Responsable
      <select
        key={actual ?? ''}
        defaultValue={actual ?? ''}
        disabled={pendiente}
        onChange={(e) => {
          const v = e.target.value || null;
          start(async () => {
            const r = await assignTaskAction(taskId, v).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
            setError(r.ok ? null : r.error);
            router.refresh();
          });
        }}
        className="min-h-11 rounded-lg border border-input bg-background px-3 text-base"
      >
        <option value="">Sin asignar</option>
        {personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {error && <span role="alert" className="text-destructive">{error}</span>}
    </label>
  );
}
