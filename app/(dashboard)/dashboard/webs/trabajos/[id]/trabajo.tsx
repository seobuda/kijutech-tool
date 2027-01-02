'use client';

// Trabajo de Brain: aprobar antes, revisar después o seguir su avance. Arriba, solo lo que una persona tiene que mirar.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { AvisoAccion, useAccionTarea } from '@/components/tareas/accion';
import { Avance } from '@/components/ui/avance';
import { boton, Caja, Chip, TituloSeccion } from '@/components/ui/piezas';
import { aceptarTrabajoAction, aprobarTrabajoAction, cancelarTrabajoAction, corregirCambioAction, deshacerCambioAction, deshacerTrabajoAction, pausarTrabajoAction, seguirTrabajoAction } from '@/lib/web/runs-actions';
import { porMotivo, primeraFilaDistinta } from '@/lib/web/runs/ver-rules';
import { VIVO } from '../estados';

type Vista = { etiqueta: string; antes: string | null; despues: string; contexto?: string; otras?: string[]; /** La página donde se ve, si no es la de la tarjeta. */ url?: string; /** Va fijo al pie de la pantalla: en la foto sale al final. */ alPie?: true };
type Foto = { /** Null: se vio, pero la imagen ya no se guarda. */ src: string | null; ancho: number | null; alto: number | null; /** Si no, solo la primera pantalla. */ entera: boolean };
type Aspecto = { mirando: boolean; /** Se intentó y no se pudo. */ sinVer: boolean; sinComparar: boolean; avisos: string[]; antes: Foto | null; despues: Foto | null };
export type Cambio = { id: string; url: string | null; /** El borrador recién creado, en el editor de WordPress. */ edita: string | null; pagina: string; etiqueta: string; estado: string; dudoso: boolean; muestra: boolean; motivo: string | null; nota: string | null; vista: Vista[]; ya: boolean; /** Solo falta decir a qué página lleva. */ elige: boolean; /** La página a la que lleva la redirección. */ lleva: string | null; /** Hay algo suyo puesto en la web. */ tocada: boolean; /** Se cortó al escribir: puede estar puesta. */ aMedias: boolean; /** Está bien como está: al aceptarlo, no se vuelve a avisar. */ bien: boolean; /** Alguien lo ha cambiado después. */ movida: boolean; /** Cómo se ve la página. Null: no se ha mirado. */ aspecto: Aspecto | null };
const CAMPO = 'w-full rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-brand';
const SUAVE = 'inline-flex min-h-11 items-center px-2 text-sm font-medium underline underline-offset-2 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-brand';
const PLIEGUE = 'flex min-h-11 cursor-pointer list-none items-center gap-2 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden';
const Flecha = () => <ChevronRight className="size-4 transition-transform group-open/d:rotate-90" aria-hidden />;
const ACABADO = ['aceptada', 'deshecha', 'cancelada', 'fallida'];

/** Abre la página por donde está el cambio: el navegador lo busca y lo resalta. */
function enlaceA(c: Cambio): string | null {
  if (!c.url) return null;
  const v = c.vista[0];
  if (!v || !['Enlace', 'Frase nueva', 'Sección nueva', 'De H1 a H2'].includes(v.etiqueta)) return c.url;
  return `${c.url}#:~:text=${encodeURIComponent(v.despues.split('\n')[0].split(/\s+/).slice(0, 8).join(' '))}`;
}
/** El trozo cambiado, resaltado dentro de su frase. */
function Resaltado({ texto, contexto }: { texto: string; contexto?: string }) {
  const i = contexto?.indexOf(texto) ?? -1;
  if (!contexto || i < 0) return <span className="whitespace-pre-line">{texto}{contexto && <span className="block text-muted-foreground">{contexto}</span>}</span>;
  return <>{contexto.slice(0, i)}<mark className="rounded bg-brand/25 px-0.5 text-foreground">{texto}</mark>{contexto.slice(i + texto.length)}</>;
}
function Vistas({ vista, elige }: { vista: Vista[]; /** Las otras propuestas, debajo de lo suyo. */ elige?: (v: Vista) => ReactNode }) {
  return (
    <dl className="space-y-3 text-sm [overflow-wrap:anywhere]">
      {vista.map((v, i) => (
        <div key={i} className="space-y-1">
          <dt className="font-medium text-muted-foreground">{v.url ? <a href={v.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 underline underline-offset-2 [overflow-wrap:anywhere]">{v.etiqueta}<ExternalLink className="size-4 shrink-0" aria-hidden /><span className="sr-only">(pestaña nueva)</span></a> : v.etiqueta}</dt>
          {v.antes && <dd className="text-muted-foreground line-through decoration-1">{v.antes}</dd>}
          <dd className="max-w-prose">{<Resaltado texto={v.despues} contexto={v.contexto} />}</dd>
          {elige && v.otras && v.otras.length > 0 && <dd className="pt-2">{elige(v)}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** La página en un móvil, antes y después. */
const MUESTRA = 52;
const puntos = (im: HTMLImageElement) => {
  const lienzo = document.createElement('canvas');
  lienzo.width = MUESTRA;
  lienzo.height = im.naturalHeight;
  const g = lienzo.getContext('2d', { willReadFrequently: true });
  g?.drawImage(im, 0, 0, MUESTRA, im.naturalHeight);
  return g?.getImageData(0, 0, MUESTRA, im.naturalHeight).data ?? null;
};
/** Una página en móvil mide decenas de pantallas: las dos capturas se abren donde empieza el cambio. */
function alCambio(caja: HTMLElement, alPie: boolean) {
  const [antes, despues] = [...caja.querySelectorAll('img')];
  if (!antes?.naturalHeight || !despues?.naturalHeight || !despues.clientHeight || antes.naturalWidth !== despues.naturalWidth || caja.dataset.puesta) return;
  caja.dataset.puesta = '1';
  // Quien ya se ha movido manda.
  if (antes.parentElement!.scrollTop > 0 || despues.parentElement!.scrollTop > 0) return;
  if (alPie) { for (const im of [antes, despues]) im.parentElement!.scrollTop = im.parentElement!.scrollHeight; return; }
  const [a, b] = [puntos(antes), puntos(despues)];
  const fila = a && b && primeraFilaDistinta(a, b, MUESTRA);
  if (fila) for (const im of [antes, despues]) im.parentElement!.scrollTop = Math.max(0, fila - 40) * (im.clientHeight / im.naturalHeight);
}

function AntesDespues({ c }: { c: Cambio }) {
  const fotosRef = useRef<HTMLDivElement>(null);
  // Es una ayuda: si el navegador no deja leer la imagen, se ve desde arriba.
  const colocar = () => { try { if (fotosRef.current) alCambio(fotosRef.current, c.vista.some((v) => v.alPie)); } catch { /* desde arriba */ } };
  // Una captura ya guardada en el navegador puede cargar antes de que esto escuche.
  useEffect(colocar, []);
  const a = c.aspecto;
  if (!a) return null;
  if (a.mirando) return <p role="status" className="text-sm text-muted-foreground">Brain está mirando cómo ha quedado…</p>;
  const fotos = [['Antes', a.antes], ['Después', a.despues]] as const;
  return (
    <>
      {a.avisos.map((t) => <p key={t} className="text-sm font-medium">{t}</p>)}
      {a.sinVer && <p className="text-sm text-muted-foreground">Brain no ha podido ver cómo ha quedado. Abre la página.</p>}
      {a.sinComparar && <p className="text-sm text-muted-foreground">Brain no ha podido comparar si se lee igual que antes. Compruébalo tú.</p>}
      {(a.antes?.src || a.despues?.src) && (
        <details className="group/d" open={a.avisos.length > 0} onToggle={colocar}>
          <summary className={PLIEGUE}><Flecha />Ver antes y después</summary>
          <div ref={fotosRef} className="grid max-w-2xl gap-4 sm:grid-cols-2">
            {fotos.map(([t, f]) => (
              <figure key={t} className="min-w-0 space-y-1">
                <figcaption className="text-sm font-medium text-muted-foreground">{t}{f?.src && !f.entera && ' · solo la primera pantalla'}</figcaption>
                {f?.src ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <div tabIndex={0} role="group" aria-label={`${t}: ${c.pagina} en un móvil`} className="max-h-128 overflow-hidden rounded-lg sm:overflow-y-auto border focus-visible:outline-2 focus-visible:outline-brand"><img src={f.src} onLoad={colocar} alt={`${c.pagina} en un móvil, ${t.toLowerCase()}`} width={f.ancho ?? undefined} height={f.alto ?? undefined} loading="lazy" className="h-auto w-full" /></div>
                    <a href={f.src} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm underline underline-offset-2">Ver entera<ExternalLink className="size-4" aria-hidden /><span className="sr-only">{t.toLowerCase()} (pestaña nueva)</span></a>
                  </>
                ) : <p className="text-sm text-muted-foreground">{f ? 'Ya no se guarda la imagen.' : 'No se pudo ver.'}</p>}
              </figure>
            ))}
          </div>
        </details>
      )}
    </>
  );
}

type Destino = 'pagina' | 'retirar' | null;
type Accion = ReturnType<typeof useAccionTarea>;
function Tarjeta({ runId, c, casilla, acciones }: { runId: string; c: Cambio; casilla?: ReactNode; acciones: { corregir?: boolean; deshacer?: boolean; /** Lo que se pide es una dirección. */ destino?: Destino } }) {
  // Cada página contesta en su sitio: con varias, un aviso al final no se vería.
  const a = useAccionTarea();
  const [quita, setQuita] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [nota, setNota] = useState('');
  // Al elegir otro título, la descripción ya escrita y las demás opciones se quedan.
  const descripcion = c.vista.find((v) => v.etiqueta === 'Descripción')?.despues;
  const elegir = (v: Vista, o: string) => [`Título exacto: ${o}`, descripcion && `Descripción exacta: ${descripcion}`, `Otros: ${JSON.stringify([v.despues, ...(v.otras ?? [])].filter((x) => x !== o))}`].filter(Boolean).join(' || ');
  const otros = (v: Vista) => (
    <>
      <p className="font-medium text-muted-foreground">Otras opciones</p>
      <ul className="divide-y">
        {(v.otras ?? []).map((o) => (
          <li key={o} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="min-w-0 flex-1 basis-48">{o}</span>
            <button type="button" disabled={a.pendiente} aria-label={`Usar esta: «${o}»`} onClick={() => a.enviar(() => corregirCambioAction(runId, c.id, elegir(v, o)))} className={boton('borde')}>Usar esta</button>
          </li>
        ))}
      </ul>
    </>
  );
  // La dirección rota no enseña nada: lo que hay que mirar es a dónde lleva.
  const url = c.vista.some((v) => v.url) ? null : c.edita ?? (c.tocada ? enlaceA(c) : c.lleva ?? (c.elige ? null : enlaceA(c)));
  return (
    <li className="space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id={`p-${c.id}`} className="min-w-0 flex-1 basis-60 text-sm font-semibold [overflow-wrap:anywhere]">{c.pagina}</h3>
        {c.aspecto && c.aspecto.avisos.length > 0 && <Chip tono="aviso">Míralo</Chip>}
        {c.movida && <Chip tono="aviso">Cambió después</Chip>}
        {url && <a href={url} target="_blank" rel="noreferrer" aria-describedby={`p-${c.id}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium underline underline-offset-2">{c.edita ? 'Abrir el borrador en WordPress' : !c.lleva ? 'Abrir la página' : c.tocada ? 'Probar la redirección' : 'Abrir el destino'}<ExternalLink className="size-4" aria-hidden /><span className="sr-only">(pestaña nueva)</span></a>}
      </div>
      {c.motivo && <p className="text-sm font-medium">{c.motivo}</p>}
      {c.vista.length > 0 && <Vistas vista={c.vista} elige={acciones.corregir ? otros : undefined} />}
      <AntesDespues c={c} />
      {(casilla || acciones.corregir || acciones.deshacer) && (
        <div className="flex flex-wrap items-center gap-2">
          {casilla}
          {acciones.corregir && <button type="button" disabled={a.pendiente} aria-expanded={abierto} aria-describedby={`p-${c.id}`} onClick={() => { setAbierto(!abierto); setQuita(false); }} className={c.elige ? boton('secundario') : SUAVE}>{acciones.destino ? 'Elegir la página' : c.elige ? 'Responder' : 'Pedir otra cosa'}</button>}
          {acciones.deshacer && <button type="button" disabled={a.pendiente} aria-expanded={quita} aria-describedby={`p-${c.id}`} onClick={() => { setQuita(!quita); setAbierto(false); }} className={SUAVE}>Dejarla como estaba</button>}
        </div>
      )}
      {quita && <Confirmar texto="Vuelve a como estaba antes de que Brain la tocara." si="Sí, dejarla como estaba" a={a} hace={() => deshacerCambioAction(runId, c.id)} no={() => setQuita(false)} />}
      {abierto && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); a.enviar(() => corregirCambioAction(runId, c.id, nota), () => { setAbierto(false); setNota(''); }); }}>
          <label className="block space-y-1 text-sm font-medium">{acciones.destino === 'retirar' ? '¿A qué página debe llevar? Escribe «retirar» para quitarla.' : acciones.destino ? '¿A qué página de esta web debe llevar?' : c.elige ? 'Lo que Brain necesita saber' : '¿Qué cambiarías?'}<textarea autoFocus rows={2} placeholder={acciones.destino ? 'Por ejemplo: /servicios/reformas/' : undefined} maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} className={CAMPO} /></label>
          <button type="submit" disabled={a.pendiente || nota.trim().length < (acciones.destino || c.elige ? 2 : 5)} className={boton('principal')}>{acciones.destino === 'pagina' ? 'Usar esta página' : acciones.destino ? 'Seguir con esto' : c.elige ? 'Seguir con esto' : 'Repetir'}</button>
        </form>
      )}
      <AvisoAccion aviso={a.aviso} lento={a.lento} />
    </li>
  );
}
const Lista = ({ children }: { children: ReactNode }) => <ul className="divide-y rounded-xl border bg-card">{children}</ul>;
function Casilla({ marcada, cambia, texto }: { marcada: boolean; cambia: () => void; texto: string }) {
  return <label className="flex min-h-11 cursor-pointer items-center gap-2 pr-2 text-sm font-medium"><input type="checkbox" checked={marcada} onChange={cambia} className="size-5 accent-brand" />{texto}</label>;
}

export function Trabajo({ id, estado, error, huella, antes, cambios, puede, tarea, destino, borrador }: { id: string; estado: string; error: string | null; huella: string | null; antes: boolean; cambios: Cambio[]; puede: boolean; tarea: string | null; destino: Destino; /** Deja páginas en borrador: nadie las ve hasta publicarlas en WordPress. */ borrador: boolean }) {
  const a = useAccionTarea();
  const router = useRouter();
  const [vistos, setVistos] = useState<string[]>([]);
  const [fuera, setFuera] = useState<string[]>([]);
  const [deshacer, setDeshacer] = useState(false);
  const vivo = VIVO.includes(estado);
  const mirando = estado === 'por_revisar' && cambios.some((c) => c.aspecto?.mirando);
  useEffect(() => {
    if (!vivo && !mirando) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, 6000);
    return () => clearInterval(t);
  }, [vivo, mirando, router]);

  const pon = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const revisa = estado === 'por_revisar';
  const preparados = cambios.filter((c) => c.estado === 'preparado');
  const bien = cambios.filter((c) => ['comprobado', 'aceptado'].includes(c.estado));
  const mirar = revisa ? bien.filter((c) => c.dudoso || c.muestra).sort((x, y) => Number(y.dudoso) - Number(x.dudoso)) : [];
  // Parado porque algo no se ve bien: lo primero, esa página.
  const paradas = estado === 'pausada' ? bien.filter((c) => c.tocada && (c.aspecto?.avisos.length ?? 0) > 0) : [];
  const puestas = bien.filter((c) => c.tocada);
  const miradas = puestas.filter((c) => c.aspecto && !c.aspecto.mirando && !c.aspecto.sinVer).length;
  const resto = estado === 'lista' ? [] : bien.filter((c) => !mirar.includes(c) && !paradas.includes(c));
  const vueltas = cambios.filter((c) => c.estado === 'deshecho' && !c.tocada);
  const mano = cambios.filter((c) => !vueltas.includes(c) && ['falta', 'manual', 'deshecho'].includes(c.estado) || (!vivo && c.estado === 'aplicando'));
  const { sueltas, grupos } = porMotivo(mano);
  const sin = cambios.filter((c) => ['omitido', 'descartado'].includes(c.estado));
  const asi = sin.filter((c) => c.bien).length;
  const van = cambios.filter((c) => !['pendiente', 'preparado', 'aplicando'].includes(c.estado) || (estado === 'preparando' && c.estado === 'preparado')).length;
  const sinHacer = !vivo && estado !== 'lista' ? cambios.filter((c) => ['pendiente', 'preparado'].includes(c.estado)).length : 0;
  const faltan = mirar.filter((c) => !vistos.includes(c.id)).length;
  const publica = preparados.filter((c) => !fuera.includes(c.id)).length;
  const tocadas = cambios.some((c) => c.tocada || c.aMedias);
  // El título ya dice que han vuelto a como estaban: el motivo de cada una lo repetiría.
  const listaVueltas = <Lista>{vueltas.map((c) => <Tarjeta key={c.id} runId={id} c={{ ...c, vista: [], motivo: null }} acciones={{ corregir: puede && revisa, destino }} />)}</Lista>;
  const decide = puede && !vivo && !ACABADO.includes(estado);

  return (
    <div className="space-y-6">
      {error && <p role="status" className={`rounded-xl border px-4 py-3.5 text-sm font-medium ${estado === 'pausada' ? 'border-warning/40 bg-warning-soft' : 'bg-card'}`}>{error}</p>}
      {vivo && estado !== 'programada' && (
        <Caja className="space-y-2">
          <Avance hechos={van} total={cambios.length} />
          <p role="status" className="text-sm tabular-nums">{van} de {cambios.length === 1 ? '1 cambio' : `${cambios.length} cambios`}</p>
          {antes && estado === 'preparando' && <p className="text-sm text-muted-foreground">No se publica nada hasta que lo apruebes.</p>}
        </Caja>
      )}

      {sinHacer > 0 && <p className="text-sm font-medium tabular-nums">{sinHacer === 1 ? 'Queda 1 sin hacer' : `Quedan ${sinHacer} sin hacer`}, de {cambios.length}.</p>}

      {estado === 'lista' && (
        <section className="space-y-3">
          <TituloSeccion nota="Nada se ha publicado todavía.">Qué va a cambiar</TituloSeccion>
          <Lista>{preparados.map((c) => <Tarjeta key={c.id} runId={id} c={c} acciones={{ corregir: puede, destino }} casilla={puede && preparados.length > 1 && <Casilla marcada={!fuera.includes(c.id)} cambia={() => setFuera(pon(fuera, c.id))} texto={borrador ? 'Crear' : 'Publicar'} />} />)}</Lista>
        </section>
      )}
      {paradas.length > 0 && (
        <section className="space-y-3">
          <TituloSeccion>Míralo antes de seguir</TituloSeccion>
          <Lista>{paradas.map((c) => <Tarjeta key={c.id} runId={id} c={c} acciones={{ destino, deshacer: puede && c.tocada }} />)}</Lista>
        </section>
      )}
      {revisa && !mirando && puestas.some((c) => c.aspecto) && miradas < puestas.length && <p className="text-sm text-muted-foreground tabular-nums">Brain ha mirado el aspecto de {miradas} de {puestas.length} {puestas.length === 1 ? 'página' : 'páginas'}.</p>}
      {mirar.length > 0 && (
        <section className="space-y-3">
          <TituloSeccion nota={resto.length > 0 ? 'Una muestra y lo que Brain no tiene claro.' : undefined}>{borrador ? 'Míralo en WordPress' : 'Míralo en la web'}</TituloSeccion>
          <Lista>{mirar.map((c) => <Tarjeta key={c.id} runId={id} c={c} acciones={{ corregir: puede, destino, deshacer: puede && c.tocada }} casilla={puede && <Casilla marcada={vistos.includes(c.id)} cambia={() => setVistos(pon(vistos, c.id))} texto="Está bien" />} />)}</Lista>
        </section>
      )}
      {mano.length > 0 && (
        <section className="space-y-3">
          <TituloSeccion>{revisa || ACABADO.includes(estado) ? 'Falta hacerlo a mano' : 'Brain no ha podido'}</TituloSeccion>
          {sueltas.length > 0 && <Lista>{sueltas.map((c) => <Tarjeta key={c.id} runId={id} c={{ ...c, vista: [] }} acciones={{ corregir: puede && (c.elige ? revisa || estado === 'lista' : revisa && c.estado !== 'manual'), destino, deshacer: puede && c.tocada && (revisa || estado === 'pausada') }} />)}</Lista>}
          {grupos.length > 0 && (
            <Lista>
              {grupos.map((g) => (
                <li key={g.motivo} className="px-4 pt-4 pb-1">
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{g.motivo}</p>
                  <details className="group/d">
                    <summary className={PLIEGUE}><Flecha />Ver las {g.paginas.length} páginas</summary>
                    <ul className="pb-3">
                      {g.paginas.map((c) => <li key={c.id} className="text-sm [overflow-wrap:anywhere]">{c.url ? <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 underline underline-offset-2">{c.pagina}<ExternalLink className="size-4 shrink-0" aria-hidden /><span className="sr-only">(pestaña nueva)</span></a> : c.pagina}</li>)}
                    </ul>
                  </details>
                </li>
              ))}
            </Lista>
          )}
        </section>
      )}

      {vueltas.length > 5 && (
        <details className="group/d">
          <summary className={PLIEGUE}><Flecha />Han vuelto a como estaban ({vueltas.length})</summary>
          {listaVueltas}
        </details>
      )}
      {vueltas.length > 0 && vueltas.length <= 5 && (
        <section className="space-y-3">
          <TituloSeccion>{vueltas.length === 1 ? 'Ha vuelto a como estaba' : 'Han vuelto a como estaban'}</TituloSeccion>
          {listaVueltas}
        </section>
      )}

      {decide && (
        <Caja tono="foco" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {estado === 'lista' && <button type="button" disabled={a.pendiente || !publica || !huella} onClick={() => a.enviar(() => aprobarTrabajoAction(id, huella!, fuera))} className={boton('principal')}>{borrador ? (publica === 1 ? 'Crear el borrador' : `Crear ${publica} borradores`) : publica === 1 ? 'Publicar el cambio' : `Publicar ${publica} cambios`}</button>}
            {revisa && <button type="button" disabled={a.pendiente || faltan > 0 || mirando} aria-describedby="faltan" onClick={() => a.enviar(() => aceptarTrabajoAction(id, vistos))} className={boton(cambios.some((c) => c.elige) ? 'borde' : 'principal')}>{bien.length ? 'Dar por bueno' : 'Entendido'}</button>}
            {estado === 'pausada' && <button type="button" disabled={a.pendiente} onClick={() => a.enviar(() => seguirTrabajoAction(id))} className={boton('principal')}>Seguir</button>}
            {(revisa || estado === 'pausada') && tocadas && <button type="button" disabled={a.pendiente} aria-expanded={deshacer} onClick={() => setDeshacer(!deshacer)} className={boton('borde')}>Deshacer todo</button>}
            {(estado === 'lista' || (estado === 'pausada' && !tocadas)) && <button type="button" disabled={a.pendiente} onClick={() => a.enviar(() => cancelarTrabajoAction(id))} className={boton('borde')}>Cancelar</button>}
            {estado === 'pausada' && tocadas && <button type="button" disabled={a.pendiente} onClick={() => a.enviar(() => cancelarTrabajoAction(id))} className={boton()}>Dejarlo aquí y revisar</button>}
            {(mirando || faltan > 0) && <p id="faltan" role="status" className="text-sm text-muted-foreground">{mirando ? 'Brain está mirando cómo ha quedado. Espera un momento.' : faltan === 1 ? 'Queda 1 por mirar' : `Quedan ${faltan} por mirar`}</p>}
          </div>
          {revisa && tarea && asi > 0 && <p className="text-sm text-muted-foreground">{asi === 1 ? 'Una página está bien como está' : `${asi} páginas están bien como están`}. Al cerrar la revisión no se vuelve a avisar. {asi === 1 ? 'Está en «No hacía falta» y se reabre' : 'Están en «No hacía falta» y se reabren'} en «Salud web».</p>}
          {deshacer && <Confirmar texto="Todo vuelve a como estaba." si="Sí, deshacer" a={a} hace={() => deshacerTrabajoAction(id)} no={() => setDeshacer(false)} />}
        </Caja>
      )}
      {puede && ['preparando', 'aplicando'].includes(estado) && <button type="button" disabled={a.pendiente} onClick={() => a.enviar(() => pausarTrabajoAction(id))} className={boton('borde')}>Parar</button>}
      {puede && estado === 'programada' && <button type="button" disabled={a.pendiente} onClick={() => a.enviar(() => cancelarTrabajoAction(id))} className={boton('borde')}>Cancelar</button>}
      {(vivo || a.pendiente || a.aviso?.ok === false) && <AvisoAccion aviso={a.aviso} lento={a.lento} />}
      {!puede && !vivo && !ACABADO.includes(estado) && <p className="text-sm text-muted-foreground">Lo decide el responsable de SEO.</p>}

      {resto.length > 0 && (
        <details className="group/d" open={ACABADO.includes(estado) && resto.length <= 5}>
          <summary className={PLIEGUE}><Flecha />{revisa ? 'Los demás, comprobados por Brain' : 'Hecho'} ({resto.length})</summary>
          <Lista>{resto.map((c) => <Tarjeta key={c.id} runId={id} c={c} acciones={{ corregir: puede && revisa && !c.ya, destino, deshacer: puede && revisa && c.tocada }} />)}</Lista>
        </details>
      )}
      {sin.length > 0 && (
        <details className="group/d" open={sin.length === cambios.length && sin.length <= 5}>
          <summary className={PLIEGUE}><Flecha />No hacía falta ({sin.length})</summary>
          <Lista>{sin.map((c) => <Tarjeta key={c.id} runId={id} c={{ ...c, vista: [] }} acciones={{}} />)}</Lista>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {tarea && <Link href={tarea} className={boton(ACABADO.includes(estado) ? 'principal' : 'secundario')}>Volver a la tarea</Link>}
        {puede && estado === 'aceptada' && tocadas && !deshacer && <button type="button" onClick={() => setDeshacer(true)} className={boton('borde')}>Deshacer todo</button>}
      </div>
      {estado === 'aceptada' && deshacer && <Confirmar texto="Todo vuelve a como estaba y la tarea se reabre." si="Sí, deshacer" a={a} hace={() => deshacerTrabajoAction(id)} no={() => setDeshacer(false)} />}
    </div>
  );
}
function Confirmar({ texto, si, hace, no, a }: { texto: string; si: string; hace: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>; no: () => void; a: Accion }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
      <p className="basis-full text-sm">{texto}</p>
      <button type="button" disabled={a.pendiente} onClick={() => a.enviar(hace, no)} className={boton('principal')}>{si}</button>
      <button type="button" autoFocus disabled={a.pendiente} onClick={no} className={boton('borde')}>Volver</button>
    </div>
  );
}
