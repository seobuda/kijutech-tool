'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Ban, Pause, Pencil, Play, Plus, Unlock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  activateGoalAction,
  cancelCardAction,
  cancelGoalAction,
  createGoalAction,
  createProgramAction,
  editGoalAction,
  pauseGoalAction,
  setProgramStatusAction,
  setProjectOwnAction,
  unblockCardAction
} from '@/lib/agentes/goals-actions';

type Res = { ok: true; message?: string } | { ok: false; error: string };
type Opt = { id: string; name: string };
type MetricOpt = { key: string; label: string };
type TplOpt = { key: string; label: string; description: string };

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const act = (fn: () => Promise<Res>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message ?? 'Hecho.' } : { ok: false, text: r.error });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return { pending, msg, act };
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <p role="status" className={`text-xs ${msg.ok ? 'text-success' : 'text-destructive'}`}>
      {msg.text}
    </p>
  );
}

const field = 'w-full rounded-md border bg-background px-2 py-1.5 text-sm';

export function GoalActions({ id, status, isOwner, compact }: { id: string; status: string; isOwner: boolean; compact?: boolean }) {
  const { pending, msg, act } = useAct();
  const canActivate = ['propuesto', 'pausado', 'bloqueado'].includes(status);
  const canPause = ['activo', 'esperando', 'bloqueado', 'sin_presupuesto'].includes(status);
  const canCancel = ['propuesto', 'activo', 'esperando', 'pausado', 'bloqueado', 'sin_presupuesto'].includes(status);
  return (
    <div className={compact ? 'flex flex-col items-end gap-1' : 'space-y-1'}>
      <div className="flex flex-wrap gap-1">
        {canActivate &&
          (isOwner ? (
            <Button size="sm" disabled={pending} onClick={() => act(() => activateGoalAction(id))}>
              <Play className="size-4" /> {status === 'propuesto' ? 'Activar' : 'Reanudar'}
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">Lo activa quien lleva las operaciones</span>
          ))}
        {canPause && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => pauseGoalAction(id))}>
            <Pause className="size-4" /> Pausar
          </Button>
        )}
        {canCancel && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => confirm('¿Cancelar el objetivo? No correrá más turnos y sus tarjetas abiertas se cancelan. No se puede deshacer.') && act(() => cancelGoalAction(id))}>
            <Ban className="size-4" /> Cancelar
          </Button>
        )}
      </div>
      <Msg msg={msg} />
    </div>
  );
}

export function CardActions({ id, status }: { id: string; status: string }) {
  const { pending, msg, act } = useAct();
  const blocked = ['bloqueada', 'triaje'].includes(status);
  const open = ['pendiente', 'en_curso', 'bloqueada', 'revision', 'triaje'].includes(status);
  if (!open) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {blocked && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => unblockCardAction(id))}>
          <Unlock className="size-3.5" /> Reintentar
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => confirm('¿Cancelar esta tarjeta? El objetivo seguirá sin ella.') && act(() => cancelCardAction(id))}>
        <X className="size-3.5" /> Cancelar
      </Button>
      <Msg msg={msg} />
    </div>
  );
}

export function OwnProjectToggle({ id, own }: { id: string; own: boolean }) {
  const { pending, msg, act } = useAct();
  return (
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        variant={own ? 'outline' : 'default'}
        disabled={pending}
        onClick={() =>
          own
            ? confirm('¿Quitar la marca de propio? Sus objetivos abiertos se pararán en el próximo turno.') && act(() => setProjectOwnAction(id, false))
            : confirm('¿Marcar como proyecto propio? Los agentes podrán crear borradores en su web.') && act(() => setProjectOwnAction(id, true))
        }
      >
        {own ? 'Quitar «propio»' : 'Marcar como propio'}
      </Button>
      <Msg msg={msg} />
    </div>
  );
}

export function ProgramActions({ id, status, isOwner }: { id: string; status: string; isOwner: boolean }) {
  const { pending, msg, act } = useAct();
  return (
    <div className="flex flex-wrap items-center gap-1">
      {['borrador', 'pausado'].includes(status) && isOwner && (
        <Button size="sm" disabled={pending} onClick={() => act(() => setProgramStatusAction(id, 'activo'))}>
          <Play className="size-4" /> Activar
        </Button>
      )}
      {status === 'activo' && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => setProgramStatusAction(id, 'pausado'))}>
          <Pause className="size-4" /> Pausar
        </Button>
      )}
      {status !== 'retirado' && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => confirm('¿Retirar la orden? Dejará de crear objetivos (los ya creados siguen).') && act(() => setProgramStatusAction(id, 'retirado'))}>
          Retirar
        </Button>
      )}
      <Msg msg={msg} />
    </div>
  );
}

function MetricFields({ metrics, value, onChange }: { metrics: MetricOpt[]; value: { key: string; op: '>=' | '<='; target: string }; onChange: (v: { key: string; op: '>=' | '<='; target: string }) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <select className={field} value={value.key} onChange={(e) => onChange({ ...value, key: e.target.value })} aria-label="Métrica">
        <option value="">Sin métrica (decide el juez)</option>
        {metrics.map((m) => (
          <option key={m.key} value={m.key}>
            {m.label}
          </option>
        ))}
      </select>
      <select className={field} value={value.op} onChange={(e) => onChange({ ...value, op: e.target.value as '>=' | '<=' })} disabled={!value.key} aria-label="Comparación">
        <option value=">=">al menos</option>
        <option value="<=">como mucho</option>
      </select>
      <input className={field} type="number" value={value.target} onChange={(e) => onChange({ ...value, target: e.target.value })} disabled={!value.key} placeholder="Objetivo" aria-label="Valor objetivo" />
    </div>
  );
}

const num = (s: string) => (s.trim() === '' ? null : Number(s));

export function NewGoalForm({ projects, metrics, templates, defaults }: { projects: Opt[]; metrics: MetricOpt[]; templates: TplOpt[]; defaults: { periodMaxTurns: number; periodMaxUsd: number } }) {
  const [open, setOpen] = useState(false);
  const { pending, msg, act } = useAct();
  const [f, setF] = useState({ title: '', objective: '', template: templates[0]?.key ?? '', projectId: projects[0]?.id ?? '', deadline: '', period: 'semana' as 'dia' | 'semana' | 'mes', periodMaxTurns: String(defaults.periodMaxTurns), periodMaxUsd: String(defaults.periodMaxUsd), maxTurns: '200', maxUsd: '50' });
  const [m, setM] = useState({ key: '', op: '>=' as '>=' | '<=', target: '' });
  if (!open)
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> Nuevo objetivo
      </Button>
    );
  return (
    <div className="w-full max-w-xl space-y-2 rounded-lg border bg-card p-3 text-sm">
      <label className="block">
        Título <span className="text-destructive">*</span>
        <input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Posicionar la web propia X" />
      </label>
      <label className="block">
        Qué se quiere conseguir
        <textarea className={field} rows={3} value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })} />
      </label>
      <label className="block">
        Plantilla
        <select className={field} value={f.template} onChange={(e) => setF({ ...f, template: e.target.value })}>
          <option value="">Sin plantilla</option>
          {templates.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        <span className="text-xs text-muted-foreground">{templates.find((t) => t.key === f.template)?.description}</span>
      </label>
      <label className="block">
        Proyecto propio {f.template && <span className="text-destructive">*</span>}
        <select className={field} value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
          <option value="">Ninguno</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {projects.length === 0 && <span className="text-xs text-muted-foreground">No hay proyectos propios: márcalo primero en «Proyectos propios».</span>}
      </label>
      <div>
        Criterio de éxito
        <MetricFields metrics={metrics} value={m} onChange={setM} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          Fecha límite (opcional)
          <input className={field} type="date" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />
        </label>
        <label className="block">
          Periodo de los topes
          <select className={field} value={f.period} onChange={(e) => setF({ ...f, period: e.target.value as 'dia' | 'semana' | 'mes' })}>
            <option value="dia">Día</option>
            <option value="semana">Semana</option>
            <option value="mes">Mes</option>
          </select>
        </label>
        <label className="block">
          Turnos por periodo
          <input className={field} type="number" min={1} value={f.periodMaxTurns} onChange={(e) => setF({ ...f, periodMaxTurns: e.target.value })} />
        </label>
        <label className="block">
          Gasto por periodo ($)
          <input className={field} type="number" min={0.1} step={0.1} value={f.periodMaxUsd} onChange={(e) => setF({ ...f, periodMaxUsd: e.target.value })} />
        </label>
        <label className="block">
          Turnos en total
          <input className={field} type="number" min={1} value={f.maxTurns} onChange={(e) => setF({ ...f, maxTurns: e.target.value })} />
        </label>
        <label className="block">
          Gasto en total ($)
          <input className={field} type="number" min={0.1} step={0.1} value={f.maxUsd} onChange={(e) => setF({ ...f, maxUsd: e.target.value })} />
        </label>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            act(
              () =>
                createGoalAction({
                  title: f.title,
                  objective: f.objective,
                  template: f.template || null,
                  projectId: f.projectId || null,
                  metric: m.key && m.target !== '' ? { key: m.key, op: m.op, target: Number(m.target) } : null,
                  deadline: f.deadline || null,
                  period: f.period,
                  periodMaxTurns: num(f.periodMaxTurns),
                  periodMaxUsd: num(f.periodMaxUsd),
                  maxTurns: num(f.maxTurns),
                  maxUsd: num(f.maxUsd)
                }),
              () => setOpen(false)
            )
          }
        >
          Crear (queda propuesto)
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Cerrar
        </Button>
      </div>
      <Msg msg={msg} />
    </div>
  );
}

export function NewProgramForm({ projects, metrics, templates }: { projects: Opt[]; metrics: MetricOpt[]; templates: TplOpt[] }) {
  const [open, setOpen] = useState(false);
  const { pending, msg, act } = useAct();
  const [f, setF] = useState({ title: '', instructions: '', objective: '', template: '', projectId: projects[0]?.id ?? '', period: 'mes' as 'semana' | 'mes', periodMaxTurns: '', periodMaxUsd: '' });
  const [m, setM] = useState({ key: '', op: '>=' as '>=' | '<=', target: '' });
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> Nueva orden
      </Button>
    );
  return (
    <div className="w-full max-w-xl space-y-2 rounded-lg border bg-card p-3 text-sm">
      <label className="block">
        Título <span className="text-destructive">*</span>
        <input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="4 artículos al mes en la web propia" />
      </label>
      <label className="block">
        Instrucciones
        <textarea className={field} rows={2} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} />
      </label>
      <label className="block">
        Objetivo de cada periodo
        <textarea className={field} rows={2} value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          Plantilla
          <select className={field} value={f.template} onChange={(e) => setF({ ...f, template: e.target.value })}>
            <option value="">Sin plantilla</option>
            {templates.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Proyecto propio
          <select className={field} value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
            <option value="">Ninguno</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Periodo
          <select className={field} value={f.period} onChange={(e) => setF({ ...f, period: e.target.value as 'semana' | 'mes' })}>
            <option value="semana">Semana</option>
            <option value="mes">Mes</option>
          </select>
        </label>
        <label className="block">
          Turnos por periodo (vacío = el del panel)
          <input className={field} type="number" min={1} value={f.periodMaxTurns} onChange={(e) => setF({ ...f, periodMaxTurns: e.target.value })} />
        </label>
        <label className="block">
          Gasto por periodo $ (vacío = el del panel)
          <input className={field} type="number" min={0.1} step={0.1} value={f.periodMaxUsd} onChange={(e) => setF({ ...f, periodMaxUsd: e.target.value })} />
        </label>
      </div>
      <div>
        Criterio de éxito de cada periodo
        <MetricFields metrics={metrics} value={m} onChange={setM} />
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            act(
              () =>
                createProgramAction({
                  title: f.title,
                  instructions: f.instructions,
                  objective: f.objective,
                  template: f.template || null,
                  projectId: f.projectId || null,
                  period: f.period,
                  metric: m.key && m.target !== '' ? { key: m.key, op: m.op, target: Number(m.target) } : null,
                  periodMaxTurns: num(f.periodMaxTurns),
                  periodMaxUsd: num(f.periodMaxUsd)
                }),
              () => setOpen(false)
            )
          }
        >
          Crear (queda en borrador)
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Cerrar
        </Button>
      </div>
      <Msg msg={msg} />
    </div>
  );
}

export function EditGoalForm({ id, initial }: { id: string; initial: { title: string; objective: string; periodMaxTurns: number; periodMaxUsd: number; maxTurns: number; maxUsd: number } }) {
  const [open, setOpen] = useState(false);
  const { pending, msg, act } = useAct();
  const [f, setF] = useState({ ...initial, periodMaxTurns: String(initial.periodMaxTurns), periodMaxUsd: String(initial.periodMaxUsd), maxTurns: String(initial.maxTurns), maxUsd: String(initial.maxUsd) });
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Pencil className="size-4" /> Editar
      </Button>
    );
  return (
    <div className="w-full max-w-xl space-y-2 rounded-lg border bg-card p-3 text-sm">
      <label className="block">
        Título <span className="text-destructive">*</span>
        <input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </label>
      <label className="block">
        Qué se quiere conseguir
        <textarea className={field} rows={3} value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          Turnos por periodo
          <input className={field} type="number" min={1} value={f.periodMaxTurns} onChange={(e) => setF({ ...f, periodMaxTurns: e.target.value })} />
        </label>
        <label className="block">
          Gasto por periodo ($)
          <input className={field} type="number" min={0.1} step={0.1} value={f.periodMaxUsd} onChange={(e) => setF({ ...f, periodMaxUsd: e.target.value })} />
        </label>
        <label className="block">
          Turnos en total
          <input className={field} type="number" min={1} value={f.maxTurns} onChange={(e) => setF({ ...f, maxTurns: e.target.value })} />
        </label>
        <label className="block">
          Gasto en total ($)
          <input className={field} type="number" min={0.1} step={0.1} value={f.maxUsd} onChange={(e) => setF({ ...f, maxUsd: e.target.value })} />
        </label>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            act(() => editGoalAction(id, { title: f.title, objective: f.objective, periodMaxTurns: Number(f.periodMaxTurns), periodMaxUsd: Number(f.periodMaxUsd), maxTurns: Number(f.maxTurns), maxUsd: Number(f.maxUsd) }), () => setOpen(false))
          }
        >
          Guardar
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Cerrar sin guardar
        </Button>
      </div>
      <Msg msg={msg} />
    </div>
  );
}
