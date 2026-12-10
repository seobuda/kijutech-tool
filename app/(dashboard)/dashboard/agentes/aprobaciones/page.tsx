import Link from 'next/link';
import { Vote } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/permissions';
import { approvalSources } from '@/lib/core/capabilities';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import { approvalsOn, DEFAULT_LABEL, listAssignments, listPolicies, parseStages } from '@/lib/operaciones/approvals';
import { isInboxOwner } from '@/lib/operaciones/inbox-owner';
import { getStructure } from '@/lib/operaciones/structure';
import { listClients } from '@/lib/operaciones/clients';
import type { DefaultAction } from '@/lib/core/action-classes';
import { AssignmentButtons, DeletePolicyButton, PolicyForm } from './approvals-client';

export const dynamic = 'force-dynamic';

const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d) : '—');
const STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'success' | 'danger' | 'warning' }> = {
  abierta: { label: 'Esperando', tone: 'info' },
  decidida: { label: 'Decidida', tone: 'success' },
  vencida: { label: 'Vencida, esperando', tone: 'warning' },
  error: { label: 'No se pudo aplicar', tone: 'danger' },
  cerrada: { label: 'Decidida por otro camino', tone: 'neutral' }
};

// Equipo → Agentes de IA → Aprobaciones (agencia autónoma, fase 1): quién aprueba qué en lugar de quien lleva las
// operaciones, con un plazo y qué pasa si no decide. Sin reglas (o con el interruptor apagado) todo te llega a ti.
export default async function AprobacionesPage() {
  const user = await requirePagePermission('admin');
  const [sw, policies, open, recent, structure, clients, owner] = await Promise.all([
    approvalsOn(user.tenantId),
    listPolicies(user.tenantId),
    listAssignments(user.tenantId, { statuses: ['abierta', 'vencida', 'error'], limit: 100 }),
    listAssignments(user.tenantId, { statuses: ['decidida', 'cerrada'], limit: 20 }),
    getStructure(user.tenantId),
    listClients(user.tenantId),
    isInboxOwner(user)
  ]);
  const sources = approvalSources();
  const srcLabel = (k: string) => sources.find((s) => s.key === k)?.label ?? k;
  const people = structure.members.map((m) => ({ id: m.id, name: m.username }));
  const delegable = sources.filter((s) => s.delegable).map((s) => ({ key: s.key, label: s.label, allowDo: s.classes.every((c) => ['leer', 'preparar', 'interno'].includes(c)) }));
  const clientOpts = clients.map((c) => ({ id: c.id, name: c.name }));
  const scopeLabel = (scope: string) => (scope === '*' ? 'Todo' : scope.startsWith('cliente:') ? `Cliente: ${clientOpts.find((c) => `cliente:${c.id}` === scope)?.name ?? 'desconocido'}` : `Herramienta: ${scope.slice(12)}`);

  return (
    <div className="space-y-5">
      <div className={`rounded-xl border p-4 text-sm ${sw.on ? 'bg-card' : 'border-dashed bg-muted/40'}`}>
        {sw.on ? (
          <p>
            <Badge tone="success">Encendido</Badge> Lo que una regla delega le llega a esa persona por Telegram con un plazo; si no decide, pasa lo que diga la regla.
            Las acciones que envían, gastan, publican o borran <b>nunca</b> se delegan: te llegan siempre a ti.
          </p>
        ) : (
          <p>
            <Badge tone="neutral">Apagado</Badge> Ahora todo te llega a ti, como siempre. Puedes preparar las reglas aquí; empiezan a funcionar al encender «Agencia: aprobadores delegados» en{' '}
            <Link className="underline" href="/dashboard/operaciones/automatizaciones">
              Sistema → Automatizaciones
            </Link>
            .
          </p>
        )}
      </div>

      <Section title="Reglas" description="Quién aprueba cada tipo de propuesta antes que tú. La regla más concreta gana: herramienta, después cliente, después «Todo».">
        <div className="space-y-4 p-5">
          {policies.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin reglas: todo te llega a ti. Crea la primera abajo.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {policies.map((p) => {
                const stages = parseStages(p.stages);
                return (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                    <div>
                      <p className="font-medium">
                        {srcLabel(p.sourceKey)} · {scopeLabel(p.scopeKey)} {!p.enabled && <Badge tone="neutral">Pausada</Badge>}
                      </p>
                      <p className="text-muted-foreground">
                        {stages.map((s) => `${s.name} (${s.hours} h)`).join(' → ')} → tú · Si nadie decide: {DEFAULT_LABEL[p.defaultAction as DefaultAction]}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <PolicyForm
                        mode="edit"
                        sources={delegable}
                        people={people}
                        clients={clientOpts}
                        initial={{ id: p.id, sourceKey: p.sourceKey, scopeKey: p.scopeKey, stages: stages.map((s) => ({ key: s.key, hours: s.hours })), defaultAction: p.defaultAction as DefaultAction, enabled: p.enabled }}
                      />
                      <DeletePolicyButton id={p.id} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {delegable.length ? <PolicyForm mode="new" sources={delegable} people={people} clients={clientOpts} /> : <p className="text-sm text-muted-foreground">No hay colas que se puedan delegar.</p>}
          {!owner && <p className="text-xs text-muted-foreground">Las reglas de colas que pueden enviar, gastar, publicar o borrar solo las cambia quien lleva las operaciones.</p>}
        </div>
      </Section>

      <Section title="Esperando decisión" description="Lo delegado ahora mismo. Tú también puedes decidir cualquiera.">
        {open.length === 0 ? (
          <EmptyState className="m-5" icon={Vote} title="Nada esperando" description={sw.on ? 'Cuando una regla delegue una propuesta, aparecerá aquí con su plazo.' : 'Con el interruptor apagado no se delega nada.'} />
        ) : (
          <ul className="divide-y">
            {open.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{a.title}</p>
                  <p className="text-muted-foreground">
                    {srcLabel(a.sourceKey)} · {a.assigneeType === 'dueno' ? 'te ha llegado a ti' : `la tiene ${a.assigneeName}`} · plazo {fmt(a.dueAt)}
                    {a.status === 'error' && a.note ? ` · ${a.note.split('\n').at(-1)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={STATUS[a.status]?.tone ?? 'neutral'}>{STATUS[a.status]?.label ?? a.status}</Badge>
                  {a.status !== 'error' && <AssignmentButtons id={a.id} canPass={a.assigneeType === 'persona'} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Últimas decididas">
        {recent.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">Todavía no hay decisiones delegadas.</p>
        ) : (
          <ul className="divide-y">
            {recent.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  {a.title} <span className="text-muted-foreground">· {a.decision === 'aprobar' ? 'aprobada' : a.decision === 'rechazar' ? 'rechazada' : 'cerrada'} por {a.decidedByName ?? '—'} · {fmt(a.closedAt)}</span>
                </span>
                <Badge tone={STATUS[a.status]?.tone ?? 'neutral'}>{STATUS[a.status]?.label ?? a.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
