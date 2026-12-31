'use client';

// Leads y visitas → informes para el cliente: el del mes, que puede prepararse solo, y la revisión de tres meses para copiar.
import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Caja, Chip, TituloSeccion, boton } from '@/components/ui/piezas';
import { informeSoloAction, prepararTrimestreAction } from '@/lib/seo/prepara/actions';
import type { Falta } from '@/lib/seo/prepara/prepara';
import { diaMes, type Estado } from '@/lib/seo/prepara/rules';
import { Copiar, Fecha, Marcha, usePreparar } from '../_ui/preparar';
import { CAMPO } from '../estrategia/vista';

export function Informes({ projectId, solo, falta, inicial, isAdmin }: { projectId: string; solo: boolean; falta: Falta | null; inicial: Estado | null; isAdmin: boolean }) {
  const router = useRouter();
  const [guardando, start] = useTransition();
  const [fallo, setFallo] = useState<string | null>(null);
  const { pedir, id, previo, ocupado, resultado, error } = usePreparar(projectId, inicial);
  const r = resultado?.tipo === 'trimestre' ? resultado : null;
  const cambiar = () =>
    start(async () => {
      const x = await informeSoloAction(projectId, !solo).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setFallo(x.ok ? null : x.error);
      if (x.ok) router.refresh();
    });
  return (
    <Caja aria-label="Informes para el cliente" className="space-y-4">
      <TituloSeccion nota="Brain los prepara. Nada sale sin que alguien lo apruebe.">Informes para el cliente</TituloSeccion>
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-64 text-sm"><strong>Informe del mes</strong> <Chip tono={!solo ? 'neutro' : falta ? 'aviso' : 'bien'}>{!solo ? 'A mano' : falta ? 'Parado' : 'Se prepara solo'}</Chip><span className="mt-1 block text-muted-foreground">{solo ? 'El borrador llega a Para ti desde el día 5.' : 'Con «Preparar el informe del mes», arriba.'}</span></p>
        {isAdmin && <button type="button" disabled={guardando} onClick={cambiar} className={boton('borde')}>{guardando ? 'Guardando…' : solo ? 'Dejar de prepararlo solo' : 'Preparar solo cada mes'}</button>}
      </div>
      {falta && <p className="text-sm text-warning-strong">No se puede preparar. {falta.que} <Link href={falta.href} className="font-medium underline underline-offset-2">{falta.enlace}</Link></p>}
      {fallo && <p role="alert" className="text-sm text-destructive">{fallo}</p>}
      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <p className="min-w-0 flex-1 basis-64 text-sm"><strong>Revisión de tres meses</strong><span className="mt-1 block text-muted-foreground">Qué se hizo, qué cambió y qué toca.</span></p>
        <button type="button" disabled={ocupado} onClick={() => pedir(() => prepararTrimestreAction(projectId))} className={boton('borde')}>{ocupado ? 'Escribiendo…' : r ? 'Preparar otra vez' : 'Preparar revisión'}</button>
      </div>
      <Marcha ocupado={ocupado} error={error} />
      {r && !ocupado && <><Fecha el={previo} /><Revision key={id} projectId={projectId} id={id} texto={r.texto} redactado={r.redactado} /></>}
    </Caja>
  );
}

/** Lo corregido se guarda en este navegador mientras se escribe, como en Artículos. `id`: la revisión de la que salió. */
type Copia = { id: string; texto: string; at: number };
const clave = (projectId: string) => `brain:seo:trimestre:${projectId}`;
function leer(projectId: string): Copia | null {
  try {
    const c = JSON.parse(localStorage.getItem(clave(projectId)) ?? 'null') as Copia | null;
    return c && typeof c.id === 'string' && typeof c.texto === 'string' && Number.isFinite(c.at) ? c : null;
  } catch {
    return null;
  }
}
// Sin sitio o en modo privado no hay copia: el texto sigue en pantalla.
function apuntar(projectId: string, c: Copia | null) {
  try {
    if (c) localStorage.setItem(clave(projectId), JSON.stringify(c));
    else localStorage.removeItem(clave(projectId));
  } catch {}
}

function Revision({ projectId, id, texto: inicial, redactado }: { projectId: string; id: string; texto: string; redactado: boolean }) {
  const [texto, setTexto] = useState(inicial);
  // Correcciones de una revisión anterior: se decide antes de escribir encima.
  const [vieja, setVieja] = useState<Copia | null>(null);
  useEffect(() => {
    const c = leer(projectId);
    if (c?.id === id) setTexto(c.texto);
    else setVieja(c);
  }, [projectId, id]);
  const poner = (t: string) => {
    setTexto(t);
    setVieja(null);
    apuntar(projectId, t === inicial ? null : { id, texto: t, at: Date.now() });
  };
  return (
    <div className="space-y-3">
      {!redactado && <p className="text-sm text-warning-strong">Falta parte de la redacción. Las cifras y las listas están completas.</p>}
      {vieja && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-info/40 bg-info-soft p-4 text-sm">
          <p className="basis-full">Tienes correcciones de la revisión anterior, del {diaMes(new Date(vieja.at).toISOString())}.</p>
          <button type="button" onClick={() => poner(vieja.texto)} className={boton('principal')}>Recuperarlas</button>
          <button type="button" onClick={() => poner(inicial)} className={boton('borde')}>Descartarlas</button>
        </div>
      )}
      <label className="block space-y-1 text-sm font-medium"><span>Texto para el cliente</span><textarea rows={16} readOnly={vieja !== null} value={texto} onChange={(e) => poner(e.target.value)} className={CAMPO} /></label>
      <div className="flex flex-wrap items-center gap-3">
        <Copiar texto={texto}>Copiar texto</Copiar>
        {texto !== inicial && <span className="text-sm text-muted-foreground">Cambios guardados en este navegador.</span>}
      </div>
    </div>
  );
}
