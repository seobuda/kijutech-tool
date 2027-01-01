import 'server-only';

// SEO · cambiar la dirección de una página (1 ene 2027; docs/web/habilidades/PLAN-MUDANZA-Y-PUBLICACION.md). Lo pide siempre una
// persona: Brain no lo propone, porque no da puestos. Aquí se prepara el encargo y, cuando la dirección cambia o vuelve, se pone
// al día lo que SEO tiene guardado. El rastro de las direcciones es del núcleo (lib/core/page-moves.ts).
import { and, arrayOverlaps, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoBriefs, seoContentPages, seoExperiments, seoMoneyPages, seoPlanItems, seoTopics } from '@/lib/db/schema';
import { canExecute, onExecution, requestExecution, type ExecBy, type ExecEvent } from '@/lib/core/executions';
import { sha1 } from '@/lib/core/crawl-extract';
import { urlVariants } from '@/lib/core/measure';
import { cambiaEn } from '@/lib/core/page-moves';
import { projectWebUrl } from '@/lib/core/project-web';
import { enqueueInventory } from '@/lib/seo/inventario/inventario';
import { pageName } from '@/lib/seo/inventario/vista';
import { desdeDonde } from '@/lib/seo/tareas/origenes';

/** «Reformas de baños» → «reformas-de-banos». */
export const comoDireccion = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);

export async function encargarMudanza(tenantId: string, projectId: string, pageId: string, final: string, by: ExecBy): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const slug = comoDireccion(final);
  if (!slug) return { ok: false, error: 'Escribe cómo tiene que acabar la dirección.' };
  const [[p], [x], webUrl] = await Promise.all([
    db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1),
    db.select().from(seoContentPages).where(and(eq(seoContentPages.id, pageId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.active, true))).limit(1),
    projectWebUrl(tenantId, projectId)
  ]);
  if (!p || !x) return { ok: false, error: 'La página ya no está en el mapa. Actualízalo y prueba otra vez.' };
  const q = { projectId, clientId: p.clientId, webUrl, recipe: 'mudar' };
  const d = await canExecute('web', tenantId, q);
  if (!d.ok) return { ok: false, error: d.message };
  const desde = (await desdeDonde({ projectId }, [x.url])).get(x.url) ?? [];
  return requestExecution('web', tenantId, { ...q, title: `Cambiar la dirección de «${pageName(x).slice(0, 120)}»`, origin: { kind: 'panel', ref: null }, input: { pages: [{ url: x.url, slug, desde }] }, by });
}

/** Lo que SEO guarda de esa página pasa a la dirección de ahora. Se puede repetir sin efecto. */
export async function alMudar(e: Pick<ExecEvent, 'tenantId' | 'projectId' | 'movidas'>): Promise<void> {
  const { tenantId, projectId } = e;
  if (!projectId || !e.movidas?.length) return;
  let algo = false;
  for (const m of e.movidas) {
    const [de, a] = m.deshecha ? [m.a, m.de] : [m.de, m.a];
    const vieja = urlVariants(de);
    const n = await db.transaction(async (tx) => {
      const mio = (t: { tenantId: typeof seoBriefs.tenantId; projectId: typeof seoBriefs.projectId }) => and(eq(t.tenantId, tenantId), eq(t.projectId, projectId));
      const [fila] = await tx.select({ id: seoContentPages.id }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), inArray(seoContentPages.url, vieja), eq(seoContentPages.active, true))).limit(1);
      if (fila) {
        // Si ya hubo una página con esa dirección, su fila estorba: la que vale es la que lleva las correcciones de una persona.
        await tx.update(seoContentPages).set({ active: false, url: sql`${seoContentPages.url} || '#antes'`, urlHash: sql`md5(${seoContentPages.id}::text)` }).where(and(eq(seoContentPages.projectId, projectId), eq(seoContentPages.urlHash, sha1(a)), ne(seoContentPages.id, fila.id)));
        await tx.update(seoContentPages).set({ url: a, urlHash: sha1(a) }).where(eq(seoContentPages.id, fila.id));
      }
      const [dinero] = await tx.select({ id: seoMoneyPages.id }).from(seoMoneyPages).where(and(eq(seoMoneyPages.tenantId, tenantId), eq(seoMoneyPages.projectId, projectId), eq(seoMoneyPages.urlHash, sha1(a)))).limit(1);
      if (!dinero) await tx.update(seoMoneyPages).set({ url: a, urlHash: sha1(a) }).where(and(eq(seoMoneyPages.tenantId, tenantId), eq(seoMoneyPages.projectId, projectId), inArray(seoMoneyPages.url, vieja)));
      await tx.update(seoTopics).set({ url: a }).where(and(eq(seoTopics.tenantId, tenantId), eq(seoTopics.projectId, projectId), inArray(seoTopics.url, vieja)));
      await tx.update(seoBriefs).set({ targetUrl: a }).where(and(mio(seoBriefs), inArray(seoBriefs.targetUrl, vieja)));
      await tx.update(seoBriefs).set({ publishedUrl: a }).where(and(mio(seoBriefs), inArray(seoBriefs.publishedUrl, vieja)));
      await tx.update(seoBriefs).set({ data: sql`jsonb_set(${seoBriefs.data}, '{wpPlugin,publicada}', to_jsonb(${a}::text))` }).where(and(mio(seoBriefs), inArray(sql<string>`${seoBriefs.data}->'wpPlugin'->>'publicada'`, vieja)));
      for (const t of await tx.select({ id: seoPlanItems.id, urls: seoPlanItems.urls }).from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), arrayOverlaps(seoPlanItems.urls, vieja)))) await tx.update(seoPlanItems).set({ urls: cambiaEn(t.urls, de, a) }).where(eq(seoPlanItems.id, t.id));
      // Un ensayo mide las dos, como los cambios: lo de antes está en la antigua.
      for (const t of await tx.select({ id: seoExperiments.id, test: seoExperiments.testUrls, control: seoExperiments.controlUrls }).from(seoExperiments).where(and(eq(seoExperiments.tenantId, tenantId), eq(seoExperiments.projectId, projectId), eq(seoExperiments.status, 'en_marcha'), sql`(${arrayOverlaps(seoExperiments.testUrls, vieja)} OR ${arrayOverlaps(seoExperiments.controlUrls, vieja)})`))) {
        const suma = (xs: string[]) => (m.deshecha ? xs.filter((u) => u !== de) : xs.some((u) => vieja.includes(u)) ? [...new Set([...xs, a])] : xs);
        await tx.update(seoExperiments).set({ testUrls: suma(t.test), controlUrls: suma(t.control) }).where(eq(seoExperiments.id, t.id));
      }
      return Boolean(fila);
    });
    algo ||= n;
  }
  if (algo) await enqueueInventory(tenantId, projectId);
}
export function registerSeoMudanzas(): void {
  onExecution('panel', alMudar);
}
