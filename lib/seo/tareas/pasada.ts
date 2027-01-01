import 'server-only';

// SEO v2 · pasada automática por cuenta (26 dic 2026). Cada 30 minutos pone al día las tareas; una vez al día cruza las novedades
// con los clientes y rehace el mapa de contenidos de los proyectos con un rastreo más nuevo. Sin IA ni consultas de pago.
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlRuns, projects, seoContentPages } from '@/lib/db/schema';
import { demoMode } from '@/lib/core/demo';
import { enqueueInventory } from '@/lib/seo/inventario/inventario';
import { matchNews } from '@/lib/seo/novedades/novedades';
import { orderReadyBriefs } from '@/lib/seo/estrategia/adelantar';
import { pasadaPiloto } from '@/lib/seo/piloto/piloto';
import { enqueueMissingChecks } from '@/lib/seo/tareas/comprobar';
import { madridToday, syncAllTasks } from '@/lib/seo/tareas/tareas';

const G = globalThis as unknown as { __kijuSeoV2Tick?: Map<string, number>; __kijuSeoV2Day?: Map<string, string> };

/** Proyectos cuyo mapa es más viejo que su último rastreo (o que aún no tienen mapa). */
export async function staleMaps(tenantId: string): Promise<string[]> {
  const rows = await db
    .select({ id: projects.id })
    .from(projects)
    .innerJoin(crawlRuns, and(eq(crawlRuns.projectId, projects.id), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho')))
    .where(and(eq(projects.tenantId, tenantId), eq(projects.service, 'seo'), eq(projects.status, 'active')))
    .groupBy(projects.id)
    .having(sql`max(${crawlRuns.finishedAt}) > coalesce((SELECT max(p.updated_at) FROM ${seoContentPages} p WHERE p.project_id = ${projects.id}), 'epoch'::timestamp)`);
  return rows.map((r) => r.id);
}

export async function seoV2Pass(tenantId: string): Promise<void> {
  const tick = Math.floor(Date.now() / 1_800_000);
  const ticks = (G.__kijuSeoV2Tick ??= new Map());
  if (ticks.get(tenantId) === tick) return;
  ticks.set(tenantId, tick);
  if ((await demoMode(tenantId)) === 'bloqueada') return;
  const day = madridToday();
  const days = (G.__kijuSeoV2Day ??= new Map());
  if (days.get(tenantId) !== day) {
    days.set(tenantId, day);
    await matchNews(tenantId).catch((e) => console.error('[seo] novedades:', e instanceof Error ? e.message : e));
    for (const id of await staleMaps(tenantId)) await enqueueInventory(tenantId, id).catch((e) => console.error('[seo] mapa de contenidos:', e instanceof Error ? e.message : e));
  }
  await orderReadyBriefs(tenantId).catch((e) => console.error('[seo] contenidos listos:', e instanceof Error ? e.message : e));
  await syncAllTasks(tenantId);
  await pasadaPiloto(tenantId).catch((e) => console.error('[seo] piloto:', e instanceof Error ? e.message : e));
  // Lo que se marcó hecho y nadie ha mirado: se cerró en ClickUp o la web no respondió.
  await enqueueMissingChecks(tenantId).catch((e) => console.error('[seo] comprobar tareas:', e instanceof Error ? e.message : e));
}
