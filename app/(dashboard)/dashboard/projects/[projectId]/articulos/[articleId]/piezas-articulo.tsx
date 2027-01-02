'use client';

// SEO v2 · lo que se pulsa en la ficha de un artículo. El servidor limpia y comprueba todo lo que sale de aquí.
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { boton } from '@/components/ui/piezas';
import type { Categorias, Portadas } from '@/lib/core/entradas';
import type { ArticleImageView } from '@/lib/seo/articulos/articulos';
import { ALT_MAX } from '@/lib/seo/articulos/rules';
import { advanceArticleAction, articleCoversAction, assignArticleAction, createArticleDraftAction, markArticlePublishedAction, planArticleAction, prepareImagesAction, publishArticleAction, recheckArticleAction, regenerateImageAction, reviewArticlePublishAction, rewriteArticleAction, unpublishArticleAction, saveArticleHtmlAction, setArticleCoverAction, withdrawArticleAction, setImageAltAction } from '@/lib/seo/articulos-actions';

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

/** Con correcciones sin guardar, el borrador saldría sin ellas (y luego ya no se podrían guardar). */
const sinCambios = async (id: string, fn: (id: string) => Promise<Res>): Promise<Res> => (document.querySelector('[data-sin-guardar]') || leerCopia(id) ? { ok: false, error: 'Tienes cambios sin guardar en el texto: guárdalos o descártalos antes.' } : fn(id));
const ACCION: Record<'avanzar' | 'redactar' | 'comprobar' | 'enlazar' | 'imagenes' | 'borrador', (id: string) => Promise<Res>> = {
  avanzar: advanceArticleAction,
  redactar: (id) => sinCambios(id, rewriteArticleAction),
  comprobar: (id) => recheckArticleAction(id, false),
  enlazar: (id) => recheckArticleAction(id, true),
  imagenes: prepareImagesAction,
  borrador: (id) => sinCambios(id, createArticleDraftAction)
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

/** Al cerrar una confirmación, el foco vuelve al botón que la abrió. */
function useVuelta(abierta: boolean) {
  const boton = useRef<HTMLButtonElement | null>(null);
  const estaba = useRef(false);
  useEffect(() => {
    if (estaba.current && !abierta) boton.current?.focus();
    estaba.current = abierta;
  }, [abierta]);
  return boton;
}
/** La foto que abrirá el artículo: la que ya tiene o una de la biblioteca de la web. */
function ElegirPortada({ id, p, elegida, elige, apagado }: { id: string; p: Portadas; elegida: number | null; elige: (foto: number | null) => void; apagado: boolean }) {
  if (p.actual) {
    return (
      <figure className="space-y-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.actual.url} alt={p.actual.alt} referrerPolicy="no-referrer" className="aspect-video w-48 rounded-lg border object-cover" />
        <figcaption className="text-sm text-muted-foreground">Su portada. Para cambiarla, en WordPress.</figcaption>
      </figure>
    );
  }
  if (!p.candidatas) return <p className="text-sm text-muted-foreground">No tiene portada, y no se han podido ver las fotos de su biblioteca. Puedes ponerla en WordPress.</p>;
  if (!p.candidatas.length) return <p className="text-sm text-muted-foreground">No tiene portada, y en su biblioteca no hay fotos del tema. Puedes ponerla en WordPress.</p>;
  const marco = 'flex min-h-11 cursor-pointer flex-col gap-1 rounded-lg border p-1.5 text-sm has-checked:border-brand has-checked:ring-2 has-checked:ring-brand has-focus-visible:outline-2 has-focus-visible:outline-ring';
  const radio = (foto: number | null) => <input type="radio" name={`portada-${id}`} checked={elegida === foto} disabled={apagado} onChange={() => elige(foto)} className="size-4 shrink-0 accent-brand" />;
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Portada, de su biblioteca</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {p.candidatas.map((f) => (
          <label key={f.id} className={marco}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.miniatura} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full rounded object-cover" />
            <span className="flex items-start gap-2">
              {radio(f.id)}
              <span className="line-clamp-2 min-w-0 wrap-anywhere">{f.alt}{f.usos > 0 && <span className="text-muted-foreground"> · ya sale en {f.usos === 1 ? 'otra página' : `${f.usos} páginas`}</span>}</span>
            </span>
          </label>
        ))}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">{radio(null)}Sin portada</label>
    </fieldset>
  );
}
/** En muchas webs la categoría va en la dirección: se decide antes de publicar. */
function ElegirCategoria({ c, elegida, elige, apagado }: { c: Categorias; elegida: number | null; elige: (id: number | null) => void; apagado: boolean }) {
  const ahora = c.actuales.map((id) => c.opciones.find((o) => o.id === id)?.nombre).join(', ');
  return (
    <div className="space-y-1 text-sm">
      <label className="block space-y-1">
        <span className="font-medium">Categoría</span>
        <select value={elegida ?? ''} disabled={apagado} onChange={(e) => elige(Number(e.target.value) || null)} className={`${campo} block w-full max-w-sm`}>
          <option value="">{ahora || 'Sin categoría'}</option>
          {c.opciones.filter((o) => c.actuales.length !== 1 || o.id !== c.actuales[0]).map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
        </select>
      </label>
      <p role="status" className="text-muted-foreground">{c.actuales.length > 1 && elegida ? `Sustituye a las ${c.actuales.length} que tiene.` : ''}</p>
    </div>
  );
}
type Visto = { huella: string; cambiado: boolean; portadas: Portadas | null; categorias: Categorias | null };
/** Publicar lo que hay ahora en WordPress. Primero se mira: se aprueba eso y no otra cosa. */
export function PublicarEnWeb({ id, publicado }: { id: string; publicado: boolean }) {
  const { pendiente, lanzar, aviso } = useAccion();
  const [visto, setVisto] = useState<Visto | null>(null);
  const [categoria, setCategoria] = useState<number | null>(null);
  const [foto, setFoto] = useState<number | null>(null);
  const abre = useVuelta(Boolean(visto));
  const grupo = useRef<HTMLDivElement>(null);
  // Al abrirse, los controles aún están apagados y no cogen el foco: se espera. Va al primero: la foto, la categoría o el botón.
  const porEnfocar = useRef(false);
  useEffect(() => {
    if (!visto || pendiente || !porEnfocar.current) return;
    porEnfocar.current = false;
    (grupo.current?.querySelector<HTMLElement>('input[type=radio], select, [data-publica]'))?.focus();
  }, [visto, pendiente]);
  const publica = (v: Visto) => lanzar(() => publishArticleAction(id, v.huella, { portada: v.portadas && { hash: v.portadas.hash, poner: foto }, categoria: v.categorias && { hash: v.categorias.hash, poner: categoria } }));
  const mira = () =>
    lanzar(async () => {
      const r = await reviewArticlePublishAction(id);
      if (!r.ok) return r;
      if (r.yaPublicado) return publishArticleAction(id, r.huella);
      setFoto(null);
      setCategoria(null);
      porEnfocar.current = true;
      setVisto(r);
      return { ok: true, message: '' };
    });
  return (
    <div className="space-y-2">
      {visto ? (
        <div ref={grupo} role="group" aria-label="Publicar" className="space-y-2">
          <p role="status" className="text-sm">{visto.cambiado ? 'Alguien lo ha corregido en WordPress: se publica esa versión.' : 'Se publica el texto que has leído aquí.'}{!visto.portadas && ' ¿Ya tiene portada?'}</p>
          {visto.portadas && <ElegirPortada id={id} p={visto.portadas} elegida={foto} elige={setFoto} apagado={pendiente} />}
          {visto.categorias && <ElegirCategoria c={visto.categorias} elegida={categoria} elige={setCategoria} apagado={pendiente} />}
          <div className="flex flex-wrap gap-2">
            <button type="button" data-publica disabled={pendiente} onClick={() => { setVisto(null); publica(visto); }} className={boton('principal')}>Sí, publicar</button>
            <button type="button" disabled={pendiente} onClick={() => setVisto(null)} className={boton('borde')}>Todavía no</button>
          </div>
        </div>
      ) : <button ref={abre} type="button" aria-disabled={pendiente} aria-busy={pendiente} onClick={() => !pendiente && mira()} className={`${boton('principal')} aria-disabled:opacity-60`}>{pendiente ? 'Un momento…' : publicado ? 'Comprobar otra vez' : 'Publicar en la web'}</button>}
      {aviso?.text && <Mensaje aviso={aviso} />}
    </div>
  );
}
/** Un artículo publicado sin portada deja un hueco en los listados de la web: se pone sin retirarlo. */
export function PonerPortada({ id }: { id: string }) {
  const { pendiente, lanzar, aviso } = useAccion();
  const [p, setP] = useState<Portadas | null>(null);
  const [foto, setFoto] = useState<number | null>(null);
  const abre = useVuelta(Boolean(p));
  const grupo = useRef<HTMLDivElement>(null);
  // Como en «Publicar»: el foco espera a que los controles estén encendidos.
  const porEnfocar = useRef(false);
  useEffect(() => {
    if (!p || pendiente || !porEnfocar.current) return;
    porEnfocar.current = false;
    (grupo.current?.querySelector<HTMLElement>('input[type=radio], [data-cierra]'))?.focus();
  }, [p, pendiente]);
  const mira = () => lanzar(async () => {
    const r = await articleCoversAction(id);
    if (!r.ok) return r;
    setFoto(null);
    porEnfocar.current = true;
    setP(r.portadas);
    return { ok: true, message: '' };
  });
  return (
    <div className="space-y-2">
      {p ? (
        <div ref={grupo} role="group" aria-label="Portada" className="space-y-2">
          <ElegirPortada id={id} p={p} elegida={foto} elige={setFoto} apagado={pendiente} />
          <div className="flex flex-wrap gap-2">
            {!p.actual && Boolean(p.candidatas?.length) && <button type="button" disabled={pendiente || !foto} onClick={() => foto && lanzar(() => setArticleCoverAction(id, { hash: p.hash, poner: foto }), () => setP(null))} className={boton('secundario')}>{pendiente ? 'Un momento…' : 'Ponerla'}</button>}
            <button type="button" data-cierra disabled={pendiente} onClick={() => setP(null)} className={boton('borde')}>Cerrar</button>
          </div>
        </div>
      ) : <button ref={abre} type="button" aria-disabled={pendiente} aria-busy={pendiente} onClick={() => !pendiente && mira()} className={`${boton('borde')} aria-disabled:opacity-60`}>{pendiente ? 'Un momento…' : 'Revisar la portada'}</button>}
      {aviso?.text && <Mensaje aviso={aviso} />}
    </div>
  );
}
/** Deshacer una publicación hecha desde aquí. */
export function QuitarDeLaWeb({ id }: { id: string }) {
  const { pendiente, lanzar, aviso } = useAccion();
  const [confirmar, setConfirmar] = useState(false);
  const abre = useVuelta(confirmar);
  return (
    <div className="space-y-2">
      {confirmar ? (
        <>
          <p className="text-sm">Deja de verse en la web y de medirse. El borrador se queda en WordPress.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" autoFocus disabled={pendiente} onClick={() => lanzar(() => unpublishArticleAction(id), () => setConfirmar(false))} className={boton('secundario')}>{pendiente ? 'Un momento…' : 'Sí, quitarlo'}</button>
            <button type="button" disabled={pendiente} onClick={() => setConfirmar(false)} className={boton('borde')}>Dejarlo</button>
          </div>
        </>
      ) : <button ref={abre} type="button" onClick={() => setConfirmar(true)} className={boton('borde')}>Quitar de la web</button>}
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
type Copia = { version: string; title: string; html: string; at: number };
const claveCopia = (id: string) => `brain:seo:articulo:${id}`;
function leerCopia(id: string): Copia | null {
  try {
    const c = JSON.parse(localStorage.getItem(claveCopia(id)) ?? 'null') as Copia | null;
    return c && typeof c.html === 'string' && typeof c.title === 'string' && typeof c.version === 'string' && Number.isFinite(c.at) ? c : null;
  } catch {
    return null;
  }
}
// Sin sitio o en modo privado no hay copia: queda el aviso del navegador al cerrar.
function guardarCopia(id: string, c: Copia) {
  try {
    localStorage.setItem(claveCopia(id), JSON.stringify(c));
  } catch {}
}
function borrarCopia(id: string) {
  try {
    localStorage.removeItem(claveCopia(id));
  } catch {}
}

export function Editor({ articleId, titulo, html, final, version, editable }: { articleId: string; titulo: string; html: string; final: string; version: string; editable: boolean }) {
  const { pendiente, lanzar, aviso } = useAccion();
  const [editando, setEditando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [entero, setEntero] = useState(false);
  const [nuevo, setNuevo] = useState(titulo);
  const [abierta, setAbierta] = useState(version);
  const [sucio, setSucio] = useState(false);
  const [salir, setSalir] = useState(false);
  // Lo corregido se guarda en este navegador mientras se escribe: ni cerrar la pestaña ni cambiar de pantalla lo pierde.
  const [copia, setCopia] = useState<Copia | null>(null);
  useEffect(() => setCopia(leerCopia(articleId)), [articleId, editando]);
  const apunta = (titulo: string) => {
    setSucio(true);
    guardarCopia(articleId, { version: abierta, title: titulo, html: caja.current?.innerHTML ?? '', at: Date.now() });
  };
  useEffect(() => {
    if (!editando || !sucio) return;
    const avisa = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisa);
    return () => window.removeEventListener('beforeunload', avisa);
  }, [editando, sucio]);
  const abrir = (c: Copia | null) => {
    inicial.current = c?.html ?? html;
    setNuevo(c?.title ?? titulo);
    setAbierta(version);
    setSucio(Boolean(c));
    setSalir(false);
    setEditando(true);
  };
  const cerrar = () => {
    if (sucio) borrarCopia(articleId);
    setSucio(false);
    setSalir(false);
    setEditando(false);
  };
  const caja = useRef<HTMLDivElement | null>(null);
  // El texto se pone una sola vez al abrir: si se repintara al escribir el título o al refrescar, se perdería lo corregido.
  const inicial = useRef(html);
  useEffect(() => {
    if (!editando || !caja.current) return;
    caja.current.innerHTML = inicial.current;
    caja.current.focus();
  }, [editando]);
  const guardar = (e: FormEvent) => {
    e.preventDefault();
    // Algunos navegadores separan los párrafos con <div>: el servidor los quitaría y se pegarían.
    const texto = (caja.current?.innerHTML ?? '').replace(/<div\b[^>]*>/gi, '<p>').replace(/<\/div>/gi, '</p>');
    lanzar(() => saveArticleHtmlAction(articleId, { title: nuevo, html: texto, version: abierta }), cerrar);
  };
  if (editando) {
    return (
      <form onSubmit={guardar} data-sin-guardar={sucio ? '' : undefined} className="space-y-3">
        <label className="flex flex-col gap-1 text-sm font-medium">Título<input value={nuevo} onChange={(e) => { setNuevo(e.target.value); apunta(e.target.value); }} required minLength={5} maxLength={120} className={campo} /></label>
        <div ref={caja} role="textbox" aria-multiline aria-label="Texto del artículo" contentEditable suppressContentEditableWarning onInput={() => apunta(nuevo)} className={`${PROSA} max-h-[70vh] min-h-60 overflow-y-auto rounded-lg border border-input bg-background px-4 py-2 focus-visible:outline-2 focus-visible:outline-ring`} />
        <p className="text-sm text-muted-foreground">Los enlaces se vuelven a poner al guardar.</p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar y comprobar'}</button>
          <button type="button" disabled={pendiente} onClick={() => (sucio ? setSalir(true) : cerrar())} className={boton('borde')}>{sucio ? 'Descartar cambios' : 'Cerrar'}</button>
        </div>
        {salir && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-input p-4 text-sm">
            <p className="basis-full">Se pierde lo que has corregido. No se puede recuperar.</p>
            <button type="button" onClick={cerrar} className={boton()}>Sí, descartar</button>
            <button type="button" onClick={() => setSalir(false)} className={boton('borde')}>Seguir editando</button>
          </div>
        )}
        <Mensaje aviso={aviso} />
      </form>
    );
  }
  return (
    <div className="space-y-4">
      {copia && editable && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-info/40 bg-info-soft p-4 text-sm">
          <p className="basis-full"><strong>Tienes cambios sin guardar</strong> del {new Date(copia.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}.{copia.version !== version && ' El artículo ha cambiado después: al guardarlos lo sustituyes.'}</p>
          <button type="button" onClick={() => abrir(copia)} className={boton('principal')}>Recuperarlos</button>
          <button type="button" onClick={() => { borrarCopia(articleId); setCopia(null); }} className={boton('borde')}>Descartarlos</button>
        </div>
      )}
      <div className={entero ? undefined : 'relative max-h-96 overflow-hidden'}>
        <div className={PROSA} dangerouslySetInnerHTML={{ __html: final }} />
        {!entero && <div aria-hidden className="absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-card to-transparent" />}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={entero} onClick={() => setEntero(!entero)} className={boton()}>{entero ? 'Plegar el texto' : 'Leer entero'}</button>
        {editable && !copia && <button type="button" onClick={() => abrir(null)} className={boton()}>Editar</button>}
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
