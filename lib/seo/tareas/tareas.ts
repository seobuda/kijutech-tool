import 'server-only';

// SEO v2 · tareas explicadas contra la base (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md §4). Lee solo tablas propias y
// del núcleo: ni IA ni llamadas externas. No crea encargos: si el trabajo ya tiene uno, guarda su referencia.
import { and, asc, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, findings, projects, seoArticleImages, seoArticles, seoBriefs, seoContentOverlaps, seoContentPages, seoLinkSuggestions, seoPlanItems, seoTaskEvents, seoTasks, type SeoTask } from '@/lib/db/schema';
import { alias } from 'drizzle-orm/pg-core';
import { techniqueRecipe } from '@/lib/seo/plan/rules';
import { articleStep } from '@/lib/seo/articulos/rules';
import { projectSettings, responsibles, teamPeople } from '@/lib/seo/equipo/equipo';
import { addDays, articleTask, linkTasks, nextMove, overlapTask, planTask, sortTasks, verifyDaysOf, type TaskDraft, type Verdict, type WaitReason } from '@/lib/seo/tareas/rules';

export const madridToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);
const SYSTEM = 'Brain';

type Source = { draft: TaskDraft; requestDone?: boolean };
const MAX_LINK_TASKS = 5;

async function planSources(tenantId: string, projectId: string): Promise<Source[]> {
  const rows = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), inArray(seoPlanItems.status, ['aprobada', 'hecha']))).limit(400);
  return rows.map((p) => ({
    requestDone: p.status === 'hecha',
    draft: planTask(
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
        requestUrl: p.requestUrl
      },
      projectId
    )
  }));
}

async function articleSources(tenantId: string, projectId: string): Promise<Source[]> {
  const [rows, settings] = await Promise.all([
    db
      .select({ a: seoArticles, briefStatus: seoBriefs.status, hasArticle: sql<boolean>`coalesce(${seoBriefs.data} ? 'article', false)`, wpPostId: seoBriefs.wpPostId, total: sql<number>`count(${seoArticleImages.id})::int`, ready: sql<number>`(count(*) filter (where ${seoArticleImages.status} = 'lista'))::int` })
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
  return rows.flatMap(({ a, briefStatus, hasArticle, wpPostId, total, ready }) => {
    const step = articleStep({ decision: a.decision, briefStatus, hasArticle, hasFinalHtml: Boolean(a.finalHtml), images: { total: Number(total), ready: Number(ready) }, imagesOff, wpPostId, checked: Boolean(a.checkedAt) });
    const draft = articleTask({ id: a.id, title: a.title, keyword: a.keyword, kind: a.kind, step, why: a.why, assigneeId: a.assigneeId, plannedOn: a.plannedOn }, projectId);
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

async function linkSources(tenantId: string, projectId: string): Promise<Source[]> {
  const rows = await db
    .select({ l: seoLinkSuggestions, from: pageA.url, to: pageB.url })
    .from(seoLinkSuggestions)
    .innerJoin(pageA, eq(pageA.id, seoLinkSuggestions.fromPage))
    .innerJoin(pageB, eq(pageB.id, seoLinkSuggestions.toPage))
    .where(and(eq(seoLinkSuggestions.tenantId, tenantId), eq(seoLinkSuggestions.projectId, projectId), eq(seoLinkSuggestions.status, 'propuesto')))
    .orderBy(asc(seoLinkSuggestions.priority), asc(seoLinkSuggestions.createdAt))
    .limit(5000);
  // Todos cuentan como vivos (si no, el sexto se daría por resuelto); cuántas tareas hay abiertas a la vez lo limita syncTasks.
  return linkTasks(rows.map(({ l, from, to }) => ({ id: l.id, from, to, anchor: l.anchor, reason: l.reason, priority: l.priority })), projectId).map((draft) => ({ draft }));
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

/** Pone al día las tareas de un proyecto. Repetirlo no duplica nada. */
export async function syncTasks(tenantId: string, projectId: string, now = new Date()): Promise<{ created: number; moved: number }> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new Error('Proyecto no encontrado');
  const today = madridToday(now);
  const [sources, who, existing] = await Promise.all([
    Promise.all([planSources(tenantId, projectId), articleSources(tenantId, projectId), overlapSources(tenantId, projectId), linkSources(tenantId, projectId)]).then((x) => x.flat()),
    responsibles(tenantId, projectId),
    db.select().from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId)))
  ]);
  const known = new Map(existing.map((t) => [t.dedupeKey, t]));
  const alive = new Map(sources.map((s) => [s.draft.dedupeKey, s]));
  let created = 0;
  let moved = 0;
  let openLinks = existing.filter((t) => t.origin === 'enlaces' && (t.status === 'pendiente' || t.status === 'esperando') && alive.has(t.dedupeKey)).length;
  for (const { draft: d, requestDone } of sources) {
    const cur = known.get(d.dedupeKey);
    if (!cur) {
      if (requestDone || (d.origin === 'enlaces' && openLinks >= MAX_LINK_TASKS)) continue; // terminado antes de existir la tarea: no se crea para cerrarla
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
      await db.update(seoTasks).set({ ...content(d), dueOn: cur.dueOn ?? d.dueOn ?? null, assigneeId, updatedAt: now })
        // Solo si nadie la cambió desde que se leyó; si no, se pone al día en la próxima pasada.
        .where(and(eq(seoTasks.id, cur.id), eq(seoTasks.status, cur.status), sql`${seoTasks.assigneeId} IS NOT DISTINCT FROM ${cur.assigneeId}::uuid`, sql`${seoTasks.assignedBy} IS NOT DISTINCT FROM ${cur.assignedBy}::varchar`));
    }
  }
  for (const t of existing) {
    // Novedades y ensayos los abre una persona: no tienen un origen que consultar.
    const manual = t.origin === 'novedad' || t.origin === 'ensayo';
    const src = alive.get(t.dedupeKey);
    const isAlive = manual || Boolean(src && !src.requestDone);
    const verdict = t.status === 'hecha' && t.verifyOn && t.verifyOn <= today ? await verdictOf(t, isAlive) : undefined;
    const m = nextMove(t, { alive: isAlive, requestDone: src?.requestDone, verdict }, today);
    if (!m) continue;
    // Condicionado al estado leído: si una persona respondió mientras tanto, manda lo suyo.
    const [row] = await db
      .update(seoTasks)
      .set({
        status: m.status,
        updatedAt: now,
        ...(m.status === 'pendiente' ? { waitUntil: null, waitReason: null, verifyOn: null, doneAt: null } : {}),
        ...(m.status === 'hecha' ? { verifyOn: m.verifyOn ?? addDays(today, await verifyDays(tenantId, t)), doneAt: t.doneAt ?? now } : {}),
        ...(m.returned ? { returns: sql`${seoTasks.returns} + 1` } : {})
      })
      .where(and(eq(seoTasks.id, t.id), eq(seoTasks.status, t.status)))
      .returning();
    if (!row) continue;
    moved++;
    if (m.event !== 'sin_dato_nuevo') await db.insert(seoTaskEvents).values(event(row, m.event, SYSTEM));
  }
  return { created, moved };
}
function content(d: TaskDraft) {
  return { title: d.title.slice(0, 300), why: d.why, gain: d.gain, steps: d.steps, doneWhen: d.doneWhen, evidence: d.evidence, prepared: d.prepared, confidence: d.confidence, level: d.level, priority: d.priority, minutes: d.minutes, requestRef: d.requestRef ?? null, requestUrl: d.requestUrl ?? null };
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

export type TaskView = Omit<SeoTask, 'createdAt' | 'updatedAt' | 'doneAt'> & { createdAt: string; updatedAt: string; doneAt: string | null; projectName: string; assigneeName: string | null };
export type TaskFilter = { projectId?: string; assigneeId?: string | null; status?: string[]; limit?: number };

export async function listTasks(tenantId: string, f: TaskFilter = {}): Promise<TaskView[]> {
  const [rows, people] = await Promise.all([
    db
      .select({ t: seoTasks, project: projects.name, client: clients.name })
      .from(seoTasks)
      .innerJoin(projects, eq(projects.id, seoTasks.projectId))
      .leftJoin(clients, eq(clients.id, projects.clientId))
      .where(
        and(
          eq(seoTasks.tenantId, tenantId),
          // Fuera de su ficha, un cliente en pausa o archivado no pide trabajo.
          f.projectId ? eq(seoTasks.projectId, f.projectId) : eq(projects.status, 'active'),
          f.assigneeId === undefined ? undefined : f.assigneeId === null ? sql`${seoTasks.assigneeId} IS NULL` : eq(seoTasks.assigneeId, f.assigneeId),
          f.status?.length ? inArray(seoTasks.status, f.status) : undefined
        )
      )
      .orderBy(desc(seoTasks.updatedAt))
      .limit(f.limit ?? 500),
    teamPeople(tenantId)
  ]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  return sortTasks(
    rows.map(({ t, project, client }) => ({ ...t, createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString(), doneAt: t.doneAt?.toISOString() ?? null, projectName: client ?? project, assigneeName: t.assigneeId ? (names.get(t.assigneeId) ?? null) : null })),
    madridToday()
  );
}

export type TaskEventView = { kind: string; byName: string; note: string | null; at: string };
export async function taskEvents(tenantId: string, taskId: string): Promise<TaskEventView[]> {
  const rows = await db.select().from(seoTaskEvents).where(and(eq(seoTaskEvents.tenantId, tenantId), eq(seoTaskEvents.taskId, taskId))).orderBy(desc(seoTaskEvents.createdAt)).limit(50);
  return rows.map((e) => ({ kind: e.kind, byName: e.byName, note: e.note, at: e.createdAt.toISOString() }));
}

export type Answer = { kind: 'hecha' } | { kind: 'no_problema'; note: string } | { kind: 'esperar'; reason: WaitReason; until?: string | null; note?: string | null } | { kind: 'reabrir' } | { kind: 'responder'; note: string };
/** Respuesta de una persona. Con encargo, «hecha» no lo cierra: se dice en la pantalla y se cierra donde está. */
export async function answerTask(tenantId: string, taskId: string, a: Answer, by: { name: string; userId: number }, now = new Date()): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const today = madridToday(now);
  const open = ['pendiente', 'esperando'];
  let set: Partial<typeof seoTasks.$inferInsert>;
  let from = open;
  let kind: string;
  let note: string | null = null;
  if (a.kind === 'hecha') {
    const [t] = await db.select({ origin: seoTasks.origin, originRef: seoTasks.originRef, dedupeKey: seoTasks.dedupeKey }).from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).limit(1);
    const days = t ? await verifyDays(tenantId, t) : 7;
    set = { status: 'hecha', doneAt: now, verifyOn: addDays(today, days), waitUntil: null, waitReason: null };
    kind = 'hecha';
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
    // Quien ayuda contesta aquí: la respuesta queda en el historial y la tarea vuelve a «Por hacer».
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
  return db.transaction(async (tx) => {
    const [row] = await tx.update(seoTasks).set({ ...set, updatedAt: now }).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId), inArray(seoTasks.status, from), a.kind === 'responder' ? eq(seoTasks.waitReason, 'atascado') : undefined)).returning();
    if (!row) return { ok: false, error: 'La tarea ya no está en ese estado. Recarga la página.' };
    await tx.insert(seoTaskEvents).values(event(row, kind, by.name, by.userId, note));
    return { ok: true, projectId: row.projectId };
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
      .where(and(eq(seoTasks.tenantId, tenantId), or(eq(seoTasks.status, 'pendiente'), and(eq(seoTasks.status, 'esperando'), isNotNull(seoTasks.waitUntil)))))
      .groupBy(seoTasks.assigneeId),
    teamPeople(tenantId)
  ]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  return rows.map((r) => ({ id: r.id, name: r.id ? (names.get(r.id) ?? 'Persona sin ficha activa') : 'Sin asignar', open: Number(r.open), minutes: Number(r.minutes), waiting: Number(r.waiting), stuck: Number(r.stuck) })).sort((a, b) => b.minutes - a.minutes);
}
