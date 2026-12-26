import 'server-only';

// Estrategia SEO · dudas (26 dic 2026). Las deja cualquier editor y las contesta un administrador (lo comprueba la acción). Se
// enganchan solas a la estrategia activa o, si no hay, a la propuesta por decidir.
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoCycles, seoStrategyNotes, seoStrategyProposals } from '@/lib/db/schema';
import { StrategyError, type NoteView } from '@/lib/seo/estrategia/contrato';

export async function assertProject(tenantId: string, projectId: string): Promise<void> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
}

/** Las más recientes primero; las que esperan respuesta, arriba. */
export async function listNotes(tenantId: string, projectId: string): Promise<NoteView[]> {
  await assertProject(tenantId, projectId);
  const rows = await db.select().from(seoStrategyNotes).where(and(eq(seoStrategyNotes.tenantId, tenantId), eq(seoStrategyNotes.projectId, projectId))).orderBy(desc(isNull(seoStrategyNotes.answer)), desc(seoStrategyNotes.createdAt)).limit(100);
  return rows.map((n) => ({ id: n.id, bet: n.bet, body: n.body, byName: n.byName, answer: n.answer, answeredBy: n.answeredBy, createdAt: n.createdAt.toISOString(), answeredAt: n.answeredAt?.toISOString() ?? null }));
}

const text = (raw: string, error: string) => {
  const t = typeof raw === 'string' ? raw.trim() : '';
  if (t.length < 3) throw new StrategyError(error);
  if (t.length > 2000) throw new StrategyError('Es demasiado largo: 2.000 letras como mucho.');
  return t;
};

export async function addNote(tenantId: string, projectId: string, input: { bet?: string | null; body: string }, by: { name: string; userId: number }): Promise<string> {
  await assertProject(tenantId, projectId);
  const body = text(input.body, 'Escribe la duda.');
  const [cycle] = await db.select({ id: seoCycles.id }).from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).limit(1);
  const [proposal] = cycle ? [] : await db.select({ id: seoStrategyProposals.id }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), ne(seoStrategyProposals.kind, 'cambio'), inArray(seoStrategyProposals.status, ['pendiente', 'cambios']))).limit(1);
  const [row] = await db.insert(seoStrategyNotes).values({ tenantId, projectId, cycleId: cycle?.id ?? null, proposalId: proposal?.id ?? null, bet: input.bet?.trim().slice(0, 40) || null, body, byName: by.name.slice(0, 120), userId: by.userId }).returning({ id: seoStrategyNotes.id });
  return row.id;
}

/** Contestar otra vez corrige la respuesta. */
export async function answerNote(tenantId: string, projectId: string, noteId: string, answer: string, by: string): Promise<void> {
  const body = text(answer, 'Escribe la respuesta.');
  const r = await db.update(seoStrategyNotes).set({ answer: body, answeredBy: by.slice(0, 120), answeredAt: new Date() }).where(and(eq(seoStrategyNotes.id, noteId), eq(seoStrategyNotes.tenantId, tenantId), eq(seoStrategyNotes.projectId, projectId))).returning({ id: seoStrategyNotes.id });
  if (!r.length) throw new StrategyError('Duda no encontrada.');
}
