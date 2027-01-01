// Del hueco en los asistentes de IA al trabajo de Brain (2 ene 2027): solo con página propia, de dos en dos y sin repetir enseguida.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, findings, interventions, projects, seoAiChecks, seoAiQuestions, seoContentPages, tenants, users } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { registerFindingKind } from '@/lib/core/findings';
import { CIERRE_FINDING_KINDS } from '@/lib/seo/salud/kinds';
import { huecosDe, syncAiFindings } from '@/lib/seo/panel-ia/panel';

const SLUG = 'huecos-ia-test';
const W = 'https://huecos-ia.test';
let T: string;
let C: string;
let P: string;
const limpiar = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (t) await db.delete(projects).where(eq(projects.tenantId, t.id));
  await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`));
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
};
const pregunta = async (question: string) => {
  const [q] = await db.insert(seoAiQuestions).values({ tenantId: T, projectId: P, question, questionKey: sha1(question), origin: 'plantilla', status: 'activa' } as never).returning();
  for (const sample of [1, 2])
    for (const assistant of ['chatgpt', 'gemini', 'google_ai', 'perplexity'])
      await db.insert(seoAiChecks).values({ tenantId: T, projectId: P, questionId: q.id, runMonth: new Date().toISOString().slice(0, 8) + '01', sample, assistant, status: 'hecha', clientCited: false, clientNamed: false, sources: ['otra-revista.es'], updatedAt: new Date(Date.now() - sample * 86_400_000) } as never);
  return q.id;
};
const pagina = (slug: string, title: string, impressions: number) => db.insert(seoContentPages).values({ tenantId: T, projectId: P, url: `${W}/${slug}/`, urlHash: sha1(`${W}/${slug}/`), title, h1: title, pageType: 'articulo', impressions });
const abiertos = () => db.select({ url: findings.url, query: findings.query }).from(findings).where(and(eq(findings.projectId, P), eq(findings.kind, 'seo.ai_question_gap'), eq(findings.status, 'abierto')));

beforeAll(async () => {
  await limpiar();
  CIERRE_FINDING_KINDS.forEach((k) => registerFindingKind({ ...k, module: 'seo' } as never));
  T = (await db.insert(tenants).values({ name: 'Huecos IA (prueba)', slug: SLUG }).returning())[0].id;
  C = (await db.insert(clients).values({ tenantId: T, name: 'Cliente huecos' }).returning())[0].id;
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId: T }).returning();
  P = (await db.insert(projects).values({ tenantId: T, clientId: C, name: 'Proyecto', createdBy: u.id }).returning())[0].id;
  await pagina('limpiar-parquet', 'Cómo limpiar parquet', 50);
  await pagina('body-pump', 'Body pump', 900);
  await pagina('plantas-interior', 'Plantas de interior', 300);
  await pregunta('¿Cómo limpiar parquet?');
  await pregunta('¿Qué hay que saber sobre body pump?');
  await pregunta('¿Qué hay que saber sobre plantas de interior?');
  await pregunta('¿Cuánto mide un piano de cola?');
  await pregunta('¿Dónde puedo comprar plantas de interior online?');
});
afterAll(limpiar);

describe('huecos en los asistentes de IA', () => {
  it('encuentra la página que ya lo trata, y dice cuándo no la hay o no depende de la web', async () => {
    const h = new Map((await huecosDe(T, P)).map((x) => [x.question, x]));
    expect(h.size).toBe(5);
    expect(h.get('¿Cómo limpiar parquet?')).toMatchObject({ pagina: `${W}/limpiar-parquet/`, informativa: true, webs: ['otra-revista.es'], n: 8 });
    expect(h.get('¿Cuánto mide un piano de cola?')).toMatchObject({ pagina: null, informativa: true });
    expect(h.get('¿Dónde puedo comprar plantas de interior online?')).toMatchObject({ pagina: null, informativa: false });
  });
  it('abre dos trabajos, los de más visitas; lo arreglado hace poco deja el sitio al siguiente', async () => {
    await syncAiFindings(T, P);
    expect((await abiertos()).map((f) => f.url).sort()).toEqual([`${W}/body-pump/`, `${W}/plantas-interior/`]);
    await db.insert(interventions).values({ tenantId: T, clientId: C, projectId: P, domain: 'seo', source: 'manual', sourceRef: 'h', technique: 'respuesta_directa', title: 'Respuesta', urls: [`${W}/body-pump`], status: 'hecha', doneAt: new Date() } as never);
    await syncAiFindings(T, P);
    expect((await abiertos()).map((f) => f.url).sort()).toEqual([`${W}/limpiar-parquet/`, `${W}/plantas-interior/`]);
  });
});
