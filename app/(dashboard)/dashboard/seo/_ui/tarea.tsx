// SEO · traduce una tarea de SEO a las piezas comunes de tareas (components/tareas): su fila y su ficha. Presentación pura.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Chip, boton, type Tono } from '@/components/ui/piezas';
import { cn } from '@/lib/utils';
import { Actividad } from '@/components/tareas/actividad';
import { Checklist } from '@/components/tareas/checklist';
import { FichaTarea } from '@/components/tareas/ficha';
import { formatoFecha } from '@/components/tareas/formato';
import { Prioridad, TipoIcono } from '@/components/tareas/iconos';
import { TIPO_LABEL, type FilaTarea, type PuntoTarea } from '@/components/tareas/tipos';
import { partesDeNota } from '@/lib/seo/tareas/comprobar-rules';
import { guiaDe, tipoDe } from '@/lib/seo/tareas/guia';
import { DESMARCADO, EVENT_LABEL, LEVEL_LABEL, avanceDe, madridToday, puntoHecho, sinMarcar, type Level, type TaskOrigin } from '@/lib/seo/tareas/rules';
import type { TaskEventView, TaskView } from '@/lib/seo/tareas/tareas';
import { commentTaskAction, markPointAction } from '@/lib/seo/tareas-actions';
import { minutos } from './minutos';
import { Comprobando, TrasComprobar } from './comprobacion';
import { BrainTarea } from './brain';
import { Contestar, Responsable, Respuestas } from './respuestas';
import type { EjecucionTarea } from '@/lib/seo/tareas/ejecucion';

export { minutos };
export const dia = (ymd: string) => new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const hrefTarea = (t: Pick<TaskView, 'id' | 'projectId'>) => `/dashboard/projects/${t.projectId}/tareas?tarea=${t.id}`;
const cuando = (iso: string) => new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' });

/** Recién hecha y sin resultado: Brain está en ello. Pasado un rato, lo recoge la pasada de cada media hora. */
export const comprobandose = (t: Pick<TaskView, 'status' | 'check' | 'doneAt'>) => t.status === 'hecha' && !t.check && Boolean(t.doneAt) && Date.now() - Date.parse(t.doneAt!) < 10 * 60_000;
export const leFalta = (t: Pick<TaskView, 'status' | 'check'>) => t.status === 'pendiente' && t.check?.kind === 'falta';
const abierta = (t: Pick<TaskView, 'status'>) => t.status === 'pendiente' || t.status === 'esperando';
/** El día en que se terminó, en Madrid. */
export const terminadaEl = (t: Pick<TaskView, 'doneAt' | 'updatedAt'>) => madridToday(new Date(t.doneAt ?? t.updatedAt));
/** Corto: el grupo ya dice «Esperando». */
const espera = (t: TaskView) => {
  const hasta = t.waitUntil ? dia(t.waitUntil) : null;
  return t.waitReason === 'atascado' ? 'Ayuda pedida' : t.waitReason === 'cliente' ? `Cliente${hasta ? ` · ${hasta}` : ''}` : hasta ? `Hasta el ${hasta}` : 'Aplazada';
};

/** Lo que la fila no dice por su grupo. */
const CON_BRAIN: Record<string, { texto: string; tono: Tono }> = { programada: { texto: 'Brain: programada', tono: 'info' }, preparando: { texto: 'Brain trabajando', tono: 'info' }, aplicando: { texto: 'Brain trabajando', tono: 'info' }, deshaciendo: { texto: 'Brain deshaciendo', tono: 'info' }, lista: { texto: 'Pendiente de aprobar', tono: 'aviso' }, por_revisar: { texto: 'Pendiente de revisar', tono: 'aviso' }, pausada: { texto: 'Brain se ha parado', tono: 'mal' } };
export function estadoDe(t: TaskView): { texto: string; tono: Tono } | null {
  if (abierta(t) && t.execState && CON_BRAIN[t.execState]) return CON_BRAIN[t.execState];
  if (t.status === 'esperando') return { texto: espera(t), tono: t.waitReason === 'atascado' ? 'mal' : 'info' };
  if (t.status === 'pendiente') return leFalta(t) ? { texto: 'Falta algo', tono: 'mal' } : t.returns > 0 ? { texto: t.returns > 1 ? `Ha vuelto ${t.returns} veces` : 'Ha vuelto', tono: 'mal' } : null;
  if (t.status === 'verificada') return t.end?.kind === 'dada_por_buena' ? { texto: 'Dada por buena', tono: 'neutro' } : { texto: 'Comprobada', tono: 'bien' };
  if (t.status === 'no_problema') return { texto: 'No era un problema', tono: 'neutro' };
  if (t.status === 'cerrada') return { texto: 'Cerrada', tono: 'neutro' };
  return comprobandose(t) ? { texto: 'Comprobando', tono: 'info' } : t.check?.kind === 'sin_leer' ? { texto: 'La web no respondió', tono: 'aviso' } : { texto: 'Sin comprobar', tono: 'neutro' };
}
export function filaDe(t: TaskView, href: string, today: string): FilaTarea {
  const lista = !abierta(t);
  return { id: t.id, titulo: t.title, cliente: t.projectName, tipo: tipoDe(t.origin, t.technique), quien: t.assigneeName, fecha: lista ? terminadaEl(t) : t.dueOn, vencida: !lista && Boolean(t.dueOn && t.dueOn < today), prioridad: t.priority, avance: avanceDe(t), estado: estadoDe(t), href, lista, minutos: t.minutes };
}

/** Quién la terminó y cuándo. */
const FIN: Record<string, (quien: string) => string> = { hecha: (q) => `La hizo ${q}`, encargo_cerrado: () => 'Su encargo se cerró en ClickUp', cerrada_sola: () => 'Brain dejó de ver el problema', no_problema: (q) => `${q} dijo que no era un problema`, dada_por_buena: (q) => `${q} la dio por buena`, verificada: (q) => `${q} la dio por buena`, apuesta_retirada: () => 'Salió de la estrategia', pasa_estrategia: () => 'Pasó a la estrategia', programa_parado: () => 'Se pausó el programa de reseñas', sin_comprobacion: () => 'Cerrada: Brain no puede comprobarla' };
function Fin({ t }: { t: TaskView }) {
  const f = t.end && FIN[t.end.kind];
  if (!t.end || !f) return null;
  return <p className="text-sm text-muted-foreground">{f(t.end.byName)} · {formatoFecha(madridToday(new Date(t.end.at)))}{t.actualMinutes ? ` · tardó ${minutos(t.actualMinutes)}` : ''}{t.end.note ? `: «${t.end.note}»` : ''}</p>;
}

export const ORIGEN: Record<TaskOrigin, string> = { plan: 'Arreglos', hallazgo: 'Arreglos', solape: 'Páginas que se pisan', enlaces: 'Enlaces', articulo: 'Artículo', novedad: 'Novedad de Google', ensayo: 'Ensayo' };
/** Su apuesta. Sin apuesta, de dónde sale: no todo son «Arreglos». */
export const sirvePara = (t: Pick<TaskView, 'origin' | 'purpose'> & { technique?: string | null }) => t.purpose?.bet ?? (t.technique === 'campana_resenas' ? 'Reseñas' : (ORIGEN[t.origin as TaskOrigin] ?? 'Tarea suelta'));

const Bloque = ({ titulo, foco, children }: { titulo: string; foco?: boolean; children: ReactNode }) => (
  <section className={cn('space-y-2 rounded-xl border p-4', foco ? 'border-brand' : 'bg-muted/40')}>
    <h3 className="text-base font-semibold">{titulo}</h3>
    {children}
  </section>
);
const esUrl = (s: string) => /^https?:\/\//i.test(s);
/** Cómo lo sabe Brain. Las páginas del checklist y lo que ya dicen el texto o la certeza no se repiten. */
function Pruebas({ t, que }: { t: TaskView; que: string }) {
  const enPuntos = new Set(t.points.map((p) => p.url));
  const yaDicho = (s: string) => { const n = s.match(/^([\d.,]+) impresiones en 90 días/)?.[1]; return Boolean(n && que.includes(n)); };
  const pruebas = t.evidence.filter((e) => !enPuntos.has(e.text) && !(t.points.length && /^y \d+ páginas más$/.test(e.text)) && !/^Sin datos de Search Console/.test(e.text) && !yaDicho(e.text));
  if (!pruebas.length) return null;
  return (
    <ul aria-label="Cómo lo sabe Brain" className="list-disc space-y-1 pl-5 text-sm [overflow-wrap:anywhere]">
      {pruebas.map((e, i) => (
        <li key={i} className={e.confirmed ? undefined : 'text-muted-foreground'}>
          {esUrl(e.text) ? <a href={e.text} target="_blank" rel="noreferrer" className="underline underline-offset-2">{e.text.replace(/^https?:\/\//, '')}</a> : e.text}
          {!e.confirmed && ' · por confirmar'}
        </li>
      ))}
    </ul>
  );
}
function Preparado({ t }: { t: TaskView }) {
  if (!t.prepared.length && !t.requestUrl) return null;
  const cls = 'inline-flex min-h-11 items-center font-medium underline underline-offset-2';
  return (
    <ul className="flex flex-wrap gap-x-6 text-sm">
      {t.prepared.map((p, i) => <li key={i}>{p.href ? <Link href={p.href} className={cls}>{p.label}</Link> : p.label}</li>)}
      {t.requestUrl && <li><a href={t.requestUrl} target="_blank" rel="noreferrer" className={cls}>Encargo en ClickUp</a></li>}
    </ul>
  );
}

const tituloDe = (kind: string) => (kind === 'falta' ? 'Todavía falta algo' : kind === 'verificada' ? 'Comprobada: está bien' : kind === 'sin_leer' ? 'La web no respondió' : 'Brain no puede verlo');
/** Para el lector de pantalla: va fuera de la ficha, que se rehace con cada resultado. */
export const anuncio = (t: TaskView) => (comprobandose(t) ? 'Brain lo está comprobando' : t.check ? `${tituloDe(t.check.kind)}. ${partesDeNota(t.check.note).resumen}` : '');

/** Lo que Brain ha visto en la web. Lo que el checklist ya señala punto a punto no se repite aquí. */
function Comprobacion({ t, canEdit, siguiente }: { t: TaskView; canEdit: boolean; siguiente: string | null }) {
  const seguir = !abierta(t) && siguiente && <Link href={siguiente} scroll={false} className={boton('secundario')}>Seguir con la siguiente</Link>;
  if (comprobandose(t)) return <Bloque foco titulo="Brain lo está comprobando"><Comprobando enfocar />{seguir}</Bloque>;
  if (!t.check) return seguir || null;
  const { resumen, faltan } = partesDeNota(t.check.note);
  const falta = t.check.kind === 'falta';
  const enPuntos = falta && t.points.some((p) => { const f = t.marks[p.key]?.falta; return f && f !== DESMARCADO; });
  return (
    <Bloque foco={falta} titulo={tituloDe(t.check.kind)}>
      <p className="text-sm text-muted-foreground">{cuando(t.check.at)}</p>
      {(resumen || enPuntos) && <p className="text-sm [overflow-wrap:anywhere]">{enPuntos ? `${resumen.replace(/ ?Falta:$/, '')} Lo que falta está marcado en el checklist.`.trim() : resumen}</p>}
      {!enPuntos && faltan.length > 0 && <ul className="list-disc space-y-1.5 pl-5 text-sm [overflow-wrap:anywhere]">{faltan.map((f, i) => <li key={i}>{f}</li>)}</ul>}
      {canEdit && t.check.kind !== 'verificada' && <TrasComprobar key={t.check.at} taskId={t.id} status={t.status} aceptar={t.origin !== 'articulo'} repetir={t.check.kind !== 'sin_ver'} />}
      {seguir}
    </Bloque>
  );
}

const ESTADO: Record<string, string> = { pendiente: 'Pendiente', esperando: 'Esperando' };
/** Lo que escribió una persona se lee como un comentario, también si va con una respuesta. */
const CONVERSACION = new Set(['comentario', 'atascado', 'respondida', 'cliente', 'no_problema', 'dada_por_buena']);
/** La página de destino, si la tarea va de una sola. */
const destinoDe = (t: TaskView) => {
  const url = t.origin === 'enlaces' ? t.dedupeKey.slice('enlaces:'.length) : t.origin === 'plan' && (t.urls.length === 1 || (t.technique === 'enlazado_interno' && t.steps.some((s) => /^En \S+, enlaza hacia /.test(s)))) ? t.urls[0] : null;
  return url ? { url, titulo: null } : null;
};

export function FichaSeo({ t, eventos, personas, canEdit, siguiente, terminar, brain, puedeEncargar, direccion }: { /** Lo que Brain puede hacer o ha hecho. */ brain: EjecucionTarea | null; puedeEncargar: boolean; direccion: string | null; t: TaskView; eventos: TaskEventView[]; personas: { id: string; name: string }[]; canEdit: boolean; /** Dirección de la siguiente tarea pendiente. */ siguiente: string | null; /** Llega del círculo de la lista con puntos sin marcar. */ terminar?: string }) {
  const puntos: PuntoTarea[] = t.points.map((p) => {
    const m = t.marks[p.key];
    const quitada = m?.falta === DESMARCADO;
    return { clave: p.key, texto: p.text, detalle: p.detail ?? null, url: p.url ?? null, hecho: puntoHecho(t, p.key), falta: abierta(t) && !quitada ? (m?.falta ?? null) : null, nota: !abierta(t) ? null : quitada ? m!.falta! : m?.sola ? 'Brain ha visto que ya está arreglado' : null };
  });
  const tipo = tipoDe(t.origin, t.technique);
  const guia = guiaDe({ origin: t.origin, technique: t.technique ?? null, dedupeKey: t.dedupeKey, title: t.title, why: t.why, gain: t.gain, steps: t.steps, doneWhen: t.doneWhen, evidence: t.evidence, confidence: t.confidence, puntos: t.points.map((p) => ({ url: p.url ?? null })), destino: destinoDe(t), purpose: t.purpose ? { bet: t.purpose.bet, goal: t.purpose.goal } : null });
  // La duda abierta, o la respuesta mientras la tarea siga por hacer (el historial viene de lo último a lo primero).
  const duda = eventos.find((e) => e.kind === 'atascado' || e.kind === 'respondida');
  const atascada = t.status === 'esperando' && t.waitReason === 'atascado';
  const estado = estadoDe(t);
  return (
    <FichaTarea
      titulo={t.title}
      tipo={tipo}
      guia={guia}
      propiedades={[
        { etiqueta: 'Estado', valor: <span className="flex flex-wrap items-center gap-1.5">{ESTADO[t.status] ?? 'Listo'}{estado && <span className="[&>span]:whitespace-normal"><Chip tono={estado.tono}>{estado.texto}</Chip></span>}</span> },
        ...(puntos.length > 1 ? [{ etiqueta: 'Avance', valor: `${puntos.filter((p) => p.hecho).length} de ${puntos.length}` }] : []),
        { etiqueta: 'Responsable', valor: canEdit ? <Responsable taskId={t.id} actual={t.assigneeId} personas={personas} /> : (t.assigneeName ?? 'Sin asignar') },
        { etiqueta: 'Fecha', valor: formatoFecha(t.dueOn) },
        { etiqueta: 'Prioridad', valor: <Prioridad n={t.priority} /> },
        { etiqueta: 'Tipo', valor: <TipoIcono tipo={tipo} /> },
        { etiqueta: 'Tiempo previsto', valor: minutos(t.minutes) },
        ...(sirvePara(t) !== TIPO_LABEL[tipo] ? [{ etiqueta: 'Sirve para', valor: sirvePara(t) }] : []),
        ...(t.level !== 'tu' ? [{ etiqueta: 'Quién decide', valor: LEVEL_LABEL[t.level as Level] ?? t.level }] : [])
      ]}
      avisos={
        <div className="space-y-3 empty:hidden">
          {brain && <BrainTarea key={t.id} taskId={t.id} e={brain} puede={puedeEncargar} abierta={abierta(t)} />}
          <Fin t={t} />
          <Comprobacion t={t} canEdit={canEdit} siguiente={siguiente} />
          {atascada && (
            <Bloque foco titulo={duda?.kind === 'atascado' ? `${duda.byName} pide ayuda` : 'Piden ayuda'}>
              {duda?.note && <p className="text-sm [overflow-wrap:anywhere]">«{duda.note}»</p>}
              {canEdit && <Contestar taskId={t.id} />}
            </Bloque>
          )}
          {t.status === 'pendiente' && duda?.kind === 'respondida' && <Bloque foco titulo={`Respuesta de ${duda.byName}`}><p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]">{duda.note}</p></Bloque>}
        </div>
      }
      pruebas={<Pruebas t={t} que={guia.que} />}
      checklist={puntos.length > 0 ? <Checklist puntos={puntos} avance={avanceDe(t)} puedeMarcar={canEdit && abierta(t)} marcar={markPointAction.bind(null, t.id)} /> : undefined}
      preparado={<Preparado t={t} />}
      acciones={canEdit ? <Respuestas key={terminar ?? 'normal'} taskId={t.id} status={t.status} conEncargo={Boolean(t.requestRef)} minutes={t.minutes} faltan={abierta(t) ? sinMarcar(t).length : 0} terminar={Boolean(terminar)} direccion={direccion} /> : <p className="text-sm text-muted-foreground">Solo lectura: responder necesita permiso de edición.</p>}
      actividad={<Actividad tareaId={t.id} puedeComentar={canEdit} comentar={commentTaskAction.bind(null, t.id)} entradas={eventos.map((e) => ({ id: e.id, quien: e.byName === 'Brain' ? '' : e.byName, cuando: e.at, comentario: CONVERSACION.has(e.kind) && Boolean(e.note), texto: e.kind === 'comentario' ? (e.note ?? '') : `${EVENT_LABEL[e.kind] ?? e.kind}${e.note ? `: ${e.note.replace(/\n- /g, ' ')}` : ''}` }))} />}
    />
  );
}
