'use client';

// Estrategia SEO · dudas del equipo sobre la estrategia y sus respuestas.
import { useState } from 'react';
import { Chip, TituloSeccion, boton } from '@/components/ui/piezas';
import type { NoteView } from '@/lib/seo/estrategia/contrato';
import { addNoteAction, answerNoteAction } from '@/lib/seo/estrategia/notas-actions';
import { CAMPO, Etiqueta, Mensaje, useAccion } from './accion';
import { Plegado } from './piezas';
import { fecha } from './vista';

type Apuesta = { key: string; title: string };
function Contestar({ projectId, id }: { projectId: string; id: string }) {
  const { pendiente, msg, ir } = useAccion();
  const [texto, setTexto] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); ir(() => answerNoteAction(projectId, id, texto.trim()), () => setTexto('')); }} className="space-y-2">
      <Etiqueta texto="Tu respuesta"><textarea required rows={2} maxLength={2000} value={texto} onChange={(e) => setTexto(e.target.value)} className={CAMPO} /></Etiqueta>
      <button type="submit" disabled={pendiente || !texto.trim()} className={boton()}>{pendiente ? 'Enviando…' : 'Contestar'}</button>
      <Mensaje msg={msg} />
    </form>
  );
}

export function Dudas({ projectId, notas, apuestas, canEdit, isAdmin }: { projectId: string; notas: NoteView[]; apuestas: Apuesta[]; canEdit: boolean; isAdmin: boolean }) {
  const { pendiente, msg, ir } = useAccion();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [bet, setBet] = useState('');
  const orden = [...notas].sort((a, b) => Number(Boolean(a.answer)) - Number(Boolean(b.answer)) || b.createdAt.localeCompare(a.createdAt));
  if (!orden.length && !canEdit) return null;
  const abiertas = orden.filter((x) => !x.answer);
  const contestadas = orden.filter((x) => x.answer);
  const fila = (x: NoteView) => (
    <li key={x.id} className={x.answer ? 'space-y-2 py-3 text-sm' : 'space-y-2 p-4 text-sm'}>
      <p className="flex flex-wrap items-center gap-2 text-muted-foreground"><strong className="text-foreground">{x.byName}</strong>{fecha(x.createdAt)}{x.bet && <span>· {apuestas.find((a) => a.key === x.bet)?.title ?? 'Otra apuesta'}</span>}{!x.answer && <Chip tono="aviso">Sin responder</Chip>}</p>
      <p className="max-w-prose whitespace-pre-line [overflow-wrap:anywhere]">{x.body}</p>
      {x.answer ? <p className="max-w-prose whitespace-pre-line border-l-2 pl-3 [overflow-wrap:anywhere]"><strong>{x.answeredBy ?? 'Respuesta'}:</strong> {x.answer}</p> : isAdmin && <Contestar projectId={projectId} id={x.id} />}
    </li>
  );
  return (
    <section id="dudas" aria-label="Dudas" className="scroll-mt-20 space-y-3">
      <TituloSeccion accion={canEdit && !abierto ? <button type="button" onClick={() => setAbierto(true)} className={boton('borde')}>Dejar una duda</button> : undefined}>Dudas</TituloSeccion>
      {abierto && (
        <form onSubmit={(e) => { e.preventDefault(); ir(() => addNoteAction(projectId, { bet: bet || null, body: texto.trim() }), () => { setTexto(''); setAbierto(false); }); }} className="space-y-3 rounded-xl border bg-card p-4">
          <Etiqueta texto="Qué no te queda claro"><textarea autoFocus required rows={3} maxLength={2000} value={texto} onChange={(e) => setTexto(e.target.value)} className={CAMPO} /></Etiqueta>
          {apuestas.length > 0 && <Etiqueta texto="Sobre qué apuesta" opcional><select value={bet} onChange={(e) => setBet(e.target.value)} className={CAMPO}><option value="">Toda la estrategia</option>{apuestas.map((a) => <option key={a.key} value={a.key}>{a.title}</option>)}</select></Etiqueta>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pendiente || !texto.trim()} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Dejar la duda'}</button>
            <button type="button" disabled={pendiente} onClick={() => setAbierto(false)} className={boton('borde')}>Cancelar</button>
          </div>
        </form>
      )}
      <Mensaje msg={msg} />
      {abiertas.length > 0 && <ul className="divide-y rounded-xl border bg-card">{abiertas.slice(0, 20).map(fila)}{abiertas.length > 20 && <li className="p-4 text-sm text-muted-foreground">y {abiertas.length - 20} más</li>}</ul>}
      {contestadas.length > 0 && <Plegado titulo="Contestadas" n={contestadas.length}><ul className="divide-y">{contestadas.slice(0, 20).map(fila)}{contestadas.length > 20 && <li className="py-3 text-muted-foreground">y {contestadas.length - 20} más</li>}</ul></Plegado>}
    </section>
  );
}
