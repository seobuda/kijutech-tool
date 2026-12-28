'use client';

// Estrategia SEO · el objetivo del cliente, editable en la propia página. Vale uno provisional.
import { useState } from 'react';
import { Caja, Chip, boton } from '@/components/ui/piezas';
import type { StrategyBet, StrategyGoal } from '@/lib/seo/estrategia/contrato';
import { saveGoalAction } from '@/lib/seo/estrategia-actions';
import { CAMPO, Etiqueta, Mensaje, useAccion } from './accion';
import { cifraDe, fecha, hoy, metaPrevista, metaTexto, mismoObjetivo, objetivoAEditar, partidaVieja } from './vista';

type Kpi = { key: string; label: string };
const aTexto = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));
const aNumero = (s: string): number | null => {
  const t = s.trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  return t && Number.isFinite(Number(t)) ? Number(t) : null;
};

/** `goal`: el que se enseña y se aprueba. `vigente`: el del cliente ahora mismo (sin pasar = no se sabe o no hace falta compararlo). */
export function Objetivo({ projectId, goal, vigente, ahora, bets, kpis, finPrevisto, canEdit, enMarcha, cerrado }: { projectId: string; /** Lo que mide hoy su cifra, para avisar si parte de una antigua. */ ahora?: { value: number; asOf: string } | null; /** Apuestas de la propuesta: de su previsión sale la meta que se sugiere. */ bets?: Pick<StrategyBet, 'expect'>[]; goal: StrategyGoal | null; vigente?: StrategyGoal | null; kpis: Kpi[]; finPrevisto: string; canEdit: boolean; /** Ya en marcha: en una línea, dentro de la tira de arriba. */ enMarcha?: boolean; /** Sin objetivo, el formulario espera a que se pida: todavía no hay nada que aprobar. */ cerrado?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const { pendiente, msg, ir } = useAccion();
  const de = objetivoAEditar(goal, vigente, enMarcha);
  const cambiado = Boolean(canEdit && goal && vigente !== undefined && !(vigente && mismoObjetivo(goal, vigente)));
  const inicial = { title: de?.title ?? '', kpiKey: de?.kpiKey ?? '', baseline: aTexto(de?.baseline), low: aTexto(de?.low), target: aTexto(de?.target), high: aTexto(de?.high), dueOn: de?.dueOn ?? finPrevisto, provisional: enMarcha ? false : (de?.provisional ?? !de) };
  const [f, setF] = useState(inicial);
  const [sugerida, setSugerida] = useState(false);
  const [desdeAviso, setDesdeAviso] = useState(false);
  const pon = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setF((x) => ({ ...x, [k]: e.target.value }));
    if (['kpiKey', 'baseline', 'low', 'target', 'high'].includes(k)) setSugerida(false); // ya no es la calculada
  };
  const mide = Boolean(f.kpiKey);
  const vieja = canEdit && !enMarcha && !cambiado && partidaVieja(goal, ahora);
  // Solo rellena el formulario: la meta es de una persona y no cambia hasta que la guarde.
  const actualizar = () => {
    const m = metaPrevista(goal!.kpiKey, ahora!.value, bets ?? []);
    const partida = Math.round(ahora!.value * 10) / 10;
    setF((x) => ({ ...x, kpiKey: goal!.kpiKey!, baseline: aTexto(partida), ...(m ? { low: aTexto(m.low), target: aTexto(m.target), high: aTexto(m.high) } : {}) }));
    setSugerida(Boolean(m));
    setDesdeAviso(true);
    setAbierto(true);
  };
  // Cancelar deshace también lo que rellenó «Actualizar»: si no, se guardaría la próxima vez sin haberlo pedido.
  const cancelar = () => { setF(inicial); setSugerida(false); setDesdeAviso(false); setAbierto(false); };
  const vencido = Boolean(goal?.dueOn && goal.dueOn < hoy());
  const perdido = vencido ? <><strong>Este objetivo venció el {fecha(goal!.dueOn!)}.</strong> Edítalo y ponle una fecha nueva.</> : <><strong>El cliente ya no tiene este objetivo.</strong> Edítalo y guárdalo para volver a crearlo.</>;
  const guardar = () =>
    ir(
      () => saveGoalAction(projectId, { objectiveId: vigente === null ? null : (de?.objectiveId ?? null), title: f.title.trim(), kpiKey: f.kpiKey || null, baseline: mide ? aNumero(f.baseline) : null, low: mide ? aNumero(f.low) : null, target: mide ? aNumero(f.target) : null, high: mide ? aNumero(f.high) : null, dueOn: f.dueOn, provisional: f.provisional }),
      () => setAbierto(false),
      true
    );
  const editar = canEdit && (abierto || (!goal && !enMarcha && !cerrado));
  const formulario = editar && (
    <form onSubmit={(e) => { e.preventDefault(); guardar(); }} className="grid gap-3 sm:grid-cols-2">
      <Etiqueta texto="Qué quiere conseguir" className="sm:col-span-2"><input required maxLength={200} value={f.title} onChange={pon('title')} placeholder="Más solicitudes de primera visita" className={CAMPO} /></Etiqueta>
      <Etiqueta texto="Cómo se mide" opcional><select value={f.kpiKey} onChange={pon('kpiKey')} className={CAMPO}><option value="">Sin cifra todavía</option>{kpis.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></Etiqueta>
      <Etiqueta texto="Fecha límite"><input required type="date" value={f.dueOn} onChange={pon('dueOn')} className={CAMPO} /></Etiqueta>
      {mide && (
        <>
          <Etiqueta texto="Hoy, al mes" opcional><input inputMode="decimal" autoFocus={desdeAviso} value={f.baseline} onChange={pon('baseline')} className={CAMPO} /></Etiqueta>
          <Etiqueta texto="Meta, al mes"><input required inputMode="decimal" aria-describedby={sugerida ? 'meta-sugerida' : undefined} value={f.target} onChange={pon('target')} className={CAMPO} /></Etiqueta>
          <Etiqueta texto="Mínimo aceptable" opcional><input inputMode="decimal" value={f.low} onChange={pon('low')} className={CAMPO} /></Etiqueta>
          <Etiqueta texto="Si va muy bien" opcional><input inputMode="decimal" value={f.high} onChange={pon('high')} className={CAMPO} /></Etiqueta>
        </>
      )}
      {sugerida && mide && <p id="meta-sugerida" className="text-sm text-muted-foreground sm:col-span-2">Meta calculada con lo que prevén las apuestas. Cámbiala si no encaja.</p>}
      <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.provisional} onChange={(e) => setF((x) => ({ ...x, provisional: e.target.checked }))} className="size-5" />Provisional: falta hablarlo con el cliente</label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar objetivo'}</button>
        {(goal || enMarcha || cerrado) && <button type="button" disabled={pendiente} onClick={cancelar} className={boton('borde')}>Cancelar</button>}
      </div>
    </form>
  );
  if (enMarcha)
    return (
      <div id="objetivo" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="min-w-0 text-pretty [overflow-wrap:anywhere]"><span className="text-sm text-muted-foreground">Objetivo: </span><strong className="font-semibold">{goal?.title ?? 'sin objetivo'}</strong>{goal && metaTexto(goal) && <span className="text-sm tabular-nums"> · {metaTexto(goal)}</span>}{goal?.provisional && <> <Chip tono="aviso">Provisional</Chip></>}</p>
          {canEdit && vigente !== undefined && !abierto && <button type="button" onClick={() => setAbierto(true)} className={boton('borde')}>{!goal ? 'Poner el objetivo' : goal.provisional ? 'Confirmar objetivo' : 'Editar objetivo'}</button>}
        </div>
        {cambiado && vigente === null && !abierto && <p className="text-sm">{perdido}</p>}
        {cambiado && vigente && <p className="text-sm [overflow-wrap:anywhere]"><strong>El objetivo del cliente ha cambiado:</strong> {[vigente.title, metaTexto(vigente), vigente.dueOn ? `antes del ${fecha(vigente.dueOn)}` : null].filter(Boolean).join(' · ')}</p>}
        {formulario}
        <Mensaje msg={msg} projectId={projectId} />
      </div>
    );
  return (
    <Caja id="objetivo" tono={goal || cerrado ? 'normal' : 'foco'} aria-labelledby="objetivo-t" className="scroll-mt-20 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="objetivo-t" className="flex flex-wrap items-center gap-2 text-sm font-normal text-muted-foreground">Objetivo del cliente{goal?.provisional && <Chip tono="aviso">Provisional</Chip>}</h2>
          {goal ? <p className="text-lg font-semibold text-pretty [overflow-wrap:anywhere]">{goal.title}</p> : <p className="text-lg font-semibold">Falta el objetivo</p>}
          {goal ? <p className="text-sm text-muted-foreground tabular-nums">{[metaTexto(goal), goal.dueOn ? `antes del ${fecha(goal.dueOn)}` : null].filter(Boolean).join(' · ')}</p> : <p className="text-sm text-muted-foreground">{canEdit ? 'Sin él no se puede aprobar. Vale uno provisional.' : 'Lo pone dirección.'}</p>}
        </div>
        {canEdit && (goal || cerrado) && !abierto && <button type="button" onClick={() => setAbierto(true)} className={boton('borde')}>{goal ? 'Editar objetivo' : 'Poner el objetivo'}</button>}
      </div>
      {cambiado && (
        <div className="flex flex-wrap items-center gap-3 border-t border-warning pt-3 text-sm">
          <p className="min-w-0 grow basis-64 [overflow-wrap:anywhere]">{vigente ? <><strong>El objetivo del cliente ha cambiado:</strong> {[vigente.title, metaTexto(vigente), vigente.dueOn ? `antes del ${fecha(vigente.dueOn)}` : null].filter(Boolean).join(' · ')}</> : perdido}</p>
          {vigente && <button type="button" disabled={pendiente} onClick={() => ir(() => saveGoalAction(projectId, { ...vigente, dueOn: vigente.dueOn ?? finPrevisto }), undefined, true)} className={boton()}>{pendiente ? 'Guardando…' : 'Usarlo en la propuesta'}</button>}
        </div>
      )}
      {vieja && (
        <div className="flex flex-wrap items-center gap-3 border-t border-warning pt-3 text-sm">
          <p className="min-w-0 grow basis-64"><strong>Parte de una cifra antigua.</strong> Dice {cifraDe(goal!.kpiKey, goal!.baseline!)} y ahora son {cifraDe(goal!.kpiKey, ahora!.value)} (28 días hasta el {fecha(ahora!.asOf)}).</p>
          {!abierto && <button type="button" onClick={actualizar} className={boton()}>Revisar la meta</button>}
        </div>
      )}
      {formulario}
      <Mensaje msg={msg} projectId={projectId} />
    </Caja>
  );
}
