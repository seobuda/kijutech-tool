import Link from 'next/link';
import { GraduationCap } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/permissions';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import { learnSwitch, correctionsByIds, recentCorrections } from '@/lib/agentes/learning/corrections';
import { listSkills, SKILL_STATUS_LABEL, type SkillStatus } from '@/lib/agentes/learning/skills';
import { consolidationDiary, listMemories } from '@/lib/agentes/learning/memory';
import { riskFlags } from '@/lib/agentes/learning/rules';
import { MemoryCard, NewMemoryForm, NewSkillForm, SearchConversations, SkillCard, type MemoryView, type SkillView } from './learning-client';

export const dynamic = 'force-dynamic';

const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d) : '—');
const OUTCOME: Record<string, string> = { corregido: 'Corregida', rechazado: 'Rechazada', revertido: 'Deshecha', verificacion_fallida: 'Comprobación fallida' };
const GROUPS: { title: string; statuses: SkillStatus[]; empty: string }[] = [
  { title: 'Propuestas', statuses: ['propuesta'], empty: 'Cuando corrijas lo mismo dos veces, aquí aparecerá la regla propuesta.' },
  { title: 'Activas', statuses: ['activa'], empty: 'Ninguna regla ni procedimiento activo todavía. Aprueba una propuesta o crea una.' },
  { title: 'Obsoletas y archivadas', statuses: ['obsoleta', 'archivada'], empty: 'Nada archivado.' },
  { title: 'Rechazadas', statuses: ['rechazada'], empty: 'Nada rechazado.' }
];

// Equipo → Agentes de IA → Aprendizaje (agencia autónoma, fase 3): reglas y procedimientos versionados que salen de las
// correcciones de Enric, memoria de la agencia con su procedencia, buscador de conversaciones y diario de la
// consolidación. Nada se activa sin una persona y nada se borra.
export default async function AprendizajePage() {
  const user = await requirePagePermission('admin');
  const [sw, skills, memories, corrections, diary] = await Promise.all([learnSwitch(user.tenantId), listSkills(user.tenantId), listMemories(user.tenantId), recentCorrections(user.tenantId, 20), consolidationDiary(user.tenantId, 20)]);
  const proposals = skills.filter((s) => s.status === 'propuesta');
  const evidence = await correctionsByIds(user.tenantId, proposals.flatMap((s) => (Array.isArray(s.evidence) ? (s.evidence as string[]) : [])).slice(0, 200));
  const evById = new Map(evidence.map((c) => [c.id, c]));

  const toView = (s: (typeof skills)[number]): SkillView => ({
    id: s.id,
    kind: s.kind as SkillView['kind'],
    title: s.title,
    body: s.body,
    scopeType: s.scopeType as SkillView['scopeType'],
    scopeValue: s.scopeValue,
    status: s.status as SkillStatus,
    statusLabel: SKILL_STATUS_LABEL[s.status as SkillStatus] ?? s.status,
    locked: s.locked,
    version: s.version,
    sourceType: s.sourceType,
    derivedExternal: s.derivedExternal,
    risks: riskFlags(`${s.title} ${s.body}`),
    timesUsed: s.timesUsed,
    lastUsed: fmt(s.lastUsedAt),
    proposedBy: s.proposedBy,
    related: (Array.isArray(s.related) ? (s.related as { title?: string }[]) : []).map((r) => r.title ?? '').filter(Boolean),
    evidence:
      s.status === 'propuesta'
        ? (Array.isArray(s.evidence) ? (s.evidence as string[]) : [])
            .map((id) => evById.get(id))
            .filter((c): c is NonNullable<typeof c> => Boolean(c))
            .map((c) => `${OUTCOME[c.outcome] ?? c.outcome} por ${c.byName || '—'} (${fmt(c.createdAt)})${c.note ? `: «${c.note.slice(0, 200)}»` : ''}${c.external ? ' · venía de contenido de fuera' : ''}`)
        : []
  });
  const memView = (m: (typeof memories)[number]): MemoryView => ({
    id: m.id,
    text: m.text,
    scopeType: m.scopeType as MemoryView['scopeType'],
    scopeValue: m.scopeValue,
    status: m.status as MemoryView['status'],
    provenance: m.provenance,
    trust: m.trust as MemoryView['trust'],
    sourceRef: m.sourceRef,
    createdBy: m.createdBy,
    version: m.version,
    risks: riskFlags(m.text),
    updated: fmt(m.updatedAt)
  });

  return (
    <div className="space-y-5">
      <div className={`rounded-xl border p-4 text-sm ${sw.on ? 'bg-card' : 'border-dashed bg-muted/40'}`}>
        {sw.on ? (
          <p>
            <Badge tone="success">Encendido</Badge> Se guardan tus rechazos y correcciones; con {sw.minCluster} parecidos se propone una regla. Los agentes usan solo lo que está <b>activo</b>, y solo una persona activa algo.
            {sw.consolidate ? ' La consolidación nocturna de la memoria está encendida.' : ''}
          </p>
        ) : (
          <p>
            <Badge tone="neutral">Apagado</Badge> Los agentes trabajan como siempre: no se guarda ninguna corrección ni se añade nada a sus instrucciones. Puedes preparar reglas y recuerdos aquí; se usan al encender «Agencia: los agentes aprenden» en{' '}
            <Link className="underline" href="/dashboard/operaciones/automatizaciones">
              Sistema → Automatizaciones
            </Link>
            .
          </p>
        )}
      </div>

      <Section title="Reglas y procedimientos" description="Reglas: frases cortas que el agente sigue siempre. Procedimientos: cómo se hace algo, se le dan cuando la petición se parece (máx. 3)." actions={<NewSkillForm />}>
        <div className="space-y-5 p-5">
          {GROUPS.map((g) => {
            const items = skills.filter((s) => g.statuses.includes(s.status as SkillStatus));
            return (
              <div key={g.title} className="space-y-2">
                <h3 className="text-sm font-medium">
                  {g.title} <span className="text-muted-foreground">({items.length})</span>
                </h3>
                {items.length === 0 ? (
                  g.statuses.includes('propuesta') ? (
                    <EmptyState icon={GraduationCap} title="Sin propuestas" description={g.empty} />
                  ) : (
                    <p className="text-sm text-muted-foreground">{g.empty}</p>
                  )
                ) : (
                  <ul className="space-y-2">
                    {items.map((s) => (
                      <li key={s.id}>
                        <SkillCard s={toView(s)} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Memoria de la agencia" description="Preferencias y formas de trabajar que los agentes tienen en cuenta. Los datos de un cliente van en su ficha, no aquí." actions={<NewMemoryForm />}>
        <div className="space-y-5 p-5">
          {(['propuesto', 'activo', 'retirado'] as const).map((st) => {
            const items = memories.filter((m) => m.status === st);
            return (
              <div key={st} className="space-y-2">
                <h3 className="text-sm font-medium">
                  {st === 'propuesto' ? 'Propuestos' : st === 'activo' ? 'Activos' : 'Retirados'} <span className="text-muted-foreground">({items.length})</span>
                </h3>
                {items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{st === 'propuesto' ? 'Nada por revisar. Los agentes proponen recuerdos con «recordar» y la consolidación nocturna (si está encendida).' : st === 'activo' ? 'Ningún recuerdo activo. Crea uno o aprueba una propuesta.' : 'Nada retirado.'}</p>
                ) : (
                  <ul className="space-y-2">
                    {items.map((m) => (
                      <li key={m.id}>
                        <MemoryCard m={memView(m)} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Buscar en conversaciones" description="Lo hablado con los agentes (los mensajes se guardan los meses de la limpieza). Cada resultado lleva su fecha y su canal.">
        <div className="p-5">
          <SearchConversations />
        </div>
      </Section>

      <Section title="Últimas correcciones" description="Lo que has rechazado, corregido o deshecho de los agentes. Con su motivo, si lo diste.">
        {corrections.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">{sw.on ? 'Todavía ninguna. Al descartar una propuesta del agente, el bot te preguntará el motivo (opcional).' : 'Con el interruptor apagado no se guardan correcciones.'}</p>
        ) : (
          <ul className="divide-y">
            {corrections.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 text-sm">
                <span className="min-w-0">
                  {OUTCOME[c.outcome] ?? c.outcome} · {c.agentKey ?? '—'} · {c.tool ?? '—'}
                  {c.note ? <span className="text-muted-foreground"> · «{c.note.slice(0, 160)}»</span> : null}
                </span>
                <span className="flex items-center gap-2 text-muted-foreground">
                  {c.external && <Badge tone="warning">De fuera</Badge>}
                  {c.skillId && <Badge tone="info">En una regla</Badge>}
                  {fmt(c.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Diario de la consolidación" description="Lo que propuso el proceso nocturno, por fecha.">
        {diary.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">{sw.consolidate ? 'La consolidación todavía no ha propuesto nada.' : 'La consolidación nocturna está apagada (campo «Consolidar de noche» del interruptor).'}</p>
        ) : (
          <ul className="divide-y">
            {diary.map((d) => (
              <li key={d.id} className="px-5 py-2 text-sm">
                <span className="text-muted-foreground">{fmt(d.createdAt)} · v{d.version} · {d.reason ?? ''} · </span>
                {d.text.slice(0, 300)}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
