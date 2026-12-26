'use client';

// Seguimiento · los trabajos de una apuesta. Un editor cambia el tema o la semana de lo que aún no se ha encargado (queda en versiones).
import { useState } from 'react';
import { Chip, boton } from '@/components/ui/piezas';
import type { BetProgress } from '@/lib/seo/estrategia/contrato';
import { moveTopicAction, setTopicAction } from '@/lib/seo/estrategia-actions';
import { markCheckedAction, reviewNowAction } from '@/lib/seo/estrategia/seguimiento-actions';
import { CAMPO, Etiqueta, Mensaje, useAccion } from '../accion';
import type { EnCurso } from '../trabajo';
import { TRABAJO, fecha, horas, lunes } from '../vista';

type Item = BetProgress['items'][number];

export function Revisar({ projectId }: { projectId: string }) {
  const { pendiente, msg, ir } = useAccion();
  return <div className="space-y-1"><button type="button" disabled={pendiente} onClick={() => ir(() => reviewNowAction(projectId))} className={boton('borde')}>{pendiente ? 'Revisando…' : 'Revisar ahora'}</button><Mensaje msg={msg} /></div>;
}

function Cambiar({ projectId, i, cerrar }: { projectId: string; i: Item; cerrar: () => void }) {
  const { pendiente, msg, ir } = useAccion();
  const [tema, setTema] = useState(i.title);
  const [busqueda, setBusqueda] = useState(i.keyword ?? '');
  const [motivo, setMotivo] = useState('');
  const [semana, setSemana] = useState(i.week);
  const mismoTema = tema.trim() === i.title && busqueda.trim() === (i.keyword ?? '');
  return (
    <div className="grid gap-5 border-t border-brand pt-4 lg:grid-cols-2">
      <form onSubmit={(e) => { e.preventDefault(); ir(() => setTopicAction(projectId, i.id, { title: tema.trim(), keyword: busqueda.trim() || null }, motivo.trim()), cerrar); }} className="space-y-3">
        <Etiqueta texto="Tema"><input autoFocus required maxLength={200} value={tema} onChange={(e) => setTema(e.target.value)} className={CAMPO} /></Etiqueta>
        <Etiqueta texto="Búsqueda en Google" opcional><input maxLength={200} value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className={CAMPO} /></Etiqueta>
        <Etiqueta texto="Por qué lo cambias" opcional><input maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO} /></Etiqueta>
        <button type="submit" disabled={pendiente || !tema.trim() || mismoTema} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar tema'}</button>
      </form>
      <form onSubmit={(e) => { e.preventDefault(); ir(() => moveTopicAction(projectId, i.id, lunes(semana)), cerrar); }} className="space-y-3">
        <Etiqueta texto="Semana en la que toca"><input required type="date" value={semana} onChange={(e) => setSemana(e.target.value)} className={CAMPO} /></Etiqueta>
        <button type="submit" disabled={pendiente || !semana || lunes(semana) === lunes(i.week)} className={boton()}>{pendiente ? 'Guardando…' : 'Mover de semana'}</button>
      </form>
      <div className="flex flex-wrap items-center gap-3 lg:col-span-2"><button type="button" disabled={pendiente} onClick={cerrar} className={boton('borde')}>Cerrar</button><Mensaje msg={msg} /></div>
    </div>
  );
}

/** Una persona ha mirado un trabajo que Brain no puede ver y lo da por bueno. */
function Comprobar({ projectId, id, cerrar }: { projectId: string; id: string; cerrar: () => void }) {
  const { pendiente, msg, ir } = useAccion();
  const [nota, setNota] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); ir(() => markCheckedAction(projectId, id, nota.trim()), cerrar); }} className="space-y-3 border-t border-brand pt-4">
      <Etiqueta texto="Qué has comprobado" opcional><input autoFocus maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} className={CAMPO} /></Etiqueta>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Está hecho y comprobado'}</button>
        <button type="button" disabled={pendiente} onClick={cerrar} className={boton('borde')}>Cerrar</button>
      </div>
      <Mensaje msg={msg} />
    </form>
  );
}

export function Trabajos({ projectId, items, canEdit, comprueba, enCurso }: { projectId: string; items: Item[]; canEdit: boolean; comprueba: boolean; enCurso: EnCurso[] }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const estado = new Map(enCurso.map((x) => [x.slotId, x]));
  const porComprobar = comprueba ? items.filter((i) => estado.get(i.id)?.comprobar).length : 0;
  if (!items.length) return <p className="text-sm text-muted-foreground">Esta apuesta no tiene trabajos.</p>;
  const orden = [...items].sort((a, b) => a.week.localeCompare(b.week));
  return (
    <details className="text-sm" open={abierto || porComprobar ? true : undefined}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold focus-visible:outline-2 focus-visible:outline-ring">Trabajos <Chip>{items.length}</Chip>{porComprobar > 0 && <Chip tono="aviso">{porComprobar} por comprobar</Chip>}</summary>
      <ul className="divide-y border-t">
        {orden.map((i) => {
          const e = TRABAJO[i.status];
          const va = estado.get(i.id);
          const toca = comprueba && Boolean(va?.comprobar);
          const sinEncargar = i.status === 'previsto' || i.status === 'aprobado';
          return (
            <li key={i.id} className="space-y-2 py-2">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div className="min-w-0"><p className="font-medium [overflow-wrap:anywhere]">{i.title}</p><p className="text-muted-foreground tabular-nums">Semana del {fecha(i.week)} · {horas(i.hours)}</p>{va?.espera && <p className="text-muted-foreground">{va.espera}</p>}</div>
                <div className="flex min-h-11 items-center gap-2"><Chip tono={e?.t}>{e?.l ?? 'Sin dato'}</Chip>{canEdit && sinEncargar && <button type="button" aria-expanded={abierto === i.id} aria-label={`Cambiar tema o semana: ${i.title}`} onClick={() => setAbierto(abierto === i.id ? null : i.id)} className={boton('borde')}>Cambiar</button>}{toca && <button type="button" aria-expanded={abierto === i.id} aria-label={`Comprobar: ${i.title}`} onClick={() => setAbierto(abierto === i.id ? null : i.id)} className={boton()}>Comprobar</button>}</div>
              </div>
              {abierto === i.id && toca && <Comprobar projectId={projectId} id={i.id} cerrar={() => setAbierto(null)} />}
              {abierto === i.id && !toca && <Cambiar projectId={projectId} i={i} cerrar={() => setAbierto(null)} />}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
