import 'server-only';

// SEO · «Que lo vea Enric» (30 dic 2026): la tarea pasa a quien dirige, con la pregunta y un aviso. Al contestar, vuelve a quien la pidió.
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoTaskEvents } from '@/lib/db/schema';
import { teamDirectory, telegramOutbound } from '@/lib/core/capabilities';
import { teamPeople, type Person } from '@/lib/seo/equipo/equipo';
import { answerTask, assignTask, getTask } from '@/lib/seo/tareas/tareas';

type By = { name: string; userId: number };
type Res = { ok: boolean; error?: string; projectId?: string; aviso?: boolean };
/** Quien dirige, si tiene ficha en el equipo. */
export async function quienDirige(tenantId: string): Promise<Person | null> {
  const [dueno, people] = await Promise.all([teamDirectory()?.owner(tenantId).catch(() => null), teamDirectory()?.people(tenantId).catch(() => [])]);
  const p = dueno && (people ?? []).find((x) => x.clickupUserId === dueno.clickupUserId || (dueno.userId != null && x.userId === dueno.userId));
  return p ? { id: p.profileId, name: p.name, userId: p.userId } : null;
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function pedirADireccion(tenantId: string, taskId: string, nota: string, by: By): Promise<Res> {
  const d = await quienDirige(tenantId);
  if (!d) return { ok: false, error: 'No sé quién dirige: revisa el equipo en Equipo → Tareas y jornada.' };
  const t = await getTask(tenantId, taskId);
  if (!t) return { ok: false, error: 'Tarea no encontrada' };
  const r = await answerTask(tenantId, taskId, { kind: 'esperar', reason: 'atascado', note: nota }, by);
  if (!r.ok) return r;
  await assignTask(tenantId, taskId, d.id, by);
  // Un aviso que no sale no deshace la petición: la tarea ya está en su lista.
  const url = process.env.BASE_URL ? `${process.env.BASE_URL.replace(/\/+$/, '')}/dashboard/projects/${t.projectId}/tareas?tarea=${taskId}` : null;
  const aviso = await telegramOutbound()
    ?.notifyOwner(tenantId, `seo.direccion:${taskId}:${Date.now()}`, `<b>${esc(by.name)} necesita que lo veas</b>\n${esc(t.projectName)} · ${esc(t.title)}\n«${esc(nota.trim().slice(0, 500))}»${url ? `\n<a href="${esc(url)}">Abrir la tarea</a>` : ''}`)
    .then(() => true, (e) => { console.error('[seo] aviso a dirección:', e instanceof Error ? e.message : e); return false; });
  return { ok: true, projectId: r.projectId, aviso: aviso === true };
}

/** Contestada la duda, la tarea vuelve a quien preguntó, si se la había pasado a otra persona. */
export async function devolverA(tenantId: string, taskId: string, by: By): Promise<void> {
  const [e] = await db.select({ userId: seoTaskEvents.userId }).from(seoTaskEvents).where(and(eq(seoTaskEvents.tenantId, tenantId), eq(seoTaskEvents.taskId, taskId), eq(seoTaskEvents.kind, 'atascado'))).orderBy(desc(seoTaskEvents.createdAt)).limit(1);
  const [t, d, people] = await Promise.all([getTask(tenantId, taskId), quienDirige(tenantId), teamPeople(tenantId)]);
  const p = people.find((x) => x.userId != null && x.userId === e?.userId);
  if (t && p && d && t.assigneeId === d.id && p.id !== d.id) await assignTask(tenantId, taskId, p.id, by);
}
