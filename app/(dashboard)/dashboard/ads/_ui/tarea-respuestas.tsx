'use client';

// Google Ads v2 · responder una tarea. Mismo motor que siempre (lib/ads/decisions.ts), aplicado a todos los avisos que agrupa,
// y «Pedir ayuda» con el registro interno de revisiones. Aquí no se escribe en Google Ads.
// Al responder, la tarea suele irse de la lista: el resultado lo enseña `TareaAviso`, que vive en la página.
import { useEffect, useId, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { requestReview } from '../_piloto/request-actions';
import { RESPONSE_OPTIONS, type ResponseKey } from '@/lib/ads/hoy-cartera';
import { reabrirTareaAction, respondTareaAction } from '@/lib/ads/tarea-actions';
import { comprobacionRapida, permitidaEnGrupo } from '@/lib/ads/tarea-respuesta';
import type { Tarea } from '@/lib/ads/tareas-v2';
import { boton } from './v2';

const EVENTO = 'ads:tarea-respondida';
type Hecho = { ids: string[]; titulo: string; mensaje: string; ok: boolean };
const campo = 'min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm';

function Boton({ children, onClick, tipo = 'secundario', pending }: { children: ReactNode; onClick: () => void; tipo?: 'principal' | 'secundario' | 'borde'; pending: boolean }) {
  return <button type="button" disabled={pending} onClick={onClick} className={boton(tipo)}>{children}</button>;
}

export type Abrir = { href: string; texto: string };
type Panel = { tipo: 'respuesta'; key: ResponseKey } | { tipo: 'ayuda'; nota: string } | { tipo: 'otras' } | null;

export function TareaRespuestas({ t, abrir, esAdmin, conAyuda }: { t: Pick<Tarea, 'avisoIds' | 'kind' | 'titulo' | 'nivel' | 'confianza' | 'accountIds' | 'subcausa' | 'comprobaciones'>; abrir?: Abrir | null; esAdmin: boolean; /** Falso si ya se pidió ayuda para esta tarea. */ conAyuda?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const rapida = t.confianza === 'por_comprobar' ? comprobacionRapida(t) : null;
  const [real, setReal] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const varios = t.avisoIds.length;
  // Una revisión se registra sobre una cuenta: los avisos de toda la agencia no la tienen.
  const ayuda = conAyuda !== false && !esAdmin && t.accountIds.length > 0;

  const responde = (key: ResponseKey, input: { reason?: string; until?: string; days?: number; rapida?: boolean } = {}) =>
    start(async () => {
      const r = await respondTareaAction(t.avisoIds, key, input);
      if (r.ok) setPanel(null);
      setMsg({ ok: r.ok, texto: r.mensaje });
      if (r.guardados.length) {
        window.dispatchEvent(new CustomEvent<Hecho>(EVENTO, { detail: { ids: r.guardados, titulo: t.titulo, mensaje: r.mensaje, ok: r.ok } }));
        router.refresh();
      }
    });
  const elige = (key: ResponseKey) => {
    setMsg(null);
    if (RESPONSE_OPTIONS.find((o) => o.key === key)?.needs) setPanel({ tipo: 'respuesta', key });
    else responde(key);
  };
  const pide = (nota = '') => {
    setMsg(null);
    setPanel({ tipo: 'ayuda', nota });
  };

  const enlace = abrir && (
    <a href={abrir.href} target="_blank" rel="noreferrer noopener" className={boton('principal')}>
      {abrir.texto} <ExternalLink className="size-3.5" aria-hidden /><span className="sr-only">(se abre en otra pestaña)</span>
    </a>
  );
  const otras = <Boton pending={pending} tipo="borde" onClick={() => setPanel(panel?.tipo === 'otras' ? null : { tipo: 'otras' })}>Otra respuesta</Boton>;

  return (
    <div className="space-y-3">
      {rapida?.pregunta && !real && <p className="text-sm font-medium">{rapida.pregunta}</p>}
      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Responder a la tarea">
        {enlace}
        {rapida && !real ? (
          <>
            <Boton pending={pending} onClick={() => responde('no_es_problema', { rapida: true })}>{rapida.falsa}</Boton>
            <Boton pending={pending} onClick={() => { setMsg(null); setPanel(null); setReal(true); }}>{rapida.real}</Boton>
            {ayuda && <Boton pending={pending} tipo="borde" onClick={() => pide()}>No estoy seguro</Boton>}
            {!ayuda && otras}
          </>
        ) : t.nivel === 'responsable' && ayuda ? (
          <>
            <Boton pending={pending} tipo={abrir ? 'secundario' : 'principal'} onClick={() => pide()}>Preguntar a mi responsable</Boton>
            {otras}
          </>
        ) : (
          <>
            <Boton pending={pending} onClick={() => elige('hecho')}>{t.confianza === 'por_comprobar' && !real ? 'Comprobado: ya funciona' : 'Ya está arreglado'}</Boton>
            <Boton pending={pending} onClick={() => elige('esperando_cliente')}>Esperando al cliente</Boton>
            {ayuda && rapida?.pausa && real && <Boton pending={pending} tipo="borde" onClick={() => pide(rapida.pausa)}>Pedir pausa a mi responsable</Boton>}
            {ayuda && <Boton pending={pending} tipo="borde" onClick={() => pide()}>Pedir ayuda</Boton>}
            {otras}
          </>
        )}
      </div>
      {rapida && real && (
        <p className="text-sm">
          {rapida.siReal} Todavía no se ha guardado nada: elige cómo sigue.{' '}
          <button type="button" className="min-h-6 cursor-pointer font-medium underline underline-offset-2" onClick={() => setReal(false)}>Volver a la comprobación</button>
        </p>
      )}
      {panel?.tipo === 'otras' && (
        <ul className="space-y-2 rounded-lg border p-3" aria-label="Otras respuestas">
          {RESPONSE_OPTIONS.filter((o) => o.key !== 'hecho' && o.key !== 'esperando_cliente' && permitidaEnGrupo(o.key, { ...t, avisos: varios })).map((o) => (
            <li key={o.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button type="button" disabled={pending} onClick={() => elige(o.key)} className={boton('borde', 'min-w-52')}>{o.label}</button>
              <span className="min-w-0 flex-[1_1_16rem] text-sm text-muted-foreground">{o.hint}</span>
            </li>
          ))}
        </ul>
      )}
      {panel?.tipo === 'respuesta' && <FormRespuesta key={panel.key} opcion={panel.key} pending={pending} onCancel={() => setPanel(null)} onSend={(i) => responde(panel.key, i)} />}
      {panel?.tipo === 'ayuda' && <FormAyuda key={panel.nota} inicial={panel.nota} avisoId={t.avisoIds[0]} varios={varios > 1} onDone={(m) => { setPanel(null); setMsg({ ok: true, texto: m }); router.refresh(); }} onCancel={() => setPanel(null)} />}
      <p role="status" aria-live="polite" className={msg ? (msg.ok ? 'text-sm text-success' : 'text-sm text-destructive') : 'sr-only'}>
        {pending ? 'Guardando' : (msg?.texto ?? '')}
      </p>
    </div>
  );
}

function FormRespuesta({ opcion, pending, onSend, onCancel }: { opcion: ResponseKey; pending: boolean; onSend: (i: { reason?: string; until?: string; days?: number }) => void; onCancel: () => void }) {
  const o = RESPONSE_OPTIONS.find((x) => x.key === opcion)!;
  const id = useId();
  return (
    <form
      className="space-y-3 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        onSend({ reason: String(f.get('motivo') ?? '') || undefined, until: String(f.get('hasta') ?? '') || undefined, days: f.get('dias') ? Number(f.get('dias')) : undefined });
      }}
    >
      <p id={`${id}-ayuda`} className="text-sm text-muted-foreground">{o.hint}</p>
      <label htmlFor={id} className="block max-w-md space-y-1 text-sm font-medium">
        <span>{o.needs === 'reason' ? 'Motivo (obligatorio)' : o.needs === 'until' ? 'Hasta el (obligatorio)' : o.needs === 'days' ? 'Cuántos días' : 'Entrega (opcional)'}</span>
        {o.needs === 'reason' ? (
          <input id={id} name="motivo" required maxLength={500} aria-describedby={`${id}-ayuda`} className={campo} />
        ) : o.needs === 'days' ? (
          <select id={id} name="dias" defaultValue="7" aria-describedby={`${id}-ayuda`} className={campo}>
            <option value="1">1 día</option>
            <option value="7">7 días</option>
            <option value="28">28 días</option>
          </select>
        ) : (
          <input id={id} name="hasta" type="date" required={o.needs === 'until'} aria-describedby={`${id}-ayuda`} className={campo} />
        )}
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={boton('principal')}>Guardar</button>
        <button type="button" onClick={onCancel} className={boton('borde')}>Cancelar</button>
      </div>
    </form>
  );
}

function FormAyuda({ inicial, avisoId, varios, onDone, onCancel }: { inicial: string; avisoId: string; varios: boolean; onDone: (m: string) => void; onCancel: () => void }) {
  const id = useId();
  const [nota, setNota] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const n = nota.trim();
        if (n.length < 12) return setError('Cuéntalo en al menos 12 caracteres.');
        start(async () => {
          try {
            const r = await requestReview('hallazgo', avisoId, n);
            if (r.ok) onDone('Lo tiene tu responsable. Lo verás en «Esperando respuesta».');
            else setError(r.message);
          } catch {
            setError('No se ha podido enviar. Tu texto sigue aquí: inténtalo otra vez.');
          }
        });
      }}
    >
      <label htmlFor={id} className="block space-y-1 text-sm font-medium">
        <span>¿Qué has visto y qué necesitas?</span>
        <textarea id={id} rows={3} maxLength={300} value={nota} onChange={(e) => { setNota(e.target.value); setError(null); }} aria-describedby={`${id}-ayuda`} aria-invalid={Boolean(error)} className={campo} />
      </label>
      <p id={`${id}-ayuda`} className="text-sm text-muted-foreground">
        Entre 12 y 300 caracteres, sin datos personales. Tu responsable lo ve en Brain; no sale ningún aviso fuera.{varios ? ' Va con el aviso principal de la tarea.' : ''}
      </p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={boton('principal')}>{pending ? 'Enviando' : 'Enviar a mi responsable'}</button>
        <button type="button" onClick={onCancel} className={boton('borde')}>Cancelar</button>
      </div>
    </form>
  );
}

/** «Visto», «Sí, estaba previsto»… en una fila: una respuesta de un clic, sin formulario. */
export function TareaUnClic({ t, respuesta, motivo, children, tipo = 'secundario' }: { t: Pick<Tarea, 'avisoIds' | 'titulo'>; respuesta: ResponseKey; motivo?: string; children: string; tipo?: 'principal' | 'secundario' | 'borde' }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        aria-label={`${children}: ${t.titulo}`}
        className={boton(tipo)}
        onClick={() =>
          start(async () => {
            const r = await respondTareaAction(t.avisoIds, respuesta, { reason: motivo });
            setError(r.ok ? null : r.mensaje);
            if (!r.guardados.length) return;
            window.dispatchEvent(new CustomEvent<Hecho>(EVENTO, { detail: { ids: r.guardados, titulo: t.titulo, mensaje: r.mensaje, ok: r.ok } }));
            router.refresh();
          })
        }
      >
        {children}
      </button>
      {error && <span role="alert" className="max-w-56 text-xs text-destructive">{error}</span>}
    </span>
  );
}

/**
 * «No lo sé: preguntar» en una fila, sin salir de la lista. El equipo escribe a su responsable. Quien administra es el
 * responsable: pregunta al cliente por su vía y aquí deja la tarea en «Esperando respuesta» hasta una fecha.
 */
export function TareaPregunta({ t, esAdmin, children }: { t: Pick<Tarea, 'avisoIds'>; esAdmin?: boolean; children: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  if (hecho) return <p role="status" className="text-sm text-success">{hecho}</p>;
  if (!abierto) return <button type="button" className={boton('principal')} onClick={() => setAbierto(true)}>{children}</button>;
  if (esAdmin)
    return (
      <div className="w-full space-y-2">
        <p className="text-sm">Pregúntaselo tú al cliente: Brain no le escribe. La tarea queda en «Esperando respuesta» de Mi día.</p>
        <FormRespuesta
          opcion="esperando_cliente"
          pending={pending}
          onCancel={() => setAbierto(false)}
          onSend={(i) =>
            start(async () => {
              const r = await respondTareaAction(t.avisoIds, 'esperando_cliente', i);
              setError(r.ok ? null : r.mensaje);
              if (r.ok) setHecho(r.mensaje);
              if (r.guardados.length) router.refresh();
            })
          }
        />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    );
  return (
    <div className="w-full">
      <FormAyuda inicial="" avisoId={t.avisoIds[0]} varios={t.avisoIds.length > 1} onCancel={() => setAbierto(false)} onDone={(m) => { setHecho(m); router.refresh(); }} />
    </div>
  );
}

/** Botón «Deshacer» o «Reabrir» de una tarea ya respondida. */
export function TareaDeshacer({ avisoIds, children, onDone }: { avisoIds: string[]; children: string; onDone?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        className={boton('borde')}
        onClick={() =>
          start(async () => {
            const r = await reabrirTareaAction(avisoIds);
            setError(r.ok ? null : r.mensaje);
            if (r.guardados.length) router.refresh();
            if (r.ok) onDone?.();
          })
        }
      >
        {children}
      </button>
      {error && <span role="alert" className="text-sm text-destructive">{error}</span>}
    </span>
  );
}

/** Resultado de la última respuesta, a la vista aunque la tarea ya no esté en la lista. Va una vez por página. */
export function TareaAviso() {
  const [h, setH] = useState<Hecho | null>(null);
  useEffect(() => {
    const on = (e: Event) => setH((e as CustomEvent<Hecho>).detail);
    window.addEventListener(EVENTO, on);
    return () => window.removeEventListener(EVENTO, on);
  }, []);
  if (!h) return null;
  return (
    <div role="status" className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-sm">
      <span className="min-w-0 flex-[1_1_18rem] [overflow-wrap:anywhere]"><strong>{h.titulo}</strong> · <span className={h.ok ? undefined : 'text-warning-strong'}>{h.mensaje}</span></span>
      <span className="flex flex-wrap gap-2">
        <TareaDeshacer key={h.ids.join()} avisoIds={h.ids} onDone={() => setH(null)}>Deshacer</TareaDeshacer>
        <button type="button" className={boton('borde')} onClick={() => setH(null)}>Cerrar</button>
      </span>
    </div>
  );
}

/** Abre el plegado cuyo contenido pide el ancla de la dirección (p. ej. `#tareas` desde «Para ti»). */
export function AbreAncla() {
  useEffect(() => {
    const abre = () => {
      const el = window.location.hash ? document.getElementById(decodeURIComponent(window.location.hash.slice(1))) : null;
      const d = el?.closest('details');
      if (!el || !d) return;
      d.open = true;
      el.scrollIntoView({ block: 'start' });
    };
    abre();
    window.addEventListener('hashchange', abre);
    return () => window.removeEventListener('hashchange', abre);
  }, []);
  return null;
}
