import 'server-only';

// SEO v2 · del artículo aprobado al borrador (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md D3-D5 y §6).
// Amplía el brief, uno a uno: el texto vive en seo_briefs.data.article y aquí solo está lo que se le añade. El paso se calcula.
// Publicar lo hace siempre una persona en WordPress. Lo que cuesta dinero se pide una vez; si falla, lo repite una persona.
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlPages, crawlRuns, projects, seoArticleImages, seoArticles, seoBriefs, seoContentPages, seoCycleSlots, seoProjectSettings, type SeoArticle, type SeoContentPage } from '@/lib/db/schema';
import { registerScheduled } from '@/lib/core/capabilities';
import { demoMode } from '@/lib/core/demo';
import { enqueueJob, registerJobKind } from '@/lib/core/jobs';
import { countWords, sanitizeArticleHtml, type Article } from '@/lib/seo/contenido/article-rules';
import { antesDePublicar, BriefError, briefToWordPress, conPlugin, despublicar, publicarBorrador, dropBrief, expireBriefs, markBriefUsed, ponerPortada, portadasDelPublicado, requestArticle, requestBrief, retryBrief, setBriefStatus } from '@/lib/seo/contenido/briefs';
import { vaPorTemas } from '@/lib/seo/expediente/semillas';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { esDeApoyo, nombraElTema, urlKey } from '@/lib/seo/inventario/rules';
import { responsibles, teamPeople, type Person } from '@/lib/seo/equipo/equipo';
import { projectWebUrl } from '@/lib/seo/salud/audit';
import { esContacto } from '@/lib/seo/salud/audit-rules';
import type { AlPublicar } from '@/lib/core/entradas';
import { expireImages, generateImage, imageProviderFor, imageSpentThisMonth } from '@/lib/seo/articulos/imagenes';
import { ALT_MAX, WRITING_MS, articleChecks, articleStep, blockers, composeArticle, enlaceAContacto, headingsOf, linkTargets, paginasAfines, plainText, planImages, renderFinalHtml, type ArticleCheck, type ArticleStep, type InventoryPage, type PlacedLink } from '@/lib/seo/articulos/rules';

/** Error con texto para la persona (el mismo tipo que los briefs, para que la acción lo enseñe tal cual). */
const fail = (msg: string) => new BriefError(msg);
const NOT_FOUND = 'Artículo no encontrado';

type BriefBody = { article?: Article & { at?: string; model?: string; editedBy?: string }; articleStatus?: { state?: string; at?: string }; words?: number | null; volume?: number | null; intent?: string | null; previousWpEditUrl?: string | null };
type Row = { a: SeoArticle; b: typeof seoBriefs.$inferSelect | null; s: typeof seoProjectSettings.$inferSelect | null };

async function load(tenantId: string, articleId: string): Promise<Row> {
  const [r] = await db
    .select({ a: seoArticles, b: seoBriefs, s: seoProjectSettings })
    .from(seoArticles)
    .leftJoin(seoBriefs, and(eq(seoBriefs.id, seoArticles.briefId), eq(seoBriefs.tenantId, tenantId)))
    .leftJoin(seoProjectSettings, and(eq(seoProjectSettings.projectId, seoArticles.projectId), eq(seoProjectSettings.tenantId, tenantId)))
    .where(and(eq(seoArticles.id, articleId), eq(seoArticles.tenantId, tenantId)))
    .limit(1);
  if (!r) throw fail(NOT_FOUND);
  return r;
}
const bodyOf = (b: Row['b']) => (b?.data ?? {}) as BriefBody;
/** redactando | fallido | hecho | null (nunca se pidió). Lo que lleva más de 15 min se da por cortado. */
function writingState(b: Row['b']): 'redactando' | 'fallido' | 'hecho' | null {
  const st = bodyOf(b).articleStatus;
  if (!st?.state) return bodyOf(b).article ? 'hecho' : null;
  if (st.state === 'redactando') return st.at && Date.now() - new Date(st.at).getTime() < WRITING_MS ? 'redactando' : 'fallido';
  return st.state === 'hecho' ? 'hecho' : 'fallido';
}
const open = (b: Row['b']) => Boolean(b && ['borrador', 'listo'].includes(b.status));

// --- Inventario -------------------------------------------------------------------------------------------------------------

/** `apartados`: los de lo publicado desde Brain que el rastreo aún no ha leído. */
type Inventory = { site: string | null; urls: Set<string>; pages: SeoContentPage[]; apartados: Map<string, string[]> };
async function inventoryOf(tenantId: string, projectId: string): Promise<Inventory> {
  const [site, leidas, publicados, [rastreo]] = await Promise.all([
    projectWebUrl(tenantId, projectId),
    db.select().from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true))).limit(3000),
    db.select().from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.projectId, projectId), eq(seoBriefs.status, 'usado'), isNotNull(seoBriefs.publishedUrl), isNull(seoBriefs.targetUrl))).orderBy(desc(seoBriefs.updatedAt)).limit(200),
    db.select({ at: crawlRuns.createdAt }).from(crawlRuns).where(and(eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'))).orderBy(desc(crawlRuns.createdAt)).limit(1)
  ]);
  // Lo que se acaba de publicar ya se puede enlazar. Si el rastreo pasó después y no la tiene, es que ya no está.
  const hay = new Set(leidas.map((p) => urlKey(p.url)));
  const nuevos = publicados.filter((b) => !hay.has(urlKey(b.publishedUrl!)) && (!rastreo || b.updatedAt > rastreo.at));
  const pages = [
    ...leidas,
    ...nuevos.map((b) => ({ id: b.id, url: b.publishedUrl!, title: bodyOf(b).article?.title ?? b.keyword, h1: null, mainQuery: b.keyword, topic: null, service: null, pageType: 'articulo', indexable: true, parentId: null, clicks: null }) as unknown as SeoContentPage)
  ];
  return { site, pages, urls: new Set(pages.filter((p) => p.indexable).map((p) => p.url)), apartados: new Map(nuevos.map((b) => [b.publishedUrl!, headingsOf(bodyOf(b).article?.html ?? '')])) };
}
const asPage = (p: SeoContentPage | undefined): InventoryPage | null => (p ? { id: p.id, url: p.url, title: p.title, h1: p.h1, mainQuery: p.mainQuery, topic: p.topic, service: p.service } : null);

/** H2 de cada página en el último rastreo, para comparar encabezados. */
async function headingsByUrl(projectId: string, conH3 = false): Promise<Map<string, string[]>> {
  const [run] = await db.select({ id: crawlRuns.id }).from(crawlRuns).where(and(eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'))).orderBy(desc(crawlRuns.createdAt)).limit(1);
  if (!run) return new Map();
  const rows = await db.select({ url: crawlPages.url, headings: crawlPages.headings }).from(crawlPages).where(eq(crawlPages.runId, run.id)).limit(3000);
  return new Map(rows.map((r) => {
    const h = r.headings as { h2?: string[]; h3?: string[] } | null;
    // Casi una de cada tres entradas de una web hecha a mano solo lleva H3.
    return [r.url, [...(h?.h2 ?? []).slice(0, 30), ...(conH3 ? (h?.h3 ?? []).slice(0, 30) : [])]];
  }));
}

// --- Pasos ------------------------------------------------------------------------------------------------------------------

/** Tras aprobar: crea el brief y lo enlaza. Repetirlo no crea otro; con el brief fallido, lo vuelve a preparar. */
export async function startArticle(tenantId: string, articleId: string, by: string): Promise<{ briefId: string }> {
  const { a: before, b } = await load(tenantId, articleId);
  if (before.decision !== 'aprobada') throw fail('Aprueba antes la propuesta en el mapa de contenidos.');
  if (b) {
    if (b.status === 'fallido') await retryBrief(tenantId, before.projectId, b.id);
    else if (b.status === 'archivado') await setBriefStatus(tenantId, before.projectId, b.id, 'borrador');
    return { briefId: b.id };
  }
  const ids = [before.targetPageId, before.mergePageId].filter((x): x is string => Boolean(x));
  const pages = ids.length ? await db.select({ id: seoContentPages.id, url: seoContentPages.url }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, before.projectId), inArray(seoContentPages.id, ids))) : [];
  const url = (id: string | null) => pages.find((p) => p.id === id)?.url ?? null;
  const target = url(before.targetPageId);
  const merge = url(before.mergePageId);
  if (before.kind !== 'nuevo' && !target) throw fail('Falta la página que se actualiza: elígela en el mapa de contenidos.');
  if (before.kind === 'fusionar' && !merge) throw fail('Falta la página que se une: elígela en el mapa de contenidos.');
  const who = before.assigneeId ? null : (await responsibles(tenantId, before.projectId)).articles;
  return db.transaction(async (tx) => {
    // El candado de la fila hace que dos clics creen un solo brief.
    const [a] = await tx.select().from(seoArticles).where(and(eq(seoArticles.id, articleId), eq(seoArticles.tenantId, tenantId))).for('update');
    if (!a || a.decision !== 'aprobada') throw fail(NOT_FOUND);
    if (a.briefId) return { briefId: a.briefId };
    const briefId = await requestBrief(tenantId, a.projectId, { keyword: a.keyword, topicKey: a.topicKey, targetUrl: a.kind === 'nuevo' ? null : target, newPage: a.kind === 'nuevo', mergeUrl: a.kind === 'fusionar' ? merge : null }, by);
    await tx.update(seoArticles).set({ briefId, assigneeId: a.assigneeId ?? who, updatedAt: new Date() }).where(eq(seoArticles.id, a.id));
    return { briefId };
  });
}

type GuionListo = { id: string; keyword: string; targetUrl: string | null; data: unknown };
/** ¿Este guion de la estrategia lo escribe Brain? Solo entradas nuevas: las páginas de servicio o de zona no son artículos. */
export async function esParaArticulo(projectId: string, b: GuionListo): Promise<boolean> {
  const d = (b.data ?? {}) as { paraArticulo?: boolean; request?: unknown; pageType?: string | null; intent?: string | null };
  if (!d.paraArticulo || d.request || b.targetUrl) return false;
  return d.pageType === 'articulo' || (!d.pageType && (!d.intent || d.intent === 'informacional')) || (await vaPorTemas(projectId));
}

/**
 * El guion de un tema aprobado en la estrategia pasa a ser un artículo y Brain lo escribe (1 ene 2027). Devuelve el motivo si no
 * puede ser. Repetirlo no crea otro. Lo que una persona descartó en el mapa no vuelve por aquí.
 */
export async function adoptBrief(tenantId: string, projectId: string, b: GuionListo, o: { title: string; topicKey: string | null; plannedOn: string; by: string }): Promise<{ ok: true; articleId: string } | { ok: false; reason: string }> {
  const who = (await responsibles(tenantId, projectId)).articles;
  const volume = Number((b.data as { volume?: number | null } | null)?.volume);
  const key = keywordKey(b.keyword).slice(0, 200);
  const r = await db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .insert(seoArticles)
      .values({ tenantId, projectId, dedupeKey: key, kind: 'nuevo', title: o.title.slice(0, 300), keyword: b.keyword, topicKey: o.topicKey, why: volume > 0 ? `Es un tema de la estrategia: se busca unas ${volume.toLocaleString('es-ES')} veces al mes y la web no lo responde.` : 'Es un tema de la estrategia que la web aún no responde.' })
      .onConflictDoNothing();
    const [a] = await tx.select().from(seoArticles).where(and(eq(seoArticles.projectId, projectId), eq(seoArticles.tenantId, tenantId), eq(seoArticles.dedupeKey, key))).for('update');
    if (!a) return { ok: false as const, reason: 'Este tema ya se trabaja en otro artículo' };
    if (a.briefId === b.id) return { ok: true as const, articleId: a.id };
    if (a.briefId || a.kind !== 'nuevo') return { ok: false as const, reason: 'Este tema ya se trabaja en otro artículo' };
    if (a.decision === 'descartada' && a.decidedAt) return { ok: false as const, reason: 'Una persona descartó este tema en el mapa de contenidos: recupéralo allí si lo quieres' };
    await tx
      .update(seoArticles)
      .set({ decision: 'aprobada', briefId: b.id, title: o.title.slice(0, 300), assigneeId: a.assigneeId ?? who, plannedOn: a.plannedOn ?? o.plannedOn, decidedBy: o.by.slice(0, 120), decidedAt: now, updatedAt: now })
      .where(eq(seoArticles.id, a.id));
    return { ok: true as const, articleId: a.id };
  });
  // Empieza a escribirse ya. Si falla, lo retoma la pasada de artículos.
  if (r.ok) await advanceArticle(tenantId, r.articleId, o.by).catch((e) => console.error('[seo] empezar el artículo:', r.articleId, e instanceof Error ? e.message : e));
  return r;
}

/** El texto que alguien pidió desde Briefs pasa a Artículos, que es donde se revisa y se publica. */
export async function briefToArticle(tenantId: string, projectId: string, briefId: string, by: string): Promise<{ ok: true; articleId: string } | { ok: false; reason: string }> {
  const [b] = await db.select().from(seoBriefs).where(and(eq(seoBriefs.id, briefId), eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.projectId, projectId)));
  const d = (b?.data ?? {}) as { article?: { title?: string } };
  if (!b || !['borrador', 'listo'].includes(b.status)) return { ok: false, reason: 'Ese brief ya no está abierto' };
  if (!d.article) return { ok: false, reason: 'Falta redactar el artículo' };
  if (b.targetUrl) return { ok: false, reason: 'Mejora una página que ya existe: aplícalo desde la propia página' };
  const [suyo] = await db.select({ id: seoArticles.id }).from(seoArticles).where(and(eq(seoArticles.tenantId, tenantId), eq(seoArticles.projectId, projectId), eq(seoArticles.briefId, b.id))).limit(1);
  if (suyo) return { ok: true, articleId: suyo.id };
  return adoptBrief(tenantId, projectId, b, { title: d.article.title || b.keyword, topicKey: b.topicKey, plannedOn: new Date().toISOString().slice(0, 10), by });
}

/** Condición de guardado: el texto sigue siendo el que se leyó. Si alguien lo cambió, no se escribe encima. */
const sameText = (briefId: string, at: string | undefined) => sql`EXISTS (SELECT 1 FROM seo_briefs x WHERE x.id = ${briefId} AND coalesce(x.data->'article'->>'at', '') = ${at ?? ''})`;

/** Enlaces internos sobre el texto ya limpio. Cambiar el HTML final siempre invalida el control. */
async function compose(tenantId: string, r: Row): Promise<boolean> {
  const art = bodyOf(r.b).article;
  if (!r.b || !art) return false;
  const [inv, heads] = await Promise.all([inventoryOf(tenantId, r.a.projectId), headingsByUrl(r.a.projectId, true)]);
  const byId = new Map(inv.pages.map((p) => [p.id, p]));
  const pillar = byId.get(r.a.pillarPageId ?? '');
  const siblings = pillar ? inv.pages.filter((p) => p.parentId === pillar.id).sort((x, y) => (y.clicks ?? 0) - (x.clicks ?? 0)).slice(0, 12) : [];
  const exclude = [r.a.targetPageId, r.a.mergePageId].map((id) => byId.get(id ?? '')?.url).filter((x): x is string => Boolean(x));
  const portada = new URL(inv.site ?? 'https://x.invalid').pathname;
  const candidatas = inv.pages.filter((p) => p.indexable && ['articulo', 'transaccional'].includes(p.pageType) && !exclude.includes(p.url) && URL.canParse(p.url) && new URL(p.url).pathname !== portada);
  const afines = paginasAfines({ keyword: r.a.keyword, title: art.title, texto: plainText(art.html) }, candidatas.map((p) => ({ ...asPage(p)!, clicks: p.clicks, headings: heads.get(p.url) ?? inv.apartados.get(p.url) ?? [] })));
  const contacto = inv.pages.find((p) => p.indexable && esContacto(p.url) && !exclude.includes(p.url));
  const targets = [...(contacto ? [enlaceAContacto(contacto.url)] : []), ...linkTargets({ pillar: asPage(pillar), service: asPage(byId.get(r.a.servicePageId ?? '')), siblings: siblings.map((p) => asPage(p)!), afines, exclude })];
  const out = composeArticle({ html: art.html, targets, inventory: inv.urls, site: inv.site });
  const done = await db.update(seoArticles).set({ finalHtml: out.html, links: out.links, checks: [], checkedAt: null, updatedAt: new Date() }).where(and(eq(seoArticles.id, r.a.id), sameText(r.b.id, art.at))).returning({ id: seoArticles.id });
  return done.length > 0;
}

/** Deja las filas de imágenes según el texto actual. Una imagen ya hecha se conserva y se coloca en el apartado que toque. */
async function ensureImages(tenantId: string, r: Row): Promise<void> {
  const art = bodyOf(r.b).article;
  if (!art) return;
  const plan = planImages({ title: art.title, keyword: r.a.keyword, html: art.html });
  await db.insert(seoArticleImages).values(plan.map((p) => ({ tenantId, articleId: r.a.id, slot: p.slot, position: p.position, afterHeading: p.afterHeading, prompt: p.prompt, alt: p.alt }))).onConflictDoNothing();
  for (const p of plan) {
    const same = and(eq(seoArticleImages.articleId, r.a.id), eq(seoArticleImages.tenantId, tenantId), eq(seoArticleImages.slot, p.slot), eq(seoArticleImages.position, p.position), sql`${seoArticleImages.afterHeading} IS DISTINCT FROM ${p.afterHeading}`);
    await db.update(seoArticleImages).set({ afterHeading: p.afterHeading, updatedAt: new Date() }).where(and(same, inArray(seoArticleImages.status, ['lista', 'generando'])));
    await db.update(seoArticleImages).set({ afterHeading: p.afterHeading, prompt: p.prompt, alt: p.alt, updatedAt: new Date() }).where(and(same, inArray(seoArticleImages.status, ['pendiente', 'fallida'])));
  }
}
const imagesOfArticle = (tenantId: string, articleId: string) =>
  db
    .select({ id: seoArticleImages.id, slot: seoArticleImages.slot, position: seoArticleImages.position, afterHeading: seoArticleImages.afterHeading, alt: seoArticleImages.alt, status: seoArticleImages.status, mime: seoArticleImages.mime, width: seoArticleImages.width, height: seoArticleImages.height, sizeBytes: seoArticleImages.sizeBytes, simulated: seoArticleImages.simulated, error: seoArticleImages.error, updatedAt: seoArticleImages.updatedAt })
    .from(seoArticleImages)
    .where(and(eq(seoArticleImages.articleId, articleId), eq(seoArticleImages.tenantId, tenantId)))
    .orderBy(desc(seoArticleImages.slot), seoArticleImages.position);

/** Pasa el control sobre el HTML final tal como está. `relink`: antes, vuelve a poner los enlaces. */
export async function recheck(tenantId: string, articleId: string, opts: { relink?: boolean } = {}): Promise<ArticleCheck[]> {
  let r = await load(tenantId, articleId);
  if (r.a.decision !== 'aprobada') throw fail('Este artículo no está aprobado.');
  if (!bodyOf(r.b).article) throw fail('Todavía no hay texto que comprobar.');
  if (writingState(r.b) === 'redactando') throw fail('Se está redactando: espera a que termine.');
  if (!r.a.finalHtml || opts.relink) {
    await compose(tenantId, r);
    r = await load(tenantId, articleId);
  }
  const art = bodyOf(r.b).article;
  if (!r.b || !art || !r.a.finalHtml) throw fail('El texto acaba de cambiar: prueba otra vez.');
  const [inv, heads, images] = await Promise.all([inventoryOf(tenantId, r.a.projectId), headingsByUrl(r.a.projectId), imagesOfArticle(tenantId, articleId)]);
  const skip = new Set([r.a.targetPageId, r.a.mergePageId, r.b?.id]);
  const words = Number(bodyOf(r.b).words);
  const otras = inv.pages.filter((p) => !skip.has(p.id));
  const checks = articleChecks({
    title: art.title,
    keyword: r.a.keyword,
    finalHtml: r.a.finalHtml,
    briefWords: words > 0 ? words : null,
    inventory: inv.urls,
    site: inv.site,
    others: otras.map((p) => ({ url: p.url, title: p.title, h1: p.h1, headings: heads.get(p.url) ?? inv.apartados.get(p.url) ?? [] })),
    images: images.map((i) => ({ slot: i.slot, status: i.status, alt: i.alt })),
    soloPublica: await vaPorTemas(r.a.projectId),
    suPagina: r.a.kind === 'nuevo' ? (otras.find((p) => p.indexable && !esDeApoyo(p.url) && new URL(p.url).pathname !== '/' && nombraElTema(r.a.keyword, p))?.url ?? null) : null
  });
  const saved = await db.update(seoArticles).set({ checks, checkedAt: new Date(), updatedAt: new Date() }).where(and(eq(seoArticles.id, articleId), eq(seoArticles.finalHtml, r.a.finalHtml), sameText(r.b.id, art.at))).returning({ id: seoArticles.id });
  if (!saved.length) throw fail('El texto acaba de cambiar: prueba otra vez.');
  return checks;
}

/** Avanza un artículo hasta donde se pueda sin una persona. Repetirlo no repite nada ya hecho ni ya pagado. */
export async function advanceArticle(tenantId: string, articleId: string, by = 'Brain'): Promise<{ step: ArticleStep; note: string | null }> {
  let r = await load(tenantId, articleId);
  const at = (step: ArticleStep, note: string | null = null) => ({ step, note });
  if (r.a.decision !== 'aprobada') return at('propuesta');
  if (!r.b) {
    await startArticle(tenantId, articleId, by);
    r = await load(tenantId, articleId);
  }
  if (r.b?.status === 'usado') return at('medicion');
  if (r.b?.wpPostId && r.b.wpPostId > 0) return at('borrador');
  if (!r.b || !open(r.b)) return at('brief', r.b?.status === 'fallido' ? (r.b.error ?? 'No se pudo preparar el brief.') : null);

  const writing = writingState(r.b);
  if (writing === 'redactando') return at('articulo', 'Redactando');
  if (!bodyOf(r.b).article) {
    if (writing === 'fallido') return at('articulo', 'No se pudo redactar. Pídelo otra vez.');
    await requestArticle(tenantId, r.a.projectId, r.b.id, by);
    r = await load(tenantId, articleId);
    if (!bodyOf(r.b).article) return at('articulo', 'Redactando');
  }
  if (!r.a.finalHtml) {
    if (!(await compose(tenantId, r))) return at('enlaces', 'El texto acaba de cambiar.');
    r = await load(tenantId, articleId);
  }
  if (!r.a.checkedAt) {
    if ((await imageProviderFor(tenantId, r.s)).ok) {
      await ensureImages(tenantId, r);
      const images = await imagesOfArticle(tenantId, articleId);
      for (const im of images.filter((x) => x.status === 'pendiente')) if (!(await generateImage(tenantId, im.id)).ok) break; // tope o fallo: no insistir con las demás
      if ((await imagesOfArticle(tenantId, articleId)).some((x) => x.status === 'generando')) return at('imagenes', 'Generando imágenes');
    }
    const checks = await recheck(tenantId, articleId);
    // El borrador automático solo se intenta justo tras un control nuevo: si WordPress falla, lo repite una persona.
    if (r.s?.autoDraft && !blockers(checks).length) {
      try {
        await createDraft(tenantId, articleId);
        return at('borrador');
      } catch (e) {
        if (!(e instanceof BriefError)) throw e;
        return at('control', e.userMessage);
      }
    }
  }
  return at('control');
}

/** Pasada de la cuenta: solo artículos aprobados sin borrador. Uno que falla no para a los demás. */
export async function advanceArticles(tenantId: string, onEach: () => Promise<void> = async () => undefined): Promise<{ seen: number; failed: number }> {
  if ((await demoMode(tenantId)) === 'bloqueada') return { seen: 0, failed: 0 };
  await expireImages(tenantId);
  const rows = await pendingArticles(tenantId);
  for (const projectId of new Set(rows.map((x) => x.projectId))) await expireBriefs(tenantId, projectId);
  let failed = 0;
  const listos = new Set<string>();
  for (const x of rows) {
    try {
      if (['control', 'borrador'].includes((await advanceArticle(tenantId, x.id)).step)) listos.add(x.projectId);
    } catch (e) {
      failed++;
      // Lo que tiene que resolver una persona no es un fallo del sistema: se ve al abrir el artículo.
      if (!(e instanceof BriefError)) console.error('[seo] artículo:', x.id, e instanceof Error ? e.message : 'error');
    }
    await onEach();
  }
  // La tarea «Revisa el artículo» sale ya, sin esperar a la pasada de tareas.
  if (listos.size) {
    for (const p of listos) await tareasAlDia(tenantId, p);
  }
  return { seen: rows.length, failed };
}
const pendingArticles = (tenantId: string) =>
  db
    .select({ id: seoArticles.id, projectId: seoArticles.projectId })
    .from(seoArticles)
    .innerJoin(projects, and(eq(projects.id, seoArticles.projectId), eq(projects.status, 'active')))
    .leftJoin(seoBriefs, eq(seoBriefs.id, seoArticles.briefId))
    .where(and(eq(seoArticles.tenantId, tenantId), eq(seoArticles.decision, 'aprobada'), sql`${seoArticles.checkedAt} IS NULL`, sql`(${seoBriefs.id} IS NULL OR ${seoBriefs.status} IN ('preparando', 'borrador', 'listo'))`, sql`NOT (coalesce(${seoBriefs.data}->'articleStatus'->>'state', '') = 'fallido' AND NOT coalesce(${seoBriefs.data} ? 'article', false))`))
    .orderBy(seoArticles.plannedOn, seoArticles.createdAt)
    .limit(50);

// --- Lo que hace una persona --------------------------------------------------------------------------------------------------

export async function assignArticle(tenantId: string, articleId: string, personId: string | null): Promise<string> {
  if (personId && !(await teamPeople(tenantId)).some((p) => p.id === personId)) throw fail('Esa persona no está en el equipo');
  return touch(tenantId, articleId, { assigneeId: personId });
}
export async function planArticle(tenantId: string, articleId: string, date: string | null): Promise<string> {
  if (date && (!/^20\d{2}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) throw fail('La fecha no es válida');
  return touch(tenantId, articleId, { plannedOn: date });
}
async function touch(tenantId: string, articleId: string, set: Partial<typeof seoArticles.$inferInsert>): Promise<string> {
  const [row] = await db.update(seoArticles).set({ ...set, updatedAt: new Date() }).where(and(eq(seoArticles.id, articleId), eq(seoArticles.tenantId, tenantId), ne(seoArticles.decision, 'descartada'))).returning({ projectId: seoArticles.projectId });
  if (!row) throw fail(NOT_FOUND);
  return row.projectId;
}

/** Corrección a mano del texto: se limpia igual que lo de la IA y obliga a repetir enlaces y control. */
export async function saveArticleHtml(tenantId: string, articleId: string, input: { title: string; html: string; version: string }, by: string): Promise<{ projectId: string; checks: ArticleCheck[] }> {
  const r = await load(tenantId, articleId);
  const art = bodyOf(r.b).article;
  if (!r.b || !art || !open(r.b)) throw fail('Todavía no hay texto que corregir.');
  if (writingState(r.b) === 'redactando') throw fail('Se está redactando: espera a que termine.');
  if (r.b.wpPostId != null) throw fail('El borrador ya está en WordPress: corrígelo allí.');
  const title = input.title.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const html = sanitizeArticleHtml(input.html.slice(0, 200_000)).slice(0, 100_000);
  const words = countWords(html);
  if (title.length < 5) throw fail('Escribe el título.');
  if (words < 50) throw fail('El texto se ha quedado casi vacío: no se ha guardado.');
  const next = { ...art, title, html, words, at: new Date().toISOString(), editedBy: by.slice(0, 120) };
  const briefId = r.b.id;
  await db.transaction(async (tx) => {
    const saved = await tx
      .update(seoBriefs)
      .set({ data: sql`${seoBriefs.data} || ${JSON.stringify({ article: next })}::jsonb`, updatedAt: new Date() })
      .where(and(eq(seoBriefs.id, briefId), eq(seoBriefs.tenantId, tenantId), sql`${seoBriefs.wpPostId} IS NULL`, sql`coalesce(${seoBriefs.data}->'article'->>'at', '') = ${input.version}`))
      .returning({ id: seoBriefs.id });
    if (!saved.length) throw fail('Alguien cambió el texto mientras lo editabas. Copia lo tuyo y recarga.');
    await tx.update(seoArticles).set({ finalHtml: null, links: [], checks: [], checkedAt: null, updatedAt: new Date() }).where(eq(seoArticles.id, articleId));
  });
  return { projectId: r.a.projectId, checks: await recheck(tenantId, articleId) };
}

/** Retira un artículo aprobado que aún no está en la web: deja de gastar y vuelve a «Descartadas», de donde se recupera. */
export async function withdrawArticle(tenantId: string, articleId: string, by: string): Promise<string> {
  const r = await load(tenantId, articleId);
  if (r.a.decision !== 'aprobada') throw fail(NOT_FOUND);
  // Primero el brief: para lo que esté en cola antes de que gaste, y si se está creando el borrador no se retira.
  if (r.b && !(await dropBrief(tenantId, r.b.id))) throw fail('Ya está en WordPress: bórralo allí primero.');
  const now = new Date();
  const [row] = await db.update(seoArticles).set({ decision: 'descartada', briefId: null, finalHtml: null, links: [], checks: [], checkedAt: null, decidedBy: by.slice(0, 120), decidedAt: now, updatedAt: now }).where(and(eq(seoArticles.id, articleId), eq(seoArticles.tenantId, tenantId), eq(seoArticles.decision, 'aprobada'))).returning({ id: seoArticles.id });
  if (!row) throw fail(NOT_FOUND);
  // Su trabajo de la estrategia no se queda esperando un artículo que ya no va a llegar.
  if (r.b) await db.update(seoCycleSlots).set({ status: 'saltado', skipReason: 'Se retiró el artículo', updatedAt: now }).where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.briefId, r.b.id), inArray(seoCycleSlots.status, ['aprobado', 'encargado'])));
  return r.a.projectId;
}

/** Volver a redactar con IA (cuesta dinero): lo pide una persona. */
export async function rewriteArticle(tenantId: string, articleId: string, by: string): Promise<string> {
  const r = await load(tenantId, articleId);
  if (r.a.decision !== 'aprobada' || !r.b || !open(r.b)) throw fail('El brief todavía no está listo.');
  if (r.b.wpPostId != null) throw fail('El borrador ya está en WordPress: corrígelo allí.');
  await requestArticle(tenantId, r.a.projectId, r.b.id, by);
  return r.a.projectId;
}

async function imageOwner(tenantId: string, imageId: string) {
  const [im] = await db.select({ articleId: seoArticleImages.articleId, projectId: seoArticles.projectId, checkedAt: seoArticles.checkedAt }).from(seoArticleImages).innerJoin(seoArticles, eq(seoArticles.id, seoArticleImages.articleId)).where(and(eq(seoArticleImages.id, imageId), eq(seoArticleImages.tenantId, tenantId), eq(seoArticles.tenantId, tenantId))).limit(1);
  if (!im) throw fail('Imagen no encontrada');
  return im;
}
/** Otra versión de una imagen. La anterior sigue valiendo hasta que llega la nueva. */
export async function regenerateImage(tenantId: string, imageId: string): Promise<string> {
  const im = await imageOwner(tenantId, imageId);
  await expireImages(tenantId);
  const r = await generateImage(tenantId, imageId, { retry: true });
  if (!r.ok) throw fail(r.error ?? 'No se pudo generar la imagen');
  if (im.checkedAt) await recheck(tenantId, im.articleId);
  return im.projectId;
}
export async function setAlt(tenantId: string, imageId: string, alt: string): Promise<string> {
  const text = alt.replace(/\s+/g, ' ').trim();
  if (!text) throw fail('Describe la imagen en una frase.');
  if (text.length > ALT_MAX) throw fail(`Como mucho ${ALT_MAX} caracteres.`);
  const im = await imageOwner(tenantId, imageId);
  await db.update(seoArticleImages).set({ alt: text, updatedAt: new Date() }).where(and(eq(seoArticleImages.id, imageId), eq(seoArticleImages.tenantId, tenantId)));
  if (im.checkedAt) await recheck(tenantId, im.articleId);
  return im.projectId;
}
/** Imágenes de un artículo que se controló sin ellas (proveedor o tope puestos después). */
export async function prepareImages(tenantId: string, articleId: string): Promise<string> {
  const r = await load(tenantId, articleId);
  if (r.a.decision !== 'aprobada' || !bodyOf(r.b).article) throw fail('Todavía no hay texto para ilustrar.');
  const permit = await imageProviderFor(tenantId, r.s);
  if (!permit.ok) throw fail(permit.reason);
  await ensureImages(tenantId, r);
  for (const im of (await imagesOfArticle(tenantId, articleId)).filter((x) => x.status === 'pendiente')) {
    const x = await generateImage(tenantId, im.id);
    if (!x.ok) throw fail(x.error ?? 'No se pudo generar la imagen');
  }
  if (r.a.checkedAt) await recheck(tenantId, articleId);
  return r.a.projectId;
}

/** Borrador en la web. El control se repite antes: el mapa pudo cambiar. El camino a WordPress es el del brief. */
export async function createDraft(tenantId: string, articleId: string, by?: string): Promise<{ editUrl: string; created: boolean; projectId: string }> {
  const r = await load(tenantId, articleId);
  if (!r.b) throw fail('Todavía no hay texto.');
  if (!(r.b.wpPostId && r.b.wpEditUrl)) {
    if (!r.a.finalHtml) throw fail('Falta pasar el control del artículo.');
    const bad = blockers(await recheck(tenantId, articleId));
    if (bad.length) throw fail(`El control lo impide: ${bad.map((c) => c.label.toLowerCase()).join(', ')}.`);
  }
  return { ...(await briefToWordPress(tenantId, r.a.projectId, r.b.id, by)), projectId: r.a.projectId };
}
async function publicable(tenantId: string, articleId: string) {
  const r = await load(tenantId, articleId);
  if (r.a.decision !== 'aprobada' || !r.b) throw fail('Todavía no hay artículo que publicar.');
  // Va dentro de una página que ya existe: publicarlo aparte haría una segunda.
  if (r.a.targetPageId) throw fail('Este texto va en una página que ya existe: cópialo allí.');
  return { projectId: r.a.projectId, briefId: r.b.id, enlazadas: ((r.a.links ?? []) as PlacedLink[]).map((l) => l.anchor) };
}
/** Lo que va a publicarse, tal como está ahora en WordPress. */
export async function reviewPublish(tenantId: string, articleId: string) {
  const { projectId, briefId, enlazadas } = await publicable(tenantId, articleId);
  return antesDePublicar(tenantId, projectId, briefId, enlazadas);
}
export async function publishArticle(tenantId: string, articleId: string, huella: string, by: string, con: AlPublicar = {}) {
  const { projectId, briefId } = await publicable(tenantId, articleId);
  return { ...(await publicarBorrador(tenantId, projectId, briefId, huella, by, con)), projectId };
}
/** Publicado sin portada: las fotos que hablan de su tema, y poner la que elija la persona. */
export async function coverChoices(tenantId: string, articleId: string) {
  const { projectId, briefId, enlazadas } = await publicable(tenantId, articleId);
  return portadasDelPublicado(tenantId, projectId, briefId, enlazadas);
}
export async function setCover(tenantId: string, articleId: string, portada: { hash: string; poner: number }, by: string): Promise<void> {
  const { projectId, briefId } = await publicable(tenantId, articleId);
  await ponerPortada(tenantId, projectId, briefId, portada, by);
}
export async function unpublishArticle(tenantId: string, articleId: string, by: string): Promise<string> {
  const r = await load(tenantId, articleId);
  if (!r.b) throw fail('Este artículo no está publicado.');
  await despublicar(tenantId, r.a.projectId, r.b.id, by);
  return r.a.projectId;
}
/** Crear el borrador o publicarlo cambia lo que le toca a la persona: que la lista lo diga ya, sin esperar a la pasada. */
export async function tareasAlDia(tenantId: string, projectId: string): Promise<void> {
  const { syncTasks } = await import('@/lib/seo/tareas/tareas');
  await syncTasks(tenantId, projectId).catch((e) => console.error('[seo] tarea del artículo:', projectId, e instanceof Error ? e.message : 'error'));
}
/** Ya publicado por una persona: empieza la medición. */
export async function markPublished(tenantId: string, articleId: string, url: string, by: string): Promise<{ projectId: string; measured: boolean }> {
  const r = await load(tenantId, articleId);
  if (r.a.decision !== 'aprobada' || !r.b || !bodyOf(r.b).article) throw fail('Todavía no hay artículo que publicar.');
  if (r.b.status === 'usado') return { projectId: r.a.projectId, measured: true };
  return { projectId: r.a.projectId, measured: await markBriefUsed(tenantId, r.a.projectId, r.b.id, url, by) };
}

// --- Lectura ------------------------------------------------------------------------------------------------------------------

export type ArticleItem = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  keyword: string;
  kind: string;
  step: ArticleStep;
  /** Lo que lo tiene parado, si hay algo. */
  problem: string | null;
  working: boolean;
  assigneeId: string | null;
  assigneeName: string | null;
  plannedOn: string | null;
  publishedUrl: string | null;
  result: { clicks: number | null; position: number | null; to: string | null } | null;
  updatedAt: string;
};
const noSlash = (u: string) => u.replace(/\/+$/, '');

export async function listArticles(tenantId: string, f: { projectId?: string; assigneeId?: string | null } = {}): Promise<ArticleItem[]> {
  const [rows, people] = await Promise.all([
    db
      .select({
        a: { id: seoArticles.id, projectId: seoArticles.projectId, title: seoArticles.title, keyword: seoArticles.keyword, kind: seoArticles.kind, decision: seoArticles.decision, assigneeId: seoArticles.assigneeId, plannedOn: seoArticles.plannedOn, checks: seoArticles.checks, checkedAt: seoArticles.checkedAt, updatedAt: seoArticles.updatedAt },
        hasFinal: sql<boolean>`${seoArticles.finalHtml} IS NOT NULL`,
        brief: { status: seoBriefs.status, error: seoBriefs.error, wpPostId: seoBriefs.wpPostId, publishedUrl: seoBriefs.publishedUrl },
        writtenTitle: sql<string | null>`${seoBriefs.data}->'article'->>'title'`,
        writing: sql<{ state?: string; at?: string } | null>`${seoBriefs.data}->'articleStatus'`,
        project: projects.name,
        client: clients.name,
        settings: { imageProvider: seoProjectSettings.imageProvider, imageBudgetUsd: seoProjectSettings.imageBudgetUsd },
        total: sql<number>`(SELECT count(*)::int FROM seo_article_images i WHERE i.article_id = ${seoArticles.id})`,
        ready: sql<number>`(SELECT count(*)::int FROM seo_article_images i WHERE i.article_id = ${seoArticles.id} AND i.status = 'lista')`
      })
      .from(seoArticles)
      .innerJoin(projects, eq(projects.id, seoArticles.projectId))
      .leftJoin(clients, eq(clients.id, projects.clientId))
      .leftJoin(seoBriefs, eq(seoBriefs.id, seoArticles.briefId))
      .leftJoin(seoProjectSettings, eq(seoProjectSettings.projectId, seoArticles.projectId))
      .where(
        and(
          eq(seoArticles.tenantId, tenantId),
          eq(projects.tenantId, tenantId),
          ne(projects.status, 'archived'),
          ne(seoArticles.decision, 'descartada'),
          f.projectId ? eq(seoArticles.projectId, f.projectId) : undefined,
          f.assigneeId === undefined ? undefined : f.assigneeId === null ? sql`${seoArticles.assigneeId} IS NULL` : eq(seoArticles.assigneeId, f.assigneeId)
        )
      )
      .orderBy(sql`${seoArticles.plannedOn} ASC NULLS LAST`, desc(seoArticles.value), desc(seoArticles.updatedAt))
      .limit(500),
    teamPeople(tenantId)
  ]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  const urls = [...new Set(rows.flatMap((r) => (r.brief?.publishedUrl ? [noSlash(r.brief.publishedUrl)] : [])))];
  const pages = urls.length ? await db.select({ projectId: seoContentPages.projectId, url: seoContentPages.url, clicks: seoContentPages.clicks, position: seoContentPages.position, to: seoContentPages.metricsTo }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), inArray(sql<string>`rtrim(${seoContentPages.url}, '/')`, urls))) : [];
  const resultOf = new Map(pages.map((p) => [`${p.projectId}:${noSlash(p.url)}`, { clicks: p.clicks, position: p.position, to: p.to }]));
  const permits = new Map<string, boolean>();
  for (const r of rows) if (!permits.has(r.a.projectId)) permits.set(r.a.projectId, (await imageProviderFor(tenantId, r.settings)).ok);
  return rows.map((r) => {
    const writing = writingState(r.brief ? ({ data: { articleStatus: r.writing ?? undefined, article: r.writtenTitle ? {} : undefined } } as unknown as Row['b']) : null);
    const step = articleStep({ decision: r.a.decision, briefStatus: r.brief?.status ?? null, hasArticle: Boolean(r.writtenTitle), hasFinalHtml: r.hasFinal, images: { total: Number(r.total), ready: Number(r.ready) }, imagesOff: !permits.get(r.a.projectId), checked: Boolean(r.a.checkedAt), wpPostId: r.brief?.wpPostId ?? null });
    const bad = step === 'control' ? blockers(r.a.checks) : [];
    const problem = step === 'brief' && r.brief?.status === 'fallido' ? (r.brief.error ?? 'No se pudo preparar el brief') : step === 'articulo' && writing === 'fallido' ? 'No se pudo redactar' : bad.length ? bad.map((c) => c.label).join(' · ') : null;
    return {
      id: r.a.id,
      projectId: r.a.projectId,
      projectName: r.client ?? r.project,
      title: r.writtenTitle ?? r.a.title,
      keyword: r.a.keyword,
      kind: r.a.kind,
      step,
      problem,
      working: writing === 'redactando' || r.brief?.status === 'preparando',
      assigneeId: r.a.assigneeId,
      assigneeName: r.a.assigneeId ? (names.get(r.a.assigneeId) ?? 'Persona sin ficha activa') : null,
      plannedOn: r.a.plannedOn,
      publishedUrl: r.brief?.publishedUrl ?? null,
      result: r.brief?.publishedUrl ? (resultOf.get(`${r.a.projectId}:${noSlash(r.brief.publishedUrl)}`) ?? null) : null,
      updatedAt: r.a.updatedAt.toISOString()
    };
  });
}

export type ArticleImageView = { id: string; slot: string; afterHeading: string | null; alt: string; status: string; mime: string | null; width: number | null; height: number | null; sizeBytes: number | null; simulated: boolean; error: string | null; version: string };
export type ArticleDetail = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  keyword: string;
  kind: string;
  decision: string;
  step: ArticleStep;
  working: boolean;
  demo: boolean;
  problem: string | null;
  why: string;
  evidence: SeoArticle['evidence'];
  assigneeId: string | null;
  plannedOn: string | null;
  people: Person[];
  /** Texto para corregir (sin enlaces) y su versión. */
  text: { title: string; html: string; meta: string; words: number; version: string } | null;
  /** Texto final ya saneado, para pintarlo. */
  finalHtml: string | null;
  links: PlacedLink[];
  checks: ArticleCheck[];
  checkedAt: string | null;
  images: ArticleImageView[];
  imagePermit: { ok: boolean; reason: string | null; spentUsd: number; budgetUsd: number };
  pages: { pillar: string | null; service: string | null; target: string | null; merge: string | null };
  wpEditUrl: string | null;
  /** Lo puso Brain con su plugin: también puede publicarlo. */
  wpPlugin: { pega: string | null } | null;
  previousWpEditUrl: string | null;
  publishedUrl: string | null;
  volume: number | null;
};
/** null si no existe o no es de esta cuenta (o de este proyecto). */
export async function getArticle(tenantId: string, articleId: string, projectId?: string): Promise<ArticleDetail | null> {
  const r = await load(tenantId, articleId).catch((e) => {
    if (e instanceof BriefError) return null;
    throw e;
  });
  if (!r || r.a.decision === 'descartada' || (projectId && r.a.projectId !== projectId)) return null;
  const [p] = await db.select({ name: projects.name, client: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, r.a.projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return null;
  const [images, inv, people, permit, spentUsd, mode] = await Promise.all([imagesOfArticle(tenantId, articleId), inventoryOf(tenantId, r.a.projectId), teamPeople(tenantId), imageProviderFor(tenantId, r.s), imageSpentThisMonth(r.a.projectId), demoMode(tenantId)]);
  const body = bodyOf(r.b);
  const writing = writingState(r.b);
  const url = (id: string | null) => inv.pages.find((x) => x.id === id)?.url ?? null;
  const step = articleStep({ decision: r.a.decision, briefStatus: r.b?.status ?? null, hasArticle: Boolean(body.article), hasFinalHtml: Boolean(r.a.finalHtml), images: { total: images.length, ready: images.filter((i) => i.status === 'lista').length }, imagesOff: !permit.ok, checked: Boolean(r.a.checkedAt), wpPostId: r.b?.wpPostId ?? null });
  return {
    id: r.a.id,
    projectId: r.a.projectId,
    projectName: p.client ?? p.name,
    title: body.article?.title ?? r.a.title,
    keyword: r.a.keyword,
    kind: r.a.kind,
    decision: r.a.decision,
    step,
    working: writing === 'redactando' || r.b?.status === 'preparando',
    demo: mode !== 'real',
    problem: r.b?.status === 'fallido' ? (r.b.error ?? 'No se pudo preparar el brief') : r.b?.status === 'archivado' ? 'El brief está archivado' : writing === 'fallido' ? 'No se pudo redactar el texto' : null,
    why: r.a.why,
    evidence: r.a.evidence,
    assigneeId: r.a.assigneeId,
    plannedOn: r.a.plannedOn,
    people,
    text: body.article ? { title: body.article.title, html: sanitizeArticleHtml(body.article.html), meta: body.article.meta, words: countWords(body.article.html), version: body.article.at ?? '' } : null,
    finalHtml: r.a.finalHtml ? renderFinalHtml(r.a.finalHtml, inv.urls, inv.site) : null,
    links: r.a.links as PlacedLink[],
    checks: r.a.checks,
    checkedAt: r.a.checkedAt?.toISOString() ?? null,
    images: images.map((i) => ({ id: i.id, slot: i.slot, afterHeading: i.afterHeading, alt: i.alt, status: i.status, mime: i.mime, width: i.width, height: i.height, sizeBytes: i.sizeBytes, simulated: i.simulated, error: i.error, version: String(i.updatedAt.getTime()) })),
    imagePermit: { ok: permit.ok, reason: permit.ok ? null : permit.reason, spentUsd, budgetUsd: Number(r.s?.imageBudgetUsd ?? 0) },
    pages: { pillar: url(r.a.pillarPageId), service: url(r.a.servicePageId), target: url(r.a.targetPageId), merge: url(r.a.mergePageId) },
    wpEditUrl: r.b?.wpPostId ? r.b.wpEditUrl : null,
    wpPlugin: r.b?.wpPostId && conPlugin(r.b.data) ? { pega: conPlugin(r.b.data)!.pega ?? null } : null,
    previousWpEditUrl: body.previousWpEditUrl ?? null,
    publishedUrl: r.b?.publishedUrl ?? null,
    volume: body.volume ?? null
  };
}
/** Bytes de una imagen, para la ruta que la sirve. */
export async function imageFile(tenantId: string, imageId: string): Promise<{ data: Buffer; mime: string; name: string } | null> {
  const [r] = await db.select({ data: seoArticleImages.data, mime: seoArticleImages.mime, slot: seoArticleImages.slot, position: seoArticleImages.position }).from(seoArticleImages).where(and(eq(seoArticleImages.id, imageId), eq(seoArticleImages.tenantId, tenantId))).limit(1);
  if (!r?.data || !r.mime) return null;
  return { data: r.data, mime: r.mime, name: `${r.slot}${r.slot === 'interior' ? `-${r.position}` : ''}.${r.mime === 'image/jpeg' ? 'jpg' : r.mime.replace('image/', '')}` };
}

// --- Cola y planificador --------------------------------------------------------------------------------------------------------

export const ARTICLES_JOB = 'seo.articulos.avanzar';
let registered = false;
/** Al aprobar uno: se empieza ya, sin esperar a los 10 minutos. */
export async function avanzarYa(tenantId: string): Promise<void> {
  if ((await demoMode(tenantId)) !== 'bloqueada') await enqueueJob({ tenantId, kind: ARTICLES_JOB, priority: 4, dedupeKey: ARTICLES_JOB });
}
/** Lo llama registerSeoCapabilities(): cada 10 min, si hay artículos aprobados a medias, un trabajo en la cola. */
export function registerArticleJobs(): void {
  if (registered) return;
  registered = true;
  registerJobKind({ kind: ARTICLES_JOB, timeoutS: 1800, maxConcurrent: 1, maxAttempts: 1, run: (ctx) => advanceArticles(ctx.tenantId, ctx.heartbeat) });
  const G = globalThis as unknown as { __kijuArticlesTick?: Map<string, number> };
  registerScheduled('seo: avanzar los artículos aprobados', async (tenantId) => {
    const tick = Math.floor(Date.now() / 600_000);
    const seen = (G.__kijuArticlesTick ??= new Map());
    if (seen.get(tenantId) === tick) return;
    seen.set(tenantId, tick);
    if ((await demoMode(tenantId)) === 'bloqueada' || !(await pendingArticles(tenantId)).length) return;
    await enqueueJob({ tenantId, kind: ARTICLES_JOB, priority: 6, dedupeKey: ARTICLES_JOB });
  });
}
