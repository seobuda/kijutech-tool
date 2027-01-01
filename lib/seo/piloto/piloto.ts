import 'server-only';

// SEO · piloto automático de un proyecto. En cada pasada pide a Brain, como mucho, una tarea de las que sabe hacer. Lo pide
// «para ver antes»: nada llega a la web sin el visto bueno de una persona. Lo enciende un administrador y trabaja mientras esa
// persona conserve su permiso.
import { and, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoProjectSettings, seoTaskEvents, seoTasks, users } from '@/lib/db/schema';
import { getTenantRoleNames, roleAllows } from '@/lib/auth/permissions';
import { pedirABrain } from '@/lib/seo/tareas/ejecucion';
import { conBrain, listTasks } from '@/lib/seo/tareas/tareas';
import { lleno, MAX_DIA, MAX_ESPERANDO, MAX_MIRADAS, PILOTO } from '@/lib/seo/piloto/rules';

export type EstadoPiloto = { on: boolean; por: string | null; nota: string | null };
export async function estadoPiloto(tenantId: string, projectId: string): Promise<EstadoPiloto> {
  const [r] = await db.select({ on: seoProjectSettings.pilotOn, por: seoProjectSettings.pilotBy, nota: seoProjectSettings.pilotNote }).from(seoProjectSettings).where(and(eq(seoProjectSettings.projectId, projectId), eq(seoProjectSettings.tenantId, tenantId))).limit(1);
  return r ?? { on: false, por: null, nota: null };
}
export async function ponerPiloto(tenantId: string, projectId: string, on: boolean, by: { userId: number; name: string }): Promise<boolean> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return false;
  const v = { pilotOn: on, pilotUserId: by.userId, pilotBy: by.name.slice(0, 120), pilotNote: null, updatedAt: new Date() };
  // El primer día no se mueve al apagar y encender: desde ahí se cuenta lo que ha mejorado.
  const desde = on ? { pilotAt: sql`coalesce(${seoProjectSettings.pilotAt}, now())` } : {};
  await db.insert(seoProjectSettings).values({ projectId, tenantId, ...v, ...(on ? { pilotAt: new Date() } : {}) }).onConflictDoUpdate({ target: seoProjectSettings.projectId, set: { ...v, ...desde } });
  return true;
}
const anota = (projectId: string, nota: string | null, apagar = false) =>
  db.update(seoProjectSettings).set({ pilotNote: nota?.slice(0, 300) ?? null, ...(apagar ? { pilotOn: false } : {}) }).where(eq(seoProjectSettings.projectId, projectId));

/** Una vuelta a un proyecto. Devuelve la tarea pedida, o por qué no se ha pedido ninguna. */
export async function vuelta(tenantId: string, projectId: string): Promise<{ pedida: string } | { nada: string }> {
  const nada = async (nota: string) => { await anota(projectId, nota); return { nada: nota }; };
  const [s] = await db.select({ on: seoProjectSettings.pilotOn, userId: seoProjectSettings.pilotUserId }).from(seoProjectSettings).where(and(eq(seoProjectSettings.projectId, projectId), eq(seoProjectSettings.tenantId, tenantId))).limit(1);
  if (!s?.on) return { nada: 'apagado' };
  const [u] = s.userId ? await db.select({ id: users.id }).from(users).where(and(eq(users.id, s.userId), eq(users.tenantId, tenantId), isNull(users.deletedAt))).limit(1) : [];
  if (!u || !roleAllows(await getTenantRoleNames(u.id), 'admin')) {
    const nota = 'Se ha apagado: quien lo encendió ya no tiene permiso.';
    await anota(projectId, nota, true);
    return { nada: nota };
  }
  const [[espera], [hoy]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), inArray(seoTasks.execState, ['lista', 'por_revisar', 'pausada']))),
    db.select({ n: sql<number>`count(*)::int` }).from(seoTaskEvents).innerJoin(seoTasks, eq(seoTasks.id, seoTaskEvents.taskId)).where(and(eq(seoTaskEvents.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTaskEvents.kind, 'brain_encargada'), eq(seoTaskEvents.byName, PILOTO), gte(seoTaskEvents.createdAt, new Date(Date.now() - 86_400_000))))
  ]);
  // No se apunta: la pantalla lo cuenta al pintarse, y así desaparece en cuanto se miran.
  if (Number(espera.n) >= MAX_ESPERANDO) { await anota(projectId, null); return { nada: lleno(Number(espera.n)) }; }
  if (Number(hoy.n) >= MAX_DIA) return nada(`Ya ha preparado ${hoy.n} trabajos en las últimas 24 horas. Seguirá solo.`);
  // «Esperando» lo decidió una persona: no se toca.
  const abiertas = (await listTasks(tenantId, { projectId, status: ['pendiente'] })).filter((t) => !conBrain(t));
  let motivo: string | null = null;
  let intentos = 0;
  // Una receta apagada o que el plugin no sabe hacer da lo mismo en todas sus tareas.
  const fuera = new Set<string>();
  for (const t of abiertas) {
    const r = await pedirABrain(tenantId, t.id, { name: PILOTO, userId: u.id }, { piloto: true, fuera });
    if (r.ok) {
      await anota(projectId, null);
      return { pedida: t.id };
    }
    if (r.parar) return nada(r.error);
    if (!r.motivo) continue;
    motivo ??= `«${t.title}»: ${r.motivo}`;
    if (++intentos >= MAX_MIRADAS) break;
  }
  return nada(motivo ? motivo : abiertas.length ? 'Lo que queda lo hace una persona, o Brain ya lo preparó antes.' : 'No hay tareas pendientes.');
}

/** Todos los proyectos activos con el piloto encendido. */
export async function pasadaPiloto(tenantId: string): Promise<number> {
  const rows = await db.select({ id: projects.id }).from(seoProjectSettings).innerJoin(projects, eq(projects.id, seoProjectSettings.projectId)).where(and(eq(seoProjectSettings.tenantId, tenantId), eq(seoProjectSettings.pilotOn, true), eq(projects.status, 'active'), isNotNull(seoProjectSettings.pilotUserId)));
  let n = 0;
  for (const p of rows) {
    const r = await vuelta(tenantId, p.id).catch((e) => { console.error('[seo] piloto:', p.id, e instanceof Error ? e.message : e); return null; });
    if (r && 'pedida' in r) n++;
  }
  return n;
}
