'use client';

// Estrategia SEO · lo que cuenta una persona del proyecto, y lo que Brain ha entendido (30 dic 2026). Opcional.
import { useEffect, useState } from 'react';
import { Caja, boton } from '@/components/ui/piezas';
import { guardarContextoAction } from '@/lib/seo/paginas-actions';
import type { ContextoView } from '@/lib/seo/paginas/datos';
import { APUESTAS, MAX_CONTEXTO, type Contexto as Entendido } from '@/lib/seo/paginas/rules';
import { CAMPO, Etiqueta, Mensaje, useAccion } from './accion';
import { fecha } from './vista';

export function Contexto({ projectId, c, canEdit, breve }: { projectId: string; c: ContextoView | null; canEdit: boolean; /** Con una estrategia ya hecha: solo el título y el botón. */ breve?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState(c?.texto ?? '');
  const { pendiente, msg, ir } = useAccion();
  const sucio = abierto && texto.trim() !== (c?.texto ?? '');
  useEffect(() => {
    if (!sucio) return;
    const avisa = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisa);
    return () => window.removeEventListener('beforeunload', avisa);
  }, [sucio]);
  if (!c && !canEdit) return null;
  const guardar = (t: string) => ir(() => guardarContextoAction(projectId, t), () => setAbierto(false));
  return (
    <Caja id="contexto" aria-labelledby="contexto-t" className="scroll-mt-20 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="contexto-t" className="font-semibold">{c ? 'Contexto del proyecto' : 'Cuéntale el proyecto a Brain'}</h2>
          {c ? <p className="text-sm text-muted-foreground">{[c.por, fecha(c.el.slice(0, 10))].filter(Boolean).join(' · ')}</p> : !breve && <p className="max-w-prose text-sm text-muted-foreground">Qué vende, qué ya no y qué se ha hecho hasta ahora. Es opcional y afina la propuesta.</p>}
        </div>
        {canEdit && !abierto && <button type="button" onClick={() => { setTexto(c?.texto ?? ''); setAbierto(true); }} className={boton('borde')}>{c ? 'Editar contexto' : 'Contarlo'}</button>}
      </div>
      {abierto ? (
        <form onSubmit={(e) => { e.preventDefault(); guardar(texto); }} className="space-y-3">
          <Etiqueta texto="Contexto"><textarea autoFocus rows={10} maxLength={MAX_CONTEXTO} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Fabrican escaleras a medida. Las puertas las dejaron en 2023. Hace dos años hicimos páginas por población y no queremos más…" className={`${CAMPO} h-auto py-2`} /></Etiqueta>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={pendiente || !sucio} className={boton('principal')}>{pendiente ? 'Leyendo…' : 'Guardar contexto'}</button>
            <button type="button" disabled={pendiente} onClick={() => { setTexto(c?.texto ?? ''); setAbierto(false); }} className={boton('borde')}>Cancelar</button>
            <p className="text-sm text-muted-foreground">No pongas contraseñas ni datos personales.</p>
          </div>
        </form>
      ) : c && (c.entendido ? <Leido e={c.entendido} breve={breve} /> : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p>Brain aún no lo ha leído. Lo intentará solo.</p>
          {canEdit && <button type="button" disabled={pendiente} onClick={() => guardar(c.texto)} className={boton()}>{pendiente ? 'Leyendo…' : 'Leerlo ahora'}</button>}
        </div>
      ))}
      <Mensaje msg={msg} projectId={projectId} />
    </Caja>
  );
}

function Leido({ e, breve }: { e: Entendido; breve?: boolean }) {
  const grupos: [string, string[]][] = [
    ['Vende', e.vende.map((x) => x.texto)],
    ['Ya no vende', e.noVende.map((x) => x.texto)],
    ['Va primero', e.prioridades.map((x) => x.texto)],
    ['Brain adelanta', e.subir.map((x) => APUESTAS[x.apuesta])],
    ['Brain no propone', e.evitar.map((x) => APUESTAS[x.apuesta])],
    ['No se toca', e.respetar.map((x) => x.texto)],
    ['Ya se ha hecho', e.hecho.map((x) => x.texto)]
  ];
  const corto = (
    <div className="space-y-2">
      <p className="max-w-prose">{e.resumen}</p>
      {e.dudas.length > 0 && <div><h3 className="font-semibold">Le falta saber</h3><ul className="list-disc pl-5">{e.dudas.map((d) => <li key={d}>{d}</li>)}</ul></div>}
    </div>
  );
  return (
    <div className="space-y-2 text-sm">
      {!breve && corto}
      <details className="border-t">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Lo que ha entendido</summary>
        {breve && <div className="pb-3">{corto}</div>}
        <dl className="grid gap-3 pb-1 sm:grid-cols-2">
          {grupos.filter(([, xs]) => xs.length).map(([k, xs]) => <div key={k}><dt className="font-semibold">{k}</dt><dd className="[overflow-wrap:anywhere]"><ul className="list-disc pl-5">{xs.map((x) => <li key={x}>{x.charAt(0).toUpperCase() + x.slice(1)}</li>)}</ul></dd></div>)}
        </dl>
        {e.descartado > 0 && <p className="pb-2 text-muted-foreground">{e.descartado === 1 ? 'Descartado 1 punto que no estaba en el texto.' : `Descartados ${e.descartado} puntos que no estaban en el texto.`}</p>}
      </details>
    </div>
  );
}
