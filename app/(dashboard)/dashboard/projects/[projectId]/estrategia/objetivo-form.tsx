'use client';

// Estrategia SEO · el objetivo del cliente, editable en la propia página. Vale uno provisional.
import { useState } from 'react';
import { Caja, Chip, boton } from '@/components/ui/piezas';
import type { StrategyGoal } from '@/lib/seo/estrategia/contrato';
import { saveGoalAction } from '@/lib/seo/estrategia-actions';
import { CAMPO, Etiqueta, Mensaje, useAccion } from './accion';
import { fecha, metaTexto } from './vista';

type Kpi = { key: string; label: string };
const aTexto = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));
const aNumero = (s: string): number | null => {
  const t = s.trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  return t && Number.isFinite(Number(t)) ? Number(t) : null;
};

export function Objetivo({ projectId, goal, kpis, finPrevisto, canEdit }: { projectId: string; goal: StrategyGoal | null; kpis: Kpi[]; finPrevisto: string; canEdit: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const { pendiente, msg, ir } = useAccion();
  const [f, setF] = useState({ title: goal?.title ?? '', kpiKey: goal?.kpiKey ?? '', baseline: aTexto(goal?.baseline), low: aTexto(goal?.low), target: aTexto(goal?.target), high: aTexto(goal?.high), dueOn: goal?.dueOn ?? finPrevisto, provisional: goal?.provisional ?? !goal });
  const pon = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const mide = Boolean(f.kpiKey);
  const guardar = () =>
    ir(
      () => saveGoalAction(projectId, { objectiveId: goal?.objectiveId ?? null, title: f.title.trim(), kpiKey: f.kpiKey || null, baseline: mide ? aNumero(f.baseline) : null, low: mide ? aNumero(f.low) : null, target: mide ? aNumero(f.target) : null, high: mide ? aNumero(f.high) : null, dueOn: f.dueOn, provisional: f.provisional }),
      () => setAbierto(false)
    );
  const editar = canEdit && (abierto || !goal);
  return (
    <Caja id="objetivo" tono={goal ? 'normal' : 'foco'} aria-labelledby="objetivo-t" className="scroll-mt-20 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="objetivo-t" className="flex flex-wrap items-center gap-2 text-sm font-normal text-muted-foreground">Objetivo del cliente{goal?.provisional && <Chip tono="aviso">Provisional</Chip>}</h2>
          {goal ? <p className="text-lg font-semibold text-pretty [overflow-wrap:anywhere]">{goal.title}</p> : <p className="text-lg font-semibold">Falta el objetivo</p>}
          {goal ? <p className="text-sm text-muted-foreground tabular-nums">{[metaTexto(goal), goal.dueOn ? `antes del ${fecha(goal.dueOn)}` : null].filter(Boolean).join(' · ')}</p> : <p className="text-sm text-muted-foreground">{canEdit ? 'Sin él no se puede aprobar. Vale uno provisional.' : 'Lo pone quien lleva el cliente.'}</p>}
        </div>
        {canEdit && goal && !abierto && <button type="button" onClick={() => setAbierto(true)} className={boton('borde')}>Editar objetivo</button>}
      </div>
      {editar && (
        <form onSubmit={(e) => { e.preventDefault(); guardar(); }} className="grid gap-3 sm:grid-cols-2">
          <Etiqueta texto="Qué quiere conseguir" className="sm:col-span-2"><input required maxLength={200} value={f.title} onChange={pon('title')} placeholder="Más solicitudes de primera visita" className={CAMPO} /></Etiqueta>
          <Etiqueta texto="Cómo se mide" opcional><select value={f.kpiKey} onChange={pon('kpiKey')} className={CAMPO}><option value="">Sin cifra todavía</option>{kpis.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></Etiqueta>
          <Etiqueta texto="Fecha límite"><input required type="date" value={f.dueOn} onChange={pon('dueOn')} className={CAMPO} /></Etiqueta>
          {mide && (
            <>
              <Etiqueta texto="Hoy, al mes" opcional><input inputMode="decimal" value={f.baseline} onChange={pon('baseline')} className={CAMPO} /></Etiqueta>
              <Etiqueta texto="Meta, al mes"><input required inputMode="decimal" value={f.target} onChange={pon('target')} className={CAMPO} /></Etiqueta>
              <Etiqueta texto="Mínimo aceptable" opcional><input inputMode="decimal" value={f.low} onChange={pon('low')} className={CAMPO} /></Etiqueta>
              <Etiqueta texto="Si va muy bien" opcional><input inputMode="decimal" value={f.high} onChange={pon('high')} className={CAMPO} /></Etiqueta>
            </>
          )}
          <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.provisional} onChange={(e) => setF((x) => ({ ...x, provisional: e.target.checked }))} className="size-5" />Provisional: falta hablarlo con el cliente</label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar objetivo'}</button>
            {goal && <button type="button" disabled={pendiente} onClick={() => setAbierto(false)} className={boton('borde')}>Cancelar</button>}
          </div>
        </form>
      )}
      <Mensaje msg={msg} projectId={projectId} />
    </Caja>
  );
}
