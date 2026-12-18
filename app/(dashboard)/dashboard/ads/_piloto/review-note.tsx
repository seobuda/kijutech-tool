'use client';
import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { recordPilotReview } from './review-actions';

export function ReviewNote({ accountId, id, reason }: { accountId: string; id: string; reason: 'perjudico' | 'sin_datos' }) {
  const router = useRouter(), fieldId = useId(), hintId = useId(), busy = useRef(false);
  const [note, setNote] = useState(''), [state, setState] = useState<'idle' | 'saving' | 'done' | 'error' | 'invalid'>('idle');
  const length = note.trim().length, valid = length >= 12 && length <= 300;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy.current || state === 'done') return;
    if (!valid) return setState('invalid');
    busy.current = true; setState('saving');
    try {
      const ok = await recordPilotReview(accountId, id, reason, note.trim());
      setState(ok ? 'done' : 'error');
      if (ok) router.refresh();
    } catch { setState('error'); } finally { busy.current = false; }
  }
  const message = { idle: '', saving: 'Guardando la revisión', done: 'Revisión registrada', error: 'No se ha podido registrar. Inténtalo de nuevo más tarde.',
    invalid: 'La nota debe tener entre 12 y 300 caracteres.' }[state];
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">Registrar revisión</summary>
      <form onSubmit={submit} className="mt-2 space-y-2" noValidate>
        <label htmlFor={fieldId} className="block font-medium">Nota de revisión interna</label>
        <textarea id={fieldId} value={note} onChange={e => { setNote(e.target.value); if (state === 'invalid' || state === 'error') setState('idle'); }}
          required minLength={12} maxLength={300} rows={3} aria-describedby={hintId} aria-invalid={state === 'invalid'}
          disabled={state === 'saving' || state === 'done'} className="w-full rounded border p-2" />
        <p id={hintId} className="text-muted-foreground">Entre 12 y 300 caracteres y sin datos personales. Solo queda registrada, no cambia ninguna campaña.</p>
        <Button type="submit" size="sm" disabled={state === 'saving' || state === 'done'}>{state === 'saving' ? 'Guardando' : 'Guardar nota'}</Button>
        <p role="status" aria-live="polite" className="min-h-5">{message}</p>
      </form>
    </details>
  );
}
