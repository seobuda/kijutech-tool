import 'server-only';

// Estrategia SEO · resumen para el cliente (26 dic 2026): reúne los datos de la estrategia activa (o la última terminada) y
// redacta con reglas, sin IA. No envía nada.
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoClientNeeds, seoCycles } from '@/lib/db/schema';
import { betFacts, docsOf } from '@/lib/seo/estrategia/cierre';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { composeSummary } from '@/lib/seo/estrategia/resumen-cliente-rules';
import { getReviewProgram } from '@/lib/seo/resenas/programa';

/** Texto llano para copiar y enviar a mano. Sin costes, horas internas ni promesas. */
export async function clientSummary(tenantId: string, projectId: string, now = new Date()): Promise<string> {
  const [p] = await db.select({ name: projects.name, client: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
  const cycles = await db.select().from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), inArray(seoCycles.status, ['activo', 'cerrado', 'leido']))).orderBy(desc(seoCycles.seq)).limit(5);
  const c = cycles.find((x) => x.status === 'activo') ?? cycles[0];
  if (!c) throw new StrategyError('Aún no hay una estrategia aprobada que contar.');
  const docs = await docsOf(tenantId, c.id);
  const doc = docs[0] ?? null;
  const today = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const [facts, needs, reviews] = await Promise.all([
    betFacts(tenantId, c, docs, today),
    db.select({ title: seoClientNeeds.title }).from(seoClientNeeds).where(and(eq(seoClientNeeds.tenantId, tenantId), eq(seoClientNeeds.projectId, projectId), eq(seoClientNeeds.cycleId, c.id), eq(seoClientNeeds.status, 'pendiente'))).orderBy(asc(seoClientNeeds.dueOn)),
    getReviewProgram(tenantId, projectId).catch(() => null)
  ]);
  return composeSummary({
    client: p.client ?? p.name,
    startsOn: c.startsOn,
    endsOn: c.extendedUntil ?? c.endsOn,
    finished: c.status !== 'activo',
    goal: doc?.goal ? { title: doc.goal.title, provisional: doc.goal.provisional } : null,
    bets: facts.filter((f) => f.line.status === 'activa').map((f) => ({ title: PLAYBOOKS[f.line.playbook as PlaybookKey]?.label ?? f.title, done: f.work.done, planned: f.work.planned, signal: f.signal })),
    needs: needs.map((n) => n.title),
    reviews: reviews?.clientText ?? null
  });
}
