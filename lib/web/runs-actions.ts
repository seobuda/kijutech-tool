'use server';

// Trabajos de Brain en webs: lo que decide una persona. Todo cambia la web de un cliente, así que todo pide el permiso `seo`.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import type { ExecBy } from '@/lib/core/executions';
import { publicError } from '@/lib/errors';
import { projectWebUrl } from '@/lib/core/project-web';
import { ajustarWeb, comprobarConexion, marcarPruebas, marcarSinWordPress, prepararConexion } from '@/lib/web/runs/conectar';
import { aceptar, aprobar, cancelar, corregir, deshacerTodo, deshacerUno, pausar, seguir } from '@/lib/web/runs/motor';
import { ensayar } from '@/lib/web/runs/ensayos';
import { WebError } from '@/lib/web/store';

type Res = { ok: true; message: string } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;
const lista = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 300) : []);

async function hacer(permiso: ReturnType<typeof requirePermission>, ids: string[], fn: (tenantId: string, by: ExecBy) => Promise<string>, fallo: string): Promise<Res> {
  try {
    const user = await permiso;
    if (ids.some((x) => !UUID.test(x))) return { ok: false, error: 'No lo encuentro. Recarga la página.' };
    const message = await fn(user.tenantId, { name: user.name ?? user.email, userId: user.id });
    revalidatePath('/dashboard/webs', 'layout');
    revalidatePath('/dashboard/seo', 'layout');
    revalidatePath('/dashboard/projects', 'layout');
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: e instanceof WebError ? e.userMessage : publicError(e, fallo) };
  }
}

export async function aprobarTrabajoAction(id: string, huella: string, quitar: string[]): Promise<Res> {
  return hacer(requirePermission('seo'), [id], async (t, by) => { await aprobar(t, id, String(huella), lista(quitar), by); return 'Aprobado. Brain lo está publicando.'; }, 'No se pudo aprobar');
}
export async function aceptarTrabajoAction(id: string, vistos: string[]): Promise<Res> {
  return hacer(requirePermission('seo'), [id], async (t, by) => { await aceptar(t, id, lista(vistos), by); return 'Revisado.'; }, 'No se pudo guardar');
}
export async function seguirTrabajoAction(id: string): Promise<Res> {
  return hacer(requirePermission('seo'), [id], async (t, by) => { await seguir(t, id, by); return 'Brain sigue.'; }, 'No se pudo seguir');
}
export async function pausarTrabajoAction(id: string): Promise<Res> {
  return hacer(requirePermission('seo'), [id], async (t, by) => { await pausar(t, id, by); return 'Parado.'; }, 'No se pudo parar');
}
export async function cancelarTrabajoAction(id: string): Promise<Res> {
  return hacer(requirePermission('seo'), [id], async (t, by) => { await cancelar(t, id, by); return 'Hecho.'; }, 'No se pudo cancelar');
}
export async function deshacerTrabajoAction(id: string): Promise<Res> {
  return hacer(requirePermission('seo'), [id], async (t, by) => { await deshacerTodo(t, id, by); return 'Brain lo está dejando como estaba.'; }, 'No se pudo deshacer');
}
export async function deshacerCambioAction(id: string, itemId: string): Promise<Res> {
  return hacer(requirePermission('seo'), [id, itemId], async (t, by) => {
    if (!(await deshacerUno(t, id, itemId, by))) throw new WebError('No se ha podido dejar como estaba. El motivo está en la página.');
    return 'La página está como antes.';
  }, 'No se pudo deshacer');
}
export async function corregirCambioAction(id: string, itemId: string, nota: string): Promise<Res> {
  return hacer(requirePermission('seo'), [id, itemId], async (t, by) => { await corregir(t, id, itemId, String(nota ?? ''), by); return 'Brain lo está repitiendo.'; }, 'No se pudo repetir');
}

export async function noEsWordPressAction(projectId: string, no = true): Promise<Res> {
  return hacer(requirePermission('seo'), [projectId], async (t, by) => { await marcarSinWordPress(t, projectId, await projectWebUrl(t, projectId), by.name, no !== false); return no !== false ? 'Apuntado. Sus tareas se hacen a mano.' : 'Hecho. Ya puedes conectarla.'; }, 'No se pudo guardar');
}

/** El código se enseña una vez. */
export async function prepararConexionAction(projectId: string): Promise<{ ok: true; siteId: string; codigo: string } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('seo');
    if (!UUID.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    return { ok: true, ...(await prepararConexion(user.tenantId, projectId, await projectWebUrl(user.tenantId, projectId), user.name ?? user.email)) };
  } catch (e) {
    return { ok: false, error: e instanceof WebError ? e.userMessage : publicError(e, 'No se pudo generar el código') };
  }
}
/** Abre la web a lo que aún no está probado: solo un administrador. */
export async function webDePruebasAction(siteId: string, si: boolean): Promise<Res> {
  return hacer(requirePermission('admin'), [siteId], async (t, by) => { await marcarPruebas(t, siteId, si === true, by.name); return si === true ? 'Es una web de pruebas.' : 'Ya no es una web de pruebas.'; }, 'No se pudo guardar');
}
/** Encarga cualquier trabajo a una web de pruebas: solo un administrador. */
export async function ensayarAction(siteId: string, receta: string, datos: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  let id = '';
  const r = await hacer(requirePermission('admin'), [siteId], async (t, by) => { id = await ensayar(t, siteId, String(receta), String(datos), by); return 'Encargado.'; }, 'No se pudo encargar');
  return r.ok ? { ok: true, id } : r;
}
export async function comprobarConexionAction(siteId: string): Promise<Res> {
  return hacer(requirePermission('seo'), [siteId], async (t, by) => { const e = await comprobarConexion(t, siteId, by.name); return `Conectada con «${e.nombre}».`; }, 'No se pudo comprobar');
}
export async function ajustarWebAction(siteId: string, activa: boolean, apagadas: string[]): Promise<Res> {
  return hacer(requirePermission('seo'), [siteId], async (t, by) => { await ajustarWeb(t, siteId, { activa: activa === true, apagadas: lista(apagadas) }, by.name); return 'Guardado.'; }, 'No se pudo guardar');
}
