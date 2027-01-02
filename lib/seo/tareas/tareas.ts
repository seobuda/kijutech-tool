import 'server-only';

// SEO v2 · tareas explicadas contra la base (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md §4). Lee solo tablas propias y
// del núcleo: ni IA ni llamadas externas. No crea encargos: si el trabajo ya tiene uno, guarda su referencia.
import { and, asc, desc, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, findings, projects, seoArticleImages, seoArticles, seoBriefs, seoContentOverlaps, seoContentPages, seoCycleLines, seoCycleSlots, seoCycles, seoLinkSuggestions, seoPlanItems, seoTaskEvents, seoTasks, type SeoTask } from '@/lib/db/schema';
import { alias } from 'drizzle-orm/pg-core';
import { teamDirectory } from '@/lib/core/capabilities';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { EXEC_OPEN, executionState } from '@/lib/core/executions';
import { techniquePerPage, techniqueRecipe } from '@/lib/seo/plan/rules';
import { articleStep } from '@/lib/seo/articulos/rules';
import { checkWordPressDrafts } from '@/lib/seo/contenido/briefs';
import { projectSettings, responsibles, teamPeople } from '@/lib/seo/equipo/equipo';
import type { TaskPurpose } from '@/lib/seo/estrategia/contrato';
import { PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { reminderAnswered } from '@/lib/seo/resenas/programa';
import { isReminder, reminderTask } from '@/lib/seo/resenas/programa-rules';
import { settleBack } from '@/lib/seo/tareas/comprobar';
import { origenesDe, tecnicasDe, tituloEnlaces, tituloLimpio } from '@/lib/seo/tareas/guia';
import type { TipoTarea } from '@/components/tareas/tipos';
import { senalado } from '@/lib/seo/salud/kinds';
import { MAX_POINTS, DESMARCADO, addDays, puntoHecho, articleTask, claveUrl, detallesDePaginas, isStarted, linkTasks, madridToday, mergePoints, nextMove, overlapTask, paceFactor, pacedMinutes, planTask, marcasSolas, sinMarcar, sortTasks, validMinutes, verifyDaysOf, type Detalle, type TaskDraft, type TituloDe, type Verdict, type WaitReason } from '@/lib/seo/tareas/rules';

export { madridToday };
export type TaskTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const SYSTEM = 'Brain';
/** El título con el que la estrategia la crea (caso-rules.ts). */
const CONECTAR_GSC = 'Conectar Search Console';

type Source = { draft: TaskDraft; requestDone?: boolean; avisos?: Aviso[] };
const LINK_KEY = (url: string) => `enlaces:${url}`.slice(0, 200);
const MAX_LINK_TASKS = 5;

/** El nombre de cada página de la web, para no hablar de direcciones. */
async function pageTitles(tenantId: string, projectId: string): Promise<TituloDe> {
  const rows = await db.select({ url: seoContentPages.url, title: seoContentPages.title }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId)));
  const by = new Map(rows.map((r) => [claveUrl(r.url), r.title?.trim() || null]));
  return (url) => tituloLimpio(by.get(claveUrl(url)) ?? null);
}

/** La que se eligió al crear el encargo. */
const fechaDe = (e: unknown): string | null => { const f = (e as { fecha?: unknown } | null)?.fecha; return typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : null; };
/** Lo que hay que hacer está en cada aviso, no en la dirección. */
const CON_DETALLE = new Set(['datos_tienda', 'datos_producto_google', 'datos_marcados', 'repasar_cambio']);
/** Aquí el detalle ayuda a encontrarlo, pero no todos los avisos lo traen: la página sale igual. */
const CON_SENAL = new Set(['botones_arreglados', 'restos_ia', 'formulario_arreglado']);
type Aviso = { url: string | null; abierto: boolean };
/** Los avisos de cada encargo: cuáles siguen abiertos y, en los datos de la tienda, qué le pasa a cada producto. */
async function avisosDe(tenantId: string, rows: { id: string; technique: string; status: string; findingIds: string[] }[]): Promise<Map<string, { avisos: Aviso[]; nombres: Map<string, string>; detalles?: Detalle[] }>> {
  const suyas = rows.filter((p) => p.findingIds.length);
  if (!suyas.length) return new Map();
  const ids = [...new Set(suyas.flatMap((p) => p.findingIds))];
  const fs = new Map((await db.select({ id: findings.id, kind: findings.kind, url: findings.url, status: findings.status, evidence: findings.evidence }).from(findings).where(and(eq(findings.tenantId, tenantId), inArray(findings.id, ids)))).map((f) => [f.id, f]));
  const detalle = (f: { kind: string; url: string | null; evidence: unknown }): Detalle[] => {
    const e = (f.evidence ?? {}) as { nombre?: unknown; detalle?: unknown; productos?: unknown; de?: unknown; corto?: unknown; urls?: unknown };
    const paginas = detallesDePaginas(f.url, e);
    if (paginas) return paginas;
    const dice = typeof e.detalle === 'string' ? e.detalle : f.kind === 'web.productos_sin_codigo' ? `${Number(e.productos) || 0} de ${Number(e.de) || 0} productos no tienen marca ni código de barras (EAN)` : null;
    return dice ? [{ url: f.url, nombre: typeof e.nombre === 'string' ? e.nombre : null, detalle: dice }] : [];
  };
  return new Map(suyas.map((p) => {
    const mios = p.findingIds.flatMap((id) => fs.get(id) ?? []);
    const nombres = new Map(mios.flatMap((f): [string, string][] => { const n = (f.evidence as { nombre?: unknown } | null)?.nombre; return f.url && typeof n === 'string' && n ? [[claveUrl(f.url), n]] : []; }));
    return [p.id, { nombres, avisos: mios.map((f) => ({ url: f.url, abierto: f.status === 'abierto' })), ...(CON_SENAL.has(p.technique) && mios.length <= MAX_POINTS ? { detalles: mios.flatMap((f): Detalle[] => (f.url ? [{ url: f.url, detalle: senalado(f.evidence as Record<string, unknown> | null) ?? '' }] : [])) } : CON_DETALLE.has(p.technique) ? { detalles: mios.flatMap(detalle) } : {}) }];
  }));
}

async function planSources(tenantId: string, projectId: string, titulo: TituloDe): Promise<Source[]> {
  const rows = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), inArray(seoPlanItems.status, ['aprobada', 'hecha']))).limit(400);
  const de = await avisosDe(tenantId, rows);
  return rows.map((p) => ({
    requestDone: p.status === 'hecha',
    avisos: p.status === 'aprobada' && techniquePerPage(p.technique) ? de.get(p.id)?.avisos : undefined,
    draft: isReminder(p) ? reminderTask(p, projectId) : planTask(
      {
        id: p.id,
        title: p.title,
        technique: p.technique,
        recipe: techniqueRecipe(p.technique),
        description: p.description,
        urls: p.urls,
        estHours: Number(p.estHours),
        priority: p.priority,
        origin: p.origin,
        evidence: p.evidence as Parameters<typeof planTask>[0]['evidence'],
        hypothesis: p.hypothesis as Parameters<typeof planTask>[0]['hypothesis'],
        requestRef: p.requestRef,
        requestUrl: p.requestUrl,
        cycleLineId: p.cycleLineId,
        perPage: techniquePerPage(p.technique),
        dueOn: fechaDe(p.evidence),
        detalles: de.get(p.id)?.detalles
      },
      projectId,
      (u) => de.get(p.id)?.nombres.get(claveUrl(u)) ?? titulo(u)
    )
  }));
}

/** ¿Sigue pidiendo esta tarea el artículo? Su paso cambia al crear el borrador o al apuntar dónde se publicó. */
export async function articlePending(tenantId: string, projectId: string, dedupeKey: string): Promise<boolean> {
  return (await articleSources(tenantId, projectId)).some((s) => s.draft.dedupeKey === dedupeKey);
}

async function articleSources(tenantId: string, projectId: string): Promise<Source[]> {
  const [rows, settings] = await Promise.all([
    db
      .select({ a: seoArticles, briefStatus: seoBriefs.status, cycleLineId: seoBriefs.cycleLineId, hasArticle: sql<boolean>`coalesce(${seoBriefs.data} ? 'article', false)`, wpPostId: seoBriefs.wpPostId, total: sql<number>`count(${seoArticleImages.id})::int`, ready: sql<number>`(count(*) filter (where ${seoArticleImages.status} = 'lista'))::int` })
      .from(seoArticles)
      .leftJoin(seoBriefs, eq(seoBriefs.id, seoArticles.briefId))
      .leftJoin(seoArticleImages, eq(seoArticleImages.articleId, seoArticles.id))
      .where(and(eq(seoArticles.tenantId, tenantId), eq(seoArticles.projectId, projectId), eq(seoArticles.decision, 'aprobada')))
      .groupBy(seoArticles.id, seoBriefs.id)
      .limit(300),
    projectSettings(tenantId, [projectId])
  ]);
  const s = settings.get(projectId);
  const imagesOff = !s || s.imageProvider === 'ninguno' || !(Number(s.imageBudgetUsd) > 0 || s.imageProvider === 'simulado');
  return rows.flatMap(({ a, briefStatus, cycleLineId, hasArticle, wpPostId, total, ready }) => {
    const step = articleStep({ decision: a.decision, briefStatus, hasArticle, hasFinalHtml: Boolean(a.finalHtml), images: { total: Number(total), ready: Number(ready) }, imagesOff, wpPostId, checked: Boolean(a.checkedAt) });
    const draft = articleTask({ id: a.id, title: a.title, keyword: a.keyword, kind: a.kind, step, why: a.why, assigneeId: a.assigneeId, plannedOn: a.plannedOn, cycleLineId }, projectId);
    return draft ? [{ draft }] : [];
  });
}

const pageA = alias(seoContentPages, 'page_a');
const pageB = alias(seoContentPages, 'page_b');
async function overlapSources(tenantId: string, projectId: string): Promise<Source[]> {
  const rows = await db
    .select({ o: seoContentOverlaps, a: pageA.url, b: pageB.url })
    .from(seoContentOverlaps)
    .innerJoin(pageA, eq(pageA.id, seoContentOverlaps.pageA))
    .innerJoin(pageB, eq(pageB.id, seoContentOverlaps.pageB))
    .where(and(eq(seoContentOverlaps.tenantId, tenantId), eq(seoContentOverlaps.projectId, projectId), eq(seoContentOverlaps.status, 'decidido')));
  return rows.flatMap(({ o, a, b }) => {
    const draft = overlapTask({ id: o.id, urlA: a, urlB: b, score: o.score, suggestion: o.suggestion, decision: o.decision, queries: o.signals.queries ?? [], sharedImpressions: o.signals.sharedImpressions ?? 0 }, projectId);
    return draft ? [{ draft }] : [];
  });
}

async function linkSources(tenantId: string, projectId: string, titulo: TituloDe): Promise<Source[]> {
  const rows = await db
    .select({ l: seoLinkSuggestions, from: pageA.url, to: pageB.url })
    .from(seoLinkSuggestions)
    .innerJoin(pageA, eq(pageA.id, seoLinkSuggestions.fromPage))
    .innerJoin(pageB, eq(pageB.id, seoLinkSuggestions.toPage))
    .where(and(eq(seoLinkSuggestions.tenantId, tenantId), eq(seoLinkSuggestions.projectId, projectId), eq(seoLinkSuggestions.status, 'propuesto')))
    .orderBy(asc(seoLinkSuggestions.priority), asc(seoLinkSuggestions.createdAt))
    .limit(5000);
  // Los destinos de la apuesta de enlaces internos ya tienen su tarea en la estrategia: los de la activa y lo encargado que siga abierto
  // (al cerrarla, sus huecos se quedan «encargado» aunque se terminen). Solo frena las sueltas nuevas: las abiertas siguen como están.
  const [covered, open] = await Promise.all([
    db
      .select({ url: seoCycleSlots.targetUrl })
      .from(seoCycleSlots)
      .innerJoin(seoCycleLines, eq(seoCycleLines.id, seoCycleSlots.lineId))
      .innerJoin(seoCycles, eq(seoCycles.id, seoCycleSlots.cycleId))
      .leftJoin(seoPlanItems, eq(seoPlanItems.id, seoCycleSlots.planItemId))
      .leftJoin(seoTasks, and(eq(seoTasks.projectId, seoCycleSlots.projectId), eq(seoTasks.dedupeKey, sql`'plan:' || ${seoCycleSlots.planItemId}::text`)))
      .where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.projectId, projectId), eq(seoCycleLines.playbook, 'enlazado_interno'), or(and(eq(seoCycleSlots.status, 'encargado'), eq(seoPlanItems.status, 'aprobada'), sql`coalesce(${seoTasks.status}, 'pendiente') IN ('pendiente', 'esperando', 'hecha')`), and(eq(seoCycleLines.status, 'activa'), eq(seoCycles.status, 'activo'), ne(seoCycleSlots.status, 'saltado'))))),
    db.select({ key: seoTasks.dedupeKey }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTasks.origin, 'enlaces'), inArray(seoTasks.status, ['pendiente', 'esperando', 'hecha'])))
  ]);
  const coveredKeys = new Set(covered.map((c) => `enlaces:${c.url}`.slice(0, 200)));
  const openKeys = new Set(open.map((t) => t.key));
  // Todos cuentan como vivos (si no, el sexto se daría por resuelto); cuántas tareas hay abiertas a la vez lo limita syncTasks.
  return linkTasks(rows.map(({ l, from, to }) => ({ id: l.id, from, to, anchor: l.anchor, reason: l.reason, priority: l.priority })), projectId, titulo)
    .filter((d) => openKeys.has(d.dedupeKey) || !coveredKeys.has(d.dedupeKey))
    .map((draft) => ({ draft }));
}

async function verifyDays(tenantId: string, t: Pick<SeoTask, 'origin' | 'originRef' | 'dedupeKey'>): Promise<number> {
  if (t.origin !== 'plan' || !t.originRef) return verifyDaysOf(t);
  const [p] = await db.select({ h: seoPlanItems.hypothesis }).from(seoPlanItems).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, tenantId))).limit(1);
  return verifyDaysOf(t, (p?.h as { verify?: { checkAfterDays?: number } } | null)?.verify?.checkAfterDays);
}

/** ¿Quedó bien? Solo con pruebas posteriores a «hecha»; sin rastreo nuevo no se da por buena ni por mala. */
async function verdictOf(t: SeoTask, alive: boolean): Promise<Verdict> {
  const done = t.doneAt ?? t.updatedAt;
  if (t.origin === 'plan' && t.originRef) {
    const [p] = await db.select({ f: seoPlanItems.findingIds }).from(seoPlanItems).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, t.tenantId))).limit(1);
    if (!p?.f.length) return 'no_comprobable';
    const rows = await db.select({ status: findings.status, lastSeen: findings.lastSeen }).from(findings).where(and(inArray(findings.id, p.f), eq(findings.tenantId, t.tenantId)));
    if (!rows.length) return 'no_comprobable';
    if (rows.some((r) => r.status === 'abierto' && r.lastSeen > done)) return 'mal';
    return rows.every((r) => r.status !== 'abierto') ? 'bien' : 'sin_dato';
  }
  if (t.origin === 'solape' && t.originRef) {
    const [o] = await db.select({ status: seoContentOverlaps.status, updatedAt: seoContentOverlaps.updatedAt }).from(seoContentOverlaps).where(and(eq(seoContentOverlaps.id, t.originRef), eq(seoContentOverlaps.tenantId, t.tenantId))).limit(1);
    if (!o || o.status === 'resuelto') return 'bien';
    return o.updatedAt > done ? 'mal' : 'sin_dato';
  }
  if (t.origin === 'enlaces') {
    const [p] = await db.select({ at: sql<Date | null>`max(${seoContentPages.seenAt})` }).from(seoContentPages).where(and(eq(seoContentPages.projectId, t.projectId), eq(seoContentPages.tenantId, t.tenantId)));
    if (!p?.at || new Date(p.at) <= done) return 'sin_dato';
    return alive ? 'mal' : 'bien';
  }
  if (t.origin === 'articulo') return alive ? 'mal' : 'bien';
  return 'no_comprobable';
}

const event = (t: { tenantId: string; id: string }, kind: string, byName: string, userId: number | null = null, note: string | null = null) => ({ tenantId: t.tenantId, taskId: t.id, kind, byName: byName.slice(0, 120), userId, note: note?.slice(0, 1000) ?? null });

/** Brain está trabajando en ella o falta revisar lo que hizo. */
export const conBrain = (t: Pick<SeoTask, 'execState'>): boolean => (EXEC_OPEN as readonly (string | null)[]).includes(t.execState);

/** Si se perdió un aviso o el trabajo ya no existe, la tarea se pone al día: nunca se queda esperando a nadie. */
export async function conBrainAhora(t: Pick<SeoTask, 'id' | 'tenantId' | 'execRef' | 'execState'>): Promise<boolean> {
  if (!conBrain(t)) return false;
  const s = t.execRef ? await executionState('web', t.tenantId, t.execRef) : null;
  if (s === undefined || s === t.execState) return true;
  await db.update(seoTasks).set(s ? { execState: s } : { execRef: null, execState: null }).where(and(eq(seoTasks.id, t.id), t.execRef ? eq(seoTasks.execRef, t.execRef) : undefined));
  return conBrain({ execState: s });
}
const CON_BRAIN = 'Brain está con esta tarea. Revisa lo que ha hecho o cancela su trabajo.';
export async function brainLaTiene(tenantId: string, taskId: string): Promise<string | null> {
  const [t] = await db.select({ id: seoTasks.id, tenantId: seoTasks.tenantId, execRef: seoTasks.execRef, execState: seoTasks.execState }).from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).limit(1);
  return t && (await conBrainAhora(t)) ? CON_BRAIN : null;
}

/** Las que alguien ya empezó: se terminan aunque su apuesta se retire. */
export async function startedIds(q: Pick<TaskTx, 'select'>, tasks: SeoTask[]): Promise<Set<string>> {
  if (!tasks.length) return new Set();
  const events = await q.select({ id: seoTaskEvents.taskId, kind: seoTaskEvents.kind }).from(seoTaskEvents).where(inArray(seoTaskEvents.taskId, tasks.map((t) => t.id)));
  return new Set(tasks.filter((t) => conBrain(t) || isStarted(t, events.filter((e) => e.id === t.id).map((e) => e.kind))).map((t) => t.id));
}

export type LineTask = { id: string; title: string; status: string; minutes: number; started: boolean };
/** Tareas abiertas de una apuesta. Al retirarla, las empezadas se terminan y las demás se cierran. */
export async function tasksOfLine(tenantId: string, projectId: string, lineId: string): Promise<LineTask[]> {
  const rows = await db.select().from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTasks.cycleLineId, lineId), inArray(seoTasks.status, ['pendiente', 'esperando']))).orderBy(asc(seoTasks.createdAt));
  const started = await startedIds(db, rows);
  return rows.map((t) => ({ id: t.id, title: t.title, status: t.status, minutes: t.minutes, started: started.has(t.id) }));
}

/** Cierra tareas abiertas con su motivo, en la transacción de quien retira la apuesta. Su propuesta del plan caduca: los hallazgos vuelven a Arreglos.
 *  Devuelve los encargos de ClickUp que siguen abiertos: aquí no se cierran, los cierra una persona. */
export async function closeTasks(tx: TaskTx, tenantId: string, ids: string[], reason: string, by = SYSTEM, kind = 'apuesta_retirada'): Promise<{ closed: number; requests: { title: string; url: string | null }[] }> {
  if (!ids.length) return { closed: 0, requests: [] };
  const rows = await tx.update(seoTasks).set({ status: 'cerrada', waitUntil: null, waitReason: null, updatedAt: new Date() }).where(and(eq(seoTasks.tenantId, tenantId), inArray(seoTasks.id, ids), inArray(seoTasks.status, ['pendiente', 'esperando']))).returning();
  if (!rows.length) return { closed: 0, requests: [] };
  await tx.insert(seoTaskEvents).values(rows.map((t) => event(t, kind, by, null, reason)));
  const items = rows.filter((t) => t.origin === 'plan' && t.originRef).map((t) => t.originRef!);
  await expireItems(tx, tenantId, items, reason);
  return { closed: rows.length, requests: rows.filter((t) => t.requestRef || t.requestUrl).map((t) => ({ title: t.title, url: t.requestUrl })) };
}
async function expireItems(q: Pick<TaskTx, 'update'>, tenantId: string, items: string[], reason: string): Promise<void> {
  if (items.length) await q.update(seoPlanItems).set({ status: 'caducada', rejectNote: reason.slice(0, 1000), updatedAt: new Date() }).where(and(eq(seoPlanItems.tenantId, tenantId), inArray(seoPlanItems.id, items), eq(seoPlanItems.status, 'aprobada')));
}

/** Por qué ya no toca: la apuesta se retiró o se saltó su hueco. Lo que al retirarla se dejó para terminar sigue «encargado»: ese no se toca. */
async function retiredReasons(tenantId: string, projectId: string): Promise<(x: { cycleLineId?: string | null; originRef: string | null }) => string | null> {
  const [articles, lines, slots] = await Promise.all([
    // Artículos de la estrategia que se dejaron para terminar: su tarea sigue aunque la apuesta se retire.
    db.select({ id: seoArticles.id }).from(seoArticles).innerJoin(seoCycleSlots, and(eq(seoCycleSlots.briefId, seoArticles.briefId), eq(seoCycleSlots.status, 'encargado'))).where(and(eq(seoArticles.tenantId, tenantId), eq(seoArticles.projectId, projectId))),
    db.select({ id: seoCycleLines.id, reason: seoCycleLines.closeReason }).from(seoCycleLines).where(and(eq(seoCycleLines.tenantId, tenantId), eq(seoCycleLines.projectId, projectId), eq(seoCycleLines.status, 'cancelada'))),
    db.select({ id: seoCycleSlots.planItemId, status: seoCycleSlots.status, reason: seoCycleSlots.skipReason }).from(seoCycleSlots).where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.projectId, projectId), inArray(seoCycleSlots.status, ['saltado', 'encargado']), sql`${seoCycleSlots.planItemId} IS NOT NULL`))
  ]);
  const byLine = new Map(lines.map((l) => [l.id, l.reason || 'La apuesta se retiró']));
  const kept = new Set([...slots.filter((s) => s.status === 'encargado').map((s) => s.id!), ...articles.map((a) => a.id)]);
  const byItem = new Map(slots.filter((s) => s.status === 'saltado').map((s) => [s.id!, s.reason || 'Este trabajo se saltó']));
  return (x) => {
    if (x.originRef && kept.has(x.originRef)) return null;
    return (x.cycleLineId && byLine.get(x.cycleLineId)) || (x.originRef && byItem.get(x.originRef)) || null;
  };
}

/** Pone al día las tareas de un proyecto. Repetirlo no duplica nada. */
export async function syncTasks(tenantId: string, projectId: string, now = new Date()): Promise<{ created: number; moved: number }> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new Error('Proyecto no encontrado');
  const today = madridToday(now);
  const titulo = await pageTitles(tenantId, projectId);
  const [sources, who, existing, retiredBy, pace] = await Promise.all([
    Promise.all([planSources(tenantId, projectId, titulo), articleSources(tenantId, projectId), overlapSources(tenantId, projectId), linkSources(tenantId, projectId, titulo)]).then((x) => x.flat()),
    responsibles(tenantId, projectId),
    db.select().from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId))),
    retiredReasons(tenantId, projectId),
    paceOf(tenantId, now)
  ]);
  // Único punto donde se corrige el tiempo previsto: siempre desde el de la propuesta, nunca sobre lo ya corregido.
  for (const { draft: d } of sources) if (d.origin === 'plan') d.minutes = pacedMinutes(d.minutes, pace);
  const known = new Map(existing.map((t) => [t.dedupeKey, t]));
  const alive = new Map(sources.map((s) => [s.draft.dedupeKey, s]));
  let created = 0;
  let moved = 0;
  let openLinks = existing.filter((t) => t.origin === 'enlaces' && ['pendiente', 'esperando', 'hecha'].includes(t.status) && alive.has(t.dedupeKey)).length;
  for (const { draft: d, requestDone, avisos } of sources) {
    const cur = known.get(d.dedupeKey);
    if (!cur) {
      if (requestDone || (d.origin === 'enlaces' && openLinks >= MAX_LINK_TASKS)) continue; // terminado antes de existir la tarea: no se crea para cerrarla
      const out = d.origin === 'plan' ? retiredBy(d) : null;
      if (out) {
        await expireItems(db, tenantId, [d.originRef!], out); // retirado de la estrategia antes de empezar
        continue;
      }
      const [row] = await db
        .insert(seoTasks)
        .values({ tenantId, projectId, dedupeKey: d.dedupeKey, origin: d.origin, originRef: d.originRef, ...content(d), assigneeId: d.assigneeId ?? (d.origin === 'articulo' ? who.articles : who.seo), dueOn: d.dueOn ?? null })
        .onConflictDoNothing()
        .returning();
      if (row) {
        created++;
        if (d.origin === 'enlaces') openLinks++;
        await db.insert(seoTaskEvents).values(event(row, 'creada', SYSTEM));
      }
    } else if (cur.status === 'pendiente' || cur.status === 'esperando') {
      // Lo que decidió una persona no se pisa, tampoco «sin asignar». Si nadie la tocó, sigue al responsable del artículo.
      const assigneeId = cur.assignedBy ? cur.assigneeId : (d.assigneeId ?? cur.assigneeId ?? (d.origin === 'articulo' ? who.articles : who.seo));
      const nuevo = content(d, cur);
      // Lo que Brain ve ya arreglado se marca solo. Si vuelve a fallar, se desmarca.
      const solas = avisos && !d.target && !conBrain(cur) ? marcasSolas({ points: nuevo.points, marks: cur.marks }, avisos, now.toISOString()) : null;
      const marks = solas && (Object.keys(solas.poner).length || solas.quitar.length) ? { marks: sql`(${JSON.stringify(solas.poner)}::jsonb || ${seoTasks.marks}) - ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(solas.quitar)}::jsonb))` } : {};
      const [puesta] = await db.update(seoTasks).set({ ...nuevo, ...marks, dueOn: cur.dueOn ?? d.dueOn ?? null, assigneeId, updatedAt: now })
        // Solo si nadie la cambió desde que se leyó; si no, se pone al día en la próxima pasada.
        .where(and(eq(seoTasks.id, cur.id), eq(seoTasks.status, cur.status), sql`${seoTasks.assigneeId} IS NOT DISTINCT FROM ${cur.assigneeId}::uuid`, sql`${seoTasks.assignedBy} IS NOT DISTINCT FROM ${cur.assignedBy}::varchar`))
        .returning();
      // Brain lo hizo, una persona lo dio por bueno y ya no queda ningún punto: no hace falta que nadie pulse «Ya está hecha». La comprobación de siempre la mira después.
      if (puesta && terminadaPorBrain(puesta)) await cerrarSola(puesta, 'la cerró Brain porque su trabajo ya estaba dado por bueno.', now);
    } else if (d.cycleLineId && !cur.cycleLineId) await db.update(seoTasks).set({ cycleLineId: d.cycleLineId }).where(eq(seoTasks.id, cur.id));
  }
  // Search Console trae datos de ahora (misma condición que `searchTraffic`): la tarea de conectarlo está hecha. Parado o sin acceso, sigue pidiéndose.
  const conectar = existing.filter((t) => t.origin === 'plan' && t.title === CONECTAR_GSC && ['pendiente', 'esperando'].includes(t.status));
  if (conectar.length && (await gscPropertiesForProject(tenantId, projectId).catch(() => [])).some((x) => x.status !== 'inactiva' && x.lastDate && x.lastDate >= addDays(today, -10))) for (const t of conectar) await cerrarSola(t, 'la cerró Brain porque Search Console ya trae datos.', now, true);
  const outOfPlan = existing.filter((t) => ['pendiente', 'esperando'].includes(t.status) && retiredBy(t));
  const begun = await startedIds(db, outOfPlan);
  for (const t of existing) {
    // Lo que Brain tiene a medias lo cierra quien lo revise.
    if (conBrain(t)) continue;
    // Novedades y ensayos los abre una persona: no tienen un origen que consultar.
    const manual = t.origin === 'novedad' || t.origin === 'ensayo';
    const src = alive.get(t.dedupeKey);
    const reason = outOfPlan.includes(t) ? retiredBy(t) : null;
    // Lo empezado de una apuesta retirada se termina, aunque su propuesta ya no esté en el plan.
    const isAlive = manual || Boolean(src && !src.requestDone) || Boolean(reason && !src && begun.has(t.id));
    const verdict = t.status === 'hecha' && t.verifyOn && t.verifyOn <= today ? await verdictOf(t, isAlive) : undefined;
    const m = nextMove(t, { alive: isAlive, requestDone: src?.requestDone, verdict, retired: Boolean(reason) && !begun.has(t.id) }, today);
    if (!m) continue;
    if (reason && m.event === 'apuesta_retirada') {
      moved += (await db.transaction((tx) => closeTasks(tx, tenantId, [t.id], reason))).closed;
      continue;
    }
    // Condicionado al estado leído: si una persona respondió mientras tanto, manda lo suyo.
    const [row] = await db
      .update(seoTasks)
      .set({
        status: m.status,
        updatedAt: now,
        ...(m.status === 'pendiente' ? { waitUntil: null, waitReason: null, verifyOn: null, doneAt: null } : {}),
        ...(m.status === 'hecha' ? { verifyOn: m.verifyOn ?? addDays(today, await verifyDays(tenantId, t)), doneAt: t.doneAt ?? now } : {}),
        ...(m.returned ? { returns: sql`${seoTasks.returns} + 1` } : {}),
        // Vuelve a tocar: checklist nuevo. Sigue mal: se desmarca lo que se vuelve a pedir.
        ...(m.event === 'reaparece' || m.event === 'toca_otra_vez' ? { points: src?.draft.points ?? [], marks: {} } : m.event === 'sigue_mal' ? { marks: Object.fromEntries(Object.entries(t.marks).filter(([k]) => !src?.draft.points?.some((p) => p.key === k))) } : {})
      })
      .where(and(eq(seoTasks.id, t.id), eq(seoTasks.status, t.status)))
      .returning();
    if (!row) continue;
    moved++;
    if (m.event !== 'sin_dato_nuevo') await db.insert(seoTaskEvents).values(event(row, m.event, SYSTEM));
    if (m.event === 'sigue_mal') await settleBack(row, now); // si no, su encargo cerrado la daría otra vez por hecha
  }
  return { created, moved };
}
/** Brain cierra una tarea por su cuenta una sola vez: si una persona la reabre, o al comprobarla faltaba algo, ya no insiste. */
async function cerrarSola(t: Pick<SeoTask, 'id' | 'tenantId'>, motivo: string, now: Date, completar = false): Promise<void> {
  const [antes] = await db.select({ id: seoTaskEvents.id }).from(seoTaskEvents).where(and(eq(seoTaskEvents.taskId, t.id), eq(seoTaskEvents.tenantId, t.tenantId), or(eq(seoTaskEvents.kind, 'reabierta'), and(eq(seoTaskEvents.kind, 'hecha'), eq(seoTaskEvents.byName, SYSTEM))))).limit(1);
  if (!antes) await answerTask(t.tenantId, t.id, { kind: 'hecha', completar, motivo }, { name: SYSTEM, userId: null }, now);
}
export const terminadaPorBrain = (t: Pick<SeoTask, 'execState' | 'points' | 'marks' | 'origin' | 'status'>): boolean =>
  t.origin === 'plan' && t.status === 'pendiente' && t.execState === 'aceptada' && t.points.length > 0 && t.points.every((p) => puntoHecho(t, p.key) && t.marks[p.key]?.by.startsWith('Brain'));
function content(d: TaskDraft, cur?: SeoTask) {
  // Los enlaces ya puestos dejan de pedirse, pero siguen en el checklist: el avance no vuelve a empezar.
  const points = cur && d.origin === 'enlaces' ? mergePoints(cur.points, cur.marks, d.points ?? []) : (d.points ?? []);
  const title = d.target ? tituloEnlaces(points.length, d.target) : d.title;
  return { points, title: title.slice(0, 300), why: d.why, gain: d.gain, steps: d.steps, doneWhen: d.doneWhen, evidence: d.evidence, prepared: d.prepared, confidence: d.confidence, level: d.level, priority: d.priority, minutes: d.minutes, requestRef: d.requestRef ?? null, requestUrl: d.requestUrl ?? null, cycleLineId: d.cycleLineId ?? null };
}

/** Acaban de revisar la web: lo que ya está arreglado se marca ahora, no mañana. */
export async function trasRevision(tenantId: string, projectId: string): Promise<void> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId), eq(projects.service, 'seo'), eq(projects.status, 'active'))).limit(1);
  if (!p) return;
  await syncTasks(tenantId, projectId);
  // Después, los artículos publicados a mano en WordPress: si su web no contesta, lo demás ya está al día.
  const a = await checkWordPressDrafts(tenantId, projectId);
  if (a.published || a.back) await syncTasks(tenantId, projectId);
}
/** Pasada de toda la cuenta (planificador). Un proyecto que falla no para a los demás. */
export async function syncAllTasks(tenantId: string): Promise<{ projects: number; created: number; moved: number; failed: number }> {
  const rows = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.service, 'seo'), eq(projects.status, 'active')));
  const out = { projects: rows.length, created: 0, moved: 0, failed: 0 };
  for (const r of rows) {
    try {
      const x = await syncTasks(tenantId, r.id);
      out.created += x.created;
      out.moved += x.moved;
    } catch (e) {
      out.failed++;
      console.error('[seo] tareas:', r.id, e instanceof Error ? e.message : e);
    }
  }
  return out;
}

/** Lo último que se comprobó de lo que está a la vista, y quién la terminó. */
export type TaskCheck = { kind: string; note: string | null; at: string };
export type TaskEnd = { kind: string; byName: string; at: string; /** El motivo, si lo dio una persona al cerrarla. */ note: string | null };
export type TaskView = Omit<SeoTask, 'createdAt' | 'updatedAt' | 'doneAt'> & { check: TaskCheck | null; end: TaskEnd | null; createdAt: string; updatedAt: string; doneAt: string | null; projectName: string; assigneeName: string | null; /** Técnica de su propuesta del plan, si viene de una. */ technique?: string | null; /** Páginas de su propuesta del plan. */ urls: string[]; purpose: TaskPurpose; /** Su apuesta sigue activa en la estrategia vigente. */ betActive: boolean };
export type TaskFilter = { projectId?: string; assigneeId?: string | null; status?: string[] };
export const ABIERTAS = ['pendiente', 'esperando'];
export const TERMINADAS = ['hecha', 'verificada', 'no_problema', 'cerrada'];
/** Cuándo se terminó: al marcarla o, si se cerró de otra forma, su último cambio. */
const FIN_SQL = sql<Date>`coalesce(${seoTasks.doneAt}, ${seoTasks.updatedAt})`;

/** Para qué sirve cada apuesta: una sola consulta para toda la lista. */
async function purposes(tenantId: string, lineIds: string[]): Promise<Map<string, { purpose: NonNullable<TaskPurpose>; active: boolean }>> {
  if (!lineIds.length) return new Map();
  const rows = (await db.execute(sql`
    SELECT l.id, l.playbook, (l.status = 'activa' AND c.status = 'activo') AS active, c.name, v.doc->'goal'->>'title' AS goal,
      (SELECT b->>'title' FROM jsonb_array_elements(v.doc->'bets') b WHERE b->>'key' = l.playbook LIMIT 1) AS bet
    FROM ${seoCycleLines} l JOIN ${seoCycles} c ON c.id = l.cycle_id
    LEFT JOIN LATERAL (SELECT doc FROM seo_strategy_versions WHERE cycle_id = c.id ORDER BY n DESC LIMIT 1) v ON true
    WHERE l.tenant_id = ${tenantId} AND l.id IN (${sql.join(lineIds.map((id) => sql`${id}::uuid`), sql`, `)})`)) as unknown as { id: string; playbook: string; active: boolean; name: string; goal: string | null; bet: string | null }[];
  return new Map(rows.map((r) => [r.id, { active: r.active, purpose: { lineId: r.id, bet: r.bet ?? PLAYBOOKS[r.playbook as PlaybookKey]?.label ?? r.playbook, goal: r.goal ?? r.name } }]));
}

const END_KINDS = ['hecha', 'encargo_cerrado', 'cerrada_sola', 'apuesta_retirada', 'programa_parado', 'pasa_estrategia', 'no_problema', 'dada_por_buena', 'sin_comprobacion'];
/** De los historiales, en una consulta: la comprobación que vale ahora y quién terminó cada tarea. */
async function marksOf(tenantId: string, tasks: SeoTask[]): Promise<(t: SeoTask) => { check: TaskCheck | null; end: TaskEnd | null }> {
  const rows = tasks.length ? await db.selectDistinctOn([seoTaskEvents.taskId, seoTaskEvents.kind], { id: seoTaskEvents.taskId, kind: seoTaskEvents.kind, note: seoTaskEvents.note, by: seoTaskEvents.byName, at: seoTaskEvents.createdAt }).from(seoTaskEvents).where(and(eq(seoTaskEvents.tenantId, tenantId), inArray(seoTaskEvents.taskId, tasks.map((t) => t.id)), inArray(seoTaskEvents.kind, [...END_KINDS, 'verificada', 'falta', 'sin_ver', 'sin_leer', 'reabierta', 'sigue_mal']))).orderBy(seoTaskEvents.taskId, seoTaskEvents.kind, desc(seoTaskEvents.createdAt)) : [];
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.id, [...(by.get(r.id) ?? []), r]);
  return (t) => {
    const mine = (by.get(t.id) ?? []).sort((a, b) => b.at.getTime() - a.at.getTime());
    const open = t.status === 'pendiente' || t.status === 'esperando';
    // Hecha otra vez, lo que faltaba antes ya no cuenta. Abierta, solo vale «falta» y si nadie la ha reabierto después.
    const last = mine.find((e) => ['verificada', 'falta', 'sin_ver', 'sin_leer', 'reabierta', 'sigue_mal'].includes(e.kind));
    const ok = last && (open ? last.kind === 'falta' : t.status === 'hecha' ? ['sin_ver', 'sin_leer'].includes(last.kind) && (!t.doneAt || last.at >= t.doneAt) : last.kind === 'verificada');
    const end = open ? undefined : mine.find((e) => END_KINDS.includes(e.kind) || (e.kind === 'verificada' && e.by !== SYSTEM));
    return { check: ok ? { kind: last.kind, note: last.note, at: last.at.toISOString() } : null, end: end ? { kind: end.kind, byName: end.by, at: end.at.toISOString(), note: end.kind === 'dada_por_buena' || end.kind === 'no_problema' ? end.note : null } : null };
  };
}

/** Cuánto se tarda de verdad frente a lo previsto en las propuestas: mediana de las tareas con tiempo apuntado en 90 días. */
async function paceOf(tenantId: string, now: Date): Promise<number> {
  const rows = await db
    .select({ real: seoTasks.actualMinutes, est: seoPlanItems.estHours })
    .from(seoTasks)
    .innerJoin(seoPlanItems, and(eq(seoPlanItems.tenantId, seoTasks.tenantId), sql`${seoPlanItems.id}::text = ${seoTasks.originRef}`))
    .where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.origin, 'plan'), inArray(seoTasks.status, ['hecha', 'verificada', 'cerrada']), sql`${seoTasks.actualMinutes} > 0 AND ${seoPlanItems.estHours} > 0`, sql`${seoTasks.doneAt} >= ${new Date(now.getTime() - 90 * 86_400_000).toISOString()}::timestamp`));
  return paceFactor(rows.map((r) => ({ real: r.real!, planned: Number(r.est) * 60 })));
}

/** La tarea suelta de enlaces hacia una página. `busy`: alguien la empezó o falta comprobarla. */
export async function looseLinkTask(tenantId: string, projectId: string, url: string): Promise<{ id: string; busy: boolean } | null> {
  const [t] = await db.select().from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTasks.origin, 'enlaces'), eq(seoTasks.dedupeKey, LINK_KEY(url)))).limit(1);
  if (!t) return null;
  return { id: t.id, busy: t.status === 'hecha' || (['pendiente', 'esperando'].includes(t.status) && (await startedIds(db, [t])).has(t.id)) };
}
/** La estrategia se encarga de esos enlaces: su tarea suelta sin empezar se cierra para no pedirlos dos veces. */
export async function closeForStrategy(tenantId: string, projectId: string, url: string): Promise<void> {
  const t = await looseLinkTask(tenantId, projectId, url);
  if (t && !t.busy) await db.transaction((tx) => closeTasks(tx, tenantId, [t.id], 'Estos enlaces los lleva la tarea de la estrategia', SYSTEM, 'pasa_estrategia'));
}

const ofFilter = (tenantId: string, f: TaskFilter) =>
  and(
    eq(seoTasks.tenantId, tenantId),
    // Fuera de su ficha, un cliente en pausa o archivado no pide trabajo.
    f.projectId ? eq(seoTasks.projectId, f.projectId) : eq(projects.status, 'active'),
    f.assigneeId === undefined ? undefined : f.assigneeId === null ? isNull(seoTasks.assigneeId) : eq(seoTasks.assigneeId, f.assigneeId),
    f.status?.length ? inArray(seoTasks.status, f.status) : undefined
  );

async function views(tenantId: string, where: SQL | undefined, page?: { limit: number; offset: number }): Promise<TaskView[]> {
  const q = db
    .select({ t: seoTasks, project: projects.name, client: clients.name, technique: seoPlanItems.technique, urls: seoPlanItems.urls })
    .from(seoTasks)
    .innerJoin(projects, eq(projects.id, seoTasks.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(seoPlanItems, PLAN_ITEM)
    .where(where)
    .orderBy(desc(FIN_SQL), desc(seoTasks.id));
  const [rows, people] = await Promise.all([page ? q.limit(page.limit).offset(page.offset) : q, teamPeople(tenantId)]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  const [why, marks] = await Promise.all([purposes(tenantId, [...new Set(rows.flatMap(({ t }) => t.cycleLineId ?? []))]), marksOf(tenantId, rows.map(({ t }) => t))]);
  const of = (id: string | null) => (id ? why.get(id) : undefined);
  return rows.map(({ t, project, client, technique, urls }) => ({ ...t, ...marks(t), technique, urls: urls ?? [], purpose: of(t.cycleLineId)?.purpose ?? null, betActive: of(t.cycleLineId)?.active ?? false, createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString(), doneAt: t.doneAt?.toISOString() ?? null, projectName: client ?? project, assigneeName: t.assigneeId ? (names.get(t.assigneeId) ?? null) : null }));
}
const PLAN_ITEM = and(eq(seoPlanItems.tenantId, seoTasks.tenantId), sql`${seoPlanItems.id} = CASE WHEN ${seoTasks.origin} = 'plan' AND ${seoTasks.originRef} ~ '^[0-9a-f-]{36}$' THEN ${seoTasks.originRef}::uuid END`);

/** Las tareas que cumplen el filtro, por orden de trabajo y SIN tope: una pendiente antigua nunca deja de verse. */
export async function listTasks(tenantId: string, f: TaskFilter = {}): Promise<TaskView[]> {
  return sortTasks(await views(tenantId, ofFilter(tenantId, f)), madridToday());
}
export async function getTask(tenantId: string, id: string): Promise<TaskView | null> {
  return (await views(tenantId, and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.id, id))))[0] ?? null;
}

/** Terminadas de los últimos días, lo último primero. */
export async function recentDone(tenantId: string, days: number, f: Pick<TaskFilter, 'projectId' | 'assigneeId'> = {}): Promise<TaskView[]> {
  return views(tenantId, and(ofFilter(tenantId, { ...f, status: TERMINADAS }), sql`${FIN_SQL} >= now() - make_interval(days => ${days}::int)`));
}

export const HISTORY_PAGE = 50;
export type HistoryFilter = { projectId?: string; assigneeId?: string; tipo?: TipoTarea; texto?: string; pagina?: number };
const llana = (x: SQL | typeof seoTasks.title) => sql`translate(lower(${x}), 'áéíóúàèìòùäëïöüâêîôûñç', 'aeiouaeiouaeiouaeiounc')`;
/** Todo lo terminado, también de clientes en pausa: de 50 en 50 y con buscador. */
export async function historyTasks(tenantId: string, f: HistoryFilter): Promise<{ rows: TaskView[]; total: number }> {
  const texto = (f.texto ?? '').trim().slice(0, 100).replace(/[\\%_]/g, '\\$&');
  const como = llana(sql`${`%${texto}%`}::text`);
  const tipos = f.tipo ? { plan: tecnicasDe(f.tipo), resto: origenesDe(f.tipo) } : null;
  const where = and(
    eq(seoTasks.tenantId, tenantId),
    inArray(seoTasks.status, TERMINADAS),
    f.projectId ? eq(seoTasks.projectId, f.projectId) : undefined,
    f.assigneeId ? eq(seoTasks.assigneeId, f.assigneeId) : undefined,
    texto ? sql`(${llana(seoTasks.title)} LIKE ${como} OR ${llana(sql`coalesce(${clients.name}, ${projects.name})`)} LIKE ${como})` : undefined,
    tipos ? or(tipos.resto.length ? inArray(seoTasks.origin, tipos.resto) : undefined, tipos.plan.length ? and(eq(seoTasks.origin, 'plan'), inArray(seoPlanItems.technique, tipos.plan)) : undefined, f.tipo === 'otro' ? and(eq(seoTasks.origin, 'plan'), sql`(${seoPlanItems.technique} IS NULL OR ${seoPlanItems.technique} <> ALL(${sql.param(CON_TIPO)}::text[]))`) : undefined) : undefined
  );
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(seoTasks).innerJoin(projects, eq(projects.id, seoTasks.projectId)).leftJoin(clients, eq(clients.id, projects.clientId)).leftJoin(seoPlanItems, PLAN_ITEM).where(where);
  const pagina = Math.min(Math.max(1, Math.floor(f.pagina ?? 1) || 1), Math.max(1, Math.ceil(n / HISTORY_PAGE)));
  return { rows: await views(tenantId, where, { limit: HISTORY_PAGE, offset: (pagina - 1) * HISTORY_PAGE }), total: n };
}
/** Clientes con algo terminado, también en pausa. */
export async function historyClients(tenantId: string): Promise<{ id: string; name: string }[]> {
  const rows = await db.selectDistinct({ id: projects.id, name: sql<string>`coalesce(${clients.name}, ${projects.name})` }).from(seoTasks).innerJoin(projects, eq(projects.id, seoTasks.projectId)).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(seoTasks.tenantId, tenantId), inArray(seoTasks.status, TERMINADAS)));
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
/** Técnicas que ya tienen un tipo: lo demás es «Otra». */
const CON_TIPO = (['enlaces', 'contenido', 'error', 'estructura', 'diseno'] as TipoTarea[]).flatMap(tecnicasDe);

export type TaskEventView = { id: string; kind: string; byName: string; note: string | null; at: string };
export async function taskEvents(tenantId: string, taskId: string): Promise<TaskEventView[]> {
  const rows = await db.select().from(seoTaskEvents).where(and(eq(seoTaskEvents.tenantId, tenantId), eq(seoTaskEvents.taskId, taskId))).orderBy(desc(seoTaskEvents.createdAt)).limit(300);
  return rows.map((e) => ({ id: e.id, kind: e.kind, byName: e.byName, note: e.note, at: e.createdAt.toISOString() }));
}

export type Answer = { kind: 'hecha'; /** Tiempo real, si lo apunta. */ minutes?: number | null; /** Da por hechos los puntos sin marcar. */ completar?: boolean; /** Por qué la cierra Brain. */ motivo?: string } | { kind: 'no_problema'; note: string } | { kind: 'esperar'; reason: WaitReason; until?: string | null; note?: string | null } | { kind: 'reabrir' } | { kind: 'responder'; note: string };
/** Respuesta de una persona. Con encargo, «hecha» no lo cierra: se dice en la pantalla y se cierra donde está. */
export async function answerTask(tenantId: string, taskId: string, a: Answer, by: { name: string; userId: number | null }, now = new Date()): Promise<{ ok: boolean; error?: string; projectId?: string; /** No hay nada que comprobar después. */ closed?: boolean; /** Puntos del checklist sin marcar: hay que decidir antes de terminar. */ faltanPuntos?: number }> {
  const today = madridToday(now);
  const open = ['pendiente', 'esperando'];
  let set: Partial<Omit<typeof seoTasks.$inferInsert, 'actualMinutes'>> & { actualMinutes?: number | null | ReturnType<typeof sql> };
  let from = open;
  let kind: string;
  let note: string | null = null;
  if (a.kind === 'hecha' || a.kind === 'no_problema') {
    const pega = await brainLaTiene(tenantId, taskId);
    if (pega) return { ok: false, error: pega };
  }
  if (a.kind === 'hecha') {
    if (a.minutes != null && !validMinutes(a.minutes)) return { ok: false, error: 'Pon el tiempo en minutos, entre 1 y 1440' };
    const [t] = await db.select({ origin: seoTasks.origin, originRef: seoTasks.originRef, dedupeKey: seoTasks.dedupeKey, status: seoTasks.status, points: seoTasks.points, marks: seoTasks.marks }).from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).limit(1);
    const faltan = t && open.includes(t.status) ? sinMarcar(t) : [];
    if (faltan.length && !a.completar) return { ok: false, faltanPuntos: faltan.length, error: faltan.length === 1 ? 'Falta un punto por marcar.' : `Faltan ${faltan.length} puntos por marcar.` };
    const days = t ? await verifyDays(tenantId, t) : 7;
    const marca = { by: by.name.slice(0, 120), at: now.toISOString() };
    set = { status: 'hecha', doneAt: now, ...(faltan.length ? { marks: sql`${seoTasks.marks} || ${JSON.stringify(Object.fromEntries(faltan.map((p) => [p.key, marca])))}::jsonb` as never } : {}), verifyOn: addDays(today, days), waitUntil: null, waitReason: null, // Si volvió, el tiempo se suma: es trabajo de más.
      ...(a.minutes ? { actualMinutes: sql`coalesce(${seoTasks.actualMinutes}, 0) + ${a.minutes}::int` } : {}) };
    kind = 'hecha';
    note = a.minutes ? `Tardó ${a.minutes} min` : (a.motivo ?? null);
  } else if (a.kind === 'no_problema') {
    note = a.note.trim();
    if (note.length < 3) return { ok: false, error: 'Di por qué no es un problema' };
    set = { status: 'no_problema', waitUntil: addDays(today, 90), waitReason: null };
    kind = 'no_problema';
  } else if (a.kind === 'esperar') {
    note = a.note?.trim() || null;
    if (a.reason === 'atascado' && !note) return { ok: false, error: 'Cuenta en qué te has atascado' };
    const until = a.until && /^\d{4}-\d{2}-\d{2}$/.test(a.until) ? a.until : addDays(today, a.reason === 'hoy_no' ? 1 : a.reason === 'cliente' ? 7 : 2);
    if (until <= today || until > addDays(today, 120)) return { ok: false, error: 'Elige una fecha entre mañana y cuatro meses' };
    set = { status: 'esperando', waitReason: a.reason, waitUntil: a.reason === 'atascado' ? null : until };
    kind = a.reason;
  } else if (a.kind === 'responder') {
    // Quien ayuda contesta aquí: la respuesta queda en el historial y la tarea vuelve a «Pendiente».
    note = a.note.trim();
    if (note.length < 3) return { ok: false, error: 'Escribe la respuesta' };
    from = ['esperando'];
    set = { status: 'pendiente', waitUntil: null, waitReason: null };
    kind = 'respondida';
  } else {
    from = ['esperando', 'hecha', 'no_problema', 'cerrada', 'verificada'];
    set = { status: 'pendiente', waitUntil: null, waitReason: null, verifyOn: null, doneAt: null };
    kind = 'reabierta';
  }
  const res = await db.transaction(async (tx) => {
    const [row] = await tx.update(seoTasks).set({ ...set, updatedAt: now }).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId), inArray(seoTasks.status, from), a.kind === 'responder' ? eq(seoTasks.waitReason, 'atascado') : undefined)).returning();
    if (!row) return { ok: false, error: 'La tarea ya no está en ese estado. Recarga la página.' };
    await tx.insert(seoTaskEvents).values(event(row, kind, by.name, by.userId, note));
    const recordatorio = row.origin === 'plan' && row.originRef && (kind === 'hecha' || kind === 'no_problema' || kind === 'reabierta') ? await reminderAnswered(tx, row, kind, by.name, today) : false;
    return { ok: true, projectId: row.projectId, closed: recordatorio && kind === 'hecha', row: kind === 'reabierta' && !recordatorio ? row : null };
  });
  if ('row' in res && res.row) await settleBack(res.row, now);
  return { ok: res.ok, ...('error' in res ? { error: res.error } : { projectId: res.projectId, closed: res.closed }) };
}

/** Marca o desmarca un punto. Solo con la tarea abierta: lo terminado se reabre antes. */
export async function markPoint(tenantId: string, taskId: string, key: string, on: boolean, by: { name: string }): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const marca = JSON.stringify({ [key]: { by: by.name.slice(0, 120), at: new Date().toISOString() } });
  // Quitar la que puso Brain es decir que sigue mal: se apunta, o la volvería a poner.
  const sigue = JSON.stringify({ [key]: { by: by.name.slice(0, 120), at: new Date().toISOString(), falta: DESMARCADO } });
  // En una sola orden: dos personas marcando a la vez no se pisan.
  const [row] = await db
    .update(seoTasks)
    .set({ marks: on ? sql`${seoTasks.marks} || ${marca}::jsonb` : sql`CASE WHEN ${seoTasks.marks}->${key}::text->>'sola' = 'true' THEN ${seoTasks.marks} || ${sigue}::jsonb ELSE ${seoTasks.marks} - ${key}::text END` })
    .where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId), inArray(seoTasks.status, ABIERTAS), sql`${seoTasks.points} @> ${JSON.stringify([{ key }])}::jsonb`))
    .returning({ projectId: seoTasks.projectId });
  return row ? { ok: true, projectId: row.projectId } : { ok: false, error: 'Este punto ha cambiado. Hemos actualizado la tarea.' };
}

/** Comentario de una persona. `id` lo pone quien escribe: enviarlo dos veces no lo duplica. */
export async function commentTask(tenantId: string, taskId: string, id: string, text: string, by: { name: string; userId: number }): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const note = text.trim();
  if (!note) return { ok: false, error: 'Escribe el comentario' };
  if (note.length > 2000) return { ok: false, error: 'El comentario pasa de 2000 letras' };
  const [t] = await db.select({ projectId: seoTasks.projectId }).from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).limit(1);
  if (!t) return { ok: false, error: 'Tarea no encontrada' };
  await db.insert(seoTaskEvents).values({ id, tenantId, taskId, kind: 'comentario', byName: by.name.slice(0, 120), userId: by.userId, note }).onConflictDoNothing({ target: seoTaskEvents.id });
  return { ok: true, projectId: t.projectId };
}

/** El tiempo de una tarea que se marcó desde la lista: una vez por cada vez que se hace. Si volvió, se suma, como en la ficha. */
export async function logMinutes(tenantId: string, taskId: string, minutes: number, by: { name: string; userId: number }): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  if (!validMinutes(minutes)) return { ok: false, error: 'Pon el tiempo en minutos, entre 1 y 1440' };
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).limit(1).for('update');
    if (!t) return { ok: false, error: 'Tarea no encontrada' };
    // Manda la última vez que se dio por hecha, esté como esté ahora: Brain pudo devolverla antes de contestar.
    const [ultimo] = await tx.select({ kind: seoTaskEvents.kind, note: seoTaskEvents.note }).from(seoTaskEvents).where(and(eq(seoTaskEvents.taskId, taskId), inArray(seoTaskEvents.kind, ['hecha', 'tiempo', 'reabierta']))).orderBy(desc(seoTaskEvents.createdAt)).limit(1);
    if (ultimo?.kind !== 'hecha' || ultimo.note) return { ok: false, error: 'El tiempo ya estaba apuntado o la tarea se ha reabierto.' };
    await tx.update(seoTasks).set({ actualMinutes: (t.actualMinutes ?? 0) + minutes }).where(eq(seoTasks.id, t.id));
    await tx.insert(seoTaskEvents).values(event(t, 'tiempo', by.name, by.userId, `Tardó ${minutes} min`));
    return { ok: true, projectId: t.projectId };
  });
}

export async function assignTask(tenantId: string, taskId: string, personId: string | null, by: { name: string; userId: number }): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const person = personId ? (await teamPeople(tenantId)).find((p) => p.id === personId) : null;
  if (personId && !person) return { ok: false, error: 'Esa persona no está en el equipo' };
  const [row] = await db.update(seoTasks).set({ assigneeId: personId, assignedBy: by.name.slice(0, 120), updatedAt: new Date() }).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).returning();
  if (!row) return { ok: false, error: 'Tarea no encontrada' };
  await db.insert(seoTaskEvents).values(event(row, 'asignada', by.name, by.userId, person?.name ?? 'Sin asignar'));
  return { ok: true, projectId: row.projectId };
}

/** Recién aprobada una propuesta: crea su tarea y la deja a nombre de quien se eligió (id de ClickUp). */
export async function tareaDePropuesta(tenantId: string, projectId: string, itemId: string, clickupId: string | null, by: { name: string; userId: number }): Promise<void> {
  await syncTasks(tenantId, projectId);
  if (!clickupId) return;
  const [people, [t]] = await Promise.all([
    teamDirectory()?.people(tenantId) ?? [],
    db.select({ id: seoTasks.id, assigneeId: seoTasks.assigneeId }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTasks.origin, 'plan'), eq(seoTasks.originRef, itemId))).limit(1)
  ]);
  const p = people.find((x) => x.clickupUserId === clickupId);
  if (t && p && t.assigneeId !== p.profileId) await assignTask(tenantId, t.id, p.profileId, by);
}

/** Tarea que abre una persona desde una novedad o un ensayo. Repetirla devuelve la misma. */
export async function createManualTask(tenantId: string, projectId: string, d: TaskDraft, by: string): Promise<string> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new Error('Proyecto no encontrado');
  const who = await responsibles(tenantId, projectId);
  const [row] = await db.insert(seoTasks).values({ tenantId, projectId, dedupeKey: d.dedupeKey, origin: d.origin, originRef: d.originRef, ...content(d), assigneeId: d.assigneeId ?? who.seo, assignedBy: by.slice(0, 120), dueOn: d.dueOn ?? null }).onConflictDoNothing().returning();
  if (row) {
    await db.insert(seoTaskEvents).values(event(row, 'creada', by));
    return row.id;
  }
  const [old] = await db.select({ id: seoTasks.id }).from(seoTasks).where(and(eq(seoTasks.projectId, projectId), eq(seoTasks.dedupeKey, d.dedupeKey))).limit(1);
  return old.id;
}

export type Load = { id: string | null; name: string; open: number; minutes: number; waiting: number; stuck: number };
/** Carga por persona, para repartir (Clientes y Supervisión). */
export async function teamLoad(tenantId: string): Promise<Load[]> {
  const [rows, people] = await Promise.all([
    db
      .select({
        id: seoTasks.assigneeId,
        open: sql<number>`(count(*) filter (where ${seoTasks.status} = 'pendiente'))::int`,
        minutes: sql<number>`coalesce(sum(${seoTasks.minutes}) filter (where ${seoTasks.status} = 'pendiente'), 0)::int`,
        waiting: sql<number>`(count(*) filter (where ${seoTasks.status} = 'esperando'))::int`,
        stuck: sql<number>`(count(*) filter (where ${seoTasks.status} = 'esperando' and ${seoTasks.waitReason} = 'atascado'))::int`
      })
      .from(seoTasks)
      .innerJoin(projects, and(eq(projects.id, seoTasks.projectId), eq(projects.status, 'active')))
      .where(and(eq(seoTasks.tenantId, tenantId), inArray(seoTasks.status, ['pendiente', 'esperando'])))
      .groupBy(seoTasks.assigneeId),
    teamPeople(tenantId)
  ]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  return rows.map((r) => ({ id: r.id, name: r.id ? (names.get(r.id) ?? 'Persona sin ficha activa') : 'Sin asignar', open: Number(r.open), minutes: Number(r.minutes), waiting: Number(r.waiting), stuck: Number(r.stuck) })).sort((a, b) => b.minutes - a.minutes);
}
