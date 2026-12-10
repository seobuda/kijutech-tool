import Link from 'next/link';
import { ArrowLeft, Target } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/permissions';
import { Badge, EmptyState, Section, StatCard } from '@/components/ui/page';
import { goalMetrics } from '@/lib/core/capabilities';
import { getGoal, goalCosts, goalSeries, goalSpendSince, goalSwitch, goalTurns, globalGoalSpend, listGoals, listPrograms, successOf } from '@/lib/agentes/goals/store';
import { goalCards } from '@/lib/agentes/goals/board';
import { CARD_STATUS_LABEL, GOAL_STATUS_LABEL, GOAL_TEMPLATES, periodStartDate, type Period } from '@/lib/agentes/goals/rules';
import { userIsOwner } from '@/lib/agentes/goals/owner';
import { projectsWithOwnFlag } from '@/lib/projects/own';
import { CardActions, EditGoalForm, GoalActions, NewGoalForm, NewProgramForm, OwnProjectToggle, ProgramActions } from './goals-client';

export const dynamic = 'force-dynamic';

const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d) : '—');
const fmtDay = (d: Date | null) => (d ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short' }).format(d) : '');
const usd = (n: number | string | null | undefined) => `${Number(n ?? 0).toFixed(2)} $`;
const TONE: Record<string, 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand'> = {
  propuesto: 'info',
  activo: 'success',
  esperando: 'neutral',
  pausado: 'warning',
  bloqueado: 'danger',
  logrado: 'success',
  fallido: 'danger',
  cancelado: 'neutral',
  sin_presupuesto: 'warning'
};
const COLUMNS: { title: string; statuses: string[] }[] = [
  { title: 'Pendiente', statuses: ['pendiente'] },
  { title: 'En curso', statuses: ['en_curso', 'revision'] },
  { title: 'Bloqueada o triaje', statuses: ['bloqueada', 'triaje'] },
  { title: 'Hecha', statuses: ['hecha', 'cancelada'] }
];

// Equipo → Agentes de IA → Objetivos (agencia autónoma, fase 4; docs/DISENO-AGENCIA-AUTONOMA.md §4 y «Auditoría»):
// objetivos con su juez y sus topes por periodo, órdenes permanentes («objetivo del periodo»), tablero de tarjetas,
// serie de la métrica y coste. Solo sobre proyectos PROPIOS mientras dure la fase (M12). Admin para verlo; activar y
// marcar un proyecto como propio, solo quien lleva las operaciones.
export default async function ObjetivosPage({ searchParams }: { searchParams: Promise<{ g?: string }> }) {
  const user = await requirePagePermission('admin');
  const { g } = await searchParams;
  const now = new Date();
  const [sw, goals, programs, projectRows, costs, global, isOwner] = await Promise.all([
    goalSwitch(user.tenantId),
    listGoals(user.tenantId),
    listPrograms(user.tenantId),
    projectsWithOwnFlag(user.tenantId),
    goalCosts(user.tenantId, now),
    globalGoalSpend(user.tenantId, now),
    userIsOwner(user)
  ]);
  const own = projectRows.filter((p) => p.isOwn);
  const metrics = goalMetrics();
  const templates = Object.values(GOAL_TEMPLATES).map((t) => ({ key: t.key, label: t.label, description: t.description }));
  const ownOptions = own.map((p) => ({ id: p.id, name: p.name }));

  const detail = g && /^[0-9a-f-]{36}$/i.test(g) ? await getGoal(user.tenantId, g) : null;
  if (detail) {
    const [turns, series, cards, spend] = await Promise.all([goalTurns(user.tenantId, detail.id), goalSeries(user.tenantId, detail.id), goalCards(user.tenantId, detail.id), goalSpendSince(detail.id, periodStartDate(now, detail.period as Period))]);
    const s = successOf(detail);
    const proj = goals.find((x) => x.id === detail.id);
    return (
      <div className="space-y-5">
        <Link href="/dashboard/agentes/objetivos" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Volver a Objetivos
        </Link>
        <Section
          title={detail.title}
          description={`${proj?.projectName ?? 'Sin proyecto'}${detail.template ? ` · ${GOAL_TEMPLATES[detail.template]?.label ?? detail.template}` : ''}`}
          actions={
            <div className="flex flex-wrap items-start gap-2">
              {['propuesto', 'pausado', 'bloqueado', 'sin_presupuesto'].includes(detail.status) && (
                <EditGoalForm id={detail.id} initial={{ title: detail.title, objective: detail.objective, periodMaxTurns: detail.periodMaxTurns, periodMaxUsd: Number(detail.periodMaxUsd), maxTurns: detail.maxTurns, maxUsd: Number(detail.maxUsd) }} />
              )}
              <GoalActions id={detail.id} status={detail.status} isOwner={isOwner} />
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              <Badge tone={TONE[detail.status] ?? 'neutral'}>{GOAL_STATUS_LABEL[detail.status] ?? detail.status}</Badge> {detail.lastReason ?? ''}
            </p>
            {detail.objective && <p className="whitespace-pre-wrap text-muted-foreground">{detail.objective}</p>}
            <p className="text-muted-foreground">
              Criterio: {s.metric ? `${metrics.find((m) => m.key === s.metric!.key)?.label ?? s.metric.key} ${s.metric.op} ${s.metric.target}` : 'sin métrica (decide el juez con el tablero)'}
              {s.deadline ? ` · fecha límite ${s.deadline}` : ''}
              {detail.wakeAt && detail.status === 'esperando' ? ` · se despierta el ${fmt(detail.wakeAt)}${detail.wakeReason ? ` (${detail.wakeReason})` : ''}` : ''}
              {detail.nextRunAt && ['activo', 'esperando'].includes(detail.status) ? ` · siguiente turno no antes del ${fmt(detail.nextRunAt)}` : ''}
            </p>
            <div className="grid gap-3 sm:grid-cols-4">
              <StatCard label="Turnos (total)" value={`${detail.turnsUsed} / ${detail.maxTurns}`} />
              <StatCard label="Gasto (total)" value={`${usd(detail.spentUsd)} / ${usd(detail.maxUsd)}`} />
              <StatCard label={`Turnos este ${detail.period === 'dia' ? 'día' : detail.period}`} value={`${spend.turns} / ${detail.periodMaxTurns}`} />
              <StatCard label={`Gasto este ${detail.period === 'dia' ? 'día' : detail.period}`} value={`${usd(spend.usd)} / ${usd(detail.periodMaxUsd)}`} />
            </div>
          </div>
        </Section>

        <Section title="Tablero" description="Cada tarjeta es un paso. Las de persona se crean como tarea en ClickUp; las de la web solo corren en proyectos propios.">
          {cards.length === 0 ? (
            <EmptyState icon={Target} title="Sin tarjetas todavía" description="El plan se crea en el primer turno (si el objetivo tiene plantilla). Actívalo y enciende el interruptor." />
          ) : (
            <div className="grid gap-3 lg:grid-cols-4">
              {COLUMNS.map((col) => {
                const items = cards.filter((c) => col.statuses.includes(c.status));
                return (
                  <div key={col.title} className="space-y-2">
                    <h3 className="text-sm font-medium">
                      {col.title} <span className="text-muted-foreground">({items.length})</span>
                    </h3>
                    {items.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Nada.</p>
                    ) : (
                      <ul className="space-y-2">
                        {items.map((c) => (
                          <li key={c.id} className="rounded-lg border p-3 text-xs">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="font-medium">{c.title}</span>
                              <Badge tone={c.assigneeType === 'persona' ? 'info' : 'neutral'}>{c.assigneeType === 'persona' ? 'Persona' : 'Agente'}</Badge>
                              {c.status !== 'pendiente' && <Badge tone="neutral">{CARD_STATUS_LABEL[c.status] ?? c.status}</Badge>}
                            </div>
                            {c.scheduledFor && c.status === 'pendiente' && <p className="mt-1 text-muted-foreground">Programada: {fmtDay(c.scheduledFor)}</p>}
                            {c.blockDetail && ['bloqueada', 'triaje'].includes(c.status) && <p className="mt-1 text-destructive">{c.blockDetail}</p>}
                            {c.output && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-muted-foreground">{c.output.slice(0, 400)}</p>}
                            {c.refUrl && (
                              <a className="mt-1 inline-block underline" href={c.refUrl} target="_blank" rel="noreferrer">
                                Abrir
                              </a>
                            )}
                            {Number(c.costUsd) > 0 && <p className="mt-1 text-muted-foreground">{usd(c.costUsd)}</p>}
                            <CardActions id={c.id} status={c.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Section>

        <Section title="Serie de la métrica" description="Un punto por medición (con la fecha del dato, no la del turno).">
          {series.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no hay mediciones.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1">Turno</th>
                  <th>Dato del</th>
                  <th>Valor</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {series.map((m) => (
                  <tr key={m.id} className="border-t">
                    <td className="py-1">{m.turnN}</td>
                    <td>{m.asOf ?? '—'}</td>
                    <td className="tabular-nums">{m.value ?? '—'}</td>
                    <td className="text-muted-foreground">{m.detail ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title="Turnos" description="Qué hizo cada turno, cuánto costó y qué dijo el juez.">
          {turns.length === 0 ? (
            <p className="text-sm text-muted-foreground">Ningún turno todavía.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {turns.map((t) => (
                <li key={t.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">Turno {t.n}</span>
                    <Badge tone={t.verdict === 'hecho' ? 'success' : t.verdict === 'bloqueado' ? 'danger' : 'neutral'}>{t.verdict}</Badge>
                    <span className="text-muted-foreground">
                      {fmt(t.createdAt)} · {usd(Number(t.costUsd) + Number(t.judgeCostUsd))}
                    </span>
                  </div>
                  {t.judgeReason && <p className="mt-1 text-muted-foreground">{t.judgeReason}</p>}
                  {Array.isArray(t.steps) && t.steps.length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">
                      {(t.steps as { card?: string; status?: string }[]).map((st, i) => (
                        <li key={i}>
                          {st.card ?? 'Paso'}: {st.status ?? ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className={`rounded-xl border p-4 text-sm ${sw.on ? 'bg-card' : 'border-dashed bg-muted/40'}`}>
        {sw.on ? (
          <p>
            <Badge tone="success">Encendido</Badge> Un turno por objetivo cada {sw.turnEveryMin} min como mucho. Topes globales: {usd(sw.globalDailyUsd)} al día ({usd(global.dayUsd)} gastados) y {usd(sw.globalMonthlyUsd)} al mes ({usd(global.monthUsd)} gastados).
          </p>
        ) : (
          <p>
            <Badge tone="neutral">Apagado</Badge> No corre ningún turno ni se crea ningún objetivo del periodo: todo sigue igual. Puedes preparar objetivos y órdenes aquí; empiezan al encender «Agencia: objetivos de los agentes» en{' '}
            <Link className="underline" href="/dashboard/operaciones/automatizaciones">
              Sistema → Automatizaciones
            </Link>
            .
          </p>
        )}
      </div>

      <Section title="Proyectos propios" description="Los agentes solo trabajan sobre la web de un proyecto marcado como propio (de la agencia). Lo marca quien lleva las operaciones.">
        {projectRows.length === 0 ? (
          <EmptyState icon={Target} title="No hay proyectos" description="Crea primero el proyecto de la web propia en Proyectos." action={<Link className="underline text-sm" href="/dashboard/projects">Ir a Proyectos</Link>} />
        ) : (
          <ul className="divide-y text-sm">
            {projectRows.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {p.name} {p.domain && <span className="text-muted-foreground">· {p.domain}</span>} {p.isOwn && <Badge tone="brand">Propio</Badge>}
                </span>
                {isOwner && <OwnProjectToggle id={p.id} own={p.isOwn} />}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Objetivos" description="Un objetivo tiene criterio de éxito, topes de turnos y de gasto (de por vida y por periodo) y un juez que decide si se cumplió." actions={<NewGoalForm projects={ownOptions} metrics={metrics} templates={templates} defaults={{ periodMaxTurns: sw.maxTurns, periodMaxUsd: sw.goalUsd }} />}>
        {goals.length === 0 ? (
          <EmptyState icon={Target} title="Sin objetivos" description={own.length ? 'Crea el primero con «Nuevo objetivo», por ejemplo «Posicionar una web propia».' : 'Primero marca un proyecto como propio (arriba); después crea el objetivo.'} />
        ) : (
          <ul className="space-y-2">
            {goals.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <div className="min-w-0">
                  <Link href={`/dashboard/agentes/objetivos?g=${x.id}`} className="font-medium hover:underline">
                    {x.title}
                  </Link>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-muted-foreground">
                    <Badge tone={TONE[x.status] ?? 'neutral'}>{GOAL_STATUS_LABEL[x.status] ?? x.status}</Badge>
                    <span>{x.projectName ?? 'Sin proyecto'}</span>
                    <span>
                      · {x.turnsUsed}/{x.maxTurns} turnos · {usd(x.spentUsd)}/{usd(x.maxUsd)}
                    </span>
                    {x.status === 'esperando' && x.wakeAt && <span>· se despierta el {fmt(x.wakeAt)}</span>}
                  </div>
                </div>
                <GoalActions id={x.id} status={x.status} isOwner={isOwner} compact />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Órdenes permanentes" description="Cada orden activa crea su «objetivo del periodo» (semana o mes) ya activo; el del periodo anterior que siga abierto se cierra como fallido." actions={<NewProgramForm projects={ownOptions} metrics={metrics} templates={templates} />}>
        {programs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ninguna orden. Úsalas para lo que se repite, por ejemplo «4 artículos al mes en la web propia».</p>
        ) : (
          <ul className="divide-y text-sm">
            {programs.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {p.title} <span className="text-muted-foreground">· {p.projectName ?? 'Sin proyecto'} · cada {p.period}</span> <Badge tone={p.status === 'activo' ? 'success' : 'neutral'}>{p.status}</Badge>
                </span>
                <ProgramActions id={p.id} status={p.status} isOwner={isOwner} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Coste" description="Este mes, por cliente; y coste por objetivo logrado.">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Objetivos logrados" value={costs.perResult.achieved} />
          <StatCard label="Gasto de los logrados" value={usd(costs.perResult.usd)} />
          <StatCard label="Coste por resultado" value={costs.perResult.perResultUsd === null ? '—' : usd(costs.perResult.perResultUsd)} />
        </div>
        {costs.byClient.length > 0 && (
          <ul className="mt-3 text-sm">
            {costs.byClient.map((c) => (
              <li key={c.clientName}>
                {c.clientName}: {usd(c.usd)}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
