import 'server-only';

// Estrategia SEO · decidir la propuesta (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md). Aprobar crea de una vez la
// estrategia con sus trabajos ya aprobados; dos pulsaciones a la vez no crean dos. Con una en marcha, espera a que acabe.
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoCycleLines, seoCycles, seoCycleSlots, seoMasterPlanItems, seoPlanItems, seoStrategyProposals, type SeoStrategyProposal, type StrategyBet, type StrategyDoc } from '@/lib/db/schema';
import { handoverOf, withHandover } from '@/lib/seo/estrategia/cambio-rules';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { contractOf, searchTaken } from '@/lib/seo/estrategia/ciclos';
import { searchTraffic } from '@/lib/seo/estrategia/cifras';
import { closeCycle } from '@/lib/seo/estrategia/cierre';
import { seedNeeds } from '@/lib/seo/estrategia/necesidades';
import { activeCycleOf, betOf, buildStrategy, DROPPED_TOPIC, droppedOf, lockProject, playbookOf, saveProposal, type Carry } from '@/lib/seo/estrategia/propuesta';
import { addDaysTo, needsOf, shiftDoc, weekWithin, type PoolTopic } from '@/lib/seo/estrategia/propuesta-rules';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { availableHours, CONTENT_PLAYBOOKS, expandSlots, maxBets, mondayOf, PLAYBOOKS, spreadWeeks, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { addVersion } from '@/lib/seo/estrategia/versiones';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const OPEN = ['pendiente', 'cambios'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const nf = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1 });
const r1 = (n: number) => Math.round(n * 10) / 10;
const GONE = 'Esta propuesta ya se ha decidido o hay otra más reciente. Recarga la página.';
export const CHANGED = 'La propuesta ha cambiado: revísala antes de aprobar.';
const mine = (t: string, p: string, id: string) => and(eq(seoStrategyProposals.id, id), eq(seoStrategyProposals.tenantId, t), eq(seoStrategyProposals.projectId, p), ne(seoStrategyProposals.kind, 'cambio'));

/**
 * La propuesta por decidir. `seen` es la versión que tiene delante quien decide (`ProposalView.updatedAt`): si ya no es esa, se para.
 * Se compara en milisegundos, que es lo que llega a la pantalla; PostgreSQL guarda más decimales.
 */
async function openOne(q: Pick<Tx, 'select'>, tenantId: string, projectId: string, id: string, seen?: string, lock = false): Promise<SeoStrategyProposal> {
  const rows = q.select().from(seoStrategyProposals).where(mine(tenantId, projectId, id));
  const [p] = await (lock ? rows.for('update') : rows);
  if (!p || !OPEN.includes(p.status)) throw new StrategyError(GONE);
  if (seen !== undefined && seen !== p.updatedAt.toISOString()) throw new StrategyError(CHANGED);
  return p;
}

/** Las horas mandan al decidir, no al proponer: pueden haber cambiado entre medias. */
function checkFits(doc: StrategyDoc, monthly: number | null): void {
  if (!doc.bets.length) throw new StrategyError('La propuesta se ha quedado sin apuestas: pide otra.');
  if (monthly == null) throw new StrategyError('Faltan las horas al mes del proyecto. Ponlas en Editar proyecto y vuelve a aprobar.', 'horas');
  const max = maxBets(monthly);
  if (doc.bets.length > max) throw new StrategyError(`Con ${nf(monthly)} h al mes ${max === 1 ? 'cabe una apuesta' : `caben ${max} apuestas`} y hay ${doc.bets.length}. Quita alguna o prepara la propuesta otra vez.`);
  const have = availableHours(monthly, doc.months)!;
  const need = r1(doc.bets.reduce((a, b) => a + b.hours, 0) + doc.hours.recommendations);
  if (need > have + 0.1) throw new StrategyError(`La propuesta pide ${nf(need)} h y con ${nf(monthly)} h al mes hay ${nf(have)}. Prepárala otra vez.`);
}

/** Crea la línea y sus huecos YA aprobados, con su tema. Devuelve el id de la línea. */
export async function activateBet(tx: Tx, i: { tenantId: string; projectId: string; cycleId: string; bet: StrategyBet; startsOn: string; endsOn: string; by: string; sort?: number }): Promise<string> {
  const { bet } = i;
  const key = bet.playbook as PlaybookKey;
  const pb = PLAYBOOKS[key];
  if (!pb) throw new StrategyError('Esa apuesta no está en el catálogo.');
  const ids = { tenantId: i.tenantId, projectId: i.projectId, cycleId: i.cycleId };
  const [line] = await tx
    .insert(seoCycleLines)
    .values({ ...ids, playbook: key, playbookVersion: pb.version, params: bet.params, technique: pb.technique, hoursBudget: bet.hours.toFixed(1), sort: i.sort ?? 0, masterItemId: bet.masterItemId, carriedFrom: bet.carriedFrom, goal: { expect: bet.expect, signals: bet.signals } })
    .returning({ id: seoCycleLines.id });
  const months = Math.max(0.25, (Date.parse(i.endsOn) - Date.parse(i.startsOn) + 86_400_000) / 86_400_000 / 7 / 4.33);
  const start = new Date(`${i.startsOn}T00:00:00Z`);
  // Semanas de la propuesta si caen dentro; si no (se empieza a mitad de trimestre), repartidas otra vez.
  const inside = bet.topics.every((t) => t.week && t.week >= ymd(mondayOf(start)) && t.week <= i.endsOn);
  const spread = spreadWeeks(bet.topics.length, start, months);
  // Un arreglo que ya esperaba en Arreglos conserva su ficha: no se crea otro igual.
  const planOf = (t: { key: string }) => (key === 'cimientos' && t.key.startsWith('plan:') ? t.key.slice(5) : null);
  const planIds = bet.topics.flatMap((t) => planOf(t) ?? []);
  const items = new Map(planIds.length ? (await tx.select({ id: seoPlanItems.id, h: seoPlanItems.estHours }).from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, i.tenantId), eq(seoPlanItems.projectId, i.projectId), inArray(seoPlanItems.id, planIds)))).map((r) => [r.id, Number(r.h)]) : []);
  const each = bet.topics.length ? bet.hours / bet.topics.length : pb.hoursPerUnit;
  const slots = bet.topics.length
    ? bet.topics.map((t, k) => {
        const plan = planOf(t);
        const planItemId = plan && items.has(plan) ? plan : null;
        return { week: inside ? weekWithin(t.week!, i.startsOn, i.endsOn) : spread[k], title: t.title.slice(0, 300), keyword: t.keyword?.slice(0, 200) ?? null, topicKey: (t.topicKey ?? (CONTENT_PLAYBOOKS.includes(key) ? null : t.key.slice(0, 80))) || null, targetUrl: t.targetUrl, findingIds: t.findingIds, planItemId, hours: planItemId ? items.get(planItemId)! : key === 'cimientos' ? pb.hoursPerUnit : each };
      })
    : expandSlots(key, bet.params, start, Math.max(1, Math.round(months))).map((s) => ({ week: weekWithin(s.week, i.startsOn, i.endsOn), title: `${pb.label} · ${pb.unitLabel} ${s.n}`, keyword: null, topicKey: null, targetUrl: null, findingIds: [] as string[], planItemId: null, hours: pb.hoursPerUnit }));
  const now = new Date();
  if (slots.length)
    await tx.insert(seoCycleSlots).values(slots.map((s, k) => ({ ...ids, lineId: line.id, dueWeek: s.week, n: k + 1, title: s.title, role: pb.role, estHours: s.hours.toFixed(1), topicKey: s.topicKey, keyword: s.keyword, targetUrl: s.targetUrl, findingIds: s.findingIds, planItemId: s.planItemId, status: 'aprobado', approvedBy: i.by.slice(0, 120), approvedAt: now })));
  return line.id;
}

/** La estrategia aprobada pasa a ser la que está en marcha. Quien llama ya tiene el candado y ha visto que no hay otra. */
async function createFrom(tx: Tx, p: SeoStrategyProposal, by: string, monthly: number, now: Date): Promise<string> {
  // Aprobada tarde: empieza este lunes y conserva su duración.
  const monday = ymd(mondayOf(now));
  const doc = p.startsOn < monday ? shiftDoc(p.doc, monday) : p.doc;
  checkFits(doc, monthly);
  const [{ seq }] = (await tx.execute(sql`SELECT coalesce(max(seq), 0)::int + 1 AS seq FROM seo_cycles WHERE project_id = ${p.projectId}`)) as unknown as { seq: number }[];
  const front = doc.bets.find((b) => b.masterItemId)?.masterItemId;
  const [plan] = front ? await tx.select({ id: seoMasterPlanItems.planId }).from(seoMasterPlanItems).where(and(eq(seoMasterPlanItems.id, front), eq(seoMasterPlanItems.tenantId, p.tenantId))).limit(1) : [];
  const total = monthly * doc.months;
  const [cycle] = await tx
    .insert(seoCycles)
    .values({
      tenantId: p.tenantId, projectId: p.projectId, seq: Number(seq), kind: doc.caseKey === 'sin_datos' ? 'cimientos' : 'estrategia', name: doc.name.slice(0, 160), periodMonths: doc.months, startsOn: doc.startsOn, endsOn: doc.endsOn, status: 'activo',
      monthlyHours: monthly.toFixed(1), reservePct: Math.min(100, Math.round(((total - availableHours(monthly, doc.months)!) / total) * 100)),
      // Aprobar la estrategia aprueba todos sus trabajos: no hay aprobación por meses.
      approvalMode: 'automatico', thesis: doc.summary, baseline: { figures: doc.baseline }, masterPlanId: plan?.id ?? null, objectiveId: doc.goal?.objectiveId ?? null, proposalId: p.id,
      readDueOn: sixMonthsFrom(doc.startsOn), createdBy: p.createdBy, approvedBy: (p.decidedBy ?? by).slice(0, 120), approvedAt: p.decidedAt ?? now
    })
    .returning({ id: seoCycles.id });
  for (const [sort, bet] of doc.bets.entries()) await activateBet(tx, { tenantId: p.tenantId, projectId: p.projectId, cycleId: cycle.id, bet, startsOn: doc.startsOn, endsOn: doc.endsOn, by, sort });
  await seedNeeds(tx, { tenantId: p.tenantId, projectId: p.projectId, cycleId: cycle.id, startsOn: doc.startsOn, needs: doc.needs, by });
  await addVersion(tx, { tenantId: p.tenantId, projectId: p.projectId, cycleId: cycle.id, kind: 'aprobada', doc, summary: `Aprobada con ${doc.bets.length === 1 ? 'una apuesta' : `${doc.bets.length} apuestas`} y ${nf(doc.hours.bets)} h.`, reason: p.decisionReason, by });
  await tx.update(seoStrategyProposals).set({ cycleId: cycle.id, doc, startsOn: doc.startsOn, updatedAt: now }).where(eq(seoStrategyProposals.id, p.id));
  return cycle.id;
}
function sixMonthsFrom(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 7, 0));
  return ymd(new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d.getUTCDate(), target.getUTCDate()))));
}

/** Aprobar. Devuelve la estrategia creada, o nulo si empezará cuando acabe la que está en marcha. */
export async function approveStrategy(tenantId: string, projectId: string, proposalId: string, by: string, now = new Date(), seen?: string): Promise<{ cycleId: string | null }> {
  const { monthlyHours } = await contractOf(tenantId, projectId);
  const done = await db.transaction(async (tx) => {
    await lockProject(tx, projectId);
    const p = await openOne(tx, tenantId, projectId, proposalId, seen, true);
    if (!p.doc.goal) throw new StrategyError('Falta el objetivo del cliente. Vale uno provisional.', 'objetivo');
    const [pr] = await tx.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
    if (!pr?.clientId) throw new StrategyError('El proyecto no tiene cliente: asígnaselo en Editar proyecto para poder encargar el trabajo.', 'cliente');
    checkFits(p.doc, monthlyHours);
    const [ok] = await tx.update(seoStrategyProposals).set({ status: 'aprobada', decidedBy: by.slice(0, 120), decidedAt: now, updatedAt: now }).where(eq(seoStrategyProposals.id, p.id)).returning();
    const active = await activeCycleOf(tenantId, projectId, tx);
    return { cycleId: active ? null : await createFrom(tx, ok, by, monthlyHours!, now), late: Boolean(active && active.endsOn < ymd(now)) };
  });
  // La anterior ya había terminado y seguía de prórroga: se cierra y arranca esta.
  return { cycleId: done.cycleId ?? (done.late ? await startWaiting(tenantId, projectId, now) : null) };
}

/** Arranca la aprobada que esperaba, si la anterior ya acabó. Nulo si no hay ninguna o aún no toca. */
export async function startWaiting(tenantId: string, projectId: string, now = new Date()): Promise<string | null> {
  const waiting = and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), ne(seoStrategyProposals.kind, 'cambio'), eq(seoStrategyProposals.status, 'aprobada'), isNull(seoStrategyProposals.cycleId));
  const [w] = await db.select({ doc: seoStrategyProposals.doc }).from(seoStrategyProposals).where(waiting).limit(1);
  if (!w) return null;
  const today = ymd(now);
  const active = await activeCycleOf(tenantId, projectId);
  if (active && active.endsOn >= today) return null;
  const { monthlyHours } = await contractOf(tenantId, projectId);
  // Antes de cerrar la anterior: si la nueva no puede empezar, no se queda el cliente sin ninguna.
  try {
    checkFits(w.doc, monthlyHours);
  } catch (e) {
    if (!(e instanceof StrategyError)) throw e;
    throw new StrategyError(`${e.userMessage} ${active ? 'La anterior sigue abierta mientras tanto. ' : ''}Corrige las horas del proyecto o rechaza la aprobada y pide otra.`, e.falta);
  }
  if (active) {
    if (active.extendedUntil && active.extendedUntil >= today) await db.update(seoCycles).set({ extendedUntil: addDaysTo(today, -1), updatedAt: now }).where(and(eq(seoCycles.id, active.id), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'activo')));
    await closeCycle(tenantId, active.id, now);
  }
  return db.transaction(async (tx) => {
    await lockProject(tx, projectId);
    const [p] = await tx.select().from(seoStrategyProposals).where(waiting).for('update');
    if (!p || (await activeCycleOf(tenantId, projectId, tx))) return null;
    return createFrom(tx, p, p.decidedBy ?? 'Brain', monthlyHours!, now);
  });
}

export async function rejectStrategy(tenantId: string, projectId: string, id: string, by: string, reason: string): Promise<void> {
  const why = reason.trim().slice(0, 2000);
  if (why.length < 5) throw new StrategyError('Escribe por qué se rechaza.');
  // También se puede rechazar la aprobada que aún no ha empezado.
  const r = await db
    .update(seoStrategyProposals)
    .set({ status: 'rechazada', decidedBy: by.slice(0, 120), decisionReason: why, decidedAt: new Date(), updatedAt: new Date() })
    .where(and(mine(tenantId, projectId, id), sql`(${seoStrategyProposals.status} IN ('pendiente', 'cambios') OR (${seoStrategyProposals.status} = 'aprobada' AND ${seoStrategyProposals.cycleId} IS NULL))`))
    .returning({ id: seoStrategyProposals.id });
  if (!r.length) throw new StrategyError(GONE);
}

const carryOf = (doc: StrategyDoc): Carry => doc.bets.flatMap((bet) => (bet.carriedFrom ? [{ lineId: bet.carriedFrom, bet }] : []));

/** Escribe en la propuesta que se leyó. Si alguien la ha tocado desde entonces, no se pisa. */
const save = (tenantId: string, projectId: string, p: SeoStrategyProposal, patch: { doc?: StrategyDoc; decisionReason?: string }) =>
  db.transaction(async (tx) => {
    await lockProject(tx, projectId);
    await openOne(tx, tenantId, projectId, p.id, p.updatedAt.toISOString(), true);
    await tx.update(seoStrategyProposals).set({ ...patch, updatedAt: new Date() }).where(eq(seoStrategyProposals.id, p.id));
  });

/** Rehace la propuesta sin lo que se quita. La anterior queda en el historial. */
async function redo(tenantId: string, projectId: string, p: SeoStrategyProposal, drop: { bets: string[]; topics: string[] }, by: string, note: string): Promise<string> {
  const old = droppedOf(p.doc);
  const titles = p.doc.bets.flatMap((b) => b.topics).filter((t) => drop.topics.includes(t.key)).map((t) => t.title);
  // Los temas que alguien puso a mano no se pierden al repartir otra vez las horas.
  const manual = p.doc.bets.filter((b) => !drop.bets.includes(b.key)).flatMap((b) => b.topics.filter((t) => t.key.startsWith('manual:') && !drop.topics.includes(t.key)).map((topic) => ({ playbook: b.playbook, topic })));
  const built = await buildStrategy(tenantId, projectId, { startsOn: p.startsOn, manual, retire: old.retired, carry: carryOf(p.doc), exclude: [...new Set([...old.bets, ...drop.bets])], excludeTopics: [...new Set([...old.topics, ...titles])] });
  // Los motivos que vienen del trimestre anterior siguen escritos.
  const doc = withHandover(built, handoverOf(p.doc, playbookOf));
  return db.transaction(async (tx) => {
    await lockProject(tx, projectId);
    // Si alguien la ha tocado mientras se rehacía (un tema, el objetivo), no se pisa.
    await openOne(tx, tenantId, projectId, p.id, p.updatedAt.toISOString(), true);
    return saveProposal(tx, { tenantId, projectId, kind: p.kind as 'inicial' | 'siguiente', doc, by, decisionReason: note, expired: `${by} pidió cambios: ${note}`.slice(0, 2000) });
  });
}

/** Lo que se quita, por su clave (`bet.key`, `topic.key`), y una nota para quien venga después. */
export type ChangeRequest = { bets: string[]; topics: string[]; note: string | null };
/**
 * Pedir cambios: quita lo elegido y rehace el reparto en el momento, así que siempre vuelve lista para decidir. Solo con la nota
 * no cambia nada: queda escrita en la misma propuesta y se dice.
 */
export async function requestChanges(tenantId: string, projectId: string, id: string, by: string, req: ChangeRequest, seen?: string): Promise<{ id: string; removed: string[] }> {
  const note = req.note?.trim().slice(0, 1500) || null;
  const p = await openOne(db, tenantId, projectId, id, seen);
  const bets = p.doc.bets.filter((b) => req.bets.includes(b.key));
  // El tema de una apuesta que se quita entera ya va con ella.
  const topics = p.doc.bets.filter((b) => !bets.includes(b)).flatMap((b) => b.topics).filter((t) => req.topics.includes(t.key));
  if (!bets.length && !topics.length) {
    if (req.bets.length || req.topics.length) throw new StrategyError('Lo que has elegido ya no está en la propuesta. Recarga la página.');
    if ((note?.length ?? 0) < 5) throw new StrategyError('Elige qué quitar o escribe una nota.');
    await save(tenantId, projectId, p, { decisionReason: `Nota de ${by}: ${note}` });
    return { id: p.id, removed: [] };
  }
  const removed = [...bets, ...topics].map((x) => x.title);
  return { id: await redo(tenantId, projectId, p, { bets: bets.map((b) => b.key), topics: topics.map((t) => t.key) }, by, [`Se ha quitado: ${removed.join(', ')}.`, note].filter(Boolean).join('\n')), removed };
}

export type ProposalEdit = { type: 'quitar_apuesta'; bet: string } | { type: 'quitar_tema'; bet: string; topic: string } | { type: 'cambiar_tema'; bet: string; topic: string; title: string; keyword: string | null };
/** Retoque de quien aprueba, antes de aprobar. Quitar rehace el reparto de horas; cambiar un tema deja lo demás igual. */
export async function editProposal(tenantId: string, projectId: string, id: string, edit: ProposalEdit, by: string, seen?: string): Promise<string> {
  const p = await openOne(db, tenantId, projectId, id, seen);
  const bet = p.doc.bets.find((b) => b.key === edit.bet);
  if (!bet) throw new StrategyError('Esa apuesta ya no está en la propuesta.');
  if (edit.type === 'quitar_apuesta') return redo(tenantId, projectId, p, { bets: [bet.key], topics: [] }, by, `Se ha quitado «${bet.title}».`);
  const topic = bet.topics.find((t) => t.key === edit.topic);
  if (!topic) throw new StrategyError('Ese tema ya no está en la propuesta.');
  if (edit.type === 'quitar_tema') return redo(tenantId, projectId, p, { bets: [], topics: [topic.key] }, by, `Se ha quitado «${topic.title}».`);
  const title = edit.title.trim().slice(0, 280);
  const keyword = edit.keyword?.trim().slice(0, 200) || null;
  if (title.length < 3) throw new StrategyError('Escribe el tema nuevo.');
  if (CONTENT_PLAYBOOKS.includes(bet.playbook as PlaybookKey) && (keyword?.length ?? 0) < 3) throw new StrategyError('Escribe la búsqueda principal del tema.');
  const same = keyword != null && topic.keyword != null && keywordKey(keyword) === keywordKey(topic.keyword);
  if (keyword && !same) {
    if (p.doc.bets.some((b) => b.topics.some((t) => t !== topic && t.keyword && keywordKey(t.keyword) === keywordKey(keyword)))) throw new StrategyError(`«${keyword}» ya está en esta propuesta. Elige otro tema.`);
    if (await searchTaken(db, tenantId, projectId, keyword)) throw new StrategyError(`«${keyword}» ya se está trabajando. Elige otro tema.`);
  }
  const traffic = await searchTraffic(tenantId, projectId);
  const topics: PoolTopic[] = bet.topics.map((t) => (t.key === topic.key ? { ...t, key: `manual:${title}`.slice(0, 80), title, keyword, topicKey: same ? t.topicKey : null, findingIds: same ? t.findingIds : [], targetUrl: same || bet.playbook === 'recuperacion_contenido' ? t.targetUrl : null, why: `Puesto por ${by}.` } : t));
  const next = betOf({ playbook: bet.playbook as PlaybookKey, topics, hours: bet.hours, masterItemId: bet.masterItemId, masterTitle: null, carriedFrom: bet.carriedFrom, params: bet.params, units: null }, { startsOn: p.doc.startsOn, months: p.doc.months, clicks: traffic?.clicks ?? null, brandSplit: traffic?.brandSplit ?? false });
  const doc: StrategyDoc = { ...p.doc, bets: p.doc.bets.map((b) => (b.key === bet.key ? { ...b, topics: b.topics.map((t, k) => ({ ...next.topics[k], week: t.week })), expect: next.expect } : b)) };
  doc.needs = needsOf(doc.bets);
  // El tema cambiado cuenta como quitado: si luego se rehace el reparto, no vuelve.
  doc.not = [...doc.not.filter((n) => n.title !== title), ...(topic.key.startsWith('manual:') || topic.title === title ? [] : [{ title: topic.title, reason: DROPPED_TOPIC }])];
  await save(tenantId, projectId, p, { doc });
  return p.id;
}
