'use client';

// Estrategia SEO · retocar una apuesta antes de aprobar: cambiar o quitar un tema, o quitar la apuesta. Solo administradores.
import { useState } from 'react';
import { boton } from '@/components/ui/piezas';
import type { StrategyBet } from '@/lib/seo/estrategia/contrato';
import { editProposalAction } from '@/lib/seo/estrategia-actions';
import { CAMPO, Etiqueta, Mensaje, useAccion } from './accion';

/** Si falla, basta con recargar la propuesta: lo escrito sigue. */
const nada = () => undefined;
function Tema({ t, pendiente, cambiar, quitar }: { t: StrategyBet['topics'][number]; pendiente: boolean; cambiar: (title: string, keyword: string | null) => void; quitar: () => void }) {
  const [titulo, setTitulo] = useState(t.title);
  const [busqueda, setBusqueda] = useState(t.keyword ?? '');
  const [seguro, setSeguro] = useState(false);
  const igual = titulo.trim() === t.title && busqueda.trim() === (t.keyword ?? '');
  return (
    <li className="py-3">
      <form onSubmit={(e) => { e.preventDefault(); cambiar(titulo.trim(), busqueda.trim() || null); }} className="grid items-end gap-3 md:grid-cols-[1fr_1fr_auto]">
        <Etiqueta texto="Tema"><input required maxLength={200} value={titulo} onChange={(e) => setTitulo(e.target.value)} className={CAMPO} /></Etiqueta>
        <Etiqueta texto="Búsqueda en Google" opcional><input maxLength={200} value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className={CAMPO} /></Etiqueta>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={pendiente || igual || !titulo.trim()} aria-label={`Guardar el tema: ${t.title}`} className={boton()}>Guardar</button>
          {seguro ? <><button type="button" autoFocus disabled={pendiente} onClick={quitar} aria-label={`Sí, quitar el tema: ${t.title}`} className={boton('principal')}>Sí, quitar</button><button type="button" disabled={pendiente} onClick={() => setSeguro(false)} className={boton('borde')}>Volver</button></> : <button type="button" disabled={pendiente} onClick={() => setSeguro(true)} aria-label={`Quitar el tema: ${t.title}`} className={boton('borde')}>Quitar</button>}
        </div>
      </form>
    </li>
  );
}

export function Ajustar({ projectId, proposalId, version, bet }: { projectId: string; proposalId: string; version: string; bet: StrategyBet }) {
  const { pendiente, msg, ir } = useAccion();
  const [seguro, setSeguro] = useState(false);
  return (
    <details className="border-t pt-1 text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold focus-visible:outline-2 focus-visible:outline-ring">Ajustar temas</summary>
      <div className="space-y-3 pb-2">
        {bet.topics.length > 0 && (
          <ul className="divide-y">
            {bet.topics.map((t) => (
              <Tema key={`${t.key}:${t.title}:${t.keyword}`} t={t} pendiente={pendiente} cambiar={(title, keyword) => ir(() => editProposalAction(projectId, proposalId, { type: 'cambiar_tema', bet: bet.key, topic: t.key, title, keyword }, version), undefined, false, nada)} quitar={() => ir(() => editProposalAction(projectId, proposalId, { type: 'quitar_tema', bet: bet.key, topic: t.key }, version), undefined, false, nada)} />
            ))}
          </ul>
        )}
        {seguro ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" autoFocus disabled={pendiente} onClick={() => ir(() => editProposalAction(projectId, proposalId, { type: 'quitar_apuesta', bet: bet.key }, version), () => setSeguro(false), true, () => setSeguro(false))} className={boton('principal')}>{pendiente ? 'Quitando…' : 'Sí, quitar la apuesta'}</button>
            <button type="button" disabled={pendiente} onClick={() => setSeguro(false)} className={boton('borde')}>Volver</button>
          </div>
        ) : (
          <button type="button" disabled={pendiente} onClick={() => setSeguro(true)} className={boton('borde')}>Quitar la apuesta</button>
        )}
        <Mensaje msg={msg} projectId={projectId} />
      </div>
    </details>
  );
}
