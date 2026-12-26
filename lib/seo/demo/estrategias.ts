import 'server-only';

// SEO v2 · estrategias de la cuenta DEMO (26 dic 2026): una por decidir con reseñas en marcha, una activa en la semana 7 con una
// apuesta bien y otra sin señales, y un historial con tres leídas y una cerrada. La propuesta, el cambio, los avisos, los cierres y
// la lectura salen de las funciones de verdad; solo se escribe a mano lo que ya habría pasado (trabajos hechos y sus fechas).
import { and, eq, inArray } from 'drizzle-orm';
import { clientGoals } from '@/lib/core/capabilities';
import { DEMO_SLUG, demoEnabled } from '@/lib/core/demo';
import { db } from '@/lib/db/drizzle';
import { interventions, seoCycleLines, seoCycles, seoCycleSlots, seoPlanItems, seoStrategyProposals, seoStrategyVersions, seoTasks, tenants, type StrategyDoc, type StrategyGoal } from '@/lib/db/schema';
import { proposeChange } from '@/lib/seo/estrategia/cambio';
import { closeCycle, readDue } from '@/lib/seo/estrategia/cierre';
import { strategyFigures } from '@/lib/seo/estrategia/cifras';
import { addNeed, seedNeeds } from '@/lib/seo/estrategia/necesidades';
import { addNote, answerNote } from '@/lib/seo/estrategia/notas';
import { saveGoal } from '@/lib/seo/estrategia/objetivo';
import { followUp } from '@/lib/seo/estrategia/pasada';
import { PLAYBOOKS, reserveHours, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { betOf, proposeStrategy } from '@/lib/seo/estrategia/propuesta';
import { inline, needsOf, strategyName, type PoolTopic } from '@/lib/seo/estrategia/propuesta-rules';
import { addVersion } from '@/lib/seo/estrategia/versiones';
import { addReading, markDelivered, startReviewProgram } from '@/lib/seo/resenas/programa';
import { addDays } from '@/lib/seo/tareas/rules';

const BY = 'Dirección (DEMO)';
const at = (day: string) => new Date(`${day}T10:00:00Z`);
export type Work = { title: string; keyword: string | null; url: string; week: number; done: boolean; measured?: 'funciono' | 'no_funciono' | 'no_concluyente' };
export type Ctx = { tenantId: string; projectId: string; clientId: string; hours: number; today: string; userId: number; assignee: string };

/** Todo lo de aquí escribe trabajos con fecha pasada: solo en la cuenta DEMO. */
async function onlyDemo(c: Ctx): Promise<void> {
  const [t] = await db.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, c.tenantId)).limit(1);
  if (!demoEnabled() || t?.slug !== DEMO_SLUG) throw new Error('Las estrategias DEMO solo se siembran en la cuenta DEMO');
}

/** Objetivo del cliente. Sin Estrategia conectada (pruebas sueltas) va solo dentro del documento. */
async function goalFor(c: Ctx, g: { title: string; baseline: number; low: number; target: number; high: number; dueOn: string }): Promise<StrategyGoal> {
  const own = { objectiveId: null, provisional: false, kpiKey: null, ...g };
  return clientGoals() ? saveGoal(c.tenantId, c.projectId, own, BY, c.userId) : own;
}

type Plan = { seq: number; startsOn: string; status: 'activo' | 'cerrado'; goal: StrategyGoal; bets: { playbook: PlaybookKey; works: Work[] }[] };
/** Una estrategia ya aprobada, con su documento, sus trabajos y lo que se hizo de ellos. */
async function insertStrategy(c: Ctx, p: Plan): Promise<{ cycleId: string; lines: Record<string, string> }> {
  const { tenantId, projectId } = c;
  const endsOn = addDays(p.startsOn, 90);
  const baseline = await strategyFigures(tenantId, projectId, at(p.startsOn));
  const clicks = baseline.find((f) => f.key === 'clics')?.value ?? null;
  const bets = p.bets.map((b) => {
    const topics: PoolTopic[] = b.works.map((w, n) => ({ key: `demo:${b.playbook}:${n}`, title: w.title, keyword: w.keyword, topicKey: null, targetUrl: w.url, findingIds: [], why: 'Elegido con los datos inventados de la DEMO.', week: null }));
    const bet = betOf({ playbook: b.playbook, topics, hours: PLAYBOOKS[b.playbook].hoursPerUnit * topics.length, masterItemId: null, masterTitle: null, carriedFrom: null, params: {}, units: null }, { startsOn: p.startsOn, months: 3, clicks, brandSplit: true });
    return { ...bet, topics: bet.topics.map((t, n) => ({ ...t, week: addDays(p.startsOn, b.works[n].week * 7) })) };
  });
  const used = bets.reduce((a, b) => a + b.hours, 0);
  const name = strategyName(p.startsOn, 3);
  const doc: StrategyDoc = {
    schema: 1, name, startsOn: p.startsOn, endsOn, months: 3, caseKey: 'estancada', caseWhy: 'La web ya sale en Google, pero lleva meses sin avanzar.',
    summary: `${bets.length} apuestas: ${bets.map((b) => inline(b.title)).join(', ')}.`, goal: p.goal, baseline, bets, spare: [],
    not: [{ title: 'Conseguir enlaces', reason: 'Primero, lo que ya está cerca.' }], areas: [], needs: needsOf(bets), risks: ['Una actualización de Google puede mover los resultados.'],
    changeIf: ['Si el trabajo está hecho y no hay señales en el doble de su plazo, se propone cambiar esa apuesta.'], recommendations: [],
    hours: { monthly: c.hours, total: c.hours * 3, bets: used, reserve: reserveHours(c.hours, 3), recommendations: 0 }, cost: { aiUsd: 0, dataUsd: 0, note: 'Datos simulados: sin gasto.' }, learning: [], generatedAt: at(addDays(p.startsOn, -5)).toISOString()
  };
  const signed = at(addDays(p.startsOn, -3));
  const out = await db.transaction(async (tx) => {
    const [cy] = await tx.insert(seoCycles).values({ tenantId, projectId, seq: p.seq, kind: 'estrategia', name, periodMonths: 3, startsOn: p.startsOn, endsOn, status: p.status, monthlyHours: c.hours.toFixed(1), approvalMode: 'lote_admin', objectiveId: p.goal.objectiveId, createdBy: 'Brain', approvedBy: BY, approvedAt: signed, closedAt: p.status === 'cerrado' ? at(addDays(endsOn, 1)) : null }).returning();
    const lines: Record<string, string> = {};
    for (const [sort, b] of p.bets.entries()) {
      const pb = PLAYBOOKS[b.playbook];
      const [line] = await tx.insert(seoCycleLines).values({ tenantId, cycleId: cy.id, projectId, playbook: b.playbook, params: bets[sort].params, technique: pb.technique, hoursBudget: bets[sort].hours.toFixed(1), sort }).returning();
      lines[b.playbook] = line.id;
      for (const [k, w] of b.works.entries()) {
        const week = addDays(p.startsOn, w.week * 7);
        const doneAt = at(week);
        const hours = pb.hoursPerUnit.toFixed(1);
        // Lo de esta semana y la próxima ya está encargado, con una referencia inventada que no lleva a ClickUp; lo demás espera su semana.
        const ordered = !w.done && week <= addDays(c.today, 7);
        let itemId: string | null = null;
        if (w.done || ordered) {
          const [item] = await tx.insert(seoPlanItems).values({ tenantId, projectId, planKey: `demo:est:${p.seq}:${b.playbook}:${k}`, title: w.title, description: `${w.title} (dato inventado de la DEMO).`, technique: pb.technique, status: w.done ? 'hecha' : 'aprobada', estHours: hours, urls: [w.url], priority: 2, score: 60, evidence: {}, hypothesis: { metric: 'clics', windowDays: 56 }, cycleLineId: line.id, requestRef: ordered ? `demo:encargo:${p.seq}:${b.playbook}:${k}` : null, decidedBy: BY, decidedAt: signed, updatedAt: w.done ? doneAt : signed }).returning({ id: seoPlanItems.id });
          itemId = item.id;
        }
        await tx.insert(seoCycleSlots).values({ tenantId, cycleId: cy.id, lineId: line.id, projectId, dueWeek: week, n: k + 1, title: w.title, role: pb.role, estHours: hours, status: w.done ? 'hecho' : ordered ? 'encargado' : 'aprobado', planItemId: itemId, keyword: w.keyword, targetUrl: w.url, approvedBy: BY, approvedAt: signed, updatedAt: w.done ? doneAt : signed });
        if (!w.done || !itemId) continue;
        await tx.insert(seoTasks).values({ tenantId, projectId, dedupeKey: `plan:${itemId}`, origin: 'plan', originRef: itemId, title: w.title, why: bets[sort].why, gain: bets[sort].expect.text, steps: bets[sort].how, doneWhen: bets[sort].checkedBy, minutes: Math.round(pb.hoursPerUnit * 60), actualMinutes: Math.round(pb.hoursPerUnit * 60 * (k % 2 ? 1.2 : 0.9)), assigneeId: c.assignee, status: 'verificada', cycleLineId: line.id, doneAt, createdAt: signed, updatedAt: doneAt });
        await tx.insert(interventions).values({ tenantId, clientId: c.clientId, projectId, domain: 'seo', technique: pb.technique, urls: [w.url], source: 'seo.plan', sourceRef: itemId, status: 'hecha', doneAt, hypothesis: { metric: 'clics', windowDays: 56 }, outcome: w.measured ? { verdict: w.measured, checkpoints: [{ days: 56, verdict: w.measured, valid: true, confounders: [], effectPct: w.measured === 'funciono' ? 18 : w.measured === 'no_funciono' ? -9 : 1 }] } : null, measuredAt: w.measured ? at(addDays(week, 59)) : null, createdBy: 'DEMO' });
      }
    }
    await addVersion(tx, { tenantId, projectId, cycleId: cy.id, kind: 'aprobada', doc, summary: `Aprobada: ${bets.map((b) => b.title).join(' y ')}.`, by: BY });
    await tx.insert(seoStrategyProposals).values({ tenantId, projectId, kind: p.seq === 1 ? 'inicial' : 'siguiente', status: 'aprobada', startsOn: p.startsOn, doc, objectiveId: p.goal.objectiveId, cycleId: cy.id, decidedBy: BY, decidedAt: signed, createdAt: at(addDays(p.startsOn, -5)), updatedAt: signed });
    if (p.status === 'activo') await seedNeeds(tx, { tenantId, projectId, cycleId: cy.id, startsOn: p.startsOn, needs: doc.needs, by: BY });
    await tx.update(seoStrategyVersions).set({ createdAt: signed }).where(eq(seoStrategyVersions.cycleId, cy.id));
    return { cycleId: cy.id, lines };
  });
  return out;
}

/** Una propuesta por decidir y las reseñas ya en marcha (recomendación aparte). */
export async function seedProposal(c: Ctx): Promise<void> {
  await onlyDemo(c);
  await goalFor(c, { title: 'Más solicitudes de primera visita', baseline: 14, low: 17, target: 20, high: 24, dueOn: addDays(c.today, 180) });
  const began = addDays(c.today, -63);
  for (const [days, votes, rating] of [[-153, 24, 4.4], [-108, 27, 4.4]] as const) await addReading(c.tenantId, c.projectId, { votes, rating, takenOn: addDays(c.today, days) }, BY);
  await startReviewProgram(c.tenantId, c.projectId, BY, { votes: 31, rating: 4.5, reviewUrl: 'https://g.page/r/demo-arrayan/review' }, at(began));
  await markDelivered(c.tenantId, c.projectId, BY, at(addDays(began, 2)));
  for (const [days, votes, rating] of [[-35, 41, 4.6], [-7, 52, 4.7]] as const) await addReading(c.tenantId, c.projectId, { votes, rating, takenOn: addDays(c.today, days) }, BY);
  await proposeStrategy(c.tenantId, c.projectId, 'Brain', { kind: 'inicial' });
}

/** Semana 7: la primera apuesta se nota, la segunda no; un cambio y una duda esperan respuesta. */
export async function seedActive(c: Ctx, startsOn: string, bets: Plan['bets']): Promise<string> {
  await onlyDemo(c);
  const goal = await goalFor(c, { title: 'Más peticiones de presupuesto', baseline: 9, low: 11, target: 13, high: 16, dueOn: addDays(startsOn, 180) });
  const s = await insertStrategy(c, { seq: 1, startsOn, status: 'activo', goal, bets });
  await addNeed(c.tenantId, c.projectId, { title: 'Fotos de las tres últimas reformas', dueOn: addDays(c.today, -9), bet: bets[0].playbook, required: true }, BY);
  const asked = await addNote(c.tenantId, c.projectId, { bet: bets[0].playbook, body: '¿Puedo cambiar también el título de la página o solo el texto?' }, { name: 'Jesús (DEMO)', userId: c.userId });
  await answerNote(c.tenantId, c.projectId, asked, 'También el título. Guarda el anterior por si hay que volver.', BY);
  await addNote(c.tenantId, c.projectId, { bet: bets[1].playbook, body: 'Los enlaces ya están puestos y no se mueve nada. ¿Sigo con las páginas que faltan?' }, { name: 'Jesús (DEMO)', userId: c.userId });
  await proposeChange(c.tenantId, c.projectId, s.lines[bets[1].playbook], BY, { reason: 'Lo hecho hasta ahora no se nota en Google y Jesús pregunta si seguir.' });
  await followUp(c.tenantId, c.projectId);
  return s.cycleId;
}

/** Trimestres terminados, en orden: los que ya tienen sus seis meses se leen; el último solo se cierra. */
export async function seedHistory(c: Ctx, past: { title: string; startsOn: string; bets: Plan['bets'] }[]): Promise<void> {
  await onlyDemo(c);
  const goal = (title: string, from: string): StrategyGoal => ({ objectiveId: null, provisional: false, title, kpiKey: null, baseline: 6, low: 7, target: 9, high: 11, dueOn: addDays(from, 180) });
  const cycles: { id: string; closed: string }[] = [];
  for (const [n, s] of past.entries()) {
    const { cycleId } = await insertStrategy(c, { seq: n + 1, startsOn: s.startsOn, status: 'cerrado', goal: goal(s.title, s.startsOn), bets: s.bets });
    const closed = addDays(s.startsOn, 91);
    await closeCycle(c.tenantId, cycleId, at(closed));
    cycles.push({ id: cycleId, closed });
  }
  await readDue(c.tenantId, c.projectId);
  for (const x of cycles) await db.update(seoStrategyVersions).set({ createdAt: at(x.closed) }).where(and(eq(seoStrategyVersions.cycleId, x.id), inArray(seoStrategyVersions.kind, ['cierre'])));
}
