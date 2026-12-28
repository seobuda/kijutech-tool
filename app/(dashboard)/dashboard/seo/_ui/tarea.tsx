// SEO v2 · una tarea en sus tres tamaños: tarjeta que manda, fila y panel abierto. Presentación pura.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Caja, Chip, ChipBorde, boton, type Tono } from '@/components/ui/piezas';
import { cn } from '@/lib/utils';
import { CONFIDENCE_LABEL, EVENT_LABEL, LEVEL_LABEL, WAIT_LABEL, type Confidence, type Level, type TaskOrigin } from '@/lib/seo/tareas/rules';
import type { TaskEventView, TaskView } from '@/lib/seo/tareas/tareas';
import { minutos } from './minutos';
import { partesDeNota } from '@/lib/seo/tareas/comprobar-rules';
import { Comprobando, TrasComprobar } from './comprobacion';
import { Contestar, Responsable, Respuestas } from './respuestas';

const TONO: Record<Confidence, Tono> = { confirmado: 'bien', probable: 'aviso', por_comprobar: 'info' };
export { minutos };
export const dia = (ymd: string) => new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const hrefTarea = (t: Pick<TaskView, 'id' | 'projectId'>) => `/dashboard/projects/${t.projectId}/tareas?tarea=${t.id}`;

/** Recién hecha y sin resultado: Brain está en ello. Pasado un rato, lo recoge la pasada de cada media hora. */
export const comprobandose = (t: Pick<TaskView, 'status' | 'check' | 'doneAt'>) => t.status === 'hecha' && !t.check && Boolean(t.doneAt) && Date.now() - Date.parse(t.doneAt!) < 10 * 60_000;
export const leFalta = (t: Pick<TaskView, 'status' | 'check'>) => t.status === 'pendiente' && t.check?.kind === 'falta';
const resultado = (t: TaskView): { l: string; t: Tono } | undefined =>
  t.status !== 'hecha' ? (t.status === 'verificada' && t.end?.kind === 'dada_por_buena' ? { l: 'Dada por buena', t: 'neutro' } : RESULTADO[t.status])
  : comprobandose(t) ? { l: 'Comprobando', t: 'info' }
  : t.check?.kind === 'sin_leer' ? { l: 'Sin respuesta', t: 'aviso' }
  : { l: 'Hecha', t: 'info' };
/** Quién la terminó y cuándo. */
const FIN: Record<string, (quien: string) => string> = { hecha: (q) => `La hizo ${q}`, encargo_cerrado: () => 'Su encargo se cerró en ClickUp', cerrada_sola: () => 'Brain dejó de ver el problema', no_problema: (q) => `${q} dijo que no era un problema`, dada_por_buena: (q) => `${q} la dio por buena`, verificada: (q) => `${q} la dio por buena`, apuesta_retirada: () => 'Salió de la estrategia', pasa_estrategia: () => 'Pasó a la estrategia', programa_parado: () => 'Se pausó el programa de reseñas', sin_comprobacion: () => 'Cerrada: Brain no puede comprobarla' };
export function Fin({ t, completo }: { t: TaskView; /** Con el motivo y el tiempo, en la tarea abierta. */ completo?: boolean }) {
  const f = t.end && FIN[t.end.kind];
  if (!t.end || !f) return null;
  return <span className="block text-sm text-muted-foreground">{f(t.end.byName)} · {new Date(t.end.at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' })}{completo && t.actualMinutes ? ` · tardó ${minutos(t.actualMinutes)}` : ''}{completo && t.end.note ? `: «${t.end.note}»` : ''}</span>;
}

const RESULTADO: Record<string, { l: string; t: Tono }> = { verificada: { l: 'Comprobada', t: 'bien' }, no_problema: { l: 'No era un problema', t: 'neutro' }, cerrada: { l: 'Cerrada', t: 'neutro' } };
export const espera = (t: TaskView) => `${WAIT_LABEL[t.waitReason ?? ''] ?? 'Esperando'}${t.waitUntil && t.waitReason !== 'atascado' ? ` hasta el ${dia(t.waitUntil)}` : ''}`;

export function Meta({ t, sinCliente, conResponsable }: { t: TaskView; sinCliente?: boolean; conResponsable?: boolean }) {
  const r = resultado(t);
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      {leFalta(t) && <Chip tono="mal">Falta algo</Chip>}
      {!r && <Chip tono={TONO[t.confidence as Confidence] ?? 'neutro'}>{CONFIDENCE_LABEL[t.confidence as Confidence] ?? t.confidence}</Chip>}
      {!sinCliente && <span className="font-semibold text-foreground">{t.projectName}</span>}
      <ChipBorde>{LEVEL_LABEL[t.level as Level] ?? t.level}</ChipBorde>
      <span>{minutos(t.minutes)}</span>
      {t.returns > 0 && <Chip tono="mal">Ha vuelto{t.returns > 1 ? ` ${t.returns} veces` : ''}</Chip>}
      {t.dueOn && <span>Para el {dia(t.dueOn)}</span>}
      {!t.assigneeId ? <Chip tono="aviso">Sin asignar</Chip> : conResponsable && t.assigneeName ? <span>{t.assigneeName}</span> : null}
      {t.status === 'esperando' && <Chip tono={t.waitReason === 'atascado' ? 'mal' : 'info'}>{espera(t)}</Chip>}
      {r && <Chip tono={r.t}>{r.l}</Chip>}
      {t.status === 'hecha' && !t.check && !comprobandose(t) && t.verifyOn && <span>Se comprueba el {dia(t.verifyOn)}</span>}
    </p>
  );
}

export const ORIGEN: Record<TaskOrigin, string> = { plan: 'Arreglos', hallazgo: 'Arreglos', solape: 'Páginas que se pisan', enlaces: 'Enlaces', articulo: 'Artículo', novedad: 'Novedad de Google', ensayo: 'Ensayo' };
/** Para qué sirve: su apuesta y el objetivo. Sin apuesta, de dónde sale. */
export function ParaQue({ t, corto }: { t: TaskView; corto?: boolean }) {
  if (!t.purpose) return <span className="block text-sm text-muted-foreground">{t.technique === 'campana_resenas' ? 'Reseñas' : (ORIGEN[t.origin as TaskOrigin] ?? 'Tarea suelta')}</span>;
  return <span className="block text-sm text-pretty text-muted-foreground [overflow-wrap:anywhere]">Para <strong className="font-semibold text-foreground">{t.purpose.bet}</strong>{!corto && t.purpose.goal && <> y llegar a: {t.purpose.goal}</>}</span>;
}

export function TareaFila({ t, n, activa, sinCliente, conResponsable }: { t: TaskView; n?: number; activa?: boolean; sinCliente?: boolean; conResponsable?: boolean }) {
  return (
    <Link href={hrefTarea(t)} aria-current={activa ? 'true' : undefined} className={cn('flex gap-3 rounded-xl border bg-card p-4 hover:border-input focus-visible:outline-2 focus-visible:outline-ring', activa && 'border-brand')}>
      {n !== undefined && <span className="text-sm font-semibold text-muted-foreground tabular-nums">{n}</span>}
      <span className="min-w-0 space-y-1.5">
        <span className="block font-semibold text-pretty [overflow-wrap:anywhere]">{t.title}</span>
        <ParaQue t={t} corto />
        <Fin t={t} />
        <Meta t={t} sinCliente={sinCliente} conResponsable={conResponsable} />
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
        <ParaQue t={t} />
        <p className="text-base">{t.why}</p>
        <p className="text-sm font-medium">{t.gain}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><h3 className="text-sm font-semibold">Cómo lo sabe Brain</h3>{t.evidence.length ? <Pruebas t={{ ...t, evidence: t.evidence.slice(0, 3) }} /> : <p className="text-sm text-muted-foreground">Sale del trabajo aprobado.</p>}</div>
        <div className="space-y-1.5"><h3 className="text-sm font-semibold">Ya está preparado</h3><Preparado t={t} /></div>
      </div>
      <div className="flex flex-wrap gap-2 border-t pt-4"><Link href={hrefTarea(t)} className={boton('principal')}>Abrir la tarea</Link></div>
      {canEdit && <details className="text-sm"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Responder sin abrirla</summary><div className="pt-2"><Respuestas taskId={t.id} status={t.status} conEncargo={Boolean(t.requestRef)} minutes={t.minutes} /></div></details>}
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

const tituloDe = (kind: string) => (kind === 'falta' ? 'Todavía falta algo' : kind === 'verificada' ? 'Comprobada: está bien' : kind === 'sin_leer' ? 'La web no respondió' : 'Brain no puede verlo');
/** Para el lector de pantalla: va fuera del panel, que se rehace con cada resultado. */
export const anuncio = (t: TaskView) => (comprobandose(t) ? 'Brain lo está comprobando' : t.check ? `${tituloDe(t.check.kind)}. ${partesDeNota(t.check.note).resumen}` : '');

/** Lo que Brain ha visto en la web, con lo que falta una cosa debajo de otra. */
function Comprobacion({ t, canEdit }: { t: TaskView; canEdit: boolean }) {
  if (comprobandose(t)) return <Bloque foco titulo="Brain lo está comprobando"><Comprobando enfocar /></Bloque>;
  if (!t.check) return null;
  const { resumen, faltan } = partesDeNota(t.check.note);
  const falta = t.check.kind === 'falta';
  const titulo = tituloDe(t.check.kind);
  return (
    <Bloque foco={falta} titulo={titulo}>
      <p className="text-sm text-muted-foreground">{new Date(t.check.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' })}</p>
      {resumen && <p className="text-sm [overflow-wrap:anywhere]">{resumen}</p>}
      {faltan.length > 0 && <ul className="list-disc space-y-1.5 pl-5 text-base [overflow-wrap:anywhere]">{faltan.map((f, i) => <li key={i}>{f}</li>)}</ul>}
      {canEdit && (falta || t.check.kind !== 'verificada') && <TrasComprobar key={t.check.at} taskId={t.id} status={t.status} aceptar={t.origin !== 'articulo'} repetir={t.check.kind !== 'sin_ver'} quedarse={hrefTarea(t)} />}
      {t.status !== 'pendiente' && <Link href={`/dashboard/projects/${t.projectId}/tareas`} className={boton(t.check.kind === 'sin_leer' ? 'secundario' : 'principal')}>Seguir con la siguiente</Link>}
    </Bloque>
  );
}

const CIERRE: Record<string, string> = { hecha: 'Hecha', verificada: 'Terminada', no_problema: 'Marcada como «no es un problema»', cerrada: 'Cerrada' };
export function TareaPanel({ t, eventos, personas, canEdit }: { t: TaskView; eventos: TaskEventView[]; personas: { id: string; name: string }[]; canEdit: boolean }) {
  const abierta = t.status === 'pendiente' || t.status === 'esperando';
  // La duda abierta, o la respuesta mientras la tarea siga por hacer (el historial viene de lo último a lo primero).
  const duda = eventos.find((e) => e.kind === 'atascado' || e.kind === 'respondida');
  const atascada = t.status === 'esperando' && t.waitReason === 'atascado';
  return (
    <Caja aria-label={`Tarea: ${t.title}`} className="space-y-4">
      <div className="space-y-2">
        <Meta t={t} sinCliente />
        <h2 className="text-xl leading-snug font-bold text-pretty [overflow-wrap:anywhere]">{t.title}</h2>
        <ParaQue t={t} />
        {!abierta && !(t.end && FIN[t.end.kind]) && <p className="text-sm text-muted-foreground">{CIERRE[t.status]}{t.actualMinutes ? ` · tardó ${minutos(t.actualMinutes)}` : ''}</p>}
        <Fin t={t} completo />
      </div>
      <Comprobacion t={t} canEdit={canEdit} />
      {atascada && (
        <Bloque foco titulo={duda?.kind === 'atascado' ? `${duda.byName} pide ayuda` : 'Piden ayuda'}>
          {duda?.note && <p className="text-base [overflow-wrap:anywhere]">«{duda.note}»</p>}
          {canEdit && <Contestar taskId={t.id} />}
        </Bloque>
      )}
      {t.status === 'pendiente' && duda?.kind === 'respondida' && <Bloque foco titulo={`Respuesta de ${duda.byName}`}><p className="text-base [overflow-wrap:anywhere]">{duda.note}</p></Bloque>}
      <Bloque titulo="1 · Qué pasa y por qué importa"><p className="text-sm">{t.why}</p><Pruebas t={t} /></Bloque>
      <Bloque titulo="2 · Qué ganamos"><p className="text-sm">{t.gain}</p></Bloque>
      <Bloque foco={abierta && !atascada && !leFalta(t)} titulo="3 · Hazlo así">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm [overflow-wrap:anywhere]">{t.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        <Preparado t={t} />
      </Bloque>
      <Bloque titulo="4 · Cómo sabes que está bien"><p className="text-sm">{t.doneWhen}</p></Bloque>
      {canEdit ? (
        <div className="space-y-4 border-t pt-4">
          <Respuestas taskId={t.id} status={t.status} conEncargo={Boolean(t.requestRef)} minutes={t.minutes} quedarse={hrefTarea(t)} falta={leFalta(t)} />
          <Responsable taskId={t.id} actual={t.assigneeId} personas={personas} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Responsable: {t.assigneeName ?? 'sin asignar'}. Responder necesita permiso de edición.</p>
      )}
      <details className="text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Qué significan las etiquetas</summary>
        <dl className="grid gap-2 text-muted-foreground">
          <div><dt className="font-semibold text-foreground">Confirmado, probable o por comprobar</dt><dd>Cuánto se fía Brain: dato medido, indicio o sospecha.</dd></div>
          <div><dt className="font-semibold text-foreground">Quién decide</dt><dd>Hazlo tú, pide que alguien lo revise o espera al responsable.</dd></div>
        </dl>
      </details>
      {eventos.length > 0 && (
        <details className="text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Historial · {eventos.length}</summary>
          <ul className="space-y-1.5 text-muted-foreground">{eventos.map((e, i) => <li key={i}>{new Date(e.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' })} · {EVENT_LABEL[e.kind] ?? e.kind} · {e.byName}{e.note ? `: ${e.note.replace(/\n- /g, ' ')}` : ''}</li>)}</ul>
        </details>
      )}
    </Caja>
  );
}
