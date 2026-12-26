import 'server-only';

// Estrategia SEO · lo que debe el cliente (26 dic 2026). Nace al aprobar la estrategia (seedNeeds) y lo mantiene quien la lleva. El
// aviso de lo vencido es de seguimiento (avisos.ts). No envía nada al cliente.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, like, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoClientNeeds, seoCycles, type StrategyNeed } from '@/lib/db/schema';
import { StrategyError, type NeedView } from '@/lib/seo/estrategia/contrato';
import { assertProject } from '@/lib/seo/estrategia/notas';
import { addDays, madridToday } from '@/lib/seo/tareas/rules';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const MANUAL = 'manual:';
export type NeedStatus = 'pendiente' | 'recibido' | 'descartado';

/** Lo de la estrategia activa, lo que no es de ninguna y lo que añadió una persona y sigue pendiente: primero lo pendiente, por fecha. */
export async function listNeeds(tenantId: string, projectId: string): Promise<NeedView[]> {
  await assertProject(tenantId, projectId);
  const rows = await db
    .select({ n: seoClientNeeds })
    .from(seoClientNeeds)
    .leftJoin(seoCycles, eq(seoCycles.id, seoClientNeeds.cycleId))
    .where(and(eq(seoClientNeeds.tenantId, tenantId), eq(seoClientNeeds.projectId, projectId), or(isNull(seoClientNeeds.cycleId), eq(seoCycles.status, 'activo'), and(eq(seoClientNeeds.status, 'pendiente'), like(seoClientNeeds.needKey, `${MANUAL}%`)))))
    .orderBy(sql`${seoClientNeeds.status} <> 'pendiente'`, sql`${seoClientNeeds.dueOn} ASC NULLS LAST`, asc(seoClientNeeds.createdAt));
  return rows.map(({ n }) => ({ id: n.id, bet: n.bet, title: n.title, detail: n.detail, required: n.required, dueOn: n.dueOn, status: n.status, note: n.note }));
}

/** El viernes de la semana en que hace falta. La semana 1 es la del inicio (que cae en lunes). */
export const needDue = (startsOn: string, week: number): string => (week < 1 ? startsOn : addDays(startsOn, week * 7 - 3));

/** Al aprobar, en su transacción y con el ciclo ya creado. Repetirlo no duplica ni pisa lo que ya se marcó. */
export async function seedNeeds(tx: Tx, i: { tenantId: string; projectId: string; cycleId: string; startsOn: string; needs: StrategyNeed[]; by: string }): Promise<number> {
  if (!i.cycleId) throw new Error('seedNeeds necesita el ciclo');
  if (!i.needs.length) return 0;
  const rows = await tx
    .insert(seoClientNeeds)
    .values(i.needs.map((n) => ({ tenantId: i.tenantId, projectId: i.projectId, cycleId: i.cycleId, needKey: n.key.slice(0, 80), bet: n.bet?.slice(0, 40) ?? null, title: n.title.slice(0, 200), detail: n.detail, required: n.required, dueOn: needDue(i.startsOn, n.dueWeek), byName: i.by.slice(0, 120) })))
    .onConflictDoNothing()
    .returning({ id: seoClientNeeds.id });
  return rows.length;
}

const validDay = (d: string | null | undefined): string | null => {
  if (!d) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || d > addDays(madridToday(), 730)) throw new StrategyError('La fecha no es válida.');
  return d;
};

export async function setNeed(tenantId: string, projectId: string, needId: string, input: { status?: NeedStatus; note?: string | null; dueOn?: string | null }, by: string): Promise<void> {
  if (input.status && !['pendiente', 'recibido', 'descartado'].includes(input.status)) throw new StrategyError('Estado no válido.');
  const r = await db
    .update(seoClientNeeds)
    .set({
      ...(input.status ? { status: input.status, resolvedAt: input.status === 'pendiente' ? null : new Date() } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim().slice(0, 1000) || null } : {}),
      ...(input.dueOn !== undefined ? { dueOn: validDay(input.dueOn) } : {}),
      byName: by.slice(0, 120),
      updatedAt: new Date()
    })
    .where(and(eq(seoClientNeeds.id, needId), eq(seoClientNeeds.tenantId, tenantId), eq(seoClientNeeds.projectId, projectId)))
    .returning({ id: seoClientNeeds.id });
  if (!r.length) throw new StrategyError('No se encontró lo que se pide al cliente.');
}

/** Lo que añade una persona. Se engancha a la estrategia activa, si la hay. */
export async function addNeed(tenantId: string, projectId: string, input: { title: string; dueOn?: string | null; detail?: string | null; bet?: string | null; required?: boolean }, by: string): Promise<string> {
  await assertProject(tenantId, projectId);
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length < 3 || title.length > 200) throw new StrategyError('Di qué hace falta, en 200 letras como mucho.');
  const dueOn = validDay(input.dueOn);
  const [cycle] = await db.select({ id: seoCycles.id }).from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).limit(1);
  const [row] = await db.insert(seoClientNeeds).values({ tenantId, projectId, cycleId: cycle?.id ?? null, needKey: `${MANUAL}${randomUUID()}`, bet: input.bet?.trim().slice(0, 40) || null, title, detail: input.detail?.trim().slice(0, 2000) || null, required: input.required ?? true, dueOn, byName: by.slice(0, 120) }).returning({ id: seoClientNeeds.id });
  return row.id;
}
