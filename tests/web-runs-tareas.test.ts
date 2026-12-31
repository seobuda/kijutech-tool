// De la tarea de SEO a lo que se le pide a Webs: direcciones con error 404 y enlaces internos con «nofollow».
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlLinks, crawlPages, crawlRuns, findings, projects, seoPlanItems, seoTasks, tenants, users } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { registerExecutionProvider, type ExecRequest } from '@/lib/core/executions';
import { ejecucionDe, pedirABrain } from '@/lib/seo/tareas/ejecucion';

const SLUG = 'webrunstareas-test';
const O = 'https://ejemplo.test';
let tenantId: string;
let projectId: string;
let by: { userId: number; name: string };
let pedido: ExecRequest | null = null;
const limpiar = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (t) await db.delete(projects).where(eq(projects.tenantId, t.id));
  await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`));
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
};

beforeAll(async () => {
  await limpiar();
  tenantId = (await db.insert(tenants).values({ name: 'Tareas a webs (prueba)', slug: SLUG }).returning())[0].id;
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId }).returning();
  by = { userId: u.id, name: 'Prueba' };
  const [c] = await db.insert(clients).values({ tenantId, name: 'Cliente' }).returning();
  projectId = (await db.insert(projects).values({ tenantId, name: 'Proyecto', clientId: c.id, createdBy: u.id }).returning())[0].id;
  registerExecutionProvider('web', {
    availability: async (_t: string, q: { recipe: string }) => ({ ok: true, siteId: 's', antes: q.recipe === 'rotas' }),
    request: async (_t, r) => { pedido = r; return { ok: true, id: '11111111-1111-4111-8111-111111111111' }; },
    summary: async () => null
  } as Parameters<typeof registerExecutionProvider>[1]);
});
afterAll(limpiar);
beforeEach(async () => {
  pedido = null;
  await db.delete(seoTasks).where(eq(seoTasks.tenantId, tenantId));
  await db.delete(findings).where(eq(findings.tenantId, tenantId));
  await db.delete(crawlRuns).where(eq(crawlRuns.tenantId, tenantId));
});

type H = { kind: string; url: string; value?: number; evidence?: Record<string, unknown> };
async function tarea(technique: string, hs: H[]): Promise<string> {
  const fs = await db.insert(findings).values(hs.map((h) => ({ tenantId, projectId, severity: 'aviso', source: 'prueba', dedupeKey: `${h.kind}:${h.url}`, ...h }))).returning({ id: findings.id });
  const urls = [...new Set(hs.map((h) => h.url))];
  const [item] = await db.insert(seoPlanItems).values({ tenantId, projectId, planKey: `k${Math.random()}`, estHours: '1', technique, title: 'Prueba', description: 'Prueba.', urls, findingIds: fs.map((f) => f.id), status: 'aprobada' }).returning();
  const [t] = await db.insert(seoTasks).values({ tenantId, projectId, dedupeKey: `plan:${item.id}`, origin: 'plan', originRef: item.id, title: 'Prueba', why: '', gain: '', doneWhen: '', points: [], marks: {} } as unknown as typeof seoTasks.$inferInsert).returning();
  return t.id;
}

describe('direcciones con error', () => {
  it('manda solo las que dan 404; las demás se quedan para una persona', async () => {
    const id = await tarea('error_servidor_corregido', [
      { kind: 'seo.http_4xx', url: `${O}/rota`, value: 3, evidence: { status: 404 } },
      { kind: 'seo.page_regressed', url: `${O}/perdida`, value: 404, evidence: { now: 'error 404' } },
      { kind: 'seo.http_4xx', url: `${O}/privada`, value: 404, evidence: { status: 403 } },
      { kind: 'seo.http_5xx', url: `${O}/caida`, value: 500, evidence: { inlinks: 2 } }
    ]);
    expect(await ejecucionDe(tenantId, id, 'error_servidor_corregido')).toMatchObject({ tipo: 'brain', paginas: 2, antes: true });
    expect((await pedirABrain(tenantId, id, by)).ok).toBe(true);
    expect(pedido).toMatchObject({ recipe: 'rotas', input: { pages: [{ url: `${O}/rota` }, { url: `${O}/perdida` }] } });
  });
  it('si el fallo es del servidor, no se ofrece y se dice por qué', async () => {
    const id = await tarea('error_servidor_corregido', [{ kind: 'seo.http_5xx', url: `${O}/caida`, value: 500 }]);
    expect(await ejecucionDe(tenantId, id, 'error_servidor_corregido')).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('a mano') });
    expect((await pedirABrain(tenantId, id, by)).ok).toBe(false);
  });
  it('las cadenas y los bucles de redirecciones los sigue haciendo una persona', async () => {
    const id = await tarea('redireccion_corregida', [{ kind: 'seo.redirect_chain', url: `${O}/vieja` }]);
    expect(await ejecucionDe(tenantId, id, 'redireccion_corregida')).toMatchObject({ tipo: 'persona' });
  });
});

describe('enlaces internos con «nofollow»', () => {
  const BANOS = `${O}/banos`;
  const rastreo = async (links: { from: string; to: string; anchor: string; nofollow?: boolean }[], paginas = 20) => {
    const [run] = await db.insert(crawlRuns).values({ tenantId, projectId, target: 'propio', rootUrl: O, status: 'hecho', pagesDone: paginas, finishedAt: new Date() }).returning();
    await db.insert(crawlPages).values([...new Set(links.map((l) => l.from))].map((url) => ({ runId: run.id, url, urlHash: sha1(url), statusCode: 200 })));
    await db.insert(crawlLinks).values(links.map((l) => ({ runId: run.id, fromHash: sha1(l.from), toHash: sha1(l.to), anchor: l.anchor, nofollow: l.nofollow ?? true })));
  };
  const hallazgo: H = { kind: 'seo.internal_nofollow', url: BANOS, value: 1, evidence: { top: [{ url: BANOS, n: 12 }] } };
  const menu = Array.from({ length: 12 }, (_, i) => ({ from: `${O}/p${i}`, to: BANOS, anchor: 'Menú baños' }));

  it('manda las páginas donde están los enlaces, no la enlazada, y deja fuera el menú', async () => {
    await rastreo([...menu, { from: `${O}/blog/uno`, to: BANOS, anchor: 'reformas de baños' }, { from: `${O}/blog/dos`, to: BANOS, anchor: 'baños', nofollow: false }, { from: `${O}/blog/tres`, to: `${O}/aviso-legal`, anchor: 'aviso' }]);
    const id = await tarea('quitar_nofollow_interno', [hallazgo]);
    expect(await ejecucionDe(tenantId, id, 'quitar_nofollow_interno')).toMatchObject({ tipo: 'brain', paginas: 1, antes: false });
    await pedirABrain(tenantId, id, by);
    expect(pedido).toMatchObject({ recipe: 'nofollow', input: { pages: [{ url: `${O}/blog/uno`, to: [BANOS] }] } });
  });
  it('si solo está en el menú, no se ofrece y se dice dónde mirar', async () => {
    await rastreo(menu);
    const id = await tarea('quitar_nofollow_interno', [hallazgo]);
    expect(await ejecucionDe(tenantId, id, 'quitar_nofollow_interno')).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('menú') });
  });
});
