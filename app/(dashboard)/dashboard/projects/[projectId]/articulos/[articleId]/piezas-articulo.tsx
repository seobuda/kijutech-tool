'use client';

// SEO v2 · lo que se pulsa en la ficha de un artículo. El servidor limpia y comprueba todo lo que sale de aquí.
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { boton } from '@/components/ui/piezas';
import type { ArticleImageView } from '@/lib/seo/articulos/articulos';
import { ALT_MAX } from '@/lib/seo/articulos/rules';
import { advanceArticleAction, assignArticleAction, createArticleDraftAction, markArticlePublishedAction, planArticleAction, prepareImagesAction, recheckArticleAction, regenerateImageAction, rewriteArticleAction, saveArticleHtmlAction, withdrawArticleAction, setImageAltAction } from '@/lib/seo/articulos-actions';

type Res = { ok: true; message: string } | { ok: false; error: string };
const campo = 'min-h-11 rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60';

function useAccion() {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; text: string } | null>(null);
  const lanzar = (fn: () => Promise<Res>, alTerminar?: () => void) =>
    start(async () => {
      setAviso(null);
      const r = await fn().catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setAviso({ ok: r.ok, text: r.ok ? r.message : r.error });
      if (r.ok) alTerminar?.();
      router.refresh();
    });
  return { pendiente, lanzar, aviso };
}
const Mensaje = ({ aviso }: { aviso: { ok: boolean; text: string } | null }) => (aviso ? <p role={aviso.ok ? 'status' : 'alert'} className={aviso.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>{aviso.text}</p> : null);

const ACCION: Record<'avanzar' | 'redactar' | 'comprobar' | 'enlazar' | 'imagenes' | 'borrador', (id: string) => Promise<Res>> = {
  avanzar: advanceArticleAction,
  redactar: rewriteArticleAction,
  comprobar: (id) => recheckArticleAction(id, false),
  enlazar: (id) => recheckArticleAction(id, true),
  imagenes: prepareImagesAction,
  borrador: createArticleDraftAction
};
export function BotonAccion({ accion, id, principal, apagado, children }: { accion: keyof typeof ACCION; id: string; principal?: boolean; apagado?: boolean; children: ReactNode }) {
  const { pendiente, lanzar, aviso } = useAccion();
  return (
    <div className="space-y-2">
      <button type="button" disabled={pendiente || apagado} aria-busy={pendiente} onClick={() => lanzar(() => ACCION[accion](id))} className={boton(principal ? 'principal' : 'secundario')}>{pendiente ? 'Un momento…' : children}</button>
      <Mensaje aviso={aviso} />
    </div>
  );
}

/** Deshacer la aprobación mientras no haya nada en WordPress. */
export function Retirar({ articleId, vuelta }: { articleId: string; vuelta: string }) {
  const { pendiente, lanzar, aviso } = useAccion();
  const router = useRouter();
  const [confirmar, setConfirmar] = useState(false);
  return (
    <div className="space-y-2">
      {confirmar ? (
        <>
          <p className="text-sm">Se pierde el texto y vuelve a «Descartadas».</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pendiente} onClick={() => lanzar(() => withdrawArticleAction(articleId), () => router.push(vuelta))} className={boton('secundario')}>Sí, retirarlo</button>
            <button type="button" disabled={pendiente} onClick={() => setConfirmar(false)} className={boton('borde')}>Dejarlo</button>
          </div>
        </>
      ) : <button type="button" onClick={() => setConfirmar(true)} className={boton('borde')}>Retirar el artículo</button>}
      <Mensaje aviso={aviso} />
    </div>
  );
}

export function Reparto({ articleId, actual, fecha, personas, canEdit }: { articleId: string; actual: string | null; fecha: string | null; personas: { id: string; name: string }[]; canEdit: boolean }) {
  const { pendiente, lanzar, aviso } = useAccion();
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm text-muted-foreground">
          Responsable
          <select value={actual ?? ''} disabled={!canEdit || pendiente} onChange={(e) => lanzar(() => assignArticleAction(articleId, e.target.value || null))} className={`${campo} text-foreground`}>
            <option value="">Sin asignar</option>
            {actual && !personas.some((p) => p.id === actual) && <option value={actual}>Persona sin ficha activa</option>}
            {personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted-foreground">
          Fecha
          <input type="date" key={fecha ?? ''} defaultValue={fecha ?? ''} disabled={!canEdit || pendiente} onBlur={(e) => { if (e.target.value !== (fecha ?? '')) lanzar(() => planArticleAction(articleId, e.target.value || null)); }} className={`${campo} text-foreground`} />
        </label>
      </div>
      <Mensaje aviso={aviso} />
    </div>
  );
}

const PROSA = 'max-w-[70ch] text-base leading-7 break-words [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-7 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:mb-1 [&_h3]:text-lg [&_h3]:font-semibold [&_li]:my-1 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-3 [&_table]:my-3 [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6';

/** `html` y `final` llegan saneados del servidor; lo editado se vuelve a sanear allí. */
export function Editor({ articleId, titulo, html, final, version, editable }: { articleId: string; titulo: string; html: string; final: string; version: string; editable: boolean }) {
  const { pendiente, lanzar, aviso } = useAccion();
  const [editando, setEditando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [entero, setEntero] = useState(false);
  const [nuevo, setNuevo] = useState(titulo);
  const [abierta, setAbierta] = useState(version);
  const caja = useRef<HTMLDivElement | null>(null);
  // El texto se pone una sola vez al abrir: si se repintara al escribir el título o al refrescar, se perdería lo corregido.
  const inicial = useRef(html);
  inicial.current = html;
  useEffect(() => {
    if (!editando || !caja.current) return;
    caja.current.innerHTML = inicial.current;
    caja.current.focus();
  }, [editando]);
  const guardar = (e: FormEvent) => {
    e.preventDefault();
    // Algunos navegadores separan los párrafos con <div>: el servidor los quitaría y se pegarían.
    const texto = (caja.current?.innerHTML ?? '').replace(/<div\b[^>]*>/gi, '<p>').replace(/<\/div>/gi, '</p>');
    lanzar(() => saveArticleHtmlAction(articleId, { title: nuevo, html: texto, version: abierta }), () => setEditando(false));
  };
  if (editando) {
    return (
      <form onSubmit={guardar} className="space-y-3">
        <label className="flex flex-col gap-1 text-sm font-medium">Título<input value={nuevo} onChange={(e) => setNuevo(e.target.value)} required minLength={5} maxLength={120} className={campo} /></label>
        <div ref={caja} role="textbox" aria-multiline aria-label="Texto del artículo" contentEditable suppressContentEditableWarning className={`${PROSA} max-h-[70vh] min-h-60 overflow-y-auto rounded-lg border border-input bg-background px-4 py-2 focus-visible:outline-2 focus-visible:outline-ring`} />
        <p className="text-sm text-muted-foreground">Los enlaces se vuelven a poner al guardar.</p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar y comprobar'}</button>
          <button type="button" disabled={pendiente} onClick={() => setEditando(false)} className={boton('borde')}>Descartar cambios</button>
        </div>
        <Mensaje aviso={aviso} />
      </form>
    );
  }
  return (
    <div className="space-y-4">
      <div className={entero ? undefined : 'relative max-h-96 overflow-hidden'}>
        <div className={PROSA} dangerouslySetInnerHTML={{ __html: final }} />
        {!entero && <div aria-hidden className="absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-card to-transparent" />}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={entero} onClick={() => setEntero(!entero)} className={boton()}>{entero ? 'Plegar el texto' : 'Leer entero'}</button>
        {editable && <button type="button" onClick={() => { setNuevo(titulo); setAbierta(version); setEditando(true); }} className={boton()}>Editar</button>}
        {editable && !confirmar && <button type="button" onClick={() => setConfirmar(true)} className={boton('borde')}>Volver a redactar</button>}
      </div>
      {confirmar && editable && (
        <div className="space-y-3 rounded-lg border border-dashed border-input p-4">
          <p className="text-sm">Sustituye este texto, también lo corregido a mano, y gasta IA.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pendiente} onClick={() => lanzar(() => rewriteArticleAction(articleId), () => setConfirmar(false))} className={boton('principal')}>Sí, redactar otro</button>
            <button type="button" disabled={pendiente} onClick={() => setConfirmar(false)} className={boton('borde')}>Dejarlo así</button>
          </div>
        </div>
      )}
      <Mensaje aviso={aviso} />
    </div>
  );
}

const ESTADO: Record<string, string> = { pendiente: 'Sin generar', generando: 'Generando…', fallida: 'No se pudo generar' };
export function Imagen({ imagen: i, editable, puedeGenerar }: { imagen: ArticleImageView; editable: boolean; puedeGenerar: boolean }) {
  const { pendiente, lanzar, aviso } = useAccion();
  const [alt, setAlt] = useState(i.alt);
  const lista = i.status === 'lista';
  const src = `/api/seo/imagen/${i.id}`;
  return (
    <figure className="min-w-0 space-y-2.5">
      {lista ? (
        // eslint-disable-next-line @next/next/no-img-element -- sale de una ruta con sesión: el optimizador no puede leerla
        <img src={`${src}?v=${i.version}`} alt={i.alt} width={i.width ?? 1200} height={i.height ?? 675} loading="lazy" className="aspect-video w-full rounded-lg object-cover" />
      ) : (
        <div className="flex aspect-video items-center justify-center rounded-lg bg-muted p-3 text-center text-sm text-muted-foreground">{ESTADO[i.status] ?? i.status}</div>
      )}
      <figcaption className="text-sm">
        <span className="font-medium">{i.slot === 'portada' ? 'Portada' : `Tras «${i.afterHeading ?? 'el texto'}»`}</span>
        {lista && <span className="block text-muted-foreground tabular-nums">{i.width} × {i.height} · {Math.max(1, Math.round((i.sizeBytes ?? 0) / 1024))} KB · {i.mime?.replace('image/', '').toUpperCase()}{i.simulated ? ' · simulada' : ''}</span>}
        {i.error && <span className="block text-destructive">{i.error}</span>}
      </figcaption>
      <form onSubmit={(e) => { e.preventDefault(); lanzar(() => setImageAltAction(i.id, alt)); }} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 basis-48 flex-col gap-1 text-sm">Texto alternativo<input value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={ALT_MAX} disabled={!editable || pendiente} className={`${campo} w-full`} /></label>
        {editable && alt.trim() !== i.alt && <button type="submit" disabled={pendiente || !alt.trim()} className={boton()}>Guardar</button>}
      </form>
      <div className="flex flex-wrap gap-2">
        {editable && puedeGenerar && i.status !== 'generando' && <button type="button" disabled={pendiente} onClick={() => lanzar(() => regenerateImageAction(i.id))} className={boton()}>{pendiente ? 'Un momento…' : lista ? 'Otra versión' : 'Generar'}</button>}
        {lista && <a href={`${src}?descargar=1`} download className={boton('borde')}>Descargar</a>}
      </div>
      <Mensaje aviso={aviso} />
    </figure>
  );
}

export function FormPublicar({ articleId, sugerida }: { articleId: string; sugerida: string | null }) {
  const { pendiente, lanzar, aviso } = useAccion();
  const [url, setUrl] = useState(sugerida ?? '');
  return (
    <form onSubmit={(e) => { e.preventDefault(); lanzar(() => markArticlePublishedAction(articleId, url)); }} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-sm">Dirección publicada<input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className={`${campo} w-full`} /></label>
        <button type="submit" disabled={pendiente} className={boton()}>Marcar como publicado</button>
      </div>
      <Mensaje aviso={aviso} />
    </form>
  );
}
