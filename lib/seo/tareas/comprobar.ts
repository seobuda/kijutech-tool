import 'server-only';

// SEO · comprobar una tarea en cuanto se marca hecha (28 dic 2026; docs/seo/ADELANTAR-Y-COMPROBAR.md). Lee las páginas públicas
// del trabajo con el lector del núcleo y deja el resultado en el historial de la tarea. Una sola vía: el trabajo de cola
// «seo.tarea.comprobar» (clave por tarea); la pantalla espera y la pasada de 30 minutos encola lo que se quedó sin mirar.
// Sin IA ni consultas de pago. El efecto en Google se mide aparte, con sus plazos.
import { and, desc, eq, gte, inArray, lte, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlPages, crawlRuns, findings, seoContentOverlaps, seoContentPages, seoCycleSlots, seoLinkSuggestions, seoPlanItems, seoTaskEvents, seoTasks, type SeoTask } from '@/lib/db/schema';
import { registerReviewListener, workSource } from '@/lib/core/capabilities';
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { normalizeUrl } from '@/lib/core/crawl-extract';
import { markInterventionDone, reopenIntervention } from '@/lib/core/interventions';
import { enqueueJob, registerJobKind } from '@/lib/core/jobs';
import { urlKey } from '@/lib/seo/inventario/rules';
import { paginasQueSobran } from '@/lib/seo/paginas/datos';
import { destinosDelTexto, QUITAN } from '@/lib/seo/paginas/rules';
import { PLAN_SOURCE } from '@/lib/seo/plan/plan';
import { projectWebUrl } from '@/lib/seo/salud/audit';
import { claveUrl } from '@/lib/seo/tareas/rules';
import { articlePending, brainLaTiene, trasRevision } from '@/lib/seo/tareas/tareas';
import { busquedaDelTexto, comprobarCambio, comprobarEnlaces, comprobarHallazgos, comprobarRetirada, comprobarUnion, enlacesDelTexto, mismaPagina, notaDe, paginasDe, sameSite, type Enlace, type Foto, type Hallazgo, type Leida, type Resultado } from '@/lib/seo/tareas/comprobar-rules';

export const CHECK_JOB = 'seo.tarea.comprobar';
/** Lo que deja una comprobación en el historial. */
export const CHECK_EVENTS = ['verificada', 'falta', 'sin_ver', 'sin_leer'];
const MAX_PAGES = 40;
const MAX_RETRIES = 3;
const BUDGET_MS = 90_000;
/** Trabajos que se ven porque la página cambia. */
const CHANGES = new Set(['optimizar_al_alcance', 'web_cambio', 'recuperar_pagina', 'contenido_actualizado']);
/** Pueden hacerse sin tocar título, H1 ni texto (o decidiendo no tocarlos). */
const MAYBE_UNSEEN = new Set(['web_cambio', 'recuperar_pagina', 'contenido_actualizado']);
/** Lo marcado hecho hace más tiempo se comprueba, pero su encargo no se cierra solo. */
const CLOSE_WITHIN_MS = 48 * 3_600_000;

type Lector = (urls: string[], fresh?: boolean) => Promise<Map<string, Leida>>;
/** Lee páginas de la web del proyecto, de dos en dos y con tope. `fresh`: con un parámetro que se salta la caché de la web. */
function reader(web: string, fetcher: Fetcher): Lector {
  const until = Date.now() + BUDGET_MS;
  const one = async (url: string, fresh: boolean): Promise<Leida> => {
    const out: Leida = { url, finalUrl: url, status: 0, html: null, contentType: null, xRobots: null, error: null };
    let at = url;
    for (let hop = 0; hop < 5; hop++) {
      // Ni al empezar ni al redirigir se sale de la web del cliente.
      if (!sameSite(at, web)) return hop ? { ...out, status: 200, finalUrl: at, error: null } : { ...out, error: 'Fuera de la web del proyecto' };
      if (Date.now() > until) return { ...out, error: 'Se acabó el tiempo' };
      const ask = new URL(at);
      if (fresh) ask.searchParams.set('v', String(Date.now()));
      const r = await fetcher(ask.toString());
      const next = r.status >= 300 && r.status < 400 && r.location ? normalizeUrl(r.location, at) : null;
      if (!next) return { ...out, finalUrl: at, status: r.status, html: /html/i.test(r.contentType ?? '') ? r.body : null, contentType: r.contentType, xRobots: r.xRobots, error: r.error ?? null };
      const clean = new URL(next);
      if (fresh) clean.searchParams.delete('v');
      at = clean.toString();
    }
    return { ...out, error: 'Demasiadas redirecciones' };
  };
  return async (urls, fresh = false) => {
    const list = [...new Set(urls)].slice(0, MAX_PAGES);
    const out = new Map<string, Leida>();
    const work = async () => {
      for (let u = list.shift(); u; u = list.shift()) out.set(u, await one(u, fresh));
    };
    await Promise.all([work(), work()]);
    return out;
  };
}

/** Mira y, si algo no cuadra, vuelve a leer sin caché antes de decir que falta. */
async function twice<R extends Resultado>(read: Lector, urls: string[], judge: (m: Map<string, Leida>) => R): Promise<R> {
  const first = await read(urls);
  const r = judge(first);
  if (r.estado === 'bien' || r.estado === 'sin_ver') return r;
  const again = await read(urls, true);
  // Una segunda lectura rechazada (hay webs que no admiten el parámetro) no borra lo que ya se había leído.
  const good = (p?: Leida) => Boolean(p && !p.error && p.status > 0 && p.status < 400);
  for (const [u, p] of again) if (good(p) || !good(first.get(u))) first.set(u, p);
  return judge(first);
}

/** La página antes del encargo: el último rastreo terminado entonces. */
async function photoOf(projectId: string, url: string, before: Date): Promise<Foto | null> {
  const bare = url.replace(/\/+$/, '');
  const [p] = await db
    .select({ title: crawlPages.title, h1: crawlPages.h1, meta: crawlPages.metaDescription, words: crawlPages.wordCount, simhash: crawlPages.simhash, contentHash: crawlPages.contentHash })
    .from(crawlPages)
    .innerJoin(crawlRuns, eq(crawlRuns.id, crawlPages.runId))
    .where(and(eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'), lte(crawlRuns.finishedAt, before), inArray(crawlPages.url, [bare, `${bare}/`]), gte(crawlPages.statusCode, 200), lte(crawlPages.statusCode, 299)))
    .orderBy(desc(crawlRuns.finishedAt))
    .limit(1);
  return p ?? null;
}

type Vista = Resultado & { destino?: string; puestos?: string[]; /** Hay más páginas de las que se miran de una vez. */ parcial?: boolean };
/** Con parte de las páginas sin mirar no hay «bien» ni se cierra el encargo. */
const partial = (r: Resultado, total: number): Vista => (total <= MAX_PAGES || r.estado === 'falta' ? r : { ...r, estado: r.estado === 'bien' ? 'sin_ver' : r.estado, resumen: `Son ${total} páginas y se han mirado ${MAX_PAGES}. ${r.resumen}`, parcial: true });
const noSeVe = (resumen: string): Vista => ({ estado: 'sin_ver', resumen, faltan: [] });

/** Los enlaces de una tarea suelta: los que se enseñaron y, en las antiguas, los que falten por poner. */
async function looseLinks(t: SeoTask): Promise<{ to: string; links: Enlace[] } | null> {
  const rows = await db
    .select({ url: sql<string>`(SELECT p.url FROM seo_content_pages p WHERE p.id = ${seoLinkSuggestions.fromPage})`, anchor: seoLinkSuggestions.anchor, to: seoContentPages.url, status: seoLinkSuggestions.status })
    .from(seoLinkSuggestions)
    .innerJoin(seoContentPages, eq(seoContentPages.id, seoLinkSuggestions.toPage))
    .where(and(eq(seoLinkSuggestions.tenantId, t.tenantId), eq(seoLinkSuggestions.projectId, t.projectId), inArray(seoLinkSuggestions.status, ['propuesto', 'hecho']), sql`left('enlaces:' || ${seoContentPages.url}, 200) = ${t.dedupeKey}`));
  if (!rows.length) return null;
  // Solo se exige lo que la tarea enseñaba.
  const shown = new Set(t.evidence.map((e) => e.text));
  const seen = rows.filter((r) => shown.has(r.url));
  return { to: rows[0].to, links: (seen.length ? seen : rows.filter((r) => r.status === 'propuesto')).map((r) => ({ url: r.url, anchor: r.anchor })) };
}

/** Los enlaces que hay que ver. Los que salían de una página que conviene quitar ya no se exigen, pero tampoco se dan por puestos: si al final se queda, el enlace se vuelve a proponer. */
async function vigentes(t: SeoTask, links: Enlace[]): Promise<Enlace[]> {
  const fuera = await paginasQueSobran(t.tenantId, t.projectId);
  return links.filter((l) => !fuera.has(urlKey(l.url)));
}
async function lookLinks(t: SeoTask, to: string, all: Enlace[], read: Lector): Promise<Vista> {
  const links = await vigentes(t, all);
  if (!links.length) return { estado: 'bien', resumen: 'Estos enlaces ya no hacen falta: salían de páginas que conviene quitar.', faltan: [] };
  const r = await twice(read, links.map((x) => x.url), (m) => comprobarEnlaces(to, links, m));
  return { ...r, destino: to, puestos: r.puestos };
}

/** Los enlaces de una tarea que siguen haciendo falta, para que los ponga Brain. Nulo: no es de enlaces. */
export async function enlacesDeTarea(t: SeoTask): Promise<{ to: string; links: Enlace[] } | null> {
  if (t.origin === 'enlaces') {
    const l = await looseLinks(t);
    return l && { to: l.to, links: await vigentes(t, l.links) };
  }
  if (t.origin !== 'plan' || !t.originRef) return null;
  const [item] = await db.select({ urls: seoPlanItems.urls, description: seoPlanItems.description }).from(seoPlanItems).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, t.tenantId))).limit(1);
  const links = item ? enlacesDelTexto(item.description) : [];
  return links.length && item.urls[0] ? { to: item.urls[0], links: await vigentes(t, links) } : null;
}

async function look(t: SeoTask, read: Lector): Promise<Vista> {
  if (t.origin === 'enlaces') {
    const l = await looseLinks(t);
    if (!l?.links.length) return noSeVe('Esos enlaces ya no están en la lista. Se comprueba en el próximo repaso de la web.');
    return lookLinks(t, l.to, l.links, read);
  }
  if (t.origin === 'solape' && t.originRef) {
    if (!t.dedupeKey.endsWith(':unir')) return noSeVe('Google tarda en separarlas. Se comprueba en los próximos repasos.');
    const ps = await db.select({ url: seoContentPages.url }).from(seoContentOverlaps).innerJoin(seoContentPages, or(eq(seoContentPages.id, seoContentOverlaps.pageA), eq(seoContentPages.id, seoContentOverlaps.pageB))).where(and(eq(seoContentOverlaps.id, t.originRef), eq(seoContentOverlaps.tenantId, t.tenantId)));
    if (ps.length !== 2) return noSeVe('Una de las dos páginas ya no está en el mapa. Se comprueba en el próximo repaso.');
    return twice(read, ps.map((p) => p.url), (m) => comprobarUnion(m.get(ps[0].url)!, m.get(ps[1].url)!));
  }
  if (t.origin === 'articulo') {
    if (!(await articlePending(t.tenantId, t.projectId, t.dedupeKey))) return { estado: 'bien', resumen: 'El artículo ya ha pasado al siguiente paso.', faltan: [] };
    return { estado: 'falta', resumen: '', faltan: [t.dedupeKey.endsWith(':control') ? 'Falta crear el borrador en WordPress. Está en la ficha del artículo.' : 'Falta apuntar en la ficha del artículo la dirección donde se ha publicado.'], mal: [t.dedupeKey.endsWith(':control') ? { key: 'borrador', nota: 'El borrador todavía no existe.' } : { key: 'publicar', nota: 'Falta apuntar su dirección.' }] };
  }
  if (t.origin !== 'plan' || !t.originRef) return noSeVe('Este trabajo no se ve desde la web.');
  const [item] = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, t.tenantId))).limit(1);
  if (!item) return noSeVe('Este trabajo ya no está en el plan.');
  const links = enlacesDelTexto(item.description);
  if (links.length && item.urls[0]) return lookLinks(t, item.urls[0], links, read);
  if (QUITAN.has(item.technique) && item.urls.length) {
    const destinos = destinosDelTexto(item.description);
    const first = await read(item.urls);
    const r = comprobarRetirada(item.urls, destinos, first);
    if (r.estado === 'bien') return r;
    for (const [u, p] of await read(item.urls, true)) {
      const antes = first.get(u);
      // Primero se abría y sin la copia guardada ya no: puede ser la caché de la web. Se vuelve a mirar más tarde.
      if (antes && !antes.error && antes.status < 400 && (p.status === 404 || p.status === 410)) first.set(u, { ...p, error: 'La web todavía enseña una copia guardada' });
      else if (!p.error && p.status > 0) first.set(u, p);
    }
    return comprobarRetirada(item.urls, destinos, first);
  }
  if (CHANGES.has(item.technique) && item.urls.length) {
    const urls = item.urls.slice(0, MAX_PAGES);
    const before = new Map(await Promise.all(urls.map(async (u) => [u, await photoOf(t.projectId, u, item.decidedAt ?? item.createdAt)] as const)));
    return partial(await twice(read, urls, (m) => comprobarCambio(urls.map((u) => ({ leida: m.get(u)!, antes: before.get(u) ?? null })), busquedaDelTexto(item.description), !MAYBE_UNSEEN.has(item.technique))), item.urls.length);
  }
  if (!item.findingIds.length) return noSeVe('Este trabajo no se ve desde la web.');
  const todos = (await db.select({ kind: findings.kind, url: findings.url, evidence: findings.evidence, status: findings.status }).from(findings).where(and(eq(findings.tenantId, t.tenantId), inArray(findings.id, item.findingIds)))) as (Hallazgo & { status: string })[];
  if (!todos.length) return noSeVe('Este trabajo no se ve desde la web.');
  // Lo que una persona aceptó como está no se vuelve a mirar.
  const fs = todos.filter((f) => f.status !== 'aceptado' && f.status !== 'descartado');
  if (!fs.length) return { estado: 'bien', resumen: 'Las páginas se quedan como están: una persona lo aceptó.', faltan: [] };
  const urls = [...new Set(fs.flatMap(paginasDe))];
  return urls.length ? partial(await twice(read, urls, (m) => comprobarHallazgos(fs, m)), urls.length) : noSeVe('Esto depende de toda la web. Se comprueba en el próximo repaso.');
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Lo que hay detrás de la tarea también queda hecho: propuesta, hueco de la estrategia, solape. */
async function settle(tx: Tx, t: SeoTask, now: Date): Promise<void> {
  if (t.origin === 'solape' && t.originRef) await tx.update(seoContentOverlaps).set({ status: 'resuelto', updatedAt: now }).where(and(eq(seoContentOverlaps.id, t.originRef), eq(seoContentOverlaps.tenantId, t.tenantId)));
  if (t.origin !== 'plan' || !t.originRef) return;
  await tx.update(seoPlanItems).set({ status: 'hecha', updatedAt: now }).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, t.tenantId), eq(seoPlanItems.status, 'aprobada')));
  await tx.update(seoCycleSlots).set({ status: 'hecho', updatedAt: now }).where(and(eq(seoCycleSlots.planItemId, t.originRef), eq(seoCycleSlots.tenantId, t.tenantId), eq(seoCycleSlots.status, 'encargado')));
}
/** Si algo falta, nada de lo que hay detrás cuenta como hecho, aunque su encargo se cerrara en ClickUp. */
export async function unsettle(tx: Tx, t: Pick<SeoTask, 'tenantId' | 'origin' | 'originRef'>, now: Date): Promise<boolean> {
  if (t.origin !== 'plan' || !t.originRef) return false;
  const r = await tx.update(seoPlanItems).set({ status: 'aprobada', updatedAt: now }).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, t.tenantId), eq(seoPlanItems.status, 'hecha'))).returning({ id: seoPlanItems.id });
  await tx.update(seoCycleSlots).set({ status: 'encargado', updatedAt: now }).where(and(eq(seoCycleSlots.planItemId, t.originRef), eq(seoCycleSlots.tenantId, t.tenantId), eq(seoCycleSlots.status, 'hecho')));
  return r.length > 0;
}

/** Una tarea vuelve a estar por hacer: lo que hay detrás también, y sin el encargo ya cerrado. */
export async function settleBack(t: Pick<SeoTask, 'tenantId' | 'origin' | 'originRef' | 'requestRef'>, now = new Date()): Promise<void> {
  await detach(t, await db.transaction((tx) => unsettle(tx, t, now)));
}
/** Un encargo ya cerrado volvería a darla por hecha en la pasada horaria: se suelta. Si sigue abierto, se conserva, pero el trabajo deja de contar como hecho. */
async function detach(t: Pick<SeoTask, 'tenantId' | 'origin' | 'originRef' | 'requestRef'>, wasDone: boolean): Promise<void> {
  if (t.origin !== 'plan' || !t.originRef) return;
  const st = !wasDone && t.requestRef ? (await workSource()?.requestStatus?.(t.tenantId, [t.requestRef]).catch(() => []))?.[0] : null;
  await reopenIntervention(t.tenantId, PLAN_SOURCE, t.originRef, !(wasDone || st?.doneAt));
}

/** Cierra el encargo donde esté, si la fuente de trabajo sabe. Un fallo no deshace la comprobación. */
async function closeRequest(t: SeoTask, by: string, note: string): Promise<void> {
  if (!t.requestRef) return;
  await workSource()?.closeTask?.(t.tenantId, t.requestRef, by, note).catch((e) => console.error('[seo] cerrar encargo:', t.id, e instanceof Error ? e.message : e));
}

/** Lo marcado tras comprobar: bien, todo; falta algo, solo se quitan los puntos que se han visto mal. Sin leer la web no se toca nada. */
function marksAfter(t: SeoTask, r: Vista, now: Date): SeoTask['marks'] | null {
  if (!t.points.length || (r.estado !== 'bien' && !(r.estado === 'falta' && r.mal?.length))) return null;
  const out = { ...t.marks };
  const visto = { by: 'Brain', at: now.toISOString() };
  const mal = new Map((r.mal ?? []).map((m) => [m.key, m.nota]));
  const puestos = new Set((r.puestos ?? []).map(claveUrl));
  for (const p of t.points) {
    // «#2»: segundo enlace desde la misma página.
    const nota = mal.get(p.key) ?? mal.get(p.key.replace(/#\d+$/, ''));
    if (nota) out[p.key] = { ...visto, falta: nota };
    else if ((r.estado === 'bien' || puestos.has(p.key)) && (!out[p.key] || out[p.key].falta)) out[p.key] = visto;
  }
  return out;
}

/** Comprueba una tarea marcada como hecha. Nulo: ya no está hecha (alguien la reabrió o ya se comprobó). */
export async function checkTask(tenantId: string, taskId: string, fetcher: Fetcher = safeFetcher, now = new Date()): Promise<Resultado | null> {
  const [t] = await db.select().from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).limit(1);
  if (!t || t.status !== 'hecha') return null;
  const web = await projectWebUrl(tenantId, t.projectId);
  const r: Vista = web ? await look(t, reader(web, fetcher)) : noSeVe('El proyecto no tiene web en su ficha.');
  const kind = r.estado === 'bien' ? 'verificada' : r.estado;
  const saved = await db.transaction(async (tx) => {
    const marks = marksAfter(t, r, now);
    const set = r.estado === 'bien' ? { status: 'verificada', verifyOn: null } : r.estado === 'falta' ? { status: 'pendiente', verifyOn: null, doneAt: null } : {};
    // Solo si sigue hecha y es la misma vez: dos comprobaciones a la vez no repiten nada.
    const [row] = await tx.update(seoTasks).set({ ...set, ...(marks ? { marks } : {}), updatedAt: now }).where(and(eq(seoTasks.id, t.id), eq(seoTasks.status, 'hecha'), sql`date_trunc('milliseconds', ${seoTasks.doneAt}) IS NOT DISTINCT FROM ${t.doneAt?.toISOString() ?? null}::timestamp`)).returning({ id: seoTasks.id });
    if (!row) return null;
    await tx.insert(seoTaskEvents).values({ tenantId, taskId: t.id, kind, byName: 'Brain', note: notaDe(r).replace(/^Falta algo\.$/m, '').trim() || null, createdAt: now });
    if (r.puestos?.length && r.destino) {
      const pages = await tx.select({ id: seoContentPages.id, url: seoContentPages.url }).from(seoContentPages).where(and(eq(seoContentPages.projectId, t.projectId), eq(seoContentPages.tenantId, tenantId)));
      const to = pages.filter((p) => mismaPagina(p.url, r.destino!)).map((p) => p.id);
      const from = pages.filter((p) => r.puestos!.some((u) => mismaPagina(u, p.url))).map((p) => p.id);
      if (to.length && from.length) await tx.update(seoLinkSuggestions).set({ status: 'hecho', updatedAt: now }).where(and(eq(seoLinkSuggestions.projectId, t.projectId), inArray(seoLinkSuggestions.toPage, to), inArray(seoLinkSuggestions.fromPage, from), eq(seoLinkSuggestions.status, 'propuesto')));
    }
    if (r.estado === 'bien') await settle(tx, t, now);
    return { reopened: r.estado === 'falta' ? await unsettle(tx, t, now) : false };
  });
  if (!saved) return null;
  if (r.estado === 'falta') {
    await detach(t, saved.reopened);
    return r;
  }
  // Lo que Brain no puede ver lo da por terminado la persona: se empieza a medir y su encargo tampoco se queda abierto.
  const finished = r.estado !== 'sin_leer' && !r.parcial && now.getTime() - (t.doneAt ?? now).getTime() < CLOSE_WITHIN_MS;
  if ((r.estado === 'bien' || finished) && t.origin === 'plan' && t.originRef) await markInterventionDone(tenantId, PLAN_SOURCE, t.originRef, t.doneAt ?? now);
  if (finished) {
    const [who] = await db.select({ name: seoTaskEvents.byName }).from(seoTaskEvents).where(and(eq(seoTaskEvents.taskId, t.id), eq(seoTaskEvents.kind, 'hecha'))).orderBy(desc(seoTaskEvents.createdAt)).limit(1);
    if (who) await closeRequest(t, who.name, r.estado === 'bien' ? `Brain lo ha comprobado: ${r.resumen}` : 'Marcada como hecha en Brain.');
  }
  return r;
}

/** Una persona la da por buena con su motivo: queda a su nombre, no al de Brain. */
export async function acceptTask(tenantId: string, taskId: string, note: string, by: { name: string; userId: number }, now = new Date()): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const text = note.trim();
  if (text.length < 3) return { ok: false, error: 'Di por qué está bien así' };
  const pega = await brainLaTiene(tenantId, taskId);
  if (pega) return { ok: false, error: pega };
  const t = await db.transaction(async (tx) => {
    const [row] = await tx.update(seoTasks).set({ status: 'verificada', verifyOn: null, waitUntil: null, waitReason: null, doneAt: sql`coalesce(${seoTasks.doneAt}, ${now.toISOString()}::timestamp)`, updatedAt: now })
      // Solo tras una comprobación: no es un atajo para saltársela.
      .where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId), ne(seoTasks.origin, 'articulo'), inArray(seoTasks.status, ['pendiente', 'esperando', 'hecha']), sql`EXISTS (SELECT 1 FROM seo_task_events e WHERE e.task_id = ${seoTasks.id} AND e.kind IN ('falta', 'sin_ver', 'sin_leer', 'sigue_mal'))`))
      .returning();
    if (!row) return null;
    await tx.insert(seoTaskEvents).values({ tenantId, taskId, kind: 'dada_por_buena', byName: by.name.slice(0, 120), userId: by.userId, note: text.slice(0, 1000), createdAt: now });
    // Lo que se da por bueno no se vuelve a pedir, ni suelto ni en la estrategia.
    if (row.origin === 'plan' && row.originRef) {
      const [it] = await tx.select({ d: seoPlanItems.description, urls: seoPlanItems.urls }).from(seoPlanItems).where(and(eq(seoPlanItems.id, row.originRef), eq(seoPlanItems.tenantId, tenantId))).limit(1);
      const from = it ? enlacesDelTexto(it.d).map((e) => e.url) : [];
      if (from.length && it.urls[0]) await tx.update(seoLinkSuggestions).set({ status: 'descartado', updatedAt: now }).where(and(eq(seoLinkSuggestions.projectId, row.projectId), eq(seoLinkSuggestions.status, 'propuesto'), inArray(seoLinkSuggestions.toPage, tx.select({ id: seoContentPages.id }).from(seoContentPages).where(and(eq(seoContentPages.projectId, row.projectId), eq(seoContentPages.url, it.urls[0])))), inArray(seoLinkSuggestions.fromPage, tx.select({ id: seoContentPages.id }).from(seoContentPages).where(and(eq(seoContentPages.projectId, row.projectId), inArray(seoContentPages.url, from))))));
    }
    if (row.origin === 'enlaces') await tx.update(seoLinkSuggestions).set({ status: 'descartado', updatedAt: now }).where(and(eq(seoLinkSuggestions.projectId, row.projectId), eq(seoLinkSuggestions.status, 'propuesto'), sql`${seoLinkSuggestions.toPage} IN (SELECT id FROM seo_content_pages WHERE project_id = ${row.projectId} AND left('enlaces:' || url, 200) = ${row.dedupeKey})`));
    await settle(tx, row, now);
    return row;
  });
  if (!t) return { ok: false, error: 'La tarea ya no está en ese estado. Recarga la página.' };
  if (t.origin === 'plan' && t.originRef) await markInterventionDone(tenantId, PLAN_SOURCE, t.originRef, t.doneAt ?? now);
  await closeRequest(t, by.name, `La da por buena ${by.name}: ${text}`.slice(0, 1000));
  return { ok: true, projectId: t.projectId };
}

export async function enqueueCheck(tenantId: string, taskId: string, projectId: string): Promise<void> {
  await enqueueJob({ tenantId, kind: CHECK_JOB, payload: { taskId }, scopeType: 'proyecto', scopeId: projectId, priority: 1, dedupeKey: `${CHECK_JOB}:${taskId}`, maxAttempts: 1 });
}

/** Lo marcado como hecho que nadie ha mirado (se cerró en ClickUp, o la web no respondió). Tres intentos como mucho. */
export async function enqueueMissingChecks(tenantId: string, projectId?: string): Promise<number> {
  const rows = (await db.execute(sql`
    SELECT t.id, t.project_id FROM seo_tasks t JOIN projects p ON p.id = t.project_id AND p.status = 'active'
    WHERE t.tenant_id = ${tenantId} AND t.status = 'hecha' AND t.done_at > now() - interval '30 days' ${projectId ? sql`AND t.project_id = ${projectId}::uuid` : sql``}
      AND NOT EXISTS (SELECT 1 FROM seo_task_events e WHERE e.task_id = t.id AND e.kind = 'sin_ver' AND e.created_at >= t.done_at)
      AND (SELECT count(*) FROM seo_task_events e WHERE e.task_id = t.id AND e.kind = 'sin_leer' AND e.created_at >= t.done_at) < ${MAX_RETRIES}
    ORDER BY t.done_at LIMIT 40`)) as unknown as { id: string; project_id: string }[];
  for (const r of rows) await enqueueCheck(tenantId, r.id, r.project_id);
  return rows.length;
}

async function runCheck(tenantId: string, taskId: string): Promise<{ estado: string }> {
  try {
    // Si la reabrieron y la volvieron a marcar mientras se leía, la segunda vuelta mira la de ahora.
    return { estado: ((await checkTask(tenantId, taskId)) ?? (await checkTask(tenantId, taskId)))?.estado ?? 'nada' };
  } catch (e) {
    // Cuenta como intento: si falla siempre, no se repite cada media hora sin fin. Si el resultado ya se guardó, no se tapa.
    const [open] = await db.select({ id: seoTasks.id }).from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId), eq(seoTasks.status, 'hecha'))).limit(1).catch(() => []);
    if (open) await db.insert(seoTaskEvents).values({ tenantId, taskId, kind: 'sin_leer', byName: 'Brain', note: 'La comprobación ha fallado. Se intentará otra vez.' }).catch(() => undefined);
    throw e;
  }
}

let registered = false;
export function registerTaskChecks(): void {
  if (registered) return;
  registered = true;
  registerReviewListener('seo.tareas', (a) => trasRevision(a.tenantId, a.projectId));
  registerJobKind({ kind: CHECK_JOB, timeoutS: 240, maxConcurrent: 2, maxAttempts: 1, run: async (ctx, payload) => runCheck(ctx.tenantId, String(payload.taskId ?? '')) });
}
