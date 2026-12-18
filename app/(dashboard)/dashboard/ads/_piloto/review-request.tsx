'use client';
import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { requestReview, resolveReview } from './request-actions';

type Result = { ok: boolean; message: string };
type Status = { kind: 'idle' | 'error' | 'ok'; text: string };

function NoteBox({ summary, label, hint, cta, save }: { summary: string; label: string; hint: string; cta: string; save: (note: string) => Promise<Result> }) {
  const router = useRouter(), fieldId = useId(), hintId = useId();
  const [note, setNote] = useState(''), [status, setStatus] = useState<Status>({ kind: 'idle', text: '' });
  const [pending, startTransition] = useTransition();
  const done = status.kind === 'ok', length = note.trim().length;
  function submit() {
    if (pending || done) return;
    if (length < 12 || length > 300) return setStatus({ kind: 'error', text: 'El texto debe tener entre 12 y 300 caracteres.' });
    startTransition(async () => {
      try {
        const r = await save(note.trim());
        setStatus({ kind: r.ok ? 'ok' : 'error', text: r.message || (r.ok ? 'Registrado en Hoy.' : 'No se ha podido registrar.') });
        if (r.ok) router.refresh();
      } catch {
        setStatus({ kind: 'error', text: 'No se ha podido registrar. Inténtalo de nuevo más tarde.' });
      }
    });
  }
  return (
    <details className="text-sm">
      <summary className="cursor-pointer select-none">{summary}</summary>
      <div className="mt-2 space-y-2">
        <label htmlFor={fieldId} className="block font-medium">{label}</label>
        <textarea id={fieldId} rows={3} maxLength={300} value={note} disabled={pending || done} aria-describedby={hintId}
          aria-invalid={status.kind === 'error' && (length < 12 || length > 300)}
          onChange={e => { setNote(e.target.value); if (status.kind === 'error') setStatus({ kind: 'idle', text: '' }); }}
          className="w-full rounded border p-2" />
        <p id={hintId} className="text-xs text-muted-foreground">{hint}</p>
        <Button type="button" size="sm" onClick={submit} disabled={pending || done} aria-busy={pending}>
          {pending ? 'Registrando' : cta}
        </Button>
        <p role="status" aria-live="polite" className={`min-h-5 text-xs ${status.kind === 'error' ? 'text-destructive' : ''}`}>
          {pending ? 'Registrando en Hoy' : status.text}
        </p>
      </div>
    </details>
  );
}

export function RequestReview({ kind, sourceId, pause=false }: { pause?:boolean; kind: 'plan' | 'hallazgo' | 'vinculo'; sourceId: string }) {
  return (
    <NoteBox summary={pause?"Solicitar revisión de pausa a administración":"Pedir revisión a administración"} label="Motivo de la revisión"
      hint="Entre 12 y 300 caracteres. No escribas datos personales. Se registra en Hoy sin avisos externos ni cambios en Google Ads."
      cta="Registrar en Hoy" save={note => requestReview(kind, sourceId, note)} />
  );
}

export function ResolveReview({ id }: { id: string }) {
  return (
    <NoteBox summary="Cerrar revisión" label="Resultado de la revisión"
      hint="Entre 12 y 300 caracteres. No escribas datos personales. Solo cierra el registro interno, sin cambios en Google Ads."
      cta="Cerrar revisión" save={note => resolveReview(id, note)} />
  );
}
