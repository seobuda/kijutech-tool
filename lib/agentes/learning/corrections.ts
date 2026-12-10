import 'server-only';

// Agencia autónoma, fase 3 (11 dic 2026): correcciones → reglas propuestas.
//   - recordCorrection: oyente de emitDecision (núcleo). PUERTA EXPLÍCITA (M4): con «Agencia: aprender» apagada no
//     escribe nada ni paga embeddings. Encendida, solo guarda la fila: sin IA en el camino de quien decide.
//   - runLearningPass (trabajo «agt.aprender» de la cola): calcula los vectores que faltan, agrupa las correcciones
//     parecidas (coseno ≥ 0,85, mismo agente y herramienta) y, con `minCluster` casos sin regla, Haiku redacta UNA regla
//     que queda PROPUESTA con su evidencia y las reglas activas parecidas al lado.
//   - Inyección de prompts: el texto de las correcciones (puede venir de un correo de cliente o de una web) va al modelo
//     marcado como dato no fiable; la regla hereda la marca «derivada de contenido externo» y nunca se activa sin
//     persona (código + CHECK). Una regla derivada de fuera con señales de riesgo (dar permisos, enviar, credenciales…)
//     ni siquiera se propone.
import { and, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { agtCorrections, agtSkills, type AgtCorrection } from '@/lib/db/schema';
import { readSwitch, type DecisionEvent } from '@/lib/core/capabilities';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import { embedQuery } from '@/lib/core/knowledge';
import { centroid, clusterBySimilarity, correctionText, learnConfig, LEARN_SWITCH, parseRuleDraft, RELATED_SKILLS, riskFlags, SIMILAR_CORRECTIONS } from '@/lib/agentes/learning/rules';
import { proposeSkill } from '@/lib/agentes/learning/skills';

export const RULE_PROMPT = 'agt_rule_from_corrections';
export const RULE_MODEL = 'claude-haiku-5-5';
const LOOKBACK_DAYS = 90;
const LEARNABLE = new Set(['corregido', 'rechazado', 'revertido', 'verificacion_fallida']);

export async function learnSwitch(tenantId: string) {
  return learnConfig(await readSwitch(tenantId, LEARN_SWITCH));
}

/** Oyente de decisiones. Devuelve qué hizo (para las pruebas). */
export async function recordCorrection(e: DecisionEvent): Promise<'ignorado' | 'apagado' | 'guardado'> {
  if (!LEARNABLE.has(e.outcome)) return 'ignorado';
  // Una corrección la hace una persona (o la comprobación de lo hecho): lo que aplica un plazo vencido no enseña nada.
  if (e.how === 'plazo') return 'ignorado';
  // M4: puerta explícita. Apagado = ni una escritura ni un céntimo.
  const sw = await learnSwitch(e.tenantId);
  if (!sw.on) return 'apagado';
  const note = e.note?.trim() ? e.note.trim().slice(0, 2000) : null;
  await db
    .insert(agtCorrections)
    .values({
      tenantId: e.tenantId,
      source: e.source.slice(0, 30),
      refId: e.refId.slice(0, 64),
      agentKey: e.agentKey?.slice(0, 40) ?? null,
      tool: e.tool?.slice(0, 64) ?? null,
      outcome: e.outcome,
      before: e.before ?? null,
      after: e.after ?? null,
      note,
      byName: e.byName.slice(0, 255),
      external: e.untrusted === true
    })
    .onConflictDoUpdate({
      target: [agtCorrections.tenantId, agtCorrections.source, agtCorrections.refId, agtCorrections.outcome],
      // El motivo que llega después (at:no → «¿por qué?») completa la fila; el vector se recalcula con él.
      set: note ? { note, embedding: null, embeddingModel: null, updatedAt: new Date() } : { updatedAt: new Date() }
    });
  return 'guardado';
}

export type LearningDeps = {
  /** Vector de un texto (por defecto, el proveedor de embeddings de la cuenta). null = no disponible. */
  embed: (tenantId: string, text: string) => Promise<{ vector: number[]; model: string } | null>;
  /** Redacta la regla (por defecto, Haiku con el prompt agt_rule_from_corrections). */
  draft: (tenantId: string, input: { agentKey: string | null; tool: string | null; cases: AgtCorrection[]; related: { title: string; body: string }[] }) => Promise<unknown>;
};

const fence = (v: string) => `<<<DATO NO FIABLE>>>\n${v.replace(/<<<|>>>/g, '«»')}\n<<<FIN>>>`;

/** Texto de los casos para el prompt: TODO lo que viene de la propuesta va dentro de la valla de dato no fiable. */
export function casesForPrompt(cases: Pick<AgtCorrection, 'outcome' | 'note' | 'before' | 'after' | 'external'>[]): string {
  const j = (v: unknown) => (v == null ? '—' : JSON.stringify(v).slice(0, 1500));
  return cases
    .map((c, i) =>
      [`Caso ${i + 1} (${c.outcome}${c.external ? ', propuesta hecha a partir de contenido de fuera' : ''}):`, `Propuesta del agente: ${fence(j(c.before))}`, c.after ? `Lo que dejó Enric: ${fence(j(c.after))}` : '', c.note ? `Motivo de Enric: ${fence(c.note)}` : ''].filter(Boolean).join('\n')
    )
    .join('\n\n');
}

const defaultDeps: LearningDeps = {
  embed: (tenantId, text) => embedQuery(tenantId, text),
  async draft(tenantId, input) {
    const prompt = await getPrompt(RULE_PROMPT);
    if (!prompt) return null;
    const vals: Record<string, string> = {
      agente: input.agentKey ?? 'cualquiera',
      herramienta: input.tool ?? 'cualquiera',
      casos: casesForPrompt(input.cases),
      parecidas: input.related.length ? input.related.map((r) => `- ${r.title}: ${r.body}`).join('\n') : 'Ninguna.'
    };
    // Una sola pasada: un texto de un caso no puede colarse en otro hueco de la plantilla.
    const fill = (t: string) => t.replace(/\{(agente|herramienta|casos|parecidas)\}/g, (_m, k: string) => vals[k] ?? '');
    const res = await callAI({
      tenantId,
      function: RULE_PROMPT,
      promptKey: RULE_PROMPT,
      model: RULE_MODEL,
      maxTokens: 800,
      messages: [
        { role: 'system', content: prompt.system_prompt },
        { role: 'user', content: fill(prompt.user_prompt_template) }
      ]
    });
    return extractJsonFromLLMResponse(res.content);
  }
};

/** Reglas activas parecidas a un vector (para enseñarlas al lado y que la IA no las repita). */
async function relatedActive(tenantId: string, vector: number[]): Promise<{ id: string; title: string; body: string; similarity: number }[]> {
  if (!vector.length) return [];
  const lit = `[${vector.join(',')}]`;
  const rows = await db
    .select({ id: agtSkills.id, title: agtSkills.title, body: agtSkills.body, similarity: sql<number>`1 - (${agtSkills.embedding} <=> ${lit}::vector)` })
    .from(agtSkills)
    .where(and(eq(agtSkills.tenantId, tenantId), eq(agtSkills.status, 'activa'), isNotNull(agtSkills.embedding)))
    .orderBy(sql`${agtSkills.embedding} <=> ${lit}::vector`)
    .limit(3);
  return rows.filter((r) => Number(r.similarity) >= RELATED_SKILLS).map((r) => ({ ...r, similarity: Number(r.similarity) }));
}

/** Redacta y deja propuesta una regla a partir de un grupo de correcciones. Devuelve el id de la regla o null. */
export async function proposeRuleFromCluster(tenantId: string, ids: string[], deps: LearningDeps = defaultDeps): Promise<string | null> {
  const cases = await db.select().from(agtCorrections).where(and(eq(agtCorrections.tenantId, tenantId), inArray(agtCorrections.id, ids), isNull(agtCorrections.skillId)));
  if (cases.length < 2) return null;
  const vectors = cases.map((c) => (Array.isArray(c.embedding) ? (c.embedding as number[]) : [])).filter((v) => v.length);
  const center = centroid(vectors);
  const related = await relatedActive(tenantId, center);
  const external = cases.some((c) => c.external);
  let draft: { title: string; body: string } | null = null;
  try {
    draft = parseRuleDraft(await deps.draft(tenantId, { agentKey: cases[0].agentKey, tool: cases[0].tool, cases, related }));
  } catch (e) {
    console.error('[agentes] redactar regla:', e instanceof Error ? e.message : e);
    return null;
  }
  if (!draft) return null;
  // Derivada de contenido de fuera y con señales de riesgo: no se propone (posible inyección de un correo o una web).
  if (external && riskFlags(`${draft.title} ${draft.body}`).length) {
    console.warn('[agentes] regla descartada: derivada de contenido externo con señales de riesgo');
    return null;
  }
  const agentKey = cases[0].agentKey;
  const tool = cases[0].tool;
  const skill = await proposeSkill({
    tenantId,
    kind: 'regla',
    title: draft.title,
    body: draft.body,
    scopeType: agentKey ? 'agente' : tool ? 'herramienta' : 'global',
    scopeValue: agentKey ?? tool ?? null,
    sourceType: 'correccion',
    evidence: cases.map((c) => c.id),
    related: related.map((r) => ({ id: r.id, title: r.title, similarity: Math.round(r.similarity * 100) / 100 })),
    derivedExternal: external,
    proposedBy: 'Aprendizaje (IA)',
    embedding: center.length ? center : null,
    embeddingModel: cases.find((c) => c.embeddingModel)?.embeddingModel ?? null
  });
  await db.update(agtCorrections).set({ skillId: skill.id, updatedAt: new Date() }).where(and(eq(agtCorrections.tenantId, tenantId), inArray(agtCorrections.id, cases.map((c) => c.id))));
  return skill.id;
}

/** Una pasada de aprendizaje (trabajo «agt.aprender»). Apagado: no hace nada. */
export async function runLearningPass(tenantId: string, deps: LearningDeps = defaultDeps): Promise<{ skipped?: string; embedded: number; proposed: number }> {
  const sw = await learnSwitch(tenantId);
  if (!sw.on) return { skipped: 'apagado', embedded: 0, proposed: 0 };
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  // 1) Vectores que faltan (tanda pequeña: el trabajo corre cada hora).
  const missing = await db
    .select()
    .from(agtCorrections)
    .where(and(eq(agtCorrections.tenantId, tenantId), isNull(agtCorrections.embedding), isNull(agtCorrections.skillId), gte(agtCorrections.createdAt, since)))
    .orderBy(desc(agtCorrections.createdAt))
    .limit(40);
  let embedded = 0;
  for (const c of missing) {
    const v = await deps.embed(tenantId, correctionText(c));
    if (!v) break; // sin embeddings disponibles: se reintenta en la próxima pasada
    await db.update(agtCorrections).set({ embedding: v.vector, embeddingModel: v.model }).where(eq(agtCorrections.id, c.id));
    embedded++;
  }
  // 2) Grupos de correcciones parecidas sin regla.
  const pool = await db
    .select({ id: agtCorrections.id, embedding: agtCorrections.embedding, agentKey: agtCorrections.agentKey, tool: agtCorrections.tool })
    .from(agtCorrections)
    .where(and(eq(agtCorrections.tenantId, tenantId), isNotNull(agtCorrections.embedding), isNull(agtCorrections.skillId), gte(agtCorrections.createdAt, since)))
    .orderBy(agtCorrections.createdAt)
    .limit(500);
  const groups = clusterBySimilarity(
    pool.map((p) => ({ id: p.id, vector: (p.embedding as number[]) ?? [], agentKey: p.agentKey, tool: p.tool })),
    SIMILAR_CORRECTIONS,
    sw.minCluster
  );
  let proposed = 0;
  for (const ids of groups.slice(0, 5)) {
    if (await proposeRuleFromCluster(tenantId, ids, deps)) proposed++;
  }
  return { embedded, proposed };
}

/** Últimas correcciones (pantalla de Aprendizaje). */
export async function recentCorrections(tenantId: string, limit = 30): Promise<AgtCorrection[]> {
  return db.select().from(agtCorrections).where(eq(agtCorrections.tenantId, tenantId)).orderBy(desc(agtCorrections.createdAt)).limit(limit);
}

/** Correcciones que sostienen una regla (evidencia). */
export async function correctionsByIds(tenantId: string, ids: string[]): Promise<AgtCorrection[]> {
  const clean = ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i));
  if (!clean.length) return [];
  return db.select().from(agtCorrections).where(and(eq(agtCorrections.tenantId, tenantId), or(...clean.map((i) => eq(agtCorrections.id, i)))));
}

/** Retención: vacía las copias de texto pasados `aiTextDays` y borra lo que no sostiene ninguna regla pasado el corte. */
export async function purgeCorrections(tenantId: string, aiTextCutoff: Date, logCutoff: Date): Promise<number> {
  const emptied = await db
    .update(agtCorrections)
    .set({ before: null, after: null, updatedAt: new Date() })
    .where(and(eq(agtCorrections.tenantId, tenantId), sql`${agtCorrections.createdAt} < ${aiTextCutoff.toISOString()}::timestamp`, or(isNotNull(agtCorrections.before), isNotNull(agtCorrections.after))))
    .returning({ id: agtCorrections.id });
  const deleted = await db
    .delete(agtCorrections)
    .where(and(eq(agtCorrections.tenantId, tenantId), sql`${agtCorrections.createdAt} < ${logCutoff.toISOString()}::timestamp`, isNull(agtCorrections.skillId)))
    .returning({ id: agtCorrections.id });
  return emptied.length + deleted.length;
}
