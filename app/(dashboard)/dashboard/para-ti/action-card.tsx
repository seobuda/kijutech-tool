'use client';

// Tarjeta de Acción (F1, 13 dic 2026; docs/PLAN-TARJETA-ACCION.md §7). Anatomía: problema (1 línea) · contexto · impacto
// y lo que se crea (una línea de datos, sin coletillas) ANTES de los botones · botones · «Ver por qué» plegado. Con confianza
// baja se ve una línea con lo que no sabemos (auditoría UX: no se despliega la guía entera). Es una fila dentro de su sección
// (sin borde ni sombra propios). Descartar pide motivo (lista común). Se mide el tiempo desde que la tarjeta entra en pantalla
// o desde la decisión anterior, lo que pase después (anti «aprobar sin mirar»). Todo es texto: React lo escapa.
import Link from 'next/link';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useFlash } from '@/components/ui/flash';
import { AlertTriangle, ArrowRight, Check, CheckCheck, CircleHelp, Gauge, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { cn } from '@/lib/utils';
import { answerChallengeAction, decideCardAction, startChallengeAction } from '@/lib/operaciones/card-actions';
import { brandBtn, MsgLine, useRun } from '../clientes/ui';

export type CardView = {
  key: string;
  sourceKey: string;
  itemId: string;
  level: 'N0' | 'N1' | 'N2' | 'N3';
  canMarkDone: boolean;
  wait: string;
  delegatedTo: string | null;
  /** El contexto es el mismo que el de la tarjeta de encima: no se repite. */
  sameContext?: boolean;
  card: {
    problem: string;
    solution: string;
    impact: { text: string } | null;
    confidence: { level: 'alta' | 'media' | 'baja'; missing?: string[]; short?: string };
    severity: 'critico' | 'alta' | 'normal';
    context: string | null;
    explain: { why: string; steps: string[]; verify: string | null; evidence: string[] };
    applyLabel: string;
    applyHref?: string | null;
    href: string | null;
    expected?: string | null;
    measure?: string | null;
  };
  /** Huella de la tarjeta tal como se pinta (cardHash, en el servidor). */
  seen?: string | null;
};

export const REASONS: { key: string; label: string }[] = [
  { key: 'ya_hecho', label: 'Ya está hecho' },
  { key: 'no_problema', label: 'No es un problema' },
  { key: 'no_encaja', label: 'No encaja con este cliente' },
  { key: 'dato_mal', label: 'El dato está mal' },
  { key: 'ahora_no', label: 'Ahora no' },
  { key: 'otro', label: 'Otro motivo' }
];

// Insignia de nivel solo cuando no es el de su sección («Un clic» = N1); lo que va bien (confianza alta) va callado; la
// confianza baja en gris (casi siempre es «sin comprobar»), sin competir con el rojo de «crítico».
const LEVEL: Record<CardView['level'], string | null> = { N0: 'Automática', N1: null, N2: 'Decides tú', N3: 'Solo aviso' };
const CONF = {
  alta: null,
  media: { label: 'Confianza media', tone: 'warning' as const },
  baja: { label: 'Confianza baja', tone: 'neutral' as const }
};
// Auditoría UX v2 (N1): REASONS es un valor de este archivo de cliente; el servidor (page.tsx) no lo usa, usa CARD_REASONS.

/** Última decisión tomada en esta pestaña: el tiempo de la siguiente cuenta desde aquí si es más reciente. */
let lastDecisionAt = 0;

export function ActionCardItem({ c }: { c: CardView }) {
  const { pending: runPending, msg, setMsg } = useRun();
  const router = useRouter();
  const flash = useFlash();
  const [deciding, startDecide] = useTransition();
  const pending = runPending || deciding;
  const [check, setCheck] = useState<{ challengeId: string; prompt: string; options: string[] } | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [trapAlert, setTrapAlert] = useState<string | null>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const ref = useRef<HTMLElement>(null);
  const seenAt = useRef<number>(0);
  const discardBtn = useRef<HTMLButtonElement>(null);
  const firstReason = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'idle' | 'descartar'>('idle');
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [confusaSent, setConfusaSent] = useState(false);
  const focusAfter = useRef<'form' | 'button' | null>(null);
  const titleId = useId();
  const noteId = useId();
  const reasonErrId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      seenAt.current = Date.now();
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting) && !seenAt.current) {
          seenAt.current = Date.now();
          io.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (focusAfter.current === 'form') firstReason.current?.focus();
    if (focusAfter.current === 'button') discardBtn.current?.focus();
    focusAfter.current = null;
  }, [mode]);
  const k = c.card;
  const elapsed = () => {
    const from = Math.max(seenAt.current, lastDecisionAt);
    return from ? Date.now() - from : null;
  };
  // Decidir (§6.4-6.5 del modelo operativo): si la tarjeta pide la segunda verificación, el servidor lo dice y se
  // enseña la pregunta; si era una tarjeta trampa aprobada, la alerta se queda a la vista hasta cerrarla.
  const send = (decision: 'aplicar' | 'hecho' | 'descartar' | 'confusa', ok: string) => {
    const ms = decision === 'confusa' ? null : elapsed();
    if (decision !== 'confusa') lastDecisionAt = Date.now();
    startDecide(async () => {
      setMsg(null);
      const r = await decideCardAction({ sourceKey: c.sourceKey, itemId: c.itemId, decision, reason: decision === 'descartar' ? reason : null, note: decision === 'descartar' ? note : null, msToDecide: ms, seen: c.seen ?? null });
      if (!r.ok) {
        if (r.needsCheck) {
          const q = await startChallengeAction({ sourceKey: c.sourceKey, itemId: c.itemId });
          if (q.ok && q.challenge.required) {
            setChoice(null);
            setWrong(null);
            setCheck({ challengeId: q.challenge.challengeId, prompt: q.challenge.prompt, options: q.challenge.options });
            return;
          }
          setMsg({ type: 'error', text: q.ok ? 'No se pudo preparar la pregunta.' : q.error });
          return;
        }
        setMsg({ type: 'error', text: r.error });
        return;
      }
      if (r.trap === 'aprobada') {
        setTrapAlert(r.message ?? 'Has aprobado una tarjeta trampa.');
        return;
      }
      const text = r.trap === 'detectada' ? (r.message ?? ok) : ok;
      setMsg({ type: 'ok', text });
      flash(text);
      router.refresh();
    });
  };
  const answer = () => {
    if (!check || choice === null) return;
    startDecide(async () => {
      const r = await answerChallengeAction({ sourceKey: c.sourceKey, itemId: c.itemId, challengeId: check.challengeId, choice });
      if (!r.ok) {
        setMsg({ type: 'error', text: r.error });
        setCheck(null);
        return;
      }
      if (!r.right) {
        setWrong(r.correct ?? '');
        return;
      }
      setCheck(null);
      send('aplicar', 'Hecho');
    });
  };
  const reread = () => {
    setCheck(null);
    setWrong(null);
    if (detailsRef.current) detailsRef.current.open = true;
    ref.current?.scrollIntoView({ block: 'nearest' });
  };
  const openDiscard = (open: boolean) => {
    focusAfter.current = open ? 'form' : 'button';
    setReasonError(null);
    setNoteError(null);
    setMode(open ? 'descartar' : 'idle');
  };
  const confirmDiscard = () => {
    if (!reason) return setReasonError('Elige un motivo.');
    if (reason === 'otro' && note.trim().length < 3) return setNoteError('Escribe el motivo en una frase.');
    send('descartar', 'Descartada');
  };
  const conf = CONF[k.confidence.level];
  const level = LEVEL[c.level];
  const missing = k.confidence.missing ?? [];

  return (
    <article ref={ref} className={cn('px-5 py-4', k.severity === 'critico' && 'border-l-4 border-l-destructive pl-4')} aria-labelledby={titleId}>
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="text-sm font-semibold leading-snug text-pretty">
            {k.severity === 'critico' && <AlertTriangle className="mr-1.5 inline size-4 -translate-y-px text-destructive" aria-label="Crítico" />}
            {k.problem}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {[c.sameContext ? null : k.context, `espera ${c.wait}`, c.delegatedTo ? `delegada a ${c.delegatedTo}` : null].filter(Boolean).join(' · ')}
          </p>
        </div>
        {(level || conf) && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {level && (
              <Badge tone="brand">
                <Gauge aria-hidden />
                {level}
              </Badge>
            )}
            {conf && <Badge tone={conf.tone}>{k.confidence.short ?? conf.label}</Badge>}
          </div>
        )}
      </header>

      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
        {k.impact ? <span className="font-semibold">{k.impact.text}</span> : <span className="text-muted-foreground">Impacto sin estimar</span>}
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <ArrowRight className="size-3.5" aria-label="Crea:" />
          {k.solution}
        </span>
      </p>
      {k.expected && (
        <p className="mt-1 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Esperamos:</span> {k.expected}
        </p>
      )}

      {trapAlert && (
        <div role="alert" className="mt-3 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <p>{trapAlert}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => {
              setTrapAlert(null);
              router.refresh();
            }}>
            Entendido
          </Button>
        </div>
      )}

      {check && !trapAlert && (
        <form
          className="mt-3 space-y-2 rounded-md border bg-muted/40 px-3 py-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            answer();
          }}
        >
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-1.5 text-sm font-medium">Antes de hacerlo: {check.prompt}</legend>
            <div className="space-y-1">
              {check.options.map((o, i) => (
                <label key={i} className={cn('flex cursor-pointer items-start gap-2 rounded px-2 py-1 text-sm', choice === i ? 'bg-brand-soft' : 'hover:bg-muted')}>
                  <input type="radio" name={`q-${c.key}`} className="mt-1" checked={choice === i} disabled={wrong !== null} onChange={() => setChoice(i)} />
                  <span>{o}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {wrong !== null ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>
                No es esa.{wrong ? <> La correcta: <span className="font-medium">{wrong}</span></> : ' Vuelve a leer la tarjeta y pulsa otra vez.'}
              </p>
              <Button type="button" size="sm" variant="outline" onClick={reread}>
                Volver a leer la tarjeta
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button type="submit" size="sm" className={brandBtn} disabled={pending || choice === null}>
                Comprobar y hacerlo
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setCheck(null)}>
                Cancelar
              </Button>
            </div>
          )}
        </form>
      )}

      {check || trapAlert ? null : mode === 'idle' ? (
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
          <Button ref={discardBtn} size="sm" variant="ghost" disabled={pending} onClick={() => openDiscard(true)}>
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
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            confirmDiscard();
          }}
        >
          <fieldset className="m-0 border-0 p-0" aria-describedby={reasonError ? reasonErrId : undefined}>
            <legend className="mb-1.5 text-sm font-medium">¿Por qué la descartas?</legend>
            <div className="flex flex-wrap gap-1.5">
              {REASONS.map((r, i) => (
                <label key={r.key} className={cn('inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring', reason === r.key ? 'border-brand bg-brand-soft text-brand' : 'bg-card hover:bg-muted')}>
                  <input
                    ref={i === 0 ? firstReason : undefined}
                    type="radio"
                    name={`r-${c.key}`}
                    value={r.key}
                    checked={reason === r.key}
                    onChange={() => {
                      setReason(r.key);
                      setReasonError(null);
                      setNoteError(null);
                    }}
                    className="sr-only"
                  />
                  {reason === r.key && <Check className="size-3.5" aria-hidden />}
                  {r.label}
                </label>
              ))}
            </div>
            {reasonError && (
              <p id={reasonErrId} role="alert" className="mt-1 text-xs text-destructive">
                {reasonError}
              </p>
            )}
          </fieldset>
          <div>
            <label htmlFor={noteId} className="text-xs text-muted-foreground">
              Nota {reason === 'otro' ? '(obligatoria)' : '(opcional)'}
            </label>
            <input id={noteId} value={note} onChange={(e) => {
                setNote(e.target.value);
                setNoteError(null);
              }} maxLength={1000} className="mt-0.5 h-8 w-full rounded-md border bg-card px-2 text-sm" aria-invalid={Boolean(noteError)} aria-describedby={noteError ? `${noteId}-e` : undefined} />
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
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => openDiscard(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      <MsgLine msg={msg} className="mt-2" />

      <details ref={detailsRef} className="group mt-2 text-sm">
        <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">Ver por qué</summary>
        <div className="mt-2 space-y-2.5 border-l-2 pl-3">
          <Part title="Por qué">{k.explain.why}</Part>
          {k.explain.steps.length > 0 && (
            <Part title="Cómo">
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
          {(k.measure ?? k.explain.verify) && <Part title="Cómo lo mediremos">{k.measure ?? k.explain.verify}</Part>}
          {missing.length > 0 && <Part title="Lo que no sabemos">{missing.join(' ')}</Part>}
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
          {confusaSent ? (
            <p className="text-xs text-muted-foreground" role="status">
              Anotado: se revisará la explicación.
            </p>
          ) : (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              disabled={pending}
              onClick={async () => {
                // Una sola confirmación, en línea y cuando el servidor responde bien (auditoría UX v2, N5).
                const r = await decideCardAction({ sourceKey: c.sourceKey, itemId: c.itemId, decision: 'confusa', reason: null, note: null, msToDecide: null });
                if (r.ok) setConfusaSent(true);
                else setMsg({ type: 'error', text: r.error ?? 'No se pudo completar' });
              }}
            >
              <CircleHelp className="size-3.5" aria-hidden />
              La explicación no se entiende
            </button>
          )}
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
