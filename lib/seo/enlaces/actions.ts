'use server';

// SEO · acciones de las webs que pueden enlazar al cliente (2 ene 2027). Ninguna escribe a nadie. Permisos en el servidor.
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { anadir, buscar, dar, type Paso } from '@/lib/seo/enlaces/enlaces';

type Res = { ok: true; message?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PASOS: Paso[] = ['enviada', 'recordada', 'descartar', 'repetir', 'comprobar'];

async function con(guard: ReturnType<typeof requirePermission>, projectId: string, fn: (u: { tenantId: string; by: string }) => Promise<Res>): Promise<Res> {
  try {
    const user = await guard;
    const [p] = UUID.test(String(projectId)) ? await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1) : [];
    if (!p) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await fn({ tenantId: user.tenantId, by: user.name || user.email });
    revalidatePath(`/dashboard/projects/${projectId}/autoridad`);
    return r;
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo completar la acción') };
  }
}
export async function anadirWebAction(projectId: string, url: string, relacion: string): Promise<Res> {
  return con(requirePermission('edit'), projectId, (u) => anadir(u.tenantId, projectId, String(url ?? '').slice(0, 2000), String(relacion ?? ''), u.by));
}
export async function buscarWebsAction(projectId: string): Promise<Res> {
  return con(requirePermission('edit'), projectId, (u) => buscar(u.tenantId, projectId, u.by));
}
export async function pasoWebAction(projectId: string, id: string, paso: Paso, donde?: string): Promise<Res> {
  return con(requirePermission('edit'), projectId, async (u) => (UUID.test(String(id)) && PASOS.includes(paso) ? dar(u.tenantId, projectId, id, paso, donde ? String(donde).slice(0, 2000) : undefined) : { ok: false, error: 'No se pudo completar la acción' }));
}
