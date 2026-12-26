'use client';

// Programa de reseñas (26 dic 2026): cómo van, qué toca ahora y el material para el cliente. La página la pone Estrategia → Reseñas.
// No envía nada: se copia y lo manda una persona. Nunca atribuye las reseñas a la agencia.
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Aviso, Caja, Chip, Cifra, Cifras, TituloSeccion, boton } from '@/components/ui/piezas';
import type { ReviewProgram, ReviewReading } from '@/lib/seo/estrategia/contrato';
import { addReadingAction, markDeliveredAction, markRemindedAction, setReviewProgramAction, startReviewProgramAction } from '@/lib/seo/resenas/programa-actions';
import { programStalled } from '@/lib/seo/resenas/programa-rules';
import { qrSvg } from '@/lib/seo/resenas/qr';

type Res = { ok: true; message: string } | { ok: false; error: string };
type Hacer = (fn: () => Promise<Res>, alAcabar?: () => void) => void;
const dia = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const num = (v: number | null) => (v === null ? 'Sin dato' : v.toLocaleString('es-ES', { maximumFractionDigits: 1 }));
const campo = 'mt-1 block min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring';

export function ResenasPanel({ projectId, program: p, canEdit }: { projectId: string; program: ReviewProgram; canEdit: boolean }) {
  const router = useRouter();
  const [aviso, setAviso] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendiente, start] = useTransition();
  const hacer: Hacer = (fn, alAcabar) =>
    start(async () => {
      const r = await fn().catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setAviso({ ok: r.ok, text: r.ok ? r.message : r.error });
      if (r.ok) {
        alAcabar?.();
        router.refresh();
      }
    });
  const activo = p.status === 'activo';
  const empezado = p.status !== 'sin_empezar';
  return (
    <div className="space-y-5">
      {aviso && <p role={aviso.ok ? 'status' : 'alert'} className={aviso.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>{aviso.text}</p>}
      {!empezado ? (
        <Empezar p={p} canEdit={canEdit} pendiente={pendiente} onStart={(input) => hacer(() => startReviewProgramAction(projectId, input))} />
      ) : (
        <Caja tono={p.reminderDue ? 'foco' : 'normal'} aria-label="Estado del programa" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Chip tono={activo ? 'bien' : 'neutro'}>{activo ? 'En marcha' : p.status === 'pausado' ? 'En pausa' : 'Terminado'}</Chip>
            {p.startedOn && <span>Desde el {dia(p.startedOn)}</span>}
            <span>{p.deliveredOn ? `Material entregado el ${dia(p.deliveredOn)}` : 'Material sin entregar'}</span>
            {p.lastReminderOn && p.lastReminderOn !== p.deliveredOn && <span>Último recordatorio, el {dia(p.lastReminderOn)}</span>}
          </div>
          {p.clientText ? (
            <div className="space-y-3">
              <p className="max-w-prose text-lg font-semibold text-pretty">{p.clientText}</p>
              <Copiar texto={p.clientText}>Copiar para el cliente</Copiar>
            </div>
          ) : (
            <p className="text-sm">{p.baseline.votes === null ? 'Falta el punto de partida: apunta cuántas reseñas tiene hoy.' : 'Aún no hay con qué comparar. Apunta una lectura al mes.'}</p>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-2 border-t pt-4">
              {activo && !p.deliveredOn && <button type="button" disabled={pendiente} onClick={() => hacer(() => markDeliveredAction(projectId))} className={boton('principal')}>Material entregado</button>}
              {activo && p.deliveredOn && <button type="button" disabled={pendiente} onClick={() => hacer(() => markRemindedAction(projectId))} className={boton(p.reminderDue ? 'principal' : 'secundario')}>Ya se lo he recordado</button>}
              {activo ? (
                <button type="button" disabled={pendiente} onClick={() => hacer(() => setReviewProgramAction(projectId, { status: 'pausado' }))} className={boton('borde')}>Pausar</button>
              ) : (
                <button type="button" disabled={pendiente} onClick={() => hacer(() => setReviewProgramAction(projectId, { status: 'activo' }))} className={boton('principal')}>Reanudar</button>
              )}
            </div>
          )}
        </Caja>
      )}

      {activo && programStalled(p.readings) && <Aviso titulo="Lleva 60 días sin reseñas nuevas.">Pregunta al cliente si las está pidiendo.</Aviso>}

      <Cifras compacta>
        <Cifra etiqueta="Reseñas" valor={num(p.now.votes)} sinDato={p.now.votes === null} nota={empezado && p.baseline.votes !== null ? `al empezar, ${num(p.baseline.votes)}` : p.now.asOf ? `a ${dia(p.now.asOf)}` : undefined} />
        <Cifra etiqueta="Nota" valor={num(p.now.rating)} sinDato={p.now.rating === null} nota={empezado && p.baseline.rating !== null ? `al empezar, ${num(p.baseline.rating)}` : undefined} />
        <Cifra etiqueta="Nuevas al mes" valor={num(p.now.monthly)} sinDato={p.now.monthly === null} nota={p.baseline.monthly !== null ? `antes, ${num(p.baseline.monthly)}` : p.now.monthly === null ? 'faltan lecturas' : undefined} />
        <Cifra etiqueta="Competencia" valor={num(p.rivals.median)} sinDato={p.rivals.median === null} nota={p.rivals.n ? `mediana de ${p.rivals.n}; la mejor, ${num(p.rivals.best)}` : 'sin fichas confirmadas'} />
      </Cifras>

      {(p.readings.length > 0 || (canEdit && empezado)) && (
        <Caja aria-label="Lecturas" className="space-y-4">
          <TituloSeccion>Lecturas</TituloSeccion>
          {p.readings.length > 2 && <Evolucion readings={p.readings} startedOn={p.startedOn} />}
          {canEdit && empezado && <Apuntar pendiente={pendiente} onSave={(input, limpiar) => hacer(() => addReadingAction(projectId, input), limpiar)} />}
          {p.readings.length > 0 && (
            <Plegado titulo={`Ver las lecturas · ${p.readings.length}`}>
              <ul className="divide-y text-sm">
                {[...p.readings].reverse().slice(0, 24).map((r) => <li key={r.takenOn} className="flex flex-wrap justify-between gap-x-4 py-2 tabular-nums"><span>{dia(r.takenOn)}</span><span className="text-muted-foreground">{num(r.votes)} · nota {num(r.rating).toLowerCase()} · {r.source === 'manual' ? 'a mano' : 'de la ficha'}</span></li>)}
              </ul>
            </Plegado>
          )}
        </Caja>
      )}

      <Material projectId={projectId} p={p} canEdit={canEdit && empezado} pendiente={pendiente} hacer={hacer} />
    </div>
  );
}

function Empezar({ p, canEdit, pendiente, onStart }: { p: ReviewProgram; canEdit: boolean; pendiente: boolean; onStart: (i: { votes: number | null; rating: number | null; reviewUrl: string | null }) => void }) {
  const [votes, setVotes] = useState('');
  const [rating, setRating] = useState('');
  const [url, setUrl] = useState('');
  const sinLectura = p.now.votes === null;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    onStart({ votes: votes ? Number(votes) : null, rating: rating ? Number(rating) : null, reviewUrl: url || null });
  };
  return (
    <Caja tono="foco" aria-label="Empezar el programa" className="space-y-4">
      <TituloSeccion nota="Las pide el cliente. Aquí tienes el material y ves cómo evolucionan.">Empieza el programa</TituloSeccion>
      {canEdit ? (
        <form onSubmit={enviar} className="space-y-4">
          {(sinLectura || !p.reviewUrl) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {sinLectura && <label className="text-sm font-medium">Reseñas que tiene hoy <Opcional /><input type="number" inputMode="numeric" min={0} step={1} value={votes} onChange={(e) => setVotes(e.target.value)} className={campo} /></label>}
              {sinLectura && <label className="text-sm font-medium">Nota <Opcional /><input type="number" inputMode="decimal" min={1} max={5} step={0.1} value={rating} onChange={(e) => setRating(e.target.value)} className={campo} /></label>}
              {!p.reviewUrl && <label className="text-sm font-medium sm:col-span-2">Enlace de Google para reseñar <Opcional /><input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://g.page/r/…" className={campo} /></label>}
            </div>
          )}
          <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Un momento…' : 'Empezar'}</button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">Empezarlo necesita permiso de edición.</p>
      )}
    </Caja>
  );
}
const Opcional = () => <span className="font-normal text-muted-foreground">(opcional)</span>;

function Apuntar({ pendiente, onSave }: { pendiente: boolean; onSave: (i: { votes: number; rating: number | null; takenOn: string | null }, limpiar: () => void) => void }) {
  const [v, setV] = useState({ votes: '', rating: '', takenOn: '' });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    onSave({ votes: Number(v.votes), rating: v.rating ? Number(v.rating) : null, takenOn: v.takenOn || null }, () => setV({ votes: '', rating: '', takenOn: '' }));
  };
  return (
    <form onSubmit={enviar} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
      <label className="text-sm font-medium">Reseñas<input required type="number" inputMode="numeric" min={0} step={1} value={v.votes} onChange={(e) => setV({ ...v, votes: e.target.value })} className={campo} /></label>
      <label className="text-sm font-medium">Nota <Opcional /><input type="number" inputMode="decimal" min={1} max={5} step={0.1} value={v.rating} onChange={(e) => setV({ ...v, rating: e.target.value })} className={campo} /></label>
      <label className="text-sm font-medium">Día <span className="font-normal text-muted-foreground">(si no es hoy)</span><input type="date" value={v.takenOn} onChange={(e) => setV({ ...v, takenOn: e.target.value })} className={campo} /></label>
      <button type="submit" disabled={pendiente} className={boton()}>Apuntar lectura</button>
    </form>
  );
}

/** Total de reseñas en el tiempo. El detalle, en la lista de lecturas. */
function Evolucion({ readings, startedOn }: { readings: ReviewReading[]; startedOn: string | null }) {
  const t = readings.map((r) => Date.parse(r.takenOn));
  const v = readings.map((r) => r.votes);
  const [t0, t1, min, max] = [t[0], t[t.length - 1], Math.min(...v), Math.max(...v)];
  const x = (ms: number) => 4 + ((ms - t0) / (t1 - t0 || 1)) * 592;
  const y = (n: number) => 104 - ((n - min) / (max - min || 1)) * 92;
  const s = startedOn ? Date.parse(startedOn) : NaN;
  const [a, b] = [readings[0], readings[readings.length - 1]];
  return (
    <figure className="space-y-1">
      <svg viewBox="0 0 600 112" preserveAspectRatio="none" role="img" aria-label={`Reseñas: ${a.votes} el ${dia(a.takenOn)} y ${b.votes} el ${dia(b.takenOn)}.`} className="h-28 w-full text-brand">
        {s >= t0 && s <= t1 && <line x1={x(s)} x2={x(s)} y1={4} y2={108} className="stroke-muted-foreground" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        <polyline points={readings.map((r, i) => `${x(t[i])},${y(r.votes)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex flex-wrap justify-between gap-x-4 text-sm text-muted-foreground tabular-nums"><span>{dia(a.takenOn)}: {num(a.votes)}</span>{s > t0 && s < t1 && <span>Línea de puntos: inicio</span>}<span>{dia(b.takenOn)}: {num(b.votes)}</span></figcaption>
    </figure>
  );
}

function Material({ projectId, p, canEdit, pendiente, hacer }: { projectId: string; p: ReviewProgram; canEdit: boolean; pendiente: boolean; hacer: Hacer }) {
  const [url, setUrl] = useState('');
  const qr = p.reviewUrl ? qrSvg(p.reviewUrl) : null;
  const src = qr ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}` : null;
  return (
    <Caja aria-label="Material para el cliente" className="space-y-4">
      <TituloSeccion>Material para el cliente</TituloSeccion>
      {p.reviewUrl ? (
        <div className="flex flex-wrap items-start gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src && <img src={src} alt="Código QR que abre la página para dejar la reseña" width={128} height={128} className="rounded-lg border" />}
          <div className="min-w-0 flex-1 basis-60 space-y-3">
            <p className="text-sm [overflow-wrap:anywhere]"><a href={p.reviewUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{p.reviewUrl}</a></p>
            <div className="flex flex-wrap gap-2">
              <Copiar texto={p.reviewUrl}>Copiar enlace</Copiar>
              {src && <a href={src} download="qr-resenas.svg" className={boton('borde')}>Descargar QR</a>}
            </div>
          </div>
        </div>
      ) : canEdit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            hacer(() => setReviewProgramAction(projectId, { reviewUrl: url }));
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <label className="min-w-0 flex-1 basis-60 text-sm font-medium">Enlace de Google para reseñar<input required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://g.page/r/…" className={campo} /></label>
          <button type="submit" disabled={pendiente} className={boton('principal')}>Guardar enlace</button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">Falta el enlace. Sale solo al confirmar su ficha de Google.</p>
      )}
      <div className="divide-y border-t">
        <Mensaje titulo="Mensaje de WhatsApp" texto={p.kit.whatsapp} falta={!p.reviewUrl} />
        <Mensaje titulo="Correo" texto={`Asunto: ${p.kit.email.subject}\n\n${p.kit.email.body}`} falta={!p.reviewUrl} />
        <Plegado titulo="Cuándo y cómo pedirlas"><Puntos items={p.kit.when} /></Plegado>
        <Mensaje titulo="Responder a una buena" texto={p.kit.reply.good} />
        <Mensaje titulo="Responder a una mala" texto={p.kit.reply.bad} />
        <Plegado titulo="Normas de Google y privacidad"><Puntos items={p.kit.rules} /></Plegado>
      </div>
    </Caja>
  );
}
const Puntos = ({ items }: { items: string[] }) => <ul className="list-disc space-y-1 pl-5 text-sm">{items.map((x) => <li key={x}>{x}</li>)}</ul>;
function Plegado({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{titulo}</summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}
function Mensaje({ titulo, texto, falta }: { titulo: string; texto: string; falta?: boolean }) {
  return (
    <Plegado titulo={titulo}>
      <p className="mb-3 max-w-prose rounded-lg bg-muted/40 p-3 text-sm whitespace-pre-line [overflow-wrap:anywhere]">{texto}</p>
      {falta ? <p className="text-sm text-muted-foreground">Pon antes el enlace para reseñar.</p> : <Copiar texto={texto}>Copiar</Copiar>}
    </Plegado>
  );
}
function Copiar({ texto, children }: { texto: string; children: string }) {
  const [estado, setEstado] = useState<'' | 'ok' | 'mal'>('');
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setEstado('ok');
    } catch {
      setEstado('mal');
    }
    setTimeout(() => setEstado(''), 3000);
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={copiar} className={boton()}>{estado === 'ok' ? 'Copiado' : children}</button>
      <span role="status" className="text-sm text-muted-foreground">{estado === 'mal' ? 'No se pudo copiar: selecciona el texto.' : ''}</span>
    </span>
  );
}
