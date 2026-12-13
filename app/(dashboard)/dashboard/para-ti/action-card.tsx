'use client';

// Tarjeta de Acción (F1, 13 dic 2026; docs/PLAN-TARJETA-ACCION.md §7). Anatomía: problema (1 línea) · contexto · impacto
// ANTES de los botones · lo que hará «Aplicar» · botones · «Ver por qué» plegado (desplegado si la confianza es baja).
// Descartar pide motivo (lista común). Se mide el tiempo desde que se pinta hasta que se decide (anti «aprobar sin mirar»).
// Todo es texto: React lo escapa.
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, CheckCheck, CircleHelp, Gauge, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { cn } from '@/lib/utils';
import { decideCardAction } from '@/lib/operaciones/card-actions';
import { brandBtn, MsgLine, useRun } from '../clientes/ui';

export type CardView = {
  key: string;
  sourceKey: string;
  itemId: string;
  level: 'N0' | 'N1' | 'N2' | 'N3';
  canMarkDone: boolean;
  wait: string;
  delegatedTo: string | null;
  card: {
    problem: string;
    solution: string;
    impact: { text: string } | null;
    confidence: { level: 'alta' | 'media' | 'baja'; missing?: string[] };
    severity: 'critico' | 'alta' | 'normal';
    context: string | null;
    explain: { why: string; steps: string[]; verify: string | null; evidence: string[] };
    applyLabel: string;
    applyHref?: string | null;
    href: string | null;
  };
};

export const REASONS: { key: string; label: string }[] = [
  { key: 'ya_hecho', label: 'Ya está hecho' },
  { key: 'no_problema', label: 'No es un problema' },
  { key: 'no_encaja', label: 'No encaja con este cliente' },
  { key: 'dato_mal', label: 'El dato está mal' },
  { key: 'ahora_no', label: 'Ahora no' },
  { key: 'otro', label: 'Otro motivo' }
];

const LEVEL: Record<CardView['level'], { label: string; title: string }> = {
  N0: { label: 'Lo hace la IA', title: 'Nivel N0: lo hace la IA y queda en el historial con opción de deshacer.' },
  N1: { label: 'Un clic', title: 'Nivel N1: la IA lo deja preparado y tú confirmas con un clic.' },
  N2: { label: 'Decides tú', title: 'Nivel N2: necesita tu criterio; nunca se aprueba en bloque.' },
  N3: { label: 'Solo aviso', title: 'Nivel N3: se resuelve fuera de la herramienta.' }
};
const CONF = {
  alta: { label: 'Confianza alta', tone: 'success' as const },
  media: { label: 'Confianza media', tone: 'warning' as const },
  baja: { label: 'Confianza baja', tone: 'danger' as const }
};

export function ActionCardItem({ c }: { c: CardView }) {
  const { run, pending, msg } = useRun();
  const shownAt = useRef<number>(0);
  const [mode, setMode] = useState<'idle' | 'descartar'>('idle');
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const titleId = useId();
  const noteId = useId();
  useEffect(() => {
    shownAt.current = Date.now();
  }, []);
  const k = c.card;
  const elapsed = () => (shownAt.current ? Date.now() - shownAt.current : null);
  const send = (decision: 'aplicar' | 'hecho' | 'descartar' | 'confusa', ok: string) =>
    run(() => decideCardAction({ sourceKey: c.sourceKey, itemId: c.itemId, decision, reason: decision === 'descartar' ? reason : null, note: decision === 'descartar' ? note : null, msToDecide: decision === 'confusa' ? null : elapsed() }), ok);
  const confirmDiscard = () => {
    if (!reason) return setNoteError('Elige un motivo.');
    if (reason === 'otro' && note.trim().length < 3) return setNoteError('Escribe el motivo en una frase.');
    setNoteError(null);
    send('descartar', 'Descartada');
  };

  return (
    <article className={cn('rounded-xl border bg-card p-4 shadow-xs', k.severity === 'critico' && 'border-l-4 border-l-destructive')} aria-labelledby={titleId}>
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-medium leading-snug text-pretty">
            {k.severity === 'critico' && <AlertTriangle className="mr-1.5 inline size-4 -translate-y-px text-destructive" aria-label="Crítico" />}
            {k.problem}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {[k.context, `espera ${c.wait}`, c.delegatedTo ? `delegada a ${c.delegatedTo}` : null].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Badge tone="brand" title={LEVEL[c.level].title}>
            <Gauge aria-hidden />
            {LEVEL[c.level].label}
          </Badge>
          <Badge tone={CONF[k.confidence.level].tone}>{CONF[k.confidence.level].label}</Badge>
        </div>
      </header>

      {k.impact && <p className="mt-3 text-sm font-semibold">{k.impact.text}</p>}
      <p className={cn('text-sm text-muted-foreground', k.impact ? 'mt-0.5' : 'mt-3')}>
        <span className="font-medium text-foreground">Al aplicar: </span>
        {k.solution}
      </p>

      {mode === 'idle' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {c.level !== 'N3' &&
            (k.applyHref ? (
              <Button size="sm" className={brandBtn} asChild>
                <Link href={k.applyHref}>
                  <ArrowRight aria-hidden />
                  {k.applyLabel}
                </Link>
              </Button>
            ) : (
              <Button size="sm" className={brandBtn} disabled={pending} onClick={() => send('aplicar', 'Hecho')}>
                <Check aria-hidden />
                {k.applyLabel}
              </Button>
            ))}
          {c.canMarkDone && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => send('hecho', 'Anotado como hecho')}>
              <CheckCheck aria-hidden />
              Ya lo hice
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setMode('descartar')}>
            <X aria-hidden />
            Descartar
          </Button>
          {k.href && (
            <Link href={k.href} className="ml-auto text-sm text-brand underline-offset-2 hover:underline">
              Ver el caso
            </Link>
          )}
        </div>
      ) : (
        <form
          className="mt-3 space-y-2 rounded-lg bg-muted/50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            confirmDiscard();
          }}
        >
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-1.5 text-sm font-medium">¿Por qué la descartas?</legend>
            <div className="flex flex-wrap gap-1.5">
              {REASONS.map((r) => (
                <label key={r.key} className={cn('cursor-pointer rounded-full border px-3 py-1 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring', reason === r.key ? 'border-brand bg-brand-soft text-brand' : 'bg-card hover:bg-muted')}>
                  <input type="radio" name={`r-${c.key}`} value={r.key} checked={reason === r.key} onChange={() => setReason(r.key)} className="sr-only" />
                  {r.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor={noteId} className="text-xs text-muted-foreground">
              Nota {reason === 'otro' ? '(obligatoria)' : '(opcional)'}
            </label>
            <input id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className="mt-0.5 h-8 w-full rounded-md border bg-card px-2 text-sm" aria-invalid={Boolean(noteError)} aria-describedby={noteError ? `${noteId}-e` : undefined} />
            {noteError && (
              <p id={`${noteId}-e`} role="alert" className="mt-1 text-xs text-destructive">
                {noteError}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="outline" disabled={pending}>
              Descartar
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { setMode('idle'); setNoteError(null); }}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      <MsgLine msg={msg} className="mt-2" />

      <details className="group mt-3 text-sm" open={k.confidence.level === 'baja'}>
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">Ver por qué</summary>
        <div className="mt-2 space-y-2.5 border-l-2 pl-3">
          <Part title="Por qué importa">{k.explain.why}</Part>
          {k.explain.steps.length > 0 && (
            <Part title="Qué hay que hacer">
              {k.explain.steps.length === 1 ? (
                k.explain.steps[0]
              ) : (
                <ol className="list-decimal space-y-0.5 pl-4">
                  {k.explain.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              )}
            </Part>
          )}
          {k.explain.verify && <Part title="Cómo se comprueba">{k.explain.verify}</Part>}
          {k.confidence.missing && k.confidence.missing.length > 0 && <Part title="Lo que no sabemos">{k.confidence.missing.join(' ')}</Part>}
          {k.explain.evidence.length > 0 && (
            <Part title="Evidencia">
              <ul className="space-y-0.5">
                {k.explain.evidence.map((s, i) => (
                  <li key={i} className="break-words">
                    {s}
                  </li>
                ))}
              </ul>
            </Part>
          )}
          <button type="button" className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" disabled={pending} onClick={() => send('confusa', 'Gracias: se revisará la explicación')}>
            <CircleHelp className="size-3.5" aria-hidden />
            La explicación no se entiende
          </button>
        </div>
      </details>
    </article>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{title}</p>
      <div className="mt-0.5 text-pretty">{children}</div>
    </div>
  );
}
