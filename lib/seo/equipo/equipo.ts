import 'server-only';

// SEO v2 · quién lleva qué (26 dic 2026). Las personas son fichas de equipo del núcleo (teamDirectory); SEO solo guarda su id.
// Orden: responsable del proyecto → responsable del servicio en la ficha del cliente → sin asignar.
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoProjectSettings, seoTaskEvents, seoTasks, type SeoProjectSettings } from '@/lib/db/schema';
import { isDemoTenant } from '@/lib/core/demo';
import { teamDirectory, workSource, type TeamPerson } from '@/lib/core/capabilities';

export type Person = { id: string; name: string; userId: number | null };

export async function teamPeople(tenantId: string): Promise<Person[]> {
  const list: TeamPerson[] = (await teamDirectory()?.people(tenantId).catch(() => [])) ?? [];
  return list.map((p) => ({ id: p.profileId, name: p.name, userId: p.userId })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
export async function personOfUser(tenantId: string, userId: number): Promise<Person | null> {
  return (await teamPeople(tenantId)).find((p) => p.userId === userId) ?? null;
}

export const DEFAULT_SETTINGS = { seoAssigneeId: null, articlesAssigneeId: null, imageProvider: 'ninguno', imageBudgetUsd: '0', autoDraft: false } as const;
export async function projectSettings(tenantId: string, projectIds: string[]): Promise<Map<string, SeoProjectSettings>> {
  if (!projectIds.length) return new Map();
  const rows = await db.select().from(seoProjectSettings).where(and(eq(seoProjectSettings.tenantId, tenantId), inArray(seoProjectSettings.projectId, projectIds)));
  return new Map(rows.map((r) => [r.projectId, r]));
}

/** Responsable de SEO y de artículos de un proyecto, con el de la ficha del cliente como respaldo. */
export async function responsibles(tenantId: string, projectId: string): Promise<{ seo: string | null; articles: string | null }> {
  const s = (await projectSettings(tenantId, [projectId])).get(projectId);
  let fallback: string | null = null;
  if (!s?.seoAssigneeId) {
    const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
    const member = p?.clientId ? (await workSource()?.taskOptions?.(tenantId, p.clientId, 'seo').catch(() => null))?.defaults.assigneeId : null;
    if (member) fallback = ((await teamDirectory()?.people(tenantId).catch(() => [])) ?? []).find((x) => x.clickupUserId === member)?.profileId ?? null;
  }
  const seo = s?.seoAssigneeId ?? fallback;
  return { seo, articles: s?.articlesAssigneeId ?? seo };
}

/** Id en la herramienta de tareas de quien lleva el SEO o los artículos. Nulo: sin responsable, o sin cuenta allí. */
export async function clickupOf(tenantId: string, projectId: string, what: 'seo' | 'articles'): Promise<string | null> {
  const id = (await responsibles(tenantId, projectId))[what];
  if (!id) return null;
  return ((await teamDirectory()?.people(tenantId).catch(() => [])) ?? []).find((p) => p.profileId === id)?.clickupUserId ?? null;
}

export type SettingsInput = { seoAssigneeId: string | null; articlesAssigneeId: string | null; imageProvider: string; imageBudgetUsd: number; autoDraft: boolean };
export async function saveProjectSettings(tenantId: string, projectId: string, input: SettingsInput, by: string): Promise<{ ok: boolean; error?: string; /** Tareas que cambian de responsable. */ moved?: number }> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return { ok: false, error: 'Proyecto no encontrado' };
  const ids = new Set((await teamPeople(tenantId)).map((x) => x.id));
  for (const a of [input.seoAssigneeId, input.articlesAssigneeId]) if (a && !ids.has(a)) return { ok: false, error: 'Esa persona no está en el equipo' };
  if (!['ninguno', 'gemini', 'simulado'].includes(input.imageProvider)) return { ok: false, error: 'Proveedor de imágenes no válido' };
  if (input.imageProvider === 'simulado' && !(await isDemoTenant(tenantId))) return { ok: false, error: 'Las imágenes simuladas solo existen en la cuenta DEMO' };
  if (!(input.imageBudgetUsd >= 0 && input.imageBudgetUsd <= 200)) return { ok: false, error: 'El tope va de 0 a 200 $ al mes' };
  const values = { ...input, imageBudgetUsd: input.imageBudgetUsd.toFixed(2), updatedBy: by.slice(0, 120), updatedAt: new Date() };
  await db.insert(seoProjectSettings).values({ projectId, tenantId, ...values }).onConflictDoUpdate({ target: seoProjectSettings.projectId, set: values });
  // Las tareas abiertas que nadie repartió a mano pasan al responsable nuevo. Las de artículos con responsable propio, no.
  const who = await responsibles(tenantId, projectId);
  const own = sql`EXISTS (SELECT 1 FROM seo_articles a WHERE a.id::text = ${seoTasks.originRef} AND a.assignee_id IS NOT NULL)`;
  let moved = 0;
  for (const [id, mine] of [[who.seo, sql`${seoTasks.origin} <> 'articulo'`], [who.articles, sql`${seoTasks.origin} = 'articulo' AND NOT ${own}`]] as const) {
    if (!id) continue;
    const rows = await db.update(seoTasks).set({ assigneeId: id, updatedAt: new Date() }).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), inArray(seoTasks.status, ['pendiente', 'esperando']), isNull(seoTasks.assignedBy), sql`${seoTasks.assigneeId} IS DISTINCT FROM ${id}::uuid`, mine)).returning({ id: seoTasks.id });
    if (rows.length) await db.insert(seoTaskEvents).values(rows.map((t) => ({ tenantId, taskId: t.id, kind: 'asignada', byName: by.slice(0, 120), note: 'Cambió el responsable en Ajustes' })));
    moved += rows.length;
  }
  return { ok: true, moved };
}
