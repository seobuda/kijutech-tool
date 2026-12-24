'use client';

// Google Ads v2 · Informe: el documento (una tarjeta más, con el tema elegido) y la lista «Antes de pasarlo». Se guarda como asunto y texto, igual que
// siempre. «Pasar a mi responsable» lo deja pendiente de su aprobación: no se envía nada al cliente.
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, useTransition } from 'react';
import { cn } from '@/lib/utils';
import { num, plural } from '@/lib/ads/format';
import { cifras, componInforme, frase, origenes, palabrasTecnicas, titulos, type DatosInforme, type Partes } from '@/lib/ads/informe-v2';
import { saveAdsReportAction, sendAdsReportAction } from '@/lib/ads/revision-actions';
import { SIN_GUARDAR_ATTR } from '@/lib/ads/vistas';
import { Caja, TituloSeccion, boton } from '../../../_ui/v2';
import { CopyButton } from '../revision-ui';

type Props = {
  accountId: string; month: string; cliente: string | null; datos: DatosInforme | null;
  inicial: { asunto: string; partes: Partes | null; texto: string };
  anotaciones: string[]; automatico: string | null; canEdit: boolean; esResponsable?: boolean; guardado: boolean; noSePuede: string | null; reunion: string;
  /** El texto aprobado no llegó a salir: reintentarlo es del responsable; aquí solo se puede pasar una corrección. */
  envioFallido: boolean;
};

const LISTA = ['Las cifras coinciden con la factura de Google', 'He escrito qué hicimos, con mis palabras', 'No queda ninguna palabra técnica', 'No promete nada que no sepamos cumplir'] as const;
// Los mismos colores que `BarraOrigen` del Resumen: un origen, un color.
const TONO = { nuevos: 'bg-brand', marca: 'bg-chart-2', automatica: 'bg-chart-3' };
const CAMPO = 'w-full rounded-lg border border-dashed border-muted-foreground/80 bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring read-only:border-transparent read-only:px-0';

function Apartado({ titulo, valor, onChange, soloLeer, placeholder, filas = 3 }: { titulo: string; valor: string; onChange: (v: string) => void; soloLeer: boolean; placeholder?: string; filas?: number }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-muted-foreground">{titulo}</label>
      <textarea id={id} className={CAMPO} rows={filas} maxLength={4000} value={valor} readOnly={soloLeer} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Editor(p: Props) {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const [asunto, setAsunto] = useState(p.inicial.asunto);
  const [partes, setPartes] = useState(p.inicial.partes);
  const [texto, setTexto] = useState(p.inicial.texto);
  const [marcas, setMarcas] = useState<boolean[]>(LISTA.map(() => false));
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const { datos } = p;
  const porPartes = datos !== null && partes !== null;
  const cuerpo = porPartes ? componInforme(datos, partes) : texto;
  const cambiado = asunto !== p.inicial.asunto || cuerpo !== p.inicial.texto;
  const sinGuardar = p.canEdit && cambiado;
  useEffect(() => {
    if (!sinGuardar) return;
    const avisa = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisa);
    return () => window.removeEventListener('beforeunload', avisa);
  }, [sinGuardar]);
  const tecnicas = palabrasTecnicas(`${asunto}\n${cuerpo}`);
  const sinEscribir = porPartes && !partes.hicimos.trim();
  const falta = p.noSePuede ?? (p.envioFallido && !cambiado ? 'El envío falló. Corrige el texto para volver a pasarlo.' : sinEscribir ? 'Falta escribir qué hicimos este mes.' : marcas.every(Boolean) ? null : 'Marca las cuatro casillas para poder pasarlo.');
  const pon = (campo: keyof Partes) => (v: string) => setPartes((x) => x && { ...x, [campo]: v });
  const guardar = async () => {
    const r = await saveAdsReportAction(p.accountId, p.month, asunto, cuerpo);
    if (!r.ok) setMsg({ ok: false, texto: r.error });
    return r.ok;
  };
  const de = datos ? origenes(datos) : [];
  const total = de.reduce((s, x) => s + x.n, 0);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]" {...(sinGuardar ? { [SIN_GUARDAR_ATTR]: '' } : {})}>
      <article aria-label="Informe para el cliente" className="space-y-5 rounded-xl border bg-card p-6 text-card-foreground">
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
            <span>Para: {p.cliente ?? 'sin cliente'} ·</span>
            <label className="flex min-w-0 flex-1 basis-60 items-baseline gap-1.5">
              Asunto:
              <input className="min-w-0 flex-1 border-b border-dashed border-muted-foreground/80 bg-transparent text-foreground read-only:border-transparent focus-visible:outline-2 focus-visible:outline-ring" maxLength={300} value={asunto} readOnly={!p.canEdit} onChange={(e) => setAsunto(e.target.value)} />
            </label>
          </div>
          {porPartes && <p className="text-xl leading-snug font-bold text-pretty">{frase(datos)}</p>}
        </div>
        {porPartes ? (
          <>
            <dl className="grid gap-3 sm:grid-cols-3">
              {cifras(datos).map((c) => (
                <div key={c.etiqueta} className="rounded-lg border px-4 py-3">
                  <dt className="text-sm text-muted-foreground">{c.etiqueta}</dt>
                  <dd className="text-2xl font-bold tabular-nums">{c.valor}</dd>
                </div>
              ))}
            </dl>
            <div>
              <h2 className="mb-1.5 text-sm font-semibold text-muted-foreground">{titulos(datos).origen}</h2>
              {de.length ? (
                <>
                  <div aria-hidden className="flex h-6 gap-0.5 overflow-hidden rounded-md">
                    {de.map((o) => <div key={o.clave} className={TONO[o.clave]} style={{ width: `${(o.n / total) * 100}%` }} />)}
                  </div>
                  <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {de.map((o) => <li key={o.clave} className="flex items-center gap-1.5"><span aria-hidden className={cn('size-2.5 rounded-sm', TONO[o.clave])} />{o.etiqueta} · <b className="tabular-nums">{num(o.n)}</b></li>)}
                  </ul>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Este mes no se puede separar: este apartado no sale en el informe.</p>
              )}
            </div>
            <Apartado titulo={titulos(datos).hicimos} valor={partes.hicimos} onChange={pon('hicimos')} soloLeer={!p.canEdit} filas={4} placeholder={`Escribe aquí 2 o 3 cosas, con tus palabras. Brain tiene ${plural(p.anotaciones.length, 'anotación', 'anotaciones')} de este mes para ayudarte: están debajo.`} />
            <Apartado titulo={titulos(datos).esperamos} valor={partes.esperamos} onChange={pon('esperamos')} soloLeer={!p.canEdit} />
            <Apartado titulo={titulos(datos).necesitamos} valor={partes.necesitamos} onChange={pon('necesitamos')} soloLeer={!p.canEdit} />
          </>
        ) : (
          <Apartado titulo="Texto del informe" valor={texto} onChange={setTexto} soloLeer={!p.canEdit} filas={24} />
        )}
      </article>

      <aside className="space-y-4">
        {p.canEdit && (
          <Caja aria-label="Antes de pasarlo">
            <TituloSeccion>Antes de pasarlo</TituloSeccion>
            <ul className="mt-2 text-sm">
              {LISTA.map((t, i) => (
                <li key={t}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 py-1">
                    <input type="checkbox" className="size-4 shrink-0 accent-brand" checked={marcas[i]} onChange={(e) => setMarcas((m) => m.map((x, j) => (j === i ? e.target.checked : x)))} />
                    {t}
                  </label>
                </li>
              ))}
            </ul>
            {tecnicas.length > 0 && (
              <div role="status" className="mt-2 rounded-lg bg-warning-soft p-2.5 text-sm">
                <p className="font-medium text-warning-strong">Palabras técnicas</p>
                <ul>{tecnicas.map((t) => <li key={t.palabra}><u>{t.palabra}</u>: mejor «{t.mejor}»</li>)}</ul>
              </div>
            )}
            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button" className={boton('principal')} disabled={pendiente || falta !== null} aria-describedby="falta"
                onClick={() => start(async () => {
                  if ((cambiado || !p.guardado) && !(await guardar())) return;
                  const r = await sendAdsReportAction(p.accountId, p.month);
                  setMsg({ ok: r.ok, texto: r.ok ? r.message : r.error });
                  router.refresh();
                })}
              >
                {p.esResponsable ? 'Dejarlo listo para aprobar' : 'Pasar a mi responsable'}
              </button>
              <button type="button" className={boton('borde')} disabled={pendiente || (!cambiado && p.guardado)} onClick={() => start(async () => { if (await guardar()) { setMsg({ ok: true, texto: 'Borrador guardado.' }); router.refresh(); } })}>Guardar borrador</button>
            </div>
            <p id="falta" className="mt-2 text-sm text-muted-foreground">{falta ?? (p.esResponsable ? 'No se envía todavía: después lo apruebas tú.' : 'No se envía: lo verá tu responsable y decidirá.')}</p>
            {msg && <p role={msg.ok ? 'status' : 'alert'} className={cn('mt-2 text-sm', msg.ok ? 'text-success' : 'text-destructive')}>{msg.texto}</p>}
          </Caja>
        )}
        <Caja aria-label="Ficha para la reunión">
          <TituloSeccion>Ficha para la reunión</TituloSeccion>
          <p className="mt-1 text-sm text-muted-foreground">Una página con lo mismo, lista para tener delante en la llamada con el cliente.</p>
          <details className="mt-3">
            <summary className={boton('secundario')}>Abrir la ficha</summary>
            <pre className="my-3 max-h-96 overflow-auto text-sm whitespace-pre-wrap">{p.reunion}</pre>
            <CopyButton text={p.reunion} label="Copiar la ficha" />
          </details>
        </Caja>
        <Caja aria-label="Otras formas" className="space-y-2">
          <CopyButton text={`${asunto}\n\n${cuerpo}`} label="Copiar el informe" />
          {p.canEdit && p.automatico && porPartes && (
            <button type="button" className={boton('borde', 'w-full')} onClick={() => { setTexto(p.automatico!); setPartes(null); }}>Usar el texto largo de Brain</button>
          )}
        </Caja>
        <Caja tono="duda"><p className="text-sm text-muted-foreground">El informe lo envía siempre tu responsable. Brain no manda nada al cliente por su cuenta.</p></Caja>
      </aside>
    </div>
  );
}
