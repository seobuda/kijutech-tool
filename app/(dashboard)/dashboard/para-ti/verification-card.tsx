'use client';

// Pendiente de verificar (modelo operativo §6.8; docs/M1-CABINA-PILOTO.md): lo que ejecutó la IA, a la espera de que el
// piloto lo califique. Lista guiada de comprobaciones con enlace y cuatro botones: todo bien · algo está mal (que lo
// corrija la IA o ya lo arreglé yo) · deshacer · no puedo comprobarlo. Las categorías son fijas para poder contarlas.
import { useId, useState } from 'react';
import { Check, ExternalLink, HelpCircle, TriangleAlert, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { submitVerificationAction } from '@/lib/operaciones/cabina-actions';
import { brandBtn, MsgLine, useRun } from '../clientes/ui';

export type VerificationView = {
  id: string;
  title: string;
  clientName: string | null;
  href: string | null;
  checklist: { text: string; href?: string | null }[];
  due: string;
  late: boolean;
};

export const VERIFY_CATEGORY_OPTIONS: { key: string; label: string }[] = [
  { key: 'dato', label: 'Dato incorrecto' },
  { key: 'tono', label: 'Tono o estilo' },
  { key: 'diseno', label: 'Diseño o maquetación' },
  { key: 'enlace', label: 'Enlace' },
  { key: 'intencion', label: 'Intención de búsqueda' },
  { key: 'cliente', label: 'No era lo que pidió el cliente' },
  { key: 'tecnico', label: 'Roto o técnico' },
  { key: 'otro', label: 'Otro' }
];

type Mode = 'idle' | 'algo_mal' | 'deshecha' | 'no_puedo';

export function VerificationItem({ v }: { v: VerificationView }) {
  const { run, pending, msg } = useRun();
  const [mode, setMode] = useState<Mode>('idle');
  const [category, setCategory] = useState<string | null>(null);
  const [fixMode, setFixMode] = useState<'ia' | 'yo'>('ia');
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const noteId = useId();
  const minId = useId();

  const submit = () => {
    setError(null);
    if (mode !== 'no_puedo' && !category) return setError(mode === 'algo_mal' ? 'Elige qué estaba mal.' : 'Elige el motivo.');
    if (note.trim().length < 3) return setError('Escríbelo en una frase.');
    const mins = Number(minutes);
    if (mode === 'algo_mal' && fixMode === 'yo' && !(mins > 0)) return setError('Di cuántos minutos te llevó.');
    run(
      () =>
        submitVerificationAction({
          id: v.id,
          status: mode,
          fixMode: mode === 'algo_mal' ? fixMode : null,
          category: mode === 'no_puedo' ? null : category,
          note,
          minutes: mode === 'algo_mal' && fixMode === 'yo' ? mins : null
        }),
      'Anotado'
    );
  };

  return (
    <article className="px-5 py-4">
      <h3 className="text-sm font-semibold leading-snug">{v.title}</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {[v.clientName, v.late ? `venció ${v.due}` : `verificar antes de ${v.due}`].filter(Boolean).join(' · ')}
      </p>
      {v.checklist.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {v.checklist.map((c, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground" aria-hidden />
              {c.href ? (
                <a href={c.href} target="_blank" rel="noreferrer noopener" className="text-brand underline-offset-2 hover:underline">
                  {c.text}
                  <ExternalLink className="ml-1 inline size-3.5 -translate-y-px" aria-hidden />
                </a>
              ) : (
                <span>{c.text}</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {mode === 'idle' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" className={brandBtn} disabled={pending} onClick={() => run(() => submitVerificationAction({ id: v.id, status: 'todo_bien' }), 'Verificada')}>
            <Check aria-hidden />
            Todo bien
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setMode('algo_mal')}>
            <TriangleAlert aria-hidden />
            Algo está mal
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setMode('deshecha')}>
            <Undo2 aria-hidden />
            Deshacer
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setMode('no_puedo')}>
            <HelpCircle aria-hidden />
            No puedo comprobarlo
          </Button>
          {v.href && (
            <a href={v.href} className="ml-auto text-sm text-brand underline-offset-2 hover:underline">
              Ver el caso
            </a>
          )}
        </div>
      ) : (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {mode !== 'no_puedo' && (
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1.5 text-sm font-medium">{mode === 'algo_mal' ? '¿Qué estaba mal?' : '¿Por qué hay que deshacerlo?'}</legend>
              <div className="flex flex-wrap gap-1.5">
                {VERIFY_CATEGORY_OPTIONS.map((o) => (
                  <label key={o.key} className={cn('inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring', category === o.key ? 'border-brand bg-brand-soft text-brand' : 'bg-card hover:bg-muted')}>
                    <input type="radio" name={`cat-${v.id}`} value={o.key} checked={category === o.key} onChange={() => setCategory(o.key)} className="sr-only" />
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {mode === 'algo_mal' && (
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1.5 text-sm font-medium">¿Quién lo corrige?</legend>
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="inline-flex items-center gap-1.5">
                  <input type="radio" name={`fix-${v.id}`} checked={fixMode === 'ia'} onChange={() => setFixMode('ia')} />
                  Que lo corrija la IA
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="radio" name={`fix-${v.id}`} checked={fixMode === 'yo'} onChange={() => setFixMode('yo')} />
                  Ya lo he arreglado yo
                </label>
              </div>
            </fieldset>
          )}
          <div>
            <label htmlFor={noteId} className="text-xs text-muted-foreground">
              {mode === 'algo_mal' ? (fixMode === 'yo' ? 'Qué cambiaste (obligatorio)' : 'Qué está mal (obligatorio)') : mode === 'deshecha' ? 'Por qué (obligatorio)' : 'Por qué no puedes comprobarlo (obligatorio)'}
            </label>
            <input id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} className="mt-0.5 h-8 w-full rounded-md border bg-card px-2 text-sm" />
          </div>
          {mode === 'algo_mal' && fixMode === 'yo' && (
            <div>
              <label htmlFor={minId} className="text-xs text-muted-foreground">
                Minutos que te llevó
              </label>
              <input id={minId} type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} className="mt-0.5 h-8 w-24 rounded-md border bg-card px-2 text-sm" />
            </div>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="outline" disabled={pending}>
              Enviar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setMode('idle');
                setError(null);
              }}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
      <MsgLine msg={msg} className="mt-2" />
    </article>
  );
}
