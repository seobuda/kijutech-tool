import 'server-only';

// SEO · «Que lo haga Brain» (30 dic 2026). Pide el trabajo por el núcleo y se entera de cómo va: no conoce el módulo Web. Si
// ese módulo falla o está apagado, la tarea se sigue pudiendo hacer a mano.
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlLinks, crawlPages, crawlRuns, findings, projects, seoPlanItems, seoTaskEvents, seoTasks, type SeoPlanItem, type SeoTask } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { canExecute, executionSummary, onExecution, requestExecution, type ExecBy, type ExecEvent, type ExecState, type ExecSummary } from '@/lib/core/executions';
import { projectWebUrl } from '@/lib/core/project-web';
import { destinosDelTexto } from '@/lib/seo/paginas/rules';
import { busquedaDelTexto } from '@/lib/seo/tareas/comprobar-rules';
import { enlacesDeTarea, enqueueCheck } from '@/lib/seo/tareas/comprobar';
import { contextoBrain } from '@/lib/seo/tareas/contexto-brain';
import { ejecutorDe } from '@/lib/seo/tareas/ejecutor';
import { claveUrl, puntoHecho } from '@/lib/seo/tareas/rules';
import { answerTask, conBrainAhora } from '@/lib/seo/tareas/tareas';

type Trabajo = { receta: string; input: Record<string, unknown>; paginas: number };
async function filaDe(tenantId: string, taskId: string): Promise<SeoTask | null> {
  const [t] = await db.select().from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).limit(1);
  return t ?? null;
}

async function hallazgosDe(item: SeoPlanItem) {
  if (!item.findingIds.length) return [];
  return db.select({ url: findings.url, value: findings.value, evidence: findings.evidence }).from(findings).where(and(eq(findings.tenantId, item.tenantId), eq(findings.projectId, item.projectId), inArray(findings.id, item.findingIds)));
}
/** De un trabajo que mezcla errores, solo las direcciones que no existen. Las demás se quedan para una persona. */
async function con404(item: SeoPlanItem, urls: string[]): Promise<string[]> {
  const no = new Set((await hallazgosDe(item)).filter((f) => Number((f.evidence as { status?: unknown } | null)?.status ?? f.value) === 404).map((f) => f.url));
  return urls.filter((u) => no.has(u));
}
/** El motor no admite más de una vez; lo que falte vuelve a salir en el siguiente repaso de la web. */
const MAX_ORIGENES = 200;
/**
 * El hallazgo dice a qué páginas se enlaza con «nofollow»; aquí se saca desde cuáles, con el último rastreo. Un enlace repetido
 * en más de media web es del menú o del pie: no está en el contenido de ninguna página.
 */
async function paginasConNofollow(item: SeoPlanItem): Promise<{ url: string; to: string[] }[]> {
  const hacia = new Map((await hallazgosDe(item)).flatMap((f) => (f.evidence as { top?: { url?: unknown }[] } | null)?.top ?? []).flatMap((x) => (typeof x.url === 'string' ? [[sha1(x.url), x.url] as const] : [])));
  if (!hacia.size) return [];
  const [run] = await db.select({ id: crawlRuns.id, paginas: crawlRuns.pagesDone }).from(crawlRuns).where(and(eq(crawlRuns.tenantId, item.tenantId), eq(crawlRuns.projectId, item.projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'))).orderBy(desc(crawlRuns.finishedAt)).limit(1);
  if (!run) return [];
  const rows = await db
    .selectDistinct({ url: crawlPages.url, to: crawlLinks.toHash, anchor: crawlLinks.anchor })
    .from(crawlLinks)
    .innerJoin(crawlPages, and(eq(crawlPages.runId, crawlLinks.runId), eq(crawlPages.urlHash, crawlLinks.fromHash)))
    .where(and(eq(crawlLinks.runId, run.id), eq(crawlLinks.nofollow, true), inArray(crawlLinks.toHash, [...hacia.keys()]), ne(crawlLinks.fromHash, crawlLinks.toHash)))
    .orderBy(crawlPages.url);
  const clave = (r: { to: string; anchor: string | null }) => `${r.to}|${r.anchor ?? ''}`;
  const veces = new Map<string, number>();
  for (const r of rows) veces.set(clave(r), (veces.get(clave(r)) ?? 0) + 1);
  const out = new Map<string, Set<string>>();
  for (const r of rows) if (veces.get(clave(r))! <= Math.max(5, run.paginas / 2)) out.set(r.url, (out.get(r.url) ?? new Set()).add(hacia.get(r.to)!));
  return [...out].slice(0, MAX_ORIGENES).map(([url, to]) => ({ url, to: [...to] }));
}
/** Por qué no se ofrece Brain en un trabajo que otras veces sí hace. */
const NADA: Record<string, string> = {
  rotas: 'No queda ninguna dirección con error 404 que redirigir: lo demás se arregla a mano.',
  nofollow: 'Brain no ve esos enlaces dentro de los textos: suelen estar en el menú, el pie o el tema.'
};

/** Lo que Brain haría: solo lo que nadie ha marcado ya como hecho. */
async function trabajoDe(t: SeoTask): Promise<Trabajo | null> {
  const hecho = new Set(t.points.filter((p) => puntoHecho(t, p.key)).map((p) => p.key.replace(/#\d+$/, '')));
  const falta = (url: string) => !hecho.has(claveUrl(url));
  const l = await enlacesDeTarea(t);
  if (l) {
    const links = l.links.filter((x) => falta(x.url));
    return links.length ? { receta: 'enlaces', input: { to: l.to, links }, paginas: links.length } : null;
  }
  if (t.origin !== 'plan' || !t.originRef) return null;
  const [item] = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, t.tenantId))).limit(1);
  const e = ejecutorDe(t.origin, item?.technique);
  const urls = item?.urls.filter(falta) ?? [];
  if (!item || e.quien !== 'brain' || !urls.length) return null;
  if (e.receta === 'rotas' || e.receta === 'nofollow') {
    const pages = e.receta === 'rotas' ? (await con404(item, urls)).map((url) => ({ url })) : await paginasConNofollow(item);
    return pages.length ? { receta: e.receta, input: { pages }, paginas: pages.length } : null;
  }
  const busqueda = busquedaDelTexto(item.description);
  const input = (): Record<string, unknown> | null => {
    if (e.receta === 'meta') return { pages: urls.map((url) => ({ url, titulo: item.technique === 'titulo_reescrito', descripcion: item.technique === 'meta_descripcion', busqueda })) };
    if (e.receta === 'mejorar') return { pages: urls.map((url) => ({ url, encargo: `${item.title}\n${item.description}`.slice(0, 4000), busqueda })) };
    if (e.receta === 'redirigir') {
      const a = destinosDelTexto(item.description);
      const pairs = urls.flatMap((from) => (a.has(from) ? [{ from, to: a.get(from)! }] : []));
      return pairs.length ? { pairs } : null;
    }
    return e.receta === 'enlaces' ? null : { pages: urls.map((url) => ({ url })) };
  };
  const i = input();
  return i && { receta: e.receta, input: i, paginas: urls.length };
}
async function proyectoDe(t: SeoTask) {
  const [[p], webUrl] = await Promise.all([db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, t.projectId), eq(projects.tenantId, t.tenantId))).limit(1), projectWebUrl(t.tenantId, t.projectId)]);
  return { projectId: t.projectId, clientId: p?.clientId ?? null, webUrl };
}

export type EjecucionTarea =
  | { tipo: 'brain'; paginas: number; /** Enseña los cambios antes de publicarlos. */ antes: boolean; ultima: ExecSummary | null }
  | { tipo: 'no'; motivo: string; href?: string; enlace?: string; ultima: ExecSummary | null }
  | { tipo: 'persona'; motivo: string; ultima: ExecSummary | null };
/** Lo que se enseña en la ficha. Nunca lanza: sin esto, la tarea se hace a mano. */
export async function ejecucionDe(tenantId: string, taskId: string, technique: string | null): Promise<EjecucionTarea | null> {
  try {
    const t = await filaDe(tenantId, taskId);
    if (!t) return null;
    await conBrainAhora(t);
    const ultima = t.execRef ? await executionSummary('web', tenantId, t.execRef) : null;
    const e = ejecutorDe(t.origin, technique);
    if (e.quien === 'persona') return { tipo: 'persona', motivo: e.motivo, ultima };
    const w = await trabajoDe(t);
    if (!w) return ultima || NADA[e.receta] ? { tipo: 'no', motivo: NADA[e.receta] ?? '', ultima } : null;
    const d = await canExecute('web', tenantId, { ...(await proyectoDe(t)), recipe: w.receta });
    return d.ok ? { tipo: 'brain', paginas: w.paginas, antes: d.antes, ultima } : { tipo: 'no', motivo: d.message, href: d.href, enlace: d.enlace, ultima };
  } catch (e) {
    console.error('[seo] ejecución de la tarea:', taskId, e instanceof Error ? e.message : e);
    return null;
  }
}

export async function pedirABrain(tenantId: string, taskId: string, by: ExecBy): Promise<{ ok: true; id: string; projectId: string } | { ok: false; error: string }> {
  const t = await filaDe(tenantId, taskId);
  if (!t || !['pendiente', 'esperando'].includes(t.status)) return { ok: false, error: 'La tarea ya no está abierta. Recarga la página.' };
  if (await conBrainAhora(t)) return { ok: false, error: 'Brain ya está con esta tarea.' };
  const w = await trabajoDe(t);
  if (!w) return { ok: false, error: 'No queda nada que Brain pueda hacer en esta tarea.' };
  // Lo que sabe SEO viaja con el encargo: quien lo ejecuta no puede preguntárselo.
  const urls = [w.input.pages, w.input.links, w.input.pairs].flatMap((x) => (Array.isArray(x) ? (x as { url?: unknown }[]).map((y) => y.url) : [])).filter((u): u is string => typeof u === 'string');
  const contexto = await contextoBrain(tenantId, t.projectId, urls);
  const r = await requestExecution('web', tenantId, { recipe: w.receta, ...(await proyectoDe(t)), title: t.title, origin: { kind: 'seo_task', ref: t.id }, input: { ...w.input, contexto }, by });
  return r.ok ? { ok: true, id: r.id, projectId: t.projectId } : r;
}

const APUNTA: Partial<Record<ExecState, string>> = { por_revisar: 'brain_por_revisar', pausada: 'brain_parada', aceptada: 'brain_aceptada', deshecha: 'brain_deshecha' };
async function alCambiar(e: ExecEvent): Promise<void> {
  if (!e.origin.ref) return;
  const antes = await filaDe(e.tenantId, e.origin.ref);
  const [t] = await db.update(seoTasks).set({ execRef: e.id, execState: e.state, updatedAt: new Date() }).where(and(eq(seoTasks.id, e.origin.ref), eq(seoTasks.tenantId, e.tenantId))).returning();
  if (!t) return;
  const quien = e.by?.name ?? 'Brain';
  const kind = e.by && antes?.execRef !== e.id ? 'brain_encargada' : APUNTA[e.state];
  if (kind) await db.insert(seoTaskEvents).values({ tenantId: e.tenantId, taskId: t.id, kind, byName: quien.slice(0, 120), userId: e.by?.userId ?? null, note: e.state === 'pausada' ? (e.note?.slice(0, 1000) ?? null) : null });
  if (e.state === 'aceptada') await alAceptar(t, e);
  if (e.state === 'deshecha') await alDeshacer(t, e);
}
/** Lo revisado queda marcado. Si está todo, la tarea se cierra y SEO la comprueba por su cuenta, como cualquier otra. */
async function alAceptar(t: SeoTask, e: ExecEvent): Promise<void> {
  const mal = new Set(e.pendientes.map(claveUrl));
  const bien = new Set(e.urls.map(claveUrl).filter((k) => !mal.has(k)));
  const base = (k: string) => k.replace(/#\d+$/, '');
  const marca = { by: `Brain, revisado por ${e.by?.name ?? 'el equipo'}`.slice(0, 120), at: new Date().toISOString() };
  const nuevas = Object.fromEntries(t.points.filter((p) => bien.has(base(p.key))).map((p) => [p.key, marca]));
  const [row] = await db.update(seoTasks).set({ marks: sql`${seoTasks.marks} || ${JSON.stringify(nuevas)}::jsonb` }).where(eq(seoTasks.id, t.id)).returning();
  const quedan = row.points.filter((p) => !puntoHecho(row, p.key)).length;
  if (e.pendientes.length || quedan || !['pendiente', 'esperando'].includes(row.status) || !e.by) return;
  const r = await answerTask(e.tenantId, t.id, { kind: 'hecha', completar: true }, { name: e.by.name, userId: e.by.userId });
  if (r.ok && !r.closed) await enqueueCheck(e.tenantId, t.id, t.projectId);
}
async function alDeshacer(t: SeoTask, e: ExecEvent): Promise<void> {
  const suyas = Object.entries(t.marks).filter(([, m]) => m.by.startsWith('Brain, revisado por')).map(([k]) => k);
  if (suyas.length) await db.update(seoTasks).set({ marks: sql`${seoTasks.marks} - ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(suyas)}::jsonb))` }).where(eq(seoTasks.id, t.id));
  if (['hecha', 'verificada'].includes(t.status)) await answerTask(e.tenantId, t.id, { kind: 'reabrir' }, { name: e.by?.name ?? 'Brain', userId: e.by?.userId ?? null });
}
/** Tareas con algo de Brain por mirar, para avisar en el menú. */
export async function porRevisar(tenantId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), inArray(seoTasks.execState, ['lista', 'por_revisar', 'pausada'])));
  return Number(r?.n ?? 0);
}
export function registerSeoEjecuciones(): void {
  onExecution('seo_task', alCambiar);
}
