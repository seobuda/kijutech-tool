'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Check, Pencil, Plus, SkipForward, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { decideAssignmentAction, deletePolicyAction, savePolicyAction } from '@/lib/operaciones/approval-actions';

type DefaultAction = 'escalar' | 'descartar' | 'hacer' | 'esperar';
type StageIn = { key: string; hours: number };
type Initial = { id: string; sourceKey: string; scopeKey: string; stages: StageIn[]; defaultAction: DefaultAction; enabled: boolean };

const DEFAULTS: { value: DefaultAction; label: string }[] = [
  { value: 'escalar', label: 'Te llega a ti (recomendado)' },
  { value: 'esperar', label: 'Se queda esperando (sale en tu resumen)' },
  { value: 'descartar', label: 'Se descarta' },
  { value: 'hacer', label: 'Se hace' }
];
const field = 'h-9 rounded-md border bg-background px-2 text-sm';

/** Alta y edición de una regla. Campos obligatorios marcados con *; al guardar, mensaje claro y vuelta a la lista. */
export function PolicyForm({
  mode,
  sources,
  people,
  clients,
  initial
}: {
  mode: 'new' | 'edit';
  sources: { key: string; label: string; allowDo: boolean }[];
  people: { id: string; name: string }[];
  clients: { id: string; name: string }[];
  initial?: Initial;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sourceKey, setSourceKey] = useState(initial?.sourceKey ?? sources[0]?.key ?? '');
  const [scopeKey, setScopeKey] = useState(initial?.scopeKey ?? '*');
  const [stages, setStages] = useState<StageIn[]>(initial?.stages ?? [{ key: people[0]?.id ?? '', hours: 24 }]);
  const [defaultAction, setDefaultAction] = useState<DefaultAction>(initial?.defaultAction ?? 'escalar');
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const allowDo = sources.find((s) => s.key === sourceKey)?.allowDo ?? false;

  if (!open) {
    return mode === 'new' ? (
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> Nueva regla
      </Button>
    ) : (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} aria-label="Editar la regla">
        <Pencil className="size-4" aria-hidden /> Editar
      </Button>
    );
  }

  const save = () =>
    start(async () => {
      setMsg(null);
      const r = await savePolicyAction({ id: initial?.id ?? null, sourceKey, scopeKey, stages: stages.filter((s) => s.key), defaultAction, enabled });
      if (r.ok) {
        setMsg({ ok: true, text: r.message ?? 'Guardada.' });
        setOpen(false);
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });

  return (
    <div className="w-full space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <p className="font-medium">{mode === 'new' ? 'Nueva regla' : 'Editar la regla'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span>Qué propuestas *</span>
          <select className={`${field} w-full`} value={sourceKey} disabled={mode === 'edit'} onChange={(e) => setSourceKey(e.target.value)}>
            {sources.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span>De qué cliente *</span>
          <select className={`${field} w-full`} value={scopeKey} disabled={mode === 'edit'} onChange={(e) => setScopeKey(e.target.value)}>
            <option value="*">Todos</option>
            {clients.map((c) => (
              <option key={c.id} value={`cliente:${c.id}`}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="space-y-2">
        <span>Quién aprueba, en orden * (si no decide en su plazo, pasa al siguiente; al final, tú)</span>
        {stages.map((s, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <span className="w-5 text-muted-foreground">{i + 1}.</span>
            <select className={field} value={s.key} onChange={(e) => setStages(stages.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} aria-label={`Persona ${i + 1}`}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              className={`${field} w-20`}
              type="number"
              min={1}
              max={168}
              value={s.hours}
              onChange={(e) => setStages(stages.map((x, j) => (j === i ? { ...x, hours: Math.max(1, Math.min(168, Number(e.target.value) || 1)) } : x)))}
              aria-label={`Plazo de la persona ${i + 1} en horas laborables`}
            />
            <span className="text-muted-foreground">h laborables</span>
            {stages.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => setStages(stages.filter((_, j) => j !== i))} aria-label="Quitar esta persona">
                <X className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        ))}
        {stages.length < 3 && people.length > 0 && (
          <Button size="sm" variant="outline" onClick={() => setStages([...stages, { key: people[0].id, hours: 24 }])}>
            <Plus className="size-4" aria-hidden /> Añadir otra persona
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span>Si nadie decide a tiempo *</span>
          <select className={`${field} w-full`} value={defaultAction} onChange={(e) => setDefaultAction(e.target.value as DefaultAction)}>
            {DEFAULTS.filter((d) => d.value !== 'hacer' || allowDo).map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 pt-6">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Regla activa (desmárcala para pausarla sin borrarla)
        </label>
      </div>
      {msg && <p className={msg.ok ? 'text-success' : 'text-destructive'}>{msg.text}</p>}
      <div className="flex gap-2">
        <Button size="sm" disabled={pending || !stages.some((s) => s.key)} onClick={save}>
          Guardar
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

export function DeletePolicyButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label="Borrar la regla"
        onClick={() => {
          if (!window.confirm('¿Borrar esta regla? Lo ya asignado sigue su curso; lo nuevo te llegará a ti.')) return;
          start(async () => {
            const r = await deletePolicyAction(id);
            if (r.ok) router.refresh();
            else setErr(r.error);
          });
        }}
      >
        <Trash2 className="size-4" aria-hidden /> Borrar
      </Button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </>
  );
}

export function AssignmentButtons({ id, canPass }: { id: string; canPass: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const run = (decision: 'aprobar' | 'rechazar' | 'escalar') => {
    let note: string | null = null;
    if (decision === 'rechazar') {
      const n = window.prompt('¿Por qué la rechazas? (opcional)');
      if (n === null) return;
      note = n.trim() || null;
    }
    start(async () => {
      const r = await decideAssignmentAction(id, decision, note);
      setMsg(r.ok ? (r.message ?? 'Hecho.') : r.error);
      router.refresh();
    });
  };
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Button size="sm" disabled={pending} onClick={() => run('aprobar')}>
        <Check className="size-4" aria-hidden /> Aprobar
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run('rechazar')}>
        <X className="size-4" aria-hidden /> Rechazar
      </Button>
      {canPass && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => run('escalar')} title="Pasa a la siguiente persona o a ti">
          <SkipForward className="size-4" aria-hidden /> Pasar
        </Button>
      )}
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
