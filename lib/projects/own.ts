import 'server-only';

// Núcleo: marca de proyecto PROPIO de la agencia (agencia, fase 4 / bloque H, 0106, 11 dic 2026). Toca el núcleo por
// protocolo de decisión (documento de sesión 2026-12-11 «agencia-fase4»): una columna aditiva `projects.is_own`, por
// defecto false. Solo sobre proyectos propios actúan los objetivos y pasos con efecto en webs (crear borradores, la web
// Astro, publicar). Quién puede marcarla lo decide quien llama (Agentes exige al dueño); aquí solo se lee y se escribe.
import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';

export async function isProjectOwn(tenantId: string, projectId: string): Promise<boolean> {
  const [p] = await db.select({ own: projects.isOwn }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.id, projectId))).limit(1);
  return p?.own === true;
}

export async function setProjectOwn(tenantId: string, projectId: string, own: boolean): Promise<boolean> {
  const rows = await db.update(projects).set({ isOwn: own, updatedAt: new Date() }).where(and(eq(projects.tenantId, tenantId), eq(projects.id, projectId))).returning({ id: projects.id });
  return rows.length > 0;
}

/** Proyectos activos de la cuenta con su marca (para elegir cuáles son propios). */
export async function projectsWithOwnFlag(tenantId: string): Promise<{ id: string; name: string; domain: string | null; clientId: string | null; isOwn: boolean; status: string }[]> {
  return db
    .select({ id: projects.id, name: projects.name, domain: projects.domain, clientId: projects.clientId, isOwn: projects.isOwn, status: projects.status })
    .from(projects)
    .where(eq(projects.tenantId, tenantId))
    .orderBy(asc(projects.name));
}
