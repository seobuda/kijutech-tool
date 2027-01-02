import 'server-only';

// SEO · «Que lo haga Brain» (30 dic 2026). Pide el trabajo por el núcleo y se entera de cómo va: no conoce el módulo Web. Si
// ese módulo falla o está apagado, la tarea se sigue pudiendo hacer a mano.
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, findings, projects, seoContentOverlaps, seoContentPages, seoPlanItems, seoTaskEvents, seoTasks, type SeoPlanItem, type SeoTask } from '@/lib/db/schema';
import { canExecute, executionSummary, onExecution, requestExecution, type ExecBy, type ExecEvent, type ExecState, type ExecSummary } from '@/lib/core/executions';
import { projectWebUrl } from '@/lib/core/project-web';
import { destinosDelTexto } from '@/lib/seo/paginas/rules';
import { busquedaDelTexto } from '@/lib/seo/tareas/comprobar-rules';
import { enlacesDeTarea, enqueueCheck } from '@/lib/seo/tareas/comprobar';
import { contextoBrain } from '@/lib/seo/tareas/contexto-brain';
import { LO_PIDE_EL_PILOTO, loDecidioAlguien, pedidoDe, trasCaducar, yaPedido } from '@/lib/seo/piloto/rules';
import { ejecutorDe, MEDIR_CONTACTOS } from '@/lib/seo/tareas/ejecutor';
import { enlacesParaReforzar, loQueTenian, MAX_ORIGENES, ocultas, paginasConAnclasVacias, paginasConNofollow, desdeDonde, paginasConRodeo, paginasConSalientes, paginasVivas } from '@/lib/seo/tareas/origenes';
import { DE_WEB, encargoDeWeb } from '@/lib/seo/tareas/web-brain';
import { DE_PAGINA, DEJA_BORRADOR, comoVan, encargoDePagina } from '@/lib/seo/tareas/paginas-brain';
import { claveUrl, puntoHecho } from '@/lib/seo/tareas/rules';
import { answerTask, conBrainAhora } from '@/lib/seo/tareas/tareas';

type Trabajo = { receta: string; input: Record<string, unknown>; paginas: number; /** Todavía solo en las webs de prueba, aunque la habilidad ya esté probada. */ soloPruebas?: boolean };
async function filaDe(tenantId: string, taskId: string): Promise<SeoTask | null> {
  const [t] = await db.select().from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, tenantId))).limit(1);
  return t ?? null;
}

async function hallazgosDe(item: SeoPlanItem) {
  if (!item.findingIds.length) return [];
  return db.select({ kind: findings.kind, status: findings.status, severity: findings.severity, url: findings.url, value: findings.value, evidence: findings.evidence }).from(findings).where(and(eq(findings.tenantId, item.tenantId), eq(findings.projectId, item.projectId), inArray(findings.id, item.findingIds)));
}
/** De un trabajo que mezcla errores, solo las direcciones que no existen. Las demás se quedan para una persona. */
async function con404(item: SeoPlanItem, urls: string[]): Promise<string[]> {
  const no = new Set((await hallazgosDe(item)).filter((f) => Number((f.evidence as { status?: unknown } | null)?.status ?? f.value) === 404).map((f) => f.url));
  // Lo de Cloudflare no es una página: se coló en repasos antiguos.
  return urls.filter((u) => no.has(u) && !u.includes('/cdn-cgi/'));
}
const SOBRA_EN_EL_MAPA = new Set(['seo.noindex_in_sitemap', 'seo.non200_in_sitemap', 'seo.thanks_indexable']);
/** Por qué no se ofrece Brain en un trabajo que otras veces sí hace. */
const NADA: Record<string, string> = {
  rotas: 'No queda ninguna dirección con error 404 que arreglar: el resto va a mano.',
  nofollow: 'Brain no ve esos enlaces dentro de los textos: suelen estar en el menú, el pie o el tema.',
  cadenas: 'Brain no puede arreglar esos enlaces: míralos a mano en el menú, el pie y las redirecciones.',
  salientes: 'Brain no ve esos enlaces dentro de los textos: suelen estar en el menú, el pie o el tema.',
  mapa_sitio: 'El mapa falta, no se abre o lo cierra el robots.txt: se arregla en el plugin de SEO.',
  ocultar: 'No queda ninguna página que Brain pueda ocultar: míralo a mano.',
  indexacion: 'No queda ninguna página que Brain pueda preparar: míralo a mano.',
  soft404: 'Es la respuesta de toda la web a direcciones que no existen: se arregla en el servidor.',
  negocio: 'Falta la web o el cliente del proyecto: ponlos en «Editar proyecto».',
  pagina_servicio: 'El encargo no dice qué página falta: créala a mano.',
  pagina_zona: 'El encargo no dice de qué zona es la página: créala a mano.',
  contacto: 'Brain solo cambia teléfonos: el nombre y la dirección, a mano en WordPress.',
  telefono: 'Brain no ve qué teléfono falta por enlazar: míralo a mano.',
  imagenes: 'A las imágenes les falta el ancho y el alto: lo pone el tema, en WordPress.',
  nombres: 'Es algo del tema, como no dejar ampliar en el móvil: se cambia en WordPress.',
  actualizar: 'Lo que falta por actualizar es WordPress, no un plugin: hazlo a mano con una copia.',
  comentarios: 'Ninguna página tiene ya el rótulo de los comentarios como H1.',
  coletilla: 'Ya no hay varios títulos con ese mismo final: mira los que queden uno a uno.',
  hreflang: 'Brain no sabe qué página es la versión de cuál: únelas en el plugin de idiomas.',
  traducir: 'No consta qué idioma falta: míralo en el selector de la web.',
  recuperar: 'No consta que cambiaran su título o su descripción: busca otra causa a mano.',
  unir: 'No hay dos páginas claras que unir: míralo a mano.'
};
const BORRADOR_HECHO = 'El borrador ya está hecho: falta publicarlo en WordPress, en Páginas.';
const SIN_CREAR = 'Brain no ha creado nada: el motivo está en «Ver el detalle». Si la web ya tiene esa página, pulsa «No es un problema».';
/** Por qué no se pide otra vez. Null: se quedó a mano por falta de un dato, así que se puede repetir. */
const yaCreada = (c: { hechos: number; omitidos: number }): string | null => (c.hechos ? BORRADOR_HECHO : c.omitidos ? SIN_CREAR : null);
const APRENDE = 'Brain todavía está aprendiendo a hacer esto: de momento, a mano.';
const conPaginas = (receta: string, pages: { url: string }[]): Trabajo | null => (pages.length ? { receta, input: { pages }, paginas: pages.length } : null);
/** Falta que alguien las enlace: se eligen las páginas vecinas y lo hace la habilidad de poner enlaces. */
async function reforzar(item: SeoPlanItem, destinos: string[]): Promise<Trabajo | null> {
  const links = destinos.length ? (await enlacesParaReforzar(item, destinos)).slice(0, MAX_ORIGENES) : [];
  return links.length ? { receta: 'enlaces', input: { links }, paginas: new Set(links.map((l) => l.url)).size, soloPruebas: true } : null;
}
/** Lo que Brain acaba de hacer y le han aceptado no se vuelve a ofrecer. */
async function yaAceptada(t: SeoTask): Promise<string | null> {
  return t.execRef && t.execState === 'aceptada' ? ((await executionSummary('web', t.tenantId, t.execRef))?.recipe ?? null) : null;
}

/** Las dos páginas que una persona decidió unir, con lo que trae cada una. Con la redirección hecha no queda nada que unir. */
async function unirSolape(t: SeoTask): Promise<Trabajo | null> {
  if (!t.originRef || !t.dedupeKey.endsWith(':unir') || puntoHecho(t, 'redirigir')) return null;
  const urls = (await db.select({ url: seoContentPages.url }).from(seoContentOverlaps).innerJoin(seoContentPages, or(eq(seoContentPages.id, seoContentOverlaps.pageA), eq(seoContentPages.id, seoContentOverlaps.pageB))).where(and(eq(seoContentOverlaps.id, t.originRef), eq(seoContentOverlaps.tenantId, t.tenantId)))).map((p) => p.url).sort();
  if (urls.length !== 2) return null;
  const van = await comoVan(t.tenantId, t.projectId, urls);
  return { receta: 'unir', input: { grupos: [{ busqueda: null, paginas: urls.map((u) => van.get(u)!) }] }, paginas: 1 };
}
/** Lo que Brain haría: solo lo que nadie ha marcado ya como hecho. */
async function trabajoDe(t: SeoTask): Promise<Trabajo | null> {
  const hecho = new Set(t.points.filter((p) => puntoHecho(t, p.key)).map((p) => p.key.replace(/#\d+$/, '')));
  const falta = (url: string) => !hecho.has(claveUrl(url));
  const l = await enlacesDeTarea(t);
  if (l) {
    const links = l.links.filter((x) => falta(x.url));
    return links.length ? { receta: 'enlaces', input: { to: l.to, links }, paginas: links.length } : null;
  }
  if (t.origin === 'solape') return unirSolape(t);
  if (t.origin !== 'plan' || !t.originRef) return null;
  const [item] = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, t.tenantId))).limit(1);
  const e = ejecutorDe(t.origin, item?.technique, '', t.title);
  const urls = item?.urls.filter(falta) ?? [];
  if (!item || e.quien !== 'brain') return null;
  if (DE_PAGINA.has(e.receta)) {
    const x = await encargoDePagina(e.receta, item, urls);
    return x && { receta: e.receta, ...x };
  }
  if (t.title === MEDIR_CONTACTOS) {
    const url = await projectWebUrl(t.tenantId, item.projectId);
    return url ? { receta: e.receta, input: { url }, paginas: 1 } : null;
  }
  if (DE_WEB.has(e.receta)) {
    const todos = await hallazgosDe(item);
    // El ejemplo sale de una página que siga mal: las que ya se arreglaron no cuentan.
    // Ni lo que ya está marcado en la tarea: volver a escribirlo cuesta y confunde. La coletilla necesita verlos todos para saber la marca.
    const hs = e.receta === 'coletilla' ? todos : todos.filter((h) => (e.receta !== 'comentarios' || h.status === 'abierto') && (!h.url || falta(h.url)));
    const x = encargoDeWeb(e.receta, hs, e.receta === 'contacto' ? await paginasVivas(item) : []);
    const url = x && (await projectWebUrl(t.tenantId, item.projectId));
    // Lo que se ve en toda la web se comprueba en la portada: sin su dirección no se empieza.
    return x && url ? { receta: e.receta, input: { url, ...x.input }, paginas: x.paginas } : null;
  }
  if (!urls.length) return null;
  if (e.receta === 'rotas') {
    const rotas = await con404(item, urls);
    const desde = await desdeDonde(item, rotas);
    return conPaginas('rotas', rotas.map((url) => ({ url, ...(desde.has(url) ? { desde: desde.get(url) } : {}) })));
  }
  if (e.receta === 'nofollow') return conPaginas('nofollow', await paginasConNofollow(item, await hallazgosDe(item)));
  if (e.receta === 'recuperar') return conPaginas('recuperar', await loQueTenian(item, urls));
  if (['cadenas', 'salientes', 'soft404', 'indexacion', 'mapa_sitio', 'enlaces'].includes(e.receta)) {
    const hs = await hallazgosDe(item);
    // Que el mapa falte o no se abra es otra avería: no tiene páginas que quitar.
    if (e.receta === 'mapa_sitio') return conPaginas('mapa_sitio', urls.filter((u) => hs.some((h) => h.url === u && SOBRA_EN_EL_MAPA.has(h.kind))).map((url) => ({ url })));
    if (e.receta === 'cadenas') return conPaginas('cadenas', await paginasConRodeo(item, hs));
    if (e.receta === 'salientes') return conPaginas('salientes', await paginasConSalientes(item, hs));
    if (e.receta === 'soft404') {
      const suyas = hs.filter((h) => h.kind === 'seo.soft_404').flatMap((h) => { const x = (h.evidence as { urls?: unknown } | null)?.urls; return Array.isArray(x) ? x.filter((u): u is string => typeof u === 'string') : h.url ? [h.url] : []; });
      return conPaginas('soft404', [...new Set(suyas)].filter(falta).map((url) => ({ url })));
    }
    if (e.receta === 'indexacion') {
      const x = await ocultas(item, urls);
      return conPaginas('indexacion', x.ocultas.map((url) => ({ url }))) ?? reforzar(item, x.visibles);
    }
    // Primero los enlaces que ya existen y no dicen nada; después, los que faltan.
    const hecha = await yaAceptada(t);
    const anclas = hecha ? null : conPaginas('anclas', await paginasConAnclasVacias(item, hs));
    if (anclas) return anclas;
    const sueltas = new Set(hs.filter((h) => h.kind !== 'seo.anchor_generic').map((h) => h.url));
    return hecha === 'enlaces' ? null : reforzar(item, hs.length ? urls.filter((u) => sueltas.has(u)) : urls);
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
    return { pages: urls.map((url) => ({ url })) };
  };
  const i = input();
  return i && { receta: e.receta, input: i, paginas: urls.length };
}
async function proyectoDe(t: SeoTask) {
  const [[p], webUrl] = await Promise.all([db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, t.projectId), eq(projects.tenantId, t.tenantId))).limit(1), projectWebUrl(t.tenantId, t.projectId)]);
  return { projectId: t.projectId, clientId: p?.clientId ?? null, webUrl };
}

export type EjecucionTarea =
  | { tipo: 'brain'; paginas: number; /** Lo que cuenta ese número. */ cosa: 'páginas' | 'plugins'; /** Enseña los cambios antes de publicarlos. */ antes: boolean; /** Crea la página en borrador: la publica una persona. */ borrador?: boolean; ultima: ExecSummary | null }
  | { tipo: 'no'; motivo: string; href?: string; enlace?: string; ultima: ExecSummary | null }
  | { tipo: 'persona'; motivo: string; ultima: ExecSummary | null };
/** Lo que se enseña en la ficha. Nunca lanza: sin esto, la tarea se hace a mano. */
export async function ejecucionDe(tenantId: string, taskId: string, technique: string | null): Promise<EjecucionTarea | null> {
  try {
    const t = await filaDe(tenantId, taskId);
    if (!t) return null;
    await conBrainAhora(t);
    const ultima = t.execRef ? await executionSummary('web', tenantId, t.execRef) : null;
    const e = ejecutorDe(t.origin, technique, t.dedupeKey, t.title);
    if (e.quien === 'persona') return { tipo: 'persona', motivo: e.motivo, ultima };
    const w = await trabajoDe(t);
    if (!w) return ultima || NADA[e.receta] ? { tipo: 'no', motivo: NADA[e.receta] ?? '', ultima } : null;
    const ya = DEJA_BORRADOR.has(w.receta) && ultima?.state === 'aceptada' ? yaCreada(ultima.counts) : null;
    if (ya) return { tipo: 'no', motivo: ya, ultima };
    if (t.title === MEDIR_CONTACTOS && ultima?.state === 'aceptada') return { tipo: 'no', motivo: 'Brain ya apunta los contactos en la web. Falta marcarlos en Analytics.', ultima };
    const d = await canExecute('web', tenantId, { ...(await proyectoDe(t)), recipe: w.receta });
    if (d.ok && w.soloPruebas && !d.pruebas) return { tipo: 'no', motivo: APRENDE, ultima };
    return d.ok ? { tipo: 'brain', paginas: w.paginas, cosa: w.receta === 'actualizar' ? 'plugins' : 'páginas', antes: d.antes, borrador: DEJA_BORRADOR.has(w.receta), ultima } : { tipo: 'no', motivo: d.message, href: d.href, enlace: d.enlace, ultima };
  } catch (e) {
    console.error('[seo] ejecución de la tarea:', taskId, e instanceof Error ? e.message : e);
    return null;
  }
}

/** `piloto`: lo pide el piloto automático. Solo lo de su lista, lo que nadie ha pedido ya y siempre para ver antes. */
export async function pedirABrain(tenantId: string, taskId: string, by: ExecBy, opts: { piloto?: boolean; /** Recetas que esta web ya ha dicho que no admite. */ fuera?: Set<string> } = {}): Promise<{ ok: true; id: string; projectId: string } | { ok: false; error: string; /** No merece la pena probar con otra tarea. */ parar?: boolean; /** Lo dice la web, no la tarea: merece la pena contarlo. */ motivo?: string }> {
  const t = await filaDe(tenantId, taskId);
  if (!t || !['pendiente', 'esperando'].includes(t.status)) return { ok: false, error: 'La tarea ya no está abierta. Recarga la página.' };
  if (await conBrainAhora(t)) return { ok: false, error: 'Brain ya está con esta tarea.' };
  const w = await trabajoDe(t);
  if (!w) return { ok: false, error: 'No queda nada que Brain pueda hacer en esta tarea.' };
  if (DEJA_BORRADOR.has(w.receta) && t.execState === 'aceptada') {
    const ultima = t.execRef ? await executionSummary('web', tenantId, t.execRef) : null;
    const no = ultima ? yaCreada(ultima.counts) : BORRADOR_HECHO;
    if (no) return { ok: false, error: no };
  }
  const pedido = pedidoDe(w.receta, w.input);
  if (opts.piloto && (!LO_PIDE_EL_PILOTO.has(w.receta) || opts.fuera?.has(w.receta) || loDecidioAlguien(t) || yaPedido(t.execTries, pedido))) return { ok: false, error: 'Esto lo decide una persona.' };
  if (w.soloPruebas) {
    const d = await canExecute('web', tenantId, { ...(await proyectoDe(t)), recipe: w.receta });
    if (!d.ok || !d.pruebas) return { ok: false, error: d.ok ? APRENDE : d.message };
  }
  // Lo que sabe SEO viaja con el encargo: quien lo ejecuta no puede preguntárselo.
  const urls = [w.input.pages, w.input.links, w.input.pairs, ...((w.input.grupos as { paginas: unknown }[] | undefined) ?? []).map((g) => g.paginas)].flatMap((x) => (Array.isArray(x) ? (x as { url?: unknown }[]).map((y) => y.url) : [])).filter((u): u is string => typeof u === 'string');
  const contexto = await contextoBrain(tenantId, t.projectId, urls);
  const r = await requestExecution('web', tenantId, { recipe: w.receta, ...(await proyectoDe(t)), title: t.title, origin: { kind: 'seo_task', ref: t.id }, input: { ...w.input, contexto, ...(w.soloPruebas ? { soloPruebas: true } : {}), ...(opts.piloto ? { verAntes: true, piloto: true } : {}) }, by });
  if (!r.ok) {
    if (r.deLaReceta) opts.fuera?.add(w.receta);
    return { ...r, motivo: r.error };
  }
  await db.update(seoTasks).set({ execTries: [...t.execTries.filter((h) => h !== pedido), pedido].slice(-20) }).where(eq(seoTasks.id, t.id));
  return { ok: true, id: r.id, projectId: t.projectId };
}

const APUNTA: Partial<Record<ExecState, string>> = { por_revisar: 'brain_por_revisar', pausada: 'brain_parada', aceptada: 'brain_aceptada', deshecha: 'brain_deshecha', cancelada: 'brain_cancelada' };
async function alCambiar(e: ExecEvent): Promise<void> {
  if (!e.origin.ref) return;
  const antes = await filaDe(e.tenantId, e.origin.ref);
  const [t] = await db.update(seoTasks).set({ execRef: e.id, execState: e.state, updatedAt: new Date() }).where(and(eq(seoTasks.id, e.origin.ref), eq(seoTasks.tenantId, e.tenantId))).returning();
  if (!t) return;
  const quien = e.by?.name ?? 'Brain';
  // Cancelado sin que nadie lo pidiera: caducó esperando el visto bueno.
  const caduca = e.state === 'cancelada' && !e.by;
  if (caduca) await db.update(seoTasks).set({ execTries: trasCaducar(t.execTries) }).where(eq(seoTasks.id, t.id));
  const kind = e.by && antes?.execRef !== e.id ? 'brain_encargada' : caduca ? 'brain_caducada' : APUNTA[e.state];
  if (kind) await db.insert(seoTaskEvents).values({ tenantId: e.tenantId, taskId: t.id, kind, byName: quien.slice(0, 120), userId: e.by?.userId ?? null, note: e.state === 'pausada' ? (e.note?.slice(0, 1000) ?? null) : null });
  if (e.state === 'aceptada') await alAceptar(t, e);
  if (e.state === 'deshecha') await alDeshacer(t, e);
}
/** Trabajan en las páginas desde las que se enlaza, no en las de la tarea: que salgan bien no da por hecha ninguna de la lista. */
const DESDE_OTRAS = new Set(['nofollow', 'cadenas', 'salientes', 'anclas']);
/** Lo revisado queda marcado. Si está todo, la tarea se cierra y SEO la comprueba por su cuenta, como cualquier otra. */
async function alAceptar(t: SeoTask, e: ExecEvent): Promise<void> {
  const mal = new Set(e.pendientes.map(claveUrl));
  const receta = (await executionSummary('web', e.tenantId, e.id))?.recipe ?? '';
  const deOtras = DESDE_OTRAS.has(receta) || (receta === 'enlaces' && !(await enlacesDeTarea(t)));
  const asi = deOtras ? [] : (e.bien ?? []);
  const bien = new Set(deOtras ? [] : [...e.urls, ...asi.map((x) => x.url)].map(claveUrl).filter((k) => !mal.has(k)));
  const base = (k: string) => k.replace(/#\d+$/, '');
  const marca = { by: `Brain, revisado por ${e.by?.name ?? 'el equipo'}`.slice(0, 120), at: new Date().toISOString() };
  await aceptarAvisos(t, asi, marca.by);
  // Al unir, la que se retira queda en borrador (es la copia). Los enlaces hacia ella no los toca: ese punto sigue abierto.
  if (receta === 'unir' && t.origin === 'solape' && bien.size) for (const k of ['copia', 'pasar', 'redirigir']) bien.add(k);
  const nuevas = Object.fromEntries(t.points.filter((p) => bien.has(base(p.key))).map((p) => [p.key, marca]));
  const [row] = await db.update(seoTasks).set({ marks: sql`${seoTasks.marks} || ${JSON.stringify(nuevas)}::jsonb` }).where(eq(seoTasks.id, t.id)).returning();
  const quedan = row.points.filter((p) => !puntoHecho(row, p.key)).length;
  // Los contactos ya se apuntan en la web, pero sin marcarlos en Analytics nadie los ve: la tarea sigue abierta.
  if (t.title === MEDIR_CONTACTOS || DEJA_BORRADOR.has(receta) || e.pendientes.length || quedan || !['pendiente', 'esperando'].includes(row.status) || !e.by) return;
  const r = await answerTask(e.tenantId, t.id, { kind: 'hecha', completar: true }, { name: e.by.name, userId: e.by.userId });
  if (r.ok && !r.closed) await enqueueCheck(e.tenantId, t.id, t.projectId);
}
/** Brain vio que la página está bien así y una persona lo aceptó: su aviso no se vuelve a pedir, ni en otra auditoría. */
async function aceptarAvisos(t: SeoTask, asi: { url: string; motivo: string }[], by: string): Promise<void> {
  const ids = asi.length ? await avisosDeTarea(t) : [];
  if (ids.length) for (const x of asi) await db.update(findings).set({ status: 'aceptado', dismissedBy: by, dismissReason: x.motivo.slice(0, 1000) }).where(and(eq(findings.tenantId, t.tenantId), eq(findings.projectId, t.projectId), inArray(findings.id, ids), eq(findings.url, x.url), eq(findings.status, 'abierto'), ne(findings.kind, 'seo.canonical_broken')));
}
async function avisosDeTarea(t: SeoTask): Promise<string[]> {
  if (t.origin !== 'plan' || !t.originRef) return [];
  const [it] = await db.select({ f: seoPlanItems.findingIds }).from(seoPlanItems).where(and(eq(seoPlanItems.id, t.originRef), eq(seoPlanItems.tenantId, t.tenantId))).limit(1);
  return it?.f ?? [];
}
async function alDeshacer(t: SeoTask, e: ExecEvent): Promise<void> {
  const ids = e.bien?.length ? await avisosDeTarea(t) : [];
  if (ids.length) await db.update(findings).set({ status: 'abierto', dismissedBy: null, dismissReason: null }).where(and(eq(findings.tenantId, t.tenantId), inArray(findings.id, ids), eq(findings.status, 'aceptado'), sql`${findings.dismissedBy} LIKE 'Brain, revisado por%'`));
  const suyas = Object.entries(t.marks).filter(([, m]) => m.by.startsWith('Brain, revisado por')).map(([k]) => k);
  if (suyas.length) await db.update(seoTasks).set({ marks: sql`${seoTasks.marks} - ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(suyas)}::jsonb))` }).where(eq(seoTasks.id, t.id));
  if (['hecha', 'verificada'].includes(t.status)) await answerTask(e.tenantId, t.id, { kind: 'reabrir' }, { name: e.by?.name ?? 'Brain', userId: e.by?.userId ?? null });
}
const ESPERAN = ['lista', 'por_revisar', 'pausada'] as const;
export type Espera = { id: string; ref: string; titulo: string; cliente: string; estado: (typeof ESPERAN)[number] };
/** Lo que Brain ha preparado o terminado y espera a una persona: primero lo que falta aprobar. */
export async function brainEspera(tenantId: string, f: { projectId?: string; assigneeId?: string } = {}): Promise<Espera[]> {
  const rows = await db
    .select({ id: seoTasks.id, ref: seoTasks.execRef, titulo: seoTasks.title, cliente: sql<string>`coalesce(${clients.name}, ${projects.name})`, estado: seoTasks.execState })
    .from(seoTasks)
    .innerJoin(projects, eq(projects.id, seoTasks.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    // Una tarea sin responsable la puede mirar cualquiera: si no, nadie vería lo que hizo el piloto.
    .where(and(eq(seoTasks.tenantId, tenantId), inArray(seoTasks.execState, [...ESPERAN]), isNotNull(seoTasks.execRef), eq(projects.status, 'active'), f.projectId ? eq(seoTasks.projectId, f.projectId) : undefined, f.assigneeId ? or(eq(seoTasks.assigneeId, f.assigneeId), isNull(seoTasks.assigneeId)) : undefined))
    .orderBy(seoTasks.updatedAt)
    .limit(100);
  return (rows as Espera[]).sort((a, b) => ESPERAN.indexOf(a.estado) - ESPERAN.indexOf(b.estado));
}
export function registerSeoEjecuciones(): void {
  onExecution('seo_task', alCambiar);
}
