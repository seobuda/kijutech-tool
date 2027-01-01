import 'server-only';

// SEO · adelantar trabajo de la estrategia (28 dic 2026; docs/seo/ADELANTAR-Y-COMPROBAR.md). El calendario marca el ritmo mínimo:
// quien ejecuta puede coger antes un trabajo o los siguientes de una apuesta. No mueve su semana ni la medición en Google.
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoArticles, seoCycleLines, seoCycleSlots, seoCycles } from '@/lib/db/schema';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { materialize } from '@/lib/seo/estrategia/ciclos';
import { CONTENT_PLAYBOOKS, PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { currentDoc } from '@/lib/seo/estrategia/versiones';
import { madridToday, syncTasks } from '@/lib/seo/tareas/tareas';

const G = globalThis as unknown as { __kijuBriefTried?: Map<string, string> };

export const MAX_AHEAD = 10;
/** Cada contenido gasta una consulta de datos y horas de redacción. */
export const MAX_AHEAD_CONTENT = 3;

export type Upcoming = { id: string; title: string; week: string; hours: number; /** Brain ya prepara su guion. */ preparing: boolean; /** Un artículo nuevo: lo escribe Brain, sin encargo en ClickUp. */ article: boolean; briefId: string | null };
export type UpcomingBet = { lineId: string; title: string; content: boolean; items: Upcoming[] };

/** Lo aprobado que aún no se ha encargado, por apuesta. Vacío sin estrategia en marcha o en prórroga. */
export async function upcomingWork(tenantId: string, projectId: string): Promise<UpcomingBet[]> {
  const rows = await db
    .select({ s: seoCycleSlots, playbook: seoCycleLines.playbook })
    .from(seoCycleSlots)
    .innerJoin(seoCycleLines, and(eq(seoCycleLines.id, seoCycleSlots.lineId), eq(seoCycleLines.status, 'activa')))
    .innerJoin(seoCycles, and(eq(seoCycles.id, seoCycleSlots.cycleId), eq(seoCycles.status, 'activo'), sql`${seoCycles.extendedUntil} IS NULL`))
    .where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.projectId, projectId), eq(seoCycleSlots.status, 'aprobado')))
    .orderBy(asc(seoCycleSlots.dueWeek), asc(seoCycleSlots.n));
  if (!rows.length) return [];
  const doc = (await currentDoc(tenantId, rows[0].s.cycleId))?.doc;
  const out = new Map<string, UpcomingBet>();
  for (const { s, playbook } of rows) {
    const bet = out.get(s.lineId) ?? { lineId: s.lineId, title: doc?.bets.find((b) => b.playbook === playbook)?.title ?? PLAYBOOKS[playbook as PlaybookKey]?.label ?? playbook, content: CONTENT_PLAYBOOKS.includes(playbook as PlaybookKey), items: [] };
    bet.items.push({ id: s.id, title: s.title, week: s.dueWeek, hours: Number(s.estHours), preparing: Boolean(s.briefId), article: playbook === 'contenido_cadencia' && !s.targetUrl, briefId: s.briefId });
    out.set(s.lineId, bet);
  }
  return [...out.values()];
}

export type AheadResult = { ready: number; preparing: number; skipped: string[]; waiting: number; failed: number };
/** Encarga ya los trabajos elegidos y crea sus tareas. Repetirlo no duplica nada. */
export async function bringForward(tenantId: string, projectId: string, slotIds: string[], by: string): Promise<AheadResult> {
  const bets = await upcomingWork(tenantId, projectId);
  const asked = new Set(slotIds);
  const chosen = bets.flatMap((b) => b.items.filter((i) => asked.has(i.id)).map((i) => ({ ...i, content: b.content })));
  if (!chosen.length) throw new StrategyError('Esos trabajos ya están encargados o no están en la estrategia. Recarga la página.');
  if (chosen.length > MAX_AHEAD) throw new StrategyError(`Como mucho ${MAX_AHEAD} trabajos cada vez.`);
  if (chosen.filter((c) => c.content && !c.preparing).length > MAX_AHEAD_CONTENT) throw new StrategyError(`Como mucho ${MAX_AHEAD_CONTENT} contenidos cada vez.`);
  const ids = chosen.map((c) => c.id);
  await materialize(tenantId, projectId, by, ids);
  await syncTasks(tenantId, projectId);
  const after = await db.select({ status: seoCycleSlots.status, brief: seoCycleSlots.briefId, item: seoCycleSlots.planItemId, reason: seoCycleSlots.skipReason, title: seoCycleSlots.title, content: seoCycleLines.playbook, article: seoArticles.id, check: seoArticles.checkedAt }).from(seoCycleSlots).innerJoin(seoCycleLines, eq(seoCycleLines.id, seoCycleSlots.lineId)).leftJoin(seoArticles, and(eq(seoArticles.briefId, seoCycleSlots.briefId), eq(seoArticles.decision, 'aprobada'))).where(and(eq(seoCycleSlots.tenantId, tenantId), inArray(seoCycleSlots.id, ids)));
  // Un artículo ya pedido no tiene tarea hasta que está escrito y controlado.
  const writing = after.filter((s) => s.status === 'encargado' && s.article && !s.check).length;
  const pending = after.filter((s) => s.status === 'aprobado');
  const preparing = pending.filter((s) => s.brief).length;
  // Los enlaces que esperan a otra tarea del mismo sitio no llegan a tener propuesta; si la tienen y siguen aquí, su encargo ha fallado.
  const waiting = pending.filter((s) => !s.brief && !s.item && s.content === 'enlazado_interno').length;
  return { ready: after.filter((s) => s.status === 'encargado' || s.status === 'hecho').length - writing, preparing: preparing + writing, waiting, failed: pending.length - preparing - waiting, skipped: after.filter((s) => s.status === 'saltado').map((s) => `${s.title}: ${s.reason ?? 'ya no hace falta'}`) };
}

/** El guion de un trabajo de la estrategia acaba de terminar: su tarea sale ya, sin esperar a la pasada de cada media hora (1 ene 2027). */
export async function briefReady(tenantId: string, projectId: string, briefId: string): Promise<void> {
  const ids = (await upcomingWork(tenantId, projectId)).flatMap((b) => b.items).filter((i) => i.briefId === briefId).map((i) => i.id);
  if (!ids.length) return;
  await materialize(tenantId, projectId, 'estrategia', ids);
  await syncTasks(tenantId, projectId);
}

/** Contenidos con el guion listo: se encargan sin esperar a la pasada del día siguiente, también los adelantados. */
export async function orderReadyBriefs(tenantId: string): Promise<void> {
  const rows = (await db.execute(sql`
    SELECT s.project_id, array_agg(s.id) AS ids FROM seo_cycle_slots s
    JOIN seo_cycles c ON c.id = s.cycle_id AND c.status = 'activo'
    JOIN seo_cycle_lines l ON l.id = s.line_id AND l.status = 'activa'
    JOIN seo_briefs b ON b.id = s.brief_id AND b.status IN ('borrador', 'listo')
    JOIN projects p ON p.id = s.project_id AND p.status = 'active'
    WHERE s.tenant_id = ${tenantId} AND s.status = 'aprobado' GROUP BY s.project_id`)) as unknown as { project_id: string; ids: string[] }[];
  // Un intento al día por trabajo: si falla, lo reintenta la pasada diaria, no esta cada media hora.
  const day = madridToday();
  const tried = (G.__kijuBriefTried ??= new Map());
  for (const [id, d] of tried) if (d !== day) tried.delete(id);
  const next = rows.map((r) => ({ ...r, ids: r.ids.filter((id) => !tried.has(id)) })).filter((r) => r.ids.length);
  for (const r of next) for (const id of r.ids) tried.set(id, day);
  for (const r of next) await materialize(tenantId, r.project_id, 'estrategia', r.ids).catch((e) => console.error('[seo] encargar contenidos listos:', r.project_id, e instanceof Error ? e.message : e));
}
