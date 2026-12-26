// SEO v2 · una tarea en sus tres tamaños: tarjeta que manda, fila y panel abierto. Presentación pura.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Caja, Chip, ChipBorde, boton, type Tono } from '@/components/ui/piezas';
import { cn } from '@/lib/utils';
import { CONFIDENCE_LABEL, EVENT_LABEL, LEVEL_LABEL, WAIT_LABEL, type Confidence, type Level } from '@/lib/seo/tareas/rules';
import type { TaskEventView, TaskView } from '@/lib/seo/tareas/tareas';
import { Responsable, Respuestas } from './respuestas';

const TONO: Record<Confidence, Tono> = { confirmado: 'bien', probable: 'aviso', por_comprobar: 'info' };
export const minutos = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);
export const dia = (ymd: string) => new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const hrefTarea = (t: Pick<TaskView, 'id' | 'projectId'>) => `/dashboard/projects/${t.projectId}/tareas?tarea=${t.id}`;

export function Meta({ t, sinCliente }: { t: TaskView; sinCliente?: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <Chip tono={TONO[t.confidence as Confidence] ?? 'neutro'}>{CONFIDENCE_LABEL[t.confidence as Confidence] ?? t.confidence}</Chip>
      {!sinCliente && <span className="font-semibold text-foreground">{t.projectName}</span>}
      <ChipBorde>{LEVEL_LABEL[t.level as Level] ?? t.level}</ChipBorde>
      <span>{minutos(t.minutes)}</span>
      {t.returns > 0 && <Chip tono="mal">Ha vuelto{t.returns > 1 ? ` ${t.returns} veces` : ''}</Chip>}
      {t.dueOn && <span>Para el {dia(t.dueOn)}</span>}
    </p>
  );
}

export function TareaFila({ t, n, activa, sinCliente }: { t: TaskView; n?: number; activa?: boolean; sinCliente?: boolean }) {
  return (
    <Link href={hrefTarea(t)} aria-current={activa ? 'true' : undefined} className={cn('flex gap-3 rounded-xl border bg-card p-4 hover:border-input focus-visible:outline-2 focus-visible:outline-ring', activa && 'border-brand')}>
      {n !== undefined && <span className="text-sm font-semibold text-muted-foreground tabular-nums">{n}</span>}
      <span className="min-w-0 space-y-1.5">
        <span className="block font-semibold text-pretty [overflow-wrap:anywhere]">{t.title}</span>
        <Meta t={t} sinCliente={sinCliente} />
      </span>
    </Link>
  );
}

const Bloque = ({ titulo, foco, children }: { titulo: string; foco?: boolean; children: ReactNode }) => (
  <section className={cn('space-y-2 rounded-xl border p-4', foco ? 'border-brand' : 'bg-muted/40')}>
    <h3 className="text-base font-semibold">{titulo}</h3>
    {children}
  </section>
);
const esUrl = (s: string) => /^https?:\/\//i.test(s);
function Pruebas({ t }: { t: TaskView }) {
  if (!t.evidence.length) return null;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm [overflow-wrap:anywhere]">
      {t.evidence.map((e, i) => (
        <li key={i} className={e.confirmed ? undefined : 'text-muted-foreground'}>
          {esUrl(e.text) ? <a href={e.text} target="_blank" rel="noreferrer" className="underline underline-offset-2">{e.text.replace(/^https?:\/\//, '')}</a> : e.text}
          {!e.confirmed && ' · por confirmar'}
        </li>
      ))}
    </ul>
  );
}

/** La primera de Mi día: lo justo para decidir si se abre. */
export function TareaFoco({ t, canEdit }: { t: TaskView; canEdit: boolean }) {
  return (
    <Caja tono="foco" aria-label={`Empieza por aquí: ${t.title}`} className="space-y-4">
      <div className="space-y-2">
        <Meta t={t} />
        <h2 className="text-xl leading-snug font-bold text-pretty [overflow-wrap:anywhere]">{t.title}</h2>
        <p className="text-base">{t.why}</p>
        <p className="text-sm font-medium text-success">{t.gain}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><h3 className="text-sm font-semibold">Cómo lo sabe Brain</h3>{t.evidence.length ? <Pruebas t={{ ...t, evidence: t.evidence.slice(0, 3) }} /> : <p className="text-sm text-muted-foreground">Sale del trabajo aprobado.</p>}</div>
        <div className="space-y-1.5"><h3 className="text-sm font-semibold">Ya está preparado</h3><Preparado t={t} /></div>
      </div>
      <div className="flex flex-wrap gap-2 border-t pt-4"><Link href={hrefTarea(t)} className={boton('principal')}>Abrir la tarea</Link></div>
      {canEdit && <details className="text-sm"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Responder sin abrirla</summary><div className="pt-2"><Respuestas taskId={t.id} status={t.status} conEncargo={Boolean(t.requestRef)} /></div></details>}
    </Caja>
  );
}
function Preparado({ t }: { t: TaskView }) {
  return (
    <ul className="space-y-1 text-sm">
      {t.prepared.map((p, i) => <li key={i}>{p.href ? <Link href={p.href} className="inline-flex min-h-11 items-center font-medium underline underline-offset-2">{p.label}</Link> : p.label}</li>)}
      {t.requestUrl && <li><a href={t.requestUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-medium underline underline-offset-2">Encargo en ClickUp</a></li>}
    </ul>
  );
}

const CIERRE: Record<string, string> = { hecha: 'Hecha. Brain la comprobará', verificada: 'Comprobada: está bien', no_problema: 'Marcada como «no es un problema»', cerrada: 'Cerrada' };
export function TareaPanel({ t, eventos, personas, canEdit }: { t: TaskView; eventos: TaskEventView[]; personas: { id: string; name: string }[]; canEdit: boolean }) {
  const abierta = t.status === 'pendiente' || t.status === 'esperando';
  return (
    <Caja aria-label={`Tarea: ${t.title}`} className="space-y-4">
      <div className="space-y-2">
        <Meta t={t} sinCliente />
        <h2 className="text-xl leading-snug font-bold text-pretty [overflow-wrap:anywhere]">{t.title}</h2>
        {t.status === 'esperando' && <p className="text-sm text-info">{WAIT_LABEL[t.waitReason ?? ''] ?? 'Esperando'}{t.waitUntil ? ` hasta el ${dia(t.waitUntil)}` : ''}</p>}
        {!abierta && <p className="text-sm text-muted-foreground">{CIERRE[t.status]}{t.status === 'hecha' && t.verifyOn ? ` el ${dia(t.verifyOn)}` : ''}</p>}
      </div>
      <Bloque titulo="1 · Qué pasa y por qué importa"><p className="text-sm">{t.why}</p><Pruebas t={t} /></Bloque>
      <Bloque titulo="2 · Qué ganamos"><p className="text-sm">{t.gain}</p></Bloque>
      <Bloque foco={abierta} titulo="3 · Hazlo así">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm [overflow-wrap:anywhere]">{t.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        <Preparado t={t} />
      </Bloque>
      <Bloque titulo="4 · Cómo sabes que está bien"><p className="text-sm">{t.doneWhen}</p></Bloque>
      {canEdit ? (
        <div className="space-y-4 border-t pt-4">
          <Respuestas taskId={t.id} status={t.status} conEncargo={Boolean(t.requestRef)} />
          <Responsable taskId={t.id} actual={t.assigneeId} personas={personas} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Responsable: {t.assigneeName ?? 'sin asignar'}. Responder necesita permiso de edición.</p>
      )}
      {eventos.length > 0 && (
        <details className="text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Historial · {eventos.length}</summary>
          <ul className="space-y-1.5 text-muted-foreground">{eventos.map((e, i) => <li key={i}>{new Date(e.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' })} · {EVENT_LABEL[e.kind] ?? e.kind} · {e.byName}{e.note ? `: ${e.note}` : ''}</li>)}</ul>
        </details>
      )}
    </Caja>
  );
}
