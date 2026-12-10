import 'server-only';
// Agencia autónoma, fase 2: tipo de entregable del módulo SEO para el juez de calidad (núcleo IA, lib/ai/quality).
// «seo_article»: el artículo que redacta la IA desde un brief (seo_briefs.data.article). Comprobaciones por código con
// las reglas del artículo (longitud frente a la recomendada, HTML limpio); el juez mira intención, datos inventados y
// legibilidad. No hay decisión humana registrada sobre el artículo, así que no cuenta para calibrar al juez. Sin examen
// del prompt seo_redactar_articulo, el mecánico no propone arreglos para este tipo (M11): lo dice.
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiPrompts, seoBriefs } from '@/lib/db/schema';
import { registerDeliverableType } from '@/lib/ai/quality/registry';
import { countWords, sanitizeArticleHtml } from '@/lib/seo/contenido/article-rules';
import { ARTICLE_PROMPT } from '@/lib/seo/contenido/briefs';

const UUID = /^[0-9a-f-]{36}$/i;
type ArticleData = { article?: { title?: string; html?: string; words?: number; model?: string }; intent?: string | null; words?: number | null };

/** Palabras recomendadas que guardó el brief (o 600 si no hay dato). */
const targetWords = (ctx: string) => Number(ctx.match(/Palabras recomendadas: (\d+)/)?.[1] ?? 600) || 600;

export function registerSeoQualityTypes(): void {
  registerDeliverableType({
    key: 'seo_article',
    label: 'Artículo SEO redactado desde un brief',
    module: 'seo',
    actionClass: 'preparar',
    defaultCriteria: [
      { key: 'longitud', label: 'Tiene al menos el 70 % de las palabras recomendadas por el brief', weight: 1, kind: 'codigo' },
      { key: 'html_limpio', label: 'El HTML solo lleva etiquetas de texto permitidas', weight: 1, kind: 'codigo', must: true },
      { key: 'responde_intencion', label: 'Responde a la intención de la búsqueda del brief', weight: 3, kind: 'ia' },
      { key: 'sin_datos_inventados', label: 'No inventa datos del negocio (precios, años, premios, cifras) que no estén en el contexto', weight: 3, kind: 'ia', must: true },
      { key: 'legible', label: 'Se lee bien: apartados claros, sin relleno ni repeticiones', weight: 1, kind: 'ia' }
    ],
    codeChecks(content, context) {
      const words = countWords(content);
      const target = targetWords(context);
      const clean = sanitizeArticleHtml(content) === content.trim();
      return [
        { name: 'longitud', pass: words >= target * 0.7, detail: `${words} palabras de ${target} recomendadas.` },
        { name: 'html_limpio', pass: clean, detail: clean ? 'HTML limpio.' : 'Lleva etiquetas o atributos no permitidos.' }
      ];
    },
    async load(tenantId, refId) {
      if (!UUID.test(refId)) return null;
      const [b] = await db.select().from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.id, refId))).limit(1);
      const d = (b?.data ?? {}) as ArticleData;
      if (!b || !d.article?.html) return null;
      const [prompt] = await db.select({ version: aiPrompts.version }).from(aiPrompts).where(eq(aiPrompts.key, ARTICLE_PROMPT)).limit(1);
      return {
        content: d.article.html,
        context: [`Búsqueda: ${b.keyword}`, `Intención: ${d.intent ?? 'sin datos'}`, `Palabras recomendadas: ${d.words ?? 600}`, `Título: ${d.article.title ?? ''}`].join('\n'),
        agentKey: 'seo_redactor',
        producerModel: d.article.model ?? null,
        promptKey: ARTICLE_PROMPT,
        promptVersion: prompt?.version ?? null,
        humanOutcome: null
      };
    },
    async recent(tenantId, since, limit) {
      const rows = await db
        .select({ id: seoBriefs.id })
        .from(seoBriefs)
        .where(and(eq(seoBriefs.tenantId, tenantId), gte(seoBriefs.updatedAt, since), sql`${seoBriefs.data} ? 'article'`))
        .orderBy(desc(seoBriefs.updatedAt))
        .limit(limit);
      return rows.map((r) => r.id);
    }
  });
}
