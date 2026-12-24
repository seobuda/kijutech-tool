'use client';

// Rediseño Ads · E9c (2 dic 2026; docs/ads/REDISENO-ADS.md §10.3): «Pregunta a la IA». En el marco de la cuenta está en todas
// sus secciones y sabe en cuál está (por la ruta): ofrece las preguntas de esa sección y texto libre; una fila de Rendimiento
// lo abre con la fila elegida (evento EXPERT_ASK_EVENT, solo lo escucha el del marco: `listenRows`). En Hoy y en la Cartera
// (varias cuentas) va en cada tarjeta o fila con su cuenta y la sección fija, y el título dice de qué cuenta se pregunta.
// Una conversación por cuenta: el historial es el de la cuenta, venga de donde venga. La cuenta la manda la página; el
// servidor la comprueba.
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ChevronDown, Loader2, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';
import { askAdsExpertAction, adsExpertHistoryAction, adsExpertQuestionAction } from '@/lib/ads/expert-actions';
import { EXPERT_ASK_EVENT, EXPERT_OPEN_EVENT, questionsFor, sectionFromPath, type ExpertAskEventDetail, type ExpertSection } from '@/lib/ads/expert-questions';
import type { ExpertQuestionView } from '@/lib/ads/expert';

const SECTION_LABEL: Record<string, string> = { resumen: 'Resumen', rendimiento: 'Rendimiento', terminos: 'Términos', hoy: 'Mi día', cartera: 'Cartera', datos: 'Datos', planificacion: 'Técnicas y ensayos', ficha: 'la cuenta' };
const POLL_MS = 1500;
const POLL_MAX = 60; // 90 segundos

export function ExpertAsk({ accountId, accountName, section: fixed, compact, listenRows, hideTrigger }: { accountId: string; accountName?: string | null; section?: ExpertSection; compact?: boolean; listenRows?: boolean; hideTrigger?: boolean }) {
  const path = usePathname() ?? '';
  const sp = useSearchParams();
  const section = fixed ?? sectionFromPath(path);
  // Fuera de la cuenta (Hoy, Cartera) los parámetros de la URL son de otra pantalla: 30 días, sin nivel.
  const days = fixed ? 30 : Number(sp?.get('p')) || 30;
  const level = fixed ? undefined : (sp?.get('nivel') ?? (section === 'rendimiento' ? 'campanas' : undefined));

  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [row, setRow] = useState<ExpertAskEventDetail | null>(null);
  const [items, setItems] = useState<ExpertQuestionView[] | null>(null);
  const [busy, setBusy] = useState(false);
  // 3 dic (Enric): las respuestas van plegadas para ver todas las preguntas de un vistazo; se despliega la que se pulsa.
  // La que se acaba de preguntar queda abierta.
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pollRef = useRef<((id: string) => Promise<void>) | null>(null);

  const load = useCallback(async () => {
    const r = await adsExpertHistoryAction(accountId);
    if (!r.ok) return setError(r.error);
    setItems([...r.questions].reverse());
    // Revisor E9: una pregunta que seguía en marcha al recargar se vuelve a consultar.
    for (const q of r.questions) if (q.status === 'pendiente') void pollRef.current?.(q.id);
  }, [accountId]);

  // Revisor: se recarga en cada apertura (en Hoy y la Cartera varias tarjetas o filas pueden ser de la misma cuenta).
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  // El sondeo se corta si el panel se desmonta (tarjeta plegada, cambio de pantalla).
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // Revisor: al final solo cuando hay una pregunta nueva (no en cada consulta de la respuesta, que hacía saltar la lista).
  const count = items?.length ?? 0;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [count]);
  useEffect(() => {
    if (!listenRows) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<ExpertAskEventDetail>).detail;
      if (!d?.rowId) return;
      setRow(d);
      setText('¿Qué pasa con esta?');
      setOpen(true);
      requestAnimationFrame(() => inputRef.current?.focus());
    };
    const openPanel = () => setOpen(true);
    window.addEventListener(EXPERT_ASK_EVENT, on);
    window.addEventListener(EXPERT_OPEN_EVENT, openPanel);
    return () => {
      window.removeEventListener(EXPERT_ASK_EVENT, on);
      window.removeEventListener(EXPERT_OPEN_EVENT, openPanel);
    };
  }, [listenRows]);

  const giveUp = (id: string, msg: string) => setItems((cur) => (cur ?? []).map((q) => (q.id === id && q.status === 'pendiente' ? { ...q, status: 'error', answer: msg } : q)));
  const poll = useCallback(
    async (id: string) => {
      for (let i = 0; i < POLL_MAX; i++) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (!alive.current) return;
        const r = await adsExpertQuestionAction(accountId, id);
        if (!r.ok) return giveUp(id, 'No he podido leer la respuesta. Cierra y vuelve a abrir el panel en un momento.');
        setItems((cur) => (cur ?? []).map((q) => (q.id === id ? r.question : q)));
        if (r.question.status !== 'pendiente') {
          // Revisor: si mientras tanto se abrió otra pregunta, la respuesta recién llegada se despliega (no llega escondida).
          setOpenId(id);
          return;
        }
      }
      giveUp(id, 'Está tardando demasiado. Cierra y vuelve a abrir el panel en un momento.');
    },
    [accountId]
  );

  const ask = async (questionId: string | null, q: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await askAdsExpertAction({ accountId, questionId, text: q, section, days, level: questionId ? level : (row?.level ?? level), rowId: questionId ? undefined : row?.rowId });
    if (!r.ok) {
      setError(r.error);
      setBusy(false);
      return;
    }
    const shown = row && !questionId ? `${q} (${row.name})` : q;
    setItems((cur) => [...(cur ?? []), { id: r.id, section, text: shown, status: 'pendiente', mode: null, answer: null, verified: null, links: [], createdAt: new Date().toISOString() }]);
    setOpenId(r.id);
    setText('');
    await poll(r.id);
    setRow(null);
    setBusy(false);
  };

  pollRef.current = poll;
  const presets = questionsFor(section);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      {!hideTrigger && <DialogPrimitive.Trigger asChild>
        {compact ? (
          <button type="button" className="-my-1 inline-flex items-center gap-1 py-1 text-brand underline-offset-2 hover:underline" aria-label={`Preguntar a la IA sobre ${accountName ?? 'esta cuenta'}`}>
            <Sparkles className="size-3" aria-hidden />
            Preguntar
          </button>
        ) : (
          <button type="button" className="mb-1 inline-flex shrink-0 items-center gap-1.5 rounded-md border border-brand/40 bg-brand/5 px-2.5 py-1.5 text-xs font-medium text-brand hover:bg-brand/10">
            <Sparkles className="size-3.5" aria-hidden />
            Pregunta a la IA
          </button>
        )}
      </DialogPrimitive.Trigger>}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/30" />
        <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l bg-background shadow-xl focus:outline-none">
          <div className="flex items-start gap-3 border-b px-4 py-3">
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="flex items-center gap-1.5 text-[15px] font-semibold">
                <Sparkles className="size-4 text-brand" aria-hidden />
                Pregunta a la IA
                {accountName && <span className="min-w-0 truncate font-normal text-muted-foreground">· {accountName}</span>}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 flex items-start gap-1 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Solo ve esta cuenta. Las cifras las calcula el código y se comprueban; la IA solo las explica. No cambia nada en Google Ads.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Cerrar">
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3" aria-live="polite">
            {items === null ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Cargando…
              </p>
            ) : items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aún no se ha preguntado nada sobre esta cuenta. Elige una pregunta de abajo o escribe la tuya.</p>
            ) : (
              items.map((q) => <Exchange key={q.id} q={q} open={openId === q.id} onToggle={() => setOpenId((cur) => (cur === q.id ? null : q.id))} onNavigate={() => setOpen(false)} />)
            )}
            <div ref={endRef} />
          </div>

          <div className="space-y-2 border-t px-4 py-3">
            <p className="text-xs font-medium text-muted-foreground">Preguntas de {SECTION_LABEL[section]}</p>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((p) => (
                <button key={p.id} type="button" disabled={busy} onClick={() => {
                  setRow(null);
                  void ask(p.id, p.text);
                }} className="rounded-full border px-2.5 py-1 text-left text-xs hover:bg-accent disabled:opacity-50">
                  {p.text}
                </button>
              ))}
            </div>
            {row && (
              <p className="flex items-center gap-2 rounded-md bg-accent px-2 py-1 text-xs">
                <span className="min-w-0 flex-1 truncate">
                  Sobre: <strong>{row.name}</strong>
                </span>
                <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setRow(null)} aria-label="Quitar la fila elegida">
                  <X className="size-3.5" />
                </button>
              </p>
            )}
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) void ask(null, text.trim());
              }}
            >
              <label htmlFor="ads-expert-text" className="sr-only">
                Tu pregunta
              </label>
              <textarea
                id="ads-expert-text"
                ref={inputRef}
                value={text}
                maxLength={500}
                rows={2}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (text.trim()) void ask(null, text.trim());
                  }
                }}
                placeholder="Escribe tu pregunta sobre esta cuenta…"
                className="min-h-[2.5rem] flex-1 resize-none rounded-md border bg-background px-2.5 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button type="submit" disabled={busy || !text.trim()} className="inline-flex h-9 items-center gap-1 rounded-md bg-brand px-3 text-sm font-medium text-brand-foreground disabled:opacity-50" aria-label="Preguntar">
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
              </button>
            </form>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Exchange({ q, open, onToggle, onNavigate }: { q: ExpertQuestionView; open: boolean; onToggle: () => void; onNavigate: () => void }) {
  return (
    <div className="space-y-1.5">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-start gap-2 rounded-lg bg-brand/10 px-3 py-2 text-left text-sm hover:bg-brand/15">
        <ChevronDown className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} aria-hidden />
        <span className="min-w-0 flex-1">{q.text}</span>
        {q.status === 'pendiente' && <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />}
      </button>
      {!open ? null : q.status === 'pendiente' ? (
        <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Calculando y redactando…
        </p>
      ) : (
        <div className={cn('mr-4 rounded-lg border bg-card px-3 py-2 text-sm', q.status === 'error' && 'border-destructive/40')}>
          <p className="whitespace-pre-line leading-relaxed">{q.answer}</p>
          {q.links.length > 0 && (
            <p className="mt-2 flex flex-wrap gap-3 text-xs">
              {q.links.map((l) => (
                <Link key={l.href} href={l.href} onClick={onNavigate} className="font-medium text-brand hover:underline">
                  {l.label} →
                </Link>
              ))}
            </p>
          )}
          {q.status === 'respondida' && (
            <p className="mt-1.5 text-xs text-muted-foreground">{q.mode === 'real' ? 'Redactado por IA · las cifras las pone y comprueba el código' : 'Respuesta sin IA: las cifras tal cual las calcula el código'}</p>
          )}
        </div>
      )}
    </div>
  );
}
