'use client';

// Tareas · comentarios y actividad juntos. El borrador y la clave del envío viven en la pestaña: cerrar no pierde nada y repetir no duplica.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { boton } from '@/components/ui/piezas';
import { AvisoAccion, useAccionTarea } from './accion';
import { formatoCuando } from './formato';
import type { EntradaActividad, RespuestaTarea } from './tipos';

const MAXIMO = 2000;
const A_LA_VISTA = 8;
type Props = { tareaId: string; entradas: EntradaActividad[]; puedeComentar: boolean; comentar: (clave: string, texto: string) => Promise<RespuestaTarea> };
/** `envio`: el último intento sin confirmar, con su clave. */
type Borrador = { texto: string; envio: { texto: string; clave: string } | null };

const sitio = (id: string) => `tareas-borrador:${id}`;
function leer(id: string): Borrador | null {
  try {
    const b = JSON.parse(sessionStorage.getItem(sitio(id)) ?? 'null') as Borrador | null;
    return typeof b?.texto === 'string' ? b : null;
  } catch {
    return null;
  }
}
function guardar(id: string, b: Borrador) {
  try {
    if (b.texto || b.envio) sessionStorage.setItem(sitio(id), JSON.stringify(b));
    else sessionStorage.removeItem(sitio(id));
  } catch {
    // Sin almacenamiento, el texto vale mientras la ficha siga abierta.
  }
}

/** Cada tarea con su propio formulario: al pasar a otra no se arrastra el texto. */
export const Actividad = (p: Props) => <Contenido key={p.tareaId} {...p} />;

function Contenido({ tareaId, entradas, puedeComentar, comentar }: Props) {
  const id = useId();
  const [texto, setTexto] = useState('');
  const envio = useRef<Borrador['envio']>(null);
  const { pendiente, lento, aviso, enviar } = useAccionTarea();
  useEffect(() => {
    const b = leer(tareaId);
    if (!b) return;
    envio.current = b.envio ?? null;
    setTexto(b.texto);
  }, [tareaId]);
  const escribir = (v: string) => {
    setTexto(v);
    guardar(tareaId, { texto: v, envio: envio.current });
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const limpio = texto.trim();
    if (!limpio || pendiente) return;
    if (envio.current?.texto !== limpio) envio.current = { texto: limpio, clave: crypto.randomUUID() };
    const { clave } = envio.current!;
    guardar(tareaId, { texto, envio: envio.current });
    enviar(() => comentar(clave, limpio), () => {
      envio.current = null;
      escribir('');
    });
  };
  const quedan = MAXIMO - texto.length;
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h3 id={id} className="text-base font-semibold">Comentarios y actividad</h3>
      {puedeComentar && (
        <form onSubmit={onSubmit} className="space-y-2">
          <label className="block text-sm font-medium">
            Escribe un comentario
            <textarea data-borrador required maxLength={MAXIMO} rows={3} value={texto} readOnly={pendiente} onChange={(e) => escribir(e.target.value)} className="mt-1 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring" />
          </label>
          {quedan <= 200 && <p className="text-xs text-muted-foreground tabular-nums">Quedan {quedan} caracteres</p>}
          <button type="submit" disabled={pendiente || !texto.trim()} className={boton()}>{pendiente ? 'Guardando…' : 'Comentar'}</button>
          <AvisoAccion aviso={aviso} lento={lento} />
        </form>
      )}
      {entradas.length === 0 ? <p className="text-sm text-muted-foreground">Todavía no hay comentarios.</p> : <Entradas entradas={entradas.slice(0, A_LA_VISTA)} />}
      {entradas.length > A_LA_VISTA && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring">Ver {entradas.length - A_LA_VISTA} más</summary>
          <div className="mt-2"><Entradas entradas={entradas.slice(A_LA_VISTA)} /></div>
        </details>
      )}
    </section>
  );
}

const Entradas = ({ entradas }: { entradas: EntradaActividad[] }) => (
  <ul role="list" className="space-y-3">
    {entradas.map((e) => {
      const cuando = <time dateTime={e.cuando} className="text-xs text-muted-foreground tabular-nums">{formatoCuando(e.cuando)}</time>;
      return e.comentario ? (
        <li key={e.id} className="text-sm">
          <p className="flex flex-wrap items-baseline gap-x-2"><strong className="font-semibold">{e.quien}</strong>{cuando}</p>
          <p className="mt-0.5 [overflow-wrap:anywhere] whitespace-pre-line">{e.texto}</p>
        </li>
      ) : (
        <li key={e.id} className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{e.quien && `${e.quien} · `}{e.texto} · {cuando}</li>
      );
    })}
  </ul>
);
