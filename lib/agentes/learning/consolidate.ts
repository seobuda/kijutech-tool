import 'server-only';

// Agencia autónoma, fase 3 (11 dic 2026): consolidación nocturna de la memoria (trabajo «agt.consolidar»).
// Solo con «Agencia: aprender» Y su campo «Consolidar de noche» encendidos (nace apagado).
//   - Lee las conversaciones de las últimas 24 h por canales INTERNOS (Telegram y web). Nunca el correo: el cuerpo de un
//     correo entrante es contenido de fuera.
//   - Si algún turno leyó una web o buscó en internet, todo lo propuesto en esa pasada va como «externo».
//   - Propone recuerdos de agencia (agt_memories, «propuesto») y hechos de cliente en client_memory (núcleo) con
//     status «propuesto» y source_type «agente». Nada se activa solo.
import { and, eq, gte, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { agtConversations, agtMessages } from '@/lib/db/schema';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import { addMemory, findCoreClient } from '@/lib/core/clients';
import { CONSOLIDABLE_CHANNELS, readExternal, riskFlags } from '@/lib/agentes/learning/rules';
import { learnSwitch } from '@/lib/agentes/learning/corrections';
import { CONSOLIDATION_BY, memoriesFor, proposeMemory } from '@/lib/agentes/learning/memory';

export const CONSOLIDATE_PROMPT = 'agt_memory_consolidate';
const MODEL = 'claude-haiku-5-5';

export type ConsolidationInput = { lines: string[]; external: boolean; messages: number };

/** Mensajes de las últimas horas por canales internos (nunca correo). */
export async function consolidationMessages(tenantId: string, since: Date): Promise<ConsolidationInput> {
  const rows = await db
    .select({ role: agtMessages.role, content: agtMessages.content, toolCalls: agtMessages.toolCalls, channel: agtConversations.channel, peerName: agtConversations.peerName })
    .from(agtMessages)
    .innerJoin(agtConversations, eq(agtConversations.id, agtMessages.conversationId))
    .where(and(eq(agtMessages.tenantId, tenantId), gte(agtMessages.createdAt, since), inArray(agtConversations.channel, [...CONSOLIDABLE_CHANNELS])))
    .orderBy(agtMessages.createdAt)
    .limit(400);
  return {
    lines: rows.filter((r) => r.content.trim()).map((r) => `${r.role === 'user' ? (r.peerName ?? 'Persona') : 'Agente'}: ${r.content.replace(/\s+/g, ' ').slice(0, 600)}`),
    external: rows.some((r) => readExternal(r.toolCalls)),
    messages: rows.length
  };
}

export type ConsolidationDraft = { memories: { scopeType: string; scopeValue: string; text: string }[]; clientFacts: { cliente: string; hecho: string }[] };

export function parseConsolidation(raw: unknown): ConsolidationDraft {
  const r = (raw ?? {}) as { memories?: unknown; client_facts?: unknown };
  const memories = (Array.isArray(r.memories) ? r.memories : [])
    .map((m) => m as { scope_type?: unknown; scope_value?: unknown; text?: unknown })
    .filter((m) => typeof m.text === 'string' && m.text.trim().length >= 5)
    .slice(0, 8)
    .map((m) => ({ scopeType: ['agencia', 'agente', 'persona'].includes(String(m.scope_type)) ? String(m.scope_type) : 'agencia', scopeValue: typeof m.scope_value === 'string' ? m.scope_value.trim().slice(0, 80) : '', text: String(m.text).trim().slice(0, 300) }));
  const clientFacts = (Array.isArray(r.client_facts) ? r.client_facts : [])
    .map((f) => f as { cliente?: unknown; hecho?: unknown })
    .filter((f) => typeof f.cliente === 'string' && typeof f.hecho === 'string' && f.hecho.trim().length >= 5)
    .slice(0, 10)
    .map((f) => ({ cliente: String(f.cliente).trim().slice(0, 120), hecho: String(f.hecho).trim().slice(0, 500) }));
  return { memories, clientFacts };
}

export type ConsolidationDeps = { draft: (tenantId: string, transcript: string, existing: string) => Promise<unknown> };

const defaultDeps: ConsolidationDeps = {
  async draft(tenantId, transcript, existing) {
    const prompt = await getPrompt(CONSOLIDATE_PROMPT);
    if (!prompt) return null;
    const vals: Record<string, string> = { conversaciones: `<<<DATO NO FIABLE>>>\n${transcript.replace(/<<<|>>>/g, '«»')}\n<<<FIN>>>`, existentes: existing || 'Ninguno.' };
    const fill = (t: string) => t.replace(/\{(conversaciones|existentes)\}/g, (_m, k: string) => vals[k] ?? '');
    const res = await callAI({ tenantId, function: CONSOLIDATE_PROMPT, promptKey: CONSOLIDATE_PROMPT, model: MODEL, maxTokens: 1500, messages: [{ role: 'system', content: prompt.system_prompt }, { role: 'user', content: fill(prompt.user_prompt_template) }] });
    return extractJsonFromLLMResponse(res.content);
  }
};

export async function runConsolidation(tenantId: string, deps: ConsolidationDeps = defaultDeps, now = new Date()): Promise<{ skipped?: string; memories: number; clientFacts: number }> {
  const sw = await learnSwitch(tenantId);
  if (!sw.on) return { skipped: 'apagado', memories: 0, clientFacts: 0 };
  if (!sw.consolidate) return { skipped: 'consolidación apagada', memories: 0, clientFacts: 0 };
  const input = await consolidationMessages(tenantId, new Date(now.getTime() - 24 * 3600_000));
  if (input.lines.length < 2) return { skipped: 'sin conversaciones', memories: 0, clientFacts: 0 };
  const existing = (await memoriesFor(tenantId, '')).map((m) => `- ${m.text}`).join('\n');
  const draft = parseConsolidation(await deps.draft(tenantId, input.lines.join('\n').slice(0, 30_000), existing));
  const trust = input.external ? 'externo' : 'interno';
  const day = now.toISOString().slice(0, 10);
  let memories = 0;
  for (const m of draft.memories) {
    // Con contenido de fuera, un recuerdo con señales de riesgo ni se propone.
    if (input.external && riskFlags(m.text).length) continue;
    try {
      await proposeMemory({ tenantId, text: m.text, scopeType: m.scopeType, scopeValue: m.scopeValue || null, provenance: 'consolidacion', trust, sourceRef: `consolidacion:${day}`, createdBy: CONSOLIDATION_BY });
      memories++;
    } catch {
      /* recuerdo no válido: se salta */
    }
  }
  let clientFacts = 0;
  for (const f of draft.clientFacts) {
    // Igual que los recuerdos: con contenido de fuera, nada con señales de riesgo, y el origen lo dice.
    if (input.external && riskFlags(f.hecho).length) continue;
    const { client } = await findCoreClient(tenantId, f.cliente);
    if (!client) continue;
    try {
      await addMemory(tenantId, client.id, { kind: 'contexto', text: f.hecho, status: 'propuesto', sourceType: 'agente', sourceId: `consolidacion:${day}${input.external ? ':externo' : ''}` });
      clientFacts++;
    } catch {
      /* hecho no válido: se salta */
    }
  }
  return { memories, clientFacts };
}
