'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Check, Flag, Pencil, Play, Plus, RefreshCw, Trash2, Wrench, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  activateRubricAction,
  checkFixAction,
  decideFixAction,
  discardIssueAction,
  disputeReviewAction,
  prepareFixAction,
  reviewLatestAction,
  saveRubricAction
} from '@/lib/ai/quality/actions';

type Res = { ok: true; message?: string } | { ok: false; error: string };
type Mode = 'apagado' | 'sombra' | 'previo' | 'muestreo' | 'ambos';
type Crit = { key: string; label: string; weight: number; kind: 'codigo' | 'ia'; must: boolean };
type Initial = { title: string; criteria: Crit[]; passScore: number; mode: Mode; samplePct: number; judgeProvider: string; judgeModel: string };

const field = 'h-9 rounded-md border bg-background px-2 text-sm';
const MODES: { value: Mode; label: string }[] = [
  { value: 'apagado', label: 'Apagado' },
  { value: 'sombra', label: 'En sombra (solo anota)' },
  { value: 'muestreo', label: 'Muestra de lo producido' },
  { value: 'previo', label: 'Antes de aprobar' },
  { value: 'ambos', label: 'Antes de aprobar y muestra' }
];

/** Ejecuta una acción y muestra su mensaje junto al botón; refresca la página si fue bien. */
function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<Res>, after?: () => void) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (r.ok) {
        setMsg({ ok: true, text: r.message ?? 'Hecho.' });
        after?.();
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });
  const note = msg ? <span className={`text-xs ${msg.ok ? 'text-success' : 'text-destructive'}`} role="status">{msg.text}</span> : null;
  return { pending, run, note };
}

export function ReviewLatestButton({ typeKey, disabled }: { typeKey: string; disabled: boolean }) {
  const { pending, run, note } = useAction();
  return (
    <span className="flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={disabled || pending} title={disabled ? 'Enciende el interruptor del juez para revisar' : undefined} onClick={() => run(() => reviewLatestAction(typeKey))}>
        <Play className="size-4" aria-hidden /> {pending ? 'Revisando…' : 'Revisar el último'}
      </Button>
      {note}
    </span>
  );
}

export function ActivateRubricButton({ id }: { id: string }) {
  const { pending, run, note } = useAction();
  return (
    <span className="flex items-center gap-2">
      {note}
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => activateRubricAction(id))}>
        <Check className="size-4" aria-hidden /> Activar
      </Button>
    </span>
  );
}

export function DisputeButton({ id, disputed }: { id: string; disputed: boolean }) {
  const { pending, run, note } = useAction();
  return (
    <span className="flex items-center gap-2">
      {note}
      <Button size="sm" variant={disputed ? 'secondary' : 'outline'} disabled={pending} onClick={() => run(() => disputeReviewAction(id, !disputed))}>
        <Flag className="size-4" aria-hidden /> {disputed ? 'Quitar «se equivoca»' : 'El juez se equivoca'}
      </Button>
    </span>
  );
}

export function IssueButtons({ id, canPrepare }: { id: string; canPrepare: boolean }) {
  const { pending, run, note } = useAction();
  return (
    <span className="flex flex-wrap items-center gap-2">
      {note}
      {canPrepare && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => prepareFixAction(id))}>
          <Wrench className="size-4" aria-hidden /> Preparar arreglo
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => {
          if (confirm('¿Descartar este problema? No se borra: queda como descartado.')) run(() => discardIssueAction(id));
        }}
      >
        <Trash2 className="size-4" aria-hidden /> Descartar
      </Button>
    </span>
  );
}

export function FixButtons({ id, status, isSuper }: { id: string; status: string; isSuper: boolean }) {
  const { pending, run, note } = useAction();
  return (
    <span className="flex flex-wrap items-center gap-2">
      {note}
      {(status === 'preparando' || status === 'probada') && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => checkFixAction(id))}>
          <RefreshCw className="size-4" aria-hidden /> Comprobar
        </Button>
      )}
      {status === 'propuesta' && isSuper && (
        <Button
          size="sm"
          disabled={pending}
          onClick={() => {
            if (confirm('¿Aplicar el arreglo? Cambia el prompt activo (queda una versión nueva y se puede volver atrás desde IA → Prompts).')) run(() => decideFixAction(id, 'aplicar'));
          }}
        >
          <Check className="size-4" aria-hidden /> Aplicar
        </Button>
      )}
      {status === 'propuesta' && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => decideFixAction(id, 'descartar'))}>
          <X className="size-4" aria-hidden /> Descartar
        </Button>
      )}
      {status === 'propuesta' && !isSuper && <span className="text-xs text-muted-foreground">Aplicarlo es cosa de un super_admin.</span>}
    </span>
  );
}

/** Editor de la rúbrica de un tipo: guardar borrador (versión nueva sin activar) va separado de «Guardar y activar». */
export function RubricForm({ typeKey, typeLabel, canOtherProvider, initial }: { typeKey: string; typeLabel: string; canOtherProvider: boolean; initial: Initial }) {
  const [open, setOpen] = useState(false);
  const { pending, run, note } = useAction();
  const [title, setTitle] = useState(initial.title);
  const [criteria, setCriteria] = useState<Crit[]>(initial.criteria);
  const [passScore, setPassScore] = useState(Math.round(initial.passScore * 100));
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [samplePct, setSamplePct] = useState(initial.samplePct);
  const [judgeProvider, setJudgeProvider] = useState(initial.judgeProvider || 'anthropic');
  const [judgeModel, setJudgeModel] = useState(initial.judgeModel);

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} aria-label={`Editar la rúbrica de ${typeLabel}`}>
        <Pencil className="size-4" aria-hidden /> Editar rúbrica
      </Button>
    );
  }

  const setCrit = (i: number, patch: Partial<Crit>) => setCriteria((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const save = (activate: boolean) =>
    run(
      () =>
        saveRubricAction({
          typeKey,
          title: title.trim() || null,
          criteria: criteria.filter((c) => c.label.trim()).map((c) => ({ ...c, key: c.key.trim() || c.label.trim().toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').slice(0, 40) })),
          passScore: passScore / 100,
          mode,
          samplePct,
          judgeProvider: judgeProvider === 'anthropic' ? null : judgeProvider,
          judgeModel: judgeModel.trim() || null,
          activate
        }),
      () => setOpen(false)
    );

  return (
    <div className="w-full space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <p className="font-medium">Rúbrica de «{typeLabel}»</p>
      <label className="block space-y-1">
        <span>Nombre (opcional)</span>
        <input className={`${field} w-full`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="space-y-2">
        <p>Criterios * <span className="text-xs text-muted-foreground">(«código» lo comprueba el sistema sin IA; «obligatorio»: si falla, nota 0)</span></p>
        {criteria.map((c, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input className={`${field} min-w-0 flex-1`} value={c.label} placeholder="Qué debe cumplir" aria-label="Criterio" onChange={(e) => setCrit(i, { label: e.target.value })} />
            <select className={field} value={c.kind} aria-label="Quién lo comprueba" onChange={(e) => setCrit(i, { kind: e.target.value as Crit['kind'] })} disabled={c.kind === 'codigo' && Boolean(c.key)}>
              <option value="ia">IA</option>
              <option value="codigo">Código</option>
            </select>
            <input className={`${field} w-16`} type="number" min={1} max={10} value={c.weight} aria-label="Peso" onChange={(e) => setCrit(i, { weight: Number(e.target.value) || 1 })} />
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={c.must} onChange={(e) => setCrit(i, { must: e.target.checked })} /> Obligatorio
            </label>
            <Button size="sm" variant="ghost" aria-label="Quitar el criterio" onClick={() => setCriteria((cs) => cs.filter((_, j) => j !== i))}>
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        {criteria.length < 12 && (
          <Button size="sm" variant="outline" onClick={() => setCriteria((cs) => [...cs, { key: '', label: '', weight: 1, kind: 'ia', must: false }])}>
            <Plus className="size-4" aria-hidden /> Añadir criterio
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1">
          <span>Modo *</span>
          <select className={`${field} w-full`} value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span>Nota para aprobar (%) *</span>
          <input className={`${field} w-full`} type="number" min={1} max={100} value={passScore} onChange={(e) => setPassScore(Math.min(100, Math.max(1, Number(e.target.value) || 70)))} />
        </label>
        <label className="space-y-1">
          <span>Muestra (% de lo producido) *</span>
          <input className={`${field} w-full`} type="number" min={0} max={100} value={samplePct} onChange={(e) => setSamplePct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
        </label>
        <label className="space-y-1">
          <span>Proveedor del juez</span>
          <select className={`${field} w-full`} value={judgeProvider} onChange={(e) => setJudgeProvider(e.target.value)}>
            <option value="anthropic">Anthropic (recomendado)</option>
            {canOtherProvider && (
              <>
                <option value="openai">OpenAI</option>
                <option value="gemini">Gemini</option>
                <option value="deepseek">DeepSeek</option>
              </>
            )}
          </select>
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span>Modelo del juez (opcional)</span>
          <input className={`${field} w-full`} value={judgeModel} placeholder="Vacío: otro modelo distinto del que lo escribió" maxLength={100} onChange={(e) => setJudgeModel(e.target.value)} />
        </label>
      </div>
      {!canOtherProvider && <p className="text-xs text-muted-foreground">Un juez de otro proveedor (los entregables saldrían de Anthropic) solo lo puede elegir un super_admin.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending || !criteria.some((c) => c.label.trim())} onClick={() => save(true)}>
          Guardar y activar
        </Button>
        <Button size="sm" variant="outline" disabled={pending || !criteria.some((c) => c.label.trim())} onClick={() => save(false)}>
          Guardar borrador
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Cancelar
        </Button>
        {note}
      </div>
    </div>
  );
}
