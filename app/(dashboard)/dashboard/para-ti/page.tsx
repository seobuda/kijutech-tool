import Link from 'next/link';
import { ArrowRight, Bot, CheckCircle2, History, Inbox, Lock, Timer } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/permissions';
import { AutoRefresh } from '@/components/ui/auto-refresh';
import { Badge, EmptyState, PageContainer, PageHeader, Section } from '@/components/ui/page';
import { cn } from '@/lib/utils';
import { decisionKey, filterEntries, getParaTi, getParaTiDecisions, KIND_ORDER, KINDS, type DeptKey, type KindKey, type ParaTiEntry } from '@/lib/inicio/para-ti';
import { waitLabel } from '@/lib/operaciones/inbox';
import { isInboxOwner } from '@/lib/operaciones/inbox-owner';
import { BandejaList } from '../operaciones/bandeja/bandeja-list';
import { toBandejaItems } from '../operaciones/bandeja/items';
import { QuestionCard } from '../agentes/equipo/equipo-view';
import { toQuestionRow } from '../agentes/equipo/rows';
import { EmailDecisionCard, MessageDecisionCard, ToolDecisionCard } from './decision-cards';
import { FlashScope } from '@/components/ui/flash';
import { CARD_REASONS } from '@/lib/core/capabilities';
import { CARD_SECTION_LIMIT, cardHistory, decidesTooFast, recentAutoActions, type CardEntry } from '@/lib/operaciones/cards';
import { cardsForUser, familiesOf, getPilots, pendingVerifications, sweepVerifications } from '@/lib/operaciones/cabina';
import { VerificationItem, type VerificationView } from './verification-card';
import { cardHash } from '@/lib/operaciones/cabina-check';
import { ActionCardItem, type CardView } from './action-card';

const EVENT_LABEL: Record<string, string> = { aplicada: 'Aplicada', hecha_humano: 'A mano', descartada: 'Descartada', deshecha: 'Deshecha' };

/** Tipo de Para ti de cada fuente con tarjeta (para el filtro por tipo). */
const CARD_KIND: Record<string, KindKey> = { 'ads.task': 'adsTareas', 'seo.plan': 'seo' };

export const dynamic = 'force-dynamic';

// Para ti (fase 2 de la reorganización UX, 21 nov 2026): la bandeja única de administración. Todo lo que espera una
// decisión, de los 7 sitios donde estaba repartido, en una lista: lo urgente primero y, dentro, lo que más espera.
// Filtros por departamento y por tipo (?area= y ?tipo=). Se decide aquí mismo (23 nov 2026): revisiones y bloqueos (con
// los botones de Mi bandeja), correos (la respuesta que propone el agente) y propuestas de los agentes, que solo decide
// quien lleva las operaciones (el resto de administradores los ve para estar al tanto), y las dudas del equipo, que
// decide cualquier administrador. Lo demás enlaza a su elemento concreto.
// Tarjeta de Acción (F1, 13 dic 2026; D3 aprobada por Enric): Para ti es la bandeja. Arriba «Crítico hoy» (tarjetas
// críticas y lo urgente), después «Un clic» (tarjetas: problema, impacto, lo que hará Aplicar, Ya lo hice, Descartar con
// motivo y «Ver por qué» plegado), lo que se decide aquí con sus propios botones, «Lo demás», y plegados «Hecho por la IA»
// e «Historial». Las propuestas con tarjeta (tareas de Ads, plan SEO) dejan de salir como filas.
export default async function ParaTiPage({ searchParams }: { searchParams: Promise<{ area?: string; tipo?: string; todas?: string }> }) {
  const user = await requirePagePermission('admin');
  const sp = await searchParams;
  // Cabina del piloto (M1, 13 dic 2026): si quien mira también pilota una familia, puede tocarle una tarjeta trampa.
  const pilots = await getPilots(user.tenantId);
  await sweepVerifications(user.tenantId).catch((e) => console.error('[para-ti] barrido:', e instanceof Error ? e.message : e));
  const [data, owner, allCards, history, autoActions, tooFast, verifs] = await Promise.all([
    getParaTi(user.tenantId),
    isInboxOwner(user),
    cardsForUser(user.tenantId, user.id, null, familiesOf(pilots, user.id)),
    cardHistory(user.tenantId),
    recentAutoActions(user.tenantId),
    decidesTooFast(user.tenantId, user.id),
    pendingVerifications(user.tenantId, null, 20)
  ]);
  const verifViews: VerificationView[] = verifs.map((v) => ({
    id: v.id,
    title: v.title,
    clientName: v.clientName,
    href: v.href,
    checklist: v.checklist ?? [],
    due: v.dueAt.toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }),
    late: v.dueAt.getTime() < Date.now()
  }));
  const decisions = await getParaTiDecisions(user.tenantId, data.emails);
  const dept = data.depts.some((d) => d.key === sp.area) ? (sp.area as DeptKey) : null;
  const kind = sp.tipo && sp.tipo in KINDS ? (sp.tipo as KindKey) : null;

  // Las filas que ahora son tarjetas: cada propuesta de tarea de Ads y el resumen por proyecto del plan SEO.
  const covered = new Set<string>();
  for (const c of allCards) {
    if (c.sourceKey === 'ads.task') covered.add(`adst-${c.itemId}`);
    // href del plan: /dashboard/projects/<id>/plan → la fila resumen «p-<id>».
    const pid = c.sourceKey === 'seo.plan' ? /^\/dashboard\/projects\/([^/]+)\/plan$/.exec(c.card.href ?? '')?.[1] : null;
    if (pid) covered.add(`p-${pid}`);
  }
  const entries = data.entries.filter((e) => !covered.has(e.key));
  const cardsIn = (d: DeptKey | null, k: KindKey | null) => allCards.filter((c) => (!d || c.dept === d) && (!k || CARD_KIND[c.sourceKey] === k));
  const cards = cardsIn(dept, kind);
  const showAll = sp.todas === '1';
  const visibleCards = showAll ? cards : cards.slice(0, CARD_SECTION_LIMIT);
  const hiddenCards = cards.length - visibleCards.length;
  const ownerOf = new Map<string, string>();
  for (const e of data.entries) if (e.delegated) ownerOf.set(e.key, e.delegated.to);
  const toView = (c: CardEntry, i: number, list: CardEntry[]): CardView => ({
    sameContext: i > 0 && Boolean(c.card.context) && list[i - 1].card.context === c.card.context,
    key: c.key,
    sourceKey: c.sourceKey,
    itemId: c.itemId,
    level: c.level,
    canMarkDone: c.canMarkDone,
    wait: waitLabel(c.since),
    delegatedTo: c.sourceKey === 'ads.task' ? (ownerOf.get(`adst-${c.itemId}`) ?? null) : null,
    card: c.card,
    seen: cardHash(c.card)
  });
  const criticalCards = visibleCards.filter((c) => c.card.severity === 'critico');
  // «Un clic» solo lleva lo que es de un clic (N0/N1); lo que pide criterio (N2) o es solo aviso (N3) va en su propia sección.
  const oneClickCards = visibleCards.filter((c) => c.card.severity !== 'critico' && (c.level === 'N0' || c.level === 'N1'));
  const judgeCards = visibleCards.filter((c) => c.card.severity !== 'critico' && c.level !== 'N0' && c.level !== 'N1');

  const inDept = filterEntries(entries, { dept });
  const shown = filterEntries(inDept, { kind });
  // Lo que se decide aquí mismo, respetando los filtros. Revisiones, bloqueos, correos y propuestas de los agentes, solo el
  // dueño; el resto de administradores los ve en la lista, sin botones. Las dudas del equipo, cualquier administrador.
  const shownKeys = new Set(shown.map((e) => e.key));
  const decideHere = owner ? shown.filter((e) => e.kind === 'revisiones' || e.kind === 'bloqueos') : [];
  const inboxKeys = new Set(decideHere.map((e) => e.key));
  const bandeja = toBandejaItems(data.inbox.filter((i) => inboxKeys.has(i.kind === 'blocker' ? `b-${i.blocker.id}` : `r-${i.req.id}`)));
  const emailCards = owner ? decisions.emails.filter((d) => shownKeys.has(d.key)) : [];
  const toolCards = owner ? decisions.tools.filter((d) => shownKeys.has(d.key)) : [];
  const questionCards = decisions.questions.filter((q) => shownKeys.has(decisionKey.question(q.id)));
  // Correos a clientes por aprobar (cimientos, 23 nov 2026): cualquier administrador.
  const messageCards = decisions.messages.filter((m) => shownKeys.has(decisionKey.message(m.id)));
  const decideKeys = new Set([
    ...inboxKeys,
    ...emailCards.map((d) => d.key),
    ...toolCards.map((d) => d.key),
    ...questionCards.map((q) => decisionKey.question(q.id)),
    ...messageCards.map((m) => decisionKey.message(m.id))
  ]);
  const restAll = shown.filter((e) => !decideKeys.has(e.key));
  // Lo urgente que se resuelve en otra pantalla sube a «Crítico hoy», junto a las tarjetas críticas.
  const urgentRows = restAll.filter((e) => e.urgent);
  const rest = restAll.filter((e) => !e.urgent);
  const total = entries.length + allCards.length + verifViews.length;
  const ownerOnlyCount = owner ? 0 : shown.filter((e) => KINDS[e.kind].ownerOnly).length;

  const qs = (p: { area?: string | null; tipo?: string | null; todas?: boolean }) => {
    const q = new URLSearchParams();
    if (p.area) q.set('area', p.area);
    if (p.tipo) q.set('tipo', p.tipo);
    if (p.todas) q.set('todas', '1');
    const s = q.toString();
    return `/dashboard/para-ti${s ? `?${s}` : ''}`;
  };
  const countIn = (d: DeptKey | null) => filterEntries(entries, { dept: d }).length + cardsIn(d, null).length;
  const kindCounts = KIND_ORDER.map((k) => ({ k, n: inDept.filter((e) => e.kind === k).length + cardsIn(dept, k).length })).filter((x) => x.n > 0);
  const nothingShown = shown.length === 0 && cards.length === 0;

  return (
    <FlashScope>
    <PageContainer className="space-y-5">
      <PageHeader
        icon={Inbox}
        title={total ? `Para ti · ${total}` : 'Para ti'}
        actions={<AutoRefresh className="text-sm" />}
      />

      {tooFast && (
        <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-strong" role="status">
          <Timer className="mt-0.5 size-4 shrink-0" aria-hidden />
          Tus últimas decisiones han durado menos de 3 segundos. Abre «Ver por qué» antes de aplicar.
        </p>
      )}

      {/* Revisor (13 dic): lo pendiente de verificar no depende de los filtros ni de los estados vacíos de la bandeja. */}
      {verifViews.length > 0 && (
        <Section title={`Pendiente de verificar · ${verifViews.length}`} description="Lo que ha hecho la IA: compruébalo y califícalo.">
          <div className="-m-5 divide-y">
            {verifViews.map((v) => (
              <VerificationItem key={v.id} v={v} />
            ))}
          </div>
        </Section>
      )}

      {total === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="Nada espera tu decisión"
          description="Cuando el equipo, los agentes o el sistema necesiten algo de ti, aparecerá aquí y en tu Inicio. Los avisos siguen llegando también por Telegram."
          action={<Link href="/dashboard" className="text-sm text-brand underline-offset-2 hover:underline">Volver a Inicio</Link>}
        />
      ) : (
        <>
          <nav aria-label="Filtrar" className="space-y-2">
            <div className="flex flex-wrap gap-1.5" role="list" aria-label="Departamento">
              <FilterChip href={qs({ tipo: kind })} active={!dept} label="Todo" n={countIn(null)} />
              {data.depts.map((d) => (
                <FilterChip key={d.key} href={qs({ area: d.key, tipo: kind })} active={dept === d.key} label={d.label} n={countIn(d.key)} />
              ))}
            </div>
            {kindCounts.length > 1 && (
              <div className="flex flex-wrap gap-1.5" role="list" aria-label="Tipo">
                <FilterChip href={qs({ area: dept })} active={!kind} label="Todos los tipos" small />
                {kindCounts.map(({ k, n }) => (
                  <FilterChip key={k} href={qs({ area: dept, tipo: k })} active={kind === k} label={KINDS[k].label} n={n} small />
                ))}
              </div>
            )}
          </nav>

          {ownerOnlyCount > 0 && (
            <p className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
              {ownerOnlyCount} de estas cosas (revisiones, bloqueos, correos y propuestas de los agentes) las decide quien lleva las operaciones. Las ves
              para estar al tanto.
            </p>
          )}

          {nothingShown ? (
            <EmptyState
              icon={CheckCircle2}
              title="Nada en este filtro"
              description="Prueba con otro departamento o tipo."
              action={<Link href="/dashboard/para-ti" className="text-sm text-brand underline-offset-2 hover:underline">Quitar los filtros</Link>}
            />
          ) : (
            <>
              {(criticalCards.length > 0 || urgentRows.length > 0) && (
                <Section title={`Crítico hoy · ${criticalCards.length + urgentRows.length}`} description={criticalCards.length ? 'Nada sale a un cliente ni toca sus cuentas.' : undefined}>
                  {criticalCards.length > 0 && (
                    <ul className={cn("-mx-5 -mt-5 divide-y", urgentRows.length === 0 && "-mb-5")} data-testid="para-ti-criticas">
                      {criticalCards.map((c, i, list) => (
                        <li key={c.key}>
                          <ActionCardItem c={toView(c, i, list)} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {urgentRows.length > 0 && (
                    <ul className={cn('divide-y', criticalCards.length > 0 && 'border-t')} data-testid="para-ti-urgente">
                      {urgentRows.map((e) => (
                        <EntryRow key={e.key} e={e} owner={owner} />
                      ))}
                    </ul>
                  )}
                </Section>
              )}
              {oneClickCards.length > 0 && (
                <Section title={`Un clic · ${oneClickCards.length}`} description="Nada sale a un cliente ni toca sus cuentas.">
                  <ul className="-m-5 divide-y" data-testid="para-ti-tarjetas">
                    {oneClickCards.map((c, i, list) => (
                      <li key={c.key}>
                        <ActionCardItem c={toView(c, i, list)} />
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
              {judgeCards.length > 0 && (
                <Section title={`Decides tú · ${judgeCards.length}`}>
                  <ul className="-m-5 divide-y" data-testid="para-ti-criterio">
                    {judgeCards.map((c, i, list) => (
                      <li key={c.key}>
                        <ActionCardItem c={toView(c, i, list)} />
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
              {/* Fuera de las secciones (auditoría UX v2, N4): alcanzable aunque las visibles sean todas críticas o de criterio. */}
              {hiddenCards > 0 && (
                <p className="text-sm">
                  <Link href={qs({ area: dept, tipo: kind, todas: true })} className="text-brand underline-offset-2 hover:underline">
                    Ver {hiddenCards} tarjetas más
                  </Link>
                </p>
              )}
              {bandeja.length > 0 && (
                <Section title={`Revisiones y bloqueos · ${bandeja.length}`} description="Decide aquí mismo: aceptar, devolver o responder.">
                  <div className="p-4">
                    <BandejaList items={bandeja} />
                  </div>
                </Section>
              )}
              {questionCards.length > 0 && (
                <Section title={`Dudas del equipo · ${questionCards.length}`} description="Responde tú, envía la propuesta del jefe o díselo en persona. Le llega por Telegram.">
                  <ul className="space-y-3 p-4" data-testid="para-ti-dudas">
                    {questionCards.map((q) => (
                      <QuestionCard key={q.id} q={toQuestionRow(q)} />
                    ))}
                  </ul>
                </Section>
              )}
              {messageCards.length > 0 && (
                <Section title={`Correos a clientes por aprobar · ${messageCards.length}`} description="Lo ha preparado el equipo o un agente: no sale sin tu aprobación.">
                  <ul className="space-y-3 p-4" data-testid="para-ti-mensajes">
                    {messageCards.map((m) => (
                      <MessageDecisionCard key={m.id} c={{ id: m.id, clientName: m.clientName, kind: m.kind, subject: m.subject, body: m.body, author: m.author, to: m.to, wait: waitLabel(m.since) }} />
                    ))}
                  </ul>
                </Section>
              )}
              {emailCards.length > 0 && (
                <Section title={`Correos por responder · ${emailCards.length}`} description="La respuesta que propone el agente: envíala, corrígela o descártala.">
                  <div className="space-y-3 p-4" data-testid="para-ti-correos">
                    {emailCards.map((d) => (
                      <EmailDecisionCard
                        key={d.key}
                        c={{
                          actionId: d.email.actionId,
                          emailId: d.email.emailId ?? '',
                          subject: d.email.subject,
                          who: d.email.clientName ? `${d.email.clientName} · ${d.email.from}` : d.email.from,
                          top: d.email.top,
                          wait: waitLabel(d.email.since),
                          aiSummary: d.aiSummary,
                          excerpt: d.excerpt,
                          proposal: d.proposal
                        }}
                      />
                    ))}
                  </div>
                </Section>
              )}
              {toolCards.length > 0 && (
                <Section title={`Propuestas de los agentes · ${toolCards.length}`} description="Lo mismo que ✅ Hacerlo / ✖️ Descartar en Telegram.">
                  <ul className="space-y-3 p-4" data-testid="para-ti-agentes">
                    {toolCards.map((d) => (
                      <ToolDecisionCard key={d.key} c={{ id: d.id, summary: d.summary, agent: d.agent, requestedBy: d.requestedBy, wait: waitLabel(d.since) }} />
                    ))}
                  </ul>
                </Section>
              )}
              {rest.length > 0 && (
                <Section title={decideKeys.size || cards.length || urgentRows.length ? `Lo demás · ${rest.length}` : undefined}>
                  <ul className="divide-y" data-testid="para-ti-lista">
                    {rest.map((e) => (
                      <EntryRow key={e.key} e={e} owner={owner} />
                    ))}
                  </ul>
                </Section>
              )}
            </>
          )}
        </>
      )}

      {(autoActions.length > 0 || history.length > 0) && (
        <div className="space-y-2">
          {autoActions.length > 0 && (
            <details className="rounded-xl border bg-card" data-testid="para-ti-ia">
              <summary className="flex cursor-pointer items-center gap-2 px-5 py-3 text-sm font-medium">
                <Bot className="size-4 text-muted-foreground" aria-hidden />
                Hecho por la IA
                <span className="font-normal text-muted-foreground">últimos 7 días</span>
              </summary>
              <ul className="divide-y border-t">
                {autoActions.map((a) => (
                  <li key={a.id} className="flex items-start gap-3 px-5 py-2.5 text-sm">
                    <span className="min-w-0 flex-1">{a.summary}</span>
                    {a.reverted && <Badge tone="warning">Revertida</Badge>}
                    <span className="shrink-0 text-xs text-muted-foreground">hace {waitLabel(a.at)}</span>
                  </li>
                ))}
              </ul>
              <p className="border-t px-5 py-2.5 text-sm">
                <Link href="/dashboard/operaciones/agente" className="text-brand underline-offset-2 hover:underline">
                  Revisar en Propuestas del agente
                </Link>
              </p>
            </details>
          )}
          {history.length > 0 && (
            <details className="rounded-xl border bg-card" data-testid="para-ti-historial">
              <summary className="flex cursor-pointer items-center gap-2 px-5 py-3 text-sm font-medium">
                <History className="size-4 text-muted-foreground" aria-hidden />
                Historial
                <span className="font-normal text-muted-foreground">últimos 7 días</span>
              </summary>
              <ul className="divide-y border-t">
                {history.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-5 py-2.5 text-sm">
                    <Badge tone={h.event === 'aplicada' || h.event === 'hecha_humano' ? 'success' : 'neutral'}>{EVENT_LABEL[h.event] ?? h.event}</Badge>
                    <span className="min-w-0 flex-1">{h.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {[h.clientName, h.actorName, h.reason && h.reason in CARD_REASONS ? CARD_REASONS[h.reason as keyof typeof CARD_REASONS] : null, `hace ${waitLabel(h.at)}`].filter(Boolean).join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </PageContainer>
    </FlashScope>
  );
}

function FilterChip({ href, active, label, n, small }: { href: string; active: boolean; label: string; n?: number; small?: boolean }) {
  return (
    <Link
      role="listitem"
      href={href}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
        small ? 'h-7 text-xs' : 'h-8 text-sm',
        active ? 'border-brand/50 bg-brand-soft text-foreground' : 'bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
      )}
    >
      {label}
      {n !== undefined && <span className="tabular-nums text-muted-foreground">{n}</span>}
    </Link>
  );
}

function EntryRow({ e, owner }: { e: ParaTiEntry; owner: boolean }) {
  const meta = [e.clientName, e.detail].filter(Boolean).join(' · ');
  const body = (
    <>
      <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', e.urgent ? 'bg-destructive' : 'bg-transparent')} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone={e.urgent ? 'danger' : 'neutral'}>{KINDS[e.kind].label}</Badge>
          <span className="font-medium">{e.title}</span>
          {e.delegated && (
            <Badge tone="info">
              Delegado a {e.delegated.to}
              {e.delegated.dueAt ? ` · vence ${new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(e.delegated.dueAt)}` : ''}
            </Badge>
          )}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {meta ? `${meta} · ` : ''}espera {waitLabel(e.since)}
          {!e.href && !owner && ' · lo decide quien lleva las operaciones'}
        </span>
      </span>
      {e.href && (
        <span className="inline-flex shrink-0 items-center gap-1 text-sm text-brand">
          Resolver <ArrowRight className="size-3.5" aria-hidden />
        </span>
      )}
    </>
  );
  const cls = 'flex items-start gap-3 px-5 py-3 text-sm';
  return (
    <li>
      {e.href ? (
        <Link href={e.href} className={cn(cls, 'transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring')}>
          {body}
        </Link>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
