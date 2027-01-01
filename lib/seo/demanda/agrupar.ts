import 'server-only';

// SEO · de búsquedas a temas, con la IA (1 ene 2027; reglas en agrupar-rules.ts). Una llamada por proyecto, y solo si hay búsquedas
// sin mirar. Se guarda en el expediente, en un campo que su pantalla no enseña. Si falla, todo sigue con las búsquedas una a una.
import { and, eq } from 'drizzle-orm';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import { enqueueJob, registerJobKind } from '@/lib/core/jobs';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoDossierFacts } from '@/lib/db/schema';
import { conCorrecciones, faltaAgrupar, MAX_IDEAS, MAX_PAGINAS, PROMPT_TEMAS, TEMAS_JOB, textoTemas, validaTemas, VERSION_TEMAS, type TemasGuardados } from '@/lib/seo/demanda/agrupar-rules';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { contentPages, ideasConDemanda } from '@/lib/seo/estrategia/temas';
import { semillas, vaPorTemas } from '@/lib/seo/expediente/semillas';
import { valueContext } from '@/lib/seo/mapa/mapa';
import { guardar, huellaDe, leerGuardado } from '@/lib/seo/paginas/datos';
import { CAMPO_TEMAS } from '@/lib/seo/paginas/rules';

export async function temasGuardados(tenantId: string, projectId: string): Promise<TemasGuardados | null> {
  const rows = await db.select({ source: seoDossierFacts.source, value: seoDossierFacts.value }).from(seoDossierFacts).where(and(eq(seoDossierFacts.tenantId, tenantId), eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.field, CAMPO_TEMAS)));
  const ia = rows.find((r) => r.source === 'ia')?.value as TemasGuardados | undefined;
  return ia ? conCorrecciones(ia, (rows.find((r) => r.source === 'persona')?.value ?? {}) as Record<string, unknown>) : null;
}

/** «Sí es para esta web»: el tema de esa búsqueda deja de estar apartado. */
export async function esParaEstaWeb(tenantId: string, projectId: string, clave: string, by: string): Promise<boolean> {
  const tema = (await temasGuardados(tenantId, projectId))?.temas.find((t) => t.claves.includes(clave));
  if (!tema) return false;
  const at = new Date().toISOString();
  await guardar(db, { tenantId, projectId, field: CAMPO_TEMAS, source: 'persona', value: Object.fromEntries(tema.claves.map((k) => [k, at])), by, sumar: true });
  return true;
}

export const ordenarIdeas = (tenantId: string, projectId: string) => enqueueJob({ tenantId, kind: TEMAS_JOB, payload: { projectId }, scopeType: 'proyecto', scopeId: projectId, priority: 4, dedupeKey: `${TEMAS_JOB}:${projectId}` });

/** Junta en temas las búsquedas nuevas. Devuelve cuántos hay, o nulo si no hacía falta mirar. */
export async function agruparIdeas(tenantId: string, projectId: string, opts: { timeoutMs?: number } = {}): Promise<number | null> {
  const ideas = (await ideasConDemanda(tenantId, projectId)).slice(0, MAX_IDEAS);
  if (ideas.length < 3) return null;
  const [p] = await db.select({ clientId: projects.clientId, business: clients.business, offerings: clients.offerings }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return null;
  const [ctx, semilla, porTemas, { contexto }, [dicho], guardado] = await Promise.all([
    valueContext(tenantId, projectId, p.clientId, p.offerings),
    semillas(projectId, 15),
    vaPorTemas(projectId),
    leerGuardado(tenantId, projectId),
    db.select({ value: seoDossierFacts.value }).from(seoDossierFacts).where(and(eq(seoDossierFacts.tenantId, tenantId), eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.field, 'negocio'), eq(seoDossierFacts.status, 'confirmado'))).limit(1),
    temasGuardados(tenantId, projectId)
  ]);
  const c = contexto?.vigente ?? null;
  // Lo confirmado del proyecto manda sobre la ficha: un cliente puede tener webs de cosas distintas.
  const cliente = {
    negocio: (typeof dicho?.value === 'string' ? dicho.value : p.business)?.slice(0, 400) ?? null,
    vende: porTemas ? [] : [...new Set([...ctx.services, ...semilla, ...(c?.vende.map((x) => x.texto) ?? [])])].slice(0, 30),
    temas: porTemas ? semilla : [],
    contexto: c ? [c.resumen, c.noVende.length && `No vende: ${c.noVende.map((x) => x.texto).join('; ')}`].filter(Boolean).join(' ').slice(0, 900) : null
  };
  const todas = (await contentPages(tenantId, projectId)).filter((x) => x.indexable);
  const paginas = todas.slice(0, MAX_PAGINAS);
  // Con las direcciones de todas, no con los títulos ni con las más vistas, que cambian a menudo: una página nueva puede responder ya a un tema.
  const h = huellaDe(JSON.stringify([VERSION_TEMAS, cliente, todas.map((x) => x.url).sort()]));
  if (!faltaAgrupar(guardado, h, ideas)) return null;
  const prompt = await getPrompt(PROMPT_TEMAS.key);
  const res = await callAI({
    tenantId, projectId, function: PROMPT_TEMAS.key, promptKey: PROMPT_TEMAS.key, model: 'claude-opus-5-6', effort: 'medium', preferredProvider: 'anthropic', maxTokens: 12000, timeoutMs: opts.timeoutMs,
    messages: [{ role: 'system', content: prompt?.system_prompt ?? PROMPT_TEMAS.system }, { role: 'user', content: textoTemas(cliente, ideas, paginas) }]
  });
  const temas = validaTemas(extractJsonFromLLMResponse(res.content), ideas, paginas);
  if (!temas.length) throw new Error('El modelo no devolvió temas válidos');
  await guardar(db, { tenantId, projectId, field: CAMPO_TEMAS, source: 'ia', value: { h, temas, vistas: ideas.map((i) => keywordKey(i.keyword)) } satisfies TemasGuardados });
  return temas.length;
}

let registrado = false;
export function registerTemasDemanda(): void {
  if (registrado) return;
  registrado = true;
  registerJobKind({ kind: TEMAS_JOB, timeoutS: 300, maxConcurrent: 1, maxAttempts: 2, run: async (ctx, payload) => ({ temas: await agruparIdeas(ctx.tenantId, String(payload.projectId ?? '')) }) });
}
