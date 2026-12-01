'use client';

// Google Ads · Hoy → «Tareas por aprobar» (Avisos y tareas, 29 nov 2026). Cada propuesta con su hallazgo, la lista de
// ClickUp, el responsable y la fecha (editables antes de aprobar) y «Crear tarea» / «Descartar». Aprobar ejecuta
// «Crear tarea…» (clave `encargar`) del hallazgo. Solo el dueño o un administrador deciden (comprobado también en el servidor).
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CircleCheck, ClipboardCheck, ExternalLink, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { approveAdsTaskAction, discardAdsTaskAction } from '@/lib/ads/avisos-actions';
import type { TaskProposalView } from '@/lib/ads/avisos-views';

type Msg = { ok: boolean; text: string; url?: string | null } | null;
const sel = 'h-8 w-full max-w-64 rounded-md border bg-background px-1.5 text-sm';

export function TaskProposals({ proposals, canApprove }: { proposals: TaskProposalView[]; canApprove: boolean }) {
  // El ancla «tareas» la pone la banda de Hoy (`Band`), no este componente: un solo `id` por página.
  return (
    <>
      <Section
        title={`${canApprove ? 'Tareas por aprobar' : 'Tareas esperando aprobación'} (${proposals.length})`}
        description={canApprove ? 'Tareas que propone la herramienta para un hallazgo: al aprobar se crea la tarea en ClickUp (como «Crear tarea…» del hallazgo) y el hallazgo queda en espera hasta la fecha de entrega. Si el hallazgo se cierra antes, la tarea propuesta caduca sola.' : 'Tareas que propone la herramienta para un hallazgo. Las aprueba quien lleva las operaciones o un administrador: no tienes que hacer nada.'}
      >
        <ul className="-m-5 divide-y">
          {proposals.map((p) => (
            <ProposalRow key={p.id} p={p} canApprove={canApprove} />
          ))}
        </ul>
      </Section>
    </>
  );
}

function ProposalRow({ p, canApprove }: { p: TaskProposalView; canApprove: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [listId, setListId] = useState(p.listId ?? '');
  const [assigneeId, setAssigneeId] = useState(p.assigneeId ?? '');
  const [due, setDue] = useState(p.dueDate ?? '');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const open = p.status === 'pendiente' || p.status === 'fallida';

  const approve = () =>
    start(async () => {
      const r = await approveAdsTaskAction(p.id, { listId: listId || null, assigneeId: assigneeId || null, dueDate: due || null });
      setMsg(r.ok ? { ok: true, text: r.message, url: r.taskUrl } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  const discard = () =>
    start(async () => {
      const r = await discardAdsTaskAction(p.id);
      setMsg(r.ok ? { ok: true, text: 'Tarea propuesta descartada. El hallazgo sigue en Hoy.' } : { ok: false, text: r.error });
      setConfirmDiscard(false);
      if (r.ok) router.refresh();
    });

  return (
    <li className="space-y-2 px-5 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">
            {p.findingTitle}{' '}
            {/* U6: desde la tarea se llega al hallazgo (evidencia y enlace a Google Ads). */}
            <Link className="text-xs font-normal text-muted-foreground underline underline-offset-2" href={`/dashboard/ads/hallazgos/${p.findingId}`}>
              ver el hallazgo
            </Link>
          </div>
          <div className="text-xs text-muted-foreground">
            {p.kindLabel} · {p.accountId ? <Link className="underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${p.accountId}`}>{p.accountName ?? 'cuenta'}</Link> : 'agencia'}
            {p.clientName ? ` · ${p.clientName}` : ''}
          </div>
        </div>
        <span className="flex flex-wrap gap-1">
          {p.simulated && <Badge tone="warning">Simulada: no crea nada real</Badge>}
          {p.mode === 'automatica' && <Badge tone="info">Automática</Badge>}
          <Badge tone={p.status === 'fallida' ? 'danger' : p.status === 'creando' ? 'info' : 'neutral'}>{p.statusLabel}</Badge>
        </span>
      </div>
      {p.message && <p className="text-xs text-muted-foreground">{p.message}</p>}
      {p.status === 'creando' && <p className="text-xs text-muted-foreground">Se está creando. Si se queda así varios minutos, mira en Operaciones → Encargos si llegó a crearse: no se reintenta sola para no duplicarla.</p>}
      {open && canApprove && (
        <div className="flex flex-wrap items-end gap-3">
          {!p.simulated && (
            <>
              <label className="flex min-w-52 flex-col gap-1 text-xs text-muted-foreground">
                Lista de ClickUp <span className="sr-only">(obligatoria)</span>
                <select className={sel} value={listId} disabled={pending} onChange={(e) => setListId(e.target.value)} aria-required>
                  <option value="">— elige la lista —</option>
                  {p.lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-44 flex-col gap-1 text-xs text-muted-foreground">
                Para
                <select className={sel} value={assigneeId} disabled={pending} onChange={(e) => setAssigneeId(e.target.value)}>
                  <option value="">— sin responsable —</option>
                  {p.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Entrega
            <Input type="date" className="h-8 w-40" value={due} disabled={pending} onChange={(e) => setDue(e.target.value)} />
          </label>
          <Button size="sm" onClick={approve} disabled={pending || (!p.simulated && !listId)}>
            <ClipboardCheck aria-hidden /> {p.status === 'fallida' ? 'Reintentar' : 'Crear tarea'}
          </Button>
          {confirmDiscard ? (
            <span className="flex items-center gap-2">
              <span className="text-xs">¿Descartar la propuesta?</span>
              <Button size="sm" variant="destructive" onClick={discard} disabled={pending}>
                Sí, descartar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDiscard(false)} disabled={pending}>
                No
              </Button>
            </span>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setConfirmDiscard(true)} disabled={pending}>
              <X aria-hidden /> Descartar
            </Button>
          )}
        </div>
      )}
      {msg && (
        <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
          {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span>
            {msg.text}
            {msg.url && (
              <a className="ml-1 inline-flex items-center gap-1 underline" href={msg.url} target="_blank" rel="noreferrer">
                Abrir en ClickUp <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
          </span>
        </p>
      )}
    </li>
  );
}
