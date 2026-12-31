'use server';

// SEO · acciones de lo que Brain prepara para copiar (31 dic 2026). Nada sale de Brain. Permisos en el servidor y proyecto de la cuenta.
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { encargar, estadoDeEncargo, ponInformeSolo, type Encargo } from '@/lib/seo/prepara/prepara';
import { MAX_RESENA, sinPersonales, type Estado } from '@/lib/seo/prepara/rules';

type Encargado = { ok: true; id: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_ESTA = { ok: false as const, error: 'Proyecto no encontrado' };

async function propio(tenantId: string, projectId: string): Promise<boolean> {
  if (!UUID.test(String(projectId))) return false;
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  return Boolean(p);
}
async function pide(guard: ReturnType<typeof requirePermission>, projectId: string, encargo: () => Encargo | string): Promise<Encargado> {
  try {
    const user = await guard;
    if (!(await propio(user.tenantId, projectId))) return NO_ESTA;
    const e = encargo();
    return typeof e === 'string' ? { ok: false, error: e } : await encargar(user.tenantId, projectId, e);
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo preparar') };
  }
}

export async function prepararRespuestaAction(projectId: string, input: { texto: string; nota: number; autor?: string }): Promise<Encargado> {
  return pide(requirePermission('edit'), projectId, () => {
    const texto = String(input?.texto ?? '').trim();
    const nota = Number(input?.nota);
    if (texto.length < 3) return 'Pega el texto de la reseña.';
    if (texto.length > MAX_RESENA) return `Es demasiado larga: caben ${MAX_RESENA.toLocaleString('es-ES')} letras.`;
    if (!Number.isInteger(nota) || nota < 1 || nota > 5) return 'Elige de 1 a 5 estrellas.';
    // El nombre solo sirve para quitarlo: ni se guarda ni llega a la IA.
    return { tipo: 'resena', texto: sinPersonales(texto, String(input?.autor ?? '').slice(0, 200)), nota };
  });
}
export async function prepararPublicacionAction(projectId: string, url: string): Promise<Encargado> {
  return pide(requirePermission('edit'), projectId, () => (typeof url === 'string' && /^https?:\/\//.test(url) && url.length < 2000 ? { tipo: 'publicacion', url } : 'Elige una página.'));
}
export async function prepararTrimestreAction(projectId: string): Promise<Encargado> {
  return pide(requirePermission('edit'), projectId, () => ({ tipo: 'trimestre' }));
}
export async function estadoPreparadoAction(projectId: string, id: string): Promise<{ ok: true; estado: Estado } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(String(id)) || !(await propio(user.tenantId, projectId))) return NO_ESTA;
    const estado = await estadoDeEncargo(user.tenantId, projectId, id);
    return estado ? { ok: true, estado } : { ok: false, error: 'Ya no está. Prepáralo otra vez.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo consultar') };
  }
}
/** Encender una automatización es de administración. */
export async function informeSoloAction(projectId: string, on: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('admin');
    if (!(await propio(user.tenantId, projectId))) return NO_ESTA;
    await ponInformeSolo(user.tenantId, projectId, on === true);
    revalidatePath(`/dashboard/projects/${projectId}/vivo`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar') };
  }
}
