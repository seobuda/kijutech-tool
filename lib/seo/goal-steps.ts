import 'server-only';

// SEO · pasos de objetivos y métricas (agencia, fase 4 / base del bloque H, 11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md
// §4.4). El jefe de objetivos (Agentes) los ejecuta por el registro del núcleo, sin importar SEO. Reutilizan el módulo:
// ideas de palabras (DataForSEO, con el tope de gasto del proyecto), briefs, artículo con IA y borrador en WordPress,
// Search Console del núcleo. La estructura, el enlazado y los planes de persona son código (sin IA).
//   - Cada paso devuelve costUsd (G4): lo que gasta por dentro, estimado con prudencia donde el módulo no lo devuelve.
//   - seo.articulo crea un borrador en la web: effectsWeb, así el jefe solo lo ejecuta sobre proyectos PROPIOS.
//   - Publicar lo hace siempre una persona (no hay paso de publicar aquí).
import { and, desc, eq, gte } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoBriefs, seoDemand } from '@/lib/db/schema';
import { registerGoalMetric, registerGoalStepKind, type GoalStepKind, type GoalStepResult } from '@/lib/core/capabilities';
import { gscPeriodTotals, gscPropertiesForProject } from '@/lib/core/gsc';
import { DemandaError, generateIdeas } from '@/lib/seo/demanda/demanda';
import { BriefError, briefToWordPress, requestArticle, requestBrief } from '@/lib/seo/contenido/briefs';
import { altaInstructions, articleQueue, buildStructure, linkbuildingInstructions, linkPlan, linkPlanText, parseStructure, type KwIdea } from '@/lib/seo/goal-rules';

/** Estimaciones prudentes (USD) de lo que el módulo gasta por dentro y no devuelve en la llamada. */
export const GOAL_COST_EST = { ideas: 0.09, brief: 0.05, article: 0.08 } as const;
const IDEAS_FRESH_DAYS = 30;

type Deps = { step: string | null; output: string }[];
const depsOf = (input: Record<string, unknown>): Deps => (Array.isArray(input.deps) ? (input.deps as Deps) : []);
const fail = (output: string): GoalStepResult => ({ status: 'fallo', output, costUsd: 0 });

async function projectDomain(tenantId: string, projectId: string): Promise<string | null> {
  const [p] = await db.select({ domain: projects.domain }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.id, projectId))).limit(1);
  return p?.domain ?? null;
}

async function ideasOf(projectId: string, limit = 80): Promise<KwIdea[]> {
  const rows = await db.select({ keyword: seoDemand.keyword, volume: seoDemand.volume, intent: seoDemand.intent }).from(seoDemand).where(eq(seoDemand.projectId, projectId)).orderBy(desc(seoDemand.volume)).limit(limit);
  return rows.map((r) => ({ keyword: r.keyword, volume: r.volume, intent: r.intent }));
}

async function structureFrom(projectId: string, input: Record<string, unknown>) {
  const dep = depsOf(input).find((d) => d.step === 'seo.estructura');
  return parseStructure(dep?.output) ?? buildStructure(await ideasOf(projectId));
}

const palabrasClave: GoalStepKind = {
  key: 'seo.palabras_clave',
  module: 'seo',
  title: 'Investigación de palabras clave',
  description: 'Ideas de búsquedas con volumen (DataForSEO) a partir de los servicios confirmados del proyecto. Reutiliza las ideas de los últimos 30 días si ya las hay.',
  actionClass: 'preparar',
  inputSchema: { type: 'object', properties: {} },
  async run(ctx) {
    if (!ctx.projectId) return fail('El objetivo no tiene proyecto.');
    let cost = 0;
    const [recent] = await db.select({ id: seoDemand.id }).from(seoDemand).where(and(eq(seoDemand.projectId, ctx.projectId), eq(seoDemand.origin, 'idea'), gte(seoDemand.createdAt, new Date(Date.now() - IDEAS_FRESH_DAYS * 86_400_000)))).limit(1);
    if (!recent) {
      try {
        await generateIdeas(ctx.tenantId, ctx.projectId);
        cost = GOAL_COST_EST.ideas;
      } catch (e) {
        if (e instanceof DemandaError && /Expediente|servicios/i.test(e.message))
          return { status: 'necesita_persona', output: e.message, costUsd: 0, humanTask: { title: 'Confirmar los servicios del proyecto propio', instructions: `${e.message}\n\nProyectos → el proyecto → Expediente → confirma «servicios» (y «zona» si es local). Son las semillas de la investigación de palabras clave. Cierra la tarea al terminar.` } };
        return fail(e instanceof Error ? e.message : 'No se pudieron pedir las ideas.');
      }
    }
    const ideas = await ideasOf(ctx.projectId);
    if (!ideas.length) return { status: 'fallo', output: 'No han salido ideas de búsquedas con esos servicios.', costUsd: cost };
    return { status: 'hecho', output: JSON.stringify(ideas.slice(0, 80)), costUsd: cost };
  }
};

const estructura: GoalStepKind = {
  key: 'seo.estructura',
  module: 'seo',
  title: 'Estructura: transaccional e informativa, pilares y satélites',
  description: 'Agrupa las búsquedas en páginas pilar (transaccionales, servicios) y artículos satélite (informativos), sin IA.',
  actionClass: 'preparar',
  inputSchema: { type: 'object', properties: {} },
  async run(ctx, input) {
    if (!ctx.projectId) return fail('El objetivo no tiene proyecto.');
    const dep = depsOf(input).find((d) => d.step === 'seo.palabras_clave');
    let ideas: KwIdea[] = [];
    try {
      ideas = dep?.output ? (JSON.parse(dep.output) as KwIdea[]) : [];
    } catch {
      ideas = [];
    }
    if (!ideas.length) ideas = await ideasOf(ctx.projectId);
    const s = buildStructure(ideas);
    if (!s.pillars.length) return fail('No hay búsquedas transaccionales para hacer páginas pilar.');
    return { status: 'hecho', output: JSON.stringify(s), costUsd: 0 };
  }
};

const enlazado: GoalStepKind = {
  key: 'seo.enlazado',
  module: 'seo',
  title: 'Plan de enlazado interno',
  description: 'Portada → pilares, pilar ↔ satélites y cada satélite → dos hermanos, sacado de la estructura (sin IA).',
  actionClass: 'preparar',
  inputSchema: { type: 'object', properties: {} },
  async run(ctx, input) {
    if (!ctx.projectId) return fail('El objetivo no tiene proyecto.');
    const s = await structureFrom(ctx.projectId, input);
    const plan = linkPlan(s);
    if (!plan.length) return fail('Sin estructura no hay enlazado.');
    return { status: 'hecho', output: `Enlazado interno (${plan.length} enlaces):\n${linkPlanText(plan)}`, costUsd: 0 };
  }
};

const linkbuilding: GoalStepKind = {
  key: 'seo.linkbuilding',
  module: 'seo',
  title: 'Plan de linkbuilding (tareas de persona)',
  description: 'Prepara el plan de enlaces externos hacia las páginas pilar y lo convierte en una tarea de persona con instrucciones.',
  actionClass: 'preparar',
  inputSchema: { type: 'object', properties: {} },
  async run(ctx, input) {
    if (!ctx.projectId) return fail('El objetivo no tiene proyecto.');
    const s = await structureFrom(ctx.projectId, input);
    const text = linkbuildingInstructions(s, await projectDomain(ctx.tenantId, ctx.projectId));
    return { status: 'necesita_persona', output: text, costUsd: 0, humanTask: { title: 'Linkbuilding del mes (web propia)', instructions: text } };
  }
};

const altaSearchConsole: GoalStepKind = {
  key: 'seo.alta_search_console',
  module: 'seo',
  title: 'Alta en Search Console y Analytics',
  description: 'Si el proyecto ya tiene propiedad de Search Console asignada, está hecho; si no, crea una tarea de persona con las instrucciones (no hay API de alta).',
  actionClass: 'preparar',
  inputSchema: { type: 'object', properties: {} },
  async run(ctx) {
    if (!ctx.projectId) return fail('El objetivo no tiene proyecto.');
    const props = await gscPropertiesForProject(ctx.tenantId, ctx.projectId);
    if (props.length) return { status: 'hecho', output: `Ya tiene Search Console: ${props.map((p) => p.siteUrl).join(', ')}.`, costUsd: 0 };
    const text = altaInstructions(await projectDomain(ctx.tenantId, ctx.projectId));
    return { status: 'necesita_persona', output: text, costUsd: 0, humanTask: { title: 'Alta en Search Console y Analytics (web propia)', instructions: text } };
  }
};

const articulo: GoalStepKind = {
  key: 'seo.articulo',
  module: 'seo',
  title: 'Artículo (brief, redacción con IA y borrador en la web)',
  description: 'Brief del siguiente satélite de la estructura, artículo con IA y borrador en el WordPress del proyecto. Publicar lo hace una persona. Solo en proyectos propios.',
  actionClass: 'preparar',
  effectsWeb: true,
  inputSchema: { type: 'object', properties: { indice: { type: 'number' } } },
  async run(ctx, input) {
    if (!ctx.projectId) return fail('El objetivo no tiene proyecto.');
    const queue = articleQueue(await structureFrom(ctx.projectId, input));
    if (!queue.length) return fail('La estructura no tiene artículos satélite.');
    const i = Math.max(0, Math.round(Number(input.indice) || 0));
    const keyword = queue[i % queue.length];
    try {
      const id = await requestBrief(ctx.tenantId, ctx.projectId, { keyword }, 'Jefe de objetivos');
      return { status: 'en_curso', output: `Brief pedido para «${keyword}».`, ref: { kind: 'seo_brief', id }, costUsd: GOAL_COST_EST.brief };
    } catch (e) {
      return fail(e instanceof BriefError ? e.message : 'No se pudo pedir el brief.');
    }
  },
  async verify(tenantId, ref) {
    if (ref.kind !== 'seo_brief') return { status: 'fallo', detail: 'Referencia desconocida' };
    const [b] = await db.select().from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.id, ref.id))).limit(1);
    if (!b) return { status: 'fallo', detail: 'El brief ya no existe.' };
    if (b.status === 'fallido') return { status: 'fallo', detail: b.error ?? 'El brief falló.' };
    if (b.status === 'preparando') return { status: 'pendiente', detail: 'Preparando el brief.' };
    if (b.wpEditUrl) return { status: 'ok', detail: 'Borrador en la web', output: `Borrador listo para revisar y publicar: ${b.wpEditUrl}` };
    const data = (b.data ?? {}) as { article?: unknown; articleStatus?: { state?: string } };
    if (!data.article) {
      if (data.articleStatus?.state === 'redactando') return { status: 'pendiente', detail: 'Redactando el artículo.' };
      if (data.articleStatus?.state === 'error') return { status: 'fallo', detail: 'La redacción del artículo falló.' };
      try {
        await requestArticle(tenantId, b.projectId, b.id, 'Jefe de objetivos');
        return { status: 'pendiente', detail: 'Artículo pedido.', costUsd: GOAL_COST_EST.article };
      } catch {
        return { status: 'pendiente', detail: 'El artículo se pedirá en el siguiente turno.' };
      }
    }
    try {
      const r = await briefToWordPress(tenantId, b.projectId, b.id);
      return { status: 'ok', detail: 'Borrador en WordPress', output: `Borrador listo para revisar y publicar: ${r.editUrl}` };
    } catch (e) {
      // Sin WordPress (p. ej. web Astro): el artículo está redactado en el brief y lo pasa una persona (o un paso web.*).
      return { status: 'ok', detail: 'Artículo redactado', output: `Artículo «${b.keyword}» redactado (Proyectos → Contenido). ${e instanceof BriefError ? e.message : 'Sin borrador en WordPress.'}` };
    }
  }
};

const medir: GoalStepKind = {
  key: 'seo.medir',
  module: 'seo',
  title: 'Medir en Search Console',
  description: 'Clics e impresiones de los últimos 28 días (con 3 días de retraso de los datos) de la propiedad del proyecto.',
  actionClass: 'leer',
  inputSchema: { type: 'object', properties: {} },
  async run(ctx) {
    if (!ctx.projectId) return fail('El objetivo no tiene proyecto.');
    const m = await gscLast28(ctx.tenantId, ctx.projectId);
    if (!m) return { status: 'fallo', output: 'El proyecto no tiene propiedad de Search Console asignada todavía.', costUsd: 0 };
    return { status: 'hecho', output: `Search Console (${m.from} a ${m.to}): ${m.clicks} clics, ${m.impressions} impresiones.`, costUsd: 0 };
  }
};

/** Totales de Search Console de los últimos 28 días que ya tienen datos (hasta hace 3 días). */
export async function gscLast28(tenantId: string, projectId: string): Promise<{ clicks: number; impressions: number; from: string; to: string } | null> {
  const props = await gscPropertiesForProject(tenantId, projectId);
  if (!props.length) return null;
  const to = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  let clicks = 0;
  let impressions = 0;
  for (const p of props) {
    const t = await gscPeriodTotals(p.id, from, to);
    clicks += t.clicks;
    impressions += t.impressions;
  }
  return { clicks, impressions, from, to };
}

let done = false;
export function registerSeoGoalSteps(): void {
  if (done) return;
  done = true;
  for (const k of [palabrasClave, estructura, enlazado, linkbuilding, altaSearchConsole, articulo, medir]) registerGoalStepKind(k);
  registerGoalMetric('gsc.clics_28d', 'Clics en Google (Search Console, 28 días)', async (tenantId, spec) => {
    const projectId = typeof spec.projectId === 'string' ? spec.projectId : null;
    if (!projectId) return { value: null, asOf: null, detail: 'Sin proyecto' };
    const m = await gscLast28(tenantId, projectId);
    return m ? { value: m.clicks, asOf: m.to, detail: `${m.clicks} clics del ${m.from} al ${m.to}` } : { value: null, asOf: null, detail: 'Sin propiedad de Search Console asignada' };
  });
  registerGoalMetric('gsc.impresiones_28d', 'Impresiones en Google (Search Console, 28 días)', async (tenantId, spec) => {
    const projectId = typeof spec.projectId === 'string' ? spec.projectId : null;
    if (!projectId) return { value: null, asOf: null, detail: 'Sin proyecto' };
    const m = await gscLast28(tenantId, projectId);
    return m ? { value: m.impressions, asOf: m.to, detail: `${m.impressions} impresiones del ${m.from} al ${m.to}` } : { value: null, asOf: null, detail: 'Sin propiedad de Search Console asignada' };
  });
}
