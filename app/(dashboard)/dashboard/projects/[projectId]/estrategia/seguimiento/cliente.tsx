'use client';

// Seguimiento · lo que debe el cliente. Un editor apunta si ha llegado o si ya no hace falta.
import { useState } from 'react';
import { Chip, TituloSeccion, boton } from '@/components/ui/piezas';
import type { NeedView } from '@/lib/seo/estrategia/contrato';
import { addNeedAction, setNeedAction } from '@/lib/seo/estrategia/necesidades-actions';
import { CAMPO, Etiqueta, Mensaje, useAccion } from '../accion';
import { fecha } from '../vista';

const ESTADO = { pendiente: { l: 'Pendiente', t: 'aviso' }, recibido: { l: 'Recibido', t: 'bien' }, descartado: { l: 'No hace falta', t: 'neutro' } } as const;

function Fila({ projectId, n, canEdit }: { projectId: string; n: NeedView; canEdit: boolean }) {
  const { pendiente, msg, ir } = useAccion();
  const [nota, setNota] = useState(n.note ?? '');
  const e = ESTADO[n.status as keyof typeof ESTADO] ?? ESTADO.pendiente;
  const pon = (status: keyof typeof ESTADO) => ir(() => setNeedAction(projectId, n.id, { status, note: nota.trim() || null }));
  return (
    <li className="space-y-2 p-4 text-sm">
      <p className="flex flex-wrap items-center gap-2"><strong className="[overflow-wrap:anywhere]">{n.title}</strong><Chip tono={n.status === 'pendiente' && !n.required ? 'neutro' : e.t}>{e.l}</Chip>{!n.required && <span className="text-muted-foreground">Recomendado</span>}{n.dueOn && n.status === 'pendiente' && <span className="text-muted-foreground">antes del {fecha(n.dueOn)}</span>}</p>
      {n.detail && <p className="max-w-prose text-muted-foreground">{n.detail}</p>}
      {n.note && <p className="max-w-prose">{n.note}</p>}
      {canEdit && (
        <details>
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Apuntar</summary>
          <div className="space-y-3 pt-1">
            <Etiqueta texto="Nota" opcional><input maxLength={500} value={nota} onChange={(ev) => setNota(ev.target.value)} className={CAMPO} /></Etiqueta>
            <div className="flex flex-wrap gap-2">
              {n.status !== 'recibido' && <button type="button" disabled={pendiente} onClick={() => pon('recibido')} className={boton()}>Recibido</button>}
              {n.status !== 'descartado' && <button type="button" disabled={pendiente} onClick={() => pon('descartado')} className={boton('borde')}>No hace falta</button>}
              <button type="button" disabled={pendiente} onClick={() => pon('pendiente')} className={boton('borde')}>{n.status === 'pendiente' ? 'Guardar nota' : 'Sigue pendiente'}</button>
            </div>
          </div>
        </details>
      )}
      <Mensaje msg={msg} />
    </li>
  );
}

export function LoDelCliente({ projectId, needs, canEdit }: { projectId: string; needs: NeedView[]; canEdit: boolean }) {
  const { pendiente, msg, ir } = useAccion();
  const [abierto, setAbierto] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [para, setPara] = useState('');
  const orden = [...needs].sort((a, b) => Number(a.status !== 'pendiente') - Number(b.status !== 'pendiente') || (a.dueOn ?? '9').localeCompare(b.dueOn ?? '9'));
  return (
    <section aria-label="Lo que debe el cliente" className="space-y-3">
      <TituloSeccion accion={canEdit && !abierto ? <button type="button" onClick={() => setAbierto(true)} className={boton('borde')}>Añadir</button> : undefined}>Lo que debe el cliente</TituloSeccion>
      {abierto && (
        <form onSubmit={(e) => { e.preventDefault(); ir(() => addNeedAction(projectId, { title: titulo.trim(), dueOn: para || null }), () => { setTitulo(''); setPara(''); setAbierto(false); }); }} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_12rem]">
          <Etiqueta texto="Qué necesitamos"><input autoFocus required maxLength={200} value={titulo} onChange={(e) => setTitulo(e.target.value)} className={CAMPO} /></Etiqueta>
          <Etiqueta texto="Para cuándo" opcional><input type="date" value={para} onChange={(e) => setPara(e.target.value)} className={CAMPO} /></Etiqueta>
          <div className="flex flex-wrap gap-2 sm:col-span-2"><button type="submit" disabled={pendiente || !titulo.trim()} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar'}</button><button type="button" disabled={pendiente} onClick={() => setAbierto(false)} className={boton('borde')}>Cancelar</button></div>
        </form>
      )}
      <Mensaje msg={msg} />
      {orden.length ? <ul className="divide-y rounded-xl border bg-card">{orden.map((n) => <Fila key={`${n.id}:${n.status}`} projectId={projectId} n={n} canEdit={canEdit} />)}</ul> : <p className="text-sm text-muted-foreground">El cliente no debe nada.</p>}
    </section>
  );
}
