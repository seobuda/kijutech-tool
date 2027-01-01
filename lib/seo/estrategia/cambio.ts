import 'server-only';

// Estrategia SEO · cambiar UNA apuesta (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3). Brain propone con el trabajo hecho y
// después de descartar otras causas; decide un administrador. Aceptar es todo o nada: se retira la línea, se saltan sus huecos,
// se cierran las tareas sin empezar, entra la apuesta nueva y se guarda la versión. Proponer no crea trabajo ni gasto.
import { and, desc, eq, gt, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { findings, kbFeedItems, seoArticles, seoBriefs, seoCycleLines, seoCycles, seoCycleSlots, seoPlanItems, seoStrategyProposals, seoTasks, type ChangeDoc, type SeoStrategyProposal, type StrategyBet, type StrategyDoc } from '@/lib/db/schema';
import { findingKind } from '@/lib/core/findings';
import { gscPeriodTotals } from '@/lib/core/gsc';
import { cancelIntervention } from '@/lib/core/interventions';
import { assertProject } from '@/lib/seo/estrategia/avisos';
import { activateBet } from '@/lib/seo/estrategia/aprobar';
import { checkCauses, handover, shouldChange, splitTasks, type Check, type Totals } from '@/lib/seo/estrategia/cambio-rules';
import { StrategyError, type ProposalView } from '@/lib/seo/estrategia/contrato';
import { mondayOf } from '@/lib/seo/estrategia/playbooks';
import { buildStrategy } from '@/lib/seo/estrategia/propuesta';
import { addDays, problemOf, shortDay } from '@/lib/seo/estrategia/seguimiento-rules';
import { OWN_DATA, track, type Tracked, type TrackedBet } from '@/lib/seo/estrategia/seguimiento';
import { addVersion, currentDoc, docOfCycle, type StrategyTx } from '@/lib/seo/estrategia/versiones';
import { DIAG_KIND } from '@/lib/seo/medir/diagnostico-rules';
import { closeTasks, madridToday, tasksOfLine, type LineTask } from '@/lib/seo/tareas/tareas';

const round1 = (n: number) => Math.round(n * 10) / 10;
const OPEN = ['pendiente', 'cambios'];
const iso = (d: Date | null) => d?.toISOString() ?? null;
const view = (r: SeoStrategyProposal): ProposalView => ({ id: r.id, kind: r.kind as ProposalView['kind'], status: r.status as ProposalView['status'], doc: r.doc, change: r.change ?? null, decidedBy: r.decidedBy, updatedAt: r.updatedAt.toISOString(), decisionReason: r.decisionReason, decidedAt: iso(r.decidedAt), createdAt: r.createdAt.toISOString(), waitingStart: false });
/** Lunes de esta semana y el siguiente en el que puede empezar algo nuevo. */
const monday = (day: string) => mondayOf(new Date(`${day}T00:00:00Z`)).toISOString().slice(0, 10);
const nextMonday = (day: string) => (monday(day) === day ? day : addDays(monday(day), 7));

/** El cambio que espera decisión. Si su estrategia ya no está activa, no cuenta. */
export async function openChange(tenantId: string, projectId: string): Promise<ProposalView | null> {
  const [r] = await db
    .select({ p: seoStrategyProposals })
    .from(seoStrategyProposals)
    .innerJoin(seoCycles, and(eq(seoCycles.id, seoStrategyProposals.baseCycleId), eq(seoCycles.status, 'activo')))
    .where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), eq(seoStrategyProposals.kind, 'cambio'), inArray(seoStrategyProposals.status, OPEN)))
    .limit(1);
  return r ? view(r.p) : null;
}

// --- Causas que hay que descartar --------------------------------------------------------------------------------------
async function causes(t: Tracked, b: TrackedBet): Promise<Check[]> {
  const { tenantId, projectId } = t.cycle;
  const since = b.firstDoneOn ?? t.cycle.startsOn;
  const last = t.property?.lastDate ?? null;
  const span = async (to: string): Promise<Totals | null> => {
    const from = addDays(to, -27);
    if (!t.property?.firstDate || t.property.firstDate > from) return null;
    const x = await gscPeriodTotals(t.property.id, from, to);
    return { clicks: x.clicks, impressions: x.impressions, position: x.position };
  };
  const [updates, technical, now, prev, yearNow, yearPrev] = await Promise.all([
    db
      .select({ title: kbFeedItems.title, startsAt: kbFeedItems.startsAt, publishedAt: kbFeedItems.publishedAt, createdAt: kbFeedItems.createdAt, endsAt: kbFeedItems.endsAt })
      .from(kbFeedItems)
      .where(and(eq(kbFeedItems.tenantId, tenantId), eq(kbFeedItems.domain, 'seo'), eq(kbFeedItems.kind, 'core_update'), or(gt(kbFeedItems.endsAt, new Date(`${since}T00:00:00Z`)), and(isNull(kbFeedItems.endsAt), gt(kbFeedItems.createdAt, new Date(Date.parse(`${t.today}T00:00:00Z`) - 45 * 86_400_000))))))
      .orderBy(desc(kbFeedItems.createdAt))
      .limit(10),
    db.select({ kind: findings.kind }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), eq(findings.status, 'abierto'), eq(findings.severity, 'critico'), ne(findings.kind, DIAG_KIND))).limit(200),
    ...[0, -28, -364, -392].map((n) => (last ? span(addDays(last, n)) : Promise.resolve(null)))
  ] as const);
  return checkCauses({
    today: t.today,
    since,
    updates: updates.map((u) => ({ title: u.title.slice(0, 120), startsOn: madridToday(u.startsAt ?? u.publishedAt ?? u.createdAt), endsOn: u.endsAt ? madridToday(u.endsAt) : null })),
    now: now as Totals | null,
    prev: prev as Totals | null,
    yearNow: yearNow as Totals | null,
    yearPrev: yearPrev as Totals | null,
    technical: [...new Set(technical.map((f) => findingKind(f.kind)?.title ?? 'Problema grave en la web'))],
    lateNeeds: t.needs.filter((n) => n.dueOn && n.dueOn < t.today && (!n.bet || n.bet === b.key)).map((n) => n.title),
    // La ficha y los enlaces no dependen de Search Console.
    data: b.own ? OWN_DATA : t.data
  });
}

// --- Lo ya encargado ---------------------------------------------------------------------------------------------------
type Ordered = { id: string; title: string; dueWeek: string; hours: number; started: boolean; taskIds: string[]; planItemId: string | null; briefId: string | null; url: string | null };
/** `tasks` se lee antes de abrir ninguna transacción (`tasksOfLine` usa su propia conexión). */
async function orderedWork(q: Pick<StrategyTx, 'select'>, tenantId: string, projectId: string, lineId: string, tasks: LineTask[]): Promise<Ordered[]> {
  const rows = await q
    .select({ s: seoCycleSlots, url: seoPlanItems.requestUrl, plan: seoPlanItems.status, brief: seoBriefs.status, data: seoBriefs.data, wp: seoBriefs.wpPostId })
    .from(seoCycleSlots)
    .leftJoin(seoPlanItems, eq(seoPlanItems.id, seoCycleSlots.planItemId))
    .leftJoin(seoBriefs, eq(seoBriefs.id, seoCycleSlots.briefId))
    .where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.projectId, projectId), eq(seoCycleSlots.lineId, lineId), eq(seoCycleSlots.status, 'encargado')));
  const byRef = new Map(tasks.length ? (await q.select({ id: seoTasks.id, ref: seoTasks.originRef }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), inArray(seoTasks.id, tasks.map((x) => x.id))))).map((r) => [r.id, r.ref]) : []);
  return rows
    .filter((r) => r.plan !== 'hecha' && r.brief !== 'usado')
    .map(({ s, url, data, wp }) => {
      const mine = tasks.filter((x) => s.planItemId && byRef.get(x.id) === s.planItemId);
      const d = (data ?? {}) as { article?: unknown; request?: { url?: string | null } };
      return { id: s.id, title: s.title, dueWeek: s.dueWeek, hours: Number(s.estHours), started: mine.some((x) => x.started) || Boolean(d.article) || wp != null, taskIds: mine.map((x) => x.id), planItemId: s.planItemId, briefId: s.briefId, url: url ?? d.request?.url ?? null };
    });
}

/** Brain no cierra encargos en ClickUp: lo dice para que los cierre una persona. */
const byHand = (n: number) =>
  n ? ` ${n === 1 ? 'Hay 1 encargo abierto' : `Hay ${n} encargos abiertos`} en ClickUp que cerrar a mano.` : '';

// --- Proponer ----------------------------------------------------------------------------------------------------------
/** La apuesta nueva cabe en lo que queda: menos temas, nunca más horas de las que se liberan. */
export function fitBet(bet: StrategyBet, hours: number): StrategyBet | null {
  if (bet.hours <= hours) return bet;
  const each = bet.topics.length ? bet.hours / bet.topics.length : 0;
  const n = each ? Math.floor(hours / each) : 0;
  return n ? { ...bet, topics: bet.topics.slice(0, n), hours: round1(each * n) } : null;
}

/** Documento que quedaría vigente: cambia esa apuesta y nada más. */
function changedDoc(doc: StrategyDoc, from: StrategyBet, to: StrategyBet | null, freed: number): StrategyDoc {
  const bets = doc.bets.flatMap((b) => (b.key === from.key ? (to ? [to] : []) : [b]));
  const spare = round1(Math.max(0, freed - (to?.hours ?? 0)));
  return { ...doc, bets, hours: { ...doc.hours, bets: round1(bets.reduce((a, b) => a + b.hours, 0)), reserve: round1(doc.hours.reserve + spare) } };
}

/**
 * Prepara el cambio de una apuesta. No crea trabajo: espera la decisión de un administrador. Con otro cambio abierto devuelve ese.
 */
export async function proposeChange(tenantId: string, projectId: string, lineId: string, by: string, opts: { reason?: string; now?: Date; tracked?: Tracked; checks?: Check[] } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const t = opts.tracked ?? (await track(tenantId, projectId, now));
  const b = t?.bets.find((x) => x.lineId === lineId && x.status === 'activa');
  if (!t || !b) throw new StrategyError('Esa apuesta ya no está activa.');
  const [checks, work, [cut]] = await Promise.all([
    opts.checks ?? causes(t, b),
    tasksOfLine(tenantId, projectId, lineId).then((tasks) => orderedWork(db, tenantId, projectId, lineId, tasks)),
    db.select({ h: sql<number>`coalesce(sum(${seoCycleSlots.estHours}), 0)::float` }).from(seoCycleSlots).where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.lineId, lineId), inArray(seoCycleSlots.status, ['previsto', 'aprobado'])))
  ]);
  const { finish, cancel } = splitTasks(work, monday(t.today));
  const freed = round1(Number(cut?.h ?? 0) + cancel.reduce((a, w) => a + w.hours, 0));
  const startsOn = nextMonday(t.today);
  // «Cimientos» es para empezar sin datos, no una apuesta de recambio. Los temas se excluyen por su título.
  const used = [...new Set([...t.bets.map((x) => x.bet.playbook), ...t.doc.bets.map((x) => x.playbook)])];
  const built = startsOn <= t.cycle.endsOn && freed > 0 ? await buildStrategy(tenantId, projectId, { now, startsOn, exclude: [...new Set([...used, 'cimientos'])], excludeTopics: t.doc.bets.flatMap((x) => x.topics.map((y) => y.title)) }).catch((e) => {
    // Sin otra apuesta posible, se propone retirarla y pasar las horas a Arreglos.
    if (e instanceof StrategyError) return null;
    throw e;
  }) : null;
  const option = built?.bets.filter((x) => !used.includes(x.playbook)).map((x) => fitBet(x, freed)).find((x): x is StrategyBet => Boolean(x)) ?? null;
  const change: ChangeDoc = {
    reason: opts.reason?.trim() || problemOf(b.answers, b.trigger),
    what: (option ? `Dejar «${b.title}» y empezar «${option.title}» el ${shortDay(startsOn)}.` : `Dejar «${b.title}».${freed ? ` Sus ${freed.toLocaleString('es-ES')} h pasan a Arreglos.` : ''}`) + byHand(cancel.filter((w) => w.url).length),
    discarded: checks.map((c) => ({ cause: c.cause, result: c.result })),
    from: b.bet,
    to: option,
    costHours: option?.hours ?? 0,
    tasksToFinish: finish.map((w) => ({ id: w.id, title: w.title })),
    tasksToCancel: cancel.map((w) => ({ id: w.id, title: w.title }))
  };
  const [row] = await db
    .insert(seoStrategyProposals)
    .values({ tenantId, projectId, kind: 'cambio', status: 'pendiente', startsOn, doc: changedDoc(t.doc, b.bet, option, freed), change, baseCycleId: t.cycle.id, lineId, objectiveId: t.cycle.objectiveId, createdBy: by.slice(0, 120), createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning({ id: seoStrategyProposals.id });
  if (row) return row.id;
  const open = await openChange(tenantId, projectId);
  if (!open) throw new StrategyError('Hay otro cambio sin decidir en este proyecto. Recarga la página.');
  return open.id;
}

// --- Decidir -----------------------------------------------------------------------------------------------------------
export type ChangeDecision = { version: number | null; openRequests: { title: string; url: string }[] };
/** Aceptar o «Seguir igual» (con motivo). `openRequests`: encargos retirados que siguen abiertos fuera de Brain. */
export async function decideChange(tenantId: string, projectId: string, id: string, accept: boolean, by: string, reason: string | null, now = new Date()): Promise<ChangeDecision> {
  await assertProject(tenantId, projectId);
  const why = reason?.trim().slice(0, 2000) ?? '';
  if (!accept && why.length < 5) throw new StrategyError('Escribe por qué se sigue igual.');
  const today = madridToday(now);
  const mine = and(eq(seoStrategyProposals.id, id), eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), eq(seoStrategyProposals.kind, 'cambio'));
  const gone = () => new StrategyError('Este cambio ya se ha decidido. Recarga la página.');
  if (!accept) {
    const r = await db.update(seoStrategyProposals).set({ status: 'rechazada', decidedBy: by.slice(0, 120), decisionReason: why, decidedAt: now, updatedAt: now }).where(and(mine, inArray(seoStrategyProposals.status, OPEN))).returning({ id: seoStrategyProposals.id });
    if (!r.length) throw gone();
    return { version: null, openRequests: [] };
  }
  const [target] = await db.select({ lineId: seoStrategyProposals.lineId }).from(seoStrategyProposals).where(mine).limit(1);
  if (!target?.lineId) throw gone();
  const tasks = await tasksOfLine(tenantId, projectId, target.lineId);
  const { version, cancelled, requests } = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(seoStrategyProposals).where(mine).for('update');
    if (!p || !OPEN.includes(p.status) || !p.change || !p.lineId || !p.baseCycleId) throw gone();
    const [cycle] = await tx.select().from(seoCycles).where(and(eq(seoCycles.id, p.baseCycleId), eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).for('update');
    if (!cycle) throw new StrategyError('La estrategia de este cambio ya terminó.');
    const [prior] = await tx.select({ id: seoStrategyProposals.id }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.baseCycleId, cycle.id), eq(seoStrategyProposals.kind, 'cambio'), eq(seoStrategyProposals.status, 'aprobada'))).limit(1);
    if (prior) throw new StrategyError('Este trimestre ya se cambió una apuesta: solo se puede una vez.');
    const text = `Apuesta retirada: ${p.change.reason}`.slice(0, 1000);
    const [line] = await tx.update(seoCycleLines).set({ status: 'cancelada', closedAt: now, closeReason: text, updatedAt: now }).where(and(eq(seoCycleLines.id, p.lineId), eq(seoCycleLines.cycleId, cycle.id), eq(seoCycleLines.status, 'activa'))).returning();
    if (!line) throw new StrategyError('Esa apuesta ya no está activa.');

    // Lo no encargado se salta; de lo encargado, se cierra lo que nadie ha empezado (se mira ahora, no al proponerlo).
    const skipped = await tx.update(seoCycleSlots).set({ status: 'saltado', skipReason: text, updatedAt: now }).where(and(eq(seoCycleSlots.lineId, line.id), inArray(seoCycleSlots.status, ['previsto', 'aprobado']))).returning({ plan: seoCycleSlots.planItemId, brief: seoCycleSlots.briefId, hours: seoCycleSlots.estHours });
    const { finish, cancel } = splitTasks(await orderedWork(tx, tenantId, projectId, line.id, tasks), monday(today));
    // Encargos de ClickUp que quedan abiertos: los de las tareas cerradas y los de contenido, que no tienen tarea.
    const byUrl = new Map(cancel.filter((w) => w.url).map((w) => [w.url!, w.title]));
    if (cancel.length) {
      const closed = await closeTasks(tx, tenantId, cancel.flatMap((w) => w.taskIds), text, by);
      for (const r of closed.requests) if (r.url) byUrl.set(r.url, r.title);
      await tx.update(seoCycleSlots).set({ status: 'saltado', skipReason: text, updatedAt: now }).where(and(inArray(seoCycleSlots.id, cancel.map((w) => w.id)), eq(seoCycleSlots.status, 'encargado')));
    }
    const plans = [...skipped.map((s) => s.plan), ...cancel.map((w) => w.planItemId)].filter((x): x is string => Boolean(x));
    if (plans.length) await tx.update(seoPlanItems).set({ status: 'caducada', rejectNote: text, updatedAt: now }).where(and(eq(seoPlanItems.tenantId, tenantId), inArray(seoPlanItems.id, plans), inArray(seoPlanItems.status, ['pendiente', 'aprobada'])));
    const briefs = [...skipped.map((s) => s.brief), ...cancel.map((w) => w.briefId)].filter((x): x is string => Boolean(x));
    // El guion de un artículo que ya iba por su cuenta (aprobado en el mapa) no es de esta apuesta: sigue.
    const suyos = skipped.map((s) => s.brief).filter((x): x is string => Boolean(x));
    const ajenos = suyos.length ? (await tx.select({ id: seoArticles.briefId }).from(seoArticles).where(and(eq(seoArticles.tenantId, tenantId), inArray(seoArticles.briefId, suyos), eq(seoArticles.decision, 'aprobada')))).map((a) => a.id!) : [];
    if (briefs.length) {
      const gone = await tx.update(seoBriefs).set({ status: 'archivado', updatedAt: now }).where(and(eq(seoBriefs.tenantId, tenantId), inArray(seoBriefs.id, briefs), ajenos.length ? notInArray(seoBriefs.id, ajenos) : undefined, ne(seoBriefs.status, 'usado'), isNull(seoBriefs.wpPostId))).returning({ id: seoBriefs.id });
      // Su artículo se va con él. Sin fecha de decisión: nadie descartó el tema y el mapa puede volver a proponerlo.
      if (gone.length) await tx.update(seoArticles).set({ decision: 'descartada', briefId: null, finalHtml: null, links: [], checks: [], checkedAt: null, decidedBy: 'Brain', decidedAt: null, updatedAt: now }).where(and(eq(seoArticles.tenantId, tenantId), inArray(seoArticles.briefId, gone.map((g) => g.id))));
    }

    const to = p.change.to;
    const startsOn = nextMonday(today);
    if (to && startsOn > cycle.endsOn) throw new StrategyError('Ya no queda tiempo este trimestre: decídelo en la estrategia siguiente.');
    if (to) await activateBet(tx, { tenantId, projectId, cycleId: cycle.id, bet: to, startsOn, endsOn: cycle.endsOn, by, sort: line.sort });

    const lines = await tx.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, cycle.id));
    const doc = (await currentDoc(tenantId, cycle.id, tx))?.doc ?? docOfCycle(cycle, lines.filter((l) => l.id === line.id || l.status === 'activa').filter((l) => !to || l.playbook !== to.playbook));
    const freed = round1(skipped.reduce((a, s) => a + Number(s.hours), 0) + cancel.reduce((a, w) => a + w.hours, 0));
    const next = changedDoc(doc, p.change.from, to, freed);
    // Los encargos por cerrar se cuentan al aceptar, no al proponer.
    const change: ChangeDoc = { ...p.change, what: p.change.what.replace(/ Hay \d+ encargos? abiertos? en ClickUp que cerrar a mano\.$/, '') + byHand(byUrl.size), tasksToFinish: finish.map((w) => ({ id: w.id, title: w.title })), tasksToCancel: cancel.map((w) => ({ id: w.id, title: w.title })) };
    const n = await addVersion(tx, { tenantId, projectId, cycleId: cycle.id, kind: 'cambio', doc: next, summary: change.what.slice(0, 400), reason: [p.change.reason, why].filter(Boolean).join(' · '), by });
    await tx.update(seoStrategyProposals).set({ status: 'aprobada', change, doc: next, cycleId: cycle.id, decidedBy: by.slice(0, 120), decisionReason: why || null, decidedAt: now, updatedAt: now }).where(eq(seoStrategyProposals.id, p.id));
    return { version: n, cancelled: cancel, requests: [...byUrl].map(([url, title]) => ({ title, url })) };
  });
  // Ya no se medirá lo que no se va a hacer. Si falla, solo queda una intervención prevista sin fecha.
  for (const w of cancelled) await cancelIntervention(tenantId, w.briefId ? 'seo.brief' : 'seo.plan', w.briefId ?? w.planItemId ?? '').catch((e) => console.error('[seo] estrategia: intervención retirada', projectId, e instanceof Error ? e.message : e));
  return { version, openRequests: requests };
}

// --- Pasada ------------------------------------------------------------------------------------------------------------
/** Cambios que ya no tienen sentido: la estrategia terminó o las señales han llegado mientras se esperaba la decisión. */
async function expireChanges(tenantId: string, projectId: string, t: Tracked | null, now: Date): Promise<void> {
  const open = await db.select({ id: seoStrategyProposals.id, base: seoStrategyProposals.baseCycleId, line: seoStrategyProposals.lineId, by: seoStrategyProposals.createdBy }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), eq(seoStrategyProposals.kind, 'cambio'), inArray(seoStrategyProposals.status, OPEN)));
  for (const p of open) {
    const b = t && p.base === t.cycle.id ? t.bets.find((x) => x.lineId === p.line && x.status === 'activa') : null;
    const better = b && !b.trigger && (b.answers.signal.state === 'buena_senal' || b.answers.result.state === 'funciona');
    if (b && !(better && p.by === 'Brain')) continue;
    await db.update(seoStrategyProposals).set({ status: 'caducada', decisionReason: better ? 'Han llegado las señales: ya no hace falta.' : 'La apuesta o la estrategia ya había terminado.', updatedAt: now }).where(and(eq(seoStrategyProposals.id, p.id), inArray(seoStrategyProposals.status, OPEN)));
  }
}

const keptOf = (past: { status: string; line: string | null; at: Date | null }[], lineId: string) => {
  const at = past.find((p) => p.status === 'rechazada' && p.line === lineId)?.at;
  return at ? madridToday(at) : null;
};
const pastChanges = (t: Tracked) => db.select({ status: seoStrategyProposals.status, line: seoStrategyProposals.lineId, at: seoStrategyProposals.decidedAt }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, t.cycle.tenantId), eq(seoStrategyProposals.baseCycleId, t.cycle.id), eq(seoStrategyProposals.kind, 'cambio'))).orderBy(desc(seoStrategyProposals.decidedAt));

export type HandoverNote = { playbook: string; title: string; text: string; drop: boolean };
/** Lo que la propuesta siguiente tiene que saber de las apuestas que no van bien. */
export async function handoverNotes(t: Tracked): Promise<HandoverNote[]> {
  const bets = t.bets.filter((b) => b.status === 'activa' && (b.trigger || !b.answers.done.items));
  if (!bets.length) return [];
  const past = await pastChanges(t);
  const out: HandoverNote[] = [];
  for (const b of bets) {
    const d = b.answers.done;
    const h = handover({ today: t.today, trigger: b.trigger, donePct: d.donePct, doneItems: d.doneItems, items: d.items, result: problemOf(b.answers, b.trigger), checks: b.trigger ? await causes(t, b) : [], keptOn: keptOf(past, b.lineId) });
    if (h) out.push({ playbook: b.bet.playbook, title: b.title, text: h.text, drop: h.decision === 'retirar' });
  }
  return out;
}

/** Mira cada apuesta y propone como mucho un cambio. Devuelve, por línea, por qué se propone o por qué no. */
export async function changePass(tenantId: string, projectId: string, t: Tracked | null, now = new Date()): Promise<Map<string, string>> {
  await expireChanges(tenantId, projectId, t, now);
  const notes = new Map<string, string>();
  const candidates = t?.bets.filter((b) => b.status === 'activa' && b.trigger) ?? [];
  if (!t || !candidates.length) return notes;
  const past = await pastChanges(t);
  let open = past.some((p) => OPEN.includes(p.status));
  // Primero lo medido como malo; después, lo que lleva más tiempo.
  candidates.sort((a, b) => Number(b.trigger === 'resultado') - Number(a.trigger === 'resultado') || (a.firstDoneOn ?? '').localeCompare(b.firstDoneOn ?? ''));
  for (const b of candidates) {
    const checks = await causes(t, b);
    const r = shouldChange({ today: t.today, endsOn: t.cycle.endsOn, trigger: b.trigger, donePct: b.answers.done.donePct, doneItems: b.answers.done.doneItems, checks, acceptedInCycle: past.some((p) => p.status === 'aprobada'), openChange: open, keptOn: keptOf(past, b.lineId) });
    notes.set(b.lineId, r.why);
    if (!r.propose) continue;
    await proposeChange(tenantId, projectId, b.lineId, 'Brain', { now, tracked: t, checks, reason: `${r.why} ${problemOf(b.answers, b.trigger)}` });
    open = true;
  }
  return notes;
}
