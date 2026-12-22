'use client';

// Google Ads · paso 7: piezas con botones del guion de revisión, del mes y del informe. Cerrar la revisión (nota + minutos),
// anotar y resolver lo que se pidió al cliente, aviso al cliente (borrador que pasa a aprobación, nunca sale solo), copiar
// textos, registrar minutos, cerrar el mes, editar el informe y pasarlo a aprobación. Tras cada acción se dice qué pasó.
import { esEcho, formatEs, parseEsNumber } from '@/lib/ads/es-number';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, ClipboardCopy, Clock, Lock, RefreshCw, Save, Send, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  addAdsPendingAction,
  closeAdsMonthAction,
  closeAdsReviewAction,
  logAdsTimeAction,
  refreshAdsRevisionAction,
  saveAdsReportAction,
  sendAdsNoticeAction,
  sendAdsReportAction,
  setAdsPendingStatusAction,
  updateAdsPendingAction
} from '@/lib/ads/revision-actions';

type Msg = { ok: boolean; text: string } | null;
export function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}
const area = 'w-full rounded-md border bg-transparent p-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** Aviso del navegador al salir con algo escrito sin guardar (tanda 6, U21). */
function useBeforeUnload(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [on]);
}

export function CopyButton({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        } catch {
          setDone(false);
        }
      }}
    >
      <ClipboardCopy aria-hidden /> {done ? 'Copiado' : label}
    </Button>
  );
}

/**
 * Punto 7 del guion: «revisada» con nota de una línea, próxima fecha (por nivel) y minutos opcionales. U14: es la única
 * forma de decir «ya lo he mirado»: con la casilla (marcada por defecto) da también por leídas la auditoría y la revisión
 * de planificación que estén sin leer, para que Cartera no siga diciendo «pendiente».
 */
export function CloseReviewForm({ accountId, suggestedNext, levelLabel, unread = { audit: false, plan: false } }: { accountId: string; suggestedNext: string; levelLabel: string; unread?: { audit: boolean; plan: boolean } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState('');
  const [alsoRead, setAlsoRead] = useState(true);
  const [msg, setMsg] = useState<Msg>(null);
  const unreadLabel = unread.audit && unread.plan ? 'la auditoría y la planificación' : unread.audit ? 'la auditoría' : unread.plan ? 'la planificación' : null;
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await closeAdsReviewAction(accountId, note, minutes.trim() ? Number(minutes) : null, Boolean(unreadLabel) && alsoRead);
          if (r.ok) {
            const read = r.marked.audit && r.marked.plan ? ' Auditoría y planificación dadas por leídas.' : r.marked.audit ? ' Auditoría dada por leída.' : r.marked.plan ? ' Planificación dada por leída.' : '';
            setMsg({ ok: true, text: `Revisión guardada${minutes.trim() ? ` con ${minutes} min` : ''}.${read} La próxima toca el ${r.next}.` });
            setNote('');
            setMinutes('');
            router.refresh();
          } else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
        <label className="flex flex-col gap-1 text-sm">
          Nota de la revisión *
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} required placeholder="Qué viste o qué decidiste, en una línea" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Minutos (opcional)
          <Input value={minutes} onChange={(e) => setMinutes(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder="p. ej. 25" />
        </label>
      </div>
      {unreadLabel && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={alsoRead} onChange={(e) => setAlsoRead(e.target.checked)} />
          <span>Dar también por leída{unread.audit && unread.plan ? 's' : ''} {unreadLabel} (ahora sin leer: en Cartera sale «pendiente»).</span>
        </label>
      )}
      <p className="text-xs text-muted-foreground">
        La próxima revisión quedará para el {suggestedNext} ({levelLabel}). Los minutos sirven para saber cuánto cuesta cada cuenta (horas por cuenta).
      </p>
      <Button type="submit" size="sm" disabled={pending || note.trim().length < 3}>
        <CircleCheck aria-hidden /> Marcar revisada
      </Button>
      <Flash msg={msg} />
    </form>
  );
}

const PENDING_KINDS: [string, string][] = [
  ['landing', 'Landing o web'],
  ['acceso', 'Acceso'],
  ['marcar_leads', 'Marcar leads'],
  ['presupuesto', 'Presupuesto'],
  ['textos', 'Aprobar textos'],
  ['datos', 'Datos del negocio'],
  ['otro', 'Otro']
];

/** Punto 6: anotar algo que se pidió al cliente. */
export function AddPendingForm({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('landing');
  const [title, setTitle] = useState('');
  const [askedTo, setAskedTo] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  if (!open)
    return (
      <div className="space-y-1">
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Anotar algo pedido al cliente
        </Button>
        <Flash msg={msg} />
      </div>
    );
  return (
    <form
      className="space-y-2 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addAdsPendingAction(accountId, { kind, title, askedTo: askedTo || null, dueOn: dueOn || null });
          if (r.ok) {
            setMsg({ ok: true, text: 'Anotado. Saldrá en el informe como «lo que necesitamos de ti» hasta que lo marques hecho.' });
            setTitle('');
            setAskedTo('');
            setDueOn('');
            setOpen(false);
            router.refresh();
          } else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Qué es *
          <select className="h-9 rounded-md border bg-transparent px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
            {PENDING_KINDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          A quién (opcional)
          <Input value={askedTo} onChange={(e) => setAskedTo(e.target.value)} maxLength={120} placeholder="Nombre o cargo" />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Qué se le pidió *
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required placeholder="p. ej. Arreglar el formulario de la página de implantes" />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:w-48">
        Para cuándo (opcional)
        <Input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || title.trim().length < 3}>
          <Save aria-hidden /> Anotar
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
      <Flash msg={msg} />
    </form>
  );
}

/** «Hecho», «Descartar» y (U24, tanda 6) «Editar» lo que se pidió al cliente, si se pasa `item`. */
export function PendingButtons({ id, item }: { id: string; item?: { kind: string; title: string; askedTo: string | null; dueOn: string | null } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState(item?.kind ?? 'otro');
  const [title, setTitle] = useState(item?.title ?? '');
  const [askedTo, setAskedTo] = useState(item?.askedTo ?? '');
  const [dueOn, setDueOn] = useState(item?.dueOn ?? '');
  const set = (s: 'hecho' | 'descartado') =>
    start(async () => {
      if (s === 'descartado' && !confirm('¿Descartar este pendiente? Dejará de salir en el informe.')) return;
      const r = await setAdsPendingStatusAction(id, s);
      if (r.ok) router.refresh();
      else setMsg({ ok: false, text: r.error });
    });
  if (editing && item)
    return (
      <form
        className="w-full space-y-2 rounded-lg border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await updateAdsPendingAction(id, { kind, title, askedTo: askedTo || null, dueOn: dueOn || null });
            if (r.ok) {
              setEditing(false);
              setMsg({ ok: true, text: 'Pendiente cambiado.' });
              router.refresh();
            } else setMsg({ ok: false, text: r.error });
          });
        }}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            Qué es *
            <select className="h-9 rounded-md border bg-transparent px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
              {PENDING_KINDS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            A quién (opcional)
            <Input value={askedTo} onChange={(e) => setAskedTo(e.target.value)} maxLength={120} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          Qué se le pidió *
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required />
        </label>
        <label className="flex flex-col gap-1 text-sm sm:w-48">
          Para cuándo (opcional)
          <Input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
        </label>
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={pending || title.trim().length < 3}>
            <Save aria-hidden /> Guardar los cambios
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancelar
          </Button>
        </div>
        <Flash msg={msg} />
      </form>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => set('hecho')}>
        Hecho
      </Button>
      {item && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(true)}>
          Editar
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => set('descartado')}>
        Descartar
      </Button>
      <Flash msg={msg} />
    </span>
  );
}

/** INF-04: borrador del aviso al cliente. «Pasar a aprobación» lo deja en «Para ti»; no se envía solo. */
export function NoticeDraft({ findingId, subject, body, canSend, cannotSend }: { findingId: string; subject: string; body: string; canSend: boolean; cannotSend: string | null }) {
  const [pending, start] = useTransition();
  const [text, setText] = useState(body);
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <div className="space-y-2">
      <p className="text-sm">
        <strong>Asunto:</strong> {subject}
      </p>
      <textarea className={`${area} h-44`} value={text} onChange={(e) => setText(e.target.value)} aria-label="Texto del aviso al cliente" />
      <div className="flex flex-wrap gap-2">
        <CopyButton text={`${subject}\n\n${text}`} />
        <Button
          size="sm"
          disabled={pending || !canSend}
          title={cannotSend ?? undefined}
          onClick={() =>
            start(async () => {
              const r = await sendAdsNoticeAction(findingId, text);
              setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
            })
          }
        >
          <Send aria-hidden /> Pasar a aprobación
        </Button>
      </div>
      {!canSend && cannotSend && <p className="text-xs text-muted-foreground">{cannotSend}</p>}
      <Flash msg={msg} />
    </div>
  );
}

const TIME_KINDS: [string, string][] = [
  ['revision', 'Revisión'],
  ['informe', 'Informe'],
  ['cierre', 'Cierre de mes'],
  ['reunion', 'Reunión con el cliente'],
  ['terminos', 'Lote de términos'],
  ['otro', 'Otro']
];
export function TimeLogForm({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [minutes, setMinutes] = useState('');
  const [kind, setKind] = useState('informe');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await logAdsTimeAction(accountId, Number(minutes), kind, note || null);
          if (r.ok) {
            setMsg({ ok: true, text: `Registrados ${minutes} min.` });
            setMinutes('');
            setNote('');
            router.refresh();
          } else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        Minutos *
        <Input className="w-24" value={minutes} onChange={(e) => setMinutes(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        En qué
        <select className="h-9 rounded-md border bg-transparent px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
          {TIME_KINDS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
        Nota (opcional)
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      </label>
      <Button type="submit" size="sm" disabled={pending || !minutes}>
        <Clock aria-hidden /> Registrar
      </Button>
      <Flash msg={msg} />
    </form>
  );
}

export function RefreshButton({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await refreshAdsRevisionAction(accountId);
            setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
            if (r.ok) router.refresh();
          })
        }
      >
        <RefreshCw aria-hidden /> {pending ? 'Recalculando…' : 'Recalcular ahora'}
      </Button>
      <Flash msg={msg} />
    </span>
  );
}

/**
 * INF-07: cerrar un mes terminado, con la factura (opcional) para cuadrar y una nota.
 * R2: con `blockedReason` (mes en curso, inmaduro o con descargas pendientes) no se puede cerrar, pero la factura y la
 * nota se siguen pudiendo escribir y no se pierden cuando el mes pasa a estar listo.
 */
export function CloseMonthForm({ accountId, month, spend, currency, blockedReason = null }: { accountId: string; month: string; spend: number | null; currency: string | null; blockedReason?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [invoice, setInvoice] = useState('');
  const invoiceNum = parseEsNumber(invoice);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [closed, setClosed] = useState(false);
  // U21 (tanda 6): la factura o la nota escritas y sin cerrar el mes avisan al salir.
  const unsaved = !closed && (invoice.trim() !== '' || notes.trim() !== '');
  useBeforeUnload(unsaved);
  return (
    <form
      className="space-y-2"
      // Tanda 2 del piloto: las pestañas de vista navegan sin recargar (no salta `beforeunload`); con este marcador,
      // `ViewTabs` frena el primer clic y avisa (lib/ads/vistas.ts, `SIN_GUARDAR_ATTR`).
      data-sin-guardar={unsaved ? '' : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        // El botón ya está desactivado; esto cubre cualquier otro envío del formulario, antes de confirmar o llamar al servidor.
        if (pending || blockedReason) return;
        start(async () => {
          if (invoice.trim() && invoiceNum === null) return setMsg({ ok: false, text: 'No se entiende el importe de la factura (p. ej. 1.500,25).' });
          // U21 (tanda 6): cerrar el mes no tiene vuelta atrás, y se dice antes de confirmar.
          if (!confirm(`Se congelarán las cifras del mes${invoiceNum !== null ? ` con la factura ${esEcho(invoiceNum, 'money', currency).slice(2)}` : ''}: ya no se recalcularán y el cierre NO se puede reabrir (ni la factura cambiar después). ¿Cerrar el mes?`)) return;
          const r = await closeAdsMonthAction(accountId, month, invoiceNum, notes || null);
          setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
          if (r.ok) {
            setClosed(true);
            router.refresh();
          }
        });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
        <label className="flex flex-col gap-1 text-sm">
          Factura de Google (opcional)
          <Input value={invoice} onChange={(e) => setInvoice(e.target.value.replace(/[^0-9.,]/g, ''))} inputMode="decimal" placeholder={spend === null ? 'Importe de la factura' : `${formatEs(spend, 2, 2)} ${currency ?? ''}`} />
          {invoice.trim() !== '' && <span className={invoiceNum === null ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{invoiceNum === null ? 'No se entiende la cifra (p. ej. 1.500,25)' : esEcho(invoiceNum, 'money', currency)}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Nota (opcional)
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="p. ej. el cliente pidió compensar en el mes siguiente" />
        </label>
      </div>
      <Button type="submit" size="sm" disabled={pending || !!blockedReason}>
        <Lock aria-hidden /> Cerrar el mes
      </Button>
      {blockedReason && (
        <p role="status" className="text-sm">
          Todavía no se puede cerrar: {blockedReason}
        </p>
      )}
      <p className="text-xs text-muted-foreground">No se puede reabrir: comprueba la factura antes de cerrar.</p>
      <Flash msg={msg} />
    </form>
  );
}

/** INF-03: borrador del informe al cliente. Guardar (se marca «editado»: el recálculo ya no lo pisa) y pasar a aprobación. */
export function ReportEditor({ accountId, month, subject, body, status, canSend, cannotSend, failedDelivery = false }: { accountId: string; month: string; subject: string; body: string; status: string; canSend: boolean; cannotSend: string | null; failedDelivery?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [s, setS] = useState(subject);
  const [b, setB] = useState(body);
  const [msg, setMsg] = useState<Msg>(null);
  const dirty = s !== subject || b !== body;
  const locked = status === 'en_aprobacion' && !failedDelivery;
  // U21 (tanda 6): aviso del navegador al salir con el informe editado sin guardar.
  useBeforeUnload(dirty && !locked);
  return (
    // Tanda 2 del piloto: marcador que lee `ViewTabs` para no cambiar de vista con el informe editado sin guardar.
    <div className="space-y-2" data-sin-guardar={dirty && !locked ? '' : undefined}>
      <label className="flex flex-col gap-1 text-sm">
        Asunto
        <Input value={s} onChange={(e) => setS(e.target.value)} maxLength={300} disabled={locked} />
      </label>
      <textarea className={`${area} h-96 font-mono`} value={b} onChange={(e) => setB(e.target.value)} disabled={locked} aria-label="Texto del informe" />
      <div className="flex flex-wrap gap-2">
        <CopyButton text={`${s}\n\n${b}`} label="Copiar el informe" />
        {!locked && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending || (!dirty && status !== 'sin_guardar' && !failedDelivery)}
            onClick={() =>
              start(async () => {
                const r = await saveAdsReportAction(accountId, month, s, b);
                setMsg(r.ok ? { ok: true, text: 'Borrador guardado. El recálculo diario ya no lo sobrescribe.' } : { ok: false, text: r.error });
                if (r.ok) router.refresh();
              })
            }
          >
            <Save aria-hidden /> Guardar borrador
          </Button>
        )}
        {!locked && (
          <Button
            size="sm"
            disabled={pending || dirty || !canSend || status === 'sin_guardar' || failedDelivery}
            title={dirty ? 'Guarda antes los cambios' : (cannotSend ?? undefined)}
            onClick={() =>
              start(async () => {
                if (!confirm('Administración podrá revisar el informe aquí y en «Para ti». No se enviará hasta su aprobación. ¿Seguir?')) return;
                const r = await sendAdsReportAction(accountId, month);
                setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
                if (r.ok) router.refresh();
              })
            }
          >
            <Send aria-hidden /> Pasar a aprobación
          </Button>
        )}
      </div>
      {status === 'sin_guardar' && <p className="text-xs text-muted-foreground">Vista previa sin guardar: el borrador automático solo se crea cuando los datos del mes están maduros y completos. Si quieres conservar este texto, pulsa «Guardar borrador».</p>}
      {!canSend && cannotSend && <p className="text-xs text-muted-foreground">{cannotSend}</p>}
      <Flash msg={msg} />
    </div>
  );
}
