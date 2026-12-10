'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Archive, Check, History, Lock, LockOpen, Pencil, Plus, RotateCcw, Search, ShieldAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import {
  activateMemoryAction,
  approveSkillAction,
  createMemoryAction,
  createSkillAction,
  editMemoryAction,
  editSkillAction,
  lockSkillAction,
  rejectSkillAction,
  retireMemoryAction,
  rollbackMemoryAction,
  rollbackSkillAction,
  searchConversationsAction,
  setSkillStatusAction,
  versionsAction,
  type VersionRow
} from '@/lib/agentes/learning-actions';

type SkillScope = 'global' | 'agente' | 'herramienta' | 'entregable';
type MemoryScope = 'agencia' | 'agente' | 'persona';
export type SkillView = {
  id: string;
  kind: 'regla' | 'procedimiento';
  title: string;
  body: string;
  scopeType: SkillScope;
  scopeValue: string | null;
  status: 'propuesta' | 'activa' | 'obsoleta' | 'archivada' | 'rechazada';
  statusLabel: string;
  locked: boolean;
  version: number;
  sourceType: string;
  derivedExternal: boolean;
  risks: string[];
  timesUsed: number;
  lastUsed: string;
  proposedBy: string | null;
  related: string[];
  evidence: string[];
};
export type MemoryView = {
  id: string;
  text: string;
  scopeType: MemoryScope;
  scopeValue: string | null;
  status: 'propuesto' | 'activo' | 'retirado';
  provenance: string;
  trust: 'interno' | 'externo';
  sourceRef: string | null;
  createdBy: string;
  version: number;
  risks: string[];
  updated: string;
};

const field = 'h-9 rounded-md border bg-background px-2 text-sm';
const SCOPE_LABEL: Record<string, string> = { global: 'Todos los agentes', agente: 'Agente', herramienta: 'Herramienta', entregable: 'Entregable', agencia: 'Toda la agencia', persona: 'Persona' };
const SOURCE_LABEL: Record<string, string> = { correccion: 'de tus correcciones', agente: 'propuesta por un agente', manual: 'escrita a mano', curador: 'propuesta del curador' };
const PROV_LABEL: Record<string, string> = { conversacion: 'de una conversación', decision: 'de una decisión', manual: 'escrito a mano', consolidacion: 'de la consolidación nocturna' };

type Res = { ok: true; message?: string } | { ok: false; error: string };
function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const act = (fn: () => Promise<Res>, after?: () => void) =>
    start(async () => {
      setMsg(null);
      try {
        const r = await fn();
        if (r.ok) {
          setMsg({ ok: true, text: r.message ?? 'Hecho.' });
          after?.();
          router.refresh();
        } else setMsg({ ok: false, text: r.error });
      } catch {
        setMsg({ ok: false, text: 'No se pudo hacer. Recarga la página.' });
      }
    });
  const note = msg ? <p className={`text-xs ${msg.ok ? 'text-emerald-700' : 'text-destructive'}`} role="status">{msg.text}</p> : null;
  return { pending, act, note };
}

/** Aviso que se ve al aprobar: de dónde viene y qué señales de riesgo tiene el texto. */
function Warnings({ external, risks, externalText }: { external: boolean; risks: string[]; externalText: string }) {
  if (!external && !risks.length) return null;
  return (
    <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        {external && <p className="font-medium">{externalText}</p>}
        {risks.length > 0 && <p>Revisa antes de aprobar: {risks.join(' · ')}.</p>}
      </div>
    </div>
  );
}

/** Historial de versiones con «Volver a esta versión» (crea una versión nueva; la historia no se reescribe). */
function VersionsPanel({ kind, id, current, onRollback }: { kind: 'skill' | 'memory'; id: string; current: number; onRollback: (v: number) => void }) {
  const [rows, setRows] = useState<VersionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const load = () =>
    start(async () => {
      const r = await versionsAction(kind, id);
      if (r.ok) setRows(r.versions);
      else setError(r.error);
    });
  if (!rows && !error) {
    return (
      <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
        <History className="size-4" aria-hidden /> {loading ? 'Cargando…' : 'Historial'}
      </Button>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-md border bg-muted/30 p-3 text-xs">
      <div className="flex items-center justify-between">
        <p className="font-medium">Versiones</p>
        <Button size="sm" variant="ghost" onClick={() => { setRows(null); setError(null); }} aria-label="Cerrar el historial">
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      {error && <p className="text-destructive">{error}</p>}
      <ul className="divide-y">
        {(rows ?? []).map((v) => (
          <li key={v.version} className="flex flex-wrap items-start justify-between gap-2 py-2">
            <div className="min-w-0">
              <p>
                <b>v{v.version}</b> · {new Date(v.at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })} · {v.changedBy || '—'} · {v.reason ?? ''} · estado: {v.status}
              </p>
              {v.title && <p className="font-medium">{v.title}</p>}
              <p className="whitespace-pre-wrap text-muted-foreground">{v.body.slice(0, 600)}</p>
            </div>
            {v.version !== current && (
              <Button size="sm" variant="outline" onClick={() => onRollback(v.version)}>
                <RotateCcw className="size-4" aria-hidden /> Volver a esta versión
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SkillEditor({ initial, onCancel, onSave, pending, withKind }: { initial: { kind: 'regla' | 'procedimiento'; title: string; body: string; scopeType: SkillScope; scopeValue: string }; onCancel: () => void; onSave: (v: { kind: 'regla' | 'procedimiento'; title: string; body: string; scopeType: SkillScope; scopeValue: string | null; reason: string }) => void; pending: boolean; withKind: boolean }) {
  const [kind, setKind] = useState(initial.kind);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [scopeType, setScopeType] = useState<SkillScope>(initial.scopeType);
  const [scopeValue, setScopeValue] = useState(initial.scopeValue);
  const [reason, setReason] = useState('');
  return (
    <div className="w-full space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        {withKind && (
          <label className="space-y-1">
            <span>Tipo *</span>
            <select className={`${field} w-full`} value={kind} onChange={(e) => setKind(e.target.value as 'regla' | 'procedimiento')}>
              <option value="regla">Regla (frase corta, siempre en el prompt)</option>
              <option value="procedimiento">Procedimiento (cómo se hace algo)</option>
            </select>
          </label>
        )}
        <label className="space-y-1">
          <span>Título *</span>
          <input className={`${field} w-full`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span>A quién se aplica *</span>
          <select className={`${field} w-full`} value={scopeType} onChange={(e) => setScopeType(e.target.value as SkillScope)}>
            {(['global', 'agente', 'herramienta', 'entregable'] as const).map((s) => (
              <option key={s} value={s}>
                {SCOPE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        {scopeType !== 'global' && (
          <label className="space-y-1">
            <span>{scopeType === 'agente' ? 'Clave del agente' : scopeType === 'herramienta' ? 'Nombre de la herramienta' : 'Tipo de entregable'} *</span>
            <input className={`${field} w-full`} value={scopeValue} maxLength={80} onChange={(e) => setScopeValue(e.target.value)} />
          </label>
        )}
      </div>
      <label className="block space-y-1">
        <span>{kind === 'regla' ? 'La regla *' : 'Los pasos *'}</span>
        <textarea className="min-h-24 w-full rounded-md border bg-background p-2 text-sm" value={body} maxLength={8000} onChange={(e) => setBody(e.target.value)} />
      </label>
      {!withKind && (
        <label className="block space-y-1">
          <span>Por qué la cambias (opcional)</span>
          <input className={`${field} w-full`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      <p className="text-xs text-muted-foreground">* obligatorio. Guardar crea una versión nueva; siempre puedes volver a una anterior.</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={() => onSave({ kind, title, body, scopeType, scopeValue: scopeType === 'global' ? null : scopeValue, reason })}>
          {pending ? 'Guardando…' : 'Guardar'}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

export function NewSkillForm() {
  const [open, setOpen] = useState(false);
  const { pending, act, note } = useAct();
  if (!open)
    return (
      <div className="flex flex-col items-end gap-1">
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden /> Nueva regla o procedimiento
        </Button>
        {note}
      </div>
    );
  return (
    <div className="w-full">
      <SkillEditor
        withKind
        pending={pending}
        initial={{ kind: 'regla', title: '', body: '', scopeType: 'global', scopeValue: '' }}
        onCancel={() => setOpen(false)}
        onSave={(v) => act(() => createSkillAction({ kind: v.kind, title: v.title, body: v.body, scopeType: v.scopeType, scopeValue: v.scopeValue }), () => setOpen(false))}
      />
      {note}
    </div>
  );
}

export function SkillCard({ s }: { s: SkillView }) {
  const [editing, setEditing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const { pending, act, note } = useAct();
  const scope = s.scopeType === 'global' ? SCOPE_LABEL.global : `${SCOPE_LABEL[s.scopeType]}: ${s.scopeValue ?? '—'}`;
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {s.title} <span className="text-muted-foreground">· {s.kind === 'regla' ? 'Regla' : 'Procedimiento'} · v{s.version}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {scope} · {SOURCE_LABEL[s.sourceType] ?? s.sourceType}
            {s.proposedBy ? ` (${s.proposedBy})` : ''} · usada {s.timesUsed} {s.timesUsed === 1 ? 'vez' : 'veces'} · último uso {s.lastUsed}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Badge tone={s.status === 'activa' ? 'success' : s.status === 'propuesta' ? 'info' : 'neutral'}>{s.statusLabel}</Badge>
          {s.derivedExternal && <Badge tone="warning">Derivada de contenido externo</Badge>}
          {s.locked && <Badge tone="neutral">Bloqueada</Badge>}
        </div>
      </div>
      <p className="whitespace-pre-wrap">{s.body}</p>
      {s.status === 'propuesta' && <Warnings external={s.derivedExternal} risks={s.risks} externalText="Derivada de contenido externo (correo de un cliente o una web): comprueba que no da permisos ni órdenes de terceros." />}
      {s.related.length > 0 && <p className="text-xs text-muted-foreground">Reglas activas parecidas: {s.related.join(' · ')}</p>}
      {s.evidence.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Por qué se propone ({s.evidence.length} {s.evidence.length === 1 ? 'caso' : 'casos'})</summary>
          <ul className="mt-1 list-disc pl-5">
            {s.evidence.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </details>
      )}
      {editing ? (
        <SkillEditor
          withKind={false}
          pending={pending}
          initial={{ kind: s.kind, title: s.title, body: s.body, scopeType: s.scopeType, scopeValue: s.scopeValue ?? '' }}
          onCancel={() => setEditing(false)}
          onSave={(v) => act(() => editSkillAction(s.id, { title: v.title, body: v.body, scopeType: v.scopeType, scopeValue: v.scopeValue }, v.reason || null), () => setEditing(false))}
        />
      ) : rejecting ? (
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${field} min-w-64 flex-1`} placeholder="Motivo (opcional)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          <Button size="sm" variant="destructive" disabled={pending} onClick={() => act(() => rejectSkillAction(s.id, reason || null), () => setRejecting(false))}>
            Rechazar
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRejecting(false)}>
            Cancelar
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {s.status === 'propuesta' && (
            <>
              <Button size="sm" disabled={pending} onClick={() => act(() => approveSkillAction(s.id))}>
                <Check className="size-4" aria-hidden /> Aprobar
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setRejecting(true)}>
                <X className="size-4" aria-hidden /> Rechazar
              </Button>
            </>
          )}
          {s.status === 'activa' && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => confirm('¿Desactivar? Los agentes dejarán de usarla (podrás restaurarla).') && act(() => setSkillStatusAction(s.id, 'archivada'))}>
              <Archive className="size-4" aria-hidden /> Desactivar
            </Button>
          )}
          {(s.status === 'obsoleta' || s.status === 'archivada' || s.status === 'rechazada') && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => confirm('¿Volver a activarla? Los agentes la usarán desde ya.') && act(() => setSkillStatusAction(s.id, 'activa'))}>
              <RotateCcw className="size-4" aria-hidden /> Restaurar
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setEditing(true)}>
            <Pencil className="size-4" aria-hidden /> Editar
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => lockSkillAction(s.id, !s.locked))} aria-label={s.locked ? 'Desbloquear' : 'Bloquear'}>
            {s.locked ? <LockOpen className="size-4" aria-hidden /> : <Lock className="size-4" aria-hidden />} {s.locked ? 'Desbloquear' : 'Bloquear'}
          </Button>
          <VersionsPanel kind="skill" id={s.id} current={s.version} onRollback={(v) => confirm(`¿Volver a la versión ${v}? Se guardará como versión nueva.`) && act(() => rollbackSkillAction(s.id, v))} />
        </div>
      )}
      {note}
    </div>
  );
}

function MemoryEditor({ initial, onCancel, onSave, pending, withReason }: { initial: { text: string; scopeType: MemoryScope; scopeValue: string }; onCancel: () => void; onSave: (v: { text: string; scopeType: MemoryScope; scopeValue: string | null; reason: string }) => void; pending: boolean; withReason: boolean }) {
  const [text, setText] = useState(initial.text);
  const [scopeType, setScopeType] = useState<MemoryScope>(initial.scopeType);
  const [scopeValue, setScopeValue] = useState(initial.scopeValue);
  const [reason, setReason] = useState('');
  return (
    <div className="w-full space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span>De quién *</span>
          <select className={`${field} w-full`} value={scopeType} onChange={(e) => setScopeType(e.target.value as MemoryScope)}>
            {(['agencia', 'agente', 'persona'] as const).map((s) => (
              <option key={s} value={s}>
                {SCOPE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        {scopeType !== 'agencia' && (
          <label className="space-y-1">
            <span>{scopeType === 'agente' ? 'Clave del agente' : 'Nombre de la persona'} *</span>
            <input className={`${field} w-full`} value={scopeValue} maxLength={80} onChange={(e) => setScopeValue(e.target.value)} />
          </label>
        )}
      </div>
      <label className="block space-y-1">
        <span>El recuerdo *</span>
        <textarea className="min-h-20 w-full rounded-md border bg-background p-2 text-sm" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
      </label>
      {withReason && (
        <label className="block space-y-1">
          <span>Por qué lo cambias (opcional)</span>
          <input className={`${field} w-full`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      <p className="text-xs text-muted-foreground">* obligatorio. Sin contraseñas ni claves. Los datos de un cliente van en su ficha.</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={() => onSave({ text, scopeType, scopeValue: scopeType === 'agencia' ? null : scopeValue, reason })}>
          {pending ? 'Guardando…' : 'Guardar'}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

export function NewMemoryForm() {
  const [open, setOpen] = useState(false);
  const { pending, act, note } = useAct();
  if (!open)
    return (
      <div className="flex flex-col items-end gap-1">
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden /> Nuevo recuerdo
        </Button>
        {note}
      </div>
    );
  return (
    <div className="w-full">
      <MemoryEditor withReason={false} pending={pending} initial={{ text: '', scopeType: 'agencia', scopeValue: '' }} onCancel={() => setOpen(false)} onSave={(v) => act(() => createMemoryAction({ text: v.text, scopeType: v.scopeType, scopeValue: v.scopeValue }), () => setOpen(false))} />
      {note}
    </div>
  );
}

export function MemoryCard({ m }: { m: MemoryView }) {
  const [editing, setEditing] = useState(false);
  const { pending, act, note } = useAct();
  const scope = m.scopeType === 'agencia' ? SCOPE_LABEL.agencia : `${SCOPE_LABEL[m.scopeType]}: ${m.scopeValue ?? '—'}`;
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 whitespace-pre-wrap">{m.text}</p>
        <div className="flex flex-wrap items-center gap-1">
          <Badge tone={m.status === 'activo' ? 'success' : m.status === 'propuesto' ? 'info' : 'neutral'}>{m.status === 'activo' ? 'Activo' : m.status === 'propuesto' ? 'Propuesto' : 'Retirado'}</Badge>
          {m.trust === 'externo' && <Badge tone="warning">Derivado de contenido externo</Badge>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {scope} · {PROV_LABEL[m.provenance] ?? m.provenance} · por {m.createdBy || '—'}
        {m.sourceRef ? ` · origen ${m.sourceRef}` : ''} · v{m.version} · {m.updated}
      </p>
      {m.status === 'propuesto' && <Warnings external={m.trust === 'externo'} risks={m.risks} externalText="Salió de un turno que leyó una web o de contenido de fuera: compruébalo antes de activarlo." />}
      {editing ? (
        <MemoryEditor withReason pending={pending} initial={{ text: m.text, scopeType: m.scopeType, scopeValue: m.scopeValue ?? '' }} onCancel={() => setEditing(false)} onSave={(v) => act(() => editMemoryAction(m.id, { text: v.text, scopeType: v.scopeType, scopeValue: v.scopeValue }, v.reason || null), () => setEditing(false))} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {m.status !== 'activo' && (
            <Button size="sm" disabled={pending} onClick={() => act(() => activateMemoryAction(m.id))}>
              <Check className="size-4" aria-hidden /> {m.status === 'propuesto' ? 'Aprobar' : 'Restaurar'}
            </Button>
          )}
          {m.status !== 'retirado' && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => confirm(m.status === 'propuesto' ? '¿Rechazar este recuerdo?' : '¿Retirar? Los agentes dejarán de tenerlo en cuenta (podrás restaurarlo).') && act(() => retireMemoryAction(m.id, null))}>
              <Archive className="size-4" aria-hidden /> {m.status === 'propuesto' ? 'Rechazar' : 'Retirar'}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setEditing(true)}>
            <Pencil className="size-4" aria-hidden /> Editar
          </Button>
          <VersionsPanel kind="memory" id={m.id} current={m.version} onRollback={(v) => confirm(`¿Volver a la versión ${v}? Se guardará como versión nueva.`) && act(() => rollbackMemoryAction(m.id, v))} />
        </div>
      )}
      {note}
    </div>
  );
}

export function SearchConversations() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ messageId: string; at: string; channel: string; peerName: string | null; agentName: string; role: string; excerpt: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const search = () =>
    start(async () => {
      setError(null);
      const r = await searchConversationsAction(q);
      if (r.ok) setHits(r.hits);
      else setError(r.error);
    });
  return (
    <div className="space-y-3 text-sm">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim().length >= 2) search();
        }}
      >
        <input className={`${field} min-w-64 flex-1`} placeholder="Palabras a buscar (p. ej. «presupuesto Fisio»)" value={q} maxLength={200} onChange={(e) => setQ(e.target.value)} />
        <Button size="sm" type="submit" disabled={pending || q.trim().length < 2}>
          <Search className="size-4" aria-hidden /> {pending ? 'Buscando…' : 'Buscar'}
        </Button>
      </form>
      {error && <p className="text-destructive">{error}</p>}
      {hits && hits.length === 0 && <p className="text-muted-foreground">Nada con esas palabras.</p>}
      {hits && hits.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {hits.map((h) => (
            <li key={h.messageId} className="px-3 py-2">
              <p className="text-xs text-muted-foreground">
                {new Date(h.at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })} · {h.channel} · {h.role === 'user' ? (h.peerName ?? 'persona') : h.agentName}
              </p>
              <p>{h.excerpt}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
